
// ---------- utils ----------
const $=s=>document.querySelector(s)||document.createElement('form'),$$=s=>[...document.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>{const n=parseFloat(String(v??'').replace(/,/g,''));return isFinite(n)?n:null};
const fmt=(v,d=0)=>v==null?'—':Number(v).toLocaleString('zh-TW',{maximumFractionDigits:d,minimumFractionDigits:d});
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
const addMonths=(s,m)=>{if(!s)return '';const [y,mo,d]=s.split('-').map(Number);const t=new Date(y,mo-1+m,d);return t.getFullYear()+'-'+pad(t.getMonth()+1)+'-'+pad(t.getDate())};
const daysTo=s=>{if(!s)return null;const [y,m,d]=s.split('-').map(Number);const t=new Date(y,m-1,d),n=new Date();n.setHours(0,0,0,0);return Math.round((t-n)/864e5)};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const ZONES=[['冰水','var(--ice)'],['冷水','var(--cold)'],['溫水','var(--warm)'],['熱水','var(--hot)'],['滾水','var(--boil)']];
const DEF={spx:5,monthly:15000,budget:300000,far:10,near:3,near5:2,vix1:30,m1:150,sox:15,ld:100,noobs:3,cost:5.85};

// ---------- store ----------
const S={items:{},feed:{},px:{},top20:null,f:{},s50:null};let db=null,base=null,feedCol=null;
const LK='nm-store-v1';

const saveLocal=()=>{try{localStorage.setItem(LK,JSON.stringify(S.items))}catch(e){}};
const put=(id,obj)=>{S.items[id]=obj;saveLocal();render();if(base){base.doc(id).set(obj).catch(e=>setSync('同步失敗，已存本機'))}};
const del=id=>{delete S.items[id];saveLocal();render();if(base)base.doc(id).delete().catch(()=>{})};
// 代號：全形轉半形，去掉誤打的注音、日文、空白（例：2474せ → 2474）；不是數字開頭的就不動
const cleanCode=c=>{const t=String(c??'').normalize('NFKC').trim(),m=t.replace(/[^0-9A-Za-z]/g,'').toUpperCase();return /^\d{4,6}[A-Z]?$/.test(m)?m:t};
const kind=k=>Object.entries(S.items).filter(([i,o])=>o.kind===k).map(([i,o])=>({id:i,...o,...(o.code!=null?{code:cleanCode(o.code)}:{})}));
// 持有中的部位：同帳戶、同代號的多筆買進合成一檔，成本用股數加權平均；各筆原始紀錄留在 lots
function openPos(){const G=new Map();for(const p of kind('pos'))if(!p.xwhy){const k=p.acct+'|'+p.code;G.has(k)?G.get(k).push(p):G.set(k,[p])}
 return [...G.values()].map(L=>{if(L.length===1)return L[0];L.sort((a,b)=>String(a.date||'')<String(b.date||'')?-1:1);
  const q=L.reduce((t,p)=>t+(num(p.qty)||0),0),c=L.reduce((t,p)=>t+(num(p.price)||0)*(num(p.qty)||0),0),uq=k=>[...new Set(L.map(p=>p[k]).filter(Boolean))].join('／'),st=L.map(p=>num(p.stop)).filter(x=>x),due=L.filter(p=>p.cycle&&p.date).sort((a,b)=>addMonths(a.date,+a.cycle)<addMonths(b.date,+b.cycle)?-1:1)[0]||L[0];
  // 停損取最高（最先碰到）的那個，驗收日取最早的那筆
  return {...L[0],name:(L.find(p=>p.name)||{}).name||'',now:(L.findLast(p=>num(p.now)!=null)||{}).now||'',strat:uq('strat'),batch:uq('batch'),tp:uq('tp'),qty:q,price:q?c/q:L[0].price,stop:st.length?String(Math.max(...st)):'',date:due.date,cycle:due.cycle,lots:L}})}
const set=()=>({...DEF,...(S.items.settings||{})});
const setSync=t=>{};


// ---------- price history (feed/px-*) ----------
function series(sym){const o=S.px[sym];if(!o||!o.closes)return [];return Object.keys(o.closes).sort().map(d=>[d,num(o.closes[d])]).filter(x=>x[1]!=null)}
function ma(sym,n,off=0){const a=series(sym);if(a.length<n+off)return null;let t=0;for(let i=a.length-off-n;i<a.length-off;i++)t+=a[i][1];return t/n}
function mdir(sym,n){const a=ma(sym,n),b=ma(sym,n,5);if(a==null||b==null)return null;const r=(a-b)/b;return r>0.001?1:r<-0.001?-1:0}
function last(sym){const a=series(sym);return a.length?{d:a.at(-1)[0],c:a.at(-1)[1],chg:a.length>1?(a.at(-1)[1]/a.at(-2)[1]-1)*100:null,n:a.length}:null}
function pos(sym,c){const r={c,n:series(sym).length};for(const [k,n] of [['m20',20],['m60',60],['m240',240]])r[k]=ma(sym,n);const o=S.px[sym]||{};if(r.m60==null&&num(o.m60est)!=null){r.m60=num(o.m60est);r.est60=true}if(r.m240==null&&num(o.m240est)!=null){r.m240=num(o.m240est);r.est=true}return r}
function align(p){if(!p||p.m20==null||p.m60==null)return {k:null,t:'排列資料不足'};const a=p.m20,b=p.m60,c=p.m240;if(c==null)return a>b?{k:1,t:'月線在季線上・短中多'}:{k:-1,t:'月線在季線下・短中空'};if(a>b&&b>c)return {k:2,t:'多頭排列'};if(a<b&&b<c)return {k:-2,t:'空頭排列'};if(a<b&&b>=c)return {k:-1,t:'高檔轉弱（月線跌破季線、季線仍在年線上）'};if(a>b&&b<=c)return {k:1,t:'低檔轉強（月線站上季線、年線仍在上方）'};return {k:0,t:'均線糾結'}}
const MCALL_D='2026-11-24';function mcLine(d){return (d||'9999')>=MCALL_D?120:130}
function tdAdd(d,n){const ks=Object.keys(S.feed).filter(k=>S.feed[k].taiex!=null).sort();let i=ks.indexOf(d);const out=[];let cur=d;for(let k=1;k<=n;k++){if(i>=0&&i+k<ks.length&&(Date.parse(ks[i+k])-Date.parse(cur))<6*864e5){cur=ks[i+k];out.push([cur,1])}else if(i>=0&&i+k<ks.length){i=-1;let t=new Date(cur+'T12:00:00');do{t=new Date(t.getTime()+864e5)}while(t.getDay()===0||t.getDay()===6);cur=t.toISOString().slice(0,10);out.push([cur,0])}else{let t=new Date(cur+'T12:00:00');do{t=new Date(t.getTime()+864e5)}while(t.getDay()===0||t.getDay()===6);cur=t.toISOString().slice(0,10);out.push([cur,0])}}return out}
function mcEvents(){const ks=Object.keys(S.feed).sort();const ev=[];let prev=null;for(const d of ks){const m=num(S.feed[d].maint);if(m==null)continue;const L=mcLine(d),below=m<L;if(below&&!(prev&&prev.below))ev.push({d,m,L});prev={below}}return ev}
function mcTimeline(d){const t=tdAdd(d,3),w=x=>x[0].slice(5).replace('-','/')+(x[1]?'':'*');return {t1:t[0],t2:t[1],t3:t[2],html:`T 日 ${d.slice(5).replace('-','/')} 收盤跌破 → T+1 ${w(t[0])} 籌錢 → <b>T+2 ${w(t[1])} 補繳期限</b> → <b style="color:var(--boil)">T+3 ${w(t[2])} 開盤斷頭</b>`+(t.some(x=>!x[1])?'<span class="note">（* 為推估日，只跳過週末，遇國定假日順延）</span>':'')}}
function mcHtml(){const ev=mcEvents();const L=mcLine(new Date(Date.now()+8*36e5).toISOString().slice(0,10));let h=`<p class="note" style="margin:6px 0 0">追繳線：2026/11/24 起整戶擔保維持率由 130% 下修為 <b>120%</b>（之前為 130%）。T 日收盤低於追繳線 → 券商盤後通知 → T+2 補繳期限 → 仍不足則 T+3 開盤起處分擔保品。此處用的是全市場合併維持率，個人帳戶以自己的整戶維持率為準。</p>`;
 h+=ev.length?'<p class="note" style="margin:6px 0 0"><b>追繳觸發紀錄：</b></p>'+ev.slice(-5).reverse().map(e=>`<p class="note" style="margin:2px 0">${e.d}（${fmt(e.m,1)}%＜${e.L}%）：${mcTimeline(e.d).html}</p>`).join(''):`<p class="note" style="margin:6px 0 0">追繳觸發紀錄：目前資料中全市場維持率未曾低於追繳線（現行 ${L}%）。</p>`;return h}
function mmState(m,d){m=num(m);const L=mcLine(d||new Date(Date.now()+8*36e5).toISOString().slice(0,10));return m==null?'':m<L?'強制斷頭，系統性賣壓，極度恐慌':m<130?'低於舊制 130%，新制 120% 才追繳，賣壓逼近':m<140?'大量融資戶接近追繳區，多殺多風險升高':m<150?'融資戶開始承壓，市場有下行風險':m<166?'介於 150–166%，壓力漸增':'融資戶持股無壓力'}
function strength(p){const st=maState(p),al=align(p);if(st.lv==null)return '資料累積中';const sc=(3-st.lv)+(al.k??0);return sc>=4?'強勢':sc>=2?'偏強':sc>=0?'轉弱':sc>=-1?'弱勢':'極弱'}
// ---------- feed (auto data) ----------
const latestFeed=()=>{const ks=Object.keys(S.feed).sort();return ks.length?S.feed[ks.at(-1)]:null};
const FIELDS=['twvix','twd','twdchg','fiNet','fiStreak','fiFut','fiFutChg','spx','spxdd','ndx','dji','soxchg','adr','dxychg','gold','oil','us10y','taiex','otc','dS','dM','dL','ma10m','ma1y','ma2y','ma5y','ma10y','top100','maint','vix','soxdd','limitDown'];
// 當天還沒公布的項目（維持率、5／10 年線）先沿用最近一天，並記下日期 v.cf
function carry(v){if(!v||!v.date)return v;for(const k of ['maint','ma5y','ma10y']){if(v[k]!=null&&v[k]!=='')continue;const ds=Object.keys(S.feed).filter(d=>d<v.date).sort().reverse().slice(0,3);for(const d of ds){const x=num(S.feed[d][k]);if(x!=null){v[k]=x;(v.cf=v.cf||{})[k]=d;break}}}return v}
const cfT=(v,k)=>v&&v.cf&&v.cf[k]?`（沿用 ${v.cf[k].slice(5).replace('-','/')}，當天尚未公布）`:'';
// 網頁內加權日線只有約 1 年，較長的均線改用長期歷史（feed/lead）
function leadMa(n){const L=leadSeries(),a=L?L.tx.filter(x=>x):[];return a.length>=n?a.slice(-n).reduce((s,x)=>s+x,0)/n:null}
function merged(){ // today's values: manual draft > feed
 const d=S.items['draft']||{},f=latestFeed()||{},out={date:d.date||f.date||today()},src={};
 for(const k of FIELDS){if(d[k]!==undefined&&d[k]!==''){out[k]=d[k];src[k]='man'}else if(f[k]!=null&&f[k]!==''){out[k]=f[k];src[k]='auto'}}
 out.otc10y=d.otc10y??f.otc10y??false;out.fund=d.fund??f.fund??false;if(f.fund&&d.fund===undefined)src.fund='auto';
 out.mind=!!d.mind;out.obs=d.obs??'';
 if((out.limitDown==null||out.limitDown==='')&&f.limitDownTse!=null){out.limitDown=f.limitDownTse;src.limitDown='auto';out.ldPart=true}
 {const lv=last('VIX');if(lv&&src.vix!=='man'){out.vix=lv.c;src.vix='calc';out.vixDate=lv.d}}
 // fill from price history of TAIEX when missing
 const T='TAIEX',calc=(k,val)=>{if((out[k]==null||out[k]==='')&&val!=null){out[k]=k[0]==='d'?val:+val.toFixed(2);src[k]='calc'}};
 const lt=last(T);if(lt&&lt.d===out.date)calc('taiex',lt.c);
 calc('ma10m',ma(T,200));
 const ch=(sym,n=21,abs)=>{const a=series(sym);if(a.length<n+1)return null;const x=a.at(-1)[1],y=a.at(-1-n)[1];return abs?x-y:(x/y-1)*100},dd=(sym,n=63)=>{const a=series(sym).slice(-n);if(!a.length)return null;const h=Math.max(...a.map(z=>z[1]));return (1-a.at(-1)[1]/h)*100},lc=sym=>{const l=last(sym);return l&&l.chg!=null?l.chg:null};
 calc('dxychg',ch('DXY',21,1));calc('gold',ch('GOLD'));calc('oil',ch('OIL'));calc('us10y',last('TNX')?.c);calc('twd',last('TWD')?.c);calc('twdchg',ch('TWD'));calc('spxdd',dd('SPX'));calc('soxdd',dd('SOX'));calc('spx',lc('SPX'));calc('ndx',lc('IXIC'));calc('dji',lc('DJI'));calc('soxchg',lc('SOX'));calc('ma1y',ma(T,240));calc('ma2y',ma(T,480)??leadMa(480));calc('dS',mdir(T,10));calc('dM',mdir(T,50));calc('dL',mdir(T,200));
 carry(out);return {v:out,src};
}

// ---------- engine ----------
function triCalc(v,n,noObs){const c=num(v.taiex),m2=num(v.ma2y),m5=num(v.ma5y),m10=num(v.ma10y),vix=num(v.vix),mt=num(v.maint);let cy=null;try{cy=cyc3('TAIEX')}catch(e){}
 const lows=cy?cy.lows:0,all=!!(cy&&cy.all);
 const b1=[[c&&m2&&c<=m2*1.02,'加權來到 2 年線'],[lows>=2,`接近三循環集中點（${lows}／3）`],[vix!=null&&vix>40,'VIX 升破 40']].filter(x=>x[0]).map(x=>x[1]);
 const b2=[[c&&m5&&c<=m5*1.02,'加權來到 5 年線'],[vix!=null&&vix>45,'VIX 破 45'],[mt!=null&&mt<140,'維持率殺破 140'],[(noObs??0)>=3,'觀察類股連續缺席']];const b2s=b2.filter(x=>x[0]).map(x=>x[1]);
 const b3=[[c&&m10&&c<=m10*1.02,'加權來到 10 年線'],[mt!=null&&mt<135,'維持率破 135'],[vix!=null&&vix>=50,'VIX 50 以上'],[!!v.fund,'國安基金進場'],[all,'三循環集中區']];const b3s=b3.filter(x=>x[0]).map(x=>x[1]);
 const t1=(c&&m2&&c<=m2*1.02)||(n>=1&&b1.length>0),t2=(c&&m5&&c<=m5*1.02)||b2s.length>=2,t3=(c&&m10&&c<=m10*1.02)||(n>=4&&b3s.length>=2);
 return {tri:[!!t1,!!t2,!!t3],why:[b1,b2s,b3s]}}
// 近期紀錄：用「當天為止」的資料重新判定當天的水溫與亮燈（美股取台股當天以前的收盤）
const EVC={};
function evalAt(h,m){const D=h.date,ck=JSON.stringify([h,set(),Object.keys((S.px.TAIEX||{}).closes||{}).length,Object.keys((S.px.SOX||{}).closes||{}).length,(S.b50||{}).upd,((S.lead||{}).d||[]).length,(S.obs||{}).upd,Object.keys((S.obs||{}).days||{}).length]);if(D!==m.date&&EVC[D]&&EVC[D].k===ck)return EVC[D].r;const r=evalAt0(h,m);EVC[D]={k:ck,r};return r}
function evalAt0(h,m){const D=h.date;if(D===m.date){const v={...m};for(const k in h)if((v[k]==null||v[k]==='')&&h[k]!=null)v[k]=h[k];return {v,e:evaluate(v)}}
 const K={px:S.px,feed:S.feed,lead:S.lead,w20y:S.w20y,usWeak:S.usWeak,usLv:S.usLv};
 try{const cut=(o,us)=>{if(!o||!o.closes)return o;const c={};for(const d in o.closes)if(us?d<D:d<=D)c[d]=o.closes[d];return {closes:c}};
  S.px={...K.px,TAIEX:cut(K.px.TAIEX)};for(const k of ['SOX','IXIC','SPX','DJI','VIX'])S.px[k]=cut(K.px[k],1);
  S.feed={};for(const d in K.feed)if(d<=D)S.feed[d]=K.feed[d];
  if(K.lead&&K.lead.d){let n=K.lead.d.findIndex(d=>d>D);if(n<0)n=K.lead.d.length;const a=Math.max(0,n-2450);S.lead={...K.lead,d:K.lead.d.slice(a,n),tx:K.lead.tx.slice(a,n),tp:K.lead.tp.slice(a,n)}}
  const v=carry({...h}),set0=(k,x)=>{if((v[k]==null||v[k]==='')&&x!=null)v[k]=x},dd=y=>{const a=series(y).slice(-63);return a.length?(1-a.at(-1)[1]/Math.max(...a.map(z=>z[1])))*100:null};
  set0('vix',(last('VIX')||{}).c);set0('ma10m',ma('TAIEX',200)??leadMa(200));set0('ma1y',ma('TAIEX',240)??leadMa(240));set0('ma2y',leadMa(480));set0('ma5y',leadMa(1200));set0('ma10y',leadMa(2400));
  set0('dS',mdir('TAIEX',10));set0('dM',mdir('TAIEX',50));set0('dL',mdir('TAIEX',200));set0('soxdd',dd('SOX'));set0('spxdd',dd('SPX'));
  {const B=S.b50,i=B&&B.d?B.d.indexOf(D):-1;set0('top100',i>=0&&B.n[i]>=30?Math.round(B.lo[i]/B.n[i]*100):0)}
  S.w20y=null;const lv=['SOX','IXIC','SPX','DJI'].map(y=>{const L=last(y);return L?brk(pos(y,L.c)):null}).filter(x=>x!=null);S.usLv=lv;S.usWeak=lv.filter(x=>x.q).length>=3;
  return {v,e:evaluate(v)}}finally{Object.assign(S,K)}}
function evaluate(v){
 const s=set(),c=num(v.taiex),L=num(v.ma10m);
 const dS=v.dS===''||v.dS==null?null:+v.dS,dM=v.dM===''||v.dM==null?null:+v.dM,dL=v.dL===''||v.dL==null?null:+v.dL;
 const p=c&&L?(c-L)/L*100:null;
 let z=null,zwhy='';
 if(p!=null||dL!=null){
  const far=s.far,near=s.near;
  if(dL===-1&&(p==null||p<=-far)&&dS!==1&&dM!==1)z=0;
  else if(dL===1&&dM===1&&dS===1&&p!=null&&p>=far)z=4;
  else if(dL===-1||(p!=null&&p<-near))z=1;
  else if(dL===1&&p!=null&&p>near)z=3;
  else if(p!=null&&p>=far)z=3;else if(p!=null&&p<=-far)z=1;else z=2;
  const ar=x=>x==null?'？':x>0?'↑':x<0?'↓':'→';
  zwhy=`10日${ar(dS)}　10週${ar(dM)}　10月${ar(dL)}`+(p!=null?`　價格距 10 月線 ${p>0?'+':''}${p.toFixed(1)}%`:'');
 }
 const vix=num(v.vix),mt=num(v.maint),m5=num(v.ma5y),m10=num(v.ma10y),m2=num(v.ma2y),m1=num(v.ma1y);
 const hist=kind('snap').sort((a,b)=>a.date<b.date?1:-1);
 let noObs=0;const obsToday=num(v.obs);if(obsToday===0)noObs=1;for(const h of hist){if(h.date===v.date)continue;if(num(h.obs)===0&&noObs>0)noObs++;else break}noObs=Math.max(noObs,obsStreak(v.date).n);
 const L1=z===0;
 const r50=((S.s50&&S.s50.list)||[]).map((x,i)=>w50row(x,i+1)).filter(q=>q.c&&q.L.m240),b50=r50.length?Math.round(r50.filter(q=>q.c<q.L.m240).length/r50.length*100):null;
 const OM=S.otcma||{},otcC=num(v.otc)??num(OM.bc),otcAuto=OM.b1000&&otcC?(otcC>OM.b1000?false:null):null;
 const otc10=!!v.otc10y;
 const top=num(v.top100)??b50;const L2=(c&&m5&&c<=m5*(1+s.near5/100))||(top??0)>=30||(S.w20y??0)>=30||otc10;const L2s=c&&m10&&c<m10;
 const L3=mt!=null&&mt<s.m1;const L3s=mt!=null&&mt<140;
 const L4=(vix!=null&&vix>s.vix1)||noObs>=s.noobs||(num(v.limitDown)??0)>=s.ld;const L4s=vix!=null&&vix>40;
 const L5=(num(v.soxdd)??0)>=s.sox||(num(v.spxdd)??0)>=s.spx||!!S.usWeak||!!v.fund;const L5s=!!v.fund;
 const lamps=[[L1,false,'1 水溫','進入冰水區'],[L2,L2s,'2 位置','5 年線、權值股破年線'],[L3,L3s,'3 壓力','維持率 <'+s.m1],[L4,L4s,'4 情緒',L4?[vix!=null&&vix>s.vix1?'VIX '+vix.toFixed(1)+' >'+s.vix1:'',noObs>=s.noobs?'連 '+noObs+' 天無觀察類股':'',(num(v.limitDown)??0)>=s.ld?'跌停 '+num(v.limitDown)+' 家 ≥'+s.ld:''].filter(Boolean).join('、'):'VIX >'+s.vix1+'、無觀察類股、跌停 ≥'+s.ld+' 家'],[L5,L5s,'5 外部','國際指數同步走弱、國安基金']];
 const n=lamps.filter(x=>x[0]).length;
 const F=(x,d=0)=>x==null||x===''?'無資料':fmt(num(x),d),pc=(a,b)=>a&&b?((a/b-1)*100>0?'+':'')+((a/b-1)*100).toFixed(1)+'%':'無資料',ld=num(v.limitDown);
 const cond=[
  ['1 水溫',L1,false,[[z===0,'水溫進入冰水區（10 月線下彎、價格遠低於 10 月線）',z==null?'無資料':ZONES[z][0]]],[]],
  ['2 位置',L2,L2s,[[!!(c&&m5&&c<=m5*(1+s.near5/100)),'加權跌到 5 年線上方 '+s.near5+'% 以內','距 5 年線 '+pc(c,m5)+(v.cf&&v.cf.ma5y?'（均線用 '+v.cf.ma5y.slice(5).replace('-','/')+'）':'')],[(top??0)>=30,num(v.top100)!=null?'前 100 大權值股 ≥30% 跌破長均線（手動）':'前 50 大權值股 ≥30% 跌破年線（原則為前 100 大）',top==null?'無資料':top+'%'+(num(v.top100)==null&&r50.length?'（'+r50.filter(q=>q.c<q.L.m240).length+'／'+r50.length+' 檔）':'')],[otc10,'櫃買跌破 10 年線',otc10?'是（手動勾選）':otcAuto===false?`否：櫃買 ${fmt(otcC,1)}，4 年線 ${fmt(num(OM.b1000),1)}；10 年線更低`:OM.b1000?`櫃買 ${fmt(otcC,1)} 已低於 4 年線 ${fmt(num(OM.b1000),1)}，請確認 10 年線`:'無資料']],[[!!L2s,'強亮：加權跌破 10 年線','距 10 年線 '+pc(c,m10)+(v.cf&&v.cf.ma10y?'（均線用 '+v.cf.ma10y.slice(5).replace('-','/')+'）':'')]]],
  ['3 壓力',L3,L3s,[[L3,'融資維持率（上市櫃合併）<'+s.m1+'%'+((S.feed[v.date]||{}).maintSrc&&!/yudayuyu/.test((S.feed[v.date]||{}).maintSrc)?'（⚠ 非 GitHub，備援）':''),F(mt,1)+(mt!=null?'%'+cfT(v,'maint')+'・'+mmState(mt,v.date):'')]].concat((()=>{const fd=S.feed[v.date]||{};const a=fd.mcnt,t=fd.mtot;return a&&t?[[false,'參考：個股估算維持率 <130% 的檔數',a[0]+'／'+t+' 檔（'+Math.round(a[0]/t*100)+'%）'],[false,'參考：<150% 的檔數',a[2]+'／'+t+' 檔'],...(fd.maintIstock?[[false,'參考：istock 上市大盤維持率',fd.maintIstock+'%']]:[])]:[]})()),[[!!L3s,'強亮：維持率 <140%',F(mt,1)+(mt!=null?'%'+cfT(v,'maint'):'')]]],
  ['4 情緒',L4,L4s,[[vix!=null&&vix>s.vix1,'美國 VIX >'+s.vix1,F(vix,1)],[noObs>=s.noobs,'連續 '+s.noobs+' 天無觀察類股',noObs+' 天'],[(ld??0)>=s.ld,'上市櫃跌停 ≥'+s.ld+' 家',F(ld)+(ld!=null?' 家':'')]],[[!!L4s,'強亮：美國 VIX >40',F(vix,1)]]],
  ['5 外部',L5,L5s,[[(num(v.soxdd)??0)>=s.sox,'費半距近 3 月高點跌 ≥'+s.sox+'%',v.soxdd==null?'無資料':'-'+num(v.soxdd).toFixed(1)+'%'],[(num(v.spxdd)??0)>=s.spx,'S&P 500 距高點跌 ≥'+s.spx+'%',v.spxdd==null?'無資料':'-'+num(v.spxdd).toFixed(1)+'%'],[!!S.usWeak,'美股四大指數 ≥3 檔跌破季線',S.usWeak?'是':'否'],[!!v.fund,'國安基金進場',v.fund?'已進場':'未進場']],[[!!L5s,'強亮：國安基金進場',v.fund?'已進場':'未進場']]]];
 // triangle batches
 const TC=triCalc(v,n,noObs),tri=TC.tri;
 let verdict,state,act=[];
 if(n>=3){const k=tri.lastIndexOf(true);const zn=z==null?'':ZONES[z][0];verdict=k>=0?`出手：左側三角型第 ${k+1} 批條件成立`:z===0?'出手準備：冰水強訊號，等三角型觸發':`出手準備：儀表板 ${n} 層亮，水溫${zn||'未定'}，等三角型觸發`;state=n===5?'五層全亮':z===0?'冰水強訊號':`儀表板強訊號（亮 ${n} 層）・水溫${zn}，尚未進入冰水`;act.push('三角型（指數）20／30／50：'+tri.map((t,i)=>`第${i+1}批${t?'✓':'—'}`).join('　'));act.push('個股用菱型 20／50／30；先檢查觀察名單裡的結構三問與五警訊。');act.push('大跌事件請到「左側」分頁做六型態分類與決策七問。')}
 else if(z===4){verdict='轉：右側活躍，檢查停利與下一棒';state='滾水・右側非常態';act.push('左側不加碼；右側部位依型態檢查移動／百分比／再平衡停利。');if(noObs>=2)act.push('連續無觀察類股，可能進入上方過渡帶：停止新進場。')}
 else if(n>=1||(z>=3&&noObs>=2)){verdict='今天不交易';state=n>=1?`警戒（亮 ${n} 層）`:'上方過渡帶';act.push('只暫停出手：觀察名單、每週檢視、每月現金流照常。');if(n>=1)act.push('左側先準備現金，現金流依年線、2 年線升檔。')}
 else if(z==null){verdict='輸入今天的數據';state=''}
 else{verdict='等：常態，維持紀律';state=`常態・${ZONES[z][0]}`;act.push('左側等待，現金流走常態檔；'+(S.act&&S.act.cut?'右側暫停新進場（每日行動卡減碼中）。':'右側照型態一／二／三操作。'))}
 {const J=innerCalc();if(J&&J.tot>=2)act.push(`台股內部 ${J.tot}／3 組亮燈（分歧、廣度、輪動）：非常態早期徵兆（見「領先指標」分頁）。`)}
 {const I=intlCalc();if(I&&I.weak>=3&&!I.txBelow)act.push(`國際已提前轉弱（${I.weak}／${I.n} 項），加權仍在季線上：依 2022 年經驗台股可能跟進修正（見「領先指標」分頁）。`)}
 {const LC=leadCalc(),t=LC&&LC.top;if(t&&t.n>=240)act.push(`櫃買已先跌破${t.nm}、加權未破：大盤轉弱的提前警告（見「領先指標」分頁的櫃買領先訊號）。`)}
 if(n<3&&tri[0])act.unshift(`三角型第一批（指數 20%）條件成立：${TC.why[0].join('、')||'加權來到 2 年線'}。目的是先進場開始參與，不是賺最多。`);
 if(v.mind)act.unshift('你勾了 5D 心態警訊：先降低部位，不要加碼。');
 // cash tier
 let tier=null;if(c&&m1){tier=z===0&&n>=3?3:(m2&&c<m2)?2:c<m1?1:0}
 return {z,zwhy,lamps,cond,n,verdict,state,act,tier,p,noObs};
}


let KSYM=null,KNM='',KMODE='d',KV=null,KB=[];
// 日、週、月 K 可開關的均線（用各週期收盤價計算），圖上只畫這裡列的線；開關狀態存在瀏覽器
const KPMA={d:[[20,'#f4c542'],[60,'#5aa9ff'],[240,'#c38bff']],w:[[12,'#3ee6f0'],[20,'#ff9f43'],[40,'#ff8fd0']],m:[[3,'#ff8fd0'],[12,'#3ee6f0']]},KPU={d:'日',w:'週',m:'月'};
let KPOFF=(()=>{try{return new Set(JSON.parse(localStorage.getItem('kMaOff')||'[]'))}catch(e){return new Set()}})();
const kpOn=()=>(KPMA[KB.per]||[]).filter(([n])=>!KPOFF.has(KB.per+n));
const kWk=d=>{const t=new Date(d+'T00:00:00');t.setDate(t.getDate()-((t.getDay()+6)%7));return t.toISOString().slice(0,10)},kMo=d=>d.slice(0,7);
function kpBar(){const L=KPMA[KB.per];if(!L)return '';const z=KB.bars.at(-1)||{};return `<div class="seg row" id="k-pma" style="gap:6px;margin-bottom:6px"><span class="note">均線</span>${L.map(([n,c])=>{const on=!KPOFF.has(KB.per+n),v=z['p'+n];return `<button type="button" data-kpma="${KB.per+n}" aria-pressed="${on}" style="background:none;color:${on?c:'var(--mut)'};border-color:${on?c:'var(--line)'}">${n}${KPU[KB.per]} ${v==null?'資料不足':fmt(v,v<100?2:0)}</button>`}).join('')}</div>`}
function vixObs(x){if(x==null)return '尚無資料';const b=VIXB.find(z=>x<z[0]);return `目前 ${x.toFixed(2)}，屬「${b[1]}」區：${b[2]}`}
function vixBands(x){const lab=['&lt;15','15–20','20–30','30–40','&gt;40'];return `<div style="display:grid;grid-template-columns:4.2em 5em minmax(0,1fr);gap:4px 8px;margin:0 0 8px;padding:8px 0;font-size:13px;border-bottom:1px solid var(--line)">${VIXB.map((b,i)=>{const on=x!=null&&x<b[0]&&(i===0||x>=VIXB[i-1][0]);return `<span style="background:${b[3]};color:#0b1433;border-radius:4px;text-align:center;font-weight:700;${on?'outline:2px solid var(--ink)':''}">${lab[i]}</span><b style="${on?'color:var(--ink)':'color:var(--mut)'}">${b[1]}</b><span style="${on?'color:var(--ink)':'color:var(--mut)'}">${b[2]}${i===3?'（亮第 4 層燈）':i===4?'（第 4 層強亮、三角型第 1 批條件）':''}</span>`}).join('')}</div>`}
function kBars(sym,mode){
 const a=series(sym),O=(S.px[sym]||{}).ohlc||{},VO=(S.px[sym]||{}).vol||{},v=a.map(x=>x[1]);
 const roll=n=>v.map((_,i)=>i+1>=n?v.slice(i+1-n,i+1).reduce((x,y)=>x+y,0)/n:null);
 const isBK=/^(BK|RC)/.test(String(sym)),M=isBK?{m20:roll(13),m60:roll(52),m240:roll(104)}:{m20:roll(20),m60:roll(60),m240:roll(240)};
 let real=0;const day=a.map(([d,c],i)=>{const r=O[d],vl=VO[d]??null;if(r){real++;return {d,i,vl,o:r[0],h:r[1],l:r[2],c:r[3]}}const p=i?v[i-1]:c;return {d,i,vl,o:p,h:Math.max(p,c),l:Math.min(p,c),c}});
 let bars=day;
 const kf=mode==='w'?kWk:mode==='m'?kMo:null;
 if(kf){bars=[];let cur=null;day.forEach(b=>{const k=kf(b.d);if(!cur||cur.k!==k){if(cur)bars.push(cur);cur={...b,k}}else{cur.h=Math.max(cur.h,b.h);cur.l=Math.min(cur.l,b.l);cur.c=b.c;cur.d=b.d;cur.i=b.i;if(b.vl!=null)cur.vl=(cur.vl||0)+b.vl}});if(cur)bars.push(cur)}
 {const n=kf?10:20;bars.forEach((b,i)=>{b.va=null;if(i+1<n)return;let t=0;for(let j=i+1-n;j<=i;j++){if(bars[j].vl==null)return;t+=bars[j].vl}b.va=t/n})}
 // 均線；加權與櫃買的日線只有約 1 年，前面不足的部分用長期收盤（feed/lead）補
 const per=kf?mode:isBK?'w':'d';{const pk={d:d=>d,w:kWk,m:kMo}[per],L=S.lead,q=L&&L.d&&(sym==='TAIEX'?L.tx:sym==='TPEX'?L.tp:null),pre=[];
  if(q&&bars.length){const d0=day[0].d,k1=pk(d0);let k0=null;L.d.forEach((d,i)=>{if(d>=d0||!q[i])return;const k=pk(d);if(k===k1)return;if(k===k0)pre[pre.length-1]=q[i];else{pre.push(q[i]);k0=k}})}
  const c=pre.concat(bars.map(b=>b.c)),o=pre.length;for(const [n] of KPMA[per])bars.forEach((b,i)=>{const e=o+i+1;b['p'+n]=e>=n?c.slice(e-n,e).reduce((x,y)=>x+y,0)/n:null})}
 return {bars,M,real,n:a.length,v,per};
}
function hxAttr(xs,ts,y0,y1){return ` data-hx="${esc(JSON.stringify({x:xs.map(v=>+(+v).toFixed(1)),t:ts,y0,y1}))}"`}
{const hxOf=sv=>{let H=sv.__hx;if(!H||sv.__hxs!==sv.getAttribute('data-hx')){try{H=JSON.parse(sv.getAttribute('data-hx'))}catch(e){return null}sv.__hx=H;sv.__hxs=sv.getAttribute('data-hx')}return H};
 const drawAt=(sv,vx)=>{const H=hxOf(sv);if(!H||!H.x.length)return;const vb=sv.viewBox.baseVal;let k=0,b=1e9;H.x.forEach((x,i)=>{const d=Math.abs(x-vx);if(d<b){b=d;k=i}});
  let g=sv.querySelector('g.hxg');if(!g){g=document.createElementNS('http://www.w3.org/2000/svg','g');g.setAttribute('class','hxg');g.setAttribute('pointer-events','none');sv.appendChild(g)}
  const fs=Math.max(11,vb.width/(innerWidth<600?26:55)),txt=String(H.t[k]),lines=txt.split('\n'),tw=Math.max(...lines.map(l=>[...l].reduce((s,c)=>s+(c.charCodeAt(0)>255?fs:fs*.58),0)))+fs,th=lines.length*fs*1.25+fs*.5,x=H.x[k],right=x+tw+8>vb.x+vb.width,bx=Math.max(vb.x+2,right?x-tw-6:x+6),by=(H.y0??vb.y)+2;
  g.innerHTML=`<line x1="${x}" x2="${x}" y1="${H.y0??vb.y}" y2="${H.y1??(vb.y+vb.height)}" stroke="#ffffff" stroke-opacity=".6" stroke-dasharray="3 3"/><rect x="${bx}" y="${by}" width="${tw}" height="${th}" rx="4" fill="rgba(11,20,51,.92)" stroke="rgba(255,255,255,.25)"/>`+lines.map((l,i)=>`<text x="${bx+fs*.5}" y="${by+fs*1.1+i*fs*1.25}" font-size="${fs}" fill="#fff" font-weight="${i?400:700}">${esc(l)}</text>`).join('')};
 const peers=sv=>{const l=sv.getAttribute('data-hxl');return l?[...document.querySelectorAll(`svg[data-hxl="${l}"]`)]:[sv]};
 const draw=(sv,cx)=>{const vb=sv.viewBox.baseVal,r=sv.getBoundingClientRect();if(!r.width)return;const vx=vb.x+(cx-r.left)/r.width*vb.width;peers(sv).forEach(p=>drawAt(p,vx))};
 document.addEventListener('pointermove',e=>{const sv=e.target.closest&&e.target.closest('svg[data-hx]');if(sv)draw(sv,e.clientX)},{passive:true});
 document.addEventListener('pointerdown',e=>{const sv=e.target.closest&&e.target.closest('svg[data-hx]');if(sv)draw(sv,e.clientX)},{passive:true});
 document.addEventListener('pointerout',e=>{if(e.pointerType!=='mouse')return;const sv=e.target.closest&&e.target.closest('svg[data-hx]');if(sv&&!sv.contains(e.relatedTarget)&&!(e.relatedTarget&&e.relatedTarget.closest&&e.relatedTarget.closest('svg[data-hxl]')&&sv.getAttribute('data-hxl')))peers(sv).forEach(p=>{const g=p.querySelector('g.hxg');if(g)g.remove()})})}
const vUnit=()=>/^K/.test(String(KSYM))?'張':'億';
const vNum=v=>vUnit()==='張'?(v>=1e4?(v/1e4).toFixed(v>=1e5?1:2)+' 萬張':fmt(v,0)+' 張'):fmt(v,v<100?1:0)+' 億';
const vTxt=v=>(vUnit()==='張'?'成交量 ':'成交額 ')+vNum(v);
function volSvg(B,x,bw,W,H,PL,PR,PB0,VH,FS){const gap=FS*2.7,base=H-PB0,h=VH-gap,mx=Math.max(...B.map(b=>b.vl||0),1),y=v=>base-v/mx*h;let d='',pen=false;
 B.forEach((b,i)=>{if(b.va==null){pen=false;return}d+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(b.va).toFixed(1);pen=true});
 return `<line x1="${PL}" x2="${W-PR}" y1="${base}" y2="${base}" stroke="var(--line)"/><text x="${PL}" y="${base-h-4}" font-size="${FS}" fill="var(--mut)">${vUnit()==='張'?'成交量':'成交額'}</text><text x="${W-PR+4}" y="${base-h+FS*.8}" font-size="${FS*.92}" fill="var(--mut)">${vNum(mx).replace(' ','')}</text>`+
 B.map((b,i)=>b.vl?`<rect x="${(x(i)-bw*.36).toFixed(1)}" y="${y(b.vl).toFixed(1)}" width="${Math.max(.8,bw*.72).toFixed(1)}" height="${Math.max(.5,base-y(b.vl)).toFixed(1)}" fill="${b.c>=b.o?'#ff5a5f':'#2ecc71'}" fill-opacity=".75"/>`:'').join('')+(d?`<path d="${d}" fill="none" stroke="#ffd98a" stroke-width="1.3"/>`:'')}
function kSvg(){
 const {bars}=KB,[s0,s1]=KV,B=bars.slice(s0,s1);if(!B.length)return '';
 const all=[...B.flatMap(b=>[b.h,b.l]),...kpOn().flatMap(([n])=>B.map(b=>b['p'+n]).filter(x=>x!=null)),...(String(KSYM).startsWith('RC')&&KMODE!=='m'?(()=>{const k=rcItem(KSYM.slice(2))||{};return [...(k.next||[]).map(n=>n.v),k.box?k.box.upper:null].filter(v=>v!=null)})():[])];
 const nar=innerWidth<600,FS=nar?20:11;const lo=Math.min(...all),hi=Math.max(...all),hasV=B.some(b=>b.vl),VH=hasV?(nar?170:90):0,PB0=nar?34:22,W=720,H=(nar?640:320)+VH,PL=6,PR=nar?96:58,PT=10,PB=PB0+VH,N=B.length,bw=(W-PL-PR)/N;
 const x=i=>PL+bw*(i+.5),y=q=>PT+(H-PT-PB)*(1-(q-lo)/((hi-lo)||1));
 const line=(a,col)=>{let d='',pen=false;a.forEach((q,i)=>{if(q==null){pen=false;return}d+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(q).toFixed(1);pen=true});return d?`<path d="${d}" fill="none" stroke="${col}" stroke-width="1.4"/>`:''};
 const ticks=[0,.25,.5,.75,1].map(t=>lo+(hi-lo)*t);
 const hiB=B.reduce((m,b,i)=>b.h>B[m].h?i:m,0),loB=B.reduce((m,b,i)=>b.l<B[m].l?i:m,0);
 const lab=B.map((b,i)=>[i,b.d.slice(0,7)]).filter((z,i,arr)=>i===0||z[1]!==arr[i-1][1]);const step=Math.ceil(lab.length/8);
 return `<svg id="k-svg" data-hxl="k" viewBox="0 0 ${W} ${H}"${hxAttr(B.map((b,i)=>x(i)),B.map(b=>`${b.d}
開 ${fmt(b.o,b.o<100?2:0)}　高 ${fmt(b.h,b.h<100?2:0)}
低 ${fmt(b.l,b.l<100?2:0)}　收 ${fmt(b.c,b.c<100?2:0)}${b.vl!=null?'\n'+vTxt(b.vl)+(b.va?`（均量 ${(b.vl/b.va).toFixed(1)} 倍）`:''):''}${kpOn().map(([n])=>b['p'+n]==null?'':`\n${n} ${KPU[KB.per]}線 ${fmt(b['p'+n],b['p'+n]<100?2:0)}`).join('')}`),PT,H-PB0)} style="width:100%;height:auto;display:block;touch-action:none;cursor:grab" role="img" aria-label="${esc(KNM)} K線">
 ${ticks.map(t=>`<line x1="${PL}" x2="${W-PR}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${W-PR+4}" y="${y(t)+4}" font-size="${FS}" fill="var(--mut)">${fmt(t,t<100?2:0)}</text>`).join('')}
 ${lab.filter((_,k)=>k%step===0).map(([i,m])=>`<text x="${x(i)}" y="${H-8}" font-size="${FS}" fill="var(--mut)">${m.slice(2).replace('-','/')}</text>`).join('')}
 ${B.map((b,i)=>{const up=b.c>=b.o,col=up?'#ff5a5f':'#2ecc71';return `<line x1="${x(i)}" x2="${x(i)}" y1="${y(b.h)}" y2="${y(b.l)}" stroke="${col}"/><rect x="${x(i)-bw*.36}" y="${y(Math.max(b.o,b.c))}" width="${Math.max(.8,bw*.72)}" height="${Math.max(1,Math.abs(y(b.o)-y(b.c)))}" fill="${col}"/>`}).join('')}
 ${kpOn().map(([n,c])=>line(B.map(b=>b['p'+n]),c)).join('')}
 ${hasV?volSvg(B,x,bw,W,H,PL,PR,PB0,VH,FS):''}
 ${KMODE==='m'?'':String(KSYM).startsWith('BK')?bbSvg(B,x,y,W,PR,PT,FS):String(KSYM).startsWith('RC')?rcSvg(B,x,y,W,H,PR,PT,PB,FS):''}
 <text x="${Math.min(x(hiB),W-PR-30)}" y="${Math.max(12,y(B[hiB].h)-4)}" font-size="${FS}" fill="#ff5a5f" text-anchor="middle">高 ${fmt(B[hiB].h,B[hiB].h<100?2:0)}</text>
 <text x="${Math.min(x(loB),W-PR-30)}" y="${Math.min(H-PB+12,y(B[loB].l)+13)}" font-size="${FS}" fill="#2ecc71" text-anchor="middle">低 ${fmt(B[loB].l,B[loB].l<100?2:0)}</text>
 </svg><div class="note" style="display:flex;justify-content:space-between;font-size:12px"><span>${B[0].d} ～ ${B.at(-1).d}</span><span>${N} 根</span></div>`;
}
function kNoteVix(){const {v,M}=KB;if(!v.length)return '<p class="note">尚無資料。</p>';const c=v.at(-1),p=v.at(-2),m20=M.m20.at(-1),n=v.length;
 const d1=p?(c/p-1)*100:null,d5=n>5?(c/v.at(-6)-1)*100:null,lo=Math.min(...v.slice(-63)),hi=Math.max(...v.slice(-63)),up=(c/lo-1)*100,dm=m20?(c/m20-1)*100:null;
 const yr=v.slice(-250),pct=Math.round(yr.filter(x=>x<=c).length/yr.length*100),hi20=Math.max(...v.slice(-20)),offPk=(1-c/hi20)*100;
 const spike=(d1!=null&&d1>=20)||(d5!=null&&d5>=50)||(dm!=null&&dm>=30);
 let lv;if(c>=40)lv=['極度恐慌','#ff5a5f'];else if(c>=30)lv=['恐慌','#ff8a4c'];else if(c>=20&&spike)lv=['恐慌升溫','#f39a3c'];else if(c>=20)lv=['警戒','#f4c542'];else if(spike)lv=['短線急升（水位仍低）','#f4c542'];else lv=['平靜','#4fc1c6'];
 const ret=hi20>=30&&offPk>=20&&(m20==null||c<m20);
 const pc=x=>x==null?'—':(x>0?'+':'')+x.toFixed(1)+'%';
 const cells=[['水位',c.toFixed(2)],['單日',pc(d1)],['5 日',pc(d5)],['距月線',pc(dm)],['距 3 月低點',pc(up)],['1 年百分位',pct+'%']];
 const msg=[];if(spike)msg.push('急升：'+[(d1!=null&&d1>=20)?'單日 ≥+20%':'',(d5!=null&&d5>=50)?'5 日 ≥+50%':'',(dm!=null&&dm>=30)?'高於月線 30% 以上':''].filter(Boolean).join('、')+'，市場正在快速轉向恐慌');
 if(ret)msg.push(`恐慌消退：近 20 日高點 ${hi20.toFixed(2)} 已回落 ${offPk.toFixed(0)}%，跌回月線下，左側可分批觀察進場`);
 else if(c>=30)msg.push('恐慌區：左側準備資金，等 VIX 從高點回落再分批');
 else if(!spike&&c<15)msg.push('過度樂觀：VIX 偏低，留意追高風險');
 return `<div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-top:4px"><span style="color:#ff5a5f">■ 漲（恐慌升）</span><span style="color:#2ecc71">■ 跌（恐慌降）</span></div>
 <p style="margin:8px 0 4px"><b>恐慌程度：</b><b style="color:${lv[1]}">${lv[0]}</b>　<small class="note">${esc(vixObs(c))}</small></p>
 <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:4px 0">${cells.map(([a,b])=>`<div style="background:var(--bg2,rgba(255,255,255,.04));border-radius:6px;padding:6px 8px"><div class="note" style="font-size:12px">${a}</div><b>${b}</b></div>`).join('')}</div>
 ${msg.length?`<p style="margin:6px 0 0"><b>非常態觀察：</b>${msg.map(esc).join('；')}</p>`:''}
 <p class="note" style="margin:6px 0 0">VIX 看的是「升多快、升多高」，不是跌破均線。急升判斷：單日 ≥+20%、5 日 ≥+50% 或高於月線 30%；水位 &gt;30 恐慌、&gt;40 極度恐慌。恐慌消退：20 日內曾 ≥30，之後從高點回落 20% 以上並跌回月線下。開高低收為真實行情。</p>`}
function kNoteRise(nm){const {v,M}=KB,c=v.at(-1),m20=M.m20.at(-1),m60=M.m60.at(-1),n=v.length,ch=n>60?c-v.at(-61):null,isY=KSYM==='TNX';
 const st=[];if(m60!=null&&c>m60&&m20!=null&&m20>m60)st.push(`站上季線且月線在季線上：${nm}走升，對股市是壓力`);else if(m60!=null&&c<m60)st.push(`跌破季線：${nm}回落，壓力減輕`);else st.push('在季線附近整理');
 if(ch!=null)st.push(isY?`60 日 ${ch>=0?'+':''}${Math.round(ch*100)} bp${ch>=0.5?'（急升，非常態）':ch>=0.3?'（明顯上升）':''}`:`60 日 ${(ch/v.at(-61)*100>=0?'+':'')}${(ch/v.at(-61)*100).toFixed(1)}%`);
 return `<div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-top:4px"><span style="color:#ff5a5f">■ 漲</span><span style="color:#2ecc71">■ 跌</span></div><p style="margin:8px 0 0"><b>非常態觀察：</b>${st.map(esc).join('；')}</p><p class="note" style="margin:6px 0 0">這項指標「上升」才是股市的風險，所以看的是有沒有站上季線、上升得多快。開高低收為真實行情。</p>`}
function kNote(){if(String(KSYM).startsWith('BK'))return kNoteBB();if(String(KSYM).startsWith('RC'))return kNoteRC();if(KSYM==='VIX')return kNoteVix();if(KSYM==='TNX')return kNoteRise('殖利率');if(KSYM==='DXY')return kNoteRise('美元');
 const {v,M,real,n}=KB,c=v.at(-1),m20=M.m20.at(-1),m60=M.m60.at(-1),m240=M.m240.at(-1),dd=(1-c/Math.max(...v.slice(-63)))*100,st=[];
 if(m240!=null&&c<m240)st.push('跌破年線：長期轉弱，進入非常態觀察');else if(m60!=null&&c<m60)st.push('跌破季線：中期轉弱，留意是否擴散');else if(m20!=null&&c<m20)st.push('跌破月線：短線轉弱');else st.push('站穩月、季、年線：常態');
 if(m20!=null&&m60!=null&&m240!=null&&m20<m60&&m60>m240)st.push('月線跌破季線、季線仍在年線上 → 高檔轉弱');
 if(m20!=null&&m60!=null&&m240!=null&&m20<m60&&m60<m240)st.push('空頭排列（月＜季＜年）');
 st.push(`距近 3 月高點 -${dd.toFixed(1)}%`+(dd>=20?'（熊市級跌幅，非常態）':dd>=10?'（修正）':''));
 return `<div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-top:4px"><span style="color:#ff5a5f">■ 漲</span><span style="color:#2ecc71">■ 跌</span>${KB.bars.some(b=>b.vl)?`<span style="color:#ffd98a">── ${{w:'10 週',m:'10 個月'}[KMODE]||'20 日'}均量</span>`:''}</div>
 <p style="margin:8px 0 0"><b>非常態觀察：</b>${st.map(esc).join('；')}</p>
 <p class="note" style="margin:6px 0 0">${real>=n*.9?`開高低收為真實行情（${KSYM==='TAIEX'?'你的 GitHub 儀表板／證交所':KSYM==='TPEX'?'鉅亨網／櫃買中心':/^[KGQ]/.test(String(KSYM))?'鉅亨網':'Yahoo Finance'}）。`:real?`其中 ${real} 天為真實開高低收，其餘以收盤價組成。`:'目前只有收盤價：開盤用前一日收盤，影線為收盤高低，沒有盤中真實高低點。'}操作：拖曳圖表左右平移；滑鼠滾輪、雙指、放大鏡或橫桿可放大縮小。</p>`;
}
function kDraw(){$('#k-chart').innerHTML=kSvg();try{const r=document.getElementById('k-rs');if(r)r.innerHTML=rsSvg()}catch(e){console.error(e)}kNavUpd()}
const KZI=p=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M7.5 10.5h6${p?'M10.5 7.5v6':''}"/></svg>`;
// 放大鏡＋縮放橫桿；下方全覽橫桿：拖中間移動、拖兩端縮放
function kNav(){const v=KB.bars.map(b=>b.c),n=v.length,lo=Math.min(...v),hi=Math.max(...v),d=v.map((q,i)=>(i?'L':'M')+(n>1?i/(n-1)*1000:0).toFixed(1)+' '+(92-84*(q-lo)/((hi-lo)||1)).toFixed(1)).join('');
 return `<div class="kzm"><button type="button" data-kz="out" aria-label="縮小" title="縮小">${KZI(0)}</button><input type="range" id="k-zoom" min="0" max="100" step="0.5" aria-label="放大縮小"><button type="button" data-kz="in" aria-label="放大" title="放大">${KZI(1)}</button><span class="n" id="k-cnt"></span></div><div id="k-nav" aria-label="全部期間：拖中間移動，拖兩端放大縮小"><svg viewBox="0 0 1000 100" preserveAspectRatio="none"><path d="${d}L1000 100L0 100Z" fill="rgba(127,178,255,.18)"/><path d="${d}" fill="none" stroke="#7fb2ff" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg><div id="k-win"><i class="a"></i><i class="b"></i></div></div><div class="note" style="display:flex;justify-content:space-between;font-size:12px;margin-top:2px"><span>${n?KB.bars[0].d.slice(0,7).replace('-','/'):''}</span><span>拖中間＝移動　拖兩端＝放大縮小</span><span>${n?KB.bars[n-1].d.slice(0,7).replace('-','/'):''}</span></div>`}
const kMin=()=>Math.min(10,KB.bars.length);
function kNavUpd(){const t=KB.bars.length,[a,b]=KV,w=$('#k-win');if(!w||!t)return;w.style.width=`max(${(b-a)/t*100}%,64px)`;w.style.left=`min(${a/t*100}%,calc(100% - 64px))`;const m=kMin(),z=$('#k-zoom');if(!KZD)z.value=t>m?Math.log(t/(b-a))/Math.log(t/m)*100:0;z.disabled=t<=m;$('#k-cnt').textContent=(b-a)+' 根'}
let KZD=false;
// 縮放時：看著最新一根就固定右邊，否則以畫面中間為準
function kZoom(sp){const t=KB.bars.length,[a,b]=KV;sp=Math.max(kMin(),Math.min(t,Math.round(sp)));kSet(sp,b>=t?t:(a+b)/2+sp/2)}
{let g=null;document.addEventListener('pointerdown',e=>{const n=e.target.closest&&e.target.closest('#k-nav');if(!n)return;e.preventDefault();const r=n.getBoundingClientRect(),t=KB.bars.length,p=(e.clientX-r.left)/r.width*t,h=e.target.closest('i'),sp=KV[1]-KV[0];let m=h?(h.classList.contains('a')?'a':'b'):'m';if(m==='m'&&!e.target.closest('#k-win'))kSet(sp,p+sp/2);g={m,id:e.pointerId,x:e.clientX,w:r.width,v:[...KV],t};try{n.setPointerCapture(e.pointerId)}catch(x){}});
 document.addEventListener('pointermove',e=>{if(!g||e.pointerId!==g.id)return;const d=Math.round((e.clientX-g.x)/g.w*g.t),m=kMin(),[a,b]=g.v;if(g.m==='m')kSet(b-a,b+d);else if(g.m==='a'){const n=Math.max(0,Math.min(b-m,a+d));kSet(b-n,b)}else{const n=Math.min(g.t,Math.max(a+m,b+d));kSet(n-a,n)}});
 const u=e=>{if(g&&e.pointerId===g.id)g=null};document.addEventListener('pointerup',u);document.addEventListener('pointercancel',u)}
function kSet(span,end){const t=KB.bars.length;span=Math.max(10,Math.min(t,Math.round(span)));end=Math.max(span,Math.min(t,Math.round(end??KV[1])));KV=[end-span,end];kDraw()}
function openK(){const d=$('#kdlg');const isBK=/^(BK|RC)/.test(String(KSYM));KB=kBars(KSYM,KMODE);const t=KB.bars.length;const def=String(KSYM).startsWith('RC')?Math.min(t,innerWidth<600?60:t):isBK?t:KMODE==='w'?Math.min(t,104):KMODE==='m'?t:Math.min(t,250);KV=[t-def,t];
 $('#k-title').textContent=KNM+' K 線';
 $('#kdlg .seg').innerHTML=isBK?[['d','週K'],['m','月K']].map(([m,tt])=>`<button type="button" data-km="${m}" class="${KMODE===m?'on':''}">${tt}</button>`).join('')+(KMODE==='m'?'<span class="note">事件標記請看週K</span>':'')+'<span style="flex:1"></span>'+(KMODE==='m'?[['24','2年'],['60','5年'],['all','全部']]:[['52','1年'],['104','2年'],['260','5年'],['all','全部']]).map(([n,tt])=>`<button type="button" data-kr="${n}">${tt}</button>`).join(''):[['d','日K'],['w','週K'],['m','月K']].map(([m,tt])=>`<button type="button" data-km="${m}" class="${KMODE===m?'on':''}">${tt}</button>`).join('')+'<span style="flex:1"></span>'+(KMODE==='w'?[['26','半年'],['52','1年'],['all','全部']]:KMODE==='m'?[['12','1年'],['all','全部']]:[['21','1月'],['63','3月'],['126','半年'],['250','1年'],['all','全部']]).map(([n,tt])=>`<button type="button" data-kr="${n}">${tt}</button>`).join('');
 $('#k-body').innerHTML=kpBar()+'<div id="k-chart"></div>'+kNav()+(()=>{try{return rsBlock()}catch(e){return ''}})()+kNote();kDraw();if(!d.open)d.showModal()}
document.addEventListener('click',e=>{const rk=e.target.closest('[data-rck]');if(rk){openRC(rk.dataset.rck);return}const b=e.target.closest('[data-k]');if(b){KSYM=b.dataset.k;KNM=b.dataset.kn;KMODE='d';openK();return}
 const wb=e.target.closest('[data-kpma]');if(wb){const k=wb.dataset.kpma;KPOFF.has(k)?KPOFF.delete(k):KPOFF.add(k);try{localStorage.setItem('kMaOff',JSON.stringify([...KPOFF]))}catch(x){}$('#k-pma').outerHTML=kpBar();kDraw();return}
 const m=e.target.closest('[data-km]');if(m){KMODE=m.dataset.km;openK();return}
 const r=e.target.closest('[data-kr]');if(r){kSet(r.dataset.kr==='all'?KB.bars.length:+r.dataset.kr,KB.bars.length);return}
 const z=e.target.closest('[data-kz]');if(z){const sp=KV[1]-KV[0];kZoom(z.dataset.kz==='in'?sp/1.4:sp*1.4);return}
 if(e.target.closest('#k-max')){const d=$('#kdlg'),on=d.classList.toggle('max');e.target.closest('#k-max').textContent=on?'🗗':'⛶';e.target.closest('#k-max').title=on?'還原大小':'放到最大';return}
 if(e.target.closest('#k-close')||e.target.id==='kdlg'){$('#kdlg').close();$('#kdlg').classList.remove('max');const mb=$('#k-max');if(mb)mb.textContent='⛶'}});
document.addEventListener('input',e=>{if(e.target.id==='k-zoom'){const t=KB.bars.length;KZD=true;kZoom(t*Math.pow(kMin()/t,e.target.value/100));KZD=false}});
document.addEventListener('wheel',e=>{const sv=e.target.closest&&e.target.closest('#k-svg');if(!sv)return;e.preventDefault();const r=sv.getBoundingClientRect(),f=(e.clientX-r.left)/r.width,sp=KV[1]-KV[0],ns=Math.max(10,Math.min(KB.bars.length,Math.round(sp*(e.deltaY>0?1.2:1/1.2))));const pivot=KV[0]+f*sp;kSet(ns,pivot+(1-f)*ns)},{passive:false});
{const P=new Map();let st=null;
 document.addEventListener('pointerdown',e=>{const sv=e.target.closest&&e.target.closest('#k-svg');if(!sv)return;P.set(e.pointerId,e.clientX);sv.setPointerCapture(e.pointerId);const xs=[...P.values()];st={v:[...KV],w:sv.getBoundingClientRect().width,x:xs[0],d:xs.length>1?Math.abs(xs[0]-xs[1]):0}});
 document.addEventListener('pointermove',e=>{if(!st||!P.has(e.pointerId))return;P.set(e.pointerId,e.clientX);const xs=[...P.values()],sp=st.v[1]-st.v[0];
  if(xs.length>1&&st.d){const d=Math.abs(xs[0]-xs[1]);if(d>10)kSet(sp*st.d/d,st.v[1])}
  else{const dx=xs[0]-st.x,shift=Math.round(-dx/st.w*sp);kSet(sp,st.v[1]+shift)}});
 const up=e=>{P.delete(e.pointerId);if(!P.size)st=null;else{const xs=[...P.values()];st={v:[...KV],w:st.w,x:xs[0],d:0}}};
 document.addEventListener('pointerup',up);document.addEventListener('pointercancel',up);}
function maTags(p){if(!p)return '<span class="note">資料累積中</span> ';return [['月','m20',20],['季','m60',60],['年','m240',240]].map(([t,k,n])=>p[k]==null?`<span class="ma">${t} ${Math.min(p.n,n)}/${n}</span>`:`<span class="ma ${p.c<p[k]?'dn':'up'}">${t}${(k==='m240'&&p.est)||(k==='m60'&&p.est60)?'≈':''}${p.c<p[k]?'下':'上'}</span>`).join('')+' '}
// 各條均線分開判斷（maState 的等級是最嚴重的一條，不能拿來數「跌破月線幾檔」）
const brk=p=>p&&p.c!=null&&p.m20!=null?{m:p.c<p.m20,q:p.m60!=null&&p.c<p.m60,y:p.m240!=null&&p.c<p.m240}:null;
function maState(p){if(!p||p.m20==null)return {lv:null,t:'均線資料累積中'};const lv=p.m240!=null&&p.c<p.m240?3:p.m60!=null&&p.c<p.m60?2:p.c<p.m20?1:0;return {lv,t:['站上均線','跌破月線・短線轉弱','跌破季線・中期轉弱','跌破年線・長期轉弱'][lv]}}
const VIXB=[[15,'極度平靜','維持正常策略','var(--ice)'],[20,'正常波動','維持正常策略','var(--cold)'],[30,'開始不安','開始注意市場變化，適度調整資金','var(--warm)'],[40,'明顯恐慌','開始研究被誤殺的標的，原部位以「不亂賣」為主','var(--hot)'],[1e9,'極端恐慌','行動窗口，需有準備積極找買點','var(--boil)']];
function renderUS(v){
 const s=set(),vix=num(v.vix),k=vix==null?-1:VIXB.findIndex(b=>vix<b[0]);
 $('#u-vixbar').innerHTML=['&lt;15','15–20','20–30','30–40','&gt;40'].map((t,i)=>`<div class="${i===k?'on':''}" style="${i===k?'background:'+VIXB[i][3]:''}">${t}</div>`).join('');
 $('#u-vix').textContent=k<0?'尚未輸入 VIX':`VIX ${vix}：${VIXB[k][1]}。${VIXB[k][2]}。`;
 const pc=x=>{const n=num(x);return n==null?'—':(n>0?'+':'')+n.toFixed(2)+'%'};
 const cls=x=>{const n=num(x);return n==null?'':n<0?'bad':'good'};
 const IX=[['費半','SOX','soxchg','極高','全球半導體景氣','台積電及電子族群連動'],['那斯達克','IXIC','ndx','中高','美國科技業景氣','供應鏈訂單前瞻'],['S&P 500','SPX','spx','中','美國整體市場','外資資金流向'],['道瓊','DJI','dji','低','美國傳統產業','整體經濟信心'],['VIX 恐慌指數','VIX',null,'高（反向，全球情緒）','美股未來 30 天預期波動（市場恐慌程度）','__VIX__'],['美債 10 年殖利率','TNX',null,'中（反向）','全球資金成本','外資動向：殖利率快速走高，資金從股市與新興市場流回美債（無風險報酬變高），壓抑高本益比電子股'],['美元指數','DXY',null,'中（反向）','美元強弱','資金流向：美元走強＝外資撤出新興市場（含台股），換回美元、流回美國資產（美債、美股），台幣貶值；美元走弱＝資金從美國流回新興市場與台股，台幣升值'],['黃金','GOLD',null,'中（反向，避險）','避險需求與實質利率','__GOLD__'],['西德州原油','OIL',null,'低','通膨與景氣','油價急漲推升通膨與升息預期；急跌代表需求轉弱'],['日經 225','N225',null,'中高（亞洲供應鏈）','日本製造與供應鏈','供應鏈連動：半導體設備與材料、被動元件、自動化與工具機等'],['韓股 KOSPI','KOSPI',null,'高（對照用）','亞洲記憶體與半導體景氣','亞洲科技股資金流向（本工具補充）']];
 const lv=[];
 $('#u-idx').innerHTML=IX.map(([nm,sym,key,lk,sym2,obs])=>{const L=last(sym),p=L?pos(sym,L.c):null;const chg=(v[key]!=null&&v[key]!=='')?v[key]:L&&L.chg!=null?L.chg.toFixed(2):null;const st=maState(p);if(['SOX','IXIC','SPX','DJI'].includes(sym))lv.push(brk(p));const IL=idxLamp(sym,L,p);return `<div class="irow"><b>${nm}<button type="button" class="kbtn" data-k="${sym}" data-kn="${esc(nm)}">K線</button>${IL?'<span style="display:block">'+lampH(IL)+'</span>':''}</b>${(()=>{if(!["TNX","DXY","OIL","VIX","GOLD"].includes(sym))return `<span class="${cls(chg)}">${pc(chg)}${pvMini(sym)}</span>`;const a2=series(sym),c0=L?L.c:null,c1=a2.length>1?a2.at(-2)[1]:null,inv=sym!=="OIL";const d=c0!=null&&c1!=null?c0-c1:null;const k=d==null?"":(inv?(d>0?"bad":"good"):(d>0?"bad":"good"));return `<span class="${k}">${c0==null?"—":sym==="TNX"?c0.toFixed(2)+"%":fmt(c0,2)}<small style="display:block">${d==null?"":sym==="TNX"?(d>0?"+":"")+Math.round(d*100)+"bp":pc(chg)}</small>${pvMini(sym)}</span>`})()}<span>${maTags(p)}<span class="note">連動${lk}・${st.t}・${align(p).t}・<b>${strength(p)}</b></span><span class="note" style="display:block;margin-top:2px">象徵：${sym2}｜<b style="color:var(--warm)">非常態觀察：${obs==="__VIX__"?vixObs(L&&L.c):obs==="__GOLD__"?goldRegime().obs:obs}</b></span></span></div>${sym==='VIX'?vixBands(L&&L.c):''}`}).join('');
 const known=lv.filter(x=>x!=null),w60=known.filter(x=>x.q).length;
 $('#u-trend').textContent=!known.length?'美股均線位置：價格資料累積中':`美股：${known.filter(x=>x.m).length}/${known.length} 檔跌破月線、${w60}/${known.length} 跌破季線、${known.filter(x=>x.y).length}/${known.length} 跌破年線 → `+(known.filter(x=>x.y).length>=2?'長期轉弱':w60>=3?'中期轉弱（國際指數同步走弱）':known.filter(x=>x.m).length>=3?'短線轉弱':'結構仍強');
 S.usWeak=w60>=3;S.usLv=known;
 $('#u-adr').textContent=v.adr!=null&&v.adr!==''?`台積電 ADR ${pc(v.adr)}：費半動 → ADR 動 → 隔天台積電本股動 → 大盤跟著動。`:'費半動 → 台積電 ADR 動 → 隔天台積電本股動 → 大盤跟著動。';
 const A=[];const n=key=>num(v[key]);
 if((n('soxdd')??0)>=s.sox)A.push(['費半急跌 >15–20%（距高點 -'+n('soxdd')+'%）','台積電及電子族群承壓','直接連動，隔天台股大機率跟跌']);
 {const N=last('IXIC'),nd=(()=>{const q=series('IXIC').slice(-63);if(!q.length)return null;const h=Math.max(...q.map(z=>z[1]));return (1-q.at(-1)[1]/h)*100})();
  if(N&&N.chg!=null&&N.chg<=-3)A.push(['那斯達克單日重挫 '+N.chg.toFixed(1)+'%','科技股、AI 族群遭賣','台股電子權值隔天承壓，與費半一起看']);
  if(nd!=null&&nd>=10)A.push(['那斯達克距近 3 月高點跌 '+nd.toFixed(1)+'%'+(nd>=20?'（熊市級）':'（修正）'),'科技股估值修正，資金撤出成長股','台股電子權值與外資賣壓同步，留意是否擴散到全市場']);}
 if((n('spxdd')??0)>=s.spx||(n('spx')??0)<=-s.spx)A.push(['S&P 500 崩跌 >5%','外資撤離新興市場、黃金上漲','台股外資賣壓，短期承壓']);
 if((n('dxychg')??0)>=5)A.push(['美元指數急漲 >5 點','新興市場外資出走、台幣貶值','出口商匯兌受益，外資需賣台股；財報好價格差']);
 if((n('dxychg')??0)<=-5)A.push(['美元指數急跌 >5 點','資金從美國流回新興市場與台股、台幣升值','外資買台股，出口商匯兌壓力；財報差價格好']);
 {const G=goldRegime(),pc2=x=>x==null?'—':(x>0?'+':'')+x.toFixed(1)+'%';if(G.k==='panic')A.push([`黃金 20 日 ${pc2(G.g)}、美股 ${pc2(G.s)}（股跌金漲）`,'恐慌型避險：資金從股市逃向黃金',G.act]);else if(G.k==='liq')A.push([`黃金 20 日 ${pc2(G.g)}、美股 ${pc2(G.s)}／台股 ${pc2(G.t)}（股金齊跌）`,'流動性緊縮／去槓桿：賣黃金換現金、補保證金',G.act]);else if(G.k==='infl')A.push([`黃金 20 日 ${pc2(G.g)}、原油 ${pc2(G.o)}（金油同漲）`,'通膨型上漲、升息預期升溫',G.act]);else if(G.k==='up')A.push([`黃金 20 日 ${pc2(G.g)}（急漲 >5%）`,'避險需求升溫的早期訊號',G.act]);else if(G.k==='risk')A.push([`黃金 20 日 ${pc2(G.g)}、股市上漲（金跌股漲）`,'風險偏好回升，資金回到股市',G.act]);else if(G.k==='liq2')A.push([`黃金 60 日 ${pc2(G.g60)}、股市同步下跌`,'避險資產也被賣：去槓桿、美元強勢',G.act]);else if(G.k==='down')A.push([`黃金 20 日 ${pc2(G.g)}（急跌 >5%）`,'避險需求退潮或美元、實質利率走高',G.act])}
 if((n('oil')??0)>=20)A.push(['油價急漲 >20%','通膨預期升溫、升息預期強化','電子股估值受壓，物價通膨上升']);
 if((n('oil')??0)<=-20)A.push(['油價急跌 >20%','通膨預期降溫、降息空間打開','電子製造成本下降，同時也代表需求弱']);
 {const J=last('N225'),jd=(()=>{const q=series('N225').slice(-63);if(!q.length)return null;const h=Math.max(...q.map(z=>z[1]));return (1-q.at(-1)[1]/h)*100})();
  if(J&&J.chg!=null&&J.chg<=-3)A.push(['日經單日重挫 '+J.chg.toFixed(1)+'%','日本半導體設備、材料、被動元件、工具機遭賣','台灣供應鏈（設備、材料、被動元件、自動化）同步承壓']);
  if(jd!=null&&jd>=10)A.push(['日經距近 3 月高點跌 '+jd.toFixed(1)+'%'+(jd>=20?'（熊市級）':'（修正）'),'亞洲供應鏈需求與資金轉弱','留意台股相關供應鏈族群是否跟著破位']);}
 {const K=last('KOSPI'),kd=(()=>{const a=series('KOSPI').slice(-63);if(!a.length)return null;const h=Math.max(...a.map(z=>z[1]));return (1-a.at(-1)[1]/h)*100})();
  if(K&&K.chg!=null&&K.chg<=-3)A.push(['韓股單日重挫 '+K.chg.toFixed(1)+'%','三星、SK 海力士等記憶體與半導體股遭賣','台股電子權值同步承壓，外資亞洲科技股一起調節']);
  if(kd!=null&&kd>=15)A.push(['韓股距近 3 月高點跌 '+kd.toFixed(1)+'%','亞洲科技股資金撤出','與台股走勢高度同步，留意外資連續賣超']);}
 if(vix!=null&&vix>30)A.push(['VIX 突破 30','全球多個市場觀察非常態','準備資金，找尋買點']);
 $('#u-alerts').innerHTML=A.length?A.map(([a,b,c])=>`<div class="al"><b>${esc(a)}</b>${esc(b)} → ${esc(c)}</div>`).join(''):'<p class="note">目前沒有觸發速查表的異常。</p>';
 const g=n('gold'),sp=n('spxdd'),o=n('oil');
 {const G=goldRegime(),pc2=x=>x==null?'—':(x>0?'+':'')+x.toFixed(1)+'%';$('#u-gold').innerHTML=G.g==null?'黃金資料不足。':`黃金 20 日 <b>${pc2(G.g)}</b>・60 日 ${pc2(G.g60)}（距一年高點 ${pc2(G.dd)}）・美股 ${pc2(G.s)}・台股 ${pc2(G.t)}・原油 ${pc2(G.o)}<br><b style="color:var(--warm)">${esc(G.obs)}</b>${G.act?'<br>→ '+esc(G.act):''}<br><span style="font-size:12px">判讀規則：股跌金漲＝恐慌型避險；股金齊跌＝流動性緊縮（賣金換現金）；金油同漲＝通膨型；金跌股漲＝風險偏好回升。短期看 20 個交易日 ±5%，中期看 60 個交易日黃金 ±10%、股市 -5%。</span>`};
}

function renderW20(v){
 const L=S.s50&&S.s50.list||[];const fiBy=(()=>{const ks=Object.keys(S.feed).sort().reverse();for(const k of ks)if(S.feed[k].fiBy)return S.feed[k].fiBy;return {}})();
 const rows=L.map(x=>{const sym=String(x.code),f=S.f[sym]||{},c=num(f.close),lp=last(sym),l=c!=null?{c,chg:lp&&lp.c===c?lp.chg:null}:lp,p=l?{c:l.c,m20:num(f.m20),m60:num(f.m60),m240:num(f.m240),n:240}:null;return {x,l,p,st:maState(p),fi:num(fiBy[sym])}});
 const k=rows.filter(r=>r.st.lv!=null),pct=t=>k.length?Math.round(k.filter(r=>brk(r.p)[t]).length/k.length*100):null;
 const p1=pct('m'),p2=pct('q'),p3=k.filter(r=>r.p.m240!=null).length?Math.round(k.filter(r=>r.p.m240!=null&&r.p.c<r.p.m240).length/k.filter(r=>r.p.m240!=null).length*100):null;
 S.w20y=p3;
 $('#w20-date').textContent=S.s50?`名單：市值前 50 大（${S.s50.date||''}）`:'名單：等待排程抓取';
 $('#w20-sum').innerHTML=[['跌破月線',p1],['跌破季線',p2],['跌破年線',p3]].map(([a,b])=>`<div><span class="note">${a}</span><div class="big ${b!=null&&b>=50?'bad':''}">${b==null?'—':b+'%'}</div><span class="note">${k.length?k.length+' 檔有資料':'資料累積中'}</span></div>`).join('');
 const al=rows.map(r=>align(r.p).k).filter(x=>x!=null),bull=al.filter(x=>x===2).length,bear=al.filter(x=>x===-2).length,turn=al.filter(x=>x===-1).length,up=al.filter(x=>x===1).length;
 $('#w20-state').textContent=(!k.length?'':`排列：多頭 ${bull}、空頭 ${bear}、高檔轉弱 ${turn}、低檔轉強 ${up}（共 ${al.length} 檔）。`)+(!k.length?'權值股均線資料累積中，排程每晚補兩個月歷史價格。':p3!=null&&p3>=30?'權值股深度轉弱。':p2>=50?'權值股中期轉弱。':p1>=50?'權值股短線轉弱。':'權值股結構仍強');
 $('#w20-list').innerHTML=rows.map(r=>`<tr><td><b>${esc(r.x.code)}</b> ${esc(r.x.name)}</td><td>${r.l?fmt(r.l.c,2):'—'}</td><td class="${r.l&&r.l.chg<0?'bad':'good'}">${r.l&&r.l.chg!=null?r.l.chg.toFixed(2)+'%':'—'}</td>${['m20','m60','m240'].map((m,i)=>`<td>${!r.p||r.p[m]==null?`<span class="note">${r.p?Math.min(r.p.n,[20,60,240][i]):0}/${[20,60,240][i]}</span>`:`<span class="ma ${r.p.c<r.p[m]?'dn':'up'}">${r.p.c<r.p[m]?'下':'上'} ${(m==='m240'&&r.p.est)||(m==='m60'&&r.p.est60)?'≈':''}${fmt(r.p[m],1)}</span>`}</td>`).join('')}<td>${esc(align(r.p).t)}<div class="note">${strength(r.p)}</div></td><td class="${r.fi<0?'bad':'good'}">${r.fi==null?'—':fmt(r.fi)}</td></tr>`).join('')||'<tr><td colspan="8" class="note">等待排程抓取名單</td></tr>';
 // foreign
 const n=x=>num(v[x]);const fn=n('fiNet'),fs=n('fiStreak'),ff=n('fiFut'),fc=n('fiFutChg');
 const fd=Object.keys(S.feed).sort().reverse().find(k=>S.feed[k].fiBy),Q=rows.filter(r=>r.fi!=null&&r.l&&r.l.c).map(r=>({r,a:r.fi*r.l.c/1e5})),by=Q.filter(q=>q.a>0).sort((a,b)=>b.a-a.a),sl=Q.filter(q=>q.a<0).sort((a,b)=>a.a-b.a),mx=Math.max(...Q.map(q=>Math.abs(q.a)),.1),sum=Q.reduce((t,q)=>t+q.a,0);
 const col=(t,L,cl)=>`<div><b style="color:${cl}">${t}　${L.length} 檔</b>${L.slice(0,5).map(({r,a})=>`<div class="hb"><span><b>${esc(r.x.name)}</b> <span class="note">${esc(r.x.code)}</span><button type="button" class="kmini" data-sk="${esc(r.x.code)}" data-skn="${esc(r.x.name)}">K</button></span>${hbT(a,mx,cl)}<b style="color:${cl}">${a>0?'+':'-'}${Math.abs(a).toFixed(1)}</b></div>`).join('')||'<p class="note">無</p>'}</div>`;
 $('#fi-read').innerHTML=!Q.length?'<p class="note">等待外資資料</p>':`<p style="margin:4px 0 8px">${Q.length} 檔合計 <b style="font-size:20px;color:${sum>=0?PVU:PVD}">${sum>=0?'買超':'賣超'} ${fmt(Math.abs(sum),0)} 億</b> <span class="note">${pvMD(fd)}・單位億元，用張數 × 收盤價估算</span></p><div class="pv-2">${col('買超',by,PVU)}${col('賣超',sl,PVD)}</div><p class="note" style="margin:8px 0 0">大盤的外資現貨、期貨與投信，看「全市場動向」的今日盤勢。</p>`;
}


// ---------- 今日盤勢：大字＋近幾日小圖 ----------
let PVN=(()=>{try{return +(localStorage.getItem('pvN')||10)}catch(e){return 10}})();
const PVU='#ff6b6b',PVD='#2ecc71',PVB='#7fb2ff';
const pvMD=d=>d?d.slice(5).replace('-','/'):'';
// a=[[日期,值]…]；bar＝正負柱（紅正綠負）、line＝水位折線；ref＝參考線
function pvSvg(a,o){o=o||{};const W=180,H=o.h||54,n=a.length;if(n<2)return '';const v=a.map(x=>x[1]),f=o.f||(x=>String(x)),nm=o.n||'';
 if(o.line){let lo=Math.min(...v),hi=Math.max(...v);const rf=(o.ref||[]).filter(r=>o.rk||r>=lo-(hi-lo)*.8&&r<=hi+(hi-lo)*.8);lo=Math.min(lo,...rf);hi=Math.max(hi,...rf);const x=i=>5+i*(W-10)/(n-1),y=q=>5+(H-10)*(1-(q-lo)/((hi-lo)||1)),c=o.c||PVB,p=v.map((q,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(q).toFixed(1)).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(nm)}走勢"${o.nh?'':hxAttr(v.map((_,i)=>x(i)),a.map(q=>pvMD(q[0])+'\n'+f(q[1])),0,H)}>${rf.map(r=>`<line x1="0" x2="${W}" y1="${y(r)}" y2="${y(r)}" stroke="rgba(247,228,99,.45)" stroke-dasharray="3 3"/>`).join('')}<path d="${p}L${x(n-1)} ${H}L${x(0)} ${H}Z" fill="${c}" fill-opacity=".13"/><path d="${p}" fill="none" stroke="${c}" stroke-width="1.8" stroke-linejoin="round"/><circle cx="${x(n-1)}" cy="${y(v[n-1])}" r="3.4" fill="#fff" stroke="${c}" stroke-width="2"/></svg>`}
 const mx=Math.max(...v.map(Math.abs))||1,up=Math.max(0,...v),dn=Math.max(0,...v.map(q=>-q)),T=(up+dn)||1,z=2+(H-4)*up/T,bw=W/n,h=q=>Math.abs(q)/T*(H-4);
 return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(nm)}每日變化"${o.nh?'':hxAttr(v.map((_,i)=>bw*(i+.5)),a.map(q=>pvMD(q[0])+'\n'+f(q[1])),0,H)}><line x1="0" x2="${W}" y1="${z}" y2="${z}" stroke="rgba(255,255,255,.18)"/>${v.map((q,i)=>`<rect x="${(bw*i+bw*.16).toFixed(1)}" y="${(q>=0?z-Math.max(1,h(q)):z).toFixed(1)}" width="${(bw*.68).toFixed(1)}" height="${Math.max(1,h(q)).toFixed(1)}" rx="1.5" fill="${q>=0?(o.cu||PVU):(o.cd||PVD)}" fill-opacity="${i===n-1?1:.42}"/>`).join('')}</svg>`}
function pvTile(t){if(!t)return '';return `<div class="pv"><div class="l"><span>${t.l}</span>${t.d&&t.d!==t.D?`<em>${pvMD(t.d)}</em>`:''}</div><div class="v">${t.v}</div><div class="s">${t.s||''}</div>${t.g||''}<div class="x"><span>${t.x||''}</span><span>${t.d?pvMD(t.d):''}</span></div>${t.r?`<div class="r">${t.r}</div>`:''}</div>`}
const pvS=(v,d)=>(v>0?'+':v<0?'-':'')+fmt(Math.abs(v),d??(Math.abs(v)<100?1:0)),pvC=(v,t)=>`<span style="color:${v>0?PVU:v<0?PVD:'var(--ink)'}">${t}</span>`;
function pvData(){const C=S.chips,ar=(k,m)=>C&&C[k]?C.d.map((d,i)=>[d,C[k][i]]).filter(x=>x[1]!=null).map(x=>m?[x[0],m(x[1])]:x):[],fd=k=>Object.keys(S.feed).sort().map(d=>[d,num(S.feed[d][k])]).filter(x=>x[1]!=null);
 const df=a=>a.slice(1).map((x,i)=>[x[0],x[1]-a[i][1]]),pc=a=>a.slice(1).map((x,i)=>[x[0],(x[1]/a[i][1]-1)*100]);
 const tx=(()=>{const m={};for(const [d,c] of series('TAIEX'))m[d]=c;for(const [d,c] of fd('taiex'))m[d]=c;return Object.keys(m).sort().map(d=>[d,m[d]])})(),ot=(()=>{const m={};for(const [d,c] of series('TPEX'))m[d]=c;for(const [d,c] of fd('otc'))m[d]=c;for(const [d,c] of ar('oc'))m[d]=c;return Object.keys(m).sort().map(d=>[d,m[d]])})();
 return {ar,fd,df,pc,tx,ot,D:tx.length?tx.at(-1)[0]:null}}
// 個別指標；k＝指標代號
function pvItem(k,P){const N=PVN,D=P.D,cut=a=>a.slice(-N),days=a=>`近 ${Math.min(N,a.length)} 日`,streak=a=>{const s=Math.sign(a.at(-1)[1]);let n=0;for(let i=a.length-1;i>=0&&Math.sign(a[i][1])===s;i--)n++;return n};
 if(k==='fi'||k==='it'){const a=P.ar(k);if(!a.length)return null;const v=a.at(-1)[1],st=streak(a),s5=a.slice(-5).reduce((t,x)=>t+x[1],0),nm=k==='fi'?'外資':'投信';
  return {l:nm+'現貨',D,d:a.at(-1)[0],v:`<small>${v>=0?'買超':'賣超'}</small> ${pvC(v,fmt(Math.abs(v),0)+' 億')}`,s:`近 5 日 ${pvC(s5,pvS(s5,0)+' 億')}${st>1?`・連 ${st} ${v>=0?'買':'賣'}`:''}`,g:pvSvg(cut(a),{n:nm+'現貨買賣超',f:x=>pvS(x,0)+' 億'}),x:days(a),r:k==='fi'?(st>=5&&v<0?`連 ${st} 天賣超，賣壓還沒停`:v>=0&&s5<0?'今天轉買，但近 5 日仍是賣超':v<0&&s5>0?'今天轉賣，近 5 日仍是買超':v>=0?'資金流入台股':'資金流出台股'):(v>=0?'投信站在買方':'投信站在賣方')+(st>=5?`，已連續 ${st} 天`:'')}}
 if(k==='fut'){const a=P.ar('fut');if(a.length<2)return null;const v=a.at(-1)[1],b=P.df(a),c=b.at(-1)[1],w=x=>Math.abs(x)>=1e4?(Math.abs(x)/1e4).toFixed(1)+' 萬口':fmt(Math.abs(x),0)+' 口',mx=Math.max(...a.map(x=>-x[1]));
  return {l:'外資期貨',D,d:a.at(-1)[0],v:`<small>${v<0?'淨空':'淨多'}</small> ${pvC(v,w(v))}`,s:`當日${v<0?(c>0?'減空':'加空'):(c>0?'加多':'減多')} ${fmt(Math.abs(c),0)} 口`,g:pvSvg(cut(b),{n:'外資期貨淨部位每日增減',f:x=>pvS(x,0)+' 口'}),x:'每日增減',r:v<0?(-v>=mx*.95?`淨空單接近近 ${a.length} 日最高，避險仍重`:c>0?'空單減少，避險降溫':'空單增加，避險加重'):'站在多方'}}
 if(k==='mar'){const a=P.ar('mT'),o=P.ar('mO');if(a.length<6)return null;const v=a.at(-1)[1],b=P.df(a),c=b.at(-1)[1],s5=v-a.at(-6)[1],i=P.tx.findIndex(x=>x[0]===a.at(-1)[0]),t5=i>=5?(P.tx[i][1]/P.tx[i-5][1]-1)*100:null;
  return {l:'融資餘額（上市）',D,d:a.at(-1)[0],v:fmt(v,0)+' 億',s:`當日 ${pvC(c,pvS(c)+' 億')}・上櫃 ${o.length?fmt(o.at(-1)[1],0):'—'} 億`,g:pvSvg(cut(b),{n:'融資餘額每日增減',f:x=>pvS(x)+' 億'}),x:'每日增減',r:`近 5 日 ${pvS(s5,0)} 億`+(t5==null?'':t5<-1&&s5>0?'，指數跌、融資增：散戶在接，要小心':t5<-1&&s5<0?'，指數跌、融資也減：籌碼在清洗':t5>1&&s5>0?'，隨指數上漲增加':'')}}
 if(k==='mt'){const a=P.fd('maint');if(a.length<2)return null;const v=a.at(-1)[1],p=a.at(-2)[1];
  return {l:'融資維持率',D,d:a.at(-1)[0],v:`<span style="color:${v<140?'var(--boil)':v<150?'var(--hot)':'var(--ink)'}">${v.toFixed(1)}%</span>`,s:`前一天 ${p.toFixed(1)}%（${pvC(v-p,pvS(v-p,1))}）`,g:pvSvg(cut(a),{line:1,n:'融資維持率',ref:[150,140,130],f:x=>x.toFixed(1)+'%'}),x:days(a),r:v<130?'低於 130%：追繳、斷頭壓力大':v<140?'低於 140%：壓力強亮':v<150?'低於 150%：壓力層亮燈':'高於 150%：壓力層未亮'}}
 if(k==='pc'){const a=P.ar('pc'),q=P.ar('pcv');if(a.length<2)return null;const v=a.at(-1)[1],p=a.at(-2)[1],w=a.map(x=>x[1]).sort((x,y)=>x-y),r=w.filter(x=>x<=v).length/w.length;
  return {l:'選擇權 P/C 比',D,d:a.at(-1)[0],v:v.toFixed(1)+'%',s:`前一天 ${p.toFixed(1)}%・成交量比 ${q.length?q.at(-1)[1].toFixed(0):'—'}%`,g:pvSvg(cut(a),{line:1,c:'#c9a0ff',n:'P/C 未平倉比',ref:[100],f:x=>x.toFixed(1)+'%'}),x:days(a),r:(v<100?'未平倉以買權較多，上方壓力較重':'未平倉以賣權較多，下方支撐較強')+(r<=.15?`；在近 ${w.length} 日偏低`:r>=.85?`；在近 ${w.length} 日偏高`:'')}}
 if(k==='tv'){const a=P.fd('twvix');if(a.length<2)return null;const v=a.at(-1)[1],p=a.at(-2)[1];
  return {l:'台指 VIX',D,d:a.at(-1)[0],v:`<span style="color:${v>45?'var(--boil)':v>35?'var(--hot)':'var(--ink)'}">${v.toFixed(1)}</span>`,s:`前一天 ${p.toFixed(1)}（${pvS(v-p,1)}）`,g:pvSvg(cut(a),{line:1,c:'#ffb74d',n:'台指 VIX',ref:[35,45],f:x=>x.toFixed(1)}),x:days(a),r:v>45?'極端恐慌':v>35?'偏高：市場預期波動大':v>25?'略高':'平穩'}}
 if(k==='ot'){const a=P.ot;if(a.length<7)return null;const b=P.pc(a),c=b.at(-1)[1],t=P.pc(P.tx),m=t.find(x=>x[0]===a.at(-1)[0]),q=(a.at(-1)[1]/a.at(-6)[1]-1)*100;
  return {l:'櫃買指數',D,d:a.at(-1)[0],v:pvC(c,pvS(c,2)+'%'),s:`${fmt(a.at(-1)[1],2)}・近 5 日 ${pvC(q,pvS(q,1)+'%')}`,g:pvSvg(cut(b),{n:'櫃買每日漲跌',f:x=>pvS(x,2)+'%'}),x:days(b),r:m?(Math.abs(c-m[1])<.5?'和加權差不多':c>m[1]?`比加權強 ${(c-m[1]).toFixed(1)} 個百分點`:`比加權弱 ${(m[1]-c).toFixed(1)} 個百分點`):''}}}
function renderPulse(){const el=$('#pv-body');if(!el||!el.isConnected)return;const P=pvData();if(P.tx.length<7){el.innerHTML='<p class="note">資料累積中。</p>';return}
 $('#pv-seg').innerHTML=[10,20,60].map(n=>`<button type="button" data-pvn="${n}" class="${PVN===n?'on':''}" style="min-height:32px;padding:2px 10px;font-size:13px">${n} 日</button>`).join('');
 const D=P.D,td=P.pc(P.tx),c=td.at(-1)[1],cl=P.tx.at(-1)[1],pt=cl-P.tx.at(-2)[1],U=P.ar('up'),W=P.ar('dn'),V=P.ar('tv'),fl=latestFeed()||{},v5=(cl/P.tx.at(-6)[1]-1)*100;
 let br='';if(U.length){const u=U.at(-1)[1],w=W.at(-1)[1],r=u/(u+w),ud=U.at(-1)[0],q=Math.round(Math.max(r,1-r)*10),R=U.map((x,i)=>[x[0],(x[1]/(x[1]+W[i][1])-.5)*200]);
  br=`<div><div class="row" style="justify-content:space-between;font-size:13px;color:var(--mut)"><span>漲跌家數${ud!==D?`<b style="color:var(--warm)">　${pvMD(ud)}</b>`:''}</span></div><b style="font-size:19px">${q===5?'漲跌各半':`約 ${q} 成股票${r<.5?'下跌':'上漲'}`}</b><div style="display:flex;height:10px;border-radius:5px;overflow:hidden;margin:8px 0 5px;gap:2px"><i style="width:${(r*100).toFixed(1)}%;background:${PVU}"></i><i style="flex:1;background:${PVD}"></i></div><div class="row" style="justify-content:space-between;font-size:13px"><span style="color:${PVU}">上漲 ${fmt(u,0)}</span><span style="color:${PVD}">下跌 ${fmt(w,0)}</span></div>${fl.limitDown!=null?`<div class="note" style="margin-top:2px">漲停（上市）${fmt(num(fl.limitUpTse),0)}・跌停 ${fmt(num(fl.limitDown),0)} 家</div>`:''}<div class="pv" style="padding:0;border:0;background:none">${pvSvg(R.slice(-PVN),{h:38,n:'漲跌家數',f:x=>x>=0?`上漲占 ${(50+x/2).toFixed(0)}%`:`下跌占 ${(50-x/2).toFixed(0)}%`})}<div class="x"><span>紅＝漲的多、綠＝跌的多</span></div></div></div>`}
 let vo='';if(V.length>20){const a=V.slice(-21,-1).reduce((t,x)=>t+x[1],0)/20,v=V.at(-1)[1];vo=`<div class="note">成交 ${fmt(v,0)} 億${V.at(-1)[0]!==D?`（${pvMD(V.at(-1)[0])}）`:''}・${(v/a).toFixed(2)} 倍均量</div>`}
 // 白話重點
 const M=[],g=k=>{const a=P.ar(k);return a.length?a.at(-1):null},fi=g('fi'),fu=P.ar('fut'),mk=S.flow;
 if(U.length&&U.at(-1)[0]===D){const r=U.at(-1)[1]/(U.at(-1)[1]+W.at(-1)[1]);M.push(['大盤',c<0?(r<.35?'下跌範圍很廣，不只是權值股拖累':r>.5?'指數下跌，但上漲的股票比較多：主要是權值股拖累':'指數與多數股票同步偏弱'):(r>.65?'上漲範圍很廣':r<.5?'指數上漲，但下跌的股票比較多：靠權值股撐盤':'指數與多數股票同步偏強')])}
 if(fi&&fu.length>1){const f=fu.at(-1)[1],q=f-fu.at(-2)[1];const rd=fi[1]>=0&&f<0?(q>0?'現貨買超、空單也減少，但避險部位還很大。':'買現貨同時加空單，比較像避險，不是單純看多。'):fi[1]<0&&f<0?(q<0?'現貨、期貨同時偏空。':'現貨在賣，期貨空單略減。'):'';M.push(['外資',`<div class="pv-t"><div class="r"><span>現貨</span><span>${fi[1]>=0?'買超':'賣超'}</span>${pvC(fi[1],fmt(Math.abs(fi[1]),0)+' 億')}</div><div class="r"><span>期貨部位</span><span>淨${f<0?'空':'多'}</span>${pvC(f,(Math.abs(f)/1e4).toFixed(1)+' 萬口')}</div><div class="r"><span>期貨當日</span><span>${f<0?(q>0?'減空':'加空'):(q>0?'加多':'減多')}</span>${pvC(q,fmt(Math.abs(q),0)+' 口')}</div>${rd?`<div style="margin-top:4px">→ ${rd}</div>`:''}</div>`])}
 if(mk&&mk.g){const st=mk.g.filter(x=>x.k==='g').map(x=>{const s=Math.sign(x.v.at(-1));let n=0,t=0;for(let i=x.v.length-1;i>=0&&s&&Math.sign(x.v[i])===s;i--){n++;t+=x.v[i]}return [x.n,s,n,t]}).filter(x=>x[2]>=3).sort((a,b)=>b[2]-a[2]||Math.abs(b[3])-Math.abs(a[3])),b=st.filter(x=>x[1]>0).slice(0,3),z=st.filter(x=>x[1]<0).slice(0,3);
  const bl=(t,a,c)=>`<div><h4 style="color:${c}">${t}</h4><div class="pv-t">${a.length?a.map(x=>`<div class="r"><span>${esc(x[0])}</span><span>連 ${x[2]} 天</span>${pvC(x[3],pvS(x[3],0)+' 億')}</div>`).join(''):'<span class="note">沒有連續 3 天以上的族群</span>'}</div></div>`;
  if(b.length||z.length)M.push(['連買連賣',`<div class="pv-t"><div class="note" style="margin-bottom:6px">三大法人・各列最久的 3 個族群${mk.upd!==D?`・<b style="color:var(--warm)">到 ${pvMD(mk.upd)}</b>`:''}</div><div class="pv-2">${bl('連續買超',b,PVU)}${bl('連續賣超',z,PVD)}</div></div>`])}
 {const a=P.ar('mT');if(a.length>5){const d=a.at(-1)[1]-a.at(-6)[1],i=P.tx.findIndex(x=>x[0]===a.at(-1)[0]),t=i>=5?(P.tx[i][1]/P.tx[i-5][1]-1)*100:0;if(t<-1&&d>0)M.push(['融資',`近 5 日指數跌 ${Math.abs(t).toFixed(1)}%，融資反而增加 ${fmt(d,0)} 億，之後續跌的追繳壓力會變大。`]);else if(t<-1&&d<0)M.push(['融資',`近 5 日指數跌 ${Math.abs(t).toFixed(1)}%，融資減少 ${fmt(-d,0)} 億，籌碼正在清洗。`])}}
 el.innerHTML=`<div class="note" style="margin-top:2px">${D}・小圖最右邊是最新一天，點小圖可看每天數字</div><div class="pv-hd"><div><div style="font-size:13px;color:var(--mut)">加權指數</div><div class="pv-big" style="color:${c>=0?PVU:PVD}">${pvS(c,2)}%</div><div style="font-size:15px;margin-top:4px"><b>${fmt(cl,0)}</b> ${pvC(pt,pvS(pt,0)+' 點')}</div><div class="note">近 5 日 ${pvC(v5,pvS(v5,1)+'%')}</div>${vo}<div class="pv" style="padding:0;border:0;background:none">${pvSvg(td.slice(-PVN),{h:38,n:'加權每日漲跌',f:x=>pvS(x,2)+'%'})}<div class="x"><span>近 ${PVN} 日漲跌</span></div></div></div>${br}</div>${M.length?`<ul class="pv-m">${M.map(([a,b])=>`<li${b.includes('pv-t')?' class="w"':''}><b>${a}</b><div style="flex:1;min-width:0">${b}</div></li>`).join('')}</ul>`:''}<div class="pv-g">${['fi','fut','it','mar','mt','pc','tv','ot'].map(k=>pvTile(pvItem(k,P))).join('')}</div><p class="note" style="font-size:12px;margin:10px 0 0">黃色日期＝該項資料還沒更新到最新一天（融資、維持率要晚上才公布）。紅＝增加或買超，綠＝減少或賣超。</p>`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-pvn]');if(!b)return;PVN=+b.dataset.pvn;try{localStorage.setItem('pvN',PVN)}catch(x){}renderPulse();});
function pvMini(sym){const a=series(sym).slice(-11);if(a.length<4)return '';const b=a.slice(1).map((x,i)=>[x[0],(x[1]/a[i][1]-1)*100]);return `<span style="display:block;margin-top:4px" title="近 ${b.length} 日每日漲跌">${pvSvg(b,{h:70,nh:1,n:sym,...(['TNX','DXY','OIL','VIX','GOLD'].includes(sym)?{cu:'var(--boil)',cd:'var(--cold)'}:{cu:'var(--cold)',cd:'var(--boil)'})}).replace('<svg ','<svg style="width:100%;height:auto;display:block" ')}</span>`}
// ---------- 全球五訊號 ----------
function sig(sym,n=21){const a=series(sym);if(a.length<2)return null;const x=a.at(-1)[1],y=a.length>n?a.at(-1-n)[1]:a[0][1],z=a.length>63?a.at(-64)[1]:a[0][1],w=a.slice(-63).map(q=>q[1]);return {d:a.at(-1)[0],c:x,c1:x-y,p1:(x/y-1)*100,p3:(x/z-1)*100,hi:Math.max(...w),lo:Math.min(...w)}}
function lampH(L){return L?`<span class="lmp ${L[0]}"><i></i>${esc(L[1])}・${esc(L[2])}</span>`:''}
function idxLamp(sym,L,p){if(!L)return null;const c=L.c;if(sym==='VIX')return c<20?['g','佳','平靜']:c<30?['y','注意','不安']:['r','警示','恐慌'];if(sym==='TNX'||sym==='DXY'){if(!p||p.m60==null)return null;return c>p.m60&&(p.m20??c)>p.m60?['y','注意',sym==='TNX'?'殖利率走升':'美元走強']:c<p.m60?['g','佳',sym==='TNX'?'殖利率回落':'美元走弱']:['n','中性','整理']}if(sym==='GOLD')return ['n','中性','看避險判讀'];if(sym==='OIL'){if(!p||p.m60==null)return null;const d=(c/p.m60-1)*100;return Math.abs(d)>=15?['y','注意',d>0?'油價急漲':'油價急跌']:['g','佳','正常']}const t=strength(p);return t==='強勢'||t==='偏強'?['g','佳',t]:t==='轉弱'?['y','注意',t]:t==='弱勢'||t==='極弱'?['r','警示',t]:null}
function renderFive(v){
 const n=k=>num(v[k]),pc=x=>x==null?'—':(x>0?'+':'')+x.toFixed(1)+'%';
 const D=sig('DXY'),T=sig('TWD'),Y=sig('TNX'),G=sig('GOLD'),O=sig('OIL');
 const vix=n('vix'),dx=n('dxychg'),tw=n('twdchg'),g=n('gold'),o=n('oil'),y=n('us10y');
 const cards=[
  [`VIX 恐慌（美${v.vixDate?' '+v.vixDate.slice(5):''}／台）`,(vix==null?'—':fmt(vix,1))+' ／ '+(n('twvix')==null?'—':fmt(n('twvix'),1)),(vix==null?'':'美：'+(vix>40?'極端恐慌':vix>30?'明顯恐慌':vix>20?'開始不安':'平靜'))+(n('twvix')==null?'':'・台：'+(n('twvix')>45?'極端':n('twvix')>35?'偏高':n('twvix')>25?'略高':'平穩')),vix==null?'':vix>30||(n('twvix')??0)>45?'o':vix>20||(n('twvix')??0)>35?'w':''],
  ['美元指數',D?fmt(D.c,2):'—',dx==null?'':`月 ${dx>0?'+':''}${dx.toFixed(1)} 點・${dx>=2?'走強，資金撤出新興市場':dx<=-2?'走弱，資金流向新興市場':'持平'}`,dx==null?'':Math.abs(dx)>=5?'x':dx>=2?'w':dx<=-2?'o':''],
  ['美元兌台幣',T?fmt(T.c,3):'—',tw==null?'':`月 ${pc(tw)}・3 月 ${pc(T&&T.p3)}・${tw>=1.5||(T&&T.p3>=3)?'台幣偏貶，留意外資匯出':tw<=-3?'台幣急升，出口商匯損':'穩定'}`,tw==null?'':tw<=-3||tw>=1.5||(T&&T.p3>=3)?'w':''],
  ['美債 10 年',y==null?'—':y.toFixed(2)+'%',Y?`月 ${Y.c1>0?'+':''}${Math.round(Y.c1*100)} bp・${Y.c1>=0.3?'殖利率急升，外資偏賣':Y.c1<=-0.3?'殖利率回落，資金壓力減輕':'變化不大'}`:'',Y&&Y.c1>=0.3?'w':''],
  ['黃金',G?fmt(G.c,0):'—',g==null?'':`月 ${pc(g)}・`+(g<=0?'無避險買盤':((n('spxdd')??0)>=5||(vix??0)>20)?'恐慌型上漲':(o??0)>0?'通膨型上漲':'觀察'),g!=null&&g>=5?'w':''],
  ['西德州原油',O?fmt(O.c,2):'—',o==null?'':`月 ${pc(o)}・${o>=20?'通膨升溫':o<=-20?'需求轉弱、通膨降溫':o<=-10?'走弱，景氣需求偏弱':'正常'}`,o!=null&&Math.abs(o)>=20?'x':o!=null&&Math.abs(o)>=10?'w':'']];
 const sdd=n('spxdd')??0,LM=[
  vix==null?null:vix<20?['g','佳','情緒平穩']:vix<30?['y','注意','情緒不安']:['r','警示','恐慌（左側留意）'],
  dx==null?null:dx<=-2?['g','佳','資金流向亞洲']:dx>=5?['r','警示','強美元抽資金']:dx>=2?['y','注意','美元偏強']:['n','中性','持平'],
  tw==null?null:(tw>=3||(T&&T.p3>=3))?['r','警示','台幣明顯貶值']:tw>=1.5?['y','注意','台幣偏貶']:tw<=-3?['y','注意','台幣急升']:tw<=-1?['g','佳','台幣升、資金流入']:['n','中性','穩定'],
  !Y?null:Y.c1>=0.5?['r','警示','殖利率急升']:Y.c1>=0.3?['y','注意','殖利率上升']:Y.c1<=-0.3?['g','佳','資金壓力減輕']:['n','中性','變化不大'],
  g==null?null:(g<=-5&&sdd>=5)?['r','警示','股金齊跌：流動性緊縮']:(g>=5&&(sdd>=5||(vix??0)>20))?['y','注意','避險升溫']:['n','中性','無明顯訊號'],
  o==null?null:Math.abs(o)>=20?['r','警示',o>0?'通膨壓力':'需求轉弱']:Math.abs(o)>=10?['y','注意',o>0?'通膨升溫':'景氣偏弱']:['g','佳','正常']];
 $('#u-five').innerHTML=cards.map(([a,b,c,k],i)=>`<div class="${k}"><small>${a}</small><b>${b}</b>${LM[i]?lampH(LM[i]):''}<small>${esc(c)}</small>${(q=>q.length>2?`<span style="display:block;margin-top:6px">${pvSvg(q,{line:1,h:44,c:['#ffb74d','#7fb2ff','#5fd4c4','#c9a0ff','#f7e463','#ff9f6b'][i],n:a,ref:i?[]:[20,30],f:x=>fmt(x,i===3||i===0||i===1||i===5?2:i===2?3:0)+(i===3?'%':'')}).replace('<svg ','<svg style="width:100%;height:auto;display:block" ')}</span><small>${i?'':'美國 VIX '}近 ${q.length} 日</small>`:'')(series(['VIX','DXY','TWD','TNX','GOLD','OIL'][i]).slice(-20))}</div>`).join('');
 const ds=[D,T,Y,G,O].filter(Boolean).map(x=>x.d).sort();$('#u-date').textContent=ds.length?`資料日 ${ds.at(-1)}・自動計算`:'最近一個美股交易日';
 return {D,T,Y,G,O};
}

// ---------- 此刻重點（依階段）----------
function playbook(v,r){
 const s=set(),n=k=>num(v[k]),pc=x=>x==null?'—':(x>0?'+':'')+x.toFixed(1)+'%',I=[];
 const c=n('taiex'),m1=n('ma1y'),m2=n('ma2y'),m5=n('ma5y'),m10=n('ma10y'),vix=n('vix'),mt=n('maint');
 const T=sig('TWD'),Y=sig('TNX');
 // 50 大
 const rows=((S.s50&&S.s50.list)||[]).map((x,i)=>w50row(x,i+1)).filter(q=>q.z!=null);
 const below=rows.filter(q=>q.c<q.L.m240).length,ice=rows.filter(q=>q.z===0),pb1=rows.filter(q=>num(q.f.pb)!=null&&num(q.f.pb)<1),bbOn=rows.filter(q=>q.f.bb&&q.f.bb.status!=='已完成');
 const lt=last('TAIEX'),tp=lt?pos('TAIEX',lt.c):null,tst=maState(tp);
 const st=(k,t,val,m,src)=>({k,t,val,m,src});
 // ===== 熱絡：風險 =====
 const H=[];
 H.push(['一、資金面：外資會不會撤']);
 const dx=n('dxychg');H.push(st(dx==null?'?':dx>=5?'x':dx>=2?'w':'ok','美元指數走強',dx==null?'—':(dx>0?'+':'')+dx.toFixed(1)+' 點／月','美元走強＝資金撤出新興市場、台幣貶值、外資賣台股（速查 >5 點；本工具 2 點起提醒）'));
 const tw=n('twdchg');H.push(st(tw==null?'?':(tw>=1.5||(T&&T.p3>=3))?'w':tw<=-3?'w':'ok','台幣匯率',tw==null?'—':`月 ${pc(tw)}／3 月 ${pc(T&&T.p3)}`,'台幣貶值常伴隨外資匯出；急升則是出口商匯損（案例：2025 Q2 大立光、群聯、和碩、力成）'));
 H.push(st(Y==null?'?':Y.c1>=0.3?'w':'ok','美債 10 年殖利率',Y?`${Y.c.toFixed(2)}%（月 ${Y.c1>0?'+':''}${Math.round(Y.c1*100)} bp）`:'—','與外資動向相關：殖利率快速走高，資金從股市與新興市場流回美債（無風險報酬變高），壓抑高本益比的電子股'));
 const fs=n('fiStreak'),fn=n('fiNet'),ff=n('fiFut'),fc=n('fiFutChg');
 H.push(st(fs==null&&fn==null?'?':(fs!=null&&fs<=-3)||(fc!=null&&fc<-3000)?'w':'ok','外資現貨與期貨',`${fn==null?'—':(fn>0?'+':'')+fmt(fn,1)+' 億'}${fs!=null?'・'+(fs<0?'連 '+(-fs)+' 賣':'連 '+fs+' 買'):''}${ff!=null?'・期貨 '+fmt(ff)+' 口':''}`,'高檔時外資連續賣超、期貨空單增加，是行情被少數資金撐住的徵兆'));
 H.push(['二、結構面：指數撐住、個股破位（上方過渡帶）']);
 const w20y=S.w20y;const div=c&&m1&&c>m1&&w20y!=null&&w20y>=30;
 H.push(st(w20y==null?'?':div?'x':w20y>=30?'w':'ok','指數與權值股背離',w20y==null?'—':`前 50 大 ${w20y}% 破年線`,'過渡帶訊號②：大盤被少數權值股撐在高檔，其他股票一檔檔破位 → 右側停止新進場'));
 H.push(st(rows.length?below/rows.length>=0.3?'w':'ok':'?','前 50 大破年線比例',rows.length?`${below}/${rows.length} 檔`:'—','以前 100 大 30–40% 跌破長均線作為位置訊號'));
 const ob=(()=>{try{const a=obsDays();return a.length?a.at(-1).main.length:num(v.obs)}catch(e){return num(v.obs)}})();H.push(st(ob==null?'?':r.noObs>=2?'w':'ok','無觀察類股天數',ob==null?'尚無紀錄':`連續 ${r.noObs} 天`,'過渡帶訊號①：沒有族群同步表態、沒有帶量型態 → 不交易（暫停出手，不是空手）'));
 {const LC=leadCalc(),t=LC&&LC.top;H.push(st(!LC?'?':t?(t.n>=240?'x':'w'):'ok','櫃買先破、加權未破（時間差）',!LC?'—':t?`櫃買破${t.nm}、加權距${t.nm} ${(t.T.dist>0?'+':'')+t.T.dist.toFixed(1)}%`:'無領先跌破','大盤轉弱前，櫃買通常先跌破長均線（例：櫃買 3/28 破 2 年線、加權 4/7 才破）→ 右側停止新進場'))}
 {const I=intlCalc();H.push(st(!I?'?':I.weak>=3&&!I.txBelow?'x':I.weak>=1?'w':'ok','國際領先轉弱（2022 模式）',!I?'—':`${I.weak}／${I.n} 項轉弱・加權${I.txBelow?'已破':'未破'}季線`,'那斯達克、費半、S&P 500、韓股、櫃買跌破季線，美債殖利率上升；台股 2022 年修正前，這些指標都先轉弱'))}
 {const I=innerCalc();H.push(st(!I?'?':I.tot>=2?'x':I.tot===1||I.rec?'w':'ok','台股內部（分歧／廣度／輪動）',!I?'—':`${I.tot}／3 組亮燈${I.rec?`・${I.rec} 組近期觸發過`:''}`,'加權與櫃買分歧、廣度收窄、領頭羊轉弱或輪動失序，是非常態的早期徵兆（見「領先指標」分頁）'))}
 H.push(['三、外部與情緒']);
 const sd=n('soxdd');H.push(st(sd==null?'?':sd>=s.sox?'x':sd>=8?'w':'ok','費半距高點',sd==null?'—':'-'+sd.toFixed(1)+'%','與台積電、台股連動最高；急跌 15–20% 是速查門檻'));
 H.push(st(vix==null?'?':vix>=20?'w':'ok','VIX 是否從低檔跳升',vix==null?'—':fmt(vix,1),'VIX 20–30 開始不安：注意市場變化，適度調整資金'));
 const g=n('gold'),o=n('oil');H.push(st(g==null&&o==null?'?':(g??0)>=5||Math.abs(o??0)>=20?'w':'ok','黃金與油價',`金 ${pc(g)}・油 ${pc(o)}`,'黃金要分辨恐慌型或通膨型；油價急漲 >20% 推升通膨與升息預期，電子股估值受壓'));
 H.push(['四、自己的部位']);
 const rp=openPos().filter(p=>p.acct==='R'),hit=rp.filter(p=>pq(p).v&&num(p.stop)&&pq(p).v<=num(p.stop));
 H.push(st(!rp.length?'?':hit.length?'x':'ok','右側部位停損與停利',!rp.length?'無右側部位':hit.length?hit.length+' 檔跌破停損':'都在停損價之上','右側進場後跌破月線、季線就停損，不要改稱長期投資；型態三高檔盤整轉弱 → 獲利了結轉往下一個族群'));
 H.push(st(tp&&tp.m20!=null?(tst.lv>=1?'w':'ok'):'?','加權均線位置',tp&&tp.m20!=null?`${tst.t}・${align(tp).t.split('（')[0]}`:'—','買的位階越高，等的年數越長；跌破月線先減碼右側、不加碼'));
 // ===== 修正／恐慌：機會 =====
 const P=[];
 P.push(['一、賣壓衰竭（被迫賣壓出盡）']);
 P.push(st(mt==null?'?':mt<140?'g':mt<s.m1?'g':mt<166?'w':'ok','融資維持率（上市櫃合併）',mt==null?'—':fmt(mt,1)+'%',(mt!=null?'<b>目前：'+mmState(mt,v.date)+cfT(v,'maint')+'</b><br>':'')+(()=>{const fd=S.feed[v.cf&&v.cf.maint||v.date]||{};const ms=fd.maintSrc||'';return mt==null?'':/yudayuyu/.test(ms)?'<span class="note">來源：GitHub 儀表板（上市櫃合併）</span><br>':'<b style="color:var(--hot)">⚠ 當天未取得 GitHub 資料，改用'+esc(ms||'其他來源')+'，數字可能與 GitHub 不同</b><br>'})()+'市場狀態：166% 以上＝融資戶持股無壓力；150% 以下＝融資戶開始承壓，市場有下行風險；140% 以下＝大量融資戶接近追繳區，多殺多風險升高；追繳線以下＝強制斷頭，系統性賣壓，極度恐慌（自備四成、借六成，初始 166%；跌破追繳線追繳，2 日內未補足斷頭）'+(mt!=null&&mt<mcLine(v.date)?'<br><b style="color:var(--boil)">⚠ 已跌破追繳線：</b>'+mcTimeline(v.date).html:'')+mcHtml()));P.at(-1).h=true;
 const ld=n('limitDown');P.push(st(ld==null?'?':ld>=s.ld?'g':'ok','跌停家數',ld==null?'—':fmt(ld)+' 家'+(v.ldPart?'（僅上市，上櫃未取得）':''),'極端跌停家數＝恐慌性不計代價賣出（第 4 層情緒）'));
 P.push(st(fs==null?'?':fs<=-5?'g':'ok','外資連續賣超',fs==null?'—':(fs<0?'連 '+(-fs)+' 賣':'連 '+fs+' 買'),'反轉指標：有人賣就有人接，只要基本面沒惡化、外資只是調節，反而是機會'));
 P.push(['二、不對稱機會（價格遠低於價值）']);
 P.push(st(vix==null?'?':vix>40?'g':vix>30?'g':vix>20?'w':'ok','VIX（美／台）',(vix==null?'—':fmt(vix,1))+(n('twvix')!=null?' ／ 台 '+fmt(n('twvix'),1):''),'門檻用美國 VIX；台指 VIX 平時就比美國高（常見 20–30），只作對照、不套 30／40 門檻。'+'>30 亮燈、>40 強亮（三角型第 1 批）、>45 且維持率 <140 第 2 批；恐慌的極值就是布局的座標'));
 const dpos=(m,t)=>c&&m?`${t} ${pc((c/m-1)*100)}`:null;
 P.push(st(!c||!m1?'?':(m5&&c<=m5*1.02)||(m2&&c<m2)?'g':c<m1?'w':'ok','加權長均線位階',[dpos(m1,'年'),dpos(m2,'2年'),dpos(m5,'5年'),dpos(m10,'10年')].filter(Boolean).join('・')||'—','跌破年線升一檔現金流；2 年線三角型第 1 批、5 年線第 2 批、10 年線第 3 批'));
 P.push(st(rows.length?ice.length?'g':'ok':'?','權值 50 冰水名單',rows.length?`${ice.length} 檔：${ice.slice(0,4).map(q=>q.x.name).join('、')||'無'}`:'—','前 50 大跌到 2 年線下或 5 年線附近、基本面仍在 → 左側分批的權值選擇（請到「權值50大」分頁）'));
 P.push(st(rows.length?pb1.length?'g':'ok':'?','股價淨值比 < 1 的權值股',rows.length?`${pb1.length} 檔${pb1.length?'：'+pb1.slice(0,4).map(q=>q.x.name).join('、'):''}`:'—','PB 跌破 1、0.8、0.5，再對照過去的 ROE，是不對稱機會的線索'));
 P.push(['三、政策止血（宣示改變預期）']);
 P.push(st(v.fund?'g':'ok','國安基金',v.fund?(S.feed[v.date]?.fundNote||'已進場'):'未進場','最明確的亮燈訊號，常在指數還沒跌到 5 年線前就宣布，要搭配「位置」層看權值股有多少落入長均。宣布進場＝官方認定非常態，不代表馬上大量投入，但給了市場信心；九次護盤幾乎都在相對低點'));
 {const rr=rows.filter(q=>q.c&&q.L&&q.L.m240),bp=rr.length?Math.round(rr.filter(q=>q.c<q.L.m240).length/rr.length*100):null,top=num(v.top100)??bp;
  const posOk=(c&&m2&&c<m2)||(c&&m5&&c<=m5*1.02)||(top??0)>=30,cl=mcLine(v.date),mOk=mt!=null&&mt<cl,mNear=mt!=null&&mt<140,vOk=vix!=null&&vix>40;
  const k=[!!v.fund,posOk,mOk||mNear,vOk],nOk=k.filter(Boolean).length;
  P.push(st(nOk>=4?'g':v.fund&&nOk>=2?'w':'ok','國安基金共振（第二批主力佐證）',`${nOk}／4：國安基金${v.fund?'✓':'—'}　長均線到位${posOk?'✓':'—'}　融資斷頭${mOk?'✓':mNear?'◐':'—'}　VIX 極端${vOk?'✓':'—'}`,`長均線到位＝加權跌破 2 年線或貼近 5 年線，或權值股 ≥30% 落入年線下（目前 ${top==null?'—':top+'%'}）；融資斷頭＝維持率跌破追繳線 ${cl}%（◐＝低於 140%）；VIX 極端＝>40。四項一起出現，可能是中長期期望值相對高的配置點，國安基金是投入第二批主力時最有份量的佐證之一。`))}
 P.push(st(rows.length?bbOn.length?'g':'ok':'?','權值股庫藏股',bbOn.length?bbOn.map(q=>q.x.name).join('、'):'目前無執行中','公司宣布庫藏股也是止血訊號，真正的效益是讓恐慌降溫'));
 P.push(['四、出手前的確認']);
 const TC=triCalc(v,r.n,r.noObs),tri=TC.tri;
 P.push(st(r.n>=3?'g':r.n>=1?'w':'ok','五層儀表板',`亮 ${r.n} 層・三角型 ${tri.map((t,i)=>(i+1)+(t?'✓':'—')).join(' ')}`+(TC.why.some(w=>w.length)?'（'+TC.why.map((w,i)=>w.length?`第${i+1}批：${w.join('、')}`:'').filter(Boolean).join('；')+'）':''),'1–2 層警戒＝不交易；3 層以上為強訊號（水溫到冰水區時最強）；三角型 20／30／50 依條件分批'));
 P.push(st('i','六型態與決策七問','到「左側」分頁','先分類下跌原因（型態四局部崩塌直接排除），再走七問；等待的題目越多越要放慢'));
 P.push(st(v.mind?'x':'ok','5D 心態',v.mind?'有警訊':'穩定','睡不好、反覆看盤 → 先降部位，不要加碼'));
 // phase
 const hot=r.z>=3||(c&&m1&&c>m1*1.08&&(vix??99)<20),cold=r.z!=null&&r.z<=1||r.n>=1||(vix??0)>=25||(c&&m1&&c<m1);
 const ph=cold?['修正','var(--cold)','市場在修正或恐慌：找機會點','加權'+(c&&m1&&c<m1?'在年線下':'轉弱')+(r.n?`、儀表板亮 ${r.n} 層`:'')+(vix!=null?`、VIX ${fmt(vix,1)}`:'')+'。左側用時間換空間：訊號到哪裡、資金才走到哪裡。',P,H,'若反彈轉熱，要看的風險']
  :hot?['熱絡','var(--hot)','市場熱絡：先看風險','加權在年線上方且偏強。右側用空間換時間，但要盯資金是否撤出、指數是否只靠少數權值股撐住。',H,P,'若轉為修正，要找的機會']
  :['常溫','var(--warm)','常溫：兩邊都看一下','市場 95% 的時間是常態：左側等待、右側照型態操作。',H,P,'修正時要找的機會'];
 return ph;
}
function renderPlay(v,r){
 const [nm,col,title,why,main,other,alt]=playbook(v,r);
 const IC={x:'✕',w:'!',ok:'✓',g:'★','?':'?',i:'→'},CL={x:'x',w:'w',ok:'o',g:'g','?':'','i':''};
 const html=L=>L.map(it=>Array.isArray(it)?`<h3 class="grp">${esc(it[0])}</h3>`:`<div class="chk ${CL[it.k]}"><i>${IC[it.k]}</i><b>${esc(it.t)}</b><span class="v">${esc(it.val)}</span><div class="m">${it.h?it.m:esc(it.m)}</div></div>`).join('');
 $('#t-phase').innerHTML=`<span class="phase" style="background:${col}">${nm}</span>`;
 $('#t-play-title').textContent=title;$('#t-play-why').textContent=why;
 $('#t-play-main').innerHTML=html(main);$('#t-play-alt-sum').textContent=alt;$('#t-play-other').innerHTML=html(other);
 const cnt=k=>main.filter(x=>!Array.isArray(x)&&x.k===k).length;
 return {nm,warn:cnt('x')+cnt('w'),opp:cnt('g')};
}
// ---------- 權值50 ----------
let W50Z=null;
function fiSum(code,n=5){const ds=Object.keys(S.feed).sort().reverse().filter(d=>S.feed[d].fiBy);let t=0,k=0;for(const d of ds.slice(0,n)){const v=num(S.feed[d].fiBy[code]);if(v!=null){t+=v;k++}}return k?{t,k}:null}
function w50row(x,rank){
 const f=S.f[x.code]||{},c=num(f.close),L={};
 for(const [k,n] of [['m20',20],['m60',60],['m240',240]]){const e=ma(x.code,n);L[k]=e??num(f[k])}
 for(const k of ['m480','m1200','m2400'])L[k]=num(f[k]);
 const d=k=>c&&L[k]?(c/L[k]-1)*100:null;
 const al=align({m20:L.m20,m60:L.m60,m240:L.m240});
 let z=null;
 if(c&&L.m240){const p=d('m240');
  if(c<L.m240&&L.m20!=null&&L.m60!=null&&L.m20<L.m60&&((L.m480&&c<=L.m480)||(L.m1200&&c<=L.m1200*1.05)))z=0;
  else if(c<L.m240||al.k===-2)z=1;
  else if(Math.abs(p)<=5)z=2;
  else if(p>30&&al.k===2)z=4;else z=3}
 const deep=L.m2400&&c<=L.m2400*1.05?'10 年線區':L.m1200&&c<=L.m1200*1.05?'5 年線區・菱型第一批':'';
 const okF=num(f.eps)>0&&(num(f.roe)??0)>=8&&(f.revCum==null||num(f.revCum)>=0);
 const fi=fiSum(x.code,5);
 return {x,rank,f,c,L,d,al,z,deep,okF,fi,st:strength({c,m20:L.m20,m60:L.m60,m240:L.m240,n:999})}
}
function insInfo(f,z){const I=f.ins;const sells=(f.insSell||[]).filter(x=>x&&x.date&&(Date.now()-Date.parse(x.date))<45*864e5);
 if(!I&&!sells.length)return null;const chg=I?num(I.chg):null,hc=I&&I.holdPrev!=null&&I.hold!=null?num(I.hold)-num(I.holdPrev):null,sq=sells.reduce((a,x)=>a+(num(x.qty)||0),0),hi=z===3||z===4;
 let tag=null;
 if(chg!=null&&chg>0)tag=['董監加碼','ok',`${I.ym} 董監合計 +${fmt(chg)} 張`];
 if((chg!=null&&chg<0)||sq>0){const big=(hc!=null&&hc<=-0.5)||(I&&num(I.hold)&&chg&&Math.abs(chg)>0)&&false;tag=[hi?'高位減持':'董監減持','no',`${chg!=null&&chg<0?`${I.ym} 董監合計 ${fmt(chg)} 張`:''}${sq?`${chg!=null&&chg<0?'・':''}近期申報轉讓 ${fmt(sq)} 張`:''}`]}
 return {I,sells,chg,hc,sq,tag,hi}}
function insCell(f,z){const o=insInfo(f,z);if(!o)return '<span class="note">待補</span>';const I=o.I;
 return `${o.tag?`<span class="tag ${o.tag[1]}">${o.tag[0]}</span>`:''}${I?`<div class="note">${esc(I.ym)}：持股 ${I.hold!=null?esc(I.hold)+'%':'—'}${o.hc!=null?`（${o.hc>=0?'+':''}${o.hc.toFixed(2)}）`:''}・增減 ${o.chg!=null?(o.chg>0?'+':'')+fmt(o.chg)+' 張':'—'}</div><div class="note">質押 ${I.pledge!=null?esc(I.pledge)+'%':'—'}${I.pledgePrev!=null&&I.pledge!=null?`（${(num(I.pledge)-num(I.pledgePrev))>=0?'+':''}${(num(I.pledge)-num(I.pledgePrev)).toFixed(1)}）`:''}</div>`:''}${o.sq?`<div class="note bad">申報轉讓 ${fmt(o.sq)} 張（${o.sells.length} 筆）</div>`:''}`}
function obsDays(){const D=(S.obs&&S.obs.days)||{};return Object.keys(D).sort().map(d=>({d,...D[d],main:D[d].main||[],minor:D[d].minor||[]}))}
function obsStreak(upto){const a=obsDays().filter(x=>!upto||x.d<=upto);let n=0;for(let i=a.length-1;i>=0;i--){if(a[i].main.length===0)n++;else break}const last10=a.slice(-10),z=last10.filter(x=>x.main.length===0).length;return {n,z,k:last10.length,a}}
function obsSignal(){const {n,z,k,a}=obsStreak();if(!a.length)return null;const ks=Object.keys(S.feed).filter(d=>num(S.feed[d].taiex)!=null).sort().slice(-60);const tx=ks.map(d=>num(S.feed[d].taiex));const low=tx.length>=20&&tx.at(-1)<=Math.min(...tx.slice(0,-1));
 if(n>=5&&low)return ['長期低點訊號','var(--boil)',`連續 ${n} 個記錄日沒有觀察類股，且加權創近 ${tx.length} 日新低（破底）`];
 if(n>=2||z>=3)return ['中期低點訊號','var(--hot)',n>=2?`連續 ${n} 個記錄日沒有觀察類股`:`近 ${k} 個記錄日有 ${z} 天沒有觀察類股`];
 if(n===1)return ['短期放緩','var(--warm)','今天完全沒有觀察類股：市場當天行情差'];
 return ['正常','var(--cold)','今天有觀察類股，市場仍有新的強勢訊號']}
function obsGrpToday(x){const m={};for(const[t,L]of[['★',x.main],['☆',x.minor]])for(const it of L){const g=it.g||'未分類';(m[g]=m[g]||[]).push([t,it])}return m}
function obsChip(t,it){return `<span class="pill" style="background:${t==='★'?'var(--hot)':'#2a3a66'};color:${t==='★'?'#0b1433':'#e8ecff'};margin:2px 4px 2px 0;display:inline-block">${t} ${esc(it.c||'')} ${esc(it.n||'')}${it.note?'（'+esc(it.note)+'）':''}</span>${it.c?`<button type="button" class="kmini" data-sk="${esc(it.c)}" data-skn="${esc(it.n||'')}">K</button>`:''}`}
const KSECN={"食品": 16, "塑膠": 17, "鋼鐵": 24, "建材營造": 28, "航運": 29, "金融保險": 31, "油電燃氣": 35, "半導體": 36, "電腦週邊": 37, "光電": 38, "通信網路": 39, "電子零組件": 40, "水泥": 15, "紡織纖維": 18, "電機機械": 19, "電器電纜": 20, "化學": 4, "玻璃陶瓷": 22, "造紙": 23, "橡膠": 25, "汽車": 26, "電子通路": 41, "資訊服務": 42, "其他電子": 43, "觀光餐旅": 30, "貿易百貨": 32, "其他": 33},KSEC=new Set(Object.keys(KSECN));
const KC={},KD={};let KIX=null,KIXT=0;
// Claude 版：歷史包 P-NN（半年不動）＋近期包 M-年月-分片（每天更新）接成一檔 K 線
const kDoc=id=>KD[id]||(KD[id]=db.doc('kline/'+id).get().then(s=>{if(!s.exists){delete KD[id];return null}return s.data()},e=>{delete KD[id];throw e}));
async function loadPack(id){
 if(!KIX||Date.now()-KIXT>6e5){const s=await db.doc('kline/IDX').get();if(!s.exists)return null;const n=s.data();if(KIX)for(const k in KD)if((KIX.h||{})[k]!==(n.h||{})[k])delete KD[k];KIX=n;KIXT=Date.now()}
 const w=KIX.s[id];if(!w)return null;
 const docs=await Promise.all([w[0],...KIX.m.map(m=>'M-'+m+'-'+w[1])].map(kDoc)),o={sym:id,name:'',closes:{},ohlc:{},vol:{},rs:{}};
 docs.forEach((D,i)=>{if(!D||!D.s)return;const e=D.s[id];if(!e)return;const a=i?e:e.r;if(!i)o.name=e.n;D.d.forEach((d,j)=>{const r=a[j];if(!r)return;o.ohlc[d]=r.slice(0,4);o.closes[d]=r[3];if(r[4]!=null)o.vol[d]=r[4];if(r[5]!=null)o.rs[d]=r[5]})});
 if(!Object.keys(o.rs).length)delete o.rs;return Object.keys(o.closes).length?o:null}
// 上市、上櫃 ETF 日 K：網頁附帶的檔案（tools/etf_pack.py 產生），K 線包還沒收錄時用
const EK={};async function loadEtf(id){if(!/^00\d{2,4}[A-Z]?$/.test(id))return null;let h=0;for(const x of id)h=(h*31+x.charCodeAt(0))%16;
 const D=await(EK[h]||(EK[h]=fetch('stk/etf/E'+h+'.json').then(r=>{if(!r.ok)throw new Error('etf '+r.status);return r.json()}).catch(e=>{delete EK[h];throw e}))),e=D.s[id];if(!e)return null;
 const o={sym:id,name:e.n,closes:{},ohlc:{},vol:{}};e.r.forEach((r,i)=>{if(!r)return;const d=D.d[i];o.ohlc[d]=r.slice(0,4);o.closes[d]=r[3];if(r[4]!=null)o.vol[d]=r[4]});return o}
async function loadK(id){if(KC[id]&&Date.now()-KC[id].__t<6e5)return KC[id];let o=null;
 try{if(window.__GH){const r=await fetch('data/feed/kline/'+encodeURIComponent(id)+'.json?v='+(window.FEED_UPD||''));if(r.ok)o=await r.json()}
  else if(typeof db!=='undefined'&&db){
   // 依序找：K 線包 → 股票分頁的全市場日 K → ETF 檔 → 個人補的 K 線；前一個讀取失敗就試下一個
   const L=[()=>loadPack(id),()=>/^[1-9]\d{3}$/.test(id)&&window.__stk?window.__stk.kline(id):null,()=>loadEtf(id),async()=>{if(!/^[0-9A-Z]+$/.test(id))return null;const sn=await db.doc('kline/p-'+id).get();return sn.exists?sn.data():null}];
   for(const f of L){try{o=await f()}catch(e){console.error(e)}if(o&&o.closes)break}}}catch(e){console.error(e)}
 if(o&&o.closes){Object.defineProperty(o,'__t',{value:Date.now()});KC[id]=o}return o&&o.closes?o:null}
function kMsg(t){$('#k-title').textContent=t;$('#kdlg .seg').innerHTML='';$('#k-body').innerHTML='<p class="note" style="padding:20px">'+esc(t)+'</p>';if(!$('#kdlg').open)$('#kdlg').showModal()}
async function openStockK(code,name){code=cleanCode(code);kMsg('載入 '+name+' K 線…');const o=await loadK(code);if(!o){kMsg(name+' '+code+'：K 線資料還沒建立，下次自動更新後就有。');return}
 const sym='K'+code;S.px[sym]={sym,name,closes:o.closes,ohlc:o.ohlc,vol:o.vol||null,rsh:o.rs||null};KSYM=sym;KNM=(name||o.name||'')+' '+code;KMODE='d';openK()}
async function openSecK(n){kMsg('載入 '+n+' 類股 K 線…');const o=await loadK('SEC'+String(KSECN[n]).padStart(2,'0'));if(!o){kMsg(n+'：K 線資料還沒建立。');return}
 const sym='Q'+n;S.px[sym]={sym,name:n,closes:o.closes,ohlc:o.ohlc,vol:o.vol||null};KSYM=sym;KNM=n+' 類股指數';KMODE='d';openK()}
async function openGroupK(gn){const g=((S.rot&&S.rot.groups)||[]).find(x=>x.n===gn);if(!g)return;kMsg('載入 '+gn+' 族群 K 線…');
 const L=(await Promise.all(g.s.map(c=>loadK(c)))).filter(Boolean);if(!L.length){kMsg(gn+'：成分股 K 線資料還沒建立。');return}
 const ds=[...new Set(L.flatMap(o=>Object.keys(o.ohlc||{})))].sort();const base=L.map(o=>{const d=ds.find(x=>o.ohlc[x]);return d?o.ohlc[d][3]:null});
 const cl={},oh={};for(const d of ds){const v=L.map((o,i)=>o.ohlc[d]&&base[i]?o.ohlc[d].map(x=>x/base[i]*100):null).filter(Boolean);if(v.length*2<L.length)continue;
  const av=j=>v.reduce((a,x)=>a+x[j],0)/v.length;let O=av(0),H=av(1),Lo=av(2),C=av(3);H=Math.max(H,O,C);Lo=Math.min(Lo,O,C);oh[d]=[O,H,Lo,C].map(x=>+x.toFixed(2));cl[d]=oh[d][3]}
 const rh={};{const all=[...new Set(L.flatMap(o=>Object.keys(o.rs||{})))];for(const d of all){const a=L.map(o=>o.rs&&o.rs[d]).filter(x=>x!=null);if(a.length*2>=L.length)rh[d]=Math.round(a.reduce((x,y)=>x+y,0)/a.length)}}
 const gv={};for(const d of Object.keys(oh)){const a=L.map(o=>o.vol&&o.vol[d]!=null&&o.ohlc[d]?o.vol[d]*o.ohlc[d][3]/1e5:null).filter(x=>x!=null);if(a.length*2>=L.length)gv[d]=+a.reduce((x,y)=>x+y,0).toFixed(2)}
 const sym='G'+gn;S.px[sym]={sym,name:gn,closes:cl,ohlc:oh,vol:Object.keys(gv).length?gv:null,rsh:Object.keys(rh).length?rh:null};KSYM=sym;KNM=gn+' 族群（等權重，起點＝100，'+L.length+' 檔）';KMODE='d';openK()}
document.addEventListener('click',e=>{const a=e.target.closest('[data-sk]');if(a){e.preventDefault();openStockK(a.dataset.sk,a.dataset.skn||'');return}
 const g=e.target.closest('[data-gk]');if(g){e.preventDefault();openGroupK(g.dataset.gk);return}
 const q=e.target.closest('[data-seck]');if(q){e.preventDefault();openSecK(q.dataset.seck)}});
function addKBtns(){for(const a of document.querySelectorAll('a[data-fund]')){const t=a.textContent.trim();if(/基本面/.test(t))continue;const nx=a.nextElementSibling&&a.nextElementSibling.matches('small')?a.nextElementSibling:a;if(nx.nextElementSibling&&nx.nextElementSibling.classList.contains('kmini'))continue;
  const b=document.createElement('button');b.type='button';b.className='kmini';b.dataset.sk=a.dataset.fund;b.dataset.skn=t;b.textContent='K';nx.after(b)}}
{let pend=false;const run=()=>{pend=false;try{addKBtns();addRsTags()}catch(e){}};new MutationObserver(ms=>{if(pend)return;if(ms.every(m=>[...m.addedNodes].every(n=>n.nodeType!==1||n.matches('.kmini,.rsb,.rsdeep'))))return;pend=true;requestAnimationFrame(run)}).observe(document.documentElement,{childList:true,subtree:true})}
function nameOf(c){c=String(c||'').trim();if(!c)return '';const r=(S.rs&&S.rs.nm&&S.rs.nm[c])||(S.lv&&S.lv.n&&S.lv.n[c.toUpperCase()]);if(r)return r;const st=S.rot&&S.rot.stk&&S.rot.stk[c];if(st&&st.n)return st.n;const w=S.s50&&S.s50.list&&S.s50.list.find(x=>x.code===c);if(w)return w.name;const p=S.px&&S.px['K'+c];return p&&p.name||''}
function rsOf(c){const v=S.rs&&S.rs.r?S.rs.r[c]:null;return v==null?null:v}
function rsColor(v){return v>=90?'#ff7a45':v>=80?'#f4c542':v>=50?'#8fd3ff':'#6b7599'}
function hdOf(c){const x=S.rs&&S.rs.x&&S.rs.x[c];return x&&x[3]!=null?x[3]:null}
function isDeep(hd){return hd!=null&&hd<-25}
function deepTag(hd){return isDeep(hd)?`<span class="rsdeep" style="color:#ff9f43;border:1px solid #ff9f4366;background:#ff9f4314;border-radius:4px;padding:0 4px;font-size:11px;white-space:nowrap" title="股價距一年最高收盤 ${hd}%：RS 高可能只是跌深反彈，上方套牢賣壓重">跌深反彈 ${hd}%</span>`:''}
function deepOff(){try{return localStorage.getItem('rsDeepOff')==='1'}catch(e){return false}}
function deepBar(){const on=deepOff();return `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:0 0 6px"><button type="button" class="kmini" data-rsdeep="1" style="${on?'background:#ff9f43;color:#0b1433;border-color:#ff9f43':''}">${on?'✓ 已篩掉跌深反彈':'篩掉跌深反彈'}</button><span class="note" style="font-size:12px">跌深反彈＝股價距一年最高收盤超過 25%</span></div>`}
function rsTxt(v){return v==null?'':`<b style="color:${rsColor(v)}">RS ${v}</b>`}
function rsBadge(c){const v=rsOf(c);if(v==null)return '';const col=rsColor(v);return `<span class="rsb" style="color:${col};border:1px solid ${col}66;background:${col}14" title="RS 評分：全市場波段相對強度排名（RS5／20／60 加權）">RS ${v}</span>`+deepTag(hdOf(c))}
function addRsTags(){if(!S.rs)return;
 for(const b of document.querySelectorAll('.kmini[data-sk]')){if(b.closest('#rs-list')||b.closest('#early-list')||b.nextElementSibling&&b.nextElementSibling.classList.contains('rsb'))continue;const h=rsBadge(b.dataset.sk);if(h)b.insertAdjacentHTML('afterend',h)}
 for(const b of document.querySelectorAll('.kmini[data-gk]')){if(b.textContent.trim()!=='族群 K'||(b.nextElementSibling&&b.nextElementSibling.classList.contains('rsb')))continue;const g=((S.rot&&S.rot.groups)||[]).find(x=>x.n===b.dataset.gk);if(!g)continue;const a=g.s.map(rsOf).filter(x=>x!=null);if(!a.length)continue;const v=Math.round(a.reduce((x,y)=>x+y,0)/a.length),col=rsColor(v);b.insertAdjacentHTML('afterend',`<span class="rsb" style="color:${col};border:1px solid ${col}66;background:${col}14" title="族群成分股 RS 評分平均">RS 均 ${v}</span>`)}}
// ---------- 法人資金泡泡圖 ----------
const FL={k:'g',am:(()=>{try{return localStorage.getItem('flAm')==='5'?'5':'1'}catch(e){return '1'}})(),pk:(()=>{try{const o=JSON.parse(localStorage.getItem('flPk')||'{}');return {g:o.g&&o.g.length?new Set(o.g):null,i:o.i&&o.i.length?new Set(o.i):null}}catch(e){return {g:null,i:null}}})(),t:null,sel:null,tm:null,upd:''};
const FLQ=[['加速流入','#ff5a5f','買超，而且力道變強'],['流入放緩','#f4a742','還在買超，但力道變弱'],['流出放緩','#8fa3ff','還在賣超，但賣壓變小'],['加速流出','#2ecc71','賣超，而且力道變強']];
const flQ=(x,y)=>x>=0?(y>=0?0:1):(y>=0?2:3);
const flN=(v,d)=>{const t=(Math.abs(v)>=100?v.toFixed(0):v.toFixed(d??1)).replace(/^-(0(\.0)?)$/,'$1');return (+t>0?'+':'')+t};
const flC=v=>`<b style="color:${v>0?'#ff6b6b':v<0?'#2ecc71':'var(--mut)'}">${flN(v)}</b>`;
function flPts(g){const F=S.flow,n=F.d.length,sm=(a,i,k)=>{let t=0;for(let j=i-k+1;j<=i;j++)t+=a[j];return t},o=[];for(let i=Math.max(19,n-20);i<n;i++){const a5=sm(g.v,i,5),a20=sm(g.v,i,20);o.push({i,x:a5,y:a5/5-a20/20,s:sm(g.t,i,20),d:g.v[i]})}return o}
const flOn=g=>{const p=FL.pk[g.k];return !p||p.has(g.n)};
const flAm=q=>FL.am==='1'?q.d:q.x;
function flSave(){try{localStorage.setItem('flPk',JSON.stringify({g:FL.pk.g&&[...FL.pk.g],i:FL.pk.i&&[...FL.pk.i]}));localStorage.setItem('flAm',FL.am)}catch(e){}}
function flPick(){const el=$('#fl-pk');if(!el)return;const b=$('#fl-pkb'),n=FL.G.filter(flOn).length,N=FL.G.length;b.textContent=`選板塊 ${n===N?'全部':n+'／'+N}`;b.classList.toggle('on',n!==N);el.style.display=FL.open?'':'none';if(!FL.open)return;
 el.innerHTML=`<div class="row" style="gap:6px;align-items:center"><b style="font-size:14px">選板塊</b><span style="flex:1"></span><button type="button" class="kmini" data-flp="all">全選</button><button type="button" class="kmini" data-flp="none">清除</button><button type="button" class="kmini" data-flp="top">當日前 10 名</button><button type="button" class="kmini" data-flp="x">收起</button></div><div class="note" style="font-size:12px;margin-top:4px">點一下就加入或移除，圖上只亮選到的板塊。${n?'':'<b style="color:#f4c542">目前沒有選任何板塊，請點選下面的名稱。</b>'}</div><div class="c">${FL.G.map(g=>`<button type="button" data-flc="${esc(g.n)}" class="${flOn(g)?'on':''}" aria-pressed="${flOn(g)}">${flOn(g)?'✓ ':''}${esc(g.n)}</button>`).join('')}</div>`}
const flRs=g=>{if(g.k!=='g')return null;const a=g.c.map(rsOf).filter(x=>x!=null);return a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):null};
function flStop(){cancelAnimationFrame(FL.raf);const was=FL.tm;FL.tm=null;const b=$('#fl-play');if(b)b.textContent='▶ 回放 20 日';if(was&&FL.G&&$('#fl-svg')){FL.t=Math.round(FL.pos??FL.t);for(const q of ['#fl-q','#fl-sel','#fl-mk','#fl-rk'])$(q).style.opacity='';flUpd()}}
function renderFlow(){const el=$('#fl-body');if(!el)return;const F=S.flow;if(!F||!F.g||!F.d||F.d.length<20){el.innerHTML='<p class="note">法人資料累積中。</p>';return}
 const key=F.upd+FL.k+(innerWidth<600);if(FL.key===key&&$('#fl-svg')){if(!FL.tm)flUpd();return}
 flStop();FL.key=key;FL.G=F.g.filter(g=>g.k===FL.k).map(g=>({...g,p:flPts(g)}));const T=FL.G[0].p.length;if(FL.t==null||FL.t>=T||FL.upd!==F.upd)FL.t=T-1;FL.upd=F.upd;if(FL.sel&&!FL.G.some(g=>g.n===FL.sel))FL.sel=null;
 const nar=innerWidth<600,W=nar?400:1000,H=nar?500:560,PL=nar?40:56,PR=8,PT=20,PB=38,FS=nar?13:13;
 const mx=Math.max(20,...FL.G.flatMap(g=>g.p.map(q=>Math.abs(q.x)))),my=Math.max(4,...FL.G.flatMap(g=>g.p.map(q=>Math.abs(q.y)))),ms=Math.max(...FL.G.flatMap(g=>g.p.map(q=>q.s)),1);
 const sl=(v,c)=>Math.sign(v)*Math.log1p(Math.abs(v)/c),RM=nar?25:42,cx=(PL+W-PR)/2,cy=(PT+H-PB)/2,hw=(W-PR-PL)/2-RM*.8,hh=(H-PB-PT)/2-RM*.8,X=v=>cx+sl(v,3)/sl(mx,3)*hw,Y=v=>cy-sl(v,.5)/sl(my,.5)*hh,r=v=>(nar?5:7)+Math.sqrt(v/ms)*(RM-(nar?5:7));
 Object.assign(FL,{X,Y,r,W,H,FS,PL,PR,PT,PB,nar});
 const tk=(m,L)=>L.filter(v=>v<=m*1.05),tx=tk(mx,nar?[5,30,200]:[5,20,50,200,1000]),ty=tk(my,nar?[1,5,30]:[1,3,10,30,100]),gl='rgba(140,170,255,.13)';
 let g=`<rect x="${PL}" y="${PT}" width="${cx-PL}" height="${cy-PT}" fill="#8fa3ff" fill-opacity=".05"/><rect x="${cx}" y="${PT}" width="${W-PR-cx}" height="${cy-PT}" fill="#ff5a5f" fill-opacity=".07"/><rect x="${PL}" y="${cy}" width="${cx-PL}" height="${H-PB-cy}" fill="#2ecc71" fill-opacity=".06"/><rect x="${cx}" y="${cy}" width="${W-PR-cx}" height="${H-PB-cy}" fill="#f4a742" fill-opacity=".05"/>`;
 for(const v of tx)for(const q of[v,-v])g+=`<line x1="${X(q)}" x2="${X(q)}" y1="${PT}" y2="${H-PB}" stroke="${gl}"/><text x="${X(q)}" y="${H-PB+FS+2}" font-size="${FS-1}" fill="var(--mut)" text-anchor="middle">${q>0?'+':''}${q}</text>`;
 for(const v of ty)for(const q of[v,-v])g+=`<line x1="${PL}" x2="${W-PR}" y1="${Y(q)}" y2="${Y(q)}" stroke="${gl}"/><text x="${PL-4}" y="${Y(q)+4}" font-size="${FS-1}" fill="var(--mut)" text-anchor="end">${q>0?'+':''}${q}</text>`;
 g+=`<line x1="${cx}" x2="${cx}" y1="${PT}" y2="${H-PB}" stroke="rgba(255,255,255,.35)"/><line x1="${PL}" x2="${W-PR}" y1="${cy}" y2="${cy}" stroke="rgba(255,255,255,.35)"/>`;
 g+=[[W-PR-6,PT+FS+4,'end',0],[W-PR-6,H-PB-8,'end',1],[PL+6,PT+FS+4,'start',2],[PL+6,H-PB-8,'start',3]].map(([x,y,a,q])=>`<text x="${x}" y="${y}" font-size="${FS+1}" font-weight="700" fill="${FLQ[q][1]}" fill-opacity=".85" text-anchor="${a}">${FLQ[q][0]}</text>`).join('');
 g+=`<text x="${cx}" y="${H-4}" font-size="${FS-1}" fill="var(--mut)" text-anchor="middle">← 賣超　近 5 日買賣超（億元）　買超 →</text><text x="2" y="${FS}" font-size="${FS-1}" fill="var(--mut)">力道變化（億元／日）</text>`;
 const s1=n=>n.split(/[／（]/)[0],sn=n=>nar&&FL.G.filter(z=>s1(z.n)===s1(n)).length===1?s1(n):n.replace('（網通／消費）','／消費');
 const ord=[...FL.G].sort((a,b)=>b.p.at(-1).s-a.p.at(-1).s);
 el.innerHTML=`<div class="flseg"><button type="button" data-flk="g" class="${FL.k==='g'?'on':''}">概念族群</button><button type="button" data-flk="i" class="${FL.k==='i'?'on':''}">官方產業</button><span style="flex:1"></span><button type="button" id="fl-pkb"></button><button type="button" id="fl-play">▶ 回放 20 日</button></div>
 <div id="fl-pk" class="flpk" style="display:none"></div>
 <div class="flseg" style="margin:4px 0"><span class="note">泡泡上的金額</span><button type="button" data-fla="1" class="${FL.am==='1'?'on':''}" style="min-height:30px;font-size:13px">當日</button><button type="button" data-fla="5" class="${FL.am==='5'?'on':''}" style="min-height:30px;font-size:13px">近 5 日</button></div>
 <div class="row" style="gap:8px;flex-wrap:nowrap"><input type="range" id="fl-t" min="0" max="${T-1}" value="${FL.t}" style="flex:1;padding:0;min-height:30px" aria-label="日期"><b id="fl-d" style="white-space:nowrap;font-size:14px"></b></div>
 <svg id="fl-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="法人資金泡泡圖">${g}<g id="fl-tr"></g>${ord.map(b=>`<line class="ld" data-ld="${esc(b.n)}" stroke="#cfd8ff" stroke-opacity=".55" stroke-width="1" style="pointer-events:none"/>`).join('')}${ord.map(b=>`<g class="b" data-fln="${esc(b.n)}"><circle class="h" r="${nar?17:14}" fill="transparent"/><circle class="c" r="8" fill-opacity=".38" stroke-width="1.5"/></g>`).join('')}${ord.map(b=>`<g class="l" data-l="${esc(b.n)}" text-anchor="middle" stroke="#0b1433" stroke-width="3" stroke-linejoin="round"><text y="${-1}" font-size="${FS}" font-weight="700" fill="#fff" style="paint-order:stroke">${esc(sn(b.n))}</text><text class="v" y="${FS}" font-size="${FS-1.5}" fill="#dfe6ff" style="paint-order:stroke"></text></g>`).join('')}</svg>
 <div id="fl-mk" class="note" style="margin-top:4px"></div><div id="fl-sel"></div><div class="flrk" id="fl-rk"></div><div class="flq" id="fl-q"></div>
 <p class="note" style="font-size:12px;margin:8px 0 0">金框＝加速流入，而且成分股 RS 平均 ≥ 70（資金與價格同方向）。公開資料只有買賣股數，金額用股數 × 當日收盤價估算；座標用對數刻度，離中心越遠差距越大。官方產業不含生技醫療。法人買超不保證股價會漲，請搭配型態與 RS 判斷。</p>`;
 const sv=$('#fl-svg');FL.E={};for(const b of FL.G){const e=[...sv.querySelectorAll('g.b')].find(z=>z.dataset.fln===b.n),l=[...sv.querySelectorAll('g.l')].find(z=>z.dataset.l===b.n);FL.E[b.n]={e,h:e.querySelector('.h'),c:e.querySelector('.c'),l,v:l.querySelector('.v'),ld:[...sv.querySelectorAll('.ld')].find(z=>z.dataset.ld===b.n),ox:0,oy:0,tx:0,ty:0,w:[...sn(b.n)].reduce((s,c)=>s+(c.charCodeAt(0)>255?FS:FS*.62),0)+4}}
 FL.pos=FL.t;FL.day=null;flPick();flUpd()}
// 每一格畫面：只移動泡泡、名稱與路徑，不重畫清單
function flFrame(u,snap){const E=FL.E;if(!E)return;const {X,Y,r,FS,W,PR,PL,PT,PB,H}=FL,T=FL.G[0].p.length,a=Math.max(0,Math.min(T-1,Math.floor(u))),b=Math.min(T-1,a+1),f=u-a,day=Math.round(u);FL.pos=u;
 const pos={};for(const g of FL.G){const p=g.p[a],q=g.p[b],x=X(p.x)*(1-f)+X(q.x)*f,y=Y(p.y)*(1-f)+Y(q.y)*f,R=r(p.s)*(1-f)+r(q.s)*f;pos[g.n]=[x,y,R]}
 if(day!==FL.day){FL.day=day;const F=S.flow;$('#fl-d').textContent=F.d[FL.G[0].p[day].i].slice(5).replace('-','/')+(day===T-1?'（最新）':'');$('#fl-t').value=day;
  // 每顆都標名稱：先試泡泡中心與上下，放不下就往外找空位，用細線連回泡泡
  const box=[],B=FL.G.map(g=>[X(g.p[day].x),Y(g.p[day].y),r(g.p[day].s),flOn(g)||FL.sel===g.n]).filter(z=>z[3]);
  for(const g of [...FL.G].sort((m,n)=>(n.n===FL.sel)-(m.n===FL.sel)||n.p[day].s-m.p[day].s)){const o=E[g.n],q=g.p[day],k=flQ(q.x,q.y),gold=day===T-1&&k===0&&flRs(g)>=70,on=FL.sel===g.n,pk=flOn(g)||on,x=X(q.x),y=Y(q.y),R=r(q.s),h=FS*2.1;
   o.c.style.fill=FLQ[k][1];o.c.style.stroke=on?'#fff':gold?'#ffd54a':FLQ[k][1];o.c.style.strokeWidth=on||gold?3:1.5;o.e.style.opacity=!pk?.1:FL.sel&&!on?.45:1;o.e.style.pointerEvents=pk?'':'none';const vt=flN(flAm(q),Math.abs(flAm(q))<10?1:0)+' 億';o.v.textContent=vt;if(!pk){o.l.style.opacity=0;o.ld.style.opacity=0;continue}
   const w=Math.max(o.w,(vt.length-1)*(FS-1.5)*.6+FS+2),C=[[0,0,R>w*.42?0:14],[0,-R-h/2-1,4],[0,R+h/2+1,5],[R+w/2+2,0,6],[-R-w/2-2,0,6]];
   if(!FL.tm)for(let d=R+12;d<R+110;d+=7)for(let a=0;a<16;a++){const t=a*Math.PI/8;C.push([Math.cos(t)*(d+w*.35),Math.sin(t)*d,9+(d-R)*.8])}
   let best=null;for(const [ox,oy,c0] of C){const lx=Math.min(W-PR-w/2,Math.max(PL+w/2,x+ox)),z=[lx-w/2,y+oy-h/2,lx+w/2,y+oy+h/2];if(z[1]<PT+FS||z[3]>H-PB-FS)continue;if(box.some(v=>z[0]<v[2]+1&&z[2]>v[0]-1&&z[1]<v[3]&&z[3]>v[1]))continue;
    let c=c0+(Math.hypot(lx-x-o.tx,oy-o.ty)>30&&o.set?6:0);for(const [bx,by,br] of B){if(bx===x&&by===y)continue;const dx=Math.max(z[0]-bx,0,bx-z[2]),dy=Math.max(z[1]-by,0,by-z[3]),dd=Math.hypot(dx,dy);if(dd<br)c+=dd===0?16:7}
    if(!best||c<best[0])best=[c,lx-x,oy,z]}
   if(!best&&on)best=[0,0,0,[x-w/2,y-h/2,x+w/2,y+h/2]];if(best){box.push(best[3]);if(!o.set){o.ox=best[1];o.oy=best[2]}o.tx=best[1];o.ty=best[2];o.set=1}
   const far=best&&Math.hypot(Math.max(0,Math.abs(best[1])-w/2),Math.max(0,Math.abs(best[2])-h/2))>R+1;o.R=R;o.l.style.opacity=best?(FL.sel&&!on?.35:1):0;o.ld.style.opacity=far?(FL.sel&&!on?.2:1):0;o.hh=h/2;o.ww=w/2}}
 for(const g of FL.G){const o=E[g.n],[x,y,R]=pos[g.n],w=(o.ww||o.w/2)*2,e=snap?1:.12;o.ox+=(o.tx-o.ox)*e;o.oy+=(o.ty-o.oy)*e;const lx=Math.min(W-PR-w/2,Math.max(PL+w/2,x+o.ox)),ly=y+o.oy;o.e.setAttribute('transform',`translate(${x.toFixed(2)} ${y.toFixed(2)})`);o.c.setAttribute('r',R.toFixed(2));o.l.setAttribute('transform',`translate(${lx.toFixed(2)} ${ly.toFixed(2)})`);
  const ex=Math.max(lx-w/2,Math.min(lx+w/2,x)),ey=Math.max(ly-(o.hh||0),Math.min(ly+(o.hh||0),y));const dl=Math.hypot(ex-x,ey-y)||1,q=Math.min(1,R/dl);o.ld.setAttribute('x1',(x+(ex-x)*q).toFixed(1));o.ld.setAttribute('y1',(y+(ey-y)*q).toFixed(1));o.ld.setAttribute('x2',ex.toFixed(1));o.ld.setAttribute('y2',ey.toFixed(1))}
 const sg=FL.G.find(g=>g.n===FL.sel);let tr='';if(sg){const P=sg.p.slice(0,a+1).map(q=>[X(q.x),Y(q.y)]),z=pos[sg.n];tr=`<path d="${[...P,z].map((q,i)=>(i?'L':'M')+q[0].toFixed(1)+' '+q[1].toFixed(1)).join('')}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-dasharray="4 3"/>`+P.map((q,i)=>`<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="2.4" fill="#fff" fill-opacity="${(.25+.6*i/(a+1)).toFixed(2)}"/>`).join('')}
 if(tr||FL.hadTr)$('#fl-tr').innerHTML=tr;FL.hadTr=!!tr}
// 移動到某一天；ms＝每一天花的毫秒數（回放）或總時間（拉日期）
function flGo(to,ms,play){cancelAnimationFrame(FL.raf);const from=FL.pos??to,tot=play?Math.abs(to-from)*ms:ms;let t0=null;const slow=matchMedia('(prefers-reduced-motion:reduce)').matches;
 if(!tot||slow&&!play){FL.t=to;flUpd();return}
 const run=n=>{if(!$('#fl-svg')||!$('#fl-svg').isConnected){FL.tm=null;return}if(t0==null)t0=n;const k=Math.min(1,(n-t0)/tot);flFrame(from+(to-from)*(play?k:1-(1-k)*(1-k)));if(k<1)FL.raf=requestAnimationFrame(run);else{FL.t=to;if(play)flStop();else flUpd()}};FL.raf=requestAnimationFrame(run)}
// 當日買超／賣超族群排行（列出所有板塊，不受選板塊影響）
function flRank(t,day){const el=$('#fl-rk');if(!el)return;const L=FL.G.map(g=>[g,g.p[t].d]),mx=Math.max(...L.map(x=>Math.abs(x[1])),.1),up=L.filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]),dn=L.filter(x=>x[1]<0).sort((a,b)=>a[1]-b[1]),N=FL.all?99:10,d=day.slice(5).replace('-','/'),nm=FL.k==='g'?'族群':'產業';
 const col=(a,ti,c)=>`<div><b style="color:${c}">${ti}　${a.length} 個${nm}</b><div class="note" style="font-size:12px">${d} 當日，億元</div>${a.slice(0,N).map(([g,v],i)=>`<button type="button" data-fln="${esc(g.n)}" class="${flOn(g)?'':'off'}" style="${FL.sel===g.n?'outline:2px solid #fff':''}"><span><em style="font-style:normal">${i+1}. ${esc(g.n)}</em><b style="color:${c};white-space:nowrap">${flN(v)}</b></span><i style="width:${Math.max(2,Math.abs(v)/mx*100).toFixed(0)}%;background:${c}"></i></button>`).join('')||'<p class="note">無</p>'}</div>`;
 el.innerHTML=col(up,'當日買超','#ff6b6b')+col(dn,'當日賣超','#2ecc71')+(Math.max(up.length,dn.length)>10?`<button type="button" id="fl-all" class="kmini" style="grid-column:1/-1;text-align:center;border:1px solid var(--line)">${FL.all?'只看前 10 名':'顯示全部'}</button>`:'')}
function flUpd(){const F=S.flow,sv=$('#fl-svg');if(!sv||!FL.G)return;const t=FL.t,day=F.d[FL.G[0].p[t].i],sg=FL.G.find(g=>g.n===FL.sel),Q=[[],[],[],[]];
 cancelAnimationFrame(FL.raf);FL.day=null;flFrame(t,true);
 for(const g of FL.G){if(!flOn(g))continue;const q=g.p[t],k=flQ(q.x,q.y),rs=flRs(g);Q[k].push([g,q,rs,t===g.p.length-1&&k===0&&rs>=70])}
 const i=FL.G[0].p[t].i,A=F.all;$('#fl-mk').innerHTML=A?`全市場個股法人買賣超：${day.slice(5).replace('-','/')} ${flC(A[i])} 億・近 5 日 ${flC(A.slice(i-4,i+1).reduce((x,y)=>x+y,0))} 億`:'';
 flRank(t,day);
 $('#fl-q').innerHTML='<div class="note" style="grid-column:1/-1;border:0;padding:0">四區清單（數字＝近 5 日買賣超，億元）</div>'+Q.map((L,k)=>`<div style="border-color:${FLQ[k][1]}66"><b style="color:${FLQ[k][1]}">${FLQ[k][0]}　${L.length}</b><div class="note" style="font-size:12px">${FLQ[k][2]}</div>${L.sort((a,b)=>Math.abs(b[1].x)-Math.abs(a[1].x)).map(([g,q,,gold])=>`<button type="button" data-fln="${esc(g.n)}" style="${FL.sel===g.n?'outline:2px solid #fff;':''}${gold?'border-color:#ffd54a':''}">${esc(g.n)} ${flN(q.x,0)}</button>`).join('')}</div>`).join('');
 // 明細
 const D=$('#fl-sel');if(!sg){D.innerHTML='';return}
 const q=sg.p[t],k=flQ(q.x,q.y),rs=flRs(sg);const st=sg.c.map(c=>[c,F.s[c]]).filter(x=>x[1]).sort((a,b)=>b[1][2]-a[1][2]);
 D.innerHTML=`<div style="margin-top:10px;padding:10px;border:1px solid ${FLQ[k][1]}88;border-radius:10px"><div class="row" style="align-items:center"><b style="font-size:16px">${esc(sg.n)}</b><span class="pill" style="background:${FLQ[k][1]};color:#0b1433">${FLQ[k][0]}</span>${sg.k==='g'?`<button type="button" class="kmini" data-gk="${esc(sg.n)}">族群 K</button>`:''}<span style="flex:1"></span><button type="button" id="fl-x" class="kmini">關閉</button></div>
 <div class="n" style="display:flex;flex-wrap:wrap;gap:2px 14px;font-size:13px;margin:6px 0">${`<span>${day.slice(5).replace('-','/')} 當日 ${flC(q.d)} 億</span><span>近 5 日 ${flC(q.x)} 億</span><span>力道變化 ${flC(q.y)} 億／日</span><span>近 20 日買賣金額 ${fmt(q.s,0)} 億</span>`}</div>
 <div class="note" style="font-size:12px">以下為個股最新（${F.upd.slice(5).replace('-','/')}）買賣超，單位億元${sg.m>sg.c.length?`。共 ${sg.m} 檔，只列近 5 日買超、賣超各前 6 名`:''}</div>
 ${st.map(([c,v])=>`<div class="flrow"><b>${esc(c)} ${esc(v[0])}</b><button type="button" class="kmini" data-sk="${esc(c)}" data-skn="${esc(v[0])}">K</button><div class="n"><span>當日 ${flC(v[1])}</span><span>5 日 ${flC(v[2])}</span><span>20 日 ${flC(v[3])}</span><span class="note">5 日外資 ${flN(v[4])}・投信 ${flN(v[5])}</span>${v[6]==null?'':`<span class="note">5 日股價 ${flN(v[6])}%</span>`}</div></div>`).join('')}</div>`}
document.addEventListener('click',e=>{const k=e.target.closest('[data-flk]');if(k){FL.k=k.dataset.flk;FL.sel=null;renderFlow();return}
 if(e.target.closest('#fl-pkb')){FL.open=!FL.open;flPick();return}
 if(e.target.closest('#fl-all')){FL.all=!FL.all;flUpd();return}
 const am=e.target.closest('[data-fla]');if(am){FL.am=am.dataset.fla;flSave();document.querySelectorAll('[data-fla]').forEach(z=>z.classList.toggle('on',z===am));FL.day=null;if(!FL.tm)flUpd();return}
 const pc=e.target.closest('[data-flc]');if(pc){const a=FL.pk[FL.k]||new Set(FL.G.map(g=>g.n));a.has(pc.dataset.flc)?a.delete(pc.dataset.flc):a.add(pc.dataset.flc);FL.pk[FL.k]=FL.G.every(g=>a.has(g.n))?null:a;flSave();flPick();FL.day=null;if(!FL.tm)flUpd();return}
 const pa=e.target.closest('[data-flp]');if(pa){const m=pa.dataset.flp;if(m==='x')FL.open=false;else{FL.pk[FL.k]=m==='all'?null:m==='none'?new Set():new Set([...FL.G].sort((a,b)=>Math.abs(b.p[FL.t].d)-Math.abs(a.p[FL.t].d)).slice(0,10).map(g=>g.n));if(m==='none')FL.sel=null;flSave()}flPick();FL.day=null;if(!FL.tm)flUpd();return}
 if(e.target.closest('#fl-x')){FL.sel=null;flUpd();return}
 const b=e.target.closest('[data-fln]');if(b){if(FL.tm){FL.sel=FL.sel===b.dataset.fln?null:b.dataset.fln;FL.day=null;return}FL.sel=FL.sel===b.dataset.fln?null:b.dataset.fln;flUpd();if(FL.sel&&b.tagName==='BUTTON')$('#fl-svg').scrollIntoView({block:'center',behavior:'smooth'});return}
 if(e.target.closest('#fl-play')){if(FL.tm){flStop();return}const T=FL.G[0].p.length;FL.tm=1;$('#fl-play').textContent='■ 停止';for(const q of ['#fl-q','#fl-sel','#fl-mk','#fl-rk'])$(q).style.opacity='.35';FL.day=null;flFrame(0,true);flGo(T-1,650,true)}});
document.addEventListener('input',e=>{if(e.target.id==='fl-t'){const v=+e.target.value;flStop();FL.t=v;flGo(v,260,false)}});
// 橫條：hb＝由左往右；dv＝中線左右；dvRow 一列（名稱、橫條、數字）
const hbT=(v,mx,c)=>`<div class="t"><i style="width:${Math.max(v?2:0,Math.min(100,Math.abs(v)/mx*100)).toFixed(1)}%;background:${c}"></i></div>`;
const dvT=(v,mx,c)=>{const w=Math.min(50,Math.abs(v||0)/mx*50);return `<div class="dv"><i style="${v<0?`right:50%`:`left:50%`};width:${Math.max(v?1:0,w).toFixed(1)}%;background:${c}"></i></div>`};
const kB=(c,n)=>`<button type="button" class="kmini" data-sk="${esc(c)}" data-skn="${esc(n)}">K</button>`,capT=x=>x==null?'':x>=10000?(x/10000).toFixed(1)+' 兆':x+' 億';
const capSel=th=>`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:2px 0 6px"><span class="note">市值門檻：</span>${[[0,'全部'],[50,'50 億'],[100,'100 億'],[200,'200 億']].map(([v,t])=>`<button type="button" class="kmini" data-hotcap="${v}" style="${v===th?'background:#f4c542;color:#0b1433;border-color:#f4c542':''}">${t}</button>`).join('')}</div>`;
function renderRS(){const el=$('#rs-list');if(!el||!el.isConnected&&!document.body.contains(el))return;const R=S.rs;if(!R||!R.top){el.innerHTML='<p class="note">資料累積中。</p>';return}
 let th=100;try{th=+(localStorage.getItem('hotCap')??100)}catch(e){}
 const dOff=deepOff(),F=R.top.map(f=>({...f,s:f.s.filter(x=>(x.cap==null?th===0:x.cap>=th)&&!(dOff&&isDeep(x.hd??hdOf(x.c))))})).filter(f=>f.s.length).sort((a,b)=>b.s.length-a.s.length);
 el.innerHTML=deepBar()+capSel(th)+`<p class="note" style="margin:0 0 6px">共 ${F.reduce((a,f)=>a+f.s.length,0)} 檔</p>`+(F.length?(()=>{const mc=Math.max(...F.map(f=>f.s.length)),mr=Math.min(150,Math.max(...F.flatMap(f=>f.s.map(x=>Math.abs(x.r3||0))),1));return '<p class="note" style="margin:0 0 4px">橫條＝該產業有幾檔，越長代表強勢越集中。點產業看個股。</p>'+F.map((f,i)=>`<details ${i?'':'open'}><summary class="hd2"><div class="hb"><b>${esc(f.ind)}</b>${hbT(f.s.length,mc,'#ff7a45')}<b>${f.s.length} 檔</b></div></summary><div style="padding:2px 0 8px 12px"><div class="note" style="font-size:12px">橫條與右側數字＝RS60（近 60 日相對加權的強度，+100＝結果是加權的 2 倍）</div>${[...f.s].sort((a,b)=>(b.r3??-999)-(a.r3??-999)).map(x=>`<div class="hb"><span>${x.in?'':'⚠ '}<b>${esc(x.n)}</b> <span class="note">${esc(x.c)}</span>${kB(x.c,x.n)} ${rsTxt(x.rs)} ${deepTag(x.hd??hdOf(x.c))}<span class="note" style="display:block;font-size:12px">${x.cap!=null?'市值 '+capT(x.cap):''}</span></span>${hbT(x.r3,mr,x.r3>=0?'#ff6b6b':'#2ecc71')}<b style="color:${x.r3>=0?'#ff6b6b':'#2ecc71'}">${x.r3>=0?'+':''}${x.r3==null?'—':x.r3.toFixed(0)}</b></div>`).join('')}</div></details>`).join('')})():'<p class="note">這個市值門檻以上沒有 RS 90 分以上的股票。</p>')+`<p class="note" style="margin-top:6px">資料日 ${esc(R.date||'')}・全市場 ${R.n||'—'} 檔</p>`}
function mktFilter(){const L=S.lead;if(!L||!L.tx)return null;const v=L.tx.filter(x=>x),ma=(n,k=0)=>v.slice(v.length-n-k,v.length-k).reduce((a,b)=>a+b,0)/n,m20=ma(20),m60=ma(60),u20=m20>ma(20,5),u60=m60>ma(60,5);
 return m20>m60?['#2ecc71','大盤月線在季線上：正常執行']:(!u20&&!u60)?['#ff5a5f','大盤月線、季線同步向下：提高現金比例，訊號只觀察不追']:['#f4c542','大盤月線在季線下：可做 RS 強勢股，但降低部位']}
function renderEarly(){const el=$('#early-list');if(!el)return;const R=S.rs;if(!R||!R.early){el.innerHTML='<p class="note">資料累積中，下次自動更新後就有。</p>';return}
 const EM=Math.min(120,Math.max(10,...R.early.flatMap(x=>[x.rs5,x.rs20,x.rs60].map(Math.abs)))),mf=mktFilter(),dOff=deepOff(),E=R.early.filter(x=>!(dOff&&isDeep(x.hd??hdOf(x.c)))),sg=v=>`<span style="color:${v>=0?'#ff6b6b':'#2ecc71'}">${(v>=0?'+':'')+v.toFixed(1)}</span>`;
 el.innerHTML=deepBar()+(mf?`<p style="margin:0 0 6px;color:${mf[0]};font-size:13px">● ${mf[1]}</p>`:'')+(E.length?E.map((x,i)=>`<div style="padding:7px 0;border-top:1px solid var(--line);font-size:13px"><div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><b>${i+1}. ${x.in?'':'⚠ '}${esc(x.c)} ${esc(x.n)}</b><button type="button" class="kmini" data-sk="${esc(x.c)}" data-skn="${esc(x.n)}">K</button>${rsTxt(x.rs??rsOf(x.c))}${deepTag(x.hd??hdOf(x.c))}<span class="note" style="font-size:12px">${esc(x.ind)}${x.cap!=null?'・'+(x.cap>=10000?(x.cap/10000).toFixed(1)+' 兆':x.cap+' 億'):''}</span><span style="margin-left:auto;font-size:12px">${x.sig.slice(5).replace('-','/')} 訊號・${x.brk?'<span style="color:#ff6b6b">已突破前高</span>':'<span style="color:#8fd3ff">尚未突破</span>'}</span></div><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:6px">${[['RS5',x.rs5],['RS20',x.rs20],['RS60',x.rs60]].map(([t,v])=>`<div><div style="display:flex;justify-content:space-between"><span class="note">${t}</span>${sg(v)}</div><div class="hb" style="display:block;border:0;padding:2px 0">${hbT(v,EM,v>=0?'#ff6b6b':'#2ecc71')}</div></div>`).join('')}</div><div class="note" style="margin-top:2px">綜合 ${(x.sc>=0?'+':'')+x.sc.toFixed(1)}・距前高 ${x.dh}%・量比 ${x.vr}×</div></div>`).join(''):'<p class="note">近 5 個交易日沒有符合條件的股票'+(dOff&&R.early.length?'（已篩掉跌深反彈）':'')+'。</p>')+
 `<p class="note" style="font-size:12px;margin:8px 0 0">進場：①股價帶量（≥ 20 日均量 1.2 倍）突破訊號日前的 20 日高點；②或拉回月線、量縮後止跌轉強。停損：前波低點或進場價下方 2 倍 ATR。出場：RS5 跌破 0＝警戒；RS20 跌破 0 且 RS 線跌破 20 日均線＝減碼或出場；收盤跌破月線且 RS5 &lt; 0＝出場。點 K 線可看個股的 RS5／20／60 與目前訊號。以上是策略規則整理，尚未用歷史資料回測。</p>`}
function ldrLine(r){const L=S.rs&&S.rs.ldr;if(!L||!L.now||!r)return '';const D=L.d.slice(5).replace('-','/');
 return `<div style="font-size:13px;margin:6px 0;padding:8px;border-radius:8px;background:rgba(255,255,255,.04)"><b>本月領頭羊</b> <span class="note" style="font-size:12px">${D} 選出・下個月重選</span><div style="display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:4px">${L.now.map(x=>`<span style="white-space:nowrap">${esc(x.c)} ${esc(x.n)} <span style="color:${x.ab?'var(--cold)':'var(--boil)'};font-size:12px">${x.ab?'季線上':'季線下'}</span> <button type="button" class="kmini" data-sk="${esc(x.c)}" data-skn="${esc(x.n)}">K</button></span>`).join('')}</div></div>`}
function taiexCloses(){const L=S.lead;if(L&&L.d&&L.tx){if(!S.__txc||S.__txc.n!==L.d.length){const o={};L.d.forEach((d,i)=>{if(L.tx[i])o[d]=L.tx[i]});S.__txc={n:L.d.length,closes:o}}return S.__txc}return S.px.TAIEX}
function rsSeries(){const sym=String(KSYM),T=taiexCloses();if(!'KGQ'.includes(sym[0])||!T||!T.closes||!KB)return null;const td=Object.keys(T.closes).sort();
 const tAt=d=>{let lo=0,hi=td.length-1,k=-1;while(lo<=hi){const m=(lo+hi)>>1;if(td[m]<=d){k=m;lo=m+1}else hi=m-1}return k<0?null:T.closes[td[k]]};
 const v=KB.bars.map(b=>{const t=tAt(b.d);return t?b.c/t*1e4:null}),n=KMODE==='w'?3:20,hw={w:52,m:12}[KMODE]||250;
 // 月 K 用日資料算近 20 個交易日（1 個月）平均，取每月最後一天
 const day=KMODE==='m'?series(sym).map(([d,c])=>{const t=tAt(d);return [d,t?c/t*1e4:null]}):KB.bars.map((b,i)=>[b.d,v[i]]),mm={};
 day.forEach(([d],i)=>{if(i+1<n)return;const a=day.slice(i+1-n,i+1);if(a.every(x=>x[1]!=null))mm[d]=a.reduce((x,y)=>x+y[1],0)/n});
 const ma=KB.bars.map(b=>mm[b.d]??null);
 const nh=v.map((q,i)=>q!=null&&i>=20&&q>=Math.max(...v.slice(Math.max(0,i-hw+1),i+1).filter(x=>x!=null))*0.9999);
 return {v,ma,nh,n}}
function rsHist(){const P=S.px[String(KSYM)];const h=P&&P.rsh;if(!h)return null;const ds=Object.keys(h).sort();if(ds.length<20)return null;
 const at=d=>{let lo=0,hi=ds.length-1,k=-1;while(lo<=hi){const m=(lo+hi)>>1;if(ds[m]<=d){k=m;lo=m+1}else hi=m-1}if(k<0)return null;return (new Date(d)-new Date(ds[k]))/864e5<=7?h[ds[k]]:null};
 const v=KB.bars.map(b=>at(b.d)),n=KMODE==='w'?4:20,ma=v.map((_,i)=>{if(i+1<n)return null;const q=v.slice(i+1-n,i+1);return q.some(x=>x==null)?null:q.reduce((x,y)=>x+y,0)/n});return {v,ma,n,from:ds[0]}}
function rsSvg(){const R=rsSeries();if(!R)return '';const H0=rsHist();const [s0,s1]=KV,B=KB.bars.slice(s0,s1),NH=R.nh.slice(s0,s1),SC=H0?H0.v.slice(s0,s1):B.map(()=>null);
 const base=R.v.slice(s0,s1).find(x=>x!=null);if(!base)return '';const pc=q=>q==null?null:(q/base-1)*100,V=R.v.slice(s0,s1).map(pc),MA=R.ma.slice(s0,s1).map(pc);
 const all=[0,...V,...MA].filter(x=>x!=null);
 const nar=innerWidth<600,FS=nar?20:11,W=720,H=nar?260:130,PL=6,PR=nar?96:58,PT=8,PB=nar?30:18,N=B.length,bw=(W-PL-PR)/N,lo=Math.min(...all),hi=Math.max(...all);
 const x=i=>PL+bw*(i+.5),y=q=>PT+(H-PT-PB)*(1-(q-lo)/((hi-lo)||1));
 const path=a=>{let d='',pen=false;a.forEach((q,i)=>{if(q==null){pen=false;return}d+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(q).toFixed(1);pen=true});return d};
 const sg=q=>(q>=0?'+':'')+q.toFixed(1)+'%',ticks=[lo,0,hi].map(t=>+t.toFixed(1)).filter((t,i,a)=>t===0||!a.some(u=>u===0&&Math.abs(u-t)<(hi-lo)*.15));
 return `<svg data-hxl="k" viewBox="0 0 ${W} ${H}"${hxAttr(B.map((b,i)=>x(i)),B.map((b,i)=>`${b.d}\n相對加權 ${V[i]==null?'—':sg(V[i])}${MA[i]!=null?'　均線 '+sg(MA[i]):''}${SC[i]!=null?'\nRS 評分 '+SC[i]:''}${NH[i]?'\nRS 線一年新高':''}`),PT,H-PB)} style="width:100%;height:auto;display:block" role="img" aria-label="RS 線">
 ${ticks.map(t=>`<line x1="${PL}" x2="${W-PR}" y1="${y(t)}" y2="${y(t)}" stroke="${t===0?'rgba(255,255,255,.35)':'var(--line)'}"/><text x="${W-PR+4}" y="${y(t)+4}" font-size="${FS}" fill="${t>0?'#ff6b6b':t<0?'#2ecc71':'var(--mut)'}">${t===0?'0%':sg(t)}</text>`).join('')}
 <path d="${path(MA)}" fill="none" stroke="#b48cff" stroke-width="1.3" stroke-dasharray="5 3"/><path d="${path(V)}" fill="none" stroke="#5fd4c4" stroke-width="1.8"/>
 ${NH.map((h,i)=>h&&V[i]!=null?`<circle cx="${x(i).toFixed(1)}" cy="${y(V[i]).toFixed(1)}" r="${nar?5:3}" fill="#2ecc71"/>`:'').join('')}</svg>`}
function rsBlock(){const sym=String(KSYM),kd=sym[0];if(!'KGQ'.includes(kd))return '';const code=sym.slice(1),P=S.px[sym],T=taiexCloses();if(!P||!T||!T.closes)return '';
 const ds=Object.keys(P.closes).filter(d=>T.closes[d]).sort();if(ds.length<70)return '';const N=ds.length,cl=ds.map(d=>P.closes[d]),tx=ds.map(d=>T.closes[d]),rl=cl.map((c,i)=>c/tx[i]);
 const rsn=n=>((cl[N-1]/cl[N-1-n])/(tx[N-1]/tx[N-1-n])-1)*100,r5=rsn(5),r20=rsn(20),r60=rsn(60),sc=r5*.2+r20*.5+r60*.3;
 const ma=(a,n,k=0)=>a.slice(a.length-n-k,a.length-k).reduce((x,y)=>x+y,0)/n,m20=ma(cl,20),m60=ma(cl,60),rm20=ma(rl,20);
 const O=P.ohlc||{},hiOf=d=>O[d]?O[d][1]:P.closes[d],pHi=Math.max(...ds.slice(N-21,N-1).map(hiOf)),c=cl[N-1];
 const yh=(c/Math.max(...cl.slice(-250))-1)*100,rsHi=rl[N-1]>Math.max(...rl.slice(N-21,N-1)),pxBrk=c>pHi,near=c>=pHi*.95&&c<=pHi,trend=c>m20&&m20>m60&&m20>ma(cl,20,5),rsUp=rm20>ma(rl,20,5),allPos=r5>0&&r20>0&&r60>0;
 const sig=r20<0&&rl[N-1]<rm20?['#ff5a5f','RS20 跌破 0 且 RS 線在 20 日均線下：相對轉弱，減碼或出場']:c<m20&&r5<0?['#ff5a5f','收盤跌破月線且 RS5 < 0：出場訊號']:
  rsHi&&near&&allPos&&trend&&rsUp?['#2ecc71','提前轉強：RS 線創 20 日新高、股價距前高 5% 內尚未突破']:rsHi&&pxBrk?['#2ecc71','RS 線與股價同創 20 日新高：強勢突破']:
  r5<0&&r20>0?['#f4c542','RS5 跌破 0：短線轉弱，提高警戒']:rl[N-1]>=rm20?['#8fd3ff','RS 線在 20 日均線上：強於大盤']:['#ff5a5f','RS 線在 20 日均線下：落後大盤'];
 const gm=kd==='G'?(((S.rot&&S.rot.groups)||[]).find(x=>x.n===code)||{s:[]}).s:null,ga=gm?gm.map(rsOf).filter(x=>x!=null):[],rv=kd==='K'?rsOf(code):ga.length?Math.round(ga.reduce((x,y)=>x+y,0)/ga.length):null,who=kd==='K'?'這檔':kd==='G'?'這個族群（等權重）':'這個類股指數',sg=v=>`<b style="color:${v>=0?'#ff6b6b':'#2ecc71'}">${v>=0?'+':''}${v.toFixed(1)}</b>`;
 return `<div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--line)"><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center"><b>RS 線（相對加權）</b>${rv==null?'':kd==='K'?rsBadge(code).replace(/<span class="rsdeep"[\s\S]*$/,''):`<span class="rsb" style="color:${rsColor(rv)};border:1px solid ${rsColor(rv)}66;background:${rsColor(rv)}14" title="族群成分股 RS 評分平均">RS 均 ${rv}</span>`}<span style="color:${sig[0]};font-size:13px">${sig[1]}</span></div>
 <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:13px;margin-top:4px"><span>RS5 ${sg(r5)}</span><span>RS20 ${sg(r20)}</span><span>RS60 ${sg(r60)}</span><span>綜合 ${sg(sc)}</span><span class="note">距 20 日高 ${((c/pHi-1)*100).toFixed(1)}%・距一年高 ${yh.toFixed(1)}%</span>${deepTag(+yh.toFixed(1))}</div>
 <div id="k-rs" style="margin-top:4px"></div>
 <p class="note" style="font-size:12px;margin:2px 0 0">RS5／RS20／RS60＝${who}相對加權的強度，正數＝贏大盤、負數＝輸大盤，+50＝結果是加權的 1.5 倍；綜合＝RS5×20%＋RS20×50%＋RS60×30%（資料到 ${ds[N-1]}）。圖：實線＝個股相對加權的累積漲跌（畫面最左邊那天為 0%）、虛線＝${{w:'3 週',m:'1 個月（近 20 個交易日）'}[KMODE]||'20 日'}均線、綠點＝RS 線一年新高；跟上方 K 線同步縮放、平移，移動任一張圖的指標，兩張圖會在同一天顯示日期，提示框也有當天的 RS 評分${kd==='G'?'（成分股平均）':''}。${rv==null?'':kd==='K'?`RS 評分 ${rv}＝綜合分數贏過全市場 ${rv}% 的股票。`:`RS 均 ${rv}＝成分股 RS 評分的平均。`}</p></div>`}
function renderHot(){const el=$('#hot-list');if(!el||!el.isConnected&&!document.body.contains(el))return;const H=S.hot;
 if(!H){el.innerHTML='<p class="note">資料累積中。</p>';return}
 let th=100;try{th=+(localStorage.getItem('hotCap')??100)}catch(e){}
 const F=(H.flags||[]).map(f=>{const s=(f.s||[]).filter(x=>x.cap==null?th===0:x.cap>=th);return {...f,s,n:s.length,out:s.filter(x=>!x.in).length}}).filter(f=>f.out>=3).sort((a,b)=>b.out-a.out);
 const HM=Math.min(150,Math.max(25,...F.flatMap(f=>f.s.map(x=>x.r4||0))));
 const sel=capSel(th);
 el.innerHTML=sel+(F.length?F.map(f=>`<div style="margin:6px 0;padding:8px;border-radius:8px;border:1px solid #f4c542;background:rgba(244,197,66,.10)"><b>${esc(f.ind)}</b>　強勢 ${f.n} 檔，其中 <b style="color:#f4c542">${f.out} 檔不在族群名單</b>${(()=>{const TOPN=innerWidth<600?4:6,L=[...f.s].sort((a,b)=>(b.r4??-999)-(a.r4??-999)),row=x=>`<div class="hb"><span>${x.in?'':'⚠ '}<b>${esc(x.n)}</b> <span class="note">${esc(x.c)}</span>${kB(x.c,x.n)}<span class="note" style="display:block;font-size:12px;white-space:nowrap">${x.cap!=null?'市值 '+capT(x.cap):''}${x.lu?`・<b style="color:#ff6b6b">漲停 ${x.lu} 次</b>`:''}</span></span>${hbT(x.r4,HM,'#f4c542')}<b>${x.r4!=null?(x.r4>0?'+':'')+x.r4.toFixed(0)+'%':'—'}</b></div>`;return L.slice(0,TOPN).map(row).join('')+(L.length>TOPN?`<details><summary class="note" style="cursor:pointer;padding:6px 0">其餘 ${L.length-TOPN} 檔</summary>${L.slice(TOPN).map(row).join('')}</details>`:'')})()}</div>`).join(''):'<p class="note">這個市值門檻以上，目前沒有名單外的集中強勢產業。</p>')+`<p class="note" style="margin-top:6px">期間 ${esc(H.from||'')} ～ ${esc(H.upd||'')}；橫條＝近 20 個交易日漲幅，由大到小；⚠ ＝不在族群名單。</p>`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-rsdeep]');if(!b)return;try{localStorage.setItem('rsDeepOff',deepOff()?'0':'1')}catch(x){}try{renderRS()}catch(x){}try{renderEarly()}catch(x){}setTimeout(()=>{try{addKBtns();addRsTags()}catch(x){}},0)});
document.addEventListener('click',e=>{const b=e.target.closest('[data-hotcap]');if(!b)return;try{localStorage.setItem('hotCap',b.dataset.hotcap)}catch(x){}renderHot();try{renderRS()}catch(x){}setTimeout(()=>{try{addRsTags()}catch(x){}},0)});
function rotCover(codes){const G=(S.rot&&S.rot.groups)||[],at={};for(const g of G)for(const c of g.s||[])(at[c]=at[c]||[]).push(g.n);
 const inn=codes.filter(c=>at[c]),out=codes.filter(c=>!at[c]),gs=[...new Set(inn.flatMap(c=>at[c]))];
 let h=gs.length?`<div class="note" style="margin-top:4px">族群輪動對應：${gs.map(esc).join('、')}</div>`:'';
 if(out.length>=2&&out.length*2>=codes.length)h+=`<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:rgba(244,197,66,.15);color:#f4c542;font-size:13px">⚠ ${out.length} 檔不在族群輪動名單（${out.map(esc).join('、')}）：可能是新題材，或族群分組需要調整。</div>`;
 return h}
let OBALL=false;
function obsBar(a){const nar=innerWidth<600,D=a.slice(-(nar?12:30)),n=D.length,W=nar?400:1000,H=nar?170:190,FS=nar?13:13,PB=FS+8,PT=FS+6,bw=Math.min(nar?60:70,(W-10)/n),mx=Math.max(5,...D.map(r=>r.main.length+r.minor.length)),h=q=>q/mx*(H-PB-PT),x=i=>5+bw*i;
 return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="每日觀察類股檔數"${hxAttr(D.map((_,i)=>x(i)+bw/2),D.map(r=>`${r.d}\n觀察 ${r.main.length} 檔\n稍微觀察 ${r.minor.length} 檔`),PT,H-PB)}><line x1="0" x2="${W}" y1="${H-PB}" y2="${H-PB}" stroke="var(--line)"/>${D.map((r,i)=>{const m=r.main.length,k=r.minor.length,b=H-PB,w=bw*.68,X=x(i)+bw*.16;return `<rect x="${X}" y="${b-h(m)}" width="${w}" height="${h(m)}" fill="#f39a3c"/><rect x="${X}" y="${b-h(m+k)}" width="${w}" height="${Math.max(0,h(k)-(m&&k?1.5:0))}" fill="#7fb2ff" fill-opacity=".45"/><text x="${X+w/2}" y="${b-h(m+k)-5}" font-size="${FS}" font-weight="700" text-anchor="middle" fill="${m?'#f39a3c':'var(--boil)'}">${m}</text><text x="${X+w/2}" y="${H-4}" font-size="${FS-1.5}" text-anchor="middle" fill="var(--mut)">${bw<34&&i%2?'':r.d.slice(5).replace('-','/')}</text>`}).join('')}</svg><p class="note" style="font-size:12px;margin:2px 0 0"><span style="color:#f39a3c">■</span> 觀察類股　<span style="color:#7fb2ff">■</span> 稍微觀察。柱上數字＝觀察類股檔數，紅色 0＝當天沒有。</p>`}
function obsDots(a,st){const nar=innerWidth<600,D=a.slice(-(nar?8:16)).map(r=>r.d),n=D.length,cw=nar?22:34,L=Object.values(st).map(o=>{const m={};for(const h of o.all)m[h[1]]=h[0]==='★'||m[h[1]]==='★'?'★':'☆';let run=0;for(let i=a.length-1,on=0;i>=0;i--){if(m[a[i].d]){run++;on=1}else if(on)break}return {o,m,run,c:D.filter(d=>m[d]).length}}).filter(q=>q.c).sort((p,q)=>q.run-p.run||q.c-p.c||(p.o.last<q.o.last?1:-1)),K=OBALL?L:L.slice(0,15),gt=`grid-template-columns:minmax(0,1fr) repeat(${n},${cw}px)`;
 return `<div class="dm note" style="${gt};border:0;font-size:11px"><span></span>${D.map(d=>`<span style="text-align:center">${nar?+d.slice(8):d.slice(5).replace('-','/')}</span>`).join('')}</div>${K.map(({o,m})=>`<div class="dm" style="${gt}"><div class="n"><b>${esc(o.it.n)}</b> <span class="note">${esc(o.it.c)}</span><button type="button" class="kmini" data-sk="${esc(o.it.c)}" data-skn="${esc(o.it.n)}">K</button>${nar?'':` <span class="note" style="font-size:12px">${esc(o.it.g||'')}</span>`}</div>${D.map(d=>`<span class="o" title="${d}"><i class="${m[d]==='★'?'m':m[d]?'k':'x'}"></i></span>`).join('')}</div>`).join('')}${L.length>15?`<button type="button" id="obs-all" class="kbtn" style="margin:8px auto 0">${OBALL?'只看前 15 檔':`顯示全部 ${L.length} 檔`}</button>`:''}`}
document.addEventListener('click',e=>{if(e.target.closest('#obs-all')){OBALL=!OBALL;renderObs()}});
function renderObs(){if(!$('#v-obs'))return;const a=obsDays();
 if(!a.length){$('#obs-streak').innerHTML='<p class="note">還沒有紀錄。</p>';['#obs-bar','#obs-dot','#obs-today','#obs-grp','#obs-stk','#obs-hist'].forEach(k=>$(k).innerHTML='');return}
 const sg=obsSignal(),{n,z,k}=obsStreak(),x=a.at(-1);
 $('#obs-streak').innerHTML=`<div class="row" style="align-items:baseline;gap:10px;flex-wrap:wrap"><span style="font-size:34px;font-weight:700">${n}</span><span>天連續無觀察類股</span><span class="pill" style="background:${sg[1]};color:#0b1433">${sg[0]}</span></div><p class="note" style="margin:4px 0 0">${esc(sg[2])}・近 ${k} 個記錄日中 ${z} 天沒有觀察類股</p>`;
 $('#obs-date').textContent=x.d+' 記錄';
 const gm=obsGrpToday(x);
 $('#obs-today').innerHTML=`<p style="margin:4px 0"><b>觀察類股（${x.main.length}）</b></p>${x.main.length?x.main.map(it=>obsChip('★',it)).join(''):'<p class="note" style="margin:0;color:var(--warm)">今天沒有觀察類股</p>'}<p style="margin:10px 0 4px"><b>稍微觀察類股（${x.minor.length}）</b></p>${x.minor.length?x.minor.map(it=>obsChip('☆',it)).join(''):'<p class="note" style="margin:0">無</p>'}<p style="margin:10px 0 4px"><b>依族群分類</b></p>`+Object.entries(gm).sort((p,q)=>q[1].length-p[1].length).map(([g,L])=>`<div style="margin:4px 0;padding:6px 8px;border-radius:8px;${L.length>=2?'border:1px solid var(--hot);background:rgba(255,140,60,.12)':'border:1px solid #2a3a66'}"><b>${esc(g)}</b>${L.length>=2?' <span class="pill" style="background:var(--hot);color:#0b1433">族群性・密切注意</span>':''}<div>${L.map(([t,it])=>obsChip(t,it)).join('')}</div></div>`).join('');
 // recent group accumulation
 const rec=a.slice(-5),acc={};for(const r of rec)for(const[t,L]of[['★',r.main],['☆',r.minor]])for(const it of L){const g=it.g||'未分類';acc[g]=acc[g]||{};const o=acc[g][it.c]=acc[g][it.c]||{it,ds:[],star:false};o.ds.push(r.d.slice(5));if(t==='★')o.star=true}
 const gl=Object.entries(acc).filter(([g,m])=>g!=='未分類'&&Object.keys(m).length>=2).sort((p,q)=>Object.keys(q[1]).length-Object.keys(p[1]).length);
 $('#obs-grp').innerHTML=gl.length?gl.map(([g,m])=>{const today=(gm[g]||[]).length>=2;return `<div style="margin:6px 0;padding:8px;border-radius:8px;border:1px solid var(--hot);background:rgba(255,140,60,.12)"><b>${esc(g)}</b>　${Object.keys(m).length} 檔${today?'・<b style="color:var(--hot)">今天同時出現</b>':''}<div class="note" style="margin-top:4px">${Object.values(m).map(o=>`${o.star?'★':'☆'} ${esc(o.it.c)} ${esc(o.it.n)}（${o.ds.join('、')}）<button type="button" class="kmini" data-sk="${esc(o.it.c)}" data-skn="${esc(o.it.n)}">K</button>`).join('　')}</div>${rotCover(Object.keys(m))}</div>`}).join(''):'<p class="note">近 5 個記錄日沒有同族群 2 檔以上的情況。</p>';
 // per stock
 const st={};for(const r of a)for(const[t,L]of[['★',r.main],['☆',r.minor]])for(const it of L){const o=st[it.c]=st[it.c]||{it,first:r.d,last:r.d,h:[],all:[]};o.all.push([t,r.d]);o.last=r.d;o.it=it;o.h.push(t+r.d.slice(5))}
 $('#obs-bar').innerHTML=obsBar(a);$('#obs-dot').innerHTML=obsDots(a,st);
 $('#obs-stk').innerHTML=Object.values(st).sort((p,q)=>p.last<q.last?1:p.last>q.last?-1:q.h.length-p.h.length).map(o=>`<tr><td><b>${esc(o.it.c)} ${esc(o.it.n)}</b><button type="button" class="kmini" data-sk="${esc(o.it.c)}" data-skn="${esc(o.it.n)}">K</button></td><td>${esc(o.it.g||'—')}</td><td>${o.first}</td><td>${o.last}</td><td>${o.h.length}</td><td class="note">${o.h.slice(-8).join(' ')}</td></tr>`).join('');
 $('#obs-hist').innerHTML=a.slice().reverse().map(r=>{const g=Object.entries(obsGrpToday(r)).filter(([g,L])=>L.length>=2&&g!=='未分類').map(([g,L])=>g+'（'+L.length+'）');return `<tr><td>${r.d}</td><td>${r.main.length?r.main.map(it=>esc(it.c+' '+it.n)).join('、'):'<span style="color:var(--warm)">無</span>'}</td><td>${r.minor.map(it=>esc(it.c+' '+it.n)+(it.note?'（'+esc(it.note)+'）':'')).join('、')||'—'}</td><td>${g.length?'<b style="color:var(--hot)">'+esc(g.join('、'))+'</b>':'—'}</td></tr>`}).join('')}
function capexTrend(q){if(!q||!q.ocf||!q.fcf)return null;const n=q.q.length,cx=q.ocf.map((v,i)=>v!=null&&q.fcf[i]!=null?v-q.fcf[i]:null);const sm=(a,b)=>{const v=cx.slice(a,b);return v.length===b-a&&v.every(x=>x!=null)?v.reduce((s,x)=>s+x,0):null};const a=sm(n-4,n),b=sm(n-8,n-4);return a==null||b==null||b<=0?null:{a,b,r:(a/b-1)*100}}
function taiexGapCool(){const o=S.px.TAIEX&&S.px.TAIEX.ohlc;if(!o)return null;const ks=Object.keys(o).sort().slice(-11);if(ks.length<6)return null;let g=0;for(let i=1;i<ks.length-1;i++){const p=o[ks[i-1]],c=o[ks[i]];if(c[0]<p[2])g++}const p=o[ks.at(-2)],c=o[ks.at(-1)],lastGap=c[0]<p[2];return {g,lastGap,cool:g>=2&&!lastGap}}
function fiveAspects(code){const o=fundData(code),q=o.q,f=o.f||{},li=o.li,r=li?w50row(li,0):null,A=[];
 const opUp=o.op4!=null&&o.opP4!=null&&o.op4>o.opP4,fcfOk=o.fcf4!=null&&o.fcf4>0,fundOk=opUp&&fcfOk;
 // 基本面
 {const moat=q&&(o.omPos&&o.omMin>=10||!!q.moat),cx=capexTrend(q),cxOk=cx?cx.r>=-10:null;
  A.push(['基本面','護城河完整＋資本支出未縮減',q?(moat&&cxOk?'ok':moat||cxOk?'half':'no'):'na',q?`護城河：${moat?'在（營益率長期為正'+(q.moat?'・'+esc(q.moat):'')+'）':'待確認'}・資本支出：${cx?`近四季 ${fmt(cx.a,1)} 億，較前四季 ${cx.r>=0?'+':''}${cx.r.toFixed(0)}%${cxOk?'，未縮減':'，明顯縮減'}`:'資料待補'}`:'季度資料待補'])}
 // 技術面
 {const d5=r?r.d('m1200'):null,d10=r?r.d('m2400'):null,near=(d5!=null&&d5<=5)||(d10!=null&&d10<=5);
  A.push(['技術面','基本面無誤＋跌破 5–10 年線',r&&(d5!=null||d10!=null)?(near&&fundOk?'ok':near?'half':'no'):'na',r?`距 5 年線 ${d5==null?'—':(d5>=0?'+':'')+d5.toFixed(1)+'%'}・距 10 年線 ${d10==null?'—':(d10>=0?'+':'')+d10.toFixed(1)+'%'}・基本面${fundOk?'無誤':q?'有疑慮':'待確認'}`:'非權值 50，無長均線資料'])}
 // 籌碼面
 {const f5=fiSum(code,5),f20=fiSum(code,20),io=insInfo(f,o.z),bb=f.bb&&f.bb.status==='執行中',stop=f5&&f20&&f20.t<0&&f5.t>=0,conc=(io&&io.chg>0)||bb;
  A.push(['籌碼面','被迫賣停止＋主力籌碼集中',f5||io||f.bb?(stop&&conc?'ok':stop||conc?'half':'no'):'na',`外資近 5 日 ${f5?fmt(f5.t)+' 張':'—'}／近 20 日 ${f20?fmt(f20.t)+' 張':'—'}${stop?'（賣壓停止）':''}${io&&io.chg>0?'・董監加碼':''}${bb?'・庫藏股執行中':''}・投信與主力集中度需自行確認`])}
 // 新聞面
 A.push(['新聞面','恐慌中被忽略的結構性利多','na','三層過濾後自行判斷：利空是一次性還是結構性？有沒有被市場忽略的訂單、擴產、漲價？']);
 // 情緒面
 {const g=taiexGapCool();A.push(['情緒面','連續跳空後放緩，情緒冷卻',g?(g.cool?'ok':'no'):'na',g?`加權近 10 日跳空下跌 ${g.g} 次${g.lastGap?'，今天仍跳空':g.g>=2?'，今天已不再跳空 → 情緒冷卻':''}`:'加權開高低收資料不足'])}
 const sc=A.filter(x=>x[2]==='ok').length+A.filter(x=>x[2]==='half').length*0.5;return {o,A,sc}}
function fiveHtml(code){const {A,sc}=fiveAspects(code),I={ok:['＋','var(--cold)'],half:['◐','var(--hot)'],no:['・','var(--mut)'],na:['☐','var(--mut)']};
 return `<h3 style="font-size:15px;margin:12px 0 2px">五大面向加分（只加分、不扣分）　<span class="pill" style="background:var(--cold);color:#0b1433">${sc} 分／5</span></h3><p class="note" style="font-size:12px;margin:0 0 4px">非常態時短期技術指標可能反向，以長均線和籌碼為主；沒亮的項目不扣分。</p>`+A.map(([a,t,st,d])=>`<div style="display:flex;gap:8px;margin:5px 0"><b style="color:${I[st][1]};min-width:1.2em">${I[st][0]}</b><div><b>${a}</b>：${t}<div class="note" style="font-size:13px">${d}</div></div></div>`).join('')}
function renderFrame(v){if(!$('#fr-body'))return;const s=set(),n=k=>num(v[k]),vix=n('vix'),mt=n('maint'),c=n('taiex');
 const I=(()=>{try{return intlCalc()}catch(e){return null}})(),wk=I?I.weak:null;
 const row=(lv,qq,val,tag,col,note)=>`<div style="border-top:1px solid var(--line);padding:8px 0"><div class="row" style="justify-content:space-between;gap:6px;flex-wrap:nowrap"><b>${lv}</b><span class="pill" style="background:${col};color:#0b1433;white-space:nowrap">${tag}</span></div><div class="note" style="font-size:12px">${qq}</div><div style="font-size:14px;margin-top:2px">${val}</div><div class="note" style="font-size:12px;margin-top:2px">非常態注意：${note}</div></div>`;
 const H=[];
 // 1 全球
 {const act=vix!=null&&vix>30,head=(wk??0)>=3;H.push(row('① 全球市場環境','現在是順風還是逆風？有反指標嗎？',`VIX ${vix==null?'—':fmt(vix,1)}・國際領先轉弱 ${wk==null?'—':wk+' 項'}`,act?'準備行動，非觀望':head?'逆風':'順風',act?'var(--boil)':head?'var(--hot)':'var(--cold)','VIX>30、各面向訊息的變化＝準備行動，非觀望'))}
 // 2 台股循環
 {const ls=[['年線','ma1y'],['2 年線','ma2y'],['5 年線','ma5y'],['10 年線','ma10y']].filter(([t,k])=>c!=null&&n(k)!=null&&c<n(k)).map(x=>x[0]);const lowM=mt!=null&&mt<s.m1,brk=ls.length>0;
  H.push(row('② 台股循環位置','我在哪個循環與階段？有多少資金？',`加權 ${c==null?'—':fmt(c)}・${(()=>{const r=cyc3('TAIEX');return r?'三循環低點 '+r.lows+'／3'+(r.all?'（集中點）':'')+'・':''})()}${brk?'跌破 '+ls.join('、'):'長均線未跌破'}・融資維持率 ${mt==null?'—':fmt(mt,1)+'%'+cfT(v,'maint')+'（'+mmState(mt,v.date)+'）'}`,brk&&lowM?'開端訊號':brk||lowM?'留意':'未出現',brk&&lowM?'var(--boil)':brk||lowM?'var(--hot)':'var(--cold)','長均線跌破＋融資維持率低位＝開端的訊號點'))}
 // 3 標的篩選
 {const L=((S.s50&&S.s50.list)||[]);const mis=[],risk=[];for(const x of L){const o=fundData(x.code);if(!o.q)continue;const vt=fundVerdict(o)[0];if(vt==='情緒錯殺候選')mis.push(x);else if(vt==='合理重估風險'&&o.weak)risk.push(x)}
  const lk=a=>a.slice(0,6).map(x=>`<a href="#" data-fund="${esc(x.code)}">${esc(x.name)}</a>`).join('、');
  H.push(row('③ 標的篩選','這個標的值不值得繼續研究？',mis.length?`情緒錯殺候選 ${mis.length} 檔：${lk(mis)}`+(risk.length?`<br><span class="note">便宜但基本面轉弱（避開）：${lk(risk)}</span>`:''):`權值 50 目前沒有「情緒錯殺候選」${risk.length?`；便宜但基本面轉弱：${lk(risk)}`:''}<span class="note">（基本面卡資料陸續補齊中）</span>`,mis.length?mis.length+' 檔可研究':'暫無',mis.length?'var(--cold)':'var(--mut)','被誤殺的強勢股 ＞ 感覺便宜的弱勢股'))}
 // 4 五大面向
 {const L=((S.s50&&S.s50.list)||[]).map(x=>{try{const r=fiveAspects(x.code);return [x,r.sc]}catch(e){return [x,0]}}).filter(x=>x[1]>=2).sort((a,b)=>b[1]-a[1]);
  H.push(row('④ 五大面向掃描','加分項目夠不夠多？',L.length?'加分 ≥2 項：'+L.slice(0,6).map(([x,sc])=>`<a href="#" data-fund="${esc(x.code)}">${esc(x.name)}</a>（${sc}）`).join('、'):'權值 50 沒有加分 ≥2 項的個股（點個股開基本面卡可看五面向明細）',L.length?L.length+' 檔':'不足',L.length?'var(--cold)':'var(--mut)','短期技術指標可能反向，以長均線和籌碼為主'))}
 // 5 自己
 {const C=kind('cash').sort((a,b)=>a.ym<b.ym?1:-1)[0],TN=['常態','升一檔','最高檔','冰水'],P=openPos().length;
  H.push(row('⑤ 自己的資金狀態','最壞情況我承受得住嗎？',`左側預算 ${fmt(s.budget)}・${C?`${esc(C.ym)} 月結餘 ${fmt((num(C.inc)||0)-(num(C.exp)||0))}、投入檔位「${TN[C.tier??0]}」`:'還沒填月現金流'}・持股 ${P} 檔　<a href="#money">資金分頁</a>`,C?'已規劃':'先規劃',C?'var(--cold)':'var(--hot)','資金、策略、心理準備，要在進場前就做好'))}
 $('#fr-body').innerHTML=H.join('');
 const ob=(()=>{try{return obsStreak()}catch(e){return null}})();
 const HT=[['產業面橫軸','分辨非常態屬於「個案」還是「產業大勢」','<a href="#rot">輪動 → 族群訊號一／二</a>'],['產業面縱軸','利用時間差提前找到爆發或衰退的產業及個股','供應鏈訊號（封測先行 → 製造 → 設備材料，各差約一季）'],['集團族群面','利用三個觀察工具，確認股東真金白銀的訊號','<a href="#w50">權值 50 → 董監持股・庫藏股</a>'],['投資心理面','依照持有者與非持有者的心理推敲價格共識點','<a href="#left">左側</a>／<a href="#right">右側</a>'],['融資維持率','連鎖的強制賣壓是把危機化為轉機的最佳時機',`目前 ${mt==null?'—':fmt(mt,1)+'%'}（下方「賣壓衰竭」看斷頭時程）`],['無觀察類股','多日無觀察類股是市場氛圍走弱的訊號',`<a href="#obs">觀察類股</a>・目前連續 ${ob?ob.n:'—'} 天無觀察類股`]];
 $('#fr-heart').innerHTML=HT.map(([a,b,c])=>`<div style="border-top:1px solid var(--line);padding:6px 0"><b>${a}</b><div class="note" style="font-size:12px">${b}</div><div style="font-size:13px">${c}</div></div>`).join('')}
function cyc3(sym){let a=series(sym);if(sym==='TAIEX'){const L=leadSeries();if(L&&L.d.length>a.length)a=L.d.map((d,i)=>[d,L.tx[i]])}return cyc3Arr(a)}
function cyc3Arr(a){if(a.length<60)return null;const c=a.at(-1)[1];
 const grp=f=>{const m=new Map();for(const [d,v] of a)m.set(f(d),v);return [...m.values()]};
 const wk=d=>{const t=new Date(d+'T12:00:00');t.setDate(t.getDate()-((t.getDay()+6)%7));return t.toISOString().slice(0,10)};
 const D=a.map(x=>x[1]),W=grp(wk),M=grp(d=>d.slice(0,7));
 const mav=(arr,n,off=0)=>arr.length<n+off?null:arr.slice(arr.length-off-n,arr.length-off).reduce((s,x)=>s+x,0)/n;
 const one=(arr,n,lag,lab,per)=>{const m=mav(arr,n),m0=mav(arr,n,lag);if(m==null||m0==null)return {lab,per,m:null};const dir=(m-m0)/m0*100,d=dir>0.15?1:dir<-0.15?-1:0;return {lab,per,m,d,p:(c/m-1)*100,low:c<m&&d<0}};
 const S1=one(D,10,3,'短循環','10 日線'),S2=one(W,10,1,'中循環','10 週線'),S3=one(M,10,1,'長循環','10 月線');
 let z=null;if(S3.m!=null){const st=set(),far=st.far,near=st.near,p=S3.p,dS=S1.d,dM=S2.d,dL=S3.d;
  if(dL===-1&&p<=-far&&dS!==1&&dM!==1)z=0;else if(dL===1&&dM===1&&dS===1&&p>=far)z=4;else if(dL===-1||p<-near)z=1;else if(dL===1&&p>near)z=3;else if(p>=far)z=3;else if(p<=-far)z=1;else z=2}
 const lows=[S1,S2,S3].filter(x=>x.low).length;return {c,date:a.at(-1)[0],cy:[S1,S2,S3],z,lows,all:lows===3&&S3.m!=null}}
function cycTxt(r){const ar=d=>d==null?'？':d>0?'↑':d<0?'↓':'→';return r.cy.map(x=>x.m==null?`${x.per} 資料不足`:`${x.per}${ar(x.d)}`).join('　')+(r.cy[2].p!=null?`　距 10 月線 ${r.cy[2].p>0?'+':''}${r.cy[2].p.toFixed(1)}%`:'')}
function cycHist(){const L=leadSeries();if(!L||L.d.length<300)return null;const key=L.d.length+L.d.at(-1);if(S.__cyh&&S.__cyh.key===key)return S.__cyh.ev;
 const a=L.d.map((d,i)=>[d,L.tx[i]]),ev=[];let cur=null,gap=0;
 const wk=d=>{const t=new Date(d+'T12:00:00');t.setDate(t.getDate()-((t.getDay()+6)%7));return t.toISOString().slice(0,10)};
 const Wc=[],Mc=[];let pw=null,pm=null;const avg=(arr,cur,n,lag)=>{if(lag===0){if(arr.length<n-1)return null;let t=cur;for(let k=arr.length-(n-1);k<arr.length;k++)t+=arr[k];return t/n}if(arr.length<n)return null;let t=0;for(let k=arr.length-n;k<arr.length;k++)t+=arr[k];return t/n};
 const low=(c,m,m0)=>{if(m==null||m0==null)return false;const dr=(m-m0)/m0*100;return c<m&&dr<-0.15};
 for(let i=0;i<a.length;i++){const [d,c]=a[i],w=wk(d),mo=d.slice(0,7);if(pw!=null&&w!==pw)Wc.push(a[i-1][1]);if(pm!=null&&mo!==pm)Mc.push(a[i-1][1]);pw=w;pm=mo;if(i<230)continue;
  let md=0,md0=0;for(let k=i-9;k<=i;k++)md+=a[k][1];for(let k=i-12;k<=i-3;k++)md0+=a[k][1];md/=10;md0/=10;
  const all=low(c,md,md0)&&low(c,avg(Wc,c,10,0),avg(Wc,c,10,1))&&low(c,avg(Mc,c,10,0),avg(Mc,c,10,1));const r={all};if(r&&r.all){if(cur&&gap<=5){cur.end=a[i][0];cur.n++;if(a[i][1]<cur.lo){cur.lo=a[i][1];cur.loD=a[i][0];cur.loI=i}}else{cur={start:a[i][0],end:a[i][0],n:1,lo:a[i][1],loD:a[i][0],loI:i,si:i};ev.push(cur)}gap=0}else if(cur)gap++}
 for(const e of ev){const f=(k)=>e.si+k<a.length?(a[e.si+k][1]/a[e.si][1]-1)*100:null;e.r60=f(60);e.r250=f(250);e.c0=a[e.si][1]}
 S.__cyh={key,ev};return ev}
function renderETF(){if(!$('#etf-cyc'))return;const zp=z=>z==null?'':`<span class="pill" style="background:${ZONES[z][1]};color:#0b1433">${ZONES[z][0]}</span>`;
 const r=cyc3('TAIEX');
 $('#etf-cyc').innerHTML=!r?'<p class="note">加權歷史資料不足。</p>':`<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">${zp(r.z)}<b>${r.all?'<span style="color:var(--boil)">短中長三循環同時走到低點：非常態左側時機</span>':`${r.lows}／3 個循環走到低點`}</b><span class="note">${r.date}</span></div>`+r.cy.map(x=>`<div style="display:flex;gap:8px;margin:5px 0"><b style="min-width:4.5em">${x.lab}</b><div>${x.m==null?'資料不足':`${x.per} ${x.d>0?'↑ 上揚':x.d<0?'↓ 下彎':'→ 走平'}・價格${x.p>=0?'在線上':'在線下'} ${x.p>=0?'+':''}${x.p.toFixed(1)}%${x.low?' <b style="color:var(--boil)">低點</b>':''}`}<div class="note" style="font-size:12px">${{短循環:'約 3 個月、看日線：短期資金的流向與氛圍',中循環:'約 9–12 個月、看週線：目前市場的風向',長循環:'約 3 年、看月線：整個市場的趨勢'}[x.lab]}</div></div></div>`).join('')+'<p class="note" style="font-size:12px;margin:4px 0 0">低點＝價格在該均線之下且均線下彎。冰水區（非常態左側）＝三均線全部下彎、價格跌破長均線。</p>';
 const P=[['全球','VT','全世界股市（約 50 國、數千檔）','全球地基','最分散',null],['美股','VTI','整個美國股市','美股地基','最完整','SPX'],['美股','VOO','美國 500 大（S&P 500）','美股地基','核心權值','SPX'],['美股','QQQ','那斯達克 100（科技）','美股進攻','放大報酬','IXIC'],['台股','0050','台灣市值前 50 大','台股地基','方便投資','TAIEX'],['台股','006208','台灣市值前 50 大','台股地基','方便投資','TAIEX']];
 const NM={SPX:'S&P 500',IXIC:'那斯達克綜合',TAIEX:'加權指數'};
 {const ev=cycHist();const pc=v=>v==null?'—':(v>=0?'+':'')+v.toFixed(1)+'%';$('#etf-hist').innerHTML=!ev?'<p class="note">加權長期歷史（feed/lead）載入中。</p>':!ev.length?'<p class="note">2015 年以來沒有出現三循環同時低點。</p>':'<div class="scroll"><table><thead><tr><th>期間</th><th>天數</th><th>期間最低</th><th>出現後 3 個月</th><th>出現後 1 年</th></tr></thead><tbody>'+ev.slice().reverse().map(e=>`<tr><td>${e.start}<div class="note" style="font-size:12px">～${e.end}</div></td><td>${e.n}</td><td>${fmt(e.lo)}<div class="note" style="font-size:12px">${e.loD}</div></td><td class="${e.r60==null?'':e.r60>=0?'good':'bad'}">${pc(e.r60)}</td><td class="${e.r250==null?'':e.r250>=0?'good':'bad'}">${pc(e.r250)}</td></tr>`).join('')+'</tbody></table></div><p class="note" style="font-size:12px;margin:4px 0 0">報酬以第一天出現時的加權收盤計算（不含息）。集中點只是大致區域，時機再用五層儀表板抓準。</p>'}
 $('#etf-list').innerHTML=P.map(([m,c,t,ro,f,sym])=>{const x=sym?cyc3(sym):null;return `<tr><td><b>${c}</b><div class="note" style="font-size:12px">${m}</div></td><td>${t}<div class="note" style="font-size:12px">${ro}・${f}</div></td><td>${x?`${zp(x.z)} ${x.all?'<b style="color:var(--boil)">三循環低點</b>':x.lows+'／3 低點'}<div class="note" style="font-size:12px">以${NM[sym]}${sym==='SPX'&&c==='VTI'?'近似':sym==='IXIC'?'近似':sym==='TAIEX'?'近似':''}：${cycTxt(x)}</div>`:'<span class="note">無全球指數資料，參考美股＋國際指數</span>'}</td></tr>`}).join('')}
// 權值 50：每天站上季線、年線的比例（feed/b50 的 dm、ab60、n60、ab240、n240，由全歷史日收盤計算）
let W50R=240;
function w50MaR(){const B=S.b50;if(!B||!B.dm||B.dm.length<2)return '';
 // 超過 1 年改用每週最後一個交易日，線才看得清楚
 const N=B.dm.length,wk=!W50R||W50R>300,ix=[];for(let i=W50R?Math.max(0,N-W50R):0;i<N;i++)if(!wk||i===N-1||kWk(B.dm[i])!==kWk(B.dm[i+1]))ix.push(i);
 const D=ix.map(i=>B.dm[i]),n=D.length,rt=k=>ix.map(i=>B['n'+k][i]?B['ab'+k][i]/B['n'+k][i]*100:null),L=[['季線','#5aa9ff',rt(60),60],['年線','#c38bff',rt(240),240]],e=N-1,pc=v=>v==null?'—':Math.round(v)+'%';
 const nar=innerWidth<600,W=nar?400:1000,H=nar?230:270,FS=nar?12:13,PL=nar?36:42,PR=nar?74:88,PT=8,PB=FS+10,x=i=>PL+(W-PL-PR)*i/(n-1),y=v=>PT+(H-PT-PB)*(1-v/100);
 const path=v=>{let on=0;return v.map((q,i)=>{if(q==null){on=0;return ''}const c=on?'L':'M';on=1;return c+x(i).toFixed(1)+' '+y(q).toFixed(1)}).join('')};
 // 時間刻度：1 年內標月份，更長標年份
 const p=wk?4:7,ms=[];D.forEach((d,i)=>{if(i&&d.slice(0,p)!==D[i-1].slice(0,p))ms.push(i)});const st=Math.max(1,Math.ceil(ms.length/(nar?5:10))),tk=ms.filter((_,k)=>(ms.length-1-k)%st===0),tl=(i,k)=>wk?D[i].slice(0,4):(!k||D[i].slice(0,4)!==D[tk[k-1]].slice(0,4)?D[i].slice(2,4)+'/':'')+(+D[i].slice(5,7))+'月';
 // 右側標籤：兩線太近時上下錯開
 const v=L.map(l=>l[2][n-1]??0),gap=FS*1.4;let ly=v.map(y);if(Math.abs(ly[0]-ly[1])<gap){const m=Math.min(H-PB-gap/2,Math.max(PT+gap/2+4,(ly[0]+ly[1])/2)),s=v[0]>=v[1]?-1:1;ly=[m+s*gap/2,m-s*gap/2]}
 return `<div id="w50-mar"><p style="margin:18px 0 2px"><b>站上季線 ${pc(v[0])}、站上年線 ${pc(v[1])}</b> <span class="note">・共 50 檔</span></p><p class="note" style="margin:0 0 6px">${esc(D[n-1].replace(/-/g,'/'))} 季線上 ${B.ab60[e]} 檔、年線上 ${B.ab240[e]} 檔${e>=20?`；20 個交易日前 ${B.ab60[e-20]} 檔、${B.ab240[e-20]} 檔`:''}</p><div class="row" style="gap:6px;margin-bottom:6px" role="group" aria-label="期間">${[[120,'半年'],[240,'1 年'],[720,'3 年'],[0,'全部']].map(([k,t])=>`<button type="button" data-w50r="${k}" aria-pressed="${W50R===k}" style="padding:4px 12px;font-size:14px;${W50R===k?'background:var(--acc);color:#0b1433;border-color:var(--acc);font-weight:700':''}">${t}</button>`).join('')}</div><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="權值 50 站上季線與年線的比例"${hxAttr(D.map((_,i)=>x(i)),D.map((d,i)=>d+L.map(l=>`\n${l[0]}上 ${pc(l[2][i])}（${B['ab'+l[3]][ix[i]]}／${B['n'+l[3]][ix[i]]} 檔）`).join('')),PT,H-PB)}>${[0,50,100].map(q=>`<line x1="${PL}" x2="${W-PR}" y1="${y(q)}" y2="${y(q)}" stroke="var(--line)"${q===50?' stroke-dasharray="4 4"':''}/><text x="${PL-5}" y="${y(q)+FS*.35}" font-size="${FS}" text-anchor="end" fill="var(--mut)">${q}%</text>`).join('')}${tk.map((i,k)=>`<line x1="${x(i)}" x2="${x(i)}" y1="${H-PB}" y2="${H-PB+4}" stroke="var(--mut)"/><text x="${x(i)}" y="${H-3}" font-size="${FS}" text-anchor="middle" fill="var(--mut)">${tl(i,k)}</text>`).join('')}${[1,0].map(k=>`<path d="${path(L[k][2])}" fill="none" stroke="${L[k][1]}" stroke-width="2" stroke-linejoin="round"/><circle cx="${x(n-1)}" cy="${y(v[k])}" r="3.5" fill="${L[k][1]}"/><text x="${W-PR+8}" y="${ly[k]+FS*.35}" font-size="${FS+1}" font-weight="700" fill="${L[k][1]}">${L[k][0]} ${pc(v[k])}</text>`).join('')}</svg><p class="note" style="font-size:12px;margin:4px 0 0">季線＝60 日、年線＝240 日收盤均線。${wk?'這個期間每週取最後一個交易日。':''}過去也用目前這 50 檔名單回算，越早的比例可能偏高；資料自 ${esc(B.dm[0].replace(/-/g,'/'))} 起。</p></div>`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-w50r]');if(!b)return;W50R=+b.dataset.w50r;const el=$('#w50-mar');if(el){el.outerHTML=w50MaR();const f=document.querySelector(`[data-w50r="${W50R}"]`);if(f)f.focus({preventScroll:true})}});
// 權值 50：色塊圖＋距年線分布
let W50S=null;
function w50Map(rows){const el=$('#w50-map');if(!el)return;const Q=rows.filter(r=>r.z!=null&&r.d('m240')!=null),off=r=>W50Z!=null&&r.z!==W50Z,pc=v=>v==null?'—':(v>0?'+':'')+v.toFixed(0)+'%',ink=z=>z===0||z===4?'#fff':'#0b1433';
 if(!Q.length){el.innerHTML='<p class="note">等待資料</p>';return}
 const dn=Q.filter(r=>r.d('m240')<0).length,nar=innerWidth<600,W=nar?400:1000,R0=nar?6.5:8,FS=nar?12:13,PL=14,PR=14,lo=Math.min(-20,...Q.map(r=>r.d('m240'))),hi=Math.min(150,Math.max(20,...Q.map(r=>r.d('m240')))),x=v=>PL+(W-PL-PR)*(Math.min(hi,v)-lo)/(hi-lo);
 const cols=[],P=[...Q].sort((a,b)=>a.d('m240')-b.d('m240')).map(r=>{const X=x(r.d('m240'));let k=0;while(cols.some(c=>c[1]===k&&Math.abs(c[0]-X)<R0*2+1))k++;cols.push([X,k]);return [r,X,k]}),mk=Math.max(...cols.map(c=>c[1])),H=(mk+1)*(R0*2+1)+FS*3.6,by=H-FS*1.7;
 const tk=[-60,-40,-20,0,20,40,60,80,100,150].filter(t=>t>=lo&&t<=hi&&(!nar||t%40===0||Math.abs(t)===20&&hi-lo<90));
 const svg=`<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block" role="img" aria-label="50 檔距年線分布"><rect x="0" y="0" width="${x(0)}" height="${by}" fill="#2ecc71" fill-opacity=".06"/><rect x="${x(0)}" y="0" width="${W-x(0)}" height="${by}" fill="#ff5a5f" fill-opacity=".06"/>${tk.map(t=>`<line x1="${x(t)}" x2="${x(t)}" y1="${t?by-5:0}" y2="${by}" stroke="${t?'var(--mut)':'#fff'}" stroke-width="${t?1:1.5}"/><text x="${x(t)}" y="${H-4}" font-size="${FS}" text-anchor="middle" fill="${t?'var(--mut)':'#fff'}">${t?pc(t):'年線'}</text>`).join('')}<line x1="0" x2="${W}" y1="${by}" y2="${by}" stroke="var(--line)"/><text x="${x(0)-8}" y="${FS+2}" font-size="${FS+1}" font-weight="700" text-anchor="end" fill="#2ecc71">線下 ${dn} 檔</text><text x="${x(0)+8}" y="${FS+2}" font-size="${FS+1}" font-weight="700" fill="#ff6b6b">線上 ${Q.length-dn} 檔</text>${P.map(([r,X,k])=>`<circle data-wt="${esc(r.x.code)}" cx="${X.toFixed(1)}" cy="${(by-R0-2-k*(R0*2+1)).toFixed(1)}" r="${R0}" fill="${ZONES[r.z][1]}" fill-opacity="${off(r)?.15:1}" stroke="${W50S===r.x.code?'#fff':'#0b1433'}" stroke-width="${W50S===r.x.code?3:1}" style="cursor:pointer"><title>${esc(r.x.name)} ${pc(r.d('m240'))}</title></circle>`).join('')}</svg>`;
 const s=rows.find(r=>r.x.code===W50S),f=s&&s.f;
 el.innerHTML=`<p style="margin:10px 0 2px"><b>${Q.length} 檔中 ${dn} 檔在年線下</b> <span class="note">・每點一檔，越左跌得越深</span></p>${svg}${w50MaR()}<p class="note" style="margin:10px 0 0">依市值由大到小，顏色＝水溫，數字＝距年線。點一格看重點。</p><div class="vz-t">${rows.map(r=>`<button type="button" data-wt="${esc(r.x.code)}" class="${r.x.name.length>4?'lg':''} ${off(r)?'off':''} ${W50S===r.x.code?'sel':''}" style="background:${r.z==null?'#5b6386':ZONES[r.z][1]};color:${r.z==null?'#fff':ink(r.z)}">${esc(r.x.name)}<small>${pc(r.d('m240'))}</small></button>`).join('')}</div>${s?`<div class="vz-d"><b>${esc(s.x.name)} ${esc(s.x.code)}</b> <span class="pill" style="background:${s.z==null?'#5b6386':ZONES[s.z][1]};color:${s.z==null?'#fff':ink(s.z)}">${s.z==null?'無資料':ZONES[s.z][0]}</span> <button type="button" class="kmini" data-sk="${esc(s.x.code)}" data-skn="${esc(s.x.name)}">K</button> <button type="button" class="kmini" data-fund="${esc(s.x.code)}">基本面卡</button><div style="margin-top:4px">收盤 ${s.c?fmt(s.c,s.c<100?2:0):'—'}・年線 ${pc(s.d('m240'))}・2 年線 ${pc(s.d('m480'))}・5 年線 ${pc(s.d('m1200'))}</div><div class="note">外資近 ${s.fi?s.fi.k:5} 日 ${s.fi?fmt(s.fi.t)+' 張':'—'}・月營收年增 ${pc(num(f.revYoY))}・本益比 ${f.pe??'—'}・ROE ${f.roe!=null?f.roe+'%':'—'}</div></div>`:''}`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-wt]');if(!b)return;W50S=W50S===b.dataset.wt?null:b.dataset.wt;renderW50();const d=document.querySelector('#w50-map .vz-d');if(d)d.scrollIntoView({block:'nearest',behavior:'smooth'})});
function renderW50(){
 const list=(S.s50&&S.s50.list)||[];const rows=list.map((x,i)=>w50row(x,i+1));
 $('#w50-date').textContent=S.s50?`名單 ${S.s50.date}・價格 ${Object.values(S.f).map(o=>o.cdate||'').sort().pop()||''}`:'等待資料';
 const cnt=ZONES.map((z,i)=>rows.filter(r=>r.z===i).length);
 $('#w50-zbar').innerHTML=ZONES.map(([n,col],i)=>`<button type="button" data-z="${i}" class="${W50Z===i?'sel':''}" style="background:${col}">${n}<b>${cnt[i]}</b></button>`).join('');
 $('#w50-rule').textContent=`冰水：價格在年線下、月線在季線下，且落到 2 年線以下或 5 年線 5% 內；冷水：在年線下或空頭排列；溫水：距年線 ±5%；熱水：年線上 5% 以上；滾水：年線上 30% 以上且多頭排列。${rows.filter(r=>r.z==null).length?'無資料 '+rows.filter(r=>r.z==null).length+' 檔。':''}點上方色塊可只看那一區。`;try{w50Map(rows)}catch(e){console.error(e)}
 const pct=v=>v==null?'—':(v>0?'+':'')+v.toFixed(1)+'%';
 const card=r=>`<div class="zi"><div><span class="t">${esc(r.x.name)}</span> <button type="button" class="kmini" data-sk="${esc(r.x.code)}" data-skn="${esc(r.x.name)}">K</button> <span class="note">${esc(r.x.code)}・${esc(r.x.ind||'')}</span><div>${r.deep?`<span class="tag no">${r.deep}</span>`:''}<span class="tag ${r.okF?'ok':'no'}">${r.okF?'基本面合格':'基本面待查'}</span>${(()=>{const o=insInfo(r.f,r.z);return o&&o.tag?`<span class="tag ${o.tag[1]}">${o.tag[0]}</span>`:''})()}${r.f.bb?`<button type="button" class="tag bb" data-bb="${esc(r.x.code)}" style="border:0;cursor:pointer">庫藏股 K 線</button>`:''}</div></div><div class="r"><b>${fmt(r.c,r.c<100?2:0)}</b><div class="note">年線 ${pct(r.d('m240'))}・2年 ${pct(r.d('m480'))}</div><div class="note">外資${r.fi?r.fi.k+'日 '+fmt(r.fi.t)+' 張':'—'}</div></div></div>`;
 const by=(a,b)=>(a.d('m1200')??a.d('m480')??99)-(b.d('m1200')??b.d('m480')??99);
 $('#w50-ice').innerHTML=rows.filter(r=>r.z===0).sort(by).map(card).join('')||'<p class="note">目前沒有</p>';
 $('#w50-cold').innerHTML=rows.filter(r=>r.z===1).sort((a,b)=>(a.d('m240')??0)-(b.d('m240')??0)).map(card).join('')||'<p class="note">目前沒有</p>';
 const so=$('#w50-sort').value,key={rank:r=>r.rank,d240:r=>r.d('m240')??1e9,d1200:r=>r.d('m1200')??1e9,fi:r=>r.fi?r.fi.t:1e12,roe:r=>-(num(r.f.roe)??-1e9),pe:r=>num(r.f.pe)??1e9}[so];
 const show=rows.filter(r=>W50Z==null||r.z===W50Z).sort((a,b)=>key(a)-key(b));
 const mt=(r,k,t)=>r.L[k]==null||!r.c?`<span class="ma">${t} —</span>`:`<span class="ma ${r.c<r.L[k]?'dn':'up'}">${t}${r.c<r.L[k]?'下':'上'}</span>`;
 const lv=(r,k)=>r.L[k]==null?'<span class="note">—</span>':`${fmt(r.L[k],r.L[k]<100?2:0)}<div class="note ${r.c<r.L[k]?'bad':''}">${pct(r.d(k))}</div>`;
 $('#w50-list').innerHTML=show.map(r=>{const f=r.f,bb=f.bb;return `<tr><td><b>${r.rank}. <a href="#" data-fund="${esc(r.x.code)}">${esc(r.x.name)}</a></b> <span class="note">${esc(r.x.code)}${r.x.otc?'・上櫃':''}</span><div class="note">${esc(r.x.ind||'')}</div></td><td>${r.c?fmt(r.c,r.c<100?2:0):'—'}${f.cdate&&f.cdate!==f.date?`<div class="note">${esc(f.cdate.slice(5))}</div>`:''}</td><td>${r.z==null?'—':`<span class="pill" style="background:${ZONES[r.z][1]};color:#0b1433">${ZONES[r.z][0]}</span>`}${r.deep?`<div class="note bad">${r.deep}</div>`:''}</td><td>${mt(r,'m20','月')}${mt(r,'m60','季')}${mt(r,'m240','年')}<div class="note">年 ${pct(r.d('m240'))}</div></td><td>${lv(r,'m480')}</td><td>${lv(r,'m1200')}</td><td>${lv(r,'m2400')}</td><td>${esc(r.al.t.split('（')[0])}<div class="note">${r.st}</div></td><td class="${r.fi&&r.fi.t<0?'bad':'good'}">${r.fi?fmt(r.fi.t)+' 張':'—'}<div class="note">${r.fi?'近 '+r.fi.k+' 日':''}</div></td><td>${bb?`${esc(bb.start.slice(2))}～${esc(bb.end.slice(2))}<div class="note">${esc(bb.lo)}～${esc(bb.hi)} 元・${esc(bb.qty)} 張</div><div class="note">${bb.pct!=null?'執行 '+esc(bb.pct)+'%':'執行率待公告'}${bb.avg?'・均價 '+esc(bb.avg):''}</div><button type="button" data-bb="${esc(r.x.code)}" style="margin-top:4px;min-height:32px;padding:2px 10px">庫藏股 K 線</button>`:(S.bk&&S.bk[r.x.code]?`<button type="button" data-bb="${esc(r.x.code)}" style="min-height:32px;padding:2px 10px">歷次庫藏股 K 線</button>`:'<span class="note">近期無</span>')}</td><td>${insCell(f,r.z)}</td><td>${f.revYoY!=null?`月 ${pct(num(f.revYoY))}<div class="note">累計 ${pct(num(f.revCum))}（${esc(f.revYm||'')}）</div>`:'<span class="note">—</span>'}</td><td>${f.gm!=null?`毛 ${esc(f.gm)}%<div class="note">營 ${esc(f.om)}%・淨 ${esc(f.nm)}%</div>`:'<span class="note">金融業不適用</span>'}</td><td>${f.eps!=null?`${esc(f.eps)} 元<div class="note">PE ${esc(f.pe)}・殖利率 ${esc(f.dy)}%</div>`:'—'}</td><td>${f.roe!=null?esc(f.roe)+'%':'—'}<div class="note">${f.pb!=null?'PB '+esc(f.pb):''}</div></td></tr>`}).join('')||'<tr><td colspan="14" class="note">等待資料</td></tr>';
 $('#w50-note').textContent='董監持股：公開資訊觀測站內部人持股（每月中旬更新上月）與「申報轉讓」公告；董監加碼＝當月合計增加，高位減持＝熱水／滾水區時董監減少或有申報轉讓（大股東在低點投入資金是護盤訊號，高檔無預警大比例賣出可能代表隱憂，需看比例大小）。'+'資料：證交所（收盤價、月／年成交資訊、本益比、營益分析、月營收、三大法人）。月線以每日收盤計算；季、年、2／5／10 年線為「月均價＋年均價」加權估算，未還原除權息；EPS＝收盤÷本益比（近四季）、ROE＝淨值比÷本益比，皆為推算。三率為 2026Q3 累計。上櫃股（信驊、群聯）與緯穎用 Yahoo 還原股價，長均線以月收盤平均估算；上櫃股本益比以近四季 EPS 計算、淨值比取 10 月底資料。加權 2／5／10 年線同樣以月收盤平均估算。';
}
document.addEventListener('click',e=>{const b=e.target.closest('#w50-zbar [data-z]');if(!b)return;const z=+b.dataset.z;W50Z=W50Z===z?null:z;renderW50()});
// ---------- 近期紀錄刪除 ----------
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-hd]');
 if(b){const d=b.dataset.hd;
  if(b.dataset.arm!=='1'){b.dataset.arm='1';b.textContent='確定刪除？';b.style.background='var(--boil)';b.style.color='#fff';setTimeout(()=>{if(b.isConnected){b.dataset.arm='';b.textContent='刪除';b.style.background='';b.style.color=''}},3000);return}
  const cur=(S.items['hist-hide']||{}).dates||[];if(!cur.includes(d))put('hist-hide',{kind:'prefs',dates:[...cur,d]});else render();
  return}
 if(e.target.closest('#b-hist-restore')){put('hist-hide',{kind:'prefs',dates:[]})}
});
// ---------- render ----------

// ===== 櫃買領先（時間差）=====
const LDMA=[['月線',20],['季線',60],['年線',240],['2 年線',480]];
function leadSeries(){const L=S.lead;if(!L||!L.d)return null;const d=[...L.d],tx=[...L.tx],tp=[...L.tp];const lastD=d.at(-1);
 for(const k of Object.keys(S.feed).sort()){if(k<=lastD)continue;const o=S.feed[k],a=num(o.taiex),b=num(o.otc);if(a&&b){d.push(k);tx.push(a);tp.push(b)}}
 return {d,tx,tp}}
function leadEp(v,n,d){const m=[];let sum=0;for(let i=0;i<v.length;i++){sum+=v[i];if(i>=n)sum-=v[i-n];m.push(i>=n-1?sum/n:null)}
 const eps=[];let inEp=false,up=0,st=null,armed=false;for(let i=0;i<v.length;i++){if(m[i]==null)continue;const b=v[i]<m[i];if(b){up=0;if(!inEp){inEp=true;if(armed){st=i;eps.push(i)}else st=null}}else{up++;if(up>=10){inEp=false;armed=true}}}
 const i=v.length-1,below=m[i]!=null&&v[i]<m[i];return {m,eps,below,inEp,up,start:inEp?st:null,dist:m[i]!=null?(v[i]/m[i]-1)*100:null,ma:m[i]}}
function leadCalc(){const s=leadSeries();if(!s)return null;const {d,tx,tp}=s,N=d.length;
 const rows=LDMA.map(([nm,n])=>{const P=leadEp(tp,n,d),T=leadEp(tx,n,d);let st,lv,txt;
  if(P.m.at(-1)==null||T.m.at(-1)==null){st='na';lv='?';txt='資料不足'}
  else if(P.inEp&&!T.inEp){const k=P.start==null?null:N-1-P.start;st='lead';lv=n>=480?'x':n>=240?'x':'w';txt=k==null?'櫃買在下方，加權未破':`櫃買先破，加權未破（已 ${k} 個交易日）`}
  else if(P.inEp&&T.inEp){const g=T.start==null||P.start==null?null:T.start-P.start;st='both';lv=n>=240?'x':'w';txt=g==null?'兩者都在下方':g>0?`櫃買先破 ${g} 個交易日，加權已跟進`:g<0?`加權先破 ${-g} 個交易日`:'同一天跌破'}
  else if(!P.inEp&&T.inEp){st='txfirst';lv='w';txt='加權先破，櫃買未破'}
  else{st='ok';lv='ok';const near=P.dist!=null&&P.dist<3&&(T.dist??0)>P.dist+3;txt=near?`都在上方；櫃買離${nm}只剩 ${P.dist.toFixed(1)}%，留意`:'兩者都在上方';if(near)lv='w'}
  return {nm,n,P,T,st,lv,txt}});
 const hist=[];for(const [nm,n] of LDMA.slice(1,3)){const P=leadEp(tp,n,d),T=leadEp(tx,n,d);const used=new Set();P.eps.forEach((a,k)=>{const nx=P.eps[k+1]??Infinity,pv=P.eps[k-1]??-Infinity,c=T.eps.filter(j=>!used.has(j)&&j>=a-20&&j<=a+80&&Math.abs(j-a)<=Math.abs(j-nx)&&Math.abs(j-a)<=Math.abs(j-pv)).sort((x,y)=>Math.abs(x-a)-Math.abs(y-a)),b=c.length?c[0]:null;if(b!=null)used.add(b);hist.push({nm,pd:d[a],td:b!=null?d[b]:null,g:b!=null?b-a:null,live:b==null&&N-1-a<80})})}
 hist.sort((x,y)=>x.pd<y.pd?1:-1);
 const lead=rows.filter(r=>r.st==='lead'),top=lead.at(-1);
 return {d,tx,tp,rows,hist,lead,top,date:d.at(-1)}}
let LDV=null,LDL=null;
function leadSvg(L,i0,i1){const n=i1-i0,nar=innerWidth<600,W=nar?420:720,FS=nar?12:11,PH=nar?190:150,PL=4,PR=nar?50:56,GAP=nar?34:30,TOP=FS*2+10,H=TOP+PH*2+GAP+(nar?30:20);
 const P480=leadEp(L.tp,480),T480=leadEp(L.tx,480),P240=leadEp(L.tp,240),T240=leadEp(L.tx,240);
 const x=i=>PL+(W-PL-PR)*(i-i0)/Math.max(1,n-1),inR=i=>i>=i0&&i<i1;
 const panel=(v,m1,m2,top,lab,col)=>{const ys=[];for(let i=i0;i<i1;i++){ys.push(v[i]);if(m1.m[i]!=null)ys.push(m1.m[i]);if(m2.m[i]!=null)ys.push(m2.m[i])}const lo=Math.min(...ys),hi=Math.max(...ys),y=q=>top+6+(PH-12)*(1-(q-lo)/((hi-lo)||1));
  const pth=a=>{let s='',pen=false;for(let i=i0;i<i1;i++){const q=a[i];if(q==null){pen=false;continue}s+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(q).toFixed(1);pen=true}return s};
  const ev=[...m1.eps.filter(inR).map(i=>[i,'年線','#c38bff']),...m2.eps.filter(inR).map(i=>[i,'2年線','#ff5a5f'])].sort((p,q)=>p[0]-q[0]);
  const rows=[[],[],[],[]];const mk=ev.map(([i,t,c])=>{const xx=x(i),txt=`${L.d[i].slice(2).replaceAll('-','/')} 破${t}`,tw=[...txt].reduce((s,c)=>s+(c.charCodeAt(0)>255?FS:FS*0.58),0),right=xx+3+tw>W-PR,x0=right?xx-3-tw:xx+3,x1=x0+tw;let r=rows.findIndex(R=>R.every(([a,b])=>x1<a-4||x0>b+4));let lab='';if(r>=0){rows[r].push([x0,x1]);lab=`<text x="${right?xx-3:xx+3}" text-anchor="${right?'end':'start'}" y="${top+FS*(r+1)+2}" font-size="${FS}" fill="${c}" paint-order="stroke" stroke="#13204a" stroke-width="3">${txt}</text>`}
   return `<line x1="${xx}" x2="${xx}" y1="${top}" y2="${top+PH}" stroke="${c}" stroke-dasharray="3 3" stroke-width="1.2"/>${lab}`}).join('');
  return `<text x="${PL}" y="${top-6}" font-size="${FS+1}" fill="var(--ink)" font-weight="700">${lab}</text>${[lo,(lo+hi)/2,hi].map(t=>`<line x1="${PL}" x2="${W-PR}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${W-PR+4}" y="${y(t)+4}" font-size="${FS}" fill="var(--mut)">${fmt(t,t<1000?1:0)}</text>`).join('')}<path d="${pth(m1.m)}" fill="none" stroke="#c38bff" stroke-width="1.3" stroke-dasharray="5 3"/><path d="${pth(m2.m)}" fill="none" stroke="#f39a3c" stroke-width="1.8"/><path d="${pth(v)}" fill="none" stroke="${col}" stroke-width="1.5"/>${mk}`};
 const lab=[];const yr=n>500;for(let i=i0;i<i1;i++){const k=yr?L.d[i].slice(0,4):L.d[i].slice(0,7);if(i===i0||k!==(yr?L.d[i-1].slice(0,4):L.d[i-1].slice(0,7)))lab.push(i)}const step=Math.ceil(lab.length/(nar?5:8));if(lab.length>1&&x(lab[1])-x(lab[0])<FS*3)lab.shift();
 return `<svg viewBox="0 0 ${W} ${H}"${(()=>{const xs=[],ts=[];for(let i=i0;i<i1;i++){xs.push(x(i));ts.push(`${L.d[i]}
櫃買 ${fmt(L.tp[i],2)}
加權 ${fmt(L.tx[i],0)}`)}return hxAttr(xs,ts,TOP-4,H-(nar?30:20))})()} style="width:100%;height:auto;display:block;touch-action:pan-y" role="img" aria-label="櫃買與加權對照年線、2 年線">${panel(L.tp,P240,P480,TOP,'櫃買指數','#4fc1c6')}${panel(L.tx,T240,T480,TOP+PH+GAP,'加權指數','#eef1fb')}${lab.filter((_,k)=>k%step===0).map(i=>`<text x="${x(i)}" y="${H-4}" font-size="${FS}" fill="var(--mut)">${yr?L.d[i].slice(0,4):L.d[i].slice(2,7).replace('-','/')}</text>`).join('')}</svg>`}
function ldDraw(){const L=LDL;if(!L)return;const t=L.d.length;let [a,b]=LDV;$('#ld-svg').innerHTML=leadSvg(L,a,b);$('#ld-rng').textContent=`${L.d[a]} ～ ${L.d[b-1]}（${b-a} 個交易日）`;const s=$('#ld-pan');s.max=Math.max(0,t-(b-a));s.value=a;s.disabled=(b-a)>=t}
function ldSet(span,end){const t=LDL.d.length;span=Math.max(60,Math.min(t,Math.round(span)));end=Math.max(span,Math.min(t,Math.round(end??LDV[1])));LDV=[end-span,end];ldDraw()}
function ldChart(L){LDL=L;const t=L.d.length;if(!LDV||LDV[1]>t)LDV=[Math.max(0,t-980),t];
 const B='style="min-height:36px;padding:4px 10px"';
 $('#ld-chart').innerHTML=`<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">${[['1 年',245],['2 年',490],['4 年',980],['8 年',1960],['全部',1e9]].map(([a,s])=>`<button type="button" ${B} data-ldr="${s}">${a}</button>`).join('')}<button type="button" ${B} data-ldz="0.67" aria-label="放大">＋</button><button type="button" ${B} data-ldz="1.5" aria-label="縮小">－</button></div><div id="ld-svg"></div><div class="row" style="justify-content:space-between;gap:8px;align-items:center"><span class="note" id="ld-rng"></span></div><input type="range" id="ld-pan" min="0" step="1" style="width:100%;min-height:36px" aria-label="左右平移">
 <div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px"><span style="color:#4fc1c6">── 櫃買</span><span>── 加權</span><span style="color:#f39a3c">── 2 年線（480 日）</span><span style="color:#c38bff">- - 年線（240 日）</span><span style="color:#c38bff">┆ 跌破年線</span><span style="color:#ff5a5f">┆ 跌破 2 年線</span></div><p class="note" style="margin:2px 0 0">預設顯示近 4 年。拖曳左右平移、滑鼠滾輪或雙指縮放，也可按上方按鈕。</p>`;
 const box=$('#ld-chart');
 box.onclick=e=>{const r=e.target.closest('[data-ldr]'),z=e.target.closest('[data-ldz]');if(r)ldSet(+r.dataset.ldr,LDL.d.length);if(z)ldSet((LDV[1]-LDV[0])*+z.dataset.ldz)};
 $('#ld-pan').oninput=e=>{const s=LDV[1]-LDV[0];ldSet(s,+e.target.value+s)};
 const sv=$('#ld-svg');let drag=null;const pts=new Map();let pinch=null;
 sv.onwheel=e=>{e.preventDefault();ldSet((LDV[1]-LDV[0])*(e.deltaY>0?1.15:0.87))};
 sv.onpointerdown=e=>{pts.set(e.pointerId,e.clientX);if(pts.size===2){const [p,q]=[...pts.values()];pinch={d:Math.abs(p-q),s:LDV[1]-LDV[0]};drag=null}else drag={x:e.clientX,a:LDV[0],s:LDV[1]-LDV[0]};sv.setPointerCapture(e.pointerId)};
 sv.onpointermove=e=>{if(!pts.has(e.pointerId))return;pts.set(e.pointerId,e.clientX);if(pinch&&pts.size===2){const [p,q]=[...pts.values()],d=Math.abs(p-q);if(d>10)ldSet(pinch.s*pinch.d/d);return}if(drag){const w=sv.getBoundingClientRect().width||1,dx=(e.clientX-drag.x)/w*drag.s;ldSet(drag.s,drag.a+drag.s-dx)}};
 sv.onpointerup=sv.onpointercancel=e=>{pts.delete(e.pointerId);if(pts.size<2)pinch=null;if(!pts.size)drag=null};
 ldDraw()}
function otcLight(){const s=leadSeries();if(!s)return null;const a=s.tp.filter(x=>x!=null),N=a.length,avg=n=>N>=n?a.slice(N-n).reduce((x,y)=>x+y,0)/n:null,c=a[N-1],m60=avg(60),m240=avg(240);
 return m240!=null&&c<m240?['#ff4d4f','紅燈・破年線']:m60!=null&&c<m60?['#f4c542','黃燈・破季線']:['#2ecc71','綠燈・季線上']}
function otcDot(){let L=null;try{L=otcLight()}catch(e){}if(!L)return '';return ` <span style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:${L[0]};margin-left:6px;white-space:nowrap"><span style="width:10px;height:10px;border-radius:50%;background:${L[0]};box-shadow:0 0 8px ${L[0]}"></span>櫃買${L[1]}</span>`}
function leadLamp(){const el=$('#ld-lamp');if(!el)return;const s=leadSeries();if(!s){el.innerHTML='';return}
 const one=(nm,a)=>{const N=a.length,avg=n=>N>=n?a.slice(N-n).reduce((x,y)=>x+y,0)/n:null,c=a[N-1],m60=avg(60),m240=avg(240);
  const [col,lab,why]=m240!=null&&c<m240?['#ff4d4f','紅燈','跌破年線']:m60!=null&&c<m60?['#f4c542','黃燈','跌破季線']:['#2ecc71','綠燈','季線之上'];
  const d=(m)=>m==null?'—':((c/m-1)*100>0?'+':'')+((c/m-1)*100).toFixed(1)+'%';
  const L=(k)=>`<span style="width:16px;height:16px;border-radius:50%;display:inline-block;background:${k===col?k:'rgba(255,255,255,.08)'};box-shadow:${k===col?'0 0 12px '+k:'none'}"></span>`;
  return `<div style="flex:1 1 220px;display:flex;gap:12px;align-items:center;padding:10px 12px;border-radius:10px;border:1px solid ${col}55;background:${col}14"><div style="display:flex;flex-direction:column;gap:5px;padding:6px;border-radius:8px;background:rgba(0,0,0,.35)">${L('#ff4d4f')}${L('#f4c542')}${L('#2ecc71')}</div><div><div style="font-size:13px" class="note">${nm}</div><div style="font-size:20px;font-weight:700;color:${col}">${lab}・${why}</div><div class="note" style="font-size:12px">收盤 ${fmt(c,2)}・距季線 ${d(m60)}・距年線 ${d(m240)}</div></div></div>`};
 el.innerHTML=`<div style="display:flex;flex-wrap:wrap;gap:8px;margin:8px 0">${one('櫃買指數',s.tp.filter(x=>x!=null))}${one('加權指數（對照）',s.tx.filter(x=>x!=null))}</div><p class="note" style="font-size:12px;margin:0 0 6px">綠燈＝季線之上、黃燈＝跌破季線、紅燈＝跌破年線。櫃買燈號比加權先轉黃、轉紅，就是中小型股領先轉弱。</p>`}
function renderLead(){try{leadLamp()}catch(e){console.error(e)}const L=leadCalc(),box=$('#t-lead');if(!box)return;if(!L){$('#ld-banner').innerHTML='<p class="note">尚無櫃買／加權歷史資料。</p>';return}
 $('#ld-date').textContent='資料至 '+L.date;
 const C={x:'var(--boil)',w:'var(--hot)',ok:'var(--cold)','?':'var(--mut)'},md=s=>s?s.slice(5).replace('-','/'):'—',pc=x=>x==null?'—':(x>0?'+':'')+x.toFixed(1)+'%';
 const t=L.top,both=L.rows.filter(r=>r.st==='both'&&r.T.start!=null&&r.P.start!=null&&r.T.start>r.P.start).at(-1);
 let ban;if(t){const r2=t.n>=480;ban=`<div class="al" style="border-color:${r2?'var(--boil)':'var(--hot)'}"><b>${r2?'⚠ 領先警訊（強）':'⚠ 領先警訊'}：櫃買已跌破${t.nm}，加權尚未跌破</b>櫃買 ${t.P.start!=null?md(L.d[t.P.start])+' 首破':'已跌破'}${t.nm}（現距 ${pc(t.P.dist)}），加權仍在${t.nm}上方 ${pc(t.T.dist)}。依時間差觀察，大盤可能在幾天到幾週內跟著轉弱：右側停止新進場、左側準備現金，盯加權${t.nm} ${fmt(t.T.ma)}。</div>`}
 else if(both){ban=`<div class="al" style="border-color:var(--hot)"><b>時間差已兌現：櫃買先破${both.nm}、加權 ${both.T.start-both.P.start} 個交易日後跟進</b>兩者都在${both.nm}下方，已進入修正，改看「此刻重點」的機會清單與五層儀表板。</div>`}
 else ban=`<div class="al" style="border-color:var(--cold)"><b>目前沒有領先警訊</b>櫃買沒有比加權先跌破長均線。</div>`;
 $('#ld-banner').innerHTML=ban;
 const LM=Math.max(5,...L.rows.flatMap(r=>[Math.abs(r.P.dist||0),Math.abs(r.T.dist||0)])),lc=v=>v<0?'var(--boil)':'var(--cold)';
 $('#ld-table').innerHTML=`<div class="hb note" style="border:0;font-size:12px"><span></span><div style="display:flex;justify-content:space-between"><span>← 均線下</span><span>均線上 →</span></div><span>距離</span></div>`+L.rows.map(r=>`<div style="border-top:1px solid var(--line);padding:6px 0"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 8px;font-size:13px"><b style="font-size:14px">${r.nm}</b><span style="color:${C[r.lv]}">${esc(r.txt)}</span></div>${[['櫃買',r.P.dist],['加權',r.T.dist]].map(([t,v])=>`<div class="hb" style="border:0;padding:3px 0"><span>${t}</span>${dvT(v,LM,lc(v))}<b style="color:${lc(v)}">${pc(v)}</b></div>`).join('')}</div>`).join('')+`<details><summary class="note" style="cursor:pointer">均線數值與首破日期</summary><div class="scroll"><table class="stack"><thead><tr><th>均線</th><th>櫃買</th><th>加權</th><th>時間差判讀</th></tr></thead><tbody>${L.rows.map(r=>{const cell=(E,nm)=>E.m.at(-1)==null?'資料不足':`<span class="${E.below?'bad':'good'}">${E.below?'跌破':'在上方'}</span> ${pc(E.dist)}<br><small class="note">${fmt(E.ma,E.ma<1000?1:0)}${E.inEp&&E.start!=null?'・'+md(L.d[E.start])+' 首破':''}</small>`;return `<tr><td data-l="均線"><b>${r.nm}</b><small class="note">（${r.n} 日）</small></td><td data-l="櫃買">${cell(r.P)}</td><td data-l="加權">${cell(r.T)}</td><td data-l="判讀" style="color:${C[r.lv]};font-weight:700">${esc(r.txt)}</td></tr>`}).join('')}</tbody></table></div></details>`;
 ldChart(L);
 const HS=nm=>{const a=L.hist.filter(h=>h.nm===nm&&!h.live),ld=a.filter(h=>h.g!=null&&h.g>0),tf=a.filter(h=>h.g!=null&&h.g<=0),no=a.filter(h=>h.g==null);const med=ld.length?ld.map(h=>h.g).sort((x,y)=>x-y)[Math.floor(ld.length/2)]:null;return `<b>${nm}</b>：櫃買首破 ${a.length} 次，加權在 80 日內跟進 ${ld.length+tf.length} 次（其中櫃買領先 ${ld.length} 次${med!=null?'，領先天數中位數 '+med+' 日':''}；同日或加權先破 ${tf.length} 次），未應驗 ${no.length} 次。`};
 $('#ld-hist').innerHTML=`<p style="margin:6px 0">${HS('季線')}<br>${HS('年線')}</p><div class="scroll" style="max-height:420px;overflow:auto"><table style="font-size:13px;width:100%"><thead><tr><th>均線</th><th>櫃買首破</th><th>加權首破</th><th>時間差</th></tr></thead><tbody>${L.hist.map(h=>`<tr><td>${h.nm}</td><td>${h.pd.slice(2).replaceAll('-','/')}</td><td>${h.td?h.td.slice(2).replaceAll('-','/'):'—'}</td><td style="color:${h.g==null?'var(--mut)':h.g>0?'var(--hot)':'var(--ink)'}">${h.g==null?(h.live?'進行中':'未應驗'):h.g>0?'櫃買領先 '+h.g+' 日':h.g<0?'加權先破 '+(-h.g)+' 日':'同日'}</td></tr>`).join('')}</tbody></table></div><p class="note">「首破」＝收盤跌破均線，且之前在均線上方連續至少 10 個交易日；中間短暫站回不到 10 天視為同一段跌破。「未應驗」＝櫃買跌破後 80 個交易日內加權都沒跌破同一條線。資料：你 GitHub 儀表板的 2014/1 起每日收盤，只列季線與年線。</p>`;
 const gh=S.otcma;$('#ld-note').innerHTML=esc($('#ld-note').dataset.t||($('#ld-note').dataset.t=$('#ld-note').textContent))+`<br>資料來源：你的 GitHub 儀表板（yuyu-tw-notes 的 index.json 歷史收盤，每晚排程再接上當天收盤）。${gh&&gh.bc?`GitHub 同日櫃買 ${fmt(num(gh.bc),2)}、月線 ${fmt(num(gh.b20),2)}、季線 ${fmt(num(gh.b60),2)}，可對照本卡數字。`:''}`;
}

// ===== 國際領先轉弱 =====
const ILX=[['那斯達克','IXIC'],['費半','SOX'],['S&P 500','SPX'],['韓國綜合','KOSPI'],['櫃買指數','TPEX'],['美債 10 年殖利率','TNX',1]];
function intlCalc(){const Ls=leadSeries();if(!Ls)return null;const tx=Ls.tx,td=Ls.d,TE=leadEp(tx,60),tm=TE.m.at(-1),tc=tx.at(-1),txStart=TE.inEp&&TE.start!=null?td[TE.start]:null;
 const dd=(a,b)=>Math.round((new Date(b)-new Date(a))/864e5);
 const rows=ILX.map(([nm,sym,rate])=>{let d,v;if(sym==='TPEX'){d=Ls.d;v=Ls.tp}else{const a=series(sym);d=a.map(x=>x[0]);v=a.map(x=>x[1])}
  if(v.length<61)return {nm,sym,rate,lv:null,txt:'資料不足'};
  const c=v.at(-1),E=leadEp(rate?v.map(x=>-x):v,60),m60=E.m.at(-1)*(rate?-1:1),m60p=(E.m.at(-21)??E.m.at(-1))*(rate?-1:1),slope=m60-m60p;
  const m240=v.length>=240?v.slice(-240).reduce((x,y)=>x+y,0)/240:null;let lv=0,txt,start=null;
  if(rate){const ch=(c-v.at(-61))*100;const above=c>m60;lv=above&&ch>=50?2:above&&ch>=30?1:0;txt=`${c.toFixed(2)}%，60 日 ${ch>=0?'+':''}${Math.round(ch)} bp${above?'，在季線上':'，在季線下'}`;if(lv&&E.inEp&&E.start!=null)start=d[E.start]}
  else{const below=c<m60;lv=!below?0:(slope<0||(m240!=null&&c<m240))?2:1;txt=`距季線 ${((c/m60-1)*100).toFixed(1)}%${m240!=null?'、年線 '+((c/m240-1)*100).toFixed(1)+'%':''}${below?'，季線'+(slope<0?'下彎':'仍上揚'):''}`;if(lv&&E.inEp&&E.start!=null)start=d[E.start]}
  const lead=start&&txStart?dd(start,txStart):null;
  return {nm,sym,rate,lv,txt,start,lead,date:d.at(-1),dist:(c/m60-1)*100}});
 const ok=rows.filter(r=>r.lv!=null),weak=ok.filter(r=>r.lv>=1).length,txBelow=tc<tm;
 return {rows,weak,n:ok.length,txBelow,txStart,txDist:(tc/tm-1)*100,date:td.at(-1)}}

function intlHist(){const Ls=leadSeries();if(!Ls)return [];const i0=Ls.d.findIndex(x=>x>='2025-11-03');if(i0<0)return [];const D=Ls.d.slice(i0),TE=leadEp(Ls.tx,60),off=i0;
 const st=ILX.map(([nm,sym,rate])=>{let d,v;if(sym==='TPEX'){d=Ls.d;v=Ls.tp}else{const a=series(sym);d=a.map(x=>x[0]);v=a.map(x=>x[1])}const m=leadEp(v,60).m;const w=v.map((c,i)=>m[i]==null?null:rate?(c>m[i]&&i>=60&&(c-v[i-60])*100>=30):c<m[i]);return {d,w}});
 const cnt=D.map(day=>{let n=0,k=0;for(const s of st){let j=s.__j??0;while(j+1<s.d.length&&s.d[j+1]<=day)j++;s.__j=j;const val=s.d[j]<=day?s.w[j]:null;if(val!=null){k++;if(val)n++}}return {n,k}});
 const ev=[];let on=false,cur=null,below=0;
 cnt.forEach((c,i)=>{if(c.k<5)return;if(c.n>=3){below=0;if(!on){on=true;cur={s:D[i],mx:c.n,e:null,si:i+off};ev.push(cur)}else cur.mx=Math.max(cur.mx,c.n)}else if(on){below++;if(below>=10){on=false;cur.e=D[i-9]}}});
 for(const e of ev){const t=TE.eps.find(j=>j>=e.si-20&&j<=e.si+80);e.td=t!=null?Ls.d[t]:null;e.g=t!=null?Math.round((new Date(Ls.d[t])-new Date(e.s))/864e5):null;e.live=t==null&&Ls.d.length-1-e.si<80}
 return ev.reverse()}
function renderIntl(){if(!$('#t-intl'))return;const I=intlCalc();if(!I){$('#il-banner').innerHTML='<p class="note">資料不足。</p>';return}
 $('#il-date').textContent='資料至 '+I.date;const md=s=>s?(s.slice(0,4)===I.date.slice(0,4)?s.slice(5):s.slice(2)).replaceAll('-','/'):'—';
 let ban;if(I.weak>=3&&!I.txBelow)ban=`<div class="al" style="border-color:var(--boil)"><b>⚠ 國際已提前轉弱，台股尚未跟進（${I.weak}／${I.n} 項轉弱）</b>加權仍在季線上方 ${I.txDist.toFixed(1)}%。依 2022 年經驗，台股可能隨後進入修正：右側停止新進場、檢查停損，左側開始準備現金。</div>`;
 else if(I.weak>=3)ban=`<div class="al" style="border-color:var(--hot)"><b>國際與台股已同步轉弱（${I.weak}／${I.n} 項轉弱，加權 ${md(I.txStart)} 跌破季線）</b>提前訊號已應驗，改看五層儀表板與「此刻重點」的機會清單；等這些國際指標陸續站回季線，才是轉強的先行訊號。</div>`;
 else if(I.weak>=1)ban=`<div class="al" style="border-color:var(--warm)"><b>留意：${I.weak}／${I.n} 項國際指標轉弱</b>還沒到 3 項的警戒門檻，持續觀察是否擴散。</div>`;
 else ban=`<div class="al" style="border-color:var(--cold)"><b>國際指標正常</b>沒有任何一項轉弱。</div>`;
 $('#il-banner').innerHTML=ban;
 const C=['var(--cold)','var(--warm)','var(--boil)'],T=r=>r.lv==null?'—':r.rate?['正常','殖利率上升','殖利率急升'][r.lv]:['正常','轉中性偏空','偏空'][r.lv];
 {const ev=intlHist(),md2=s=>s?s.slice(2).replaceAll('-','/'):'—';$('#il-hist').innerHTML=ev.length?`<div class="scroll"><table style="font-size:13px;width:100%"><thead><tr><th>國際轉弱起點</th><th>最多幾項</th><th>結束</th><th>加權跌破季線</th><th>時間差</th></tr></thead><tbody>${ev.map(e=>`<tr><td>${md2(e.s)}</td><td>${e.mx}／6</td><td>${e.e?md2(e.e):'持續中'}</td><td>${md2(e.td)}</td><td style="color:${e.g!=null&&e.g>0?'var(--hot)':'var(--mut)'}">${e.g==null?(e.live?'進行中':'未應驗'):e.g>0?'國際早 '+e.g+' 天':e.g<0?'加權先破 '+(-e.g)+' 天':'同日'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="note">目前還沒有「3 項以上同時轉弱」的紀錄。</p>';$('#il-hist').insertAdjacentHTML('beforeend','<p class="note">「國際轉弱」＝6 項中至少 3 項同時轉弱；連續 10 個交易日低於 3 項才算結束。只統計 2025/11 之後的資料，之後每晚排程更新收盤時會自動累積新紀錄。</p>')}
 {const A=[...I.rows.map(r=>({...r,c:r.lv==null?'var(--mut)':C[r.lv],t:T(r),k:r.sym})),{nm:'加權（對照）',k:'TAIEX',kn:'加權指數',dist:I.txDist,c:I.txBelow?'var(--boil)':'var(--cold)',t:I.txBelow?'跌破季線':'季線之上',tx:1}],mx=Math.max(5,...A.map(r=>Math.abs(r.dist||0)));
 S.__ilv=`<div class="hb note" style="border:0;font-size:12px"><span></span><div style="display:flex;justify-content:space-between"><span>← 季線下</span><span>季線上 →</span></div><span>距季線</span></div>`+A.map(r=>`<div class="hb" style="${r.tx?'border-top:2px solid var(--line)':''}"><span><button type="button" class="kmini" style="margin:0 4px 0 0" data-k="${r.k}" data-kn="${esc(r.kn||r.nm)}">K</button><b>${esc(r.nm.replace('美債 10 年殖利率','美債 10 年').replace('韓國綜合','韓股').replace('櫃買指數','櫃買'))}</b><span style="display:block;font-size:12px;color:${r.c}">${r.t}${r.lead>0?`・比加權早 ${r.lead} 天`:''}</span></span>${dvT(r.dist,mx,r.c)}<b>${r.dist==null?'—':(r.dist>0?'+':'')+r.dist.toFixed(1)+'%'}</b></div>`).join('')+'<p class="note" style="font-size:12px;margin:4px 0">美債殖利率相反：在季線上且上升才是壓力。</p>'}
 $('#il-table').innerHTML=S.__ilv+`<details><summary class="note" style="cursor:pointer">轉弱起點與詳細數字</summary><div class="scroll"><table style="font-size:14px;width:100%"><thead><tr><th>指標</th><th>狀態</th><th style="white-space:nowrap">轉弱起點</th><th style="white-space:nowrap">比加權早</th></tr></thead><tbody>${I.rows.map(r=>`<tr><td><button type="button" data-k="${r.sym}" data-kn="${esc(r.nm)}" style="min-height:32px;padding:2px 8px;font-size:13px;white-space:nowrap">${esc(r.nm.replace('美債 10 年殖利率','美債10年').replace('韓國綜合','韓股').replace('櫃買指數','櫃買'))}</button></td><td><b style="color:${r.lv==null?'var(--mut)':C[r.lv]}">${T(r)}</b><br><small class="note">${esc(r.txt)}</small></td><td>${md(r.start)}</td><td>${r.lead==null?(r.lv&&!I.txBelow?'<b style="color:var(--boil)">加權未破</b>':'—'):r.lead>0?r.lead+' 天':r.lead<0?'晚 '+(-r.lead)+' 天':'同日'}</td></tr>`).join('')}<tr><td><button type="button" data-k="TAIEX" data-kn="加權指數" style="min-height:32px;padding:2px 8px;font-size:13px">加權（對照）</button></td><td><b style="color:${I.txBelow?'var(--boil)':'var(--cold)'}">${I.txBelow?'跌破季線':'季線之上'}</b><br><small class="note">距季線 ${I.txDist.toFixed(1)}%</small></td><td>${md(I.txStart)}</td><td>—</td></tr></tbody></table></div><p class="note" style="margin:4px 0 0">點指標名稱可開 K 線。</p></details>`;
}

// ===== 台股內部健康度 =====
function wIdx(codes,R){const ser=codes.map(c=>R.stk[c]&&R.stk[c].c).filter(Boolean);if(!ser.length)return null;const n=ser[0].length;return Array.from({length:n},(_,i)=>{let s=0,k=0;for(const v of ser){if(v[i]!=null&&v[0]){s+=v[i]/v[0];k++}}return k?s/k*100:null})}
function wStat(v){const n=v.length,c=v[n-1],r=(a)=>n>a&&v[n-1-a]?(c/v[n-1-a]-1)*100:null,m13=n>=13?v.slice(-13).reduce((a,b)=>a+b,0)/13:null,m13p=n>=17?v.slice(-17,-4).reduce((a,b)=>a+b,0)/13:null;return {c,r1:r(1),r4:r(4),r13:r(13),m13,above:m13?c>=m13:null,slope:m13&&m13p?m13-m13p:null}}
function ranks(series,i){const arr=series.map(([k,v])=>[k,i>=4&&v[i-4]?v[i]/v[i-4]-1:null]).filter(x=>x[1]!=null).sort((a,b)=>b[1]-a[1]);const o={};arr.forEach(([k],j)=>o[k]=j+1);return o}
function spear(a,b){const ks=Object.keys(a).filter(k=>b[k]!=null),n=ks.length;if(n<3)return null;const d=ks.reduce((s,k)=>s+(a[k]-b[k])**2,0);return 1-6*d/(n*(n*n-1))}
function epInfo(on,D,win,gap){return {...epInfo0(on,D,win,gap),on,D}}
function epInfo0(on,D,win,gap){const N=on.length;let li=-1;for(let i=N-1;i>=0;i--)if(on[i]){li=i;break}const f=on.findIndex(x=>x!=null);if(li<0)return {none:true,from:D[Math.max(0,f)]};let s=li;for(;;){let k=-1;for(let j=s-1;j>=Math.max(0,s-gap);j--)if(on[j]){k=j;break}if(k<0)break;s=k;while(s>0&&on[s-1])s--}
 let eps=0,lastOn=-1e9;for(let i=Math.max(0,N-win*12);i<N;i++)if(on[i]){if(i-lastOn>gap)eps++;lastOn=i}
 return {cur:li===N-1,ago:N-1-li,s:D[s],e:D[li],len:li-s+1,recent:li!==N-1&&N-1-li<win,eps,from:D[Math.max(0,f)]}}
function innerCalc(){const Ls=leadSeries(),R=S.rot,B=S.breadth;if(!Ls)return null;const out={flags:[]};
 const W20=20;
 // 1. 分歧
 {const {d,tx,tp}=Ls,N=d.length,rs=tp.map((v,i)=>v/tx[i]*1e4),rm=[];let sm=0;for(let i=0;i<N;i++){sm+=rs[i];if(i>=60)sm-=rs[i-60];rm.push(i>=59?sm/60:null)}
  const mx=(v,i,n)=>{let m=-Infinity;for(let k=Math.max(0,i-n+1);k<=i;k++)if(v[k]>m)m=v[k];return m};
  const nhT=tx.map((x,i)=>i>=59&&x>=mx(tx,i,60)),nhP=tp.map((x,i)=>i>=59&&x>=mx(tp,i,60));
  const h1=[],h2=[],h3=[],oppA=[];
  for(let i=0;i<N;i++){if(i<80){h1.push(null);h2.push(null);h3.push(null);oppA.push(null);continue}
   h1.push(rs[i]<rm[i]&&(rs[i]/rs[i-20]-1)*100<=-3);
   const tN=nhT.slice(i-4,i+1).some(Boolean);h2.push(tN&&tp[i]<mx(tp,i,60)*0.96);
   let o=0;for(let k=i-19;k<=i;k++)if((tx[k]-tx[k-1])*(tp[k]-tp[k-1])<0)o++;oppA.push(o);h3.push(o>=4)}
  const rs20=(rs.at(-1)/rs.at(-21)-1)*100,rsc=rs.at(-1),m60=rm.at(-1),txNew=nhT.slice(-5).some(Boolean),tpGap=(tp.at(-1)/mx(tp,N-1,60)-1)*100,opp=oppA.at(-1);
  const E=a=>epInfo(a,d,W20,5);
  out.div={u:'交易日',c:[[h1.at(-1),`櫃買／加權相對強弱跌破 60 日均線且 20 日下滑 ≥3%（現 ${rs20>=0?'+':''}${rs20.toFixed(1)}%，${rsc<m60?'在均線下':'在均線上'}）`,E(h1)],[h2.at(-1),`新高背離：加權 5 日內創 60 日新高，櫃買卻離 60 日高點 4% 以上（加權${txNew?'剛創高':'未創高'}、櫃買離高點 ${tpGap.toFixed(1)}%）`,E(h2)],[h3.at(-1),`20 日內漲跌方向相反 ≥4 天（現 ${opp} 天）`,E(h3)]]};
  out.rs={rs,d,m60}}
 // 2. 廣度
 if(B&&B.d&&B.d.length>30){const n=B.d.length,p60=B.p60,p20=B.p20;let adl=0;const A=B.up.map((u,i)=>adl+=(u??0)-(B.dn[i]??0));
  const tx=Ls.tx,txi=B.d.map(x=>Ls.d.indexOf(x));
  const near=i=>{const ti=txi[i];return ti>=59&&tx[ti]>=Math.max(...tx.slice(ti-59,ti+1))*0.95},up20=i=>{const ti=txi[i];return ti>=20&&tx[ti]>tx[ti-20]};
  const g1=[],g2=[];for(let i=0;i<n;i++){if(i<20||p60[i]==null||txi[i]<0){g1.push(null);g2.push(null);continue}const av=p60.slice(i-19,i+1).reduce((a,b)=>a+(b??0),0)/20;g1.push(near(i)&&p60[i]<50&&p60[i]<av-5);g2.push(B.up[i-20]!=null&&B.up[i]!=null?up20(i)&&A[i]-A[i-20]<-1500:null)}
  const ti=txi.at(-1),txHi60=ti>=59?Math.max(...tx.slice(ti-59,ti+1)):null,txDist=txHi60?(tx[ti]/txHi60-1)*100:null,txNear=near(n-1);
  const p60c=p60.at(-1),p60avg=p60.slice(-20).reduce((a,b)=>a+b,0)/20,adl20=A.at(-1)-A.at(-21);
  const r50=((S.s50&&S.s50.list)||[]).map((x,i)=>w50row(x,i+1)).filter(q=>q.c&&q.L.m60),ab60=r50.filter(q=>q.c>=q.L.m60).length,ab20=r50.filter(q=>q.L.m20&&q.c>=q.L.m20).length,rNow=r50.length>=30?ab60/r50.length*100:null,w40=rNow!=null&&rNow<50;
  const Qw=S.w50,wr=Qw&&Qw.w?Qw.w.map((w,k)=>Qw.n[k]?Qw.ab[k]/Qw.n[k]*100:null):[],mx4=Math.max(...wr.slice(-5).filter(x=>x!=null),rNow??0),drop4=rNow!=null?mx4-rNow:0;
  const near6=ti>=59&&tx[ti]>=Math.max(...tx.slice(ti-59,ti+1))*0.94,c3=near6&&rNow!=null&&(rNow<50||drop4>=20),E=a=>epInfo(a,B.d,W20,5);
  let h3={nohist:true},hB={nohist:true},aRecent=c3;if(Qw&&Qw.w){const on=Qw.w.map((w,k)=>{const we=new Date(Date.parse(w)+6*864e5).toISOString().slice(0,10);let j=-1;for(let q=Ls.d.length-1;q>=0;q--){if(Ls.d[q]<=we){if(Ls.d[q]>=w)j=q;break}}if(j<59||wr[k]==null)return null;const hi=Math.max(...tx.slice(j-59,j+1)),m4=Math.max(...wr.slice(Math.max(0,k-4),k+1).filter(x=>x!=null));return tx[j]>=hi*0.94&&(wr[k]<50||m4-wr[k]>=20)});h3={...epInfo(on,Qw.w,4,1),u:'週'};
   const tp=Ls.tp,m60=j=>j>=59?tp.slice(j-59,j+1).reduce((a,b)=>a+b,0)/60:null,onB=Qw.w.map((w,k)=>{if(!on.slice(Math.max(0,k-3),k+1).some(Boolean))return on[k]==null?null:false;const we=new Date(Date.parse(w)+6*864e5).toISOString().slice(0,10);let j=-1;for(let q=Ls.d.length-1;q>=0;q--){if(Ls.d[q]<=we){if(Ls.d[q]>=w)j=q;break}}const m=m60(j);return m!=null&&tp[j]<m});
   hB={...epInfo(onB,Qw.w,4,1),u:'週'};aRecent=c3||on.slice(-3).some(Boolean)}
  const tpA=Ls.tp,tpN=tpA.length,tpM60=tpN>=60?tpA.slice(tpN-60).reduce((a,b)=>a+b,0)/60:null,otcB=tpM60!=null&&tpA.at(-1)<tpM60,cB=aRecent&&otcB
  out.br={u:'交易日',c:[[g1.at(-1),`加權在 60 日高點 5% 內，但站上季線家數只有 ${p60c.toFixed(0)}%、比 20 日平均少 5 點以上（平均 ${p60avg.toFixed(0)}%）`,E(g1)],[c3,`🟡 黃燈｜權值股撐不住指數：加權在 60 日高點 6% 內，但權值 50 站上季線不到 5 成、或 4 週內減少 20 個百分點以上（現 ${ab60}／${r50.length} 檔＝${rNow==null?'—':rNow.toFixed(0)+'%'}，4 週內最高 ${mx4.toFixed(0)}%；站上月線 ${ab20} 檔）`,h3],[cB,`🔴 紅燈｜黃燈 3 週內，櫃買也跌破季線（櫃買 ${fmt(tpA.at(-1),2)}，季線 ${tpM60==null?'—':fmt(tpM60,2)}，${otcB?'已跌破':'在季線上'}；黃燈${aRecent?'近 3 週有亮':'未亮'}）`,hB]],ylw:c3||aRecent,red:cB,p60:p60c,p20:p20.at(-1),adl20,ab60,ab20,n50:r50.length,txNear,txDist,w40}}
 // 3. 輪動
 if(R&&R.w){const W=R.w,n=W.length,secS=Object.entries(R.sec).map(([k,o])=>[k,o.c]),grpS=R.groups.map(g=>[g.n,wIdx(g.s,R)]).filter(x=>x[1]),LD=S.rs&&S.rs.ldr&&S.rs.ldr.ix?S.rs.ldr:null,Lb=LD?(()=>{const k=Object.keys(LD.ix).sort();return W.map((w,i)=>{const nx=W[i+1]||'9999';let v=null;for(const d of k)if(d>=w&&d<nx)v=LD.ix[d];return v})})():wIdx(R.leaders,R),ls=wStat(Lb),lst=LD?LD.now.map(x=>({code:x.c,n:x.n,r4:x.r4,above:x.ab,rs:x.rs})):R.leaders.map(c=>({...wStat(R.stk[c].c),code:c,n:R.stk[c]&&R.stk[c].n}));
  const rk=i=>ranks(secS,i),M=secS.length;
  const KN=Object.fromEntries(Object.entries(R.sec).map(([k,o])=>[o.n,k])),ks=a=>a.map(n=>KN[n]).filter(Boolean),DEFK=ks(['金融保險','食品','油電燃氣','水泥','貿易百貨']),ELK=ks(['半導體','電腦週邊','電子零組件','光電','通信網路','其他電子']),CYCK=ks(['塑膠','鋼鐵','建材營造','航運','水泥','紡織纖維','化學','造紙','橡膠','玻璃陶瓷']);
  const r4s=(k,i)=>{const v=R.sec[k].c;return i>=4&&v[i]&&v[i-4]?(v[i]/v[i-4]-1)*100:null};
  const at=i=>{const lsi=wStat(Lb.slice(0,i+1)),rN=rk(i),Mi=Object.keys(rN).length,avgR=K=>{const a=K.map(k=>rN[k]).filter(Boolean);return a.length?a.reduce((x,y)=>x+y,0)/a.length:null},dA=avgR(DEFK),elA=avgR(ELK),def8=DEFK.filter(k=>rN[k]&&rN[k]<=8).length,
    el4a=ELK.map(k=>r4s(k,i)).filter(x=>x!=null),el4=el4a.length?el4a.reduce((a,b)=>a+b,0)/el4a.length:null,hot=CYCK.filter(k=>{const r=r4s(k,i);return r!=null&&r>=8}),sp4=[0,1,2,3].map(j=>i-j-1>=4?spear(rk(i-j),rk(i-j-1)):null).filter(x=>x!=null),spA=sp4.length===4?sp4.reduce((a,b)=>a+b,0)/4:null;
   return {lsi,def8,dA,elA,Mi,el4,hot,spA,sp:sp4[0]??null,c1:lsi.above===false&&(lsi.r4??0)<0,c2:def8>=2&&dA!=null&&elA!=null&&dA<elA-4,c3:hot.length>=3&&((lsi.r4??0)<0||(el4??0)<0),c4:spA!=null&&spA<0.3}};
  const hs=W.map((_,i)=>i>=16?at(i):null),now=hs.at(-1),H=k=>hs.map(o=>o?o[k]:null),E=a=>epInfo(a,W,4,1);
  const txAbove=(()=>{const m=leadEp(Ls.tx,60).m.at(-1);return Ls.tx.at(-1)>=m})(),lbN=lst.filter(x=>x.above===false).length;
  out.rot={u:'週',c:[[now.c1,`${LD?'動態':''}領頭羊籃子跌破 13 週均線（≈季線）且 4 週下跌（${lbN}／${lst.length} 檔在均線下，籃子 4 週 ${ls.r4!=null?(ls.r4>=0?'+':'')+ls.r4.toFixed(1)+'%':'—'}${txAbove?'，加權仍在季線上':''}）`,E(H('c1'))],[now.c2,`資金躲進防禦股：防禦型（金融、食品、油電、水泥、百貨）有 ${now.def8} 個進 4 週漲幅前 8 名；平均排名防禦 ${now.dA==null?'—':now.dA.toFixed(1)}、電子 ${now.elA==null?'—':now.elA.toFixed(1)}（共 ${now.Mi} 類，防禦要贏電子 4 名以上）`,E(H('c2'))],[now.c3,`主流轉弱時傳產低基期類股輪漲：傳產類股 4 週 ≥+8% 有 ${now.hot.length} 個（${now.hot.map(k=>R.sec[k].n).join('、')||'無'}），且領頭羊或電子類 4 週下跌（電子類 ${now.el4==null?'—':(now.el4>=0?'+':'')+now.el4.toFixed(1)+'%'}）`,E(H('c3'))]],ls,lst,secS,grpS,rk,W,txAbove,lbWeak:ls.above===false};
  out.rot.lead=now.c1}
 for(const k of ['div','br','rot'])if(out[k]){out[k].n=out[k].c.filter(x=>x[0]).length;out[k].r=out[k].c.filter(x=>!x[0]&&x[2]&&x[2].recent).length}
 out.tot=['div','br','rot'].filter(k=>out[k]&&out[k].n).length;out.rec=['div','br','rot'].filter(k=>out[k]&&!out[k].n&&out[k].r).length;out.date=Ls.d.at(-1);return out}
function grpSignal(R){if(!R||!R.groups)return {};const out={};const Ls=leadSeries(),ND=(()=>{const D=Ls?Ls.d:[],W=R.w||[];return W.map((w,i)=>{let n=0;for(let j=D.length-1;j>=0&&D[j]>=w;j--)if(i+1>=W.length||D[j]<W[i+1])n++;return n||5})})(),mk4=Ls&&Ls.tx.length>20?(Ls.tx.at(-1)/Ls.tx.at(-21)-1)*100:null;out.__mk4=mk4;
 for(const g of R.groups){const st=g.s.map(c=>R.stk[c]).filter(Boolean);if(st.length<g.s.length)continue;
  const r4=st.map(o=>{const v=o.c,n=v.length;return n>4&&v[n-5]?(v[n-1]/v[n-5]-1)*100:null});const ups=r4.filter(x=>x!=null&&x>0).length;
  const gi=wIdx(g.s,R),gs=gi?wStat(gi):{},gr4=gs.r4??null;
  const vr=st.map(o=>{const v=(o.v||[]).map((x,i)=>x==null||!ND[i]?null:x/ND[i]);if(v.length<17)return null;const a=v.slice(-4).filter(x=>x!=null),b=v.slice(-17,-4).filter(x=>x!=null);if(a.length<3||b.length<8)return null;const ma=a.reduce((x,y)=>x+y,0)/a.length,mb=b.reduce((x,y)=>x+y,0)/b.length;return mb?ma/mb:null}).filter(x=>x!=null);
  const vol=vr.length>=3?vr.reduce((x,y)=>x+y,0)/vr.length:null;
  const allUp=ups>=Math.min(2,st.length)&&(gr4??0)>0&&(mk4==null||(gr4??0)>mk4),hasVol=vol!=null&&vol>=1.3,hot=allUp&&hasVol;
  const lag=[];if(allUp&&gr4!=null)g.s.forEach((c,i)=>{if(r4[i]!=null&&r4[i]<gr4-10)lag.push({code:c,n:R.stk[c].n,r4:r4[i],gap:r4[i]-gr4})});
  out[g.n]={ups,tot:st.length,gr4,vol,allUp,hasVol,hot,lag}}
 return out}
function lagJudge(code){const s=typeof rvStat==='function'?rvStat(code):null,o=S.fq&&S.fq[code]?fundData(code):null,v=o?fundVerdict(o)[0]:null;
 if(v==='合理重估風險'||(s&&s.a3<0))return ['地雷警示','#4aa3ff',`${s?`月營收近 3 月平均年增 ${s.a3.toFixed(1)}%`:''}${v?`・基本面卡：${v}`:''}`];
 if(s&&s.a3>0)return ['補漲候選','var(--boil)',`月營收近 3 月平均年增 +${s.a3.toFixed(1)}%${v?`・基本面卡：${v}`:''}`];
 return ['落後・待查','var(--hot)','月營收／基本面資料待補，先點開查看']}
const RCAT=[['持續強勢','var(--boil)'],['轉強','#ff9f43'],['跌深反彈','#f4c542'],['弱勢','#4aa3ff']];
function rotClass(series,R,sig){const n=R.w.length,M=series.length,cur=ranks(series,n-1),prv=n>=9?ranks(series,n-5):{},half=Math.ceil(M/2),out={};
 const hist=[];for(let j=1;j<=8&&n-j>=4;j++)hist.push(ranks(series,n-j));
 for(const [k,v] of series){const st=wStat(v),rk=cur[k]??99,up=(prv[k]??rk)-rk,cons=hist.filter(h=>(h[k]??99)<=half).length,above=!!st.above,r13=st.r13??0,r4=st.r4??0;
  let c;if(above&&r13>0&&cons>=5)c=0;else if(above&&(up>0||r13>0||rk<=half))c=1;else if(!above&&r4>0)c=2;else c=3;
  const sc=c===0?r13:c===1?up*2+r4:c===2?r4:-rk;out[k]={c,rk,up,cons,sc,st}}
 const hot=k=>sig&&sig[k]&&sig[k].hot?0:sig&&sig[k]&&sig[k].allUp?1:2;if(sig)for(const k in out){out[k].sig=sig[k]}
 return {map:out,order:Object.keys(out).sort((a,b)=>(sig?hot(a)-hot(b):0)||out[a].c-out[b].c||out[b].sc-out[a].sc)}}
function rcTag(o){const [t,c]=RCAT[o.c],g=o.sig;return (g&&g.hot?'<b style="background:var(--boil);color:#fff;border-radius:4px;padding:0 4px">族群性・有量</b> ':g&&g.allUp?'<b style="color:var(--boil)">齊漲</b> ':'')+`<b style="color:${c}">${t}</b> `}
function heat(series,R,label,sig){const W=R.w,n=W.length,cols=Math.min(26,n-4),i0=n-cols,M=series.length;const rk=[];for(let i=i0;i<n;i++)rk.push(ranks(series,i));
 const ST=[[224,49,49],[247,103,7],[250,176,5],[233,236,239],[116,192,252],[28,126,214],[23,50,120]],col=r=>{const t=(r-1)/Math.max(1,M-1)*(ST.length-1),k=Math.min(ST.length-2,Math.floor(t)),f=t-k,c=ST[k].map((v,q)=>Math.round(v+(ST[k+1][q]-v)*f));return `rgb(${c})`};
 const nar=innerWidth<600,cw=nar?10:22,lw=nar?122:150,rw=nar?205:270,ch=nar?20:22;
 const now=series.map(([k,v])=>{const s=wStat(v);return [k,s]});
 const rows=series.map(([k,v],r)=>{const nm=label(k),s=now[r][1];return `<div style="display:grid;grid-template-columns:${lw}px repeat(${cols},${cw}px) ${rw}px;align-items:center;gap:1px;height:${ch}px"><span style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;position:sticky;left:0;z-index:1;background:var(--bg2);height:100%;display:flex;align-items:center"><span style="overflow:hidden;text-overflow:ellipsis">${esc(nm)}</span>${R.sec&&R.sec[k]?(KSEC.has(R.sec[k].n)?`<button type="button" class="kmini" data-seck="${esc(R.sec[k].n)}">K</button>`:''):`<button type="button" class="kmini" data-gk="${esc(k)}">K</button>`}</span>${rk.map((o,j)=>`<span title="${W[i0+j]} 第 ${o[k]??'—'} 名" style="height:${ch-4}px;border-radius:2px;background:${o[k]?col(o[k]):'transparent'}"></span>`).join('')}<span style="font-size:12px;padding-left:6px;white-space:nowrap">%%UP%%${s.r4!=null?(s.r4>=0?'+':'')+s.r4.toFixed(1)+'%':'—'}<span class="note">／${s.r13!=null?(s.r13>=0?'+':'')+s.r13.toFixed(0)+'%':'—'}</span> <b style="color:${s.above?'var(--cold)':'var(--boil)'}">${s.above?'季線上':'季線下'}</b></span></div>`}).sort((a,b)=>0);
 const RC=rotClass(series,R,sig),idx=Object.fromEntries(series.map(([k],r)=>[k,r])),order=RC.order.map(k=>{const o=RC.map[k],d=o.up;return rows[idx[k]].replace('%%UP%%',rcTag(o)+(d>0?`<span style="color:var(--boil)">↑${d}</span> `:d<0?`<span style="color:#4aa3ff">↓${-d}</span> `:'<span class="note">－</span> '))});
 return `<div class="scroll" style="overflow-x:auto"><div style="min-width:${lw+cols*(cw+1)+rw}px">${order.join('')}<div style="display:grid;grid-template-columns:${lw}px repeat(${cols},${cw}px) ${rw}px;gap:1px;font-size:11px" class="note"><span></span>${rk.map((_,j)=>`<span style="text-align:center">${j%(nar?8:4)===0?W[i0+j].slice(5).replace('-','/'):''}</span>`).join('')}<span style="padding-left:6px">排名變化・4 週／13 週・13 週線</span></div></div></div><details class="note" style="font-size:12px;margin-top:6px"><summary style="cursor:pointer">怎麼看這張圖</summary><ul style="margin:6px 0 0;padding-left:18px;line-height:1.7"><li>每一格＝該週的「4 週漲幅排名」，顏色是排名不是漲跌：<span style="display:inline-block;width:90px;height:9px;border-radius:2px;vertical-align:middle;background:linear-gradient(90deg,rgb(224,49,49),rgb(247,103,7),rgb(250,176,5),rgb(233,236,239),rgb(116,192,252),rgb(28,126,214),rgb(23,50,120))"></span> 第 1 名 → 最後一名</li><li>排序：<b style="color:var(--boil)">持續強勢</b> → <b style="color:#ff9f43">轉強</b> → <b style="color:#f4c542">跌深反彈</b> → <b style="color:#4aa3ff">弱勢</b>；概念股族群中「族群性・有量」再優先</li><li>持續強勢＝站上 13 週線、13 週上漲、近 8 週有 5 週以上排前半；轉強＝站上 13 週線且排名進步；跌深反彈＝13 週線下但 4 週上漲</li><li>右欄 ↑↓＝4 週排名變化；整片顏色亂跳＝輪動失序，主流列由紅轉藍＝領頭羊退位</li><li>名稱旁「K」可開日 K／週 K</li></ul></details></div>`}
const ZG={};
function zoomBox(box,total,def,draw,opt={}){const B='style="min-height:36px;padding:4px 10px"',D=opt.dates;box.__v=box.__v&&box.__v[1]<=total?box.__v:[Math.max(0,total-def),total];
 const idx=dt=>{let lo=0,hi=D.length-1;while(lo<hi){const m=(lo+hi)>>1;if(D[m]<dt)lo=m+1;else hi=m}return lo};
 const peers=()=>opt.group?(ZG[opt.group]||[]).filter(x=>x!==box&&x.isConnected):[];
 if(opt.group){ZG[opt.group]=(ZG[opt.group]||[]).filter(x=>x!==box&&x.isConnected);ZG[opt.group].push(box)}
 box.innerHTML=`<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px">${[['1 年',245],['2 年',490],['全部',1e9]].map(([a,s])=>`<button type="button" ${B} data-zr="${s}">${a}</button>`).join('')}<button type="button" ${B} data-zz="0.67" aria-label="放大">＋</button><button type="button" ${B} data-zz="1.5" aria-label="縮小">－</button></div><div class="zread note" style="min-height:2.8em;font-size:12px;line-height:1.4">　</div><div class="zsvg" style="touch-action:pan-y;position:relative"></div><span class="note zrng" style="font-size:12px"></span><input type="range" class="zpan" min="0" step="1" style="width:100%;min-height:36px" aria-label="左右平移"><div class="zleg"></div>`;
 const sv=box.querySelector('.zsvg'),pan=box.querySelector('.zpan'),rd=box.querySelector('.zread');let hit=null;
 const redraw=()=>{const [a,b]=box.__v;const r=draw(a,b);hit=r.hit||null;sv.innerHTML=r.svg+'<div class="zcur" style="position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.55);pointer-events:none;display:none"></div>';rd.textContent='　';box.querySelector('.zleg').innerHTML=r.leg||'';box.querySelector('.zrng').textContent=r.rng||'';pan.max=Math.max(0,total-(b-a));pan.value=a;pan.disabled=(b-a)>=total};
 const share=()=>{if(!D)return;const [a,b]=box.__v;for(const p of peers())p.__setDates&&p.__setDates(D[a],D[b-1])};
 const set=(span,end,quiet)=>{span=Math.max(40,Math.min(total,Math.round(span)));end=Math.max(span,Math.min(total,Math.round(end??box.__v[1])));box.__v=[end-span,end];redraw();if(!quiet)share()};
 box.__setDates=(d0,d1)=>{if(!D)return;let a=idx(d0),b=idx(d1);if(D[b]>d1&&b>0)b--;b=b+1;if(b-a<10){b=Math.min(total,a+40)}box.__v=[Math.max(0,a),Math.min(total,b)];redraw()};
 const showAt=i=>{if(!hit)return;const {PL,PR,Wv,i0,i1,info}=hit,n=i1-i0,c=sv.querySelector('.zcur'),R=sv.getBoundingClientRect();if(i<i0||i>=i1){c.style.display='none';rd.textContent='　';return}const xx=PL+(Wv-PL-PR)*(i-i0)/Math.max(1,n-1);c.style.left=(xx/Wv*R.width)+'px';c.style.display='block';rd.innerHTML=info(i)};
 box.__curDate=dt=>{if(!D)return;if(dt==null){const c=sv.querySelector('.zcur');if(c)c.style.display='none';rd.textContent='　';return}const i=idx(dt);if(D[i]!==dt&&(i===0&&dt<D[0]||dt>D[D.length-1])){showAt(-1);return}showAt(i)};
 const cur=e=>{if(!hit)return;const R=sv.getBoundingClientRect(),{PL,PR,Wv,i0,i1}=hit,n=i1-i0,px=(e.clientX-R.left)/R.width*Wv;let i=Math.round(i0+(px-PL)/(Wv-PL-PR)*(n-1));i=Math.max(i0,Math.min(i1-1,i));showAt(i);if(D)for(const p of peers())p.__curDate&&p.__curDate(D[i])};
 box.onclick=e=>{const r=e.target.closest('[data-zr]'),z=e.target.closest('[data-zz]');if(r)set(+r.dataset.zr,total);if(z)set((box.__v[1]-box.__v[0])*+z.dataset.zz)};
 pan.oninput=e=>{const s=box.__v[1]-box.__v[0];set(s,+e.target.value+s)};
 let drag=null,pinch=null;const pts=new Map();
 sv.onwheel=e=>{e.preventDefault();set((box.__v[1]-box.__v[0])*(e.deltaY>0?1.15:0.87))};
 sv.onpointerdown=e=>{cur(e);pts.set(e.pointerId,e.clientX);if(pts.size===2){const [p,q]=[...pts.values()];pinch={d:Math.abs(p-q),s:box.__v[1]-box.__v[0]};drag=null}else drag={x:e.clientX,a:box.__v[0],s:box.__v[1]-box.__v[0]};sv.setPointerCapture(e.pointerId)};
 sv.onpointerleave=e=>{if(e.pointerType!=='mouse')return;box.__curDate(null);for(const p of peers())p.__curDate&&p.__curDate(null)};
 sv.onpointermove=e=>{if(!drag&&!pinch)cur(e);if(!pts.has(e.pointerId))return;pts.set(e.pointerId,e.clientX);if(pinch&&pts.size===2){const [p,q]=[...pts.values()],d=Math.abs(p-q);if(d>10)set(pinch.s*pinch.d/d);return}if(drag){const w=sv.getBoundingClientRect().width||1;set(drag.s,drag.a+drag.s-(e.clientX-drag.x)/w*drag.s)}};
 sv.onpointerup=sv.onpointercancel=e=>{pts.delete(e.pointerId);if(pts.size<2)pinch=null;if(!pts.size)drag=null};
 redraw();const pr=peers()[0];if(pr&&pr.__v&&opt.dates&&pr.__dates){const [a2,b2]=pr.__v;box.__setDates(pr.__dates[a2],pr.__dates[b2-1])}box.__dates=D}
function innerChart(L,B,i0,i1){const n=i1-i0,nar=innerWidth<600,Wv=nar?420:720,FS=nar?12:11,H=nar?210:180,PL=4,PR=nar?44:52,x=i=>PL+(Wv-PL-PR)*(i-i0)/Math.max(1,n-1);
 const tx=B.d.map(d=>{const i=L.d.indexOf(d);return i>=0?L.tx[i]:null}),v=tx.slice(i0,i1).filter(z=>z!=null),lo=Math.min(...v),hi=Math.max(...v),y1=q=>8+(H-28)*(1-(q-lo)/((hi-lo)||1)),y2=q=>8+(H-28)*(1-q/100);
 const pth=(a,y)=>{let s='',pen=false;for(let i=i0;i<i1;i++){const q=a[i];if(q==null){pen=false;continue}s+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(q).toFixed(1);pen=true}return s};
 const yr=n>500,lab=[];for(let i=i0;i<i1;i++){const k=yr?B.d[i].slice(0,4):B.d[i].slice(0,7);if(i===i0||k!==(yr?B.d[i-1].slice(0,4):B.d[i-1].slice(0,7)))lab.push(i)}const st=Math.ceil(lab.length/(nar?5:8));if(lab.length>1&&x(lab[1])-x(lab[0])<FS*3)lab.shift();
 return {svg:`<svg viewBox="0 0 ${Wv} ${H}" style="width:100%;height:auto;display:block"><rect x="${PL}" y="${y2(100)}" width="${Wv-PL-PR}" height="${y2(80)-y2(100)}" fill="rgba(255,90,95,.08)"/><rect x="${PL}" y="${y2(20)}" width="${Wv-PL-PR}" height="${y2(0)-y2(20)}" fill="rgba(79,193,198,.08)"/>${[0,50,100].map(t=>`<line x1="${PL}" x2="${Wv-PR}" y1="${y2(t)}" y2="${y2(t)}" stroke="var(--line)"/><text x="${Wv-PR+4}" y="${y2(t)+4}" font-size="${FS}" fill="#f39a3c">${t}%</text>`).join('')}<path d="${pth(B.p60,y2)}" fill="none" stroke="#f39a3c" stroke-width="1.6"/><path d="${pth(tx,y1)}" fill="none" stroke="#eef1fb" stroke-width="1.4"/>${lab.filter((_,k)=>k%st===0).map(i=>`<text x="${x(i)}" y="${H-4}" font-size="${FS}" fill="var(--mut)">${yr?B.d[i].slice(0,4):B.d[i].slice(2,7).replace('-','/')}</text>`).join('')}</svg>`,
  rng:`${B.d[i0]} ～ ${B.d[i1-1]}（${n} 個交易日）`,
  hit:{PL,PR,Wv,i0,i1,info:i=>`<b>${B.d[i]}</b>　加權 <b>${fmt(tx[i])}</b>・站上季線 <b style="color:#f39a3c">${B.p60[i]!=null?B.p60[i].toFixed(1)+'%':'—'}</b>${B.p20[i]!=null?'・站上月線 '+B.p20[i].toFixed(1)+'%':''}${B.up[i]!=null?'・漲 '+B.up[i]+'／跌 '+B.dn[i]:''}`},
  leg:`<div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px"><span>── 加權（左軸自動縮放）</span><span style="color:#f39a3c">── 站上季線家數比例（右軸）</span><span>淡紅：&gt;80% 過熱；淡藍：&lt;20% 超跌</span></div><p class="note" style="margin:2px 0 0;font-size:12px">資料自 2021 年起，和上方相對強弱線同步：縮放、拖曳、游標都會連動（相對強弱線看 2021 年以前時，這張只顯示到 2021 年）。滑鼠移到圖上（手機點一下）可看當天日期與數值；拖曳左右平移、滑鼠滾輪或雙指縮放，也可按上方按鈕。</p>`}}
function rsChart(L,i0,i1){const {d,tx,tp}=L,N=d.length,n=i1-i0,nar=innerWidth<600,Wv=nar?420:720,FS=nar?12:11,H=nar?220:190,PL=4,PR=nar?44:52,x=i=>PL+(Wv-PL-PR)*(i-i0)/Math.max(1,n-1);
 if(!L.__rs){const rs=tp.map((v,i)=>v/tx[i]*1e4),m=[],on=[];let s=0;for(let i=0;i<N;i++){s+=rs[i];if(i>=60)s-=rs[i-60];m.push(i>=59?s/60:null);on.push(i>=59&&i>=20&&rs[i]<m[i]&&(rs[i]/rs[i-20]-1)*100<=-3)}L.__rs={rs,m,on,te:leadEp(tx,60).eps}}
 const {rs,m,on,te}=L.__rs,vals=[];for(let i=i0;i<i1;i++){vals.push(rs[i]);if(m[i]!=null)vals.push(m[i])}const lo=Math.min(...vals),hi=Math.max(...vals),y=q=>8+(H-28)*(1-(q-lo)/((hi-lo)||1));
 const pth=a=>{let s='',pen=false;for(let i=i0;i<i1;i++){const q=a[i];if(q==null){pen=false;continue}s+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(q).toFixed(1);pen=true}return s};
 let band='';for(let i=i0;i<i1;i++){if(on[i]){let j=i;while(j+1<i1&&on[j+1])j++;band+=`<rect x="${x(i)}" y="8" width="${Math.max(1.5,x(j)-x(i))}" height="${H-28}" fill="rgba(255,90,95,.18)"/>`;i=j}}
 const rows=[[],[],[]];const mk=te.filter(i=>i>=i0&&i<i1).map(i=>{const xx=x(i),t=d[i].slice(2).replaceAll('-','/')+' 加權破季線',tw=[...t].reduce((s,c)=>s+(c.charCodeAt(0)>255?FS:FS*0.58),0),right=xx+3+tw>Wv-PR,x0=right?xx-3-tw:xx+3;const x1=x0+tw,r=rows.findIndex(R=>R.every(([a,b])=>x1<a-4||x0>b+4));let lab='';if(r>=0){rows[r].push([x0,x1]);lab=`<text x="${right?xx-3:xx+3}" text-anchor="${right?'end':'start'}" y="${8+FS*(r+1)}" font-size="${FS}" fill="#f4c542" paint-order="stroke" stroke="#13204a" stroke-width="3">${t}</text>`}return `<line x1="${xx}" x2="${xx}" y1="8" y2="${H-20}" stroke="#f4c542" stroke-dasharray="3 3"/>${lab}`}).join('');
 const yr=n>500,lab=[];for(let i=i0;i<i1;i++){const k=yr?d[i].slice(0,4):d[i].slice(0,7);if(i===i0||k!==(yr?d[i-1].slice(0,4):d[i-1].slice(0,7)))lab.push(i)}const st=Math.ceil(lab.length/(nar?5:8));if(lab.length>1&&x(lab[1])-x(lab[0])<FS*3)lab.shift();
 return {svg:`<svg viewBox="0 0 ${Wv} ${H}" style="width:100%;height:auto;display:block">${band}${[lo,(lo+hi)/2,hi].map(t=>`<line x1="${PL}" x2="${Wv-PR}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${Wv-PR+4}" y="${y(t)+4}" font-size="${FS}" fill="var(--mut)">${t.toFixed(1)}</text>`).join('')}<path d="${pth(m)}" fill="none" stroke="#c38bff" stroke-width="1.4" stroke-dasharray="5 3"/><path d="${pth(rs)}" fill="none" stroke="#4fc1c6" stroke-width="1.6"/>${mk}${lab.filter((_,k)=>k%st===0).map(i=>`<text x="${x(i)}" y="${H-4}" font-size="${FS}" fill="var(--mut)">${yr?d[i].slice(0,4):d[i].slice(2,7).replace('-','/')}</text>`).join('')}</svg>`,
  hit:{PL,PR,Wv,i0,i1,info:i=>`<b>${d[i]}</b>　相對強弱 <b style="color:#4fc1c6">${rs[i].toFixed(1)}</b>・60 日線 ${m[i]!=null?m[i].toFixed(1):'—'}・加權 ${fmt(tx[i])}・櫃買 ${fmt(tp[i],2)}${on[i]?'・<b style="color:#ff5a5f">條件 1 亮燈</b>':''}`},
rng:`${d[i0]} ～ ${d[i1-1]}（${n} 個交易日）`,
  leg:`<div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px"><span style="color:#4fc1c6">── 相對強弱（櫃買 ÷ 加權 × 10000）</span><span style="color:#c38bff">- - 60 日均線</span><span><span style="background:rgba(255,90,95,.35);padding:0 8px">&nbsp;</span> 條件 1 亮燈（跌破均線且 20 日下滑 ≥3%）</span><span style="color:#f4c542">┆ 加權跌破季線</span></div><p class="note" style="margin:2px 0 0;font-size:12px">線往下＝櫃買比加權弱（資金只撐權值股）；往上＝中小型股比較強。資料自 2014 年起，預設顯示近 2 年，可縮放、拖曳；滑鼠移到圖上（手機點一下）可看當天日期與數值。</p>`}}
// 亮燈時間軸：點或滑過格子，下方顯示該格日期與那一段連續亮燈期間
const TLD={};
function tlPick(z,x){const o=TLD[z.dataset.tl];if(!o)return;const c=[...z.children];if(!c.length)return;let k=0,m=1e9;c.forEach((e,i)=>{const r=e.getBoundingClientRect(),d=Math.abs((r.left+r.right)/2-x);if(d<m){m=d;k=i}});
 c.forEach((e,i)=>e.classList.toggle('sel',i===k));const i=o.on.length-c.length+k,{on,D,wk}=o,md=d=>d.slice(5).replace('-','/'),fri=d=>new Date(Date.parse(d)+4*864e5).toISOString().slice(0,10),v=on[i];
 let t=wk?`${D[i].slice(0,4)}/${md(D[i])}～${md(fri(D[i]))} 那週`:D[i].replaceAll('-','/'),q='';
 if(v){let a=i,b=i;while(a>0&&on[a-1])a--;while(b<on.length-1&&on[b+1])b++;const n=b-a+1;if(n>1)q=`這段連續亮 ${n} ${wk?'週':'個交易日'}：${md(D[a])}～${b===on.length-1?'目前':md(wk?fri(D[b]):D[b])}`}
 const r=z.nextElementSibling;r.hidden=false;r.innerHTML=`<b>${t}</b><span style="color:${v?'var(--hot)':'var(--mut)'};font-weight:700">${v==null?'無資料':v?'亮燈':'未亮'}</span>${q?`<div>${q}</div>`:''}`}
{let dn=null;document.addEventListener('pointerdown',e=>{const z=e.target.closest&&e.target.closest('[data-tl]');dn=z;if(z)tlPick(z,e.clientX)});
 document.addEventListener('pointermove',e=>{const z=e.pointerType==='mouse'?e.target.closest&&e.target.closest('[data-tl]'):dn;if(z)tlPick(z,e.clientX)});
 for(const k of ['pointerup','pointercancel'])document.addEventListener(k,()=>{dn=null})}
function tlRow(nm,[on,tx,h],u0){const wk=(h&&h.u||u0)==='週',n=wk?12:60,a=h&&h.on?h.on.slice(-n):[],D=h&&h.D?h.D.slice(-n):[],st=on?['亮燈','var(--boil)']:h&&h.recent?[`${h.ago} ${wk?'週':'天'}前亮過`,'var(--hot)']:['未亮','var(--cold)'];
 return `<div class="tl"><div class="a"><span>${nm}</span><b style="color:${st[1]}">${st[0]}</b></div>${a.length?(TLD[nm]={on:h.on,D:h.D,wk},`<div class="z" data-tl="${esc(nm)}">${a.map(x=>`<i class="${x==null?'na':x?'on':''}"></i>`).join('')}</div><div class="tlr" hidden></div>`):''}</div>`}
function renderInner(){if(!$('#t-inner'))return;const I=innerCalc();if(!I){$('#in-banner').innerHTML='<p class="note">資料不足。</p>';return}
 $('#in-date').textContent='資料至 '+I.date;if($('#rt-date')&&S.rot)$('#rt-date').textContent='週線至 '+S.rot.w.at(-1)+' 當週';
 const lv=I.tot>=2?['⚠ 內部失序：'+I.tot+'／3 組亮燈','var(--boil)']:I.tot===1?['留意：1／3 組亮燈','var(--hot)']:I.rec?['目前未亮燈，但 '+I.rec+' 組近期觸發過','var(--hot)']:['內部健康','var(--cold)'];
 $('#in-banner').innerHTML=`<div class="al" style="border-color:${lv[1]}"><b>${lv[0]}</b>${I.tot>=2?'加權表面撐住，但內部已經分歧或輪動失序，屬非常態早期徵兆：右側停止新進場、檢查持股是否在轉弱族群。':I.tot===1?'有一組出現異常，持續觀察是否擴散到其他組。':I.rec?'今天剛好沒亮，不代表已恢復：看下方時間軸，近 20 個交易日（輪動為近 4 週）內亮過的都算還在警戒期。':'分歧、廣度、輪動都沒有異常，近期也沒有觸發紀錄。'}</div>`;
 const md=s=>s?s.slice(2).replaceAll('-','/'):'',hl=(h,u0)=>{const u=h&&h.u||u0;if(!h||h.nohist)return '<span>無歷史資料（權值 50 只有當日均線），只看今天</span>';if(h.none)return `<span>${md(h.from)} 起未曾觸發</span>`;const rng=h.s===h.e?md(h.s):`${md(h.s)}～${md(h.e).slice(3)}`;const cnt=`・近 ${u==='週'?'48 週':'240 交易日'}觸發 ${h.eps} 次`;return h.cur?`<span style="color:var(--boil)">持續中：自 ${md(h.s)} 起，共 ${h.len} ${u==='週'?'週':'天'}</span>${cnt}`:`<span style="${h.recent?'color:var(--hot)':''}">上次觸發 ${rng}（${h.ago} ${u==='週'?'週':'個交易日'}前${h.recent?'，仍在警戒期':''}）</span>${cnt}`};
 const st=o=>!o?['資料不足','var(--mut)']:o.n>=2?['異常','var(--boil)']:o.n===1?['留意','var(--hot)']:o.r?['近期觸發','var(--hot)']:['正常','var(--cold)'];
 const box=(t,o,extra,help,nm)=>{const [sl,sc]=st(o);return `<div style="border:1px solid var(--line);border-radius:10px;padding:10px"><div class="row" style="justify-content:space-between"><b>${t}</b><b style="color:${sc}">${sl}</b></div>${extra||''}${o?o.c.map((q,i)=>tlRow(nm[i],q,o.u)).join(''):''}<details style="margin-top:8px;font-size:13px"><summary class="note" style="cursor:pointer">目前數字與觸發紀錄</summary>${o?o.c.map(([on,tx,h])=>{const ic=on?'☑':h&&h.recent?'◐':'☐';return `<div style="display:flex;gap:6px;font-size:13px;margin-top:6px"><span>${ic}</span><div><span style="${on?'color:var(--ink)':h&&h.recent?'color:var(--ink);opacity:.85':'color:var(--mut)'}">${esc(tx)}</span><div class="note" style="font-size:12px">${hl(h,o.u)}</div></div></div>`}).join(''):''}</details><details style="margin-top:8px;font-size:13px"><summary class="note" style="cursor:pointer">用意與觸發條件</summary><div class="note" style="line-height:1.55;margin-top:4px">${help}</div></details></div>`};
 const b=I.br;
 const hDiv=`看「指數撐住、底下的股票先走弱」。櫃買是中小型股，常比加權（被台積電等權值股撐住）先轉弱。<br>① 相對強弱＝櫃買÷加權。跌破自己的 60 日均線、而且 20 日內掉 3% 以上才算，避免小幅擺動誤判。<br>② 加權 5 日內創 60 日新高，櫃買卻離自己的 60 日高點 4% 以上：權值股撐住指數、中小型股沒跟上。只看這個方向，因為反過來（櫃買創高、加權落後）回測多半是中小型股帶頭的健康輪動，之後常續漲。<br>③ 近 20 個交易日裡兩者一漲一跌的天數 ≥4 天。注意：2014 年以來約 76% 的日子都達到 4 天，這項幾乎常亮，參考價值低；6 天約 29%、8 天約 8%。`;
 const hBr=`看「上漲靠少數股票撐」。兩項都要求<b>加權還在高檔</b>，因為要抓的是「指數還好看、個股已經在跌」的背離，用來提早警覺。<br>① 加權離 60 日高點不到 5%，但站上季線的股票不到一半，而且比自己 20 日平均少 5 個百分點以上（正在快速變少）。<br>② 加權離 60 日高點不到 6%，但權值 50 站上季線不到 5 成，或 4 週內減少 20 個百分點以上（權值股快速轉弱、指數還撐著）。回測：2025/1 中、2025/8 底、2025/11 底、2026/7 初、2026/10 中都提前觸發，分別早於之後的修正。這是黃燈：停止追高、檢查持股。<br>③ 紅燈＝黃燈亮起 3 週內，櫃買也跌破季線（60 日線）。回測：2025/01/17、2025/12/01、2026/07/14、2026/10/19 觸發，3 次在大跌前（之後跌 12～26%），1 次誤報；比黃燈晚 0～5 個交易日，但過濾掉 2025/8 的誤報。紅燈＝開始減碼、拉高現金。<br>當加權已經從高點跌下來，代表大盤和個股「一起跌」，已經不是背離而是修正本身，這時看「全市場動向」的五層儀表板、「左側」冰水區即可。`;
 const hRot=`看「主流族群是否退位、資金是否轉向避險或炒低基期」，以週線計算。<br>① <b>動態領頭羊籃子</b>：每月第一個交易日，從市值 1,000 億以上的股票（生技除外）選出 RS 評分最強的 10 檔，等權重持有到月底，下個月重選。籃子收盤跌破 13 週均線（約等於季線）且 4 週報酬為負：當時最強的主流也開始轉弱。回測（2025/5～2026/12，樣本少，僅供參考）：2026 年 7 月中、9/11 那週、10/22 那週起共觸發 3 次；9/11 早於 10–11 月的修正，但觸發後加權先再漲約 8% 才下跌，所以是「提高警覺」，不是立刻賣出。<br>② <b>資金躲進防禦股</b>：所有官方類股按 4 週漲幅排名，防禦型（金融、食品、油電、水泥、貿易百貨）有 2 個以上進前 8 名，且防禦型平均排名比電子類（半導體、電腦週邊、電子零組件、光電、通信網路、其他電子）好 4 名以上：資金在避險。回測（2026 年）：6/22 起、9/7 觸發，分別早於 7 月與 10–11 月的修正。<br>③ <b>傳產低基期輪漲</b>：塑膠、鋼鐵、建材營造、航運、水泥、紡織、化學、造紙、橡膠、玻璃陶瓷中，3 個以上 4 週漲 8% 以上，而領頭羊籃子或電子類 4 週下跌：主流熄火後資金去炒低基期股，常是行情末段。回測：2026/10/19 那週觸發，早於 11 月崩跌。<br>族群週線資料從 2025/12 起，回測只涵蓋約一年。`;
 $('#in-grid').innerHTML=box('1. 加權與櫃買分歧',I.div,'',hDiv,['中小型股轉弱','指數創高、櫃買沒跟上','兩者常走反方向'])+box('2. 廣度收窄',b,b?`<div class="note" style="font-size:13px;margin-top:4px">站上季線 ${b.p60.toFixed(0)}%・站上月線 ${b.p20.toFixed(0)}%・權值 50 站上季線 ${b.ab60}／${b.n50}${b.txDist!=null?`・加權距 60 日高點 ${b.txDist.toFixed(1)}%`:''}</div>${!b.txNear&&b.txDist!=null?`<div class="note" style="font-size:12px;margin-top:4px;padding:6px;border-radius:6px;background:rgba(255,255,255,.04)">加權已離 60 日高點 ${Math.abs(b.txDist).toFixed(1)}%（超過 5%），所以兩項都不成立：現在是大盤與個股一起跌，不是「指數撐住、個股先跌」的背離。${b.w40?'權值 50 站上季線不到 4 成本身已成立，只差加權在高檔這個條件。':''}</div>`:''}`:'',hBr,['站上季線的股票變少','黃燈：權值股撐不住指數','紅燈：櫃買也跌破季線'])+box('3. 族群輪動異常',I.rot,ldrLine(I.rot),hRot,['領頭羊跌破 13 週線','資金躲進防禦股','傳產低基期輪漲'])+'<p class="note" style="grid-column:1/-1;margin:0;font-size:12px">時間軸：橘色＝當時亮燈，最右邊（白框）是最新。點格子或左右滑，會顯示日期。日資料看近 60 個交易日，週資料看近 12 週。</p>';
 {const Lr=leadSeries();if(Lr)zoomBox($('#in-rs'),Lr.d.length,490,(a,b)=>rsChart(Lr,a,b),{dates:Lr.d,group:'inner'})}
 if(S.breadth){const Lz=leadSeries(),Bz=S.breadth;zoomBox($('#in-bchart'),Bz.d.length,490,(a,b)=>innerChart(Lz,Bz,a,b),{dates:Bz.d,group:'inner'})}
 const R=S.rot;if(R&&I.rot){const r=I.rot,pc=x=>x==null?'—':(x>=0?'+':'')+x.toFixed(1)+'%';
  $('#in-lead').innerHTML=`<div class="note" style="font-size:13px;margin-bottom:4px">籃子：4 週 ${pc(r.ls.r4)}・13 週 ${pc(r.ls.r13)}・<b style="color:${r.ls.above?'var(--cold)':'var(--boil)'}">${r.ls.above?'在 13 週均線上':'跌破 13 週均線'}</b></div><div class="scroll"><table style="font-size:13px;width:100%"><thead><tr><th>領頭羊</th><th>1 週</th><th>4 週</th><th>13 週</th><th>13 週線</th></tr></thead><tbody>${r.lst.map(s=>`<tr><td>${esc(s.n||s.code)}<small class="note"> ${s.code}</small></td><td>${pc(s.r1)}</td><td>${pc(s.r4)}</td><td>${pc(s.r13)}</td><td style="color:${s.above?'var(--cold)':'var(--boil)'}">${s.above?'上':'下'}</td></tr>`).join('')}</tbody></table></div>`;
  requestAnimationFrame(()=>$$('#in-sec .scroll,#in-grp .scroll').forEach(e=>{if(!e.querySelector('table'))e.scrollLeft=e.scrollWidth}));
  $('#in-sec').innerHTML=heat(r.secS,R,k=>R.sec[k].n+(R.def.includes(k)?'·防':R.cyc.includes(k)?'·傳':''));
  const GS=grpSignal(R);$('#in-gsig')&&($('#in-gsig').innerHTML=gsigHtml(GS,R));
  const gIn=(()=>{const cur=ranks(r.grpS,R.w.length-1);const RC=rotClass(r.grpS,R,GS);const gs=RC.order.map(k=>R.groups.find(g=>g.n===k)).filter(g=>g&&g.s.every(c=>R.stk[c])).map(g=>{const o=RC.map[g.n];return {g,rk:o.rk,up:o.up,o,st:o.st}});
   const row=(s,i,n)=>{const tag=s.above&&(s.r4??0)>0?['強','var(--boil)']:!s.above&&(s.r4??0)<0?['弱','#4aa3ff']:['中','var(--mut)'];return `<tr><td>${i+1}</td><td><a href="#" data-fund="${s.code}">${esc(s.n)}</a><small class="note"> ${s.code}</small><button type="button" class="kmini" data-sk="${s.code}" data-skn="${esc(s.n)}">K</button></td><td>${pc(s.r1)}</td><td><b>${pc(s.r4)}</b></td><td>${pc(s.r13)}</td><td style="color:${s.above?'var(--cold)':'var(--boil)'}">${s.above?'上':'下'}</td><td><b style="color:${tag[1]}">${tag[0]}</b></td></tr>`};
   return `<div class="scroll ghs"><table style="font-size:13px;width:100%"><thead><tr><th>#</th><th>股票</th><th>1 週</th><th>4 週</th><th>13 週</th><th>13 週線</th><th>強弱</th></tr></thead><tbody>${gs.map(({g,rk,up,o,st})=>{const m=g.s.map(c=>({...wStat(R.stk[c].c),code:c,n:R.stk[c].n})).sort((a,b)=>(b.r4??-1e9)-(a.r4??-1e9));const op=REVO.has(g.n),rs=g.s.map(rvStat).filter(Boolean),ac=rs.filter(x=>x.a3>0&&x.last>0).length;return `<tr><td colspan="7" style="padding:14px 0 8px;border-bottom:1px solid var(--line)"><div class="gh"><div class="t"><b style="font-size:16px">${esc(g.n)}</b><button type="button" class="kmini" data-gk="${esc(g.n)}">族群 K</button></div><div style="margin-top:4px">${rcTag(o)}</div><div class="s"><span>排名<b>第 ${rk} 名</b><small>4 週前第 ${rk+up} 名</small></span><span>4 週漲幅<b>${pc(st.r4)}</b><small>${st.above?'13 週線上':'13 週線下'}</small></span><span>上漲檔數<b>${o.sig?`${o.sig.ups}／${o.sig.tot}`:'—'}</b><small>4 週上漲</small></span><span>量比<b>${o.sig&&o.sig.vol!=null?o.sig.vol.toFixed(2)+'×':'累積中'}</b><small>≥1.3 為有量</small></span></div><button type="button" class="grv" data-grv="${esc(g.n)}" aria-expanded="${op}"><span>月營收</span><span class="note">${rs.length?`年增 <b style="color:${ac*2>=rs.length?'var(--boil)':'#4aa3ff'}">${ac}</b>／${rs.length} 檔`:'待補'}</span><i>${op?'收起 ▲':'展開 ▼'}</i></button><div data-grb="${esc(g.n)}" ${op?'':'hidden'}></div></div></td></tr>`+m.map(row).join('')}).join('')}</tbody></table></div><p class="note" style="font-size:12px;margin:4px 0 0">族群依「持續強勢 → 轉強 → 跌深反彈 → 弱勢」排序，族群內依 4 週漲幅由強到弱。強＝站上 13 週線且 4 週上漲；弱＝跌破 13 週線且 4 週下跌；其餘為中。族群翻強時，先看排在最前面、最早站回 13 週線的個股。</p>`})();
  $('#in-grp').innerHTML=heat(r.grpS,R,k=>k,GS)+`<details style="margin-top:6px"><summary class="note" style="cursor:pointer;font-size:13px">族群成分（${R.groups.length} 組）</summary><div class="gcomp">${R.groups.map(g=>`<div><b>${esc(g.n)}</b>${g.s.map(c=>esc(R.stk[c]?.n||c)).join('、')}</div>`).join('')}</div></details><h3 style="margin:14px 0 4px;font-size:15px">族群內個股強弱</h3>`+gIn}
}
// ===== 基本面卡 =====
// 全市場財報與月營收（tools/fund.py → kpack/F-NN）：權值 50 以外的股票點開基本面卡時才讀；FX[代號]={fq,rv,k}
const FX={},rvOf=c=>(S.rv&&S.rv[c])||(FX[c]&&FX[c].rv),FQSRC='公開資訊觀測站 綜合損益表、現金流量表彙總（金融業以稅前淨利代替營業利益）';
async function loadFund(code){if(!/^[1-9]\d{3}$/.test(code))return;const x={},id='F-'+String(+code%12).padStart(2,'0');
 await Promise.all([(async()=>{const D=window.__GH?await fetch('data/feed/kpack/'+id+'.json?v='+(window.FEED_UPD||'')).then(r=>r.ok?r.json():null):db?await kDoc(id):null,e=D&&D.s[code];if(!e)return;
   const cut=(a,ok)=>{let i=a.findIndex(ok),j=a.length;while(j>i&&!ok(a[j-1]))j--;return i<0?[0,0]:[i,j]},nn=v=>v!=null;
   {const[i,j]=cut(e[0].map((v,t)=>v??e[4][t]),nn),g=k=>e[k].slice(i,j);if(j-i>=4)x.fq={code,name:'',q:D.q.slice(i,j),rev:g(0),gm:g(1),om:g(2),nm:g(3),eps:g(4),op:g(5),ocf:g(6),fcf:g(0).map(()=>null),src:FQSRC,upd:D.q[j-1]}}
   {const[i,j]=cut(e[8],nn);if(j-i>=3)x.rv={code,m:D.m.slice(i,j),rev:e[7].slice(i,j),yoy:e[8].slice(i,j)}}})(),
  (async()=>{const o=await loadK(code);if(!o)return;const v=Object.keys(o.closes).sort().map(d=>num(o.closes[d])).filter(c=>c),c=v.at(-1),m=n=>v.length>=n?v.slice(-n).reduce((a,b)=>a+b,0)/n:null,m65=m(65),m240=m(240);
   x.k={c,r13:v.length>65?(c/v.at(-66)-1)*100:null,above13:m65?c>=m65:null,d240:m240?(c/m240-1)*100:null}})()].map(p=>p.catch(e=>console.error('fund',code,e))));
 if(x.fq||x.rv||x.k)FX[code]=x}
function fundData(code){
 const q=(S.fq&&S.fq[code])||(FX[code]&&FX[code].fq),rx=rvOf(code),f=(S.f&&S.f[code])||(rx?{revYoY:rx.yoy.at(-1),revYm:rx.m.at(-1)}:{}),li=((S.s50&&S.s50.list)||[]).find(x=>x.code===code),R=S.rot,stk=R&&R.stk&&R.stk[code];
 const kx=FX[code]&&FX[code].k,name=(q&&q.name)||(li&&li.name)||(stk&&stk.n)||nameOf(code)||code;
 const sum=(a,i,j)=>{const v=a.slice(i,j).filter(x=>x!=null);return v.length===j-i?v.reduce((s,x)=>s+x,0):null};
 const o={code,name,q,f,li,stk};
 if(q&&q.q&&q.q.length>=4){const n=q.q.length;o.n=n;
  o.op4=sum(q.op||[],n-4,n);o.opP4=sum(q.op||[],n-8,n-4);o.fcf4=sum(q.fcf||[],n-4,n);o.eps4=sum(q.eps||[],n-4,n);o.ni4=sum((q.nm||[]).map((v,i)=>v!=null&&q.rev&&q.rev[i]!=null?v*q.rev[i]/100:null),n-4,n);o.prof=o.eps4??o.ni4??0;o.fin=q.src===FQSRC&&(q.gm||[]).every(v=>v==null);o.ocf4=o.fin?null:sum(q.ocf||[],n-4,n);
  o.opYoY=q.op&&q.op[n-1]!=null&&q.op[n-5]>0?(q.op[n-1]/q.op[n-5]-1)*100:null;
  o.revYoY=q.rev&&q.rev[n-1]!=null&&q.rev[n-5]?(q.rev[n-1]/q.rev[n-5]-1)*100:null;
  const av=a=>{const v=(a||[]).slice(-9,-1).filter(x=>x!=null);return v.length?v.reduce((s,x)=>s+x,0)/v.length:null};
  o.gmAvg=av(q.gm);o.omAvg=av(q.om);o.gm=q.gm&&q.gm[n-1];o.om=q.om&&q.om[n-1];
  o.omN=(q.om||[]).filter(x=>x!=null).length;o.omPos=o.omN>0&&(q.om||[]).slice(-12).every(x=>x==null||x>0);o.omMin=Math.min(...(q.om||[]).filter(x=>x!=null))}
 // 價格位階
 if(li){const r=w50row(li,0);o.z=r.z;o.zt=r.z==null?null:ZONES[r.z][0];o.d240=r.d('m240');o.d480=r.d('m480');o.price=r.c;o.weak=r.z===0||r.z===1}
 else if(stk){const s=wStat(stk.c);o.price=s.c;o.r13=s.r13;o.above13=s.above;o.weak=s.above===false&&(s.r13??0)<-15}
 else if(kx){o.price=kx.c;o.r13=kx.r13;o.above13=kx.above13;o.d240=kx.d240;o.weak=kx.above13===false&&(kx.r13??0)<-15}
 if(kx&&o.d240==null)o.d240=kx.d240;
 return o}
function fundVerdict(o){
 if(!o.q||o.n==null)return ['待確認','var(--mut)','查不到這檔的季度財報（剛上市或非一般公司）。'];
 const opUp=o.op4!=null&&o.opP4!=null&&o.op4>o.opP4,prof=(o.prof??0)>0,cf4=o.fcf4??o.ocf4,fcf=cf4!=null?cf4>0:null;
 if(prof&&o.opP4==null)return ['待確認','var(--mut)','近四季有獲利，但財報不足兩年，無法比較營業利益是否成長。'];
 if(!prof||(!opUp&&fcf===false))return ['合理重估風險','var(--boil)','獲利或本業轉弱、現金流也為負：股價下跌可能是基本面重估，不是情緒錯殺。'];
 if(opUp&&o.fin)return [o.weak?'獲利成長、股價偏弱':'獲利成長・非錯殺區','var(--cold)','近四季獲利比前四季好'+(o.weak?'，股價卻落在弱勢區，可列入觀察':'，股價也沒有落在弱勢區')+'。金融業的現金流是存放款進出，不適合拿來判斷，所以不列入。'];
 if(opUp&&fcf===false)return ['獲利成長、現金流為負','var(--hot)','本業賺錢在成長，但錢卡在存貨或應收帳款；景氣反轉時這是危險訊號，要觀察下一季現金流是否轉正。'+(o.weak?'股價已在弱勢區，可列觀察但先不重押。':'')];
 if(opUp&&o.weak)return ['情緒錯殺候選','var(--cold)','基本面（營業利益成長、現金流為正）仍在，股價卻落在弱勢區：符合「跌的是情緒、不是基本面」，可列入左側分批觀察。'];
 if(opUp)return ['基本面正常・非錯殺區','var(--cold)','基本面健康，但股價沒有被拖下水，現在不是左側撿便宜的位置。'];
 return ['待確認','var(--hot)','營業利益沒有成長，需看下一季是否回穩。']}
function fundChart(q){const n=q.q.length,nar=innerWidth<600,W=nar?380:680,H=nar?190:200,PL=34,PR=8,PT=10,PB=24,x=i=>PL+(W-PL-PR)*i/Math.max(1,n-1);
 const vals=[...(q.gm||[]),...(q.om||[])].filter(v=>v!=null),hi=Math.ceil(Math.max(...vals,10)/10)*10,lo=Math.min(0,Math.floor(Math.min(...vals)/10)*10),y=v=>PT+(H-PT-PB)*(1-(v-lo)/((hi-lo)||1));
 const line=(a,c)=>{let s='',p=false;a.forEach((v,i)=>{if(v==null){p=false;return}s+=(p?'L':'M')+x(i).toFixed(1)+' '+y(v).toFixed(1);p=true});return `<path d="${s}" fill="none" stroke="${c}" stroke-width="2"/>`+a.map((v,i)=>v==null?'':`<circle cx="${x(i)}" cy="${y(v)}" r="${i===n-1?4:2.5}" fill="${c}"/>`).join('')};
 const avg=(a,c,t)=>{const v=a.slice(-9,-1).filter(z=>z!=null);if(!v.length)return '';const m=v.reduce((s,z)=>s+z,0)/v.length;return `<line x1="${PL}" x2="${W-PR}" y1="${y(m)}" y2="${y(m)}" stroke="${c}" stroke-dasharray="5 4" opacity=".7"/><text x="${PL+4}" y="${y(m)-4}" font-size="11" fill="${c}">${t} ${m.toFixed(1)}%</text>`};
 const grid=[lo,(lo+hi)/2,hi].map(t=>`<line x1="${PL}" x2="${W-PR}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${PL-4}" y="${y(t)+4}" font-size="11" text-anchor="end" fill="var(--mut)">${t}%</text>`).join('');
 const lab=q.q.map((t,i)=>i%(nar?3:2)===0||i===n-1?`<text x="${x(i)}" y="${H-6}" font-size="11" text-anchor="middle" fill="var(--mut)">${t.slice(2)}</text>`:'').join('');
 return `<svg viewBox="0 0 ${W} ${H}"${hxAttr(q.q.map((t,i)=>x(i)),q.q.map((t,i)=>`${t}
毛利率 ${q.gm&&q.gm[i]!=null?q.gm[i]+"%":"—"}
營益率 ${q.om&&q.om[i]!=null?q.om[i]+"%":"—"}`),PT,H-PB)} style="width:100%;height:auto;display:block">${grid}${avg(q.gm||[],'#f4c542','毛利率基準')}${avg(q.om||[],'#4fc1c6','營益率基準')}${line(q.gm||[],'#f4c542')}${line(q.om||[],'#4fc1c6')}${lab}</svg><div class="note" style="font-size:12px;display:flex;gap:12px;flex-wrap:wrap"><span style="color:#f4c542">● 毛利率</span><span style="color:#4fc1c6">● 營業利益率</span><span>虛線＝前 8 季平均（歷史基準點）</span></div>`}
const kx_=c=>FX[c]&&FX[c].k;
async function openFund(code){code=cleanCode(code);const show=(t,b)=>{$('#f-title').textContent=t;$('#f-body').innerHTML='<p class="note" style="padding:12px 0">'+esc(b)+'</p>';if(!$('#fdlg').open)$('#fdlg').showModal()},nm=nameOf(code)||'';
 if(/^00/.test(code))return show(`${nm} ${code}・基本面卡`,'ETF 是一籃子股票，沒有單一公司的財報和月營收，所以沒有基本面卡。可以點 K 看走勢。');
 if(!FX[code]&&!(S.fq&&S.fq[code]&&S.rv&&S.rv[code])){const t=`${nm} ${code}・讀取中…`;show(t,'讀取財報與月營收…');await loadFund(code);if(!$('#fdlg').open||$('#f-title').textContent!==t)return}
 drawFund(code)}
function drawFund(code){const o=fundData(code),q=o.q,f=o.f,[vt,vc,vs]=fundVerdict(o),pc=v=>v==null?'—':(v>=0?'+':'')+v.toFixed(1)+'%',yi=v=>v==null?'—':(v>=0?'':'')+fmt(v,1)+' 億';
 const L=(st,t,d)=>{const c={ok:['☑','var(--cold)'],warn:['◐','var(--hot)'],bad:['☒','var(--boil)'],na:['☐','var(--mut)']}[st];return `<div style="display:flex;gap:8px;margin:6px 0"><b style="color:${c[1]};min-width:1.2em">${c[0]}</b><div><b>${t}</b><div class="note" style="font-size:13px">${d}</div></div></div>`};
 const n=o.n,lastQ=q?q.q.at(-1):'';
 const profit=!q?L('na','獲利面：現在賺不賺錢','尚無季度資料'):L((o.prof??0)>0?(o.om!=null&&o.omAvg!=null&&o.om<o.omAvg*0.7?'warn':'ok'):'bad','獲利面：現在賺不賺錢',`近四季 EPS ${o.eps4!=null?fmt(o.eps4,2):'—'} 元（${lastQ} 單季 ${q.eps?fmt(q.eps.at(-1),2):'—'} 元）・${lastQ} 毛利率 ${o.gm!=null?o.gm.toFixed(1)+'%':'—'}（基準 ${o.gmAvg!=null?o.gmAvg.toFixed(1)+'%':'—'}）、營益率 ${o.om!=null?o.om.toFixed(1)+'%':'—'}（基準 ${o.omAvg!=null?o.omAvg.toFixed(1)+'%':'—'}）、淨利率 ${q.nm&&q.nm.at(-1)!=null?q.nm.at(-1).toFixed(1)+'%':'—'}`);
 const io=insInfo(f,o.z),insTxt=io?`・公司派：${io.tag?io.tag[0]+'（'+io.tag[2]+'）':'董監持股無明顯變化'}${io.I&&io.I.pledge!=null?`・董監質押 ${io.I.pledge}%`:''}`:'';
 const cash=q&&o.fcf4==null&&o.ocf4!=null?L(o.ocf4>0?'ok':((q.ocf.at(-1)??0)>0?'warn':'bad'),'資金面：撐不撐得過去',`近四季營業現金流 ${yi(o.ocf4)}（${lastQ} 單季 ${yi(q.ocf.at(-1))}）・未扣資本支出${insTxt}`):!q||o.fcf4==null?L('na','資金面：撐不撐得過去',(o.fin?'金融業的現金流是存放款進出，不適用這項檢查':'自由現金流資料待補')+insTxt):L(o.fcf4>0?'ok':(q.fcf.at(-1)>0?'warn':'bad'),'資金面：撐不撐得過去',`近四季自由現金流 ${yi(o.fcf4)}（${lastQ} 單季 ${yi(q.fcf.at(-1))}）・營業現金流 ${lastQ} ${yi(q.ocf?q.ocf.at(-1):null)}${insTxt}`);
 const grow=L(o.opYoY!=null||f.revYoY!=null?((o.opYoY??0)>0||(num(f.revYoY)??0)>0?'ok':'bad'):'na','成長面：未來會不會更好',`${o.revYoY!=null?`${lastQ} 營收年增 ${pc(o.revYoY)}・`:''}${o.opYoY!=null?`營業利益年增 ${pc(o.opYoY)}・`:''}${f.revYoY!=null?`最新月營收（${esc(f.revYm||'')}）年增 ${pc(num(f.revYoY))}`:''}${q&&q.grow?'・'+esc(q.grow):''}`.replace(/・$/,'')||'資料待補');
 const moat=!q||!o.omN?L('na','結構面：護城河在不在','資料待補'):L(o.omPos?(o.omMin>=10?'ok':'warn'):'bad','結構面：護城河在不在',`近 ${Math.min(12,n)} 季營益率${o.omPos?'都為正':'曾經轉負'}（最低 ${o.omMin.toFixed(1)}%）${q.moat?'・'+esc(q.moat):''}`);
 const c1=!q||o.op4==null||o.opP4==null?L('na','① 營業利益是否持續成長？','資料待補'):L(o.op4>o.opP4?'ok':'bad','① 營業利益是否持續成長？',`近四季合計 ${yi(o.op4)}，前四季 ${yi(o.opP4)}（${o.opP4>0?pc((o.op4/o.opP4-1)*100):o.op4>0?'由虧轉盈':o.op4>o.opP4?'虧損縮小':'虧損擴大'}）`);
 const c2=!q||o.fcf4==null?L('na','② 自由現金流是否為正？',o.fin?'金融業不適用':'資料待補'):L(o.fcf4>0?'ok':'bad','② 自由現金流是否為正？',o.fcf4>0?`近四季 ${yi(o.fcf4)}，為正`:`近四季 ${yi(o.fcf4)}：帳面有獲利但現金流為負，錢卡在應收帳款或存貨`);
 const cO=q&&o.fcf4==null&&o.ocf4!=null?L(o.ocf4>0?'ok':'bad','② 營業現金流是否為正？',`近四季 ${yi(o.ocf4)}${o.ocf4>0?'，為正':'：本業沒有收進現金，錢可能卡在應收帳款或存貨'}（彙總財報沒有資本支出，無法算自由現金流）`):c2;
 const pos=o.zt?`水溫 <b>${o.zt}</b>・距年線 ${pc(o.d240)}・距 2 年線 ${pc(o.d480)}`:kx_(code)&&o.r13!=null?`距年線 ${pc(o.d240)}・近 13 週 ${pc(o.r13)}・${o.above13?'站上':'跌破'} 13 週線`:o.r13!=null?`週線：13 週 ${pc(o.r13)}・${o.above13?'站上':'跌破'} 13 週線`:'無價格資料';
 $('#f-title').textContent=`${o.name} ${code}・基本面卡`;
 $('#f-body').innerHTML=`<div class="al" style="border-color:${vc}"><b style="color:${vc}">${vt}</b>　${vs}<div class="note" style="font-size:12px;margin-top:4px">價格位階：${pos}${o.price?`・收盤 ${fmt(o.price,o.price<100?2:0)}`:''}</div></div>
 <h3 style="font-size:15px;margin:12px 0 2px">存活率＝獲利面＋資金面</h3>${profit}${cash}
 <h3 style="font-size:15px;margin:12px 0 2px">成長率＝成長面＋結構面</h3>${grow}${rvOf(code)?`<div style="margin:4px 0 8px">${revChart(code,true)}</div>`:''}${moat}
 <h3 style="font-size:15px;margin:12px 0 2px">歷史基準點</h3>${q?fundChart(q)+(q.note?`<p class="note" style="font-size:13px;margin:4px 0 0">${esc(q.note)}</p>`:''):'<p class="note">季度三率歷史待補。</p>'}
 <h3 style="font-size:15px;margin:12px 0 2px">「跌很多」不等於「便宜」</h3>${c1}${cO}${fiveHtml(code)}
 <p class="note" style="font-size:12px;margin-top:8px">邏輯：股價大跌分兩種——基本面真的出問題（合理重估），或市場恐慌拖著好公司一起跌（情緒錯殺）。三率與 EPS 是落後指標，但用來確認「正常環境下的獲利水準」仍然有用。${q?`資料：${esc(q.src||'')}；更新 ${esc(q.upd||'')}；單位：億元。`:''}</p>`;
 if(!$('#fdlg').open)$('#fdlg').showModal()}
document.addEventListener('click',e=>{const b=e.target.closest('[data-fund]');if(b){e.preventDefault();openFund(b.dataset.fund)}if(e.target.closest('#f-close'))$('#fdlg').close();if(e.target.closest('#f-go')){const v=($('#f-code').value||'').trim();if(v)openFund(v)}});

// ===== 庫藏股 K 線 =====
function bbEvents(code){const k=S.bk&&S.bk[code],f=(S.f&&S.f[code])||{},ev=[...((k&&k.bbh)||[])];
 if(f.bb&&f.bb.start&&!ev.some(e=>e.start===f.bb.start)){const b=f.bb;ev.push({start:b.start,end:b.end,qty:num(b.qty),bought:b.pct!=null&&num(b.qty)?Math.round(num(b.qty)*num(b.pct)/100):null,pct:num(b.pct),avg:num(b.avg),lo:num(b.lo),hi:num(b.hi),status:b.status,cur:true})}
 return ev.sort((a,b)=>a.start<b.start?-1:1)}
function openBB(code){const k=S.bk&&S.bk[code];if(!k||!k.ohlcW){alert('這檔的週 K 資料還沒建立，排程會陸續補上。');return}
 const sym='BK'+code,ds=Object.keys(k.ohlcW).sort(),cl={},oh={};ds.forEach(d=>{const r=k.ohlcW[d];oh[d]=r;cl[d]=r[3]});
 S.px[sym]={sym,name:k.name,closes:cl,ohlc:oh};KSYM=sym;KNM=(k.name||code)+' '+code+'・庫藏股（週K）';KMODE='d';openK()}
function bbLabel(e){const ym=e.start.slice(0,7).replace('-','.'),L=[ym];
 if(e.cur&&!(e.status||'').includes('完成'))L.push(`預定買回 ${e.qty??'—'} 張（${e.status||'執行中'}）`,`區間 ${e.lo??'—'}～${e.hi??'—'} 元`);
 else{L.push(`買進庫藏股 ${e.qty??'—'} 張，最終買進 ${e.bought??'—'} 張`);L.push(`執行率 ${e.pct!=null?e.pct+'%':'—'}${e.avg?`，買進均價 ${e.avg} 元`:e.note?'，'+e.note:''}`)}
 return L}
function bbSvg(B,x,y,W,PR,PT,FS){const code=KSYM.slice(2),ev=bbEvents(code);if(!ev.length)return '';
 const mon=d=>{const t=new Date(d+'T00:00:00');t.setDate(t.getDate()-((t.getDay()+6)%7));return t.toISOString().slice(0,10)};
 let out='',row=0;const lh=FS*1.25;
 ev.forEach(e=>{const s=mon(e.start),i=B.findIndex(b=>b.d>=s);if(i<0||B[0].d>s&&i===0&&B[0].d>s&&(new Date(B[0].d)-new Date(s))>14*864e5)return;
  let j=e.end?B.findIndex(b=>b.d>e.end):-1;if(j<0)j=e.end?B.length:Math.min(B.length,i+8);
  const bx=x(i)-(x(1)-x(0))/2,ex=x(Math.max(i,j-1))+(x(1)-x(0))/2;
  out+=`<rect x="${bx}" y="${PT}" width="${Math.max(2,ex-bx)}" height="${y(Math.min(...B.map(b=>b.l)))-PT}" fill="rgba(244,197,66,.10)"/>`;
  if(e.avg){out+=`<line x1="${bx}" x2="${W-PR}" y1="${y(e.avg)}" y2="${y(e.avg)}" stroke="#f4c542" stroke-dasharray="6 4" stroke-width="1.4"/><text x="${W-PR-4}" y="${y(e.avg)-4}" font-size="${FS}" text-anchor="end" fill="#f4c542" paint-order="stroke" stroke="#121d45" stroke-width="3">均價 ${e.avg}</text>`}
  const L=bbLabel(e),xx=x(i),right=xx>(W-PR)*0.55,ty=PT+lh*(1+row*4),tip=y(B[i].h)-6,ay=ty+lh*(L.length-1)+6;row=(row+1)%2;
  out+=`<line x1="${xx}" x2="${xx}" y1="${ay}" y2="${Math.max(ay+4,tip)}" stroke="#fff" stroke-width="1.6"/><path d="M${xx-5} ${tip-8} L${xx} ${tip} L${xx+5} ${tip-8}" fill="none" stroke="#fff" stroke-width="1.6"/>`;
  out+=L.map((t,k)=>`<text x="${right?xx-4:xx+4}" y="${ty+lh*k}" font-size="${k?FS*0.92:FS}" font-weight="${k?400:700}" text-anchor="${right?'end':'start'}" fill="#fff" paint-order="stroke" stroke="#121d45" stroke-width="4">${esc(t)}</text>`).join('')});
 return out}
function kNoteBB(){const code=KSYM.slice(2),ev=bbEvents(code),k=S.bk[code]||{},last=KB.v.at(-1),pc=v=>v==null?'—':(v>=0?'+':'')+v.toFixed(1)+'%';
 const rows=ev.map(e=>`<tr><td>${esc(e.start.slice(0,7))}</td><td>${e.qty??'—'}</td><td>${e.bought??'—'}</td><td>${e.pct!=null?e.pct+'%':'—'}</td><td>${e.avg??'—'}</td><td>${e.avg&&last?pc((last/e.avg-1)*100):'—'}</td><td>${esc(e.status||'')}</td></tr>`).join('');
 return `<div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-top:4px"><span style="color:#ff5a5f">■ 漲</span><span style="color:#2ecc71">■ 跌</span><span style="color:#f4c542">┅ 庫藏股買進均價</span><span style="background:rgba(244,197,66,.25);padding:0 6px">&nbsp;</span> 買回期間</div>
 <div class="scroll" style="margin-top:8px"><table style="font-size:13px;width:100%"><thead><tr><th>開始</th><th>預定（張）</th><th>買進（張）</th><th>執行率</th><th>買進均價</th><th>現價 vs 均價</th><th>狀態</th></tr></thead><tbody>${rows||'<tr><td colspan="7" class="note">尚無紀錄</td></tr>'}</tbody></table></div>
 ${k.note?`<p class="note" style="margin:6px 0 0">${esc(k.note)}</p>`:''}
 <p class="note" style="margin:6px 0 0">重點：公司實施庫藏股代表認為股價被低估、而且有閒置現金，多半是財務健康的訊號；更有力的是<b>執行率</b>（真的買足）與<b>買進均價</b>（公司願意出手的價位）。現價接近或低於過去買進均價，代表回到公司自己認定的價值區。資料：${esc(k.src||'')}。</p>`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-bb]');if(b){e.preventDefault();openBB(b.dataset.bb)}});

// ===== 月營收 =====
function rvStat(code){const r=rvOf(code);if(!r||!r.m||!r.m.length)return null;const y=r.yoy,n=y.length,last=y[n-1],a3=y.slice(-3).reduce((s,v)=>s+v,0)/Math.min(3,n);let run=0;for(let i=n-1;i>=0&&y[i]>0;i--)run++;
 const p3=n>=6?y.slice(-6,-3).reduce((s,v)=>s+v,0)/3:null,hi=Math.max(...r.rev),isHi=r.rev[n-1]>=hi;
 const st=a3>0&&last>0?(p3!=null&&a3>p3+5?['加速成長','var(--boil)']:['年增','var(--hot)']):a3>0?['年增放緩','var(--hot)']:last>0?['回溫','var(--cold)']:['衰退','#4aa3ff'];
 return {r,m:r.m[n-1],last,a3,run,isHi,st}}
function revChart(code,big){const r=rvOf(code),n=r.m.length,nar=innerWidth<600,W=big?(nar?380:700):300,H=big?(nar?220:240):70,PL=big?40:2,PR=big?44:2,PT=big?10:4,PB=big?24:4,bw=(W-PL-PR)/n,x=i=>PL+bw*(i+.5);
 const rmax=Math.max(...r.rev)*1.1,ymin=Math.min(-20,Math.floor(Math.min(...r.yoy)/20)*20),ymax=Math.max(40,Math.ceil(Math.max(...r.yoy)/20)*20),yr=v=>PT+(H-PT-PB)*(1-v/rmax),yy=v=>PT+(H-PT-PB)*(1-(v-ymin)/(ymax-ymin));
 const bars=r.rev.map((v,i)=>`<rect x="${x(i)-bw*.36}" y="${yr(v)}" width="${Math.max(1,bw*.72)}" height="${Math.max(0,yr(0)-yr(v))}" fill="${i===n-1?'#ffb347':'#f4a93c'}" opacity="${big?.9:.8}"/>`).join('');
 let d='';r.yoy.forEach((v,i)=>{d+=(i?'L':'M')+x(i).toFixed(1)+' '+yy(v).toFixed(1)});
 if(!big)return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block">${bars}<line x1="0" x2="${W}" y1="${yy(0)}" y2="${yy(0)}" stroke="var(--line)"/><path d="${d}" fill="none" stroke="#ff5a5f" stroke-width="1.6"/></svg>`;
 const tk=[];for(let v=ymin;v<=ymax;v+=(ymax-ymin)>800?Math.ceil((ymax-ymin)/600)*100:(ymax-ymin)>200?100:(ymax-ymin)>100?40:20)tk.push(v);
 const lab=r.m.map((m,i)=>i%(nar?6:3)===0||i===n-1?`<text x="${x(i)}" y="${H-6}" font-size="11" text-anchor="middle" fill="var(--mut)">${m.slice(2).replace('-','/')}</text>`:'').join('');
 const dots=r.yoy.map((v,i)=>`<circle cx="${x(i)}" cy="${yy(v)}" r="${i===n-1?3.5:2.2}" fill="#ff5a5f"/>`).join('');
 return `<svg viewBox="0 0 ${W} ${H}"${hxAttr(r.m.map((m,i)=>x(i)),r.m.map((m,i)=>`${m}
營收 ${fmt(r.rev[i],r.rev[i]<20?2:1)} 億
年增 ${r.yoy[i]==null?"—":r.yoy[i]+"%"}`),PT,H-PB)} style="width:100%;height:auto;display:block">${tk.map(v=>`<line x1="${PL}" x2="${W-PR}" y1="${yy(v)}" y2="${yy(v)}" stroke="var(--line)" ${v===0?'stroke-width="1.6"':'stroke-dasharray="2 4"'}/><text x="${PL-4}" y="${yy(v)+4}" font-size="11" text-anchor="end" fill="#ff8a80">${v}%</text>`).join('')}${[0,.5,1].map(t=>`<text x="${W-PR+4}" y="${yr(rmax*t/1.1)+4}" font-size="11" fill="#f4a93c">${fmt(rmax*t/1.1,rmax<20?1:0)}</text>`).join('')}${bars}<path d="${d}" fill="none" stroke="#ff5a5f" stroke-width="2"/>${dots}${lab}</svg><div class="note" style="font-size:12px;display:flex;gap:12px;flex-wrap:wrap"><span style="color:#f4a93c">■ 單月營收（億元，右軸）</span><span style="color:#ff5a5f">● 單月年增率（左軸）</span></div>`}
function openRev(code){const s=rvStat(code);if(!s){alert('這檔的月營收資料還沒建立，排程會陸續補上。');return}const r=s.r,pc=v=>(v>=0?'+':'')+v.toFixed(1)+'%';
 const msg=s.a3>0&&s.last>0?'月營收仍維持年增：如果股價正在跟著大盤下跌，這是「市場情緒在跌、基本面還沒壞」的訊號。':s.a3<=0&&s.last>0?'最新一個月轉為年增，但近 3 個月平均仍為負，先看是否連續回溫。':'月營收年減：股價下跌可能反映基本面轉弱，不能只因為跌很多就當成便宜。';
 $('#f-title').textContent=`${r.name||code} ${code}・月營收`;
 $('#f-body').innerHTML=`<div class="al" style="border-color:${s.st[1]}"><b style="color:${s.st[1]}">${s.st[0]}</b>　${msg}<div class="note" style="font-size:12px;margin-top:4px">${esc(s.m)} 營收 ${fmt(r.rev.at(-1),r.rev.at(-1)<10?2:1)} 億・年增 ${pc(s.last)}・近 3 月平均年增 ${pc(s.a3)}・連續年增 ${s.run} 個月${s.isHi?'・<b>創近 3 年新高</b>':''}</div></div>${revChart(code,true)}<p class="note" style="font-size:12px;margin-top:8px">成長面（營收、訂單、資本支出、法說會展望）是領先指標，但要分辨真假——單月可能因認列時點跳動，看「連續幾個月」與「近 3 月平均」比較可靠。資料：${esc(r.src||'')}；更新 ${esc(r.upd||'')}。<a href="#" data-fund="${code}">看基本面卡</a></p>`;
 if(!$('#fdlg').open)$('#fdlg').showModal()}
function revRows(list){const pc=v=>(v>=0?'+':'')+v.toFixed(1)+'%';const have=list.filter(x=>rvStat(x.code)),miss=list.filter(x=>!rvStat(x.code));
 const rows=have.map(x=>({x,s:rvStat(x.code)})).sort((a,b)=>b.s.a3-a.s.a3);
 return `${rows.length?`<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px">${rows.map(({x,s})=>`<button type="button" data-rev="${x.code}" style="text-align:left;background:var(--bg3);border:1px solid var(--line);border-radius:8px;padding:8px;min-height:auto;display:block;width:100%;color:var(--ink)"><div style="display:flex;justify-content:space-between;gap:6px"><b>${esc(x.name||s.r.name||x.code)} <small class="note">${x.code}</small> <span class="kmini" role="button" tabindex="0" data-sk="${x.code}" data-skn="${esc(x.name||s.r.name||x.code)}">K</span>${rsBadge(x.code)}</b><b style="color:${s.st[1]};font-size:12px;white-space:nowrap">${s.st[0]}</b></div>${revChart(x.code,false)}<div class="rvs"><span>${+s.m.slice(5)} 月年增<b style="color:${s.last>=0?'var(--boil)':'#4aa3ff'}">${pc(s.last)}</b></span><span>近 3 月平均<b>${pc(s.a3)}</b></span><span>連續年增<b>${s.run} 個月${s.isHi?'<small style="color:var(--warm)"> 新高</small>':''}</b></span></div></button>`).join('')}</div>`:''}${miss.length?`<p class="note" style="font-size:12px;margin:6px 0 0">月營收待補（排程每晚補 10 檔）：${miss.map(x=>esc(x.name||x.code)).join('、')}</p>`:''}`}
function gsigHtml(GS,R){const pc=v=>v==null?'—':(v>=0?'+':'')+v.toFixed(1)+'%';const E=Object.entries(GS).filter(([k])=>k!=='__mk4'),hot=E.filter(([,x])=>x.hot),up=E.filter(([,x])=>x.allUp&&!x.hot),haveVol=E.some(([,x])=>x.vol!=null);
 const lagAll=hot.flatMap(([n,x])=>x.lag.map(l=>({...l,g:n})));
 const li=([n,x])=>`<li><b>${esc(n)}</b> <span class="note">4 週 ${pc(x.gr4)}・上漲 ${x.ups}／${x.tot} 檔・量比 ${x.vol!=null?x.vol.toFixed(2)+'×':'累積中'}</span></li>`;
 return `<div class="al" style="border-color:var(--boil)"><b>訊號一：整個族群都在漲、且有量</b>　代表不是個股行情，資金集中的「族群性」往往對應中期以上的漲幅，優先度最高。
 <ul style="margin:6px 0 0;padding-left:1.2em">${hot.length?hot.map(li).join(''):`<li class="note">目前沒有族群同時符合「在漲＋有量」${haveVol?'':'（週成交量資料回補中，補齊前無法判斷有量）'}。</li>`}</ul>
</div>
 <div class="al" style="border-color:var(--hot);margin-top:8px"><b>訊號二：同業中這間公司漲幅落後</b>　只看訊號一（在漲＋有量）的族群。族群走強時，落後股可能是<b style="color:var(--boil)">補漲機會</b>（暫時性原因、資金尚未注意），也可能是<b style="color:#4aa3ff">地雷股</b>（客戶流失、毛利下滑、管理層異動）。用月營收與基本面卡分辨。
 ${lagAll.length?`<div class="scroll"><table style="font-size:13px;width:100%;margin-top:6px"><thead><tr><th>族群</th><th>股票</th><th>4 週</th><th>落後族群</th><th>判讀</th></tr></thead><tbody>${lagAll.map(l=>{const [t,c,d]=lagJudge(l.code);return `<tr><td>${esc(l.g)}</td><td><a href="#" data-fund="${l.code}">${esc(l.n)}</a><small class="note"> ${l.code}</small></td><td>${pc(l.r4)}</td><td>${l.gap.toFixed(1)} 點</td><td><b style="color:${c}">${t}</b><div class="note" style="font-size:12px">${esc(d)}</div></td></tr>`}).join('')}</tbody></table></div>`:`<p class="note" style="margin:6px 0 0">${hot.length?'訊號一的族群中沒有明顯落後（比族群 4 週漲幅少 10 個百分點以上）的個股。':'訊號一沒有族群時，這裡不列出。'}</p>`}</div>
 <p class="note" style="font-size:12px;margin:6px 0 0">判斷方式：族群 4 檔中至少 2 檔 4 週上漲、族群 4 週漲幅為正且<b>贏過加權</b>（加權 4 週 ${pc(GS.__mk4)}）＝齊漲；成分股「近 4 週平均週成交量 ÷ 前 13 週平均」的平均值 ≥ 1.3 倍＝有量。${haveVol?'':'週成交量資料由排程陸續回補中，補齊前「有量」暫時無法判斷。'}</p>`}
function topGroups(k){const R=S.rot;if(!R||!R.groups)return [];const grpS=R.groups.map(g=>[g.n,wIdx(g.s,R)]).filter(x=>x[1]),RC=rotClass(grpS,R,grpSignal(R));return RC.order.slice(0,k).map(n=>{const o=RC.map[n];return {g:R.groups.find(g=>g.n===n),rk:o.rk,up:o.up,o}})}
// 族群內的月營收：點「月營收」才展開，展開狀態重畫後保留
const REVO=new Set();
function grvFill(e){const R=S.rot,g=R&&R.groups.find(x=>x.n===e.dataset.grb);if(!g)return;e.hidden=false;e.innerHTML='<p class="note" style="font-size:12px;margin:8px 0">黃柱＝單月營收，紅線＝年增率。連續年增、近 3 月平均加速，才是有基本面支撐的轉強。點卡片看大圖。</p>'+revRows(g.s.map(c=>({code:c,name:R.stk[c]&&R.stk[c].n})))}
document.addEventListener('click',e=>{const b=e.target.closest('[data-grv]');if(!b)return;const n=b.dataset.grv,x=b.nextElementSibling,op=!REVO.has(n);op?REVO.add(n):REVO.delete(n);b.setAttribute('aria-expanded',op);b.querySelector('i').textContent=op?'收起 ▲':'展開 ▼';if(op)grvFill(x);else{x.hidden=true;x.innerHTML=''}});
function renderRev(){const w=$('#w50-rev');if(w){const list=((S.s50&&S.s50.list)||[]).map(x=>({code:x.code,name:x.name}));w.innerHTML=revRows(list)}
 for(const n of REVO){const e=$$('[data-grb]').find(x=>x.dataset.grb===n);if(e)grvFill(e)}}
document.addEventListener('click',e=>{const b=e.target.closest('[data-rev]');if(b&&!e.target.closest('[data-sk]')){e.preventDefault();openRev(b.dataset.rev)}});

function goldRegime(){const ch=(sym,n)=>{const a=series(sym);return a.length>n?(a.at(-1)[1]/a.at(-1-n)[1]-1)*100:null};const g=ch('GOLD',20),s=ch('SPX',20),o=ch('OIL',20),t=ch('TAIEX',20);const a=series('GOLD'),hi=a.length?Math.max(...a.slice(-250).map(x=>x[1])):null,dd=hi&&a.length?(a.at(-1)[1]/hi-1)*100:null;
 const eq=Math.min(s??0,t??0),g60=ch('GOLD',60),s60=ch('SPX',60),t60=ch('TAIEX',60),eq60=Math.min(s60??0,t60??0);let k,obs,act;
 if(g==null){k='na';obs='資料不足';act=''}
 else if(g>=5&&eq<=-5){k='panic';obs='股跌金漲：恐慌型避險，資金從股市逃向黃金';act='搭配 VIX 判斷是否進入非常態；左側開始準備資金'}
 else if(g>=5&&(o??0)>0){k='infl';obs='股市平穩、金油同漲：通膨型上漲，升息預期升溫';act='高本益比電子股估值承壓，留意美債殖利率'}
 else if(g>=5){k='up';obs='黃金走強但股市未跌：避險需求升溫的早期訊號';act='觀察股市是否跟著轉弱'}
 else if(g<=-5&&eq<=-5){k='liq';obs='股金齊跌：流動性緊縮／去槓桿，投資人賣黃金換現金補保證金，常見於恐慌的急殺段';act='是非常態的訊號，但往往接近賣壓高峰；等 VIX 回落、黃金止跌再分批'}
 else if(g<=-5&&eq>=0){k='risk';obs='金跌股漲：風險偏好回升，資金從避險資產回到股市';act='右側可以留意轉強族群'}
 else if(g<=-5){k='down';obs='黃金走弱：避險需求退潮，或美元、實質利率走高壓抑金價';act='搭配美元指數與美債殖利率一起看'}
 else if((g60??0)<=-10&&eq60<=-5){k='liq2';obs=`股金中期同步走弱（黃金 60 日 ${g60.toFixed(1)}%、股市 60 日 ${eq60.toFixed(1)}%）：避險資產也被賣，偏向去槓桿與美元強勢`;act='不是單純的恐慌避險；等黃金與股市其中一方先止跌'}else if((g60??0)>=10&&eq60<=-5){k='panic2';obs=`中期股跌金漲（黃金 60 日 +${g60.toFixed(1)}%）：資金持續轉向避險`;act='留意 VIX 與外資動向'}else{k='calm';obs='黃金短期平穩：20 日沒有明顯避險或通膨訊號';act=''}
 return {k,g,s,t,o,dd,obs,act,g60}}
// 加權在各均線之間的位置（由高到低排成階梯，間距只表示順序）
function ladder(v){const el=$('#t-lad');if(!el)return;const c=num(v.taiex),lt=last('TAIEX'),pp=lt?pos('TAIEX',lt.c):{},m2=num(v.ma2y),A=[['月線',num(pp.m20)],['季線',num(pp.m60)],['年線',num(v.ma1y)],['2 年線',m2],['5 年線',num(v.ma5y)],['10 年線',num(v.ma10y)]].filter(x=>x[1]!=null);if(c==null||A.length<3){el.innerHTML='';return}
 const L=[...A,['加權',c,1]].sort((a,b)=>b[1]-a[1]||(a[2]?-1:1)),k=L.findIndex(x=>x[2]),up=L[k-1],dn=L[k+1],n=L.length,sub=x=>x[2]?'現在':(x[1]>c?'還要漲 ':'還有 ')+Math.abs((x[1]/c-1)*100).toFixed(1)+'%';
 el.innerHTML=`<div style="margin-top:12px"><b style="font-size:15px">${up&&dn?`加權在${up[0]}之下、${dn[0]}之上`:up?'加權在所有均線之下':'加權在所有均線之上'}</b><div style="margin-top:6px">${L.map((x,i)=>`<div class="ld ${x[2]?'now':''}"><div class="q" style="width:${(100-(n-1-i)*(innerWidth<600?7:9)).toFixed(0)}%;${x[2]?'':i<k?'background:rgba(255,90,95,.2);border-left:4px solid #ff5a5f':'background:rgba(79,193,198,.18);border-left:4px solid #4fc1c6'}"><span>${x[0]} ${fmt(x[1],0)}</span><span>${sub(x)}</span></div></div>`).join('')}</div><p class="note" style="font-size:12px;margin:6px 0 0"><span style="color:#ff8f92">紅＝上方壓力</span>（要漲多少才站上）・<span style="color:var(--cold)">藍綠＝下方支撐</span>（跌多少會碰到）。階梯只表示高低順序。</p></div>`}
function zoneTable(v,z){const s=set(),c=num(v.taiex),L=num(v.ma10m),p=c&&L?(c-L)/L*100:null,g=k=>v[k]===''||v[k]==null?null:+v[k],cur=[g('dS'),g('dM'),g('dL')];
 const R=[[4,'滾水',[1,1,1],'在長均之上（遠）','右側非常態'],[3,'熱水',[0,1,1],'仍在長均之上','偏高、市場主流'],[2,'溫水',[1,1,0],'貼近長均','回溫、盤整'],[1,'冷水',[0,1,-1],'跌破長均','打底、嘗試回升'],[0,'冰水',[-1,-1,-1],'跌破長均（深）','左側非常態']];
 const ar=(x,b)=>{const t=x==null?'？':x>0?'↑':x<0?'↓':'→',col=x==null?'var(--mut)':x>0?'#3ccf91':x<0?'#ff5d5d':'#cfd6f0';return `<span style="color:${col};font-weight:${b?700:400}">${t}</span>`};
 const pt=p==null?'—':(p>0?'+':'')+p.toFixed(1)+'%';
 let h=`<div class="scroll"><table style="font-size:13px"><thead><tr><th>水溫區</th><th>短均<br><small>10日</small></th><th>中均<br><small>10週</small></th><th>長均<br><small>10月</small></th><th>價格 vs 長均</th><th>市場涵義</th></tr></thead><tbody>`;
 h+=R.map(([i,n,a,pp,m])=>`<tr style="${z===i?'outline:2px solid var(--hot);background:rgba(255,140,60,.12)':''}"><td><span class="pill" style="background:${ZONES[i][1]};color:#0b1433;white-space:nowrap">${n}</span></td>${a.map(x=>`<td style="text-align:center">${ar(x)}</td>`).join('')}<td>${pp}</td><td>${i===4||i===0?'<b style="color:var(--boil)">'+m+'</b>':m}</td></tr>`).join('');
 h+=`<tr style="border-top:2px solid var(--line)"><td style="white-space:nowrap"><b>現在</b></td>${cur.map(x=>`<td style="text-align:center">${ar(x,1)}</td>`).join('')}<td><b>${pt}</b></td><td>${z==null?'—':'<b>'+ZONES[z][0]+'區</b>'}</td></tr></tbody></table></div>`;
 if(z!=null){const row=R.find(x=>x[0]===z),nm=['短均','中均','長均'],diff=cur.map((x,k)=>x!=null&&x!==row[2][k]?`${nm[k]}${ar(x)}（典型${ar(row[2][k])}）`:'').filter(Boolean);
  let t=`判定：<b>${ZONES[z][0]}區</b>（${row[4]}）。`+(diff.length?'和典型型態不同的地方：'+diff.join('、')+'。':'三均線方向與典型型態一致。');
  if(z===1){const need=[];if(cur[0]!==-1)need.push('10 日線下彎');if(cur[1]!==-1)need.push('10 週線下彎');if(cur[2]!==-1)need.push('10 月線下彎');if(p==null||p>-s.far)need.push(`價格跌破 10 月線超過 ${s.far}%`);t+=need.length?`<br>距離冰水區（左側非常態）還差：${need.join('、')}。`:''}
  if(z===3){const need=[];if(cur[0]!==1)need.push('10 日線上揚');if(p==null||p<s.far)need.push(`價格高於 10 月線超過 ${s.far}%`);t+=need.length?`<br>距離滾水區（右側非常態）還差：${need.join('、')}。`:''}
  h+=`<p class="note" style="font-size:13px;margin:6px 0 0">${t}</p>`}
 h+=`<p class="note" style="font-size:12px;margin:4px 0 0">先看價格在長均（10 月線）之上、貼近或之下定出冷熱，再看三均線方向：三線全部上揚且遠在長均之上＝滾水（右側非常態）；三線全部下彎且深跌破長均＝冰水（左側非常態）。「遠／深」門檻 ${s.far}%、「貼近」${s.near}% 可在設定調整。</p>`;return h}
function renderTrans(v,r){if(!$('#tr-body'))return;const z=r.z,c=num(v.taiex),m1=num(v.ma1y);let ob=null;try{ob=obsStreak()}catch(e){}
 const days=ob?ob.a.slice(-5):[],nob=ob&&ob.a.length?ob.n:null,hotG=(()=>{const m={};for(const d of days)for(const it of [...d.main,...d.minor]){if(!it.g)continue;(m[it.g]=m[it.g]||new Set()).add(it.c)}return Object.entries(m).filter(([g,s])=>s.size>=2).map(([g])=>g)})();
 const s1=nob!=null&&(nob>=2||(days.length>=3&&!hotG.length));
 const rr=((S.s50&&S.s50.list)||[]).map((x,i)=>w50row(x,i+1)).filter(q=>q.c&&q.L&&q.L.m240),bp=rr.length?Math.round(rr.filter(q=>q.c<q.L.m240).length/rr.length*100):null,w20=S.w20y;let LC=null;try{LC=leadCalc()}catch(e){}const otcLead=!!(LC&&LC.top);
 const idxUp=c&&m1&&c>m1,brk=(w20??0)>=30||(bp??0)>=30||otcLead,s2=idxUp&&brk;
 const cnt=days.map(d=>d.main.length),dec=cnt.length>=3&&cnt.at(-1)<=cnt[0]&&cnt.at(-1)<=1,s3=dec||nob>=1;
 let pos,why;const cn='常態'+(z===1?'・偏冷':z===3?'・偏熱':'');
 if(z===0){pos=1;why='冰水區：左側非常態'}else if(z===4){pos=3;why='滾水區：右側非常態'}
 else if(z!=null&&z<=1&&s1){pos=0;why='下方過渡帶：盤整期無主流股，不能動作'}
 else if(z!=null&&z>=3&&(s1||s2)){pos=4;why='上方過渡帶：市場轉弱被指數撐著，不能動作'}
 else{pos=2;why=cn+(z!=null?`（${ZONES[z][0]}區）`:'')+'：水溫沒有到極端，不代表市場安全，買賣多寡看上方風險總評'+(s1||s2?'，但已出現過渡帶訊號，留意':'')}
 const seg=[['過渡帶','#f4b400',1.6],['冰水','#4a8bd6',1],['常態','#5b6386',3.6],['滾水','#c62828',1],['過渡帶','#f4b400',1.6]];
 $('#tr-tag').innerHTML=`<span class="pill" style="background:${seg[pos][1]};color:${pos===2?'#fff':'#0b1433'}">${pos===0?'下方過渡帶':pos===4?'上方過渡帶':pos===2?cn:seg[pos][0]}</span>`;
 const bar=`<div style="display:flex;border-radius:8px;overflow:hidden;margin:8px 0 2px;font-size:12px;font-weight:700">${seg.map(([t,col,w],i)=>`<div style="flex:${w};background:${col};color:${i===2?'#e8ecff':'#0b1433'};text-align:center;padding:7px 0;${i===pos?'box-shadow:inset 0 0 0 3px #fff':'opacity:.55'}">${i===pos?'▼ ':''}${i===2&&pos===2?cn:t}</div>`).join('')}</div><div class="row note" style="justify-content:space-between;font-size:11px"><span>盤整期無主流股</span><span>市場轉弱被指數撐著</span></div>`;
 const L=(ok,t,val,m)=>`<div style="display:flex;gap:8px;margin:6px 0"><b style="min-width:1.2em;color:${ok?'var(--hot)':'var(--cold)'}">${ok?'!':'✓'}</b><div><b>${t}</b> <span class="pill" style="font-size:11px;background:${ok?'var(--hot)':'var(--cold)'};color:#0b1433">${ok?'已出現':'未出現'}</span>　${val}<div class="note" style="font-size:12px">${m}</div></div></div>`;
 $('#tr-body').innerHTML=bar+`<p style="margin:8px 0 4px"><b>${why}</b></p>`+
  L(s1,'訊號一　無觀察類股',nob==null?'尚無紀錄':`${nob?`連續 ${nob} 天沒有觀察類股`:`最近記錄日（${days.at(-1).d?days.at(-1).d.slice(5).replace('-','/'):''}）有 ${cnt.at(-1)} 檔觀察類股`}・近 5 個記錄日有族群表態：${hotG.length?hotG.join('、'):'無'}`,s1?'沒有族群同步表態、沒有標的帶量走出型態，指數與個股的體感對不上':nob==null?'':(nob?'只有 1 天沒有觀察類股，還不算警訊':'有族群同步表態，沒有這個警訊')+'。出現條件：連續 2 天以上沒有觀察類股，或近 5 個記錄日沒有任何族群有 2 檔以上')+
  L(s2,'訊號二　指數與個股背離',`加權${idxUp?'在年線上':'已在年線下'}・前 50 大 ${bp==null?(w20==null?'—':w20+'%'):bp+'%'} 破年線${otcLead?'・櫃買先破長均':''}`,s2?'大盤被少數權值股撐在高檔，但中小型股一檔一檔破位、跌破該守的均線':'沒有這個警訊。出現條件：加權在年線上，但前 50 大有 30% 以上跌破年線，或櫃買先跌破長均')+
  L(s3,'訊號三　每日觀察類股警訊',cnt.length?`近 ${cnt.length} 個記錄日觀察類股數：${cnt.join('→')}`:'尚無紀錄',s3?'觀察類股數減少或沒有，每一次都不一樣，但客觀資訊上都有警訊，從每日的觀察類股中注意':cnt.length?'最近記錄日仍有觀察類股，檔數沒有縮到 1 檔以下，沒有這個警訊':'')+
  `<p class="note" style="font-size:12px;margin:6px 0 0">・<b>下方過渡帶</b>（市場偏冷時）：指數在低檔盤整，沒有族群帶頭漲。<br>・<b>上方過渡帶</b>（市場偏熱時）：指數看起來還高，但只靠少數權值股撐著。</p>`}
function riskHist(){const L=leadSeries();if(!L||L.d.length<300)return null;const key=L.d.length+L.d.at(-1)+(S.breadth?S.breadth.d.length:0)+(S.act?S.act.date+(S.act.ps?S.act.ps.s.slice(-40):''):'');if(S.__rh&&S.__rh.key===key)return S.__rh.v;
 const st=set(),d=L.d,tx=L.tx,tp=L.tp,N=d.length,pre=[0];for(let i=0;i<N;i++)pre.push(pre[i]+tx[i]);const pp=[0];for(let i=0;i<N;i++)pp.push(pp[i]+tp[i]);
 const MA=(P,i,n)=>i+1>=n?(P[i+1]-P[i+1-n])/n:null,dir=(i,n)=>{const a=MA(pre,i,n),b=i>=5?MA(pre,i-5,n):null;if(a==null||b==null)return null;const r=(a-b)/b;return r>0.001?1:r<-0.001?-1:0};
 const B={};if(S.breadth)S.breadth.d.forEach((x,i)=>{const v=S.breadth.p60[i];if(v!=null)B[x]=v});
 const from=(()=>{const t=new Date(d.at(-1)+'T12:00:00');t.setFullYear(t.getFullYear()-3);return t.toISOString().slice(0,10)})();
 const out=[];for(let i=0;i<N;i++){if(d[i]<from)continue;const c=tx[i],m200=MA(pre,i,200);if(m200==null)continue;const p=(c-m200)/m200*100,dS=dir(i,10),dM=dir(i,50),dL=dir(i,200);let z;
  if(dL===-1&&p<=-st.far&&dS!==1&&dM!==1)z=0;else if(dL===1&&dM===1&&dS===1&&p>=st.far)z=4;else if(dL===-1||p<-st.near)z=1;else if(dL===1&&p>st.near)z=3;else if(p>=st.far)z=3;else if(p<=-st.far)z=1;else z=2;
  const I=[[18,[8,28,55,80,95][z]]];const b=B[d[i]];if(b!=null)I.push([9,Math.min(100,b*1.6)]);
  const o240=MA(pp,i,240),t240=MA(pre,i,240);if(o240&&t240){const ob=tp[i]<o240,ta=c>t240;I.push([6,ob?(ta?30:20):(ta?85:45)])}
  const W=I.reduce((a,x)=>a+x[0],0),sc=Math.round(I.reduce((a,x)=>a+x[0]*x[1],0)/W);out.push({d:d[i],c,sc,z})}
 // 有每天算好的 9 項分數就用它（data/feed/act.json 的 ps）
 const P=S.act&&S.act.ps,i0=P?d.indexOf(P.from):-1;let v=out;if(i0>=0){v=[];for(let i=0;i<P.k.length&&i0+i<N;i++)v.push({d:d[i0+i],c:tx[i0+i],sc:+P.s.slice(i*2,i*2+2),k:+P.k[i]})}else{let st=null;for(const h of out){st=postureStep(st,h.sc,{buf:3,low:45});h.k=postureK(st.b,st.up,false,false)}}
 S.__rh={key,v,n9:i0>=0};return v}
// 建議姿態：規則說明在 tools/posture.py（兩邊同一套，要改就一起改）。k＝標籤、b＝級別、up＝由低往上
const PST=[['留現金','#ff5a5f','市場極弱，以現金為主，等非常態的分批時機'],['保守','#ff9f43','市場偏弱，以防守為主、保留現金'],['警戒','#f4c542','分數由高往下，降低追價與加碼'],['回溫','#4fc1c6','分數由低檔回升，可以分批試單'],['積極','#2ecc71','市場結構健康，資金可以積極運作'],['過熱','#ff7ac6','市場過熱，持股續抱，但不追價']];
const PCUT=[0,30,50,70,101];
function postureStep(st,v,P){const n=PCUT.slice(1,4).filter(c=>v>=c).length;if(!st)return {b:n,up:v<50};let {b,up}=st;if(v<=P.low)up=true;else if(v>=70)up=false;if((n>b&&v>=PCUT[b+1]+P.buf)||(n<b&&v<PCUT[b]-P.buf))b=n;return {b,up}}
function postureK(b,up,hot,cut){return b<2?b:cut?2:b===2?(up?3:2):hot?5:4}
function postureNow(sc,date){const A=S.act||{},P=A.ps||{st:[],buf:3,low:45},q=P.st.filter(x=>x[0]<date).at(-1),st=postureStep(q?{b:q[1],up:!!q[2]}:null,sc,P),hot=!!(A.lamps&&A.lamps[0]),cut=!!A.cut,k=postureK(st.b,st.up,hot,cut);return {...st,k,hot,cut,buf:P.buf,low:P.low,n:PST[k][0],c:PST[k][1]}}
function renderRiskHist(){const el=$('#rk-hist');if(!el)return;const H=riskHist();if(!H||!H.length){el.innerHTML='<p class="note">歷史資料載入中。</p>';return}
 const n9=S.__rh.n9,nm=n9?'9 項':'3 項',pv=k=>k<3?3-k:0,wk=w=>PST[3-w];
 // 警戒、保守、留現金的期間；中斷 5 天以內算同一段
 const ep=[];let cur=null,gap=0;H.forEach((h,i)=>{const p=pv(h.k);if(p>=1){if(cur&&gap<=5){cur.e=i;cur.w=Math.max(cur.w,p);if(h.sc<cur.min){cur.min=h.sc;cur.minD=h.d}if(h.c<cur.lo)cur.lo=h.c}else{cur={s:i,e:i,w:p,min:h.sc,minD:h.d,lo:h.c};ep.push(cur)}gap=0}else if(cur)gap++});
 const ev=ep.filter(e=>e.e-e.s>=2);
 // chart
 const nar=innerWidth<600,Wd=720,Ht=nar?380:170,PL=nar?44:28,PR=8,PT=8,PB=nar?34:20,FZ=nar?22:10,n=H.length,x=i=>PL+(Wd-PL-PR)*i/(n-1),y=v=>PT+(Ht-PT-PB)*(1-v/100);
 let path='';H.forEach((h,i)=>{path+=(i?'L':'M')+x(i).toFixed(1)+' '+y(h.sc).toFixed(1)});
 const runs=[];H.forEach((h,i)=>{const r=runs.at(-1);if(r&&r.k===h.k)r.e=i;else runs.push({k:h.k,s:i,e:i})});
 const bands=runs.map(r=>`<rect x="${x(r.s).toFixed(1)}" y="${PT}" width="${(x(Math.min(n-1,r.e+1))-x(r.s)).toFixed(1)}" height="${Ht-PT-PB}" fill="${PST[r.k][1]}" opacity=".26"/>`).join('');
 const yrs=[];H.forEach((h,i)=>{if(i>0&&h.d.slice(0,4)!==H[i-1].d.slice(0,4))yrs.push([i,h.d.slice(0,4)])});
 const chart=`<svg viewBox="0 0 ${Wd} ${Ht}"${hxAttr(H.map((h,i)=>x(i)),H.map(h=>`${h.d}
歷史分數 ${h.sc}・${PST[h.k][0]}
加權 ${fmt(h.c,0)}`),PT,Ht-PB)} style="width:100%;height:auto;display:block">${bands}${[30,50,70].map(v=>`<line x1="${PL}" x2="${Wd-PR}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,.18)" stroke-dasharray="3 3"/><text x="2" y="${y(v)+6}" font-size="${FZ}" fill="#8a93b8">${v}</text>`).join('')}<path d="${path}" fill="none" stroke="#e8ecff" stroke-width="${nar?2.4:1.4}"/>${yrs.map(([i,t])=>`<text x="${x(i)+2}" y="${Ht-6}" font-size="${FZ}" fill="#8a93b8">${t}</text>`).join('')}<circle cx="${x(n-1)}" cy="${y(H.at(-1).sc)}" r="4" fill="${PST[H.at(-1).k][1]}"/></svg>`;
 let cmp='';try{const x=riskCalc(),q=x.score,h=H.at(-1);if(q!=null)cmp=`<p class="note" style="margin:0 0 6px">今天的正式分數（10 項）<b>${q}・${postureNow(q,x.v.date||'').n}</b>，歷史分數（${nm}）<b>${h.sc}・${PST[h.k][0]}</b>。操作以正式分數為準；歷史分數只用來跟過去比較。</p>`}catch(e){}
 const pc=(a,b)=>((a/b-1)*100).toFixed(1)+'%',fd=d=>d.slice(2).replace(/-/g,'/');
 const rows=ev.slice().reverse().map(e=>{const a=H[e.s],b=H[e.e],aft=H[Math.min(H.length-1,e.e+60)],ongoing=e.e===H.length-1||H.length-1-e.e<=5;return `<tr><td><span class="pill" style="background:${wk(e.w)[1]};color:#0b1433;white-space:nowrap">${wk(e.w)[0]}</span></td><td style="white-space:nowrap">${fd(a.d)}<div class="note" style="font-size:12px">～${ongoing?'持續中':fd(b.d)}</div></td><td>${e.e-e.s+1}</td><td>${e.min}<div class="note" style="font-size:12px">${fd(e.minD)}</div></td><td class="bad">${pc(e.lo,a.c)}</td><td class="${ongoing?'':aft.c>=b.c?'good':'bad'}">${ongoing?'—':pc(aft.c,b.c)}</td></tr>`}).join('');
 el.innerHTML=cmp+chart+`<div class="row" style="gap:4px 12px;font-size:12px;margin:4px 0 4px">${PST.map(q=>`<span style="white-space:nowrap"><i style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${q[1]};margin-right:4px"></i>${q[0]}</span>`).join('')}</div><p class="note" style="font-size:12px;margin:0 0 8px">白線為每日歷史分數，底色是當天的建議。下表列出「警戒、保守、留現金」的期間，標籤取期間最差的級別。</p><div class="scroll"><table style="font-size:13px"><thead><tr><th>最差</th><th>期間</th><th>天數</th><th>最低分</th><th>期間加權最大跌幅</th><th>結束後 3 個月</th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="note">近 3 年沒有</td></tr>'}</tbody></table></div><p class="note" style="font-size:12px;margin:6px 0 0">${n9?'歷史分數用 10 項中的 9 項重算，只少「觀察類股」（沒有足夠歷史）；當天的融資維持率、過熱與減碼狀態也算在內。':'歷史分數只用水溫、市場廣度、櫃買領先三項重算，不含過熱與減碼狀態。'}因此可能和上方的正式分數差幾分。不到 3 天的短暫跌入不列。</p>`}
function riskCalc(){const v=merged().v,r=evaluate(v),s=set(),n=k=>num(v[k]);const I=[];
 const add=(nm,w,sc,val,note)=>{if(sc==null||isNaN(sc))I.push({nm,w,sc:null,val:'無資料',note});else I.push({nm,w,sc:Math.max(0,Math.min(100,Math.round(sc))),val,note})};
 add('水溫（大盤位置）',18,r.z==null?null:[8,28,55,80,95][r.z],r.z==null?'—':ZONES[r.z][0]+'區','冰水最低、滾水最高');
 add('五層儀表板',14,r.n==null?null:100-r.n*20,`亮 ${r.n} 層`,'亮越多層代表非常態越深');
 {const m=n('maint');add('融資維持率',10,m==null?null:m>=166?95:m>=150?70:m>=140?45:m>=130?25:10,m==null?'—':fmt(m,1)+'%',m==null?'':mmState(m,v.date)+cfT(v,'maint'))}
 {const x=n('vix');add('美國 VIX',10,x==null?null:x<15?95:x<20?80:x<30?55:x<40?28:10,x==null?'—':fmt(x,1),x==null?'':x<20?'情緒平穩':x<30?'不安':x<40?'恐慌':'極端恐慌')}
 {const lv=S.usLv||[];add('美股四大指數',10,lv.length?100-lv.filter(q=>q.q).length/lv.length*75-lv.filter(q=>q.y).length/lv.length*25:null,lv.length?`${lv.filter(q=>q.q).length}/${lv.length} 跌破季線、${lv.filter(q=>q.y).length}/${lv.length} 跌破年線`:'—','國際領先指標')}
 {const rr=((S.s50&&S.s50.list)||[]).map((x,i)=>w50row(x,i+1)).filter(q=>q.c&&q.L&&q.L.m240),bp=rr.length?rr.filter(q=>q.c<q.L.m240).length/rr.length*100:null;add('權值 50 跌破年線比例',10,bp==null?null:100-bp*1.4,bp==null?'—':Math.round(bp)+'%','≥30% 為位置訊號')}
 {const b=S.otcma&&num(S.otcma.p60);add('市場廣度（站上季線比例）',9,b==null?null:Math.min(100,b*1.6),b==null?'—':fmt(b,1)+'%','全市場個股站上季線的比例')}
 {const fs=n('fiStreak'),ff=n('fiFut');add('外資動向',7,fs==null?null:(fs>=3?80:fs>0?65:fs<=-5?20:fs<0?40:50)-(ff!=null&&ff<-60000?10:0),fs==null?'—':(fs<0?'連 '+(-fs)+' 賣':'連 '+fs+' 買')+(ff!=null?`・期貨淨 ${fmt(ff)} 口`:''),'現貨連續買賣超＋台指期淨部位')}
 {let ob=null;try{ob=obsStreak()}catch(e){}add('觀察類股',6,ob&&ob.a.length?(ob.n===0?80:ob.n===1?50:ob.n===2?35:20):null,ob&&ob.a.length?(ob.n?`連續 ${ob.n} 天沒有`:'今天有觀察類股'):'—','連續無觀察類股＝市場能量耗盡')}
 {let LC=null;try{LC=leadCalc()}catch(e){}const c=n('taiex'),m1=n('ma1y'),ab=c&&m1?c>m1:null;add('櫃買領先',6,LC?(LC.top?(ab?30:20):(ab?85:45)):null,LC?(LC.top?'櫃買先破長均線':'櫃買未先破')+(ab==null?'':ab?'・加權在年線上':'・加權在年線下'):'—','中小型股先轉弱是警訊')}
 const ok=I.filter(x=>x.sc!=null),W=ok.reduce((a,x)=>a+x.w,0),score=W?Math.round(ok.reduce((a,x)=>a+x.sc*x.w,0)/W):null;
 return {v,r,I,score}}
function riskLabel(sc){return sc>=75?['強','#2ecc71']:sc>=60?['偏強','#8bd96b']:sc>=45?['中性','#f4c542']:sc>=30?['偏弱','#ff9f43']:['極弱','#ff5a5f']}
function repairCalc(){
 const ks=Object.keys(S.feed||{}).sort(),fs=(k,n)=>ks.map(d=>[d,num(S.feed[d][k])]).filter(x=>x[1]!=null).slice(-n);
 const last=a=>a.length?a.at(-1)[1]:null,mx=a=>a.length?Math.max(...a.map(x=>x[1])):null,ago=(a,n)=>a.length>n?a[a.length-1-n][1]:null;
 const px=sym=>{const c=S.px&&S.px[sym]&&S.px[sym].closes;return c?Object.keys(c).sort().map(d=>[d,c[d]]):[]};
 const I=[],add=(st,nm,ok,val,why,g)=>I.push({st,nm,ok,val,why,g});
 const chip=k=>{const C=S.chips;return C&&C[k]?C.d.map((d,i)=>[d,C[k][i]]).filter(x=>x[1]!=null):[]},same=(a,b)=>a.length&&b.length&&a.at(-1)[0]===b.at(-1)[0]?a:b;
 // 第一階段：止跌
 {const a=px('VIX').slice(-25),c=last(a),m=mx(a);add(1,'美國 VIX 從高點回落',c==null?null:(c<20||c<=m*0.8)?1:c>=m*0.95?-1:0,c==null?'—':`${fmt(c,1)}（25 日高 ${fmt(m,1)}）`,'低於 20 或比高點回落 2 成',{a,t:m==null?null:Math.max(20,m*.8),dn:1,f:x=>x.toFixed(1)})}
 {const pv=px('TWVIX'),a=(pv.length?pv:fs('twvix',99)).slice(-25),c=last(a),m=mx(a);add(1,'台指 VIX 回落',c==null?null:c<=m*0.85?1:c>=m*0.97?-1:0,c==null?'—':`${fmt(c,1)}（25 日高 ${fmt(m,1)}）`,'比 25 日高點回落 15%',{a,t:m==null?null:m*.85,dn:1,f:x=>x.toFixed(1)})}
 {const a=fs('limitDown',10),c5=a.slice(-5),avg=c5.length?c5.reduce((s,x)=>s+x[1],0)/c5.length:null,m=mx(a);add(1,'跌停家數收斂',avg==null?null:avg<=10&&(m==null||avg<m*0.5||m<=10)?1:avg>30?-1:0,avg==null?'—':`近 5 日平均 ${fmt(avg,0)} 家`,'近 5 日平均 10 家以下',{a,bar:1,f:x=>x+' 家',c:1,v:avg==null?null:[fmt(avg,0)+' 家','近 5 日平均']})}
 {const a=fs('maint',15),c=last(a),p=ago(a,5),lo=a.length?Math.min(...a.map(x=>x[1])):null;add(1,'融資維持率止跌回升',c==null||p==null?null:c-p>=1.5||c-lo>=4?1:c-p<=-1.5?-1:0,c==null?'—':`${fmt(c,1)}%（5 日 ${c-p>=0?'+':''}${fmt(c-p,1)}，比低點 +${fmt(c-lo,1)}）`,'5 日回升 1.5 點以上，或比近 15 日低點高 4 點以上',{a,t:c==null||p==null?null:Math.min(p+1.5,lo+4),f:x=>x.toFixed(1)+'%'})}
 {const a=fs('fiFut',8),c=last(a),p=ago(a,5);add(1,'外資期貨空單回補',c==null||p==null?null:c-p>=3000?1:c-p<=-3000?-1:0,c==null?'—':`淨 ${fmt(c)} 口（5 日 ${c-p>=0?'+':''}${fmt(c-p)}）`,'5 日淨部位增加 3,000 口以上',{v:c==null||p==null?null:[(c<0?'淨空 ':'淨多 ')+(Math.abs(c)/1e4).toFixed(1)+' 萬口',`5 日 ${c-p>=0?'+':''}${fmt(c-p)} 口`],a:same(chip('fut'),a).slice(-20),t:p==null?null:p+3000,f:x=>fmt(x)+' 口'})}
 // 第二階段：修復
 {const B=S.breadth,n=B&&B.d?B.d.length:0,p20=n?B.p20[n-1]:null,p20a=n>10?B.p20[n-11]:null,p60=n?B.p60[n-1]:null;add(2,'短線廣度先拉起來',p20==null||p20a==null?null:p20-p20a>=10||(p20>p60&&p20-p20a>0)?1:p20-p20a<=-10?-1:0,p20==null?'—':`站上 20 日線 ${fmt(p20,1)}%（10 日 ${p20-p20a>=0?'+':''}${fmt(p20-p20a,1)}）`,'10 日增加 10 點，或高過季線比例',{v:p20==null||p20a==null?null:[p20.toFixed(1)+'%',`站上 20 日線・10 日 ${p20-p20a>=0?'+':''}${fmt(p20-p20a,1)}`],a:n?B.d.slice(-20).map((d,i)=>[d,B.p20[n-Math.min(20,n)+i]]).filter(x=>x[1]!=null):[],t:p20a==null?null:Math.min(p20a+10,Math.max(p60??999,p20a)),f:x=>x.toFixed(1)+'%'})}
 {let cy=null,md=[],mw=[];try{const L=leadSeries();cy=cyc3Arr(L.d.map((d,i)=>[d,L.tx[i]]));const av=(q,n)=>q.map((x,i)=>i+1<n?null:[x[0],q.slice(i+1-n,i+1).reduce((s,z)=>s+z[1],0)/n]).filter(Boolean),D=L.d.map((d,i)=>[d,L.tx[i]]).slice(-160),m=new Map();for(const x of D){const t=new Date(x[0]+'T12:00:00');t.setDate(t.getDate()-((t.getDay()+6)%7));m.set(t.toISOString().slice(0,10),x)}md=av(D,10).slice(-20);mw=av([...m.values()],10).slice(-14)}catch(e){}
  add(2,'短循環翻揚（10 日線）',cy&&cy.cy[0].d!=null?(cy.cy[0].d>0?1:cy.cy[0].d<0?-1:0):null,cy?['下彎','走平','上揚'][(cy.cy[0].d??0)+1]:'—','加權 10 日線上揚',{a:md,lb:'10 日線走勢',f:x=>fmt(x,0)});
  add(2,'中循環翻揚（10 週線）',cy&&cy.cy[1].d!=null?(cy.cy[1].d>0?1:cy.cy[1].d<0?-1:0):null,cy?['下彎','走平','上揚'][(cy.cy[1].d??0)+1]:'—','加權 10 週線上揚',{a:mw,lb:'10 週線走勢',f:x=>fmt(x,0)})}
 {const L=leadSeries();if(L){const f=a=>{a=a.filter(x=>x!=null);const N=a.length,m=N>=60?a.slice(N-60).reduce((s,x)=>s+x,0)/60:null,r=N>20?(a[N-1]/a[N-21]-1)*100:null;return {up:m!=null&&a[N-1]>m,r}},P=f(L.tp),T=f(L.tx);
  add(2,'櫃買反向領先',P.r==null?null:(P.up&&!T.up)||(P.r>T.r+2)?1:P.r<T.r-2?-1:0,`櫃買 20 日 ${P.r>=0?'+':''}${fmt(P.r,1)}%／加權 ${T.r>=0?'+':''}${fmt(T.r,1)}%`,'櫃買先站回季線，或 20 日漲幅贏加權',{a:L.d.map((d,i)=>i<20||!L.tp[i]||!L.tp[i-20]?null:[d,(L.tp[i]/L.tp[i-20]-L.tx[i]/L.tx[i-20])*100]).filter(Boolean).slice(-20),v:P.r==null||T.r==null?null:[(P.r-T.r>=0?'贏 ':'輸 ')+Math.abs(P.r-T.r).toFixed(1)+' 點',`20 日 櫃買 ${fmt(P.r,1)}%・加權 ${fmt(T.r,1)}%`],t:2,lb:'櫃買減加權',alt:1,f:x=>(x>=0?'+':'')+x.toFixed(1)+' 點'})}}
 {const a=fs('fiNet',5),sum=a.reduce((s,x)=>s+x[1],0);add(2,'外資現貨轉買',a.length<3?null:sum>0?1:sum<-300?-1:0,a.length?`近 5 日 ${sum>=0?'+':''}${fmt(sum,0)} 億`:'—','近 5 日合計買超',{v:a.length?[(sum>=0?'+':'')+fmt(sum,0)+' 億','近 5 日合計']:null,a:same(chip('fi'),a).slice(-10),bar:1,f:x=>(x>=0?'+':'')+fmt(x,0)+' 億'})}
 // 第三階段：確認上攻（加權站回季線是必要條件，沒站回最多停在第二階段）
 let q60={ok:false};
 {let ob=null;try{ob=obsStreak()}catch(e){}add(3,'觀察類股重新出現',ob&&ob.a.length?(ob.n===0?1:ob.n>=3?-1:0):null,ob&&ob.a.length?(ob.n?`連續 ${ob.n} 天沒有`:'今天有'):'—','出現觀察類股（不是稍微觀察）',{v:ob&&ob.a.length?[ob.a.at(-1).main.length+' 檔',ob.n?`連續 ${ob.n} 天沒有`:'最近記錄日']:null,a:ob?ob.a.slice(-10).map(x=>[x.d,x.main.length]):[],bar:1,f:x=>x+' 檔'})}
 {let tg=[];try{tg=topGroups(99)}catch(e){}const k=tg.filter(t=>t.o.c<=1&&t.o.sig&&t.o.sig.hot).length;add(3,'主流族群成形',tg.length?(k>=2?1:k===0?-1:0):null,tg.length?`${k} 個族群持續強勢或轉強且有量`:'—','2 個以上族群強勢且有量',{n:k,of:2,v:tg.length?[k+' 個族群','強勢且有量']:null})}
 {const L=leadSeries();if(L){const a=L.tx.filter(x=>x!=null),N=a.length,m60=N>=60?a.slice(N-60).reduce((s,x)=>s+x,0)/60:null,m240=N>=240?a.slice(N-240).reduce((s,x)=>s+x,0)/240:null,c=a[N-1];
  q60={c,m:m60,ok:m60!=null&&c>m60};add(3,'加權站回季線',m60==null?null:c>m60?1:c<m60*0.95?-1:0,`距季線 ${((c/m60-1)*100).toFixed(1)}%・距年線 ${((c/m240-1)*100).toFixed(1)}%`,'收盤站上 60 日線（必要條件）',{a:L.d.map((d,i)=>{if(i<59)return null;const m=L.tx.slice(i-59,i+1).reduce((s,x)=>s+x,0)/60;return i>=L.d.length-40?[d,(L.tx[i]/m-1)*100]:null}).filter(Boolean),v:m60==null?null:[((c/m60-1)*100).toFixed(1)+'%',m240?`距年線 ${((c/m240-1)*100).toFixed(1)}%`:''],t:0,lb:'距季線・近 40 日',f:x=>(x>=0?'+':'')+x.toFixed(1)+'%'})}}
 const sg=n=>{const a=I.filter(x=>x.st===n&&x.ok!=null);return {n:a.length,up:a.filter(x=>x.ok===1).length,dn:a.filter(x=>x.ok===-1).length}},g1=sg(1),g2=sg(2),g3=sg(3);
 const p1=g1.n&&g1.up>=Math.ceil(g1.n*0.6),p2=p1&&g2.n&&g2.up>=Math.ceil(g2.n*0.6),p3=p2&&q60.ok&&g3.up>=2;
 const stage=p3?3:p2?2:p1?1:0,lack=[];
 // 到下一階段還差什麼
 if(stage<2){const g=stage?g2:g1;lack.push(g.n?`「${stage?'修復':'止跌'}」再 ${Math.ceil(g.n*0.6)-g.up} 項改善`:'指標資料不足')}
 else if(stage===2){if(!q60.ok)lack.push(q60.m==null?'加權站回季線（資料不足）':`加權站回季線 ${fmt(q60.m,0)}（現在 ${fmt(q60.c,0)}，還要漲 ${((q60.m/q60.c-1)*100).toFixed(1)}%）`);if(g3.up-(q60.ok?1:0)<1)lack.push('「觀察類股」或「主流族群」至少一項改善')}
 const worse=g1.dn+g2.dn>=Math.ceil((g1.n+g2.n)*0.5);
 return {I,g:[g1,g2,g3],stage,worse,lack,q60:q60.ok}}
function repTile(x){const g=x.g||{},a=(g.a||[]).filter(q=>q[1]!=null),[col,lab]=x.ok===1?['#2ecc71','▲ 改善']:x.ok===-1?['#ff5a5f','▼ 惡化']:x.ok===0?['#8a93b8','■ 持平']:['#55607f','無資料'],m=String(x.val).match(/^(.*?)[（・／](.*?)）?$/),big=g.v?.[0]??(m?m[1]:x.val),sub=g.v?.[1]??(m?m[2]:'');let pic='';
 if(g.of)pic=`<div style="display:flex;gap:5px;height:44px;align-items:center">${Array.from({length:Math.max(g.of,Math.min(6,g.n))},(_,i)=>`<i style="flex:1;height:18px;border-radius:5px;background:${i<g.n?'#2ecc71':'rgba(255,255,255,.08)'};${i<g.of?'border:1px dashed #f7e463':''}"></i>`).join('')}</div>`;
 else if(a.length>1)pic=g.bar?pvSvg(a,{n:x.nm,f:g.f,h:48,...(g.c?{cu:'#ff9f43'}:{})}):pvSvg(a,{line:1,n:x.nm,f:g.f,h:48,c:col==='#55607f'?'#8a93b8':col,rk:1,ref:g.t==null?[]:[g.t]});
 const d=g.t!=null&&a.length?(g.dn?a.at(-1)[1]-g.t:g.t-a.at(-1)[1]):null;
 return `<div class="pv" style="border-top-color:${col}"><div class="l"><span>${esc(x.nm)}</span></div><div class="v">${esc(big)}</div><div class="s">${esc(sub)}</div>${pic}<div class="x"><span>${g.lb||(a.length>1?`近 ${a.length} 日`:'')}</span><b style="color:${col}">${lab}</b></div><div class="r">${x.ok===1?'<b style="color:#2ecc71">已達標</b>：':d>0&&!g.alt?`還差 <b style="color:var(--ink)">${esc(g.f(d).replace('+',''))}</b>。標準：`:'標準：'}${esc(x.why)}</div></div>`}
function renderRepair(){const el=$('#rp-body');if(!el)return;const R=repairCalc();
 const ST=[['尚未止跌','#ff5a5f','恐慌或賣壓仍在'],['第一階段：止跌','#ff9f43','恐慌退去、賣壓收斂，短線指標還沒轉好'],['第二階段：修復','#f4c542','短線指標先轉好，大盤還沒確認轉強'],['第三階段：確認上攻','#2ecc71','加權站回季線，而且有主流族群或觀察類股']],[t,c,why]=ST[R.stage];
 // 這張卡只說「有沒有在好轉」；怎麼操作一律跟著建議姿態與每日行動卡，避免兩張卡說法打架
 let op='';try{const x=riskCalc();if(x.score!=null){const P=postureNow(x.score,x.v.date||''),B=S.act&&S.act.ev&&S.act.ev.b,nx=B?B.findIndex(q=>!q):-1;
  op=`<div style="margin-top:6px"><b style="display:inline">操作以建議姿態「<span style="color:${P.c}">${P.n}</span>」為準</b>：${P.cut?'每日行動卡減碼中，部位維持一半、暫停新進場':PST[P.k][2]}。${nx>=0?`恐慌分批的預留資金另外照每日行動卡（目前等第 ${nx+1} 批）。`:''}</div>`}}catch(e){console.error(e)}
 $('#rp-tag').innerHTML=`<span class="pill" style="background:${c};color:#0b1433">${t}</span>`;
 const NM=['','第一階段：止跌（恐慌退去）','第二階段：修復（短線先轉好）','第三階段：確認上攻（有主流）'];
 el.innerHTML=`<div class="al" style="border-color:${c};margin:8px 0"><b style="color:${c}">${t}</b>　${why}${R.worse&&R.stage<2?'<br><span class="note">多數指標仍在惡化，修復尚未開始。</span>':''}${R.lack.length?`<div style="margin-top:6px"><b style="display:inline">到下一階段還差</b>：${R.lack.join('；')}</div>`:''}${op}</div>
 <div style="display:flex;gap:4px;margin:6px 0 10px">${[1,2,3].map(n=>{const g=R.g[n-1],on=R.stage>=n;return `<div style="flex:1;padding:6px;border-radius:6px;text-align:center;font-size:12px;background:${on?ST[n][1]+'33':'rgba(255,255,255,.04)'};border:1px solid ${on?ST[n][1]:'var(--line)'}"><b>${['止跌','修復','確認上攻'][n-1]}</b><br>${g.up}／${g.n} 改善${n===3&&!R.q60?'<br>未站回季線':''}</div>`}).join('')}</div>
 ${[1,2,3].map(n=>`<div style="margin-top:12px"><b style="font-size:14px">${NM[n]}</b><div class="rpg" style="margin-top:6px">${R.I.filter(x=>x.st===n).map(repTile).join('')}</div></div>`).join('')}
 <p class="note" style="font-size:12px;margin:10px 0 0">黃色虛線＝達標的位置，圖右邊是最新一天，點小圖可看當天數字。</p>
 <p class="note" style="font-size:12px;margin:8px 0 0">風險總評看「現在多危險」，修復訊號看「危險是不是正在解除」。看的是方向變化，不是水準；三個階段依序確認，前一階段成立才往下一階段判斷；第三階段一定要加權站回季線。階段往前不等於可以進場，操作看建議姿態。</p>`}
// 每日行動卡：資料與門檻都來自 data/feed/act.json（tools/action.py），這裡只負責顯示
function renderAct(){const el=$('#rk-act'),A=S.act;if(!el)return;el.hidden=!A;if(!A)return;
 const R=A.rule,md=d=>d.slice(5).replace('-','/'),f0=x=>fmt(x,0),pc=x=>x==null?'待公布':(x>0?'+':'')+x.toFixed(1)+'%',t=A.taiex,B=A.ev&&A.ev.b,P=A.panic,C=A.cut,hot=A.lamps[0];
 const li=(ok,h)=>`<li><i style="color:${ok==null?'var(--mut)':ok?'var(--cold)':'var(--mut)'}">${ok==null?'?':ok?'✓':'○'}</i><span>${h}</span></li>`;
 const row=(k,a,c,h)=>`<div class="act-r"><div class="k">${k}</div><div><div class="a" style="color:${c}">${a}</div>${h}</div></div>`;
 // 右側：持股與新進場
 const BY={2:'費半裂痕',3:'熱後跌破月線'};let r;
 if(C)r=row('持股與新進場',C.d===A.date?'今天減到一半，停止新進場':'部位維持一半，暫停新進場','var(--hot)',`<div class="note">${md(C.d)} 起，原因：${BY[C.by]}。兩項都達成才加回：</div><ul>${li(t>A.m20&&A.up,`加權站上上揚的月線 ${f0(A.m20)}（現在 ${f0(t)}，月線${A.up?'上揚':'未上揚'}）`)}${li(A.sox.dd==null?null:A.sox.dd>R.soxback,`費半距 3 個月高點 ${-R.soxback}% 以內（現在 ${pc(A.sox.dd)}）`)}</ul>`);
 else if(hot)r=row('持股與新進場','不加碼、不用槓桿，停損上移','var(--warm)','<div class="note">市場過熱。過熱本身不是賣點，轉弱才減碼。</div>');
 else r=row('持股與新進場','照原本紀律操作','var(--cold)','<div class="note">沒有過熱，也沒有轉弱訊號。</div>');
 // 左側：恐慌分批
 const W=[20,30,50],lv3=A.m60*(1+R.m60/100),nx=B?B.findIndex(x=>!x):-1,nw=B?B.map((x,i)=>x&&x.d===A.date?i:-1).filter(i=>i>=0):[];
 const wd=B&&A.ev.n!=null?`（已隔 ${A.ev.n} 日）`:'',lv2=B?B[0].t*(1-R.deep/100):0,RULE3=[`恐慌分數 ${R.panic} 分以上`,`兩個條件達成一個：① 跌到 ${f0(lv2)}（比第 1 批低 ${R.deep}%）；② 隔 ${R.gap} 個交易日${nx===1?wd:''}且止跌：站上 10 日線 ${f0(A.m10)}，站上月線家數比 10 日低點多 ${R.up20} 個百分點（現在 ${A.p20up==null?'待公布':'+'+A.p20up.toFixed(1)}）`,`第 2 批後再隔 ${R.gap} 個交易日${nx===2?wd:''}，且加權站上 ${f0(lv3)}（季線加 ${R.m60}%，${t>lv3?'已達到':`還差 ${((lv3/t-1)*100).toFixed(1)}%`}）`];
 const l=B?row('恐慌分批資金',nw.length?`今天投入第 ${nw.map(i=>i+1).join('、')} 批（${nw.map(i=>W[i]+'%').join('、')}）`:nx<0?'三批都已完成':`等第 ${nx+1} 批（${W[nx]}%）`,nw.length?'#8b9cff':'var(--ink)',`<ul>${B.map((x,i)=>li(!!x,`第 ${i+1} 批 ${W[i]}%：${x?`${md(x.d)} 條件成立，加權 ${f0(x.t)}，至今 ${pc((t/x.t-1)*100)}`:RULE3[i]}`)).join('')}</ul>`)
  :row('恐慌分批資金','不動作','var(--ink)',`<div class="note">恐慌分數 ${P.n}／6，${R.panic} 分以上才投入第 1 批 ${W[0]}%。</div>`);
 // 突破名單
 const T=A.list.at(-1),old=A.list.slice(0,-1).filter(x=>x.s.length).reverse(),stk=x=>`<div class="act-s"><b>${esc(x.n)}</b><span class="note">${esc(x.c)}・${esc(x.ind)}</span><button type="button" class="kmini" data-sk="${esc(x.c)}" data-skn="${esc(x.n)}">K</button><span>${fmt(x.p,x.p<100?2:x.p<1000?1:0)}（${pc(x.ch)}）・量 ${x.vr} 倍</span></div>`,now=T&&T.d===A.date?T.s:null;
 const s=row('突破名單',now==null?'個股收盤待公布':now.length?`今天 ${now.length} 檔${C?'，先觀察不進場':''}`:'今天沒有，不用找',now&&now.length&&!C?'var(--warm)':'var(--ink)',(now||[]).map(stk).join('')+(old.length?`<details style="margin-top:4px"><summary class="note" style="cursor:pointer;min-height:36px;display:flex;align-items:center">近 10 個交易日出現過 ${old.reduce((a,x)=>a+x.s.length,0)} 檔</summary>${old.map(x=>`<div class="note" style="margin-top:6px">${md(x.d)}</div>${x.s.map(stk).join('')}`).join('')}</details>`:''));
 // 明細
 const lamp=(on,n,h)=>`<div class="pv" style="border-top:3px solid ${on?'var(--hot)':'var(--line)'}"><div class="l"><span>${n}</span><em style="color:${on?'var(--hot)':'var(--mut)'}">${on?'亮':'未亮'}</em></div><div class="s">${h}</div></div>`,H=A.heat,V=(x,u)=>x==null?'待公布':x+u,PN=[['融資維持率','%',`低於 ${R.pest}%`],['站上季線家數','%',`低於 ${R.p60}%`],['站上月線家數','%',`低於 ${R.p20}%`],['創一年新低家數','%',`${R.nl}% 以上`],['加權距一年高','%',`${R.dd}% 以下`],['近 5 日單日最多跌停',' 家',`${R.ld} 家以上`]];
 const chip=(on,n,c)=>`<span class="pill" style="${on?`background:${c};color:#10131f`:'color:var(--mut)'}">${n}</span>`,chips=chip(hot,'過熱'+(hot?'':' 未亮'),'var(--hot)')+chip(A.lamps[1],'費半裂痕'+(A.lamps[1]?'':' 未亮'),'var(--hot)')+chip(A.lamps[2],'熱後轉弱'+(A.lamps[2]?'':' 未亮'),'var(--hot)')+chip(P.n>=R.panic,`恐慌 ${P.n}／6`,'#8b9cff');
 el.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center"><h2 style="margin:0">每日行動卡</h2><span class="note">${md(A.date)} 收盤・加權 ${f0(t)}</span></div>${A.wait.length?`<p class="note" style="margin:6px 0 0;color:var(--warm)">${A.wait.join('、')}尚未公布，未公布的項目先不計分，晚上會更新。</p>`:''}<div class="act-s" style="margin:8px 0 6px">${chips}</div>${r}${l}${s}
 <details style="border-top:1px solid var(--line)"><summary style="cursor:pointer;min-height:44px;display:flex;align-items:center">三燈與恐慌分數明細</summary>
 <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:8px">${lamp(hot,'燈 1　過熱',`三項達兩項：高於 10 月線 ${R.bias}%（${pc(H[0][0])}）、維持率 ${R.est}% 以上（${V(H[1][0],'%')}）、60 日漲 ${R.r60}%（${pc(H[2][0])}）`)}${lamp(A.lamps[1],'燈 2　費半裂痕',`加權離一年高 ${R.near}% 以內（${pc(A.sox.tdd)}），費半離高點 ${-R.sox}% 以上（${pc(A.sox.dd)}），連續 ${R.run} 天（${A.sox.run} 天）`)}${lamp(A.lamps[2],'燈 3　熱後轉弱',`20 日內亮過燈 1，且低於月線 ${R.brk}%（月線 ${f0(A.m20)}）`)}</div>
 <ul class="act-p" style="list-style:none;margin:10px 0 0;padding:0;font-size:14px">${P.it.map(([v,ok],i)=>`<li style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid var(--line)"><span>${PN[i][0]} <span class="note">${PN[i][2]}</span></span><b style="color:${ok?'#8b9cff':'var(--ink)'}">${V(v,PN[i][1])}${ok?'　+1':''}</b></li>`).join('')}</ul></details>
 <p class="note" style="font-size:12px;margin:8px 0 0">規則來自歷史回測，樣本不多，不是投資建議。下方風險總評的分數反映趨勢強弱；它的建議會跟著這張卡：過熱燈亮時不追價，減碼中最高只到「警戒」。</p>`}
function renderRisk(){if(!$('#rk-gauge'))return;try{renderAct()}catch(e){console.error(e)}try{renderHome()}catch(e){console.error(e)}const {v,r,I,score}=riskCalc();$('#rk-date').textContent=v.date||'';
 if(score==null){$('#rk-gauge').innerHTML='<p class="note">資料不足，無法評分。</p>';return}
 const [lb,col]=riskLabel(score);
 const PS=postureNow(score,v.date||''),posture=[PS.n,PS.c],B2=PS.buf;
 {const PZ=[['留現金',PST[0][1],0,30],['保守',PST[1][1],30,50],[PS.b===2?PS.n:'<span style="white-space:nowrap">回溫/警戒</span>',PS.b===2?PS.c:PST[2][1],50,70],[PS.b===3?PS.n:'<span style="white-space:nowrap">積極/過熱</span>',PS.b===3?PS.c:PST[4][1],70,100]],WC=['#4d63f0','#4fc1c6','#f7e463','#f39a3c','#e8452c'],cx=170,cy=168,R=122,w=30,pt=(v,r)=>{const a=Math.PI*(1-v/100);return [cx+r*Math.cos(a),cy-r*Math.sin(a)]},arc=(a,b,r)=>{const p=pt(a,r),q=pt(b,r);return `M${p[0].toFixed(1)} ${p[1].toFixed(1)}A${r} ${r} 0 0 1 ${q[0].toFixed(1)} ${q[1].toFixed(1)}`};
  const z=r.z,s0=set(),tc=num(v.taiex),tm=num(v.ma10m),gp=tc&&tm?(tc/tm-1)*100:null,rg=[[-30,-10],[-15,0],[-10,10],[0,15],[10,30]];
  // 指針落在實際水溫那一區；區內位置看價格離 10 月線多遠
  const nv=z==null?null:z*20+20*(gp==null?.5:Math.max(.14,Math.min(.86,(gp-rg[z][0])/(rg[z][1]-rg[z][0]))));
  const cur=PZ[PS.b],nx=PS.b<3?PZ[PS.b+1][2]+B2:null,dn=PS.b>0?cur[2]-B2:null,nk=nx==null?null:PST[postureK(PS.b+1,PS.b+1===2&&PS.up,PS.hot,PS.cut)][0],dk=dn==null?null:PST[postureK(PS.b-1,false,PS.hot,PS.cut)][0];
  const why=PS.cut&&PS.b>1?'每日行動卡減碼中，解除前最高只到「警戒」':PS.b===2?(PS.up?`曾低到 ${PS.low} 分以下，現在由低往上`:'曾到 70 分以上，現在由高往下'):PS.k===5?'70 分以上，而且每日行動卡的「過熱」燈亮':`分數要超過界線 ${B2} 分才換級，避免來回跳動`;
  const dr=x=>x===''||x==null?null:+x,dS=dr(v.dS),dM=dr(v.dM),dL=dr(v.dL),ice=[['10 月線下彎',dL===-1],[`低於 10 月線 ${s0.far}% 以上`,gp!=null&&gp<=-s0.far],['10 日、10 週線沒有上彎',dS!==1&&dM!==1]],ni=ice.filter(x=>x[1]).length;
  const tile=(t,b,x)=>`<div style="background:rgba(6,12,36,.55);border:1px solid rgba(92,140,255,.18);border-radius:12px;padding:10px 12px"><div class="note" style="font-size:12.5px">${t}</div><div style="font-weight:800;font-size:18px;line-height:1.5">${b}</div><div class="note" style="font-size:12px">${x}</div></div>`;
  $('#rk-gauge').innerHTML=`<svg viewBox="0 0 340 226" role="img" aria-label="市場水溫 ${z==null?'資料不足':ZONES[z][0]}" style="display:block;width:100%;max-width:460px;height:auto;margin:4px auto 0">
  ${ZONES.map((q,i)=>`<path d="${arc(i*20+(i?.5:0),i*20+20-(i<4?.5:0),R)}" fill="none" stroke="${WC[i]}" stroke-width="${i===z?w+6:w}" stroke-opacity="${i===z?1:.32}"${i===z?` style="filter:drop-shadow(0 0 7px ${WC[i]})"`:''}/>`).join('')}
  ${Array.from({length:21},(_,i)=>i*5).map(k=>{const a=pt(k,R-w/2-5),b=pt(k,R-w/2-(k%20?9:13));return `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="rgba(255,255,255,${k%20?.25:.5})" stroke-width="1.4"/>`}).join('')}
  ${ZONES.map((q,i)=>{const m=i*20+10,p=pt(m,R);return `<text transform="translate(${p[0].toFixed(1)} ${p[1].toFixed(1)}) rotate(${(m*1.8-90).toFixed(1)})" y="5" text-anchor="middle" font-size="15" font-weight="800" fill="${i===z?(i===0||i===4?'#fff':'#0b1433'):'#e8ecff'}">${q[0]}</text>`}).join('')}
  <text x="${cx-R}" y="${cy+17}" text-anchor="middle" font-size="12" fill="#b8bfdc">冷</text><text x="${cx+R}" y="${cy+17}" text-anchor="middle" font-size="12" fill="#b8bfdc">熱</text>
  ${nv==null?'':`<g transform="translate(${cx} ${cy}) rotate(${(nv*1.8-90).toFixed(1)})"><path d="M-5 0L-1.2 -${R-w/2-16}L1.2 -${R-w/2-16}L5 0Z" fill="#fff"/></g><circle cx="${cx}" cy="${cy}" r="11" fill="#fff"/><circle cx="${cx}" cy="${cy}" r="5" fill="${WC[z]}"/>`}
  <text x="${cx}" y="217" text-anchor="middle" font-size="34" font-weight="800" fill="${z==null?'#cfd6f0':WC[z]}">${z==null?'—':ZONES[z][0]}</text></svg>
  <p class="note" style="text-align:center;margin:4px 0 14px">目前市場水溫${gp==null?'':`・加權${gp<0?'低於':'高於'} 10 月線 ${Math.abs(gp).toFixed(1)}%`}</p>
  <div style="background:rgba(6,12,36,.55);border:1px solid rgba(92,140,255,.18);border-radius:12px;padding:12px;margin-bottom:8px"><div class="row" style="justify-content:space-between;align-items:flex-end;flex-wrap:nowrap"><div><div class="note" style="font-size:12.5px">市場強弱分數</div><b style="font-size:30px;line-height:1.2;color:${posture[1]}">${score}</b><span class="note">／100・${lb}</span></div><div style="text-align:right"><div class="note" style="font-size:12.5px">建議姿態</div><b style="font-size:26px;line-height:1.3;color:${posture[1]}">${posture[0]}</b></div></div><p class="note" style="font-size:12.5px;margin:4px 0 0">${why}。</p>
  <div style="position:relative;margin-top:14px"><i style="position:absolute;left:${score}%;top:-9px;transform:translateX(-50%);border:6px solid transparent;border-top:8px solid #fff"></i><div style="display:flex;gap:2px">${PZ.map(q=>`<span style="flex:${q[3]-q[2]};height:12px;border-radius:3px;background:${q[1]};opacity:${q===cur?1:.3}"></span>`).join('')}</div><div style="display:flex;gap:2px;font-size:12px;margin-top:4px">${PZ.map(q=>`<span style="flex:${q[3]-q[2]};min-width:0;text-align:center;color:${q===cur?q[1]:'var(--mut)'};font-weight:${q===cur?800:400}">${q[0]}<br><small>${q[2]}+</small></span>`).join('')}</div></div></div>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:8px">${tile('冰水條件',z===0?'已進入冰水':`符合 ${ni}／3`,ice.map(x=>`<span style="display:block;color:${x[1]?'var(--ink)':'var(--mut)'}">${x[1]?'✓':'✗'} ${x[0]}</span>`).join(''))}${tile('五層儀表板',`<span style="display:inline-flex;gap:5px;vertical-align:middle;margin-right:8px">${[0,1,2,3,4].map(i=>`<i style="width:13px;height:13px;border-radius:50%;background:${i<r.n?'#f7e463':'rgba(255,255,255,.12)'}${i<r.n?';box-shadow:0 0 7px #f7e463':''}"></i>`).join('')}</span>${r.n} 層`,r.n>=5?'全亮':r.n>=3?'強訊號':r.n>=1?'警戒':'常態')}${tile('姿態往上',nx==null?'已在最高級':score>=nx?'明天確認':`還差 ${nx-score} 分`,nx==null?'':nk===PS.n?`${nx} 分以上仍是「${nk}」，要等行動卡解除減碼`:`${nx} 分變「${nk}」`+(PS.cut&&PS.b===1?'；行動卡解除減碼後才是「回溫」':''))}${tile('姿態往下',dn==null?'已在最低級':`再掉 ${score-dn+1} 分`,dn==null?'':dk===PS.n?`低於 ${dn} 分仍是「${dk}」`:`低於 ${dn} 分變「${dk}」`)}</div>`}
 // advice
 let TC=null;try{TC=triCalc(v,r.n,r.noObs)}catch(e){}const tri=TC?TC.tri:[false,false,false];let trans=false;try{const ob=obsStreak();trans=(r.z!=null&&r.z<=1&&ob.n>=2)}catch(e){}
 const A=[];
 if(posture[0]==='積極'){A.push('持股續抱，停利改用移動式均線（跌破月線或 13 週線再減碼），不要預設高點。','右側候選中「帶量突破、族群共振」的可以依分批紀律加碼；無量創高不追。','保留 1～2 成現金，等回檔或下一個型態再用。')}
 else if(posture[0]==='過熱'){A.push('持股續抱，不追價、不加碼、不用槓桿，停損上移。','過熱本身不是賣點：每日行動卡出現「費半裂痕」或「熱後轉弱」，才減到一半。','保留 1～2 成現金，等回檔或下一個型態再用。')}
 else if(posture[0]==='回溫'){A.push('可以分批試單：先投入預定資金的一小部分，站穩再加，不要一次買滿。','只選已經轉強、帶量的族群領頭股或指數 ETF，不攤平弱勢股；每筆都先設停損。',`現金仍留 2～3 成；分數低於 ${50-B2} 就停止加碼。`)}
 else if(posture[0]==='警戒'&&PS.cut){A.push('每日行動卡減碼中：部位維持一半、暫停新進場，兩項加回條件都達成才加回。','不追高、不加碼弱勢股；持股跌破季線的優先處理。')}
 else if(posture[0]==='警戒'){A.push('不追高、不加碼弱勢股；持股跌破季線的先減碼一半。','現金拉到 2～3 成，新資金只放在持續強勢族群的領頭股或指數 ETF。','每天看過渡帶與觀察類股：連續 2 天以上沒有觀察類股就暫停新進場。')}
 else if(posture[0]==='保守'){A.push('持股降到核心權值（前 50 大、基本面完好）與防禦類股；跌破年線且基本面轉弱（營益或自由現金流惡化）的出場。','現金拉高到 4～6 成，不攤平弱勢股。',tri[0]?'三角型第 1 批條件已成立：新資金可用指數型 ETF（0050／006208）先投入 20%，目的是開始參與，不是賺最多。':'一般新資金先不進場，等三角型第 1 批條件（2 年線、三循環 2／3、VIX>40 搭配儀表板亮燈）成立。')}
 else{A.push('除核心長抱部位外以現金為主，弱勢股與融資部位優先處理。','不在恐慌第一天追殺低，也不提前大量承接；等冰水區＋儀表板 ≥3 層。',tri[0]?'三角型條件已有成立：只用指數型 ETF 依 20／30／50 分批，每往下一批都要對應更極端的狀況。':'等三角型條件成立後，再用指數型 ETF 依 20／30／50 分批。')}
 {const E=S.act&&S.act.ev,i=E?E.b.findIndex(x=>!x):-1;if(i>=0)A.push(`另外預留的恐慌分批資金照每日行動卡進場，不等分數回升（目前等第 ${i+1} 批）。`)}
 try{const IC=innerCalc();if(IC&&IC.br){if(IC.br.red)A.unshift('🔴 權值股背離＋櫃買跌破季線（紅燈）：開始減碼、拉高現金；歷史上 3 次之後加權再跌 12～26%。');else if(IC.br.ylw)A.unshift('🟡 權值股快速轉弱、指數還撐著（黃燈）：停止追高、檢查持股，留意櫃買是否跌破季線。')}}catch(e){}
 if(trans){A.unshift('目前在下方過渡帶（盤整期無主流股）：暫停新進場，不是清空，觀察名單照常追蹤。');if(tri[0])A.push('三角型第 1 批雖已成立，過渡帶期間先等：觀察類股重新出現，或儀表板訊號更極端（第 2 批條件）再動作。')}
 $('#rk-adv').innerHTML=`<p style="margin:0 0 6px"><b style="font-size:20px;color:${posture[1]}">${posture[0]}</b>　<span class="note">分數 ${score}：${PS.cut&&PS.k===2?'每日行動卡減碼中，先降低部位':PST[PS.k][2]}</span></p><ol style="margin:6px 0 0;padding-left:20px;line-height:1.7">${A.map(t=>`<li>${esc(t)}</li>`).join('')}</ol>`;
 // sectors
 const R=S.rot;let H='';if(R&&R.groups){const tg=topGroups(R.groups.length),hot=tg.filter(x=>x.o.sig&&x.o.sig.hot),cs=tg.filter(x=>x.o.c===0),up=tg.filter(x=>x.o.c===1),dn=tg.filter(x=>x.o.c===3),defs=(R.def||[]).map(k=>R.sec&&R.sec[k]&&R.sec[k].n).filter(Boolean);
  const chip=(x,c)=>`<span class="pill" style="background:${c};color:#0b1433;margin:2px 4px 2px 0;display:inline-block">${esc(x.g?x.g.n:x)}</span>`;
  const row=(t,arr,c,why)=>`<div style="margin:8px 0"><b>${t}</b>　<span class="note" style="font-size:12px">${why}</span><div>${arr.length?arr.map(x=>chip(x,c)).join(''):'<span class="note">目前沒有</span>'}</div></div>`;
  const pri=posture[0]==='回溫'?['轉強','持續強勢','族群性・有量']:posture[0]==='過熱'?['持續強勢','防禦']:posture[0]==='積極'?['族群性・有量','持續強勢','轉強']:posture[0]==='警戒'?['持續強勢','族群性・有量','防禦']:posture[0]==='保守'?['防禦','持續強勢']:['指數 ETF／現金','防禦'];
  H+=`<p style="margin:0 0 4px">優先順序：<b>${pri.join(' → ')}</b></p>`;
  if(posture[0]==='留現金')H+=row('指數 ETF／現金',['0050','006208','現金'],'#cfd6f0','底部最重的三角型只用在不會歸零的指數型 ETF');
  H+=row('族群性・有量',hot.slice(0,3),'#ff7a59','4 檔有 2 檔以上在漲且量放大，資金正在進來');
  H+=row('持續強勢',cs.slice(0,3),'#ff9f43','站上 13 週線、13 週上漲、近 8 週多數排名在前半段');
  H+=row('轉強',up.slice(0,3),'#f4c542','站上 13 週線，排名進步');
  H+=row('防禦',defs,'#7cc6ff','官方類股中的防禦型（金融、食品、電信等），弱勢市場的資金避風港');
  H+=row('避開',dn.slice(0,4),'#8a93b8','仍在 13 週線下的弱勢族群，不攤平、不搶反彈');}
 else H='<p class="note">族群資料載入中。</p>';
 $('#rk-sec').innerHTML=H+'<p class="note" style="font-size:12px;margin:6px 0 0">族群分類取自「輪動」分頁的計算；個股仍要回到基本面卡與右側型態確認。</p>';
 // items
 try{const mv=merged().v;renderTrans(mv,evaluate(mv))}catch(e){console.error(e)}try{renderRepair()}catch(e){console.error(e)}
 $('#rk-items').innerHTML=I.map(x=>{const c=x.sc==null?'#8a93b8':riskLabel(x.sc)[1];return `<div style="padding:7px 0;border-top:1px solid var(--line)"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:nowrap"><span><b>${esc(x.nm)}</b> <span class="note" style="font-size:12px">權重 ${x.w}</span>${x.nm==='櫃買領先'?otcDot():''}</span><b style="color:${c}">${x.sc==null?'—':x.sc}</b></div><div style="height:8px;border-radius:4px;background:rgba(255,255,255,.07);margin:4px 0"><div style="height:8px;border-radius:4px;width:${x.sc??0}%;background:${c}"></div></div><div class="note" style="font-size:12px">${esc(x.val)}${x.note?'・'+esc(x.note):''}</div></div>`}).join('')}
// 五層儀表板：每項寫清楚「現在多少、亮燈標準、還差多少」；橫條＝離亮燈多近，滿格就是達標
function lpRow(o){const none=o.x==null&&o.v==null,c=o.st?'#ff6b57':'#f7e463',p=o.hit?100:Math.max(3,Math.min(97,o.p||0));
 return `<div class="lp ${o.hit?'hit':''}"><div class="t"><span class="k" style="${o.hit?`background:${c};border-color:${c};color:#0b1433`:''}">${o.hit?'✓':''}</span><span class="n">${o.n}</span><b style="${o.hit?`color:${c}`:''}">${none?'無資料':o.v}</b></div>${o.p==null&&!o.bar?'':`<div class="m"><i style="width:${none?0:p.toFixed(0)}%;background:${o.hit?c:'#5b78c9'}"></i></div>`}<div class="d"><span>${o.rule}</span><b style="${o.hit?`color:${c}`:''}">${none?'':o.hit?'已達標':o.gap||'未達標'}</b></div>${o.more?`<div class="e">${o.more}</div>`:''}</div>`}
const LQ=['市場夠冷了嗎？','跌到長期便宜的位置了嗎？','融資戶快撐不住了嗎？','市場恐慌了嗎？','國外也在跌、政府出手了嗎？'];
function lampGauge(k,v,r,s){const n=q=>num(v[q]),C=r.cond[k-1],H=i=>!!C[3][i][0],f1=x=>String(+x.toFixed(1)),pc=x=>(x>0?'+':'')+f1(x)+'%',c=n('taiex'),S2=r.lamps[k-1][1];
 // 往下跌才達標：a 是平靜時的參考值；往上升才達標：從 0 算起
 const down=(nm,x,a,t,rule,u,o)=>lpRow({n:nm,x,v:x==null?null:(o&&o.f?o.f(x):f1(x)+u),hit:x!=null&&(o&&o.hit!=null?o.hit:x<t),p:x==null?0:(a-x)/(a-t)*100,gap:x==null?'':`還差 ${f1(x-t)}${u==='%'?' 個百分點':u}`,rule,...o});
 const up=(nm,x,t,rule,u,o)=>lpRow({n:nm,x,v:x==null?null:(o&&o.f?o.f(x):f1(x)+u),hit:o&&o.hit!=null?o.hit:x>=t,p:x==null?0:x/t*100,gap:x==null?'':`還差 ${f1(t-x)}${u}`,rule,...o});
 const tag=(nm,hit,val,rule,o)=>lpRow({n:nm,v:val,hit,rule,...o});
 if(k===1){const L=n('ma10m'),g=c&&L?(c/L-1)*100:null,q=x=>x===''||x==null?null:+x,a=q(v.dS),b=q(v.dM),d=q(v.dL),w=x=>x==null?'無資料':x>0?'上彎':x<0?'下彎':'走平';
  return `<div class="gz">${[0,1,2,3,4].map(i=>`<i class="z ${r.z===i?'on':''}" style="background:${ZONES[i][1]};${i===0?'color:#fff':''}">${ZONES[i][0][0]}</i>`).join('')}</div><div class="e" style="margin:10px 0 8px">目前是<b style="color:${r.z==null?'var(--ink)':ZONES[r.z][1]}">${r.z==null?'—':ZONES[r.z][0]}</b>，進入冰水才亮燈，以下三項都要達標：</div>`+tag('10 月線方向',d===-1,w(d),'標準：下彎')+down('加權距 10 月線',g,10,-s.far,`標準：低於 -${s.far}%`,'%',{f:pc,hit:g!=null&&g<=-s.far})+tag('10 日、10 週線',(a!=null||b!=null)&&a!==1&&b!==1,`${w(a)}／${w(b)}`,'標準：都沒有上彎')}
 if(k===2){const m5=n('ma5y'),m10=n('ma10y'),d=c&&m5?(c/m5-1)*100:null,e=c&&m10?(c/m10-1)*100:null,tp=parseFloat(C[3][1][2]);
  return down('加權距 5 年線',d,Math.max(60,(d||0)*1.1),s.near5,`標準：+${s.near5}% 以內`,'%',{f:pc,hit:H(0)})+up('權值股跌破年線',isNaN(tp)?null:tp,30,'標準：30% 以上','%',{hit:H(1)})+tag('櫃買 10 年線',H(2),H(2)?'已跌破':'未跌破','標準：跌破')+tag('加權 10 年線',!!S2,e==null?null:pc(e),'標準：跌破（強亮）',{st:1,gap:e==null?'':`還要跌 ${f1(e/(100+e)*100)}%`})}
 if(k===3){const m=n('maint');return down('融資維持率',m,180,s.m1,`標準：低於 ${s.m1}%`,'%',{hit:H(0),st:S2,more:m==null?'':(cfT(v,'maint')?`<span style="color:var(--warm)">${cfT(v,'maint').replace(/[（）]/g,'')}</span><br>`:'')+(S2?'已低於 140%，壓力極大（強亮）':H(0)?`再降 ${f1(m-140)} 個百分點，低於 140% 就變成強亮`:'低於 140% 會變成強亮')})}
 if(k===4){const x=n('vix');return up('美國 VIX',x,s.vix1,`標準：高於 ${s.vix1}`,'',{hit:H(0),st:S2,more:S2?'已高於 40（強亮）':H(0)?'高於 40 會變成強亮':''})+up('連續無觀察類股',r.noObs,s.noobs,`標準：連續 ${s.noobs} 天`,' 天',{hit:H(1)})+up('跌停家數',n('limitDown'),s.ld,`標準：${s.ld} 家以上`,' 家',{hit:H(2)})}
 const w=(S.usLv||[]).filter(x=>x.q).length,g=x=>x?'-'+f1(x)+'%':'0%';
 return up('費半距近 3 月高點',n('soxdd'),s.sox,`標準：跌 ${s.sox}% 以上`,'%',{f:g,hit:H(0)})+up('S&amp;P 500 距高點',n('spxdd'),s.spx,`標準：跌 ${s.spx}% 以上`,'%',{f:g,hit:H(1)})+up('美股四大指數跌破季線',(S.usLv||[]).length?w:null,3,'標準：3 檔以上',' 檔',{hit:H(2)})+tag('國安基金',H(3),H(3)?'已進場':'未進場','標準：進場（強亮）',{st:1})}
function renderToday(){
 const {v,src}=merged(),r=evaluate(v),s=set();
 for(const f of [$('#f-today'),$('#f-us'),$('#f-fi')]) for(const el of f.elements){if(!el.name||el===document.activeElement)continue;const val=v.cf&&v.cf[el.name]?'':v[el.name];if(el.type==='checkbox')el.checked=!!val;else el.value=val??''}
 $$('[data-s]').forEach(e=>{const k=e.dataset.s;e.className='src '+(src[k]||'');e.textContent=src[k]==='auto'?'自動':src[k]==='man'?'手動':src[k]==='calc'?'計算':''});
 const lf=latestFeed();$('#t-feed').textContent=lf?`自動資料：${lf.date}${lf.at?'（'+lf.at+'）':''}`:'自動資料：尚未取得，請手動輸入';
 $('#t-date').textContent=v.date;$('#t-verdict').textContent=r.verdict;$('#t-state').textContent=r.state;
 $('#t-ztab').innerHTML=zoneTable(v,r.z);try{ladder(v)}catch(e){console.error(e)}try{renderTrans(v,r)}catch(e){console.error(e)}$('#t-thermo').innerHTML=ZONES.map(([n,c],i)=>`<div class="${r.z===i?'on':''}" style="background:${c}">${n}</div>`).join('');
 {const lt=last('TAIEX'),pp=lt?pos('TAIEX',lt.c):null;const st=maState(pp),al=align(pp);$('#t-zonewhy').textContent=r.zwhy+(pp&&pp.m20!=null?`｜加權：${st.t}・${al.t}・${strength(pp)}（月 ${fmt(pp.m20)}／季 ${fmt(pp.m60)}／年 ${fmt(pp.m240)}）`:'')}
 $('#t-actions').innerHTML=r.act.map(a=>`<li>${esc(a)}</li>`).join('');
 renderPlay(v,r);
 {const NM={taiex:'加權',maint:'融資維持率',vix:'VIX',limitDown:'跌停家數',fiNet:'外資買賣超',ma5y:'5 年線',ma10y:'10 年線'};const miss=Object.keys(NM).filter(k=>v[k]==null||v[k]===''||v.cf&&v.cf[k]);$('#t-missing').textContent=(v.obs===''||v.obs==null?'今天還沒填觀察類股數。':'')+(miss.length?'自動資料缺：'+miss.map(k=>NM[k]).join('、')+'（可在下方補）':'')}
 $('#t-lamps').innerHTML=r.cond.map(([nm,on,st,cs,ss])=>`<div class="lamp ${on?'on':''} ${on&&st?'st':''}"><i></i><b>${nm}　<small style="font-weight:600;color:${on?(st?'var(--boil)':'var(--warm)'):'var(--mut)'}">${on?(st?'強亮':'亮燈'):'未亮'}</small><small style="display:block;font-weight:400;color:var(--mut);font-size:12.5px;margin-top:2px">${LQ[+nm[0]-1]}</small></b><div class="gs">${lampGauge(+nm[0],v,r,s)}</div><details style="text-align:left;margin-top:6px"><summary class="note" style="cursor:pointer;font-size:12px">全部條件</summary><ul>${cs.map(c=>[c,0]).concat(ss.map(c=>[c,1])).map(([[h,t,val],sg])=>`<li class="${h?'hit':''} ${sg?'s':''}"><b>${h?'☑':'☐'}</b><span>${esc(t.replace(/^強亮：/,''))}<small>${esc(val)}</small></span></li>`).join('')}</ul></details></div>`).join('')+'<p class="note" style="grid-column:1/-1;margin:4px 0 0">橫條越滿＝越接近亮燈，滿格就是達標。每一層只要有<b>一項</b>達標就亮燈（水溫例外，要三項都達標）；標「強亮」的那項達標會變紅燈。標準可在「資金」分頁調整。</p>';
 const mi=r.n===0?0:r.n<=2?1:r.n<=4?2:3;$$('#t-meter div').forEach((d,i)=>d.classList.toggle('on',i===mi));
 const T=[['常態：指數在年線之上',1/3],['升一檔：跌破年線',1/2],['最高檔：跌破 2 年線',2/3],['冰水成立：依三角型／菱型投入累積存款',null]];
 if(r.tier==null){$('#t-tierwhy').textContent='需要加權收盤與年線';$('#t-dca').textContent='—';$('#t-save').textContent='—'}
 else{const [t,k]=T[r.tier];$('#t-tierwhy').textContent=t+`（每月 ${fmt(s.monthly)} 元）`;$('#t-dca').textContent=k==null?'照常':fmt(s.monthly*k);$('#t-save').textContent=k==null?'投入存款':fmt(s.monthly*(1-k))}
 // reminders
 const rem=[];for(const p of openPos()){const due=p.cycle?addMonths(p.date,+p.cycle):'';const d=daysTo(due);if(d!=null&&d<=14)rem.push(`${p.code} ${p.name||''}：${d<0?'已超過驗收日 '+(-d)+' 天':'距驗收日 '+d+' 天'}（${p.acct==='R'?'右側未延續就時間停損':'左側檢查位階與持有理由'}）`);const now=pq(p).v,stop=num(p.stop);if(now&&stop&&now<=stop)rem.push(`${p.code}：現價已跌破停損價 ${stop}`)}
 $('#t-remind-card').hidden=!rem.length;$('#t-remind').innerHTML=rem.map(x=>`<li>${esc(x)}</li>`).join('');
 // history
 const HID=new Set((S.items['hist-hide']||{}).dates||[]);const sm={};for(const d of Object.keys(S.feed))if(S.feed[d].taiex!=null&&!HID.has(d))sm[d]={...S.feed[d],obs:(o=>o?(o.main||[]).length:'')(((S.obs||{}).days||{})[d])};for(const h of kind('snap'))if(!HID.has(h.date))sm[h.date]={...(sm[h.date]||{}),...h};
 {const rb=$('#b-hist-restore');rb.hidden=!HID.size;rb.textContent=`還原已刪除的 ${HID.size} 筆`;}
 const hs=Object.values(sm).sort((a,b)=>a.date<b.date?1:-1).slice(0,30);
 $('#t-hist').innerHTML=hs.map(h=>{const E=evalAt(h,v),e=E.e;h=E.v;return `<tr><td>${esc(h.date)}</td><td>${fmt(num(h.taiex))}</td><td>${e.z==null?'—':`<span class="pill" style="background:${ZONES[e.z][1]};color:${e.z===0?'#fff':'#0b1433'}">${ZONES[e.z][0]}</span>`}</td><td>${e.n?`${e.n} 層<span class="note" style="display:block;font-size:12px">${e.lamps.filter(x=>x[0]).map(x=>x[2].slice(2)).join('、')}</span>`:'0 層'}</td><td>${fmt(num(h.vix),1)}</td><td>${fmt(num(h.maint),1)}</td><td>${h.obs===''||h.obs==null?'':esc(h.obs)+' 檔'}${(k=>k?`<span class="note" style="display:block;font-size:12px">稍微觀察 ${k} 檔</span>`:'')(((((S.obs||{}).days||{})[h.date]||{}).minor||[]).length)}</td><td>${esc(e.verdict)}</td><td><button type="button" class="hdel" data-hd="${esc(h.date)}" style="min-height:36px;padding:4px 12px">刪除</button></td></tr>`}).join('')||'<tr><td colspan="9" class="note">還沒有紀錄</td></tr>';
}
const Q7=[['黑天鵝還是灰犀牛？','黑天鵝 → 等情緒止血再進場','灰犀牛 → 緩步觀察、放慢節奏'],['系統性還是局部性？','局部性 → 找未受波及的標的','系統性 → 找時間與空間的彈性'],['基本面有沒有被改變？','沒改變 → 超跌機會','有改變 → 等待新平衡'],['現金水位夠嗎？','夠 → 可以分批布局','不夠 → 先保全，再找補資金方式'],['賣壓有沒有開始衰竭？','量縮價平、不再破底 → 準備分批進場','仍在爆量破底 → 等賣壓出完'],['有沒有政策／資金止血？','護盤、降息出現 → 底部確立機率提高','尚未出現 → 放慢節奏'],['我在哪個循環位置？','對應短中長循環 → 用自己的週期定時間軸','混合不清 → 先拆因素再定位']];
const TYPE={1:['急跌型','機會，積極研究；最忌恐慌性停損'],2:['流動性危機','機會但需要勇氣；等賣壓止歇，不要跟著賣'],3:['慢熊型','觀察並拉長週期；降低部位、保留彈性'],4:['局部崩塌型','盡量避開；跌深不是轉機，是出場的最後機會'],5:['轉型陣痛期','觀察並拉長週期，分批布局、邊走邊驗證'],6:['一次性衝擊','機會，積極研究本業與體質']};
function renderLeft(){
 const e=S.items.event||{},f=$('#f-event');
 $('#e-q').innerHTML=Q7.map((q,i)=>`<div style="margin:8px 0"><div style="font-size:15px">${i+1}. ${q[0]}</div><div class="row"><label class="ck"><input type="radio" name="q${i}" value="a" ${e['q'+i]==='a'?'checked':''}>${q[1]}</label><label class="ck"><input type="radio" name="q${i}" value="w" ${e['q'+i]==='w'?'checked':''}>${q[2]}</label></div></div>`).join('');
 for(const el of f.elements){if(el.name&&el.type!=='radio'){if(el.type==='checkbox')el.checked=!!e[el.name];else el.value=e[el.name]??''}}
 $('#e-type').textContent=e.type?`型態${'一二三四五六'[e.type-1]}　${TYPE[e.type][0]}：${TYPE[e.type][1]}`:'';
 const a=Q7.filter((q,i)=>e['q'+i]==='a').length,w=Q7.filter((q,i)=>e['q'+i]==='w').length,sg=['s1','s2','s3'].filter(k=>e[k]).length;
 $('#e-out').textContent=e.type==4?'型態四：排除該標的，不做左側。':(a+w)?`行動 ${a} 題、等待 ${w} 題；轉機訊號 ${sg}／3。`+(w>a?'等待的題目較多，放慢節奏。':sg>=2?'訊號越同時出現越接近臨界點，可依分批計畫進行。':'先分批小量，等更多轉機訊號。'):'';
 // plans
 const s=set(),B=num($('#p-budget').value)||s.budget;if(document.activeElement!==$('#p-budget'))$('#p-budget').value=B;
 const P=[['△ 三角型（指數，向下配置）',[[20,'訊號浮現：加權來到 2 年線，或接近三循環集中點、VIX 升破 40、儀表板一兩格亮、市場開始恐慌。目的是先進場開始參與，不是賺最多'],[30,'續跌加碼：加權來到 5 年線，或下跌延續、訊號增加（VIX 破 45、維持率殺破 140、觀察類股連續缺席），加大力道並積極關注'],[50,'恐慌極點：加權來到 10 年線以下，或儀表板五格幾乎全亮（長週期均線到位、維持率破 135、VIX 50 以上、國安基金進場、三循環集中區）']]],['◇ 菱型（個股）',[[20,'第一批・試單、確認在場內：股價（未還原月 K）落入 5–10 年線的價值位階、一兩個訊號到位時，先投一小批，保持敏感度'],[50,'第二批・主力（風險已被把關、期望值高的甜蜜點）：四個訊號到位（長週期均線＆國安基金、維持率 <140、VIX 40–60、連續沒有觀察類股）、市場最恐慌時投入。投入前回頭用五大面向確認基本面加分項還在：獲利、毛利、庫藏股、護城河沒有壞'],[30,'第三批・回升確認（時間沉澱情緒）：第二批投入超過一個月後，重新確認當初買進理由未改變，且價格已呈現上升趨勢（高於前一批）才投入；期間公司出來說明或開法說會可視為加分']]],['∪ 通用型（左到右）',[[30,'① 試單：跌破非常態，價格落入 5–10 年線'],[30,'② 第二次訊號，而且價格更深'],[20,'③ 帶量突破箱型高點，且高於 ① 進場價'],[20,'④ 創高後拉回主要均線不破']]]];
 $('#p-plans').innerHTML=P.map(([t,rows])=>`<h3>${t}</h3><table><tbody>${rows.map(([p,c])=>`<tr><td style="width:4em"><b>${p}%</b></td><td style="width:7em">${fmt(B*p/100)}</td><td>${c}</td></tr>`).join('')}</tbody></table>`).join('');
 // watchlist
 const W=kind('watch'),TL={'50':'前 50 大','100':'51–100 大','other':'100 名以外'},LG={cap:'權值',grow:'成長',yield:'高殖利率',pb:'淨值比<1'};
 const cnt=o=>W.filter(x=>x.tier===o).length;
 $('#w-mix').textContent=W.length?`名單分布：前 50 大 ${cnt('50')}、51–100 大 ${cnt('100')}、其他 ${cnt('other')}（建議資金比重 50／30／20；選股邏輯權值：成長：高殖利率：淨值比 = 4：3：2：1）`:'';
 $('#w-list').innerHTML=W.map(x=>{const q=['q1','q2','q3'].filter(k=>x[k]).length,w=['w1','w2','w3','w4','w5'].filter(k=>x[k]).length,sg=['s1','s2','s3'].filter(k=>x[k]).length;const ok=x.type!='4'&&q===3&&w===0;const verdict=x.type=='4'?'<span class="bad">排除（型態四）</span>':ok?(sg>=2?'<span class="good">可布局</span>':'<span class="warn">合格，等訊號</span>'):'<span class="bad">不合格</span>';return `<tr><td><b>${esc(x.code)}</b> ${esc(x.name)}${x.note?`<div class="note">${esc(x.note)}</div>`:''}</td><td>${TL[x.tier]||''}</td><td>${LG[x.logic]||''}</td><td>${x.type?'型態'+'一二三四五六'[x.type-1]:'—'}</td><td>${q}/3</td><td>${w}</td><td>${sg}/3</td><td>${verdict}</td><td><button data-ed="watch" data-id="${esc(x.id)}">編輯</button></td></tr>`}).join('')||'<tr><td colspan="9" class="note">還沒有標的</td></tr>';
}
const VOL={'3m':1.5,'6m':1.5,'1y':2,'2y':2,'5y':2.5,'10y':3};
function rcItem(code){return ((S.rcand&&S.rcand.items)||[]).find(x=>x.code===code)}
function openRC(code){const k=rcItem(code);if(!k||!k.ohlcW){alert('這檔還沒有週 K 資料。');return}
 const sym='RC'+code,ds=Object.keys(k.ohlcW).sort(),cl={},oh={};ds.forEach(d=>{const r=k.ohlcW[d];oh[d]=r.slice(0,4);cl[d]=r[3]});
 S.px[sym]={sym,name:k.name,closes:cl,ohlc:oh};KSYM=sym;KNM=(k.name||code)+' '+code+'・右側型態（週K）';KMODE='d';openK()}
function rcSvg(B,x,y,W,H,PR,PT,PB,FS){const k=rcItem(KSYM.slice(2));if(!k)return '';const bw=B.length>1?x(1)-x(0):10,fs=FS*.85,R=W-PR;let o='';
 const idx=d=>{let j=-1;B.forEach((b,i)=>{if(b.d<=d)j=i});return j};
 // volume band
 const vol=B.map(b=>(k.ohlcW[b.d]||[])[4]||0),vm=Math.max(...vol,1),vb=(H-PT-PB)*.16,vy=H-PB;
 vol.forEach((v,i)=>{const a=vol.slice(Math.max(0,i-13),i).filter(Boolean),av=a.length?a.reduce((s,q)=>s+q,0)/a.length:0,big=av&&v>=2*av;o+=`<rect x="${x(i)-bw*.36}" y="${vy-v/vm*vb}" width="${Math.max(.8,bw*.72)}" height="${v/vm*vb}" fill="${big?'#ffb347':'rgba(160,170,210,.35)'}"/>`});
 // box
 const b=k.box;if(b){let i0=idx(b.start);if(i0<0)i0=0;const i1=idx(b.end);if(i1>=0){const seg=B.slice(i0,i1+1),bl=Math.min(...seg.map(q=>q.l));
  o+=`<rect x="${x(i0)-bw/2}" y="${y(b.upper)}" width="${x(i1)-x(i0)+bw}" height="${Math.max(2,y(bl)-y(b.upper))}" fill="rgba(90,169,255,.10)" stroke="rgba(90,169,255,.55)" stroke-dasharray="4 3"/>`;
  o+=`<line x1="${x(i0)-bw/2}" x2="${R}" y1="${y(b.upper)}" y2="${y(b.upper)}" stroke="#ffd166" stroke-width="2" stroke-dasharray="7 4"/>${x(i0)>W*.5?`<text x="${x(i0)-6}" y="${y(b.upper)-5}" font-size="${fs}" fill="#ffd166" text-anchor="end">${esc(b.lab)}</text>`:`<text x="${x(i0)+2}" y="${y(b.upper)-5}" font-size="${fs}" fill="#ffd166">${esc(b.lab)}</text>`}`}}
 // next levels
 (k.next||[]).forEach((n,j)=>{const ys=y(n.v);if(ys<PT-2)return;o+=`<line x1="${x(Math.max(0,idx(b?b.end:B[0].d)))}" x2="${R}" y1="${ys}" y2="${ys}" stroke="#ff8fa3" stroke-width="1.2" stroke-dasharray="2 4"/><text x="${R-4}" y="${ys+fs+2}" font-size="${fs}" fill="#ff8fa3" text-anchor="end">${esc(n.lab)}</text>`});
 // breakout markers: numbered on chart, list at top-left
 const NUM='①②③④⑤⑥';let lst=[];
 (k.bo||[]).forEach((e,j)=>{const i=idx(e.d);if(i<0||B[i].d!==e.d)return;const yy=y(B[i].h)-6-(j%2)*fs*1.1;o+=`<circle cx="${x(i)}" cy="${y(B[i].h)-2}" r="${Math.max(2.5,fs*.22)}" fill="#7CFFB2"/><text x="${x(i)}" y="${yy-4}" font-size="${fs}" fill="#7CFFB2" text-anchor="middle" font-weight="700">${NUM[j]}</text>`;lst.push(`${NUM[j]} ${e.d.slice(5).replace('-','/')} ${e.t}`)});
 if(lst.length){const lh=fs*1.35,bx=8,by=vy-vb-lst.length*lh-14,wd=Math.min(R-16,Math.max(...lst.map(t=>t.length))*fs*.98+12);o+=`<rect x="${bx}" y="${by}" width="${wd}" height="${lst.length*lh+6}" rx="4" fill="rgba(11,20,51,.82)"/>`+lst.map((t,j)=>`<text x="${bx+6}" y="${by+lh*(j+1)-2}" font-size="${fs}" fill="#7CFFB2">${esc(t)}</text>`).join('')}
 return o}
function kNoteRC(){const k=rcItem(KSYM.slice(2))||{};const [p,why]=judge(k);
 return `<div class="note" style="display:flex;gap:12px;flex-wrap:wrap;font-size:12px;margin-top:4px"><span style="color:#ffd166">- - 箱子上緣</span><span style="color:#5aa9ff">▭ 盤整區間</span><span style="color:#ff8fa3">··· 上一層箱子</span><span style="color:#7CFFB2">● 突破事件</span><span style="color:#ffb347">▮ 量 ≥2 倍 13 週均量</span></div>
 <p style="margin:8px 0 4px"><b>判斷：</b>${esc(p)}　<span class="note">${esc(why)}</span></p><p class="note" style="font-size:13px;margin:0">${esc(k.reason||'')}</p><p class="note" style="font-size:12px;margin:6px 0 0">週 K 來源：鉅亨網；最後一根只含 12/14 一天。箱子上緣取該週期內的週線最高（不含最近兩週突破段）。</p>`}
const PW={'3m':1,'6m':1.5,'1y':2,'2y':3,'5y':4,'10y':5},PN={'3m':'3 個月','6m':'6 個月','1y':'1 年','2y':'2 年','5y':'5 年','10y':'10 年'};
function obsGroupHot(g){if(!g)return false;try{const a=obsDays().slice(-5),m={};for(const r of a)for(const it of [...r.main,...r.minor])if(it.g&&(g.includes(it.g)||it.g.includes(g)))m[it.c]=1;return Object.keys(m).length>=2}catch(e){return false}}
function judge(x){const c=num(x.close),u=num(x.upper),vr=num(x.vr),pvr=num(x.pvr),need=VOL[x.period]||1.5,w=PW[x.period]||1;
 const peer=!!x.peer||obsGroupHot(x.group),N=[];let p,why,tp,sc=0;
 const volTxt=vr==null?'量能未填':vr>=need?`量 ${vr} 倍 ≥ 門檻 ${need} 倍`:`量 ${vr} 倍 < 門檻 ${need} 倍`;
 if(x.hi){p='型態三 歷史高後盤整';why='高檔換手：帶量再突破 → 當新的型態二；跌破 → 出場';tp='再平衡資金停利';sc=w*2}
 else if(x.ath){p=peer?'型態二 歷史新高・族群共振':'型態二 歷史新高';why=(peer?'領頭羊創高、族群跟上＝滾水區開端':x.solo?'只有領頭羊動、族群不跟：需注意':'族群是否共振待確認')+'；'+volTxt;tp='移動式均線停利';sc=6+(peer?3:0)+(x.fast?2:0)-(x.solo?4:0)+(vr==null?0:vr>=need?2:-3);
  N.push('買在高點回跌較快：守分批');if(x.fast)N.push('相對強度強，可能成為領頭羊');if(peer)N.push('往外畫圈：產業 → 同集團 → 大題材')}
 else if(c&&u&&c>u){if(vr!=null&&vr>=need){p='型態一 區間新高（帶量突破）';why=`${PN[x.period]||''}箱子突破成立；${volTxt}`;tp='百分比停利';sc=w*2+(vr/need)+(peer?2:0)}else{p='無量突破';why=`不算突破、多半是虛的；${volTxt}`;tp='—';sc=w*0.5}}
 else if(c&&u&&c>=u*0.97){p='型態一 來到上緣（關鍵點）';why=`距上緣 ${((c/u-1)*100).toFixed(1)}%；${volTxt}`+(pvr!=null&&vr!=null?`，前幾次 ${pvr} 倍 → ${vr>pvr?'這次量較大':'這次量沒有比較大'}`:'');tp='—';sc=w+(vr!=null&&vr>=need?1:0)}
 else{p='型態一 醞釀中';why='等待帶量突破上緣'+(x.cyc?'；週期族群：等與多年盤整相稱的大量':'');tp='—';sc=w*0.3}
 if(x.boxvol)N.push('盤整區間曾帶量：創高前的跡象'),sc+=1;
 if(peer&&!x.peer)N.push('觀察類股近 5 日同族群 ≥2 檔（自動）');
 if(x.solo&&!x.ath)N.push('只有領頭羊動，需注意');
 return [p,why,tp,Math.round(sc*10)/10,N]}
function renderRight(){
 {const K=(S.rcand&&S.rcand.skip)||[];if($('#c-skip'))$('#c-skip').innerHTML=K.length?`<details style="margin-top:8px"><summary class="note">觀察類股中未列入右側的（${K.length} 檔）・${esc(S.rcand.upd||'')}</summary>`+K.map(k=>`<p class="note" style="font-size:13px;margin:4px 0"><b>${esc(k.code)} ${esc(k.name)}</b>：${esc(k.why)}</p>`).join('')+'</details>':''}
 const mine=kind('cand'),mc=new Set(mine.map(x=>x.code)),auto=((S.rcand&&S.rcand.items)||[]).filter(x=>!mc.has(x.code)).map((x,k)=>({...x,id:'auto'+k,auto:true}));const C=[...mine,...auto].sort((a,b)=>(judge(b)[3]-judge(a)[3])||((num(b.exp)??-1e9)-(num(a.exp)??-1e9)));
 $('#c-list').innerHTML=C.map((x,i)=>{const [p,why,tp,sc,NT]=judge(x),need=VOL[x.period]||1.5,d=['d1','d2','d3','d4','d5'].filter(k=>x[k]).length;return `<tr><td><b>${esc(x.code)}</b> ${esc(x.name)}<div class="note">${esc(x.group)}</div>${x.auto?`<div class="note" style="color:#ffd166">自動加入：${esc(x.src||'觀察類股')}</div>`:''}${x.ohlcW?`<button type="button" class="kbtn" data-rck="${esc(x.code)}">K線</button>`:''}</td><td>${esc(p)}<div class="note">${esc(why)}</div>${NT.length?`<div class="note" style="color:var(--hot)">${NT.map(esc).join('・')}</div>`:''}<div class="note">優先度 ${sc}（${x.ath&&!x.hi?'歷史新高':esc(PN[x.period]||'')+'箱子'}）</div></td><td>${x.vr?esc(x.vr)+' 倍':'—'}<div class="note">此盤整期門檻 ${need} 倍</div></td><td class="${d===5?'good':'warn'}">${d}/5</td><td>${esc(tp)}</td><td>${x.exp?`第 ${i+1} 名（${esc(x.exp)}%）`:'—'}</td><td>${x.auto?'<span class="note">自動</span>':`<button data-ed="cand" data-id="${esc(x.id)}">編輯</button>`}</td></tr>`+(x.reason?`<tr><td colspan="7" class="note" style="font-size:13px;border-top:0;padding-top:0">理由：${esc(x.reason)}</td></tr>`:'')}).join('')||'<tr><td colspan="7" class="note">還沒有候選</td></tr>';
}
// 現價：優先用每日自動收盤，查不到才用手動填的
function pq(p){const L=S.lv,x=L&&L.s&&L.s[String(p.code||'').trim().toUpperCase()];return x&&x[0]?{v:x[0],chg:x[1],m20:x[2],m60:x[3],d:/^00/.test(p.code)?L.ed||L.d:L.d,auto:true}:{v:num(p.now),auto:false}}
// 每檔要處理的事：lv 2＝馬上看、1＝留意
function posAlert(p){const o=[],q=pq(p),n=q.v,st=num(p.stop),R=p.acct==='R',due=p.cycle?addMonths(p.date,+p.cycle):'',d=daysTo(due);
 if(n==null)o.push([1,'沒有現價','查不到收盤價，請手動填現價']);
 if(st&&n!=null){const g=(n/st-1)*100;if(n<=st)o.push([2,'已跌破停損價',`現價 ${fmt(n,2)}，停損價 ${fmt(st,2)}`]);else if(g<5)o.push([1,'接近停損價',`再跌 ${((1-st/n)*100).toFixed(1)}% 就到 ${fmt(st,2)}`])}
 if(!st)o.push([R?2:1,'沒設停損價',R?'右側部位一定要有停損價':'左側也要寫下認錯的價位']);
 if(R&&n!=null){if(q.m60&&n<q.m60)o.push([2,'跌破季線',`季線 ${fmt(q.m60,2)}，右側規則：停損`]);else if(q.m20&&n<q.m20)o.push([1,'跌破月線',`月線 ${fmt(q.m20,2)}，右側規則：停損`])}
 if(d!=null&&d<=14)o.push([d<0?2:1,d<0?`超過驗收日 ${-d} 天`:`${d} 天後驗收`,R?'右側沒有延續就時間停損':'檢查位階與持有理由']);else if(!p.cycle)o.push([1,'沒填預計週期','填了才會提醒驗收日']);
 return o.sort((a,b)=>b[0]-a[0])}
function alertRows(P,max){const L=P.map(p=>({p,a:posAlert(p)})).filter(x=>x.a.length).sort((x,y)=>y.a[0][0]-x.a[0][0]||y.a.length-x.a.length);
 return {n:L.length,hot:L.filter(x=>x.a[0][0]===2).length,html:L.slice(0,max||99).map(({p,a})=>`<div class="pa ${a[0][0]===2?'hot':''}"><div class="t"><b>${esc(p.name||nameOf(p.code)||p.code)}</b><span class="note">${p.name||nameOf(p.code)?esc(p.code)+'・':''}${p.acct==='L'?'左側':'右側'}</span><button type="button" data-ed="pos" ${p.lots?'data-all="1" ':''}data-id="${esc(p.id)}">編輯</button></div>${a.map(([k,t,w])=>`<div class="r"><i style="background:${k===2?'#ff5a5f':'#f4c542'}"></i><b>${esc(t)}</b><span class="note">${esc(w)}</span></div>`).join('')}</div>`).join('')}}
function renderHome(){const el=$('#rk-pos');if(!el)return;const P=openPos(),A=alertRows(P,3);el.hidden=!A.n;if(!A.n)return;
 el.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center"><h2 style="margin:0">持股要處理的事</h2><span class="note">${A.hot?`<b style="color:#ff5a5f">${A.hot} 檔要馬上看</b>`:'只有提醒'}</span></div>${A.html}<button type="button" data-gohold style="width:100%;margin-top:8px">到持股看全部 ${P.length} 檔${A.n>3?`（還有 ${A.n-3} 檔要處理）`:''}</button>`}
document.addEventListener('click',e=>{if(e.target.closest('[data-gohold]')){location.hash='hold';scrollTo(0,0)}});
function pl(p){const q=num(p.qty)||0,pr=num(p.price)||0,n=num(p.xprice)??pq(p).v;if(n==null)return null;const cost=set().cost/1000*pr*q;return {v:(n-pr)*q-(p.xprice?cost:0),r:(n-pr)/pr*100}}
// 持股：損益橫條＋現價離停損多遠
function holdViz(open){const el=$('#h-viz');if(!el)return;const L=open.map(p=>({p,x:pl(p),st:num(p.stop),now:pq(p).v,pr:num(p.price)})).filter(o=>o.x&&o.pr).sort((a,b)=>b.x.r-a.x.r);if(!L.length){el.innerHTML=open.length?'<p class="note">填入現價後，這裡會顯示損益圖。</p>':'';return}
 const mx=Math.max(5,...L.map(o=>Math.abs(o.x.r))),sum=L.reduce((t,o)=>t+o.x.v,0),cost=L.reduce((t,o)=>t+o.pr*(num(o.p.qty)||0),0),c=v=>v>0?'#ff6b6b':v<0?'#2ecc71':'var(--ink)',sg=(v,d)=>(v>0?'+':'')+fmt(v,d);
 el.innerHTML=`<div style="margin:6px 0"><span class="note">未實現損益</span> <b style="font-size:26px;color:${c(sum)}">${sg(sum)}</b> <b style="color:${c(sum)}">${cost?sg(sum/cost*100,1)+'%':''}</b></div>${L.map(({p,x,st,now})=>{const d=st&&now?(now/st-1)*100:null,W=d==null?0:Math.max(0,Math.min(100,d/20*100)),dc=d==null?'':d<=0?'#ff5a5f':d<5?'#f4c542':'#4fc1c6';return `<div class="hb"><span><b>${esc(p.name||nameOf(p.code)||p.code)}</b> <span class="note">${p.acct==='L'?'左側':'右側'}</span></span>${dvT(x.r,mx,c(x.r))}<b style="color:${c(x.r)}">${sg(x.r,1)}%</b>${d==null?'<span class="note" style="grid-column:1/-1;text-align:left;font-size:12px">沒設停損價</span>':`<span class="note" style="font-size:12px;padding-left:8px">離停損 ${fmt(st,st<100?2:0)}</span><div class="t" style="height:6px"><i style="width:${d<=0?100:W}%;background:${dc}"></i></div><b style="color:${dc};font-size:12px">${d<=0?'已跌破':'還有 '+d.toFixed(1)+'%'}</b>`}</div>`}).join('')}<p class="note" style="font-size:12px;margin:6px 0 0">上條＝損益（右紅賺、左綠賠）；下條＝現價離停損的空間，滿格 20% 以上，黃色＝不到 5%，紅色＝已跌破。現價自動帶入最近收盤價${S.lv?`（${S.lv.d}）`:''}，查不到的才用你填的。</p>`;
 const W=open.filter(p=>num(p.stop)&&num(p.price)),risk=W.reduce((t,p)=>t+(num(p.stop)-num(p.price))*(num(p.qty)||0),0),no=open.length-W.length;el.innerHTML=`<div class="kv" style="grid-template-columns:repeat(3,minmax(0,1fr));margin:6px 0"><div><span class="note">持有</span><div class="big">${open.length} 檔</div></div><div><span class="note">全部跌到停損</span><div class="big" style="font-size:16px;padding:0">${W.length?(risk>0?'仍賺 ':'虧 ')+fmt(Math.abs(risk))+' 元':'—'}</div></div><div><span class="note">沒設停損</span><div class="big" style="${no?'color:#ff5a5f':''}">${no} 檔</div></div></div>`+el.innerHTML}
function renderHold(){
 const P=kind('pos'),open=openPos(),done=P.filter(p=>p.xwhy);
 const row=p=>{const x=pl(p),due=p.cycle?addMonths(p.date,+p.cycle):'',d=daysTo(due),nm=p.name||nameOf(p.code);return `<tr><td><b>${esc(p.code)}</b> ${esc(nm)} <button type="button" class="kmini" data-sk="${esc(p.code)}" data-skn="${esc(nm)}">K</button> <a href="#" data-fund="${esc(p.code)}" class="note" style="font-size:12px">基本面</a></td><td>${esc(p.strat)}${p.batch?'<div class="note">'+esc(p.batch)+'</div>':''}</td><td>${p.lots?'<span class="note">平均</span> ':''}${fmt(num(p.price),2)} × ${fmt(num(p.qty))}${p.lots?p.lots.map(l=>`<div class="lot"><span class="note">${esc((l.date||'').slice(5).replace('-','/'))}　${fmt(num(l.price),2)} × ${fmt(num(l.qty))}</span><button type="button" data-ed="pos" data-id="${esc(l.id)}">編輯</button></div>`).join(''):''}</td><td>${(q=>fmt(q.v,2)+(q.auto?`<div class="note">${q.d.slice(5).replace('-','/')} 收盤</div>`:'<div class="note">手動</div>'))(pq(p))}</td><td class="${x&&x.v<0?'bad':'good'}">${x?fmt(x.v)+'（'+x.r.toFixed(1)+'%）':'—'}</td><td>${due||'—'}${d!=null?`<div class="note ${d<0?'bad':''}">${d<0?'已過 '+(-d)+' 天':'剩 '+d+' 天'}</div>`:''}</td><td>${esc(p.tp)}${p.stop?'<div class="note">停損 '+esc(p.stop)+'</div>':'<div style="color:#ff5a5f;font-weight:700;font-size:12px">沒設停損</div>'}</td><td><div class="row" style="gap:6px"><button type="button" data-ed="pos" ${p.lots?'data-all="1" ':''}data-id="${esc(p.id)}">編輯</button><button type="button" data-addlot="${esc(p.id)}">加碼</button></div></td></tr>`};
 const emp=n=>`<tr><td colspan="${n}" class="note">沒有部位</td></tr>`;
 $('#h-left').innerHTML=open.filter(p=>p.acct==='L').map(row).join('')||emp(8);
 $('#h-right').innerHTML=open.filter(p=>p.acct==='R').map(row).join('')||emp(8);
 try{holdViz(open)}catch(e){console.error(e)}
 {const A=alertRows(open),el=$('#h-todo');if(el)el.innerHTML=A.n?`<h3>要處理的事</h3>${A.html}`:open.length?'<p class="good">目前沒有要處理的事。</p>':''}
 const warn=[];
 for(const p of open){if(p.acct==='L'&&/型態/.test(p.strat))warn.push(`${p.code} 是右側型態卻放在左側帳戶：右側虧損不得轉成左側「長期投資」。`);if(p.acct==='R'){const x=pl(p),due=p.cycle?addMonths(p.date,+p.cycle):'';if(x&&x.v<0&&daysTo(due)!=null&&daysTo(due)<0)warn.push(`${p.code} 右側部位超過週期仍虧損：照右側規則時間停損，不動用左側資金攤平。`)}}
 const codes={};open.forEach(p=>{(codes[p.code]=codes[p.code]||new Set()).add(p.acct)});for(const [c,s] of Object.entries(codes))if(s.size>1)warn.push(`${c} 同時在左右帳戶：兩邊理由不能混用，各自照各自的規則。`);
 $('#h-warn').innerHTML=warn.map(w=>`<p class="bad" style="margin:4px 0">${esc(w)}</p>`).join('');
 const withPl=open.map(p=>({p,x:pl(p)})).filter(o=>o.x);const win=withPl.filter(o=>o.x.v>0).sort((a,b)=>b.x.v-a.x.v),lose=withPl.filter(o=>o.x.v<0).sort((a,b)=>a.x.v-b.x.v);
 $('#h-pair').innerHTML=win.length&&lose.length?`<p>獲利 <b>${esc(win[0].p.code)}</b>（+${fmt(win[0].x.v)}）了結部分，同步停損虧損 <b>${esc(lose[0].p.code)}</b>（${fmt(lose[0].x.v)}）。換回的現金：轉到勝率更高的新標的，或回補績效好的部位。</p>`:'<p class="note">目前沒有可配對的獲利與虧損部位。</p>';
 $('#h-closed').innerHTML=done.map(p=>{const x=pl(p),nm=p.name||nameOf(p.code);return `<tr><td><b>${esc(p.code)}</b> ${esc(nm)} <button type="button" class="kmini" data-sk="${esc(p.code)}" data-skn="${esc(nm)}">K</button> <a href="#" data-fund="${esc(p.code)}" class="note" style="font-size:12px">基本面</a></td><td>${p.acct==='L'?'左側':'右側'}</td><td>${esc(p.date)} @ ${esc(p.price)}</td><td>${esc(p.xdate)} @ ${esc(p.xprice)}<div class="note">${fmt(num(p.qty))} 股${p.from?'・部分出場':''}</div></td><td class="${x&&x.v<0?'bad':'good'}">${x?fmt(x.v):'—'}</td><td>${esc(p.xwhy)}</td><td><button data-ed="pos" data-id="${esc(p.id)}">編輯</button></td></tr>`}).join('')||emp(7);
}
function renderMoney(){
 const s=set(),{v}=merged(),r=evaluate(v);
 const C=kind('cash').sort((a,b)=>a.ym<b.ym?1:-1),TN=['常態','升一檔','最高檔','冰水'],K=[1/3,1/2,2/3,null];
 $('#m-cash').innerHTML=C.map(c=>{const t=c.tier??0,k=K[t];return `<tr><td>${esc(c.ym)}</td><td>${fmt((num(c.inc)||0)-(num(c.exp)||0))}</td><td>${TN[t]}</td><td>${k==null?'照常':fmt(s.monthly*k)}</td><td>${k==null?'投入存款':fmt(s.monthly*(1-k))}</td><td>${fmt(num(c.r2l))}</td></tr>`}).join('')||'<tr><td colspan="6" class="note">還沒有紀錄</td></tr>';
 const done=kind('pos').filter(p=>p.xwhy&&p.xprice);let rev=0,gp=0,cost=0,w=0;for(const p of done){const q=num(p.qty)||0;rev+=num(p.xprice)*q;const c=s.cost/1000*num(p.price)*q;cost+=c;const g=(num(p.xprice)-num(p.price))*q-c;gp+=g;if(g>0)w++}
 $('#m-pl').innerHTML=[['出手次數',fmt(done.length)],['營收（賣出總額）',fmt(rev)],['交易成本',fmt(cost)],['營業毛利',fmt(gp)],['毛利率',rev?(gp/rev*100).toFixed(1)+'%':'—'],['勝率',done.length?(w/done.length*100).toFixed(0)+'%':'—']].map(([a,b])=>`<div><span class="note">${a}</span><div class="big">${b}</div></div>`).join('');
 const bs=S.items.bs||{};const fb=$('#f-bs');for(const el of fb.elements)if(el.name&&el!==document.activeElement)el.value=bs[el.name]??'';
 const mv=a=>kind('pos').filter(p=>!p.xwhy&&p.acct===a).reduce((t,p)=>t+(pq(p).v??num(p.price)??0)*(num(p.qty)||0),0);
 const A=mv('L')+mv('R')+['reserve','home','lcash','rcash'].reduce((t,k)=>t+(num(bs[k])||0),0),D=['d1','d2','d3'].reduce((t,k)=>t+(num(bs[k])||0),0);
 $('#m-bs').innerHTML=[['左側部位市值',fmt(mv('L'))],['右側部位市值',fmt(mv('R'))],['總資產',fmt(A)],['總負債',fmt(D)],['淨資產',fmt(A-D)]].map(([a,b])=>`<div><span class="note">${a}</span><div class="big">${b}</div></div>`).join('');
 const fs=$('#f-set');for(const el of fs.elements)if(el.name&&el!==document.activeElement)el.value=s[el.name];
 $('#bk-where').textContent=base?'資料已同步到你的 Claude 帳號，電腦與手機登入同一帳號都看得到；仍建議定期複製備份。':'目前資料只存在這台裝置的瀏覽器。換裝置或清除資料會遺失，請定期複製備份。';
}
function stampCards(){
 const lk=o=>o?Object.keys(o).sort().pop():null,mx=a=>a.filter(Boolean).sort().pop()||null;
 const dF=mx(Object.keys(S.feed||{}).filter(d=>S.feed[d]&&S.feed[d].taiex!=null));
 const pxD=(...a)=>mx(a.map(k=>lk(S.px&&S.px[k]&&S.px[k].closes)));
 const fD=mx(Object.values(S.f||{}).map(x=>x&&(x.cdate||x.date)));
 const rvM=mx(Object.values(S.rv||{}).map(x=>x&&x.m&&x.m[x.m.length-1]));
 const leadD=S.lead&&S.lead.d?S.lead.d[S.lead.d.length-1]:null,brD=S.breadth&&S.breadth.d?S.breadth.d[S.breadth.d.length-1]:null;
 const R=[['市場風險總評',dF],['建議：留在',dF],['資金轉往',dF],['評分明細',dF],['近 3 年分數',leadD],['全球金融訊號',pxD('VIX','SPX','SOX','IXIC','DJI','DXY','TNX','GOLD','OIL')],['五層儀表板',dF],['過渡帶判斷',dF],['修復訊號',dF],['此刻重點',dF],['從訊號到行動',dF],
  ['法人資金泡泡圖',S.flow&&S.flow.upd],['今日盤勢',(latestFeed()||{}).date],['新題材偵測',S.hot&&S.hot.upd],['RS 強勢股',S.rs&&S.rs.date],['RS 提前轉強',S.rs&&S.rs.date],['族群輪動',S.rot&&S.rot.upd],['月營收動能',rvM&&'營收 '+rvM],['國際領先轉弱',pxD('SOX','IXIC','SPX','KOSPI','TNX')],['台股內部健康度',mx([brD,S.otcma&&S.otcma.date])],['櫃買領先訊號',leadD],
  ['台股前 50 大權值股與外資',mx([fD,dF])],['左側的第一步',pxD('TAIEX')],['無觀察類股天數',S.obs&&S.obs.upd],['今日觀察類股',S.obs&&S.obs.upd],['族群性',S.obs&&S.obs.upd],['個股出現紀錄',S.obs&&S.obs.upd],['每日紀錄',S.obs&&S.obs.upd],
  ['前 50 大權值股水溫',fD],['冰水名單',fD],['冷水名單',fD],['50 檔明細',fD],['右側候選與型態判定',dF]];
 for(const h of document.querySelectorAll('.card h2')){
  if(h.dataset.t==null||h.id)h.dataset.t=[...h.childNodes].filter(n=>!(n.classList&&n.classList.contains('upd'))).map(n=>n.textContent).join('').trim();const t=h.dataset.t,m=h.id==='t-play-title'?[0,dF]:R.find(r=>t.startsWith(r[0]));if(!m)continue;
  let sp=h.querySelector('.upd');if(!sp){sp=document.createElement('span');sp.className='upd';sp.style.cssText='font-size:12px;font-weight:400;color:#8a93b8;margin-left:8px;white-space:nowrap';h.appendChild(sp)}
  const v=m[1];sp.textContent=v?(String(v).startsWith('營收')?String(v).replace(/-(\d+)$/,'/$1'):'更新 '+String(v).slice(5).replace('-','/')):'無資料'}}
function render(){const mv=merged().v;renderW50();setTimeout(()=>{try{renderRisk();renderRiskHist()}catch(e){console.error(e)}},0);try{renderETF()}catch(e){console.error(e)}try{renderPulse()}catch(e){console.error(e)}try{renderFrame(mv)}catch(e){console.error(e)}try{renderObs()}catch(e){console.error(e)}renderFive(mv);renderUS(mv);renderW20(mv);renderLead();renderIntl();renderInner();try{renderRev()}catch(e){console.error(e)}renderToday();renderLeft();renderRight();renderHold();renderMoney();try{renderFlow()}catch(e){console.error(e)}try{renderHot()}catch(e){console.error(e)}try{renderRS()}catch(e){console.error(e)}try{renderEarly()}catch(e){console.error(e)}setTimeout(()=>{try{addKBtns();addRsTags()}catch(e){}},0);setTimeout(()=>{try{stampCards()}catch(e){console.error(e)}},0)}


// ---------- GitHub 版：讀 data/feed/bundle.json ----------
const VIEWS=[];function route(){}
function ingest(docs){S.feed={};S.px={};S.fq={};S.bk={};S.rv={};S.f={};
 for(const [id,o] of Object.entries(docs)){if(!o)continue;
  if(id.startsWith('px-'))S.px[id.slice(3)]=o;else if(id.startsWith('fq-'))S.fq[id.slice(3)]=o;else if(id.startsWith('bk-'))S.bk[id.slice(3)]=o;else if(id.startsWith('rv-'))S.rv[id.slice(3)]=o;else if(id.startsWith('f-'))S.f[id.slice(2)]=o;
  else if(id==='s50')S.s50=o;else if(id==='otcma')S.otcma=o;else if(id==='lead')S.lead=o;else if(id==='rot')S.rot=o;else if(id==='w50')S.w50=o;else if(id==='b50')S.b50=o;else if(id==='obs')S.obs=o;else if(id==='hot')S.hot=o;else if(id==='rs')S.rs=o;else if(id==='rcand')S.rcand=o;else if(id==='flow')S.flow=o;else if(id==='chips')S.chips=o;else if(id==='breadth')S.breadth=o;else if(id==='act')S.act=o;else if(id==='top20')S.top20=o;else if(id.startsWith('d-'))S.feed[id.slice(2)]=o}
 for(const [k,p] of Object.entries(S.bk))S.px['BK'+k]={sym:'BK'+k,name:p.name,closes:Object.fromEntries(Object.entries(p.ohlcW||{}).map(([d,r])=>[d,r[3]])),ohlc:p.ohlcW||{}}}
function tabRender(){const mv=merged().v;for(const f of (window.TAB_CALLS||[])){try{f(mv)}catch(e){console.error(e)}}try{stampCards()}catch(e){console.error(e)}try{addKBtns();addRsTags()}catch(e){console.error(e)}
 try{parent.postMessage({tab:document.body.dataset.tab,upd:window.FEED_UPD||''},'*')}catch(e){}}
window.__GH=true;(async()=>{try{const r=await fetch('data/feed/bundle.json',{cache:'no-cache'});const j=await r.json();window.FEED_UPD=j.upd;ingest(j.docs)}catch(e){console.error('feed',e)}tabRender()})();
