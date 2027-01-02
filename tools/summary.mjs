// 用網頁本身的判斷程式產生每日摘要（與網頁數字一致），寫到 data/feed/summary.json
import fs from 'fs';
import path from 'path';
import { JSDOM, VirtualConsole } from 'jsdom';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const bundle = fs.readFileSync(path.join(ROOT, 'data/feed/bundle.json'), 'utf8');
let html = fs.readFileSync(path.join(ROOT, 'risk.html'), 'utf8');
html = html.replace(/<link[^>]+stylesheet[^>]*>/g, '').replace(/<script src="assets\/core\.js[^"]*"><\/script>/, () => '<script>' + fs.readFileSync(path.join(ROOT, 'assets/core.js'), 'utf8').replace(/<\/script/g, () => '<\\/script') + '</script>');
const vc = new VirtualConsole();
vc.on('jsdomError', e => console.error('jsdom', e.message));
const dom = new JSDOM(html, {
  runScripts: 'dangerously', url: 'https://example.org/risk.html', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) {
    w.fetch = async () => ({ ok: true, json: async () => JSON.parse(bundle), text: async () => bundle });
    w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    w.ResizeObserver = class { observe() {} disconnect() {} };
    w.scrollTo = () => {};
  }
});
await new Promise(r => setTimeout(r, 4000));
const out = dom.window.eval(`(()=>{
 const T=s=>{const e=document.querySelector(s);return e?e.textContent.replace(/\\s+/g,' ').trim():''};
 const x=riskCalc(),v=x.v,P=postureNow(x.score,v.date||'').n;
 let cy=null;try{const L=leadSeries();cy=cyc3Arr(L.d.map((d,i)=>[d,L.tx[i]]))}catch(e){}
 let ob=null;try{ob=obsStreak()}catch(e){}
 let ol=null;try{ol=otcLight()}catch(e){}
 let tg=[];try{tg=topGroups(5).map(t=>({n:t.g.n,hot:!!(t.o.sig&&t.o.sig.hot),c:RCAT[t.o.c][0],r4:t.o.r4}))}catch(e){}
 let br=null;try{const IC=innerCalc();br=IC&&IC.br?{y:!!IC.br.ylw,r:!!IC.br.red}:null}catch(e){}
 let rp=null;try{const R=repairCalc();rp={stage:R.stage,lack:R.lack,g:R.g.map(g=>g.up+'/'+g.n)}}catch(e){}
 const adv=[...document.querySelectorAll('#rk-adv li')].map(li=>li.textContent.trim());
 return {date:v.date,score:x.score,posture:P,label:riskLabel(x.score)[0],items:x.I.map(i=>[i.nm,i.sc,i.val]),
  trans:T('#tr-tag'),adv,cyc:cy?{lows:cy.lows,all:cy.all}:null,rp,br,obs:ob?ob.n:null,otc:ol?ol[1]:null,top:tg,
  v:{cf:v.cf||null,taiex:v.taiex,maint:v.maint,vix:v.vix,twvix:v.twvix,limitDown:v.limitDown,fiNet:v.fiNet,fiStreak:v.fiStreak,fiFut:v.fiFut,fund:v.fund}}})()`);
// 新題材（市值 ≥100 億）
const hot = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/feed/hot.json'), 'utf8'));
let rsd={};try{rsd=JSON.parse(fs.readFileSync(path.join(ROOT, 'data/feed/rs.json'), 'utf8'))}catch(e){}
out.early=(rsd.early||[]).filter(x=>!x.brk).slice(0,5).map(x=>x.n||x.c);
out.hot = (hot.flags || []).map(f => ({ ind: f.ind, s: f.s.filter(x => !x.in && (x.cap || 0) >= 100).map(x => x.n) })).filter(f => f.s.length >= 3);
// 前一交易日分數（比較用）
const prev = fs.existsSync(path.join(ROOT, 'data/feed/summary.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data/feed/summary.json'), 'utf8')) : null;
const p1 = prev && prev.date !== out.date ? prev : (prev && prev.prev) || null;
out.prev = p1 ? { date: p1.date, score: p1.score, posture: p1.posture, stage: p1.rp ? p1.rp.stage : (p1.stage ?? null) } : null;
out.stage = out.rp ? out.rp.stage : null;
const f = (n, d = 0) => n == null ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const V = out.v, L = [];
const warn = [];
if (out.cyc && out.cyc.all) warn.push('🔴 加權出現三循環集中點（短中長循環同時走到低點）：非常態左側時機區域，請搭配五層儀表板');
const SN = ['尚未止跌', '第一階段：止跌', '第二階段：修復', '第三階段：確認上攻'];
if (out.prev && out.prev.stage != null && out.stage != null && out.prev.stage !== out.stage) warn.push(`${out.stage > out.prev.stage ? '🟢' : '⚠'} 修復訊號：${SN[out.prev.stage]} → ${SN[out.stage]}`);
if (out.prev && out.prev.posture !== out.posture) warn.push(`⚠ 建議姿態改變：${out.prev.posture} → ${out.posture}`);
if (out.br && out.br.r) warn.push('🔴 紅燈：權值股背離＋櫃買跌破季線，開始減碼、拉高現金');
else if (out.br && out.br.y) warn.push('🟡 黃燈：權值股快速轉弱、指數還撐著，停止追高、檢查持股');
if (V.maint != null && V.maint < 140) warn.push(`⚠ 融資維持率 ${f(V.maint, 1)}%，低於 140%，斷頭壓力升高`);
if (V.fund === false) warn.push('⚠ 國安基金狀態：未進場');
L.push(`【每日市場摘要 ${out.date}】`);
warn.forEach(w => L.push(w));
L.push(`風險總評 ${out.score} 分（${out.label}）・建議${out.posture}${out.prev ? `（前一日 ${out.prev.score}）` : ''}`);
if (out.rp) L.push(`修復訊號：${SN[out.rp.stage]}（止跌 ${out.rp.g[0]}・修復 ${out.rp.g[1]}・確認 ${out.rp.g[2]} 改善）${out.rp.lack.length ? `，到下一階段還差：${out.rp.lack.join('；')}` : ''}。操作以建議姿態「${out.posture}」為準`);
L.push(`過渡帶：${out.trans || '—'}・觀察類股連續 ${out.obs ?? '—'} 天沒有`);
L.push(`加權 ${f(V.taiex, 0)}・維持率 ${f(V.maint, 1)}%${V.cf && V.cf.maint ? '（' + V.cf.maint.slice(5).replace('-', '/') + '）' : ''}・跌停 ${V.limitDown ?? '—'}・VIX 美 ${f(V.vix, 1)}／台 ${f(V.twvix, 1)}`);
L.push(`外資 ${V.fiNet == null ? '—' : (V.fiNet > 0 ? '買超 ' : '賣超 ') + f(Math.abs(V.fiNet), 1) + ' 億'}（連 ${Math.abs(V.fiStreak || 0)} ${V.fiStreak > 0 ? '買' : '賣'}）・期貨淨 ${f(V.fiFut)} 口`);
L.push(`三循環：${out.cyc ? out.cyc.lows + '／3 走到低點' : '—'}・櫃買${out.otc || '—'}`);
if (out.top.length) L.push('族群前 5：' + out.top.map(t => `${t.n}${t.hot ? '（有量）' : ''}`).join('、'));
if (out.early.length) L.push('RS 提前轉強（尚未突破）：' + out.early.join('、'));
if (out.hot.length) L.push('新題材偵測（≥100 億）：' + out.hot.slice().sort((a, b) => b.s.length - a.s.length).slice(0, 4).map(h => `${h.ind} ${h.s.length} 檔`).join('、') + (out.hot.length > 4 ? ` 等 ${out.hot.length} 個產業` : ''));
if (out.adv[0]) L.push('建議：' + out.adv[0]);
out.text = L.join('\n');
out.built = new Date().toISOString();
fs.writeFileSync(path.join(ROOT, 'data/feed/summary.json'), JSON.stringify(out));
console.log(out.text);
