#!/usr/bin/env python3
"""產生 Claude 版網頁：src/app.html ＋ breadth.html（廣度與維持率分頁）→ 單一 HTML。
用法：python3 tools/claude_web.py 輸出路徑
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
  for(const p of parts){const K=Object.keys(p.f);for(let i=0;i<p.n;i++){const o={};for(const k of K)o[k]=p.f[k][i];o.cnt=String(o.cnt).split(',').map(Number);days.push(o)}}
  if(days.length<30)throw new Error('empty');
  at=Date.now();
  if(n&&D[n-1].t===days[days.length-1].t)return;
  calcMom(days);D=days.filter(x=>x.t>=SHOW_FROM);IS_DEMO=false;n=D.length;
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
A = one(A, "addEventListener('hashchange',route);", "addEventListener('hashchange',route);\nwindow.__bdDb=()=>typeof db==='undefined'?null:db;window.__bdShow=()=>{if(location.hash==='#breadth'&&window.__bd)window.__bd.show()};addEventListener('hashchange',()=>requestAnimationFrame(window.__bdShow));")
tpl = '<style>' + css + '</style><div class="bdroot">' + html + '</div>'
sec = '<style>@media(max-width:1100px){.bdl{display:none}}</style>\n<section class="view" id="v-breadth"><div id="bdhost"></div><template id="bdtpl">' + tpl + '</template></section>\n'
A = one(A, '<section class="view" id="v-tw">', sec + '<section class="view" id="v-tw">')
i = A.rindex('</body>')
A = A[:i] + "<script>\nwindow.__bd=(()=>{const root=document.getElementById('bdhost').attachShadow({mode:'open'});root.appendChild(document.getElementById('bdtpl').content.cloneNode(true));\n" + js + "\n})();window.__bdShow();\n</script>\n" + A[i:]
open(sys.argv[1], 'w', encoding='utf-8').write(A)
print('claude 版', len(A))
