#!/usr/bin/env python3
"""產生 Claude 版網頁：src/app.html ＋ breadth.html（廣度與維持率分頁）→ 單一 HTML。
用法：python3 tools/claude_web.py 輸出路徑
股票分頁取自 stock.html，歷史 K 線檔由 tools/claude_stk.py 產生。
廣度分頁直接取自 breadth.html，放在 shadow DOM 裡，樣式與程式都不會互相干擾；要改就改 breadth.html。"""
import json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rd = lambda p: open(os.path.join(ROOT, p), encoding='utf-8').read()
A, B = rd('src/app.html'), rd('breadth.html')


def one(s, a, b, cnt=1):
    assert s.count(a) == cnt, (s.count(a), a[:80])
    return s.replace(a, b)


css = re.search(r'<style>(.*?)</style>', B, re.S).group(1)
html = re.search(r'<main>(.*?)</main>', B, re.S).group(1)
js = re.search(r'</main>\s*<script>(.*?)</script>', B, re.S).group(1)

# 樣式
css = css.replace(':root{', ':host{')
css = re.sub(r'\nhtml\{[^\n]*', '', css)
css = re.sub(r'\nbody\{[^\n]*', '\n:host{display:block;color:var(--tx);font:15px/1.6 system-ui,-apple-system,"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif}', css)
css = css.replace('padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)', '')
css = one(css, 'main{max-width:1200px;margin:0 auto;padding:16px 12px 32px}', '.bdroot{padding:0 0 24px}')
css = one(css, 'position:sticky;top:0;', 'position:sticky;top:var(--hdh,0px);')
html = one(html, '<h1>台股市場廣度儀表板<span class="demo">示範資料</span></h1>', '<h1>廣度與維持率<span class="demo" style="display:none"></span></h1>')
html = re.sub(r'<p class="sub">.*?</p>', '<p class="sub">讀取資料中…</p>', html)

# 程式
js = one(js, "const $=s=>document.querySelector(s);", "const $=s=>root.querySelector(s);")
js = one(js, 'getComputedStyle(document.documentElement)', 'getComputedStyle(root.host)')
js = js.replace('document.querySelectorAll(', 'root.querySelectorAll(')
js = one(js, "document.body.classList.toggle('notip'", "root.querySelector('.bdroot').classList.toggle('notip'")
js = re.sub(r'function makeDemo\(\)\{.*?\n return A\}', 'function makeDemo(){return[]}', js, flags=re.S)
js = one(js, "window.addEventListener('resize',fit);", "window.addEventListener('resize',()=>{if(n&&root.host.offsetWidth)fit()});")
js = js[:js.index('async function loadData(){')] + r'''
let busy=false,at=0;
const getDoc=async id=>{
 if(window.__bdGet)return window.__bdGet(id);
 let q;for(let i=0;i<60&&!(q=window.__bdDb&&window.__bdDb());i++)await new Promise(r=>setTimeout(r,250));
 if(!q)throw new Error('no db');
 const s=await q.doc('kline/'+id).get();return s.exists?s.data():null};
async function loadData(){
 if(busy||Date.now()-at<6e5)return;busy=true;
 try{
  const ys=[];for(let y=2018;y<=new Date().getFullYear();y+=2)ys.push(y);
  const parts=(await Promise.all(ys.map(y=>getDoc('BD-'+y)))).filter(Boolean),days=[];
  for(const p of parts){const K=Object.keys(p.f);for(let i=0;i<p.n;i++){const o={};for(const k of K)o[k]=p.f[k][i];o.cnt=o.cnt?String(o.cnt).split(',').map(Number):null;days.push(o)}}
  if(days.length<30)throw new Error('empty');
  at=Date.now();
  const Z=days[days.length-1];if(n&&D[n-1].t===Z.t&&D[n-1].est===Z.est)return;
  calcMom(days);calcIce(days);calcLong(days);D=days.filter(x=>x.t>=SHOW_FROM);IS_DEMO=false;n=D.length;
  $('#mkbar').style.display=D[n-1].u1!=null?'':'none';
  $('.sub').textContent='資料至 '+D[n-1].t+'｜來源：證交所、櫃買中心公開資料（由 GitHub 版同步）';
  summary();setView(n-252,n);fit();
 }catch(e){console.error(e);if(!n)$('.sub').textContent='資料讀取失敗，請重新整理頁面再試一次。'}
 finally{busy=false}
}
return{show(){const h=document.querySelector('header');root.host.style.setProperty('--hdh',(h?h.offsetHeight:0)+'px');if(n)fit();loadData()}};
'''

A = one(A, '</a><a href="#today" data-v="today">', '</a><a href="#breadth" data-v="breadth"><span>廣度<span class="bdl">與維持率</span></span></a><a href="#today" data-v="today">')
A = one(A, "const VIEWS=['risk','today',", "const VIEWS=['risk','breadth','today',")
A = one(A, "addEventListener('hashchange',route);", "addEventListener('hashchange',route);\nwindow.__bdDb=()=>typeof db==='undefined'?null:db;window.__bdFar=()=>num(set().far);window.__bdShow=()=>{if(location.hash==='#breadth'&&window.__bd)window.__bd.show()};addEventListener('hashchange',()=>requestAnimationFrame(window.__bdShow));")
tpl = '<style>' + css + '</style><div class="bdroot">' + html + '</div>'
sec = '<style>@media(max-width:1100px){.bdl{display:none}}</style>\n<section class="view" id="v-breadth"><div id="bdhost"></div><template id="bdtpl">' + tpl + '</template></section>\n'
A = one(A, '<section class="view" id="v-tw">', sec + '<section class="view" id="v-tw">')
# ---------- 股票分頁（取自 stock.html，放在 shadow DOM）----------
T = rd('stock.html')
tc = re.search(r'<style>(.*?)</style>', T, re.S).group(1)
th = re.search(r'<main>(.*?)</main>', T, re.S).group(1)
tj = re.search(r'</main>\s*<script>(.*?)</script>', T, re.S).group(1)
tc = one(tc, ':root{color-scheme', ':host{color-scheme')
tc = one(tc, 'html,body{margin:0;height:100%}\n', '')
tc = one(tc, 'body{background:#060b22;', ':host{display:block;position:relative;height:calc(100dvh - var(--hdh,60px) - var(--nvh,0px));background:#060b22;')
tc = one(tc, 'main{height:100%;display:grid', '.stkm{height:100%;display:grid')
tc = one(tc, 'main{display:block}', '.stkm{display:block}')
tc = one(tc, 'position:fixed;inset:0;z-index:5', 'position:absolute;inset:0;z-index:2')
tc = one(tc, 'body.v #C', '.v #C')
tj = one(tj, 'const $=s=>document.querySelector(s)', 'const $=s=>root.querySelector(s)')
tj = one(tj, "document.querySelectorAll('.row.on')", "root.querySelectorAll('.row.on')")
tj = one(tj, 'document.querySelector(`.row', 'root.querySelector(`.row')
tj = tj.replace('document.body.classList', "$('.stkm').classList")
tj = one(tj, "addEventListener('keydown',e=>{if(/INPUT|SELECT/.test(e.target.tagName))return;", "addEventListener('keydown',e=>{if(!root.host.offsetWidth||document.querySelector('dialog[open]')||/INPUT|SELECT|TEXTAREA/.test(e.composedPath()[0].tagName))return;")
i, j = tj.index('/*SRC'), tj.index('/*SRC_END*/')
tj = tj[:i] + r'''/*SRC：Claude 版。2026/11 以前＝網頁附帶的檔案（不變）；之後＝資料庫 kline/S-*，每個交易日新增一份*/
const SRC=(()=>{const mem={},DB=async()=>{let q;for(let i=0;i<60&&!(q=window.__bdDb&&window.__bdDb());i++)await new Promise(r=>setTimeout(r,250));if(!q)throw new Error('no db');return q};
 const doc=async id=>{const s=await(await DB()).doc(id).get();return s.exists?s.data():null};
 // 讀過的日檔、月檔存在瀏覽器（IndexedDB），下次只讀新的那一天
 const idb=new Promise(r=>{try{const q=indexedDB.open('stk',1);q.onupgradeneeded=()=>q.result.createObjectStore('k');q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}catch(e){r(null)}});
 const kv=async(m,k,v)=>{const d=await idb;if(!d)return;return new Promise(r=>{try{const s=d.transaction('k',m).objectStore('k'),q=v===undefined?s.get(k):s.put(v,k);q.onsuccess=()=>r(q.result);q.onerror=()=>r()}catch(e){r()}})};
 const keep=(key,id,ok,rev=I.rev)=>mem[key]||(mem[key]=(async()=>{const k=rev+'/'+key;let v=await kv('readonly',k);if(!v){v=await doc('kline/'+id);if(!v||!ok(v)){delete mem[key];return null}kv('readwrite',k,v)}return v})().catch(e=>{console.error(e);delete mem[key];return null}));
 // 清掉用不到的舊檔
 const tidy=async i=>{const d=await idb;if(!d)return;const ok=new Set(['meta'+i.mh,'quote'+i.qh,...i.d.map(x=>'d'+x)]);try{const s=d.transaction('k','readwrite').objectStore('k'),q=s.getAllKeys();q.onsuccess=()=>q.result.forEach(k=>{const n=String(k).slice(i.rev.length+1);if(!String(k).startsWith(i.rev+'/')||!ok.has(n)&&!i.m.some(m=>n.startsWith('m'+m)))s.delete(k)})}catch(e){}};
 const file=p=>mem[p]||(mem[p]=fetch(p).then(r=>r.ok?r.json():null).catch(()=>{delete mem[p];return null}));
 return{load:async()=>{const i=await doc('kline/S-idx');if(!i)throw new Error('stk');const [m,q]=await Promise.all([keep('meta'+i.mh,'S-meta',()=>true,i.rev),keep('quote'+i.qh,'S-quote',()=>true,i.rev)]);if(!m||!q)throw new Error('stk');tidy(i);return[i,m,q]},lead:()=>doc('feed/lead'),
  async recent(c){const k=Math.floor(CRC(c)%40/4),[m,d]=await Promise.all([Promise.all(I.m.map(x=>keep(`m${x}-${k}`,`S-m-${x}-${k}`,()=>true))),Promise.all(I.d.map((x,i)=>keep('d'+x,'S-d-'+String(i).padStart(2,'0'),v=>v.d===x)))]);return rows(m,d,c)},
  async older(c){const f=n=>file(`stk/${I.pack}/${n}.json`),[cal,p]=await Promise.all([f('cal'),f('P'+String(CRC(c)%I.pn).padStart(3,'0'))]);return p?unpack(p[c],cal):[]}}})();
''' + tj[j:]
tj = one(tj, "try{parent.postMessage({tab:'stock',upd:Q.d},'*')}catch(e){}", '')
tj = one(tj, 'boot();\n', '''let at=0;window.__stk={kline,show(){const h=document.querySelector('header'),n=document.querySelector('nav.tabs'),s=root.host.style;s.setProperty('--hdh',(h?h.offsetHeight:0)+'px');s.setProperty('--nvh',(n&&getComputedStyle(n).position==='fixed'?n.offsetHeight:0)+'px');if(Date.now()-at>6e5){at=Date.now();boot()}else{nav();draw()}}};
''')
assert tj.lstrip().startswith('(()=>{')
tj = tj.replace('(()=>{', "(()=>{const root=document.getElementById('stkhost').attachShadow({mode:'open'});root.appendChild(document.getElementById('stktpl').content.cloneNode(true));", 1)
A = one(A, '<a href="#right" data-v="right">', '<a href="#stock" data-v="stock">股票</a><a href="#right" data-v="right">')
A = one(A, "'w50','hold'", "'w50','stock','hold'")
A = one(A, "window.__bd.show()};", "window.__bd.show();if(location.hash==='#stock'&&window.__stk)window.__stk.show();const t=document.querySelector('nav.tabs a[aria-current]');if(t)t.parentNode.scrollLeft=t.offsetLeft-t.parentNode.clientWidth/2+t.offsetWidth/2};addEventListener('resize',()=>{if(location.hash==='#stock')window.__bdShow()});")
sec = '''<style>#v-stock{margin:-16px}body:has(#v-stock.on){padding-bottom:0}
@media(max-width:760px){nav.tabs{justify-content:flex-start;overflow-x:auto;scrollbar-width:none}nav.tabs::-webkit-scrollbar{display:none}nav.tabs a,nav.tabs a[data-v=today]{flex:1 0 auto;min-width:46px;padding-inline:6px}body:has(#v-stock.on) main{padding-bottom:0}}</style>
<section class="view" id="v-stock"><div id="stkhost"></div><template id="stktpl"><style>''' + tc + '</style><div class="stkm">' + th + '</div></template></section>\n'
A = one(A, '<section class="view" id="v-right">', sec + '<section class="view" id="v-right">')
i = A.rindex('</body>')
A = A[:i] + '<script>' + tj + '</script>\n' + A[i:]
i = A.rindex('</body>')
A = A[:i] + "<script>\nwindow.__bd=(()=>{const root=document.getElementById('bdhost').attachShadow({mode:'open'});root.appendChild(document.getElementById('bdtpl').content.cloneNode(true));\n" + js + "\n})();window.__bdShow();\n</script>\n" + A[i:]
open(sys.argv[1], 'w', encoding='utf-8').write(A)
print('claude 版', len(A))
