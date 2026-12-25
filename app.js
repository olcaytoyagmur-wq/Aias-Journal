'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>{if(v===''||v==null)return null;let s=String(v).trim().replace(/\s/g,'');if(s.includes(','))s=s.replace(/\./g,'').replace(',','.');const n=Number(s);return Number.isFinite(n)?n:null};
const pad=n=>String(n).padStart(2,'0');
const nowLocal=()=>{const d=new Date();return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`};
const today=()=>nowLocal().slice(0,10);
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const NUMS=['entry','exit','stop','target','qty','fee','manual'];
const EMO=['Sakin','Emin','Kararsız','FOMO','Korku','Hırs','İntikam'];
const TF=['1dk','5dk','15dk','1s','4s','1g','1h'];
const DEF={theme:'dark',accounts:[{id:'main',name:'Ana hesap',cur:'$',start:0}],acc:'main',risk:1,maxLoss:0,setups:['Kırılım','Geri çekilme','Trend takibi','Dönüş','Range'],rules:['Setup planıma uygun','Stop önceden belli','Risk limitimde','Acele/FOMO yok'],errors:['Erken çıkış','Stop taşıma','Geç giriş','Aşırı lot','Plansız işlem','Stop kullanmama'],lastBackup:0};
let data={trades:[],days:{},cfg:structuredClone(DEF)};
let view='home',tab='perf',period='all',q='',status='all',month=today().slice(0,7),selDay=today(),form=null,armed=false,busy=false;

/* IndexedDB */
let idb;
const openDB=()=>new Promise((ok,no)=>{const r=indexedDB.open('journal',1);r.onupgradeneeded=()=>{r.result.createObjectStore('kv');r.result.createObjectStore('img')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const tx=(s,mode,fn)=>new Promise((ok,no)=>{const t=idb.transaction(s,mode),r=fn(t.objectStore(s));t.oncomplete=()=>ok(r.result);t.onerror=t.onabort=()=>no(t.error)});
const persist=()=>tx('kv','readwrite',s=>s.put(data,'data'));
const getImg=id=>tx('img','readonly',s=>s.get(id));
const putImg=(id,v)=>tx('img','readwrite',s=>s.put(v,id));
const delImg=id=>tx('img','readwrite',s=>s.delete(id));

/* hesaplar */
const cfg=()=>data.cfg;
const account=()=>cfg().accounts.find(a=>a.id===cfg().acc)||cfg().accounts[0];
const mine=()=>data.trades.filter(t=>(t.acc||'main')===account().id);
const dirOf=t=>t.dir==='short'?-1:1;
function pnl(t){if(t.manual!=null)return t.manual;if(t.entry==null||t.exit==null||t.qty==null)return null;return (t.exit-t.entry)*dirOf(t)*t.qty-(t.fee||0)}
function rMul(t){if(t.entry==null||t.exit==null||t.stop==null||t.entry===t.stop)return null;return (t.exit-t.entry)*dirOf(t)/Math.abs(t.entry-t.stop)}
const money=(v,sign=true)=>v==null?'—':(v<0?'−':sign&&v>0?'+':'')+esc(account().cur)+Math.abs(v).toLocaleString('tr-TR',{maximumFractionDigits:2});
const cls=v=>v>0?'up':v<0?'down':'';
const fx=(v,d=2)=>v==null?'—':v===Infinity?'∞':v.toLocaleString('tr-TR',{maximumFractionDigits:d});
const sum=a=>a.reduce((s,x)=>s+x,0);
const closed=l=>l.filter(t=>pnl(t)!=null).sort((a,b)=>a.date.localeCompare(b.date));
function stats(list){const c=closed(list),p=c.map(pnl),w=p.filter(x=>x>0),l=p.filter(x=>x<0),rs=c.map(rMul).filter(x=>x!=null);
let eq=0,peak=0,dd=0;const curve=[0];for(const x of p){eq+=x;curve.push(eq);peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq)}
let streak=0;for(let i=p.length-1;i>=0;i--){const s=Math.sign(p[i]);if(!s||(streak&&Math.sign(streak)!==s))break;streak+=s}
const ruled=c.filter(t=>t.ruleTotal);
return{n:c.length,net:sum(p),wr:c.length?w.length/c.length*100:null,pf:l.length?sum(w)/-sum(l):w.length?Infinity:null,avgW:w.length?sum(w)/w.length:null,avgL:l.length?sum(l)/l.length:null,exp:c.length?sum(p)/c.length:null,r:rs.length?sum(rs)/rs.length:null,rs,dd,curve,streak,best:p.length?Math.max(...p):null,worst:p.length?Math.min(...p):null,
disc:ruled.length?sum(ruled.map(t=>Math.min(1,t.rules.length/t.ruleTotal)))/ruled.length*100:null}}
function inPeriod(t){if(period==='all')return true;if(period==='month')return t.date.startsWith(today().slice(0,7));const d=new Date();d.setDate(d.getDate()-Number(period)+1);d.setHours(0,0,0,0);return new Date(t.date)>=d}

/* parçalar */
const seg=(name,items,sel)=>`<div class="seg">${items.map(([v,l])=>`<button type="button" class="${sel===v?'on':''}" data-${name}="${v}">${l}</button>`).join('')}</div>`;
const chips=(name,items,sel)=>`<div class="chips">${items.map(v=>`<button type="button" class="chip ${sel.includes(v)?'on':''}" data-${name}="${esc(v)}">${esc(v)}</button>`).join('')}</div>`;
const card=(l,v,c='')=>`<div class="card"><div class="lbl">${l}</div><div class="val ${c}">${v}</div></div>`;
const head=(t,extra='')=>`<header><h1>${t}</h1>${extra}</header>`;
const accPick=()=>cfg().accounts.length>1?`<select id="acc" aria-label="Hesap" style="width:auto;max-width:50%">${cfg().accounts.map(a=>`<option value="${esc(a.id)}" ${a.id===account().id?'selected':''}>${esc(a.name)}</option>`).join('')}</select>`:`<span class="lbl">${esc(account().name)}</span>`;
function curveSvg(c){if(c.length<2)return'';const min=Math.min(...c),max=Math.max(...c),span=max-min||1,y=v=>112-(v-min)/span*104;const pts=c.map((v,i)=>`${(i/(c.length-1)*300).toFixed(1)},${y(v).toFixed(1)}`).join(' '),col=c.at(-1)>=0?'var(--up)':'var(--down)';
return`<svg viewBox="0 0 300 120" preserveAspectRatio="none" width="100%" height="130" role="img" aria-label="Bakiye eğrisi" style="margin-top:12px;display:block"><defs><linearGradient id="g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style="stop-color:${col};stop-opacity:.35"/><stop offset="1" style="stop-color:${col};stop-opacity:0"/></linearGradient></defs><line x1="0" x2="300" y1="${y(0)}" y2="${y(0)}" stroke="var(--mute)" stroke-opacity=".4" stroke-dasharray="3 4"/><polygon points="0,120 ${pts} 300,120" fill="url(#g)"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`}
function columns(items,fmt){const max=Math.max(...items.map(i=>Math.abs(i[1])))||1;return`<div class="card"><div class="cols">${items.map(([l,v])=>`<div><div class="h"><i title="${esc(l)}" style="height:${Math.abs(v)/max*100}%;background:var(--${v<0?'down':v>0?'up':'line'})"></i></div><span>${l}</span><span class="${cls(v)}">${v?fmt(v):''}</span></div>`).join('')}</div></div>`}
const short=v=>Math.abs(v)>=1000?fx(v/1000,1)+'k':fx(v,0);
function breakdown(title,list,keys){const m=new Map();for(const t of closed(list))for(const k of keys(t)){if(!k)continue;const g=m.get(k)||{n:0,w:0,s:0};g.n++;g.s+=pnl(t);if(pnl(t)>0)g.w++;m.set(k,g)}
if(!m.size)return'';const rows=[...m].sort((a,b)=>b[1].s-a[1].s),max=Math.max(...rows.map(r=>Math.abs(r[1].s)))||1;
return`<h2>${title}</h2><div class="card">${rows.map(([k,g])=>`<div class="row"><span>${esc(k)} <span class="lbl">${g.n} işlem · %${fx(g.w/g.n*100,0)}</span></span><b class="${cls(g.s)}">${money(g.s)}</b></div><div class="bar"><i style="width:${Math.abs(g.s)/max*100}%;background:var(--${g.s<0?'down':'up'})"></i></div>`).join('')}</div>`}
function tradeRow(t){const p=pnl(t),r=rMul(t);return`<button class="card trade" data-edit="${esc(t.id)}"><span class="av ${t.dir==='short'?'down':'up'}">${t.dir==='short'?'▼':'▲'}</span><span class="mid"><b>${esc(t.symbol)}</b>${t.imgs?.length?' <span class="lbl">▣</span>':''}<br><span class="lbl">${esc(t.date.slice(8,10)+'.'+t.date.slice(5,7)+' '+t.date.slice(11,16))}${t.tf?' · '+esc(t.tf):''}${t.setup?' · '+esc(t.setup):''}</span></span><span class="r"><b class="${cls(p)}">${p==null?'Açık':money(p)}</b><br><span class="lbl">${r==null?'':fx(r)+'R'}</span></span></button>`}
function limitWarn(){const lim=cfg().maxLoss;if(!lim)return'';const d=sum(closed(mine()).filter(t=>t.date.startsWith(today())).map(pnl));return d<=-lim?`<div class="card" style="border-color:var(--down)"><b class="down">Günlük zarar limitine ulaştın (${money(d)})</b><div class="lbl">Bugün için ekranı kapatmayı düşün.</div></div>`:''}

const views={
home(){const all=mine(),list=all.filter(inPeriod),s=stats(list),a=account(),bal=a.start+stats(all).net;
const d=new Date().toLocaleDateString('tr-TR',{weekday:'long',day:'numeric',month:'long'});
const old=all.length>4&&Date.now()-cfg().lastBackup>14*864e5;
return head('Özet',accPick())+`<div class="lbl" style="margin:-10px 0 14px">${d}</div>${limitWarn()}${old?'<button class="card trade" data-go="set">Yedek almanın zamanı geldi →</button>':''}
${seg('period',[['7','7 gün'],['month','Bu ay'],['90','90 gün'],['all','Tümü']],period)}
<div class="card hero" style="--tone:var(--${s.net<0?'down':'up'})"><div class="row"><span class="lbl">Net kâr/zarar</span>${a.start?`<span class="lbl">Bakiye ${money(bal,false)}</span>`:''}</div><div class="big ${cls(s.net)}">${money(s.net)}</div><div class="lbl">${s.n} kapalı işlem${a.start?' · %'+fx(s.net/a.start*100):''}</div>${curveSvg(s.curve)}</div>
<div class="grid g3">${card('Kazanma',s.wr==null?'—':'%'+fx(s.wr,0))}${card('Profit f.',fx(s.pf))}${card('Disiplin',s.disc==null?'—':'%'+fx(s.disc,0))}</div>
${all.length?`<h2>Son işlemler</h2>${[...all].sort((x,y)=>y.date.localeCompare(x.date)).slice(0,5).map(tradeRow).join('')}`:`<div class="card" style="margin-top:10px"><b>İlk işlemini ekle</b><p class="mute">Alttaki + düğmesine dokun. Hesap, para birimi ve kurallarını Ayarlar’dan düzenleyebilirsin.</p></div>`}`},
stats(){const list=mine().filter(inPeriod),s=stats(list),c=closed(list);
let body='';
if(!s.n)body='<div class="card mute">Bu dönemde kapalı işlem yok.</div>';
else if(tab==='perf'){const months={};for(const t of closed(mine()))months[t.date.slice(0,7)]=(months[t.date.slice(0,7)]||0)+pnl(t);
const bins=[['≤−2',x=>x<=-2],['−2/−1',x=>x>-2&&x<=-1],['−1/0',x=>x>-1&&x<0],['0/1',x=>x>=0&&x<1],['1/2',x=>x>=1&&x<2],['2/3',x=>x>=2&&x<3],['3+',x=>x>=3]];
body=`<div class="grid">${card('Beklenti / işlem',money(s.exp),cls(s.exp))}${card('Ortalama R',s.r==null?'—':fx(s.r)+'R',cls(s.r))}${card('Ort. kazanç',money(s.avgW),'up')}${card('Ort. kayıp',money(s.avgL),'down')}${card('En iyi işlem',money(s.best),cls(s.best))}${card('En kötü işlem',money(s.worst),cls(s.worst))}${card('Maks. düşüş',s.dd?money(-s.dd):'—','down')}${card('Güncel seri',s.streak?Math.abs(s.streak)+(s.streak>0?' kazanç':' kayıp'):'—',cls(s.streak))}</div>
<h2>Aylık sonuç</h2>${columns(Object.keys(months).sort().slice(-8).map(k=>[new Date(k+'-01T00:00').toLocaleDateString('tr-TR',{month:'short'}),months[k]]),short)}
${s.rs.length?`<h2>R dağılımı (işlem sayısı)</h2>${columns(bins.map(([l,f],i)=>[l,s.rs.filter(f).length*(i<3?-1:1)]),v=>Math.abs(v))}`:''}`}
else if(tab==='time'){const days=['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'],wd=days.map(l=>[l,0]);for(const t of c)wd[(new Date(t.date).getDay()+6)%7][1]+=pnl(t);
const hrs=['00','04','08','12','16','20'].map(l=>[l,0]);for(const t of c)hrs[Math.floor(Number(t.date.slice(11,13))/4)][1]+=pnl(t);
body=`<h2>Haftanın günü</h2>${columns(wd,short)}<h2>Giriş saati (4 saatlik)</h2>${columns(hrs,short)}${breakdown('Zaman dilimi',list,t=>[t.tf])}`}
else if(tab==='strat')body=breakdown('Setup',list,t=>[t.setup])+breakdown('Sembol',list,t=>[t.symbol])+breakdown('Yön',list,t=>[t.dir==='short'?'Short':'Long']);
else{const full=c.filter(t=>t.ruleTotal&&t.rules.length>=t.ruleTotal),off=c.filter(t=>t.ruleTotal&&t.rules.length<t.ruleTotal);
body=`<div class="grid">${card(`Kurala uyan (${full.length})`,money(stats(full).net),cls(stats(full).net))}${card(`İhlalli (${off.length})`,money(stats(off).net),cls(stats(off).net))}</div>${breakdown('Duygu',list,t=>[t.emotion])}${breakdown('Hataların bedeli',list,t=>t.errors)}`}
return head('Analiz',accPick())+seg('period',[['7','7 gün'],['month','Bu ay'],['90','90 gün'],['all','Tümü']],period)+seg('tab',[['perf','Performans'],['time','Zaman'],['strat','Strateji'],['mind','Psikoloji']],tab)+body},
list(){return head('İşlemler',accPick())+`<input id="q" placeholder="Sembol, setup, etiket veya not ara" value="${esc(q)}" aria-label="Ara" style="margin-bottom:10px">${seg('status',[['all','Tümü'],['open','Açık'],['win','Kazanç'],['loss','Kayıp']],status)}<div id="rows">${rows()}</div>`},
cal(){const [y,m]=month.split('-').map(Number),first=(new Date(y,m-1,1).getDay()+6)%7,n=new Date(y,m,0).getDate(),all=mine(),by={};
for(const t of closed(all))by[t.date.slice(0,10)]=(by[t.date.slice(0,10)]||0)+pnl(t);
const s=stats(all.filter(t=>t.date.startsWith(month)));let cells='<span></span>'.repeat(first);
for(let d=1;d<=n;d++){const k=month+'-'+pad(d),v=by[k],mark=data.days[k]?.note||all.some(t=>t.date.startsWith(k));cells+=`<button class="day ${selDay===k?'sel':''}" data-day="${k}" ${v?`style="background:color-mix(in srgb,var(--${v>0?'up':'down'}) 20%,var(--card))"`:''}>${d}<b class="${cls(v)}">${v!=null?short(v):mark?'•':''}</b></button>`}
const day=data.days[selDay]||{};
return head('Günlük',accPick())+`<div class="card row"><button class="chip" data-month="-1" aria-label="Önceki ay">‹</button><span style="text-align:center"><b>${new Date(y,m-1,1).toLocaleDateString('tr-TR',{month:'long',year:'numeric'})}</b><br><b class="${cls(s.net)}">${money(s.net)}</b> <span class="lbl">· ${s.n} işlem</span></span><button class="chip" data-month="1" aria-label="Sonraki ay">›</button></div><div class="cal">${['Pt','Sa','Ça','Pe','Cu','Ct','Pz'].map(d=>`<span class="lbl">${d}</span>`).join('')}${cells}</div>
<h2>${selDay.split('-').reverse().join('.')} notu</h2><div class="card">${chips('mood',['Harika','İyi','Normal','Kötü'],[day.mood])}<label for="d-plan">Plan (seans öncesi)</label><textarea id="d-plan" data-day-f="plan" placeholder="Seviyeler, haberler, bugün neyi bekliyorum?">${esc(day.plan)}</textarea><label for="d-note">Değerlendirme (seans sonrası)</label><textarea id="d-note" data-day-f="note" placeholder="Neyi iyi yaptım, yarın neyi düzelteceğim?">${esc(day.note)}</textarea></div>${all.filter(t=>t.date.startsWith(selDay)).map(tradeRow).join('')}`},
form(){const f=form,inp=(k,l,ph='')=>`<div><label for="f-${k}">${l}</label><input id="f-${k}" data-f="${k}" inputmode="${k==='manual'?'text':'decimal'}" placeholder="${ph}" value="${esc(f[k])}"></div>`;
const syms=[...new Set([...mine()].sort((a,b)=>b.date.localeCompare(a.date)).map(t=>t.symbol))].slice(0,5);
return head(f.id?'Düzenle':'Yeni işlem','<button class="chip" data-go="home">Kapat</button>')+limitWarn()+`<form id="tf"><div class="card">${seg('dir',[['long','▲ Long'],['short','▼ Short']],f.dir)}
<input id="f-symbol" data-f="symbol" aria-label="Sembol" autocapitalize="characters" autocorrect="off" placeholder="Sembol (BTCUSDT, XAUUSD…)" value="${esc(f.symbol)}">
${syms.length?`<div style="margin-top:8px">${chips('sym',syms,[f.symbol])}</div>`:''}
<div class="grid">${inp('entry','Giriş')}${inp('exit','Çıkış','boş = açık')}${inp('stop','Stop')}${inp('target','Hedef')}${inp('qty','Miktar')}${inp('fee','Komisyon')}</div>
${inp('manual','Net K/Z elle (forex/VİOP; zarar için -)','boşsa otomatik')}<div id="calc" style="margin-top:12px">${calc()}</div></div>
<div class="card"><label for="f-date" style="margin-top:0">Tarih</label><input id="f-date" data-f="date" type="datetime-local" value="${esc(f.date)}">
<label>Zaman dilimi</label>${chips('tf',TF,[f.tf])}<label>Setup</label>${chips('setup',cfg().setups,[f.setup])}<label>Duygu</label>${chips('emotion',EMO,[f.emotion])}</div>
<div class="card"><label style="margin-top:0">Kural kontrol listesi</label>${chips('rules',cfg().rules,f.rules)}<label>Hatalar</label>${chips('errors',cfg().errors,f.errors)}</div>
<div class="card"><label style="margin-top:0">Grafik görüntüleri</label><div class="shots" id="shots"></div><input type="file" id="pic" accept="image/*" multiple style="margin-top:8px">
<label for="f-tags">Etiketler</label><input id="f-tags" data-f="tags" placeholder="haber, londra, a+ …" value="${esc(f.tags)}"><label for="f-note">Not / ders</label><textarea id="f-note" data-f="note" placeholder="Neden girdim? Ne öğrendim?">${esc(f.note)}</textarea></div>
<button class="btn">Kaydet</button>${f.id?`<button class="btn ${armed?'red':'sec'}" type="button" data-act="del">${armed?'Silmek için tekrar dokun':'İşlemi sil'}</button>`:''}</form>`},
set(){const a=account();return head('Ayarlar')+`<form id="sf"><div class="card"><label style="margin-top:0">Görünüm</label>${seg('theme',[['dark','Koyu'],['light','Açık']],cfg().theme)}
<label for="s-acc">Seçili hesap</label><select id="acc">${cfg().accounts.map(x=>`<option value="${esc(x.id)}" ${x.id===a.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select>
<label for="s-name">Hesap adı</label><input id="s-name" value="${esc(a.name)}"><div class="grid"><div><label for="s-cur">Para birimi</label><select id="s-cur">${['$','₺','€','£'].map(c=>`<option ${a.cur===c?'selected':''}>${c}</option>`).join('')}</select></div><div><label for="s-start">Başlangıç bakiyesi</label><input id="s-start" inputmode="decimal" value="${esc(a.start||'')}"></div><div><label for="s-risk">İşlem riski (%)</label><input id="s-risk" inputmode="decimal" value="${esc(cfg().risk)}"></div><div><label for="s-max">Günlük zarar limiti</label><input id="s-max" inputmode="decimal" value="${esc(cfg().maxLoss||'')}"></div></div>
<button class="btn sec" type="button" data-act="addacc">+ Yeni hesap</button></div>
<div class="card">${[['setups','Setup’lar'],['rules','Kurallarım'],['errors','Hata listesi']].map(([k,l])=>`<label for="s-${k}">${l} (her satıra bir tane)</label><textarea id="s-${k}">${esc(cfg()[k].join('\n'))}</textarea>`).join('')}<button class="btn">Ayarları kaydet</button></div></form>
<h2>Yedek</h2><div class="card"><p class="mute">Kayıtlar yalnızca bu telefonda durur. Düzenli yedek al ve Dosyalar’a ya da iCloud Drive’a kaydet. Son yedek: ${cfg().lastBackup?new Date(cfg().lastBackup).toLocaleDateString('tr-TR'):'yok'}</p><button class="btn" data-act="json">Tam yedek al</button><button class="btn sec" data-act="csv">CSV (Excel) dışa aktar</button><label for="imp">Yedekten geri yükle (aynı kayıtların üzerine yazar)</label><input type="file" id="imp" accept=".json,application/json"></div>`}
};
function rows(){const s=q.toLocaleLowerCase('tr');const l=[...mine()].sort((a,b)=>b.date.localeCompare(a.date)).filter(t=>{const p=pnl(t);if(status==='open'&&p!=null)return false;if(status==='win'&&!(p>0))return false;if(status==='loss'&&!(p<0))return false;return !s||[t.symbol,t.setup,t.tags,t.note].join(' ').toLocaleLowerCase('tr').includes(s)});
return l.slice(0,200).map(tradeRow).join('')||'<div class="card mute">Kayıt bulunamadı.</div>'}
const parsed=()=>({dir:form.dir,...Object.fromEntries(NUMS.map(k=>[k,num(form[k])]))});
function calc(){const t=parsed(),p=pnl(t),r=rMul(t),a=account(),risk=t.entry!=null&&t.stop!=null?Math.abs(t.entry-t.stop):0;
const rr=risk&&t.target!=null?Math.abs(t.target-t.entry)/risk:null,size=risk&&a.start?(a.start+stats(mine()).net)*cfg().risk/100/risk:0;
const kv=(l,v,c='')=>`<div class="row kv"><span class="lbl">${l}</span><b class="${c}">${v}</b></div>`;
return kv('Net K/Z',money(p),cls(p))+kv('Sonuç',r==null?'—':fx(r)+'R',cls(r))+kv('Risk / ödül',rr==null?'—':'1 : '+fx(rr))+(size>0?kv(`%${fx(cfg().risk)} risk için miktar (spot/hisse/kripto)`,fx(size,4)):'')}

/* gezinme */
const ICON={home:['Özet','<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>'],stats:['Analiz','<path d="M5 20v-7M12 20V5M19 20v-10"/>'],form:['','<path d="M12 5v14M5 12h14"/>'],list:['İşlemler','<path d="M9 7h11M9 12h11M9 17h11M4 7h.01M4 12h.01M4 17h.01"/>'],cal:['Günlük','<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>'],set:['Ayarlar','<path d="M4 8h10M18 8h2M4 16h2M10 16h10"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/>']};
function render(){document.documentElement.dataset.t=cfg().theme;$('#view').innerHTML=views[view]();
$('#nav').innerHTML=['home','stats','form','list','cal','set'].map(k=>`<button data-go="${k}" class="${k==='form'?'add':view===k?'on':''}" aria-label="${ICON[k][0]||'Yeni işlem'}"><svg viewBox="0 0 24 24">${ICON[k][1]}</svg>${ICON[k][0]}</button>`).join('');
if(view==='form')shots()}
const redraw=()=>{const y=scrollY;render();scrollTo(0,y)};
const blank=()=>({id:'',dir:'long',symbol:'',...Object.fromEntries(NUMS.map(k=>[k,''])),date:nowLocal(),tf:'',setup:'',emotion:'',rules:[],errors:[],tags:'',note:'',imgs:[],added:{}});
function go(v){view=v;armed=false;if(v==='form')form=blank();render();scrollTo(0,0)}
function toast(m){const e=$('#msg');e.textContent=m;e.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>e.style.display='none',2600)}

/* görseller */
async function shots(){const f=form,items=await Promise.all(f.imgs.map(async id=>[id,f.added[id]||await getImg(id)]));const el=$('#shots');if(!el||f!==form)return;
el.innerHTML=items.filter(i=>i[1]).map(([id,src])=>`<div class="shot"><img src="${esc(src)}" data-zoom alt="Grafik"><button type="button" data-rmimg="${esc(id)}" aria-label="Görseli kaldır">✕</button></div>`).join('')}
const shrink=file=>new Promise((ok,no)=>{const img=new Image(),u=URL.createObjectURL(file);img.onload=()=>{const k=Math.min(1,1600/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=img.width*k;c.height=img.height*k;c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(u);ok(c.toDataURL('image/jpeg',.82))};img.onerror=no;img.src=u});

async function save(){if(busy)return;const f=form;if(!f.symbol.trim())return toast('Sembol gir');
if(NUMS.some(k=>String(f[k]).trim()&&num(f[k])==null))return toast('Sayı alanlarından birini kontrol et');
const p=parsed();if(p.manual==null&&p.exit!=null&&(p.entry==null||p.qty==null))return toast('Giriş ve miktar ya da elle K/Z gir');
busy=true;try{const old=data.trades.find(t=>t.id===f.id);const {added,...rest}=f;
const t={...rest,...p,id:f.id||uid(),acc:old?old.acc||'main':account().id,symbol:f.symbol.trim().toUpperCase(),date:f.date||nowLocal(),ruleTotal:old&&String(old.rules)===String(f.rules)?old.ruleTotal:cfg().rules.length};
for(const id of f.imgs)if(added[id])await putImg(id,added[id]);
for(const id of old?.imgs||[])if(!f.imgs.includes(id))await delImg(id);
const before=data.trades;data.trades=[...before.filter(x=>x.id!==t.id),t];try{await persist()}catch(e){data.trades=before;throw e}
toast('Kaydedildi');go('list')}catch(e){toast('Kaydedilemedi, telefonda yer kalmamış olabilir')}busy=false}

async function share(name,text,type){const file=new File([text],name,{type});
if(navigator.canShare?.({files:[file]})){try{await navigator.share({files:[file]});return true}catch(e){if(e.name==='AbortError')return false}}
const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);return true}
async function backup(){const images={};for(const t of data.trades)for(const id of t.imgs||[]){const v=await getImg(id);if(v)images[id]=v}
if(await share(`journal-yedek-${today()}.json`,JSON.stringify({...data,images}),'application/json')){cfg().lastBackup=Date.now();await persist();redraw()}}
function csv(){const cell=v=>{let s=String(v??'');if(/^[=+@-]/.test(s)&&num(s)==null)s="'"+s;return'"'+s.replace(/"/g,'""')+'"'},n=v=>v==null?'':String(Math.round(v*1e8)/1e8).replace('.',',');
const h=['Tarih','Hesap','Sembol','Yön','Giriş','Çıkış','Stop','Hedef','Miktar','Komisyon','Net K/Z','R','Zaman dilimi','Setup','Duygu','Hatalar','Etiketler','Not'];
const r=data.trades.map(t=>[t.date.replace('T',' '),cfg().accounts.find(a=>a.id===(t.acc||'main'))?.name,t.symbol,t.dir,...['entry','exit','stop','target','qty','fee'].map(k=>n(t[k])),n(pnl(t)),n(rMul(t)),t.tf,t.setup,t.emotion,t.errors.join(', '),t.tags,t.note]);
return share(`islemler-${today()}.csv`,'\ufeff'+[h,...r].map(x=>x.map(cell).join(';')).join('\r\n'),'text/csv')}
const str=v=>typeof v==='string'?v:'';
const list=v=>Array.isArray(v)?v.filter(x=>typeof x==='string'):[];
function cleanCfg(c){const o={...structuredClone(DEF),...c};for(const k of['setups','rules','errors'])o[k]=list(o[k]);
/* eski sürüm yedeği: tek hesap */
if(!c.accounts)o.accounts=[{id:'main',name:'Ana hesap',cur:str(c.cur)||'$',start:Number(c.start)||0}];return o}
async function restore(file){try{const d=JSON.parse(await file.text());if(!Array.isArray(d.trades))throw 0;
for(const [id,v] of Object.entries(d.images||{}))if(/^data:image\//.test(v))await putImg(id,v);
const map=new Map(data.trades.map(t=>[t.id,t]));let n=0;
for(const x of d.trades){if(!/^[\w-]{1,60}$/.test(x.id)||!str(x.symbol)||!str(x.date))continue;
const t={...blank(),...x,rules:list(x.rules),errors:list(x.errors),imgs:list(x.imgs)};delete t.added;for(const k of NUMS)t[k]=typeof x[k]==='number'?x[k]:null;for(const k of['symbol','date','tf','setup','emotion','tags','note'])t[k]=str(t[k]);map.set(t.id,t);n++}
data={trades:[...map.values()],days:{...data.days,...d.days},cfg:d.cfg?cleanCfg(d.cfg):cfg()};await persist();toast(n+' işlem yüklendi');redraw()}catch(e){toast('Yedek yüklenemedi')}}

document.addEventListener('click',async e=>{
if(e.target.closest('#zoom'))return $('#zoom').remove();
if(e.target.matches('[data-zoom]')){const b=document.createElement('button');b.id='zoom';b.setAttribute('aria-label','Kapat');b.append(e.target.cloneNode());return document.body.append(b)}
const b=e.target.closest('button');if(!b)return;const d=b.dataset;
if(d.go)go(d.go);
else if(d.period){period=d.period;redraw()}else if(d.tab){tab=d.tab;redraw()}else if(d.status){status=d.status;redraw()}
else if(d.theme){cfg().theme=d.theme;await persist();redraw()}
else if(d.day){selDay=d.day;redraw()}
else if(d.month){const [y,m]=month.split('-').map(Number),x=new Date(y,m-1+Number(d.month),1);month=x.getFullYear()+'-'+pad(x.getMonth()+1);selDay=month===today().slice(0,7)?today():month+'-01';redraw()}
else if(d.mood){const day=data.days[selDay]||={};day.mood=day.mood===d.mood?'':d.mood;await persist();redraw()}
else if(d.edit){const t=data.trades.find(x=>x.id===d.edit);if(!t)return;view='form';armed=false;form={...blank(),...t,rules:[...t.rules],errors:[...t.errors],imgs:[...(t.imgs||[])]};for(const k of NUMS)form[k]=t[k]==null?'':String(t[k]).replace('.',',');render();scrollTo(0,0)}
else if(d.act==='del'){if(!armed){armed=true;return redraw()}const t=data.trades.find(x=>x.id===form.id);for(const id of t?.imgs||[])await delImg(id);data.trades=data.trades.filter(x=>x.id!==form.id);await persist();toast('Silindi');go('list')}
else if(d.act==='json')backup().catch(()=>toast('Yedek alınamadı'));
else if(d.act==='csv')csv();
else if(d.act==='addacc'){const id=uid();cfg().accounts.push({id,name:'Hesap '+(cfg().accounts.length+1),cur:'$',start:0});cfg().acc=id;await persist();redraw();toast('Yeni hesap seçildi, adını düzenle')}
else if(view==='form'){
if(d.rmimg){form.imgs=form.imgs.filter(i=>i!==d.rmimg);shots()}
else if(d.dir){form.dir=d.dir;redraw()}
else if(d.sym){form.symbol=d.sym;redraw()}
else for(const k of['tf','setup','emotion','rules','errors'])if(d[k]!=null){if(Array.isArray(form[k])){const i=form[k].indexOf(d[k]);i<0?form[k].push(d[k]):form[k].splice(i,1);b.classList.toggle('on')}else{form[k]=form[k]===d[k]?'':d[k];for(const x of b.parentNode.children)x.classList.toggle('on',x.dataset[k]===form[k])}}}});
let dayTimer;
document.addEventListener('input',e=>{const {f,dayF}=e.target.dataset;
if(f&&view==='form'){form[f]=e.target.value;$('#calc').innerHTML=calc()}
if(dayF){(data.days[selDay]||={})[dayF]=e.target.value;clearTimeout(dayTimer);dayTimer=setTimeout(persist,400)}
if(e.target.id==='q'){q=e.target.value;$('#rows').innerHTML=rows()}});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&idb)persist()});
document.addEventListener('change',async e=>{const t=e.target;
if(t.id==='acc'){cfg().acc=t.value;await persist();redraw()}
if(t.id==='imp'&&t.files[0])restore(t.files[0]);
if(t.id==='pic'){const f=form;for(const file of t.files){try{const id=uid();f.added[id]=await shrink(file);f.imgs.push(id)}catch(x){toast('Görsel okunamadı')}}t.value='';shots()}});
document.addEventListener('submit',async e=>{e.preventDefault();if(e.target.id==='tf')return save();
const a=account(),lines=id=>[...new Set($(id).value.split('\n').map(s=>s.trim()).filter(Boolean))];
a.name=$('#s-name').value.trim()||a.name;a.cur=$('#s-cur').value;a.start=num($('#s-start').value)||0;
Object.assign(cfg(),{risk:num($('#s-risk').value)||0,maxLoss:Math.abs(num($('#s-max').value)||0),setups:lines('#s-setups'),rules:lines('#s-rules'),errors:lines('#s-errors')});
await persist();toast('Ayarlar kaydedildi');redraw()});

(async()=>{try{idb=await openDB();const d=await tx('kv','readonly',s=>s.get('data'));if(d)data={...data,...d,cfg:{...data.cfg,...d.cfg}};render()}
catch(e){$('#view').innerHTML='<div class="card">Telefon depolaması açılamadı. Gizli sekmede olmadığından emin ol.</div>';return}
navigator.storage?.persist?.();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js')})();
