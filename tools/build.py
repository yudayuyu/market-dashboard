#!/usr/bin/env python3
"""把 src/app.html（單一檔案的主程式）拆成 GitHub Pages 用的多個分頁檔。

產出：
  assets/app.css   共用樣式
  assets/core.js   共用計算與圖表（各分頁都載入）
  <tab>.html       每個分頁一個檔案，各自只放自己的內容與繪圖呼叫
  index.html       外殼：上方分頁列＋內嵌分頁
breadth.html（原本的廣度儀表板）、stock.html（股票分頁）不經過這支程式，保持原樣。
Claude 版（單一檔）由 tools/claude_web.py 產生：src/app.html ＋ breadth.html。
"""
import re, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src', 'app.html')
s = open(SRC, encoding='utf-8').read()

# ---------- 樣式 ----------
css = '\n'.join(re.findall(r'<style[^>]*>(.*?)</style>', s, flags=re.S))
css += '\nbody>header,nav.tabs{display:none!important}main{padding-top:8px}\n'

# ---------- HTML 區塊 ----------
body = s[s.index('<body'):s.index('<script>', s.index('<body'))]


def block(text, start):
    """回傳從 start 開始那個元素（含子元素）的結束位置。"""
    tag = re.match(r'<(\w+)', text[start:]).group(1)
    depth = 0
    for m in re.finditer(r'<(/?)%s\b[^>]*>' % tag, text[start:]):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return start + m.end()
    raise ValueError('unclosed ' + tag)


def section(vid):
    i = body.index('<section class="view" id="v-%s">' % vid)
    return body[i:block(body, i)]


def drop(html, marker):
    """刪掉以 marker 開頭的元素。"""
    i = html.index(marker)
    return html[:i] + html[block(html, i):]


def dialogs(*ids):
    out = []
    for d in ids:
        i = body.index('<dialog id="%s"' % d)
        out.append(body[i:block(body, i)])
    return '\n'.join(out)


SHARED_DLG = dialogs('fdlg', 'kdlg')

today = section('today')
today = drop(today, '<div class="card" id="t-remind-card"')
i = today.index('<details id="t-man">')
today = today[:today.rindex('<div class="card" hidden>', 0, i)] + today[block(today, today.rindex('<div class="card" hidden>', 0, i)):]
today = drop(today, '<div class="card"><h2>近期紀錄</h2>')

left = section('left')
i = left.index('<h2>大跌事件分類</h2>')
j = left.rindex('<div class="card">', 0, i)
left = left[:j] + left[block(left, j):]
i = left.index('<h2>左側觀察名單</h2>')
j = left.rindex('<div class="card">', 0, i)
left = left[:j] + left[block(left, j):]
left = re.sub(r'<dialog id="d-watch".*?</dialog>', '', left, flags=re.S)

right = section('right')
i = right.index('<h2>右側候選與型態判定</h2>')
j = right.rindex('<div class="card">', 0, i)
right = right[:j] + right[block(right, j):]
right = re.sub(r'<dialog id="d-cand".*?</dialog>', '', right, flags=re.S)

TABS = [
    # (檔名, 分頁名稱, HTML, 繪圖呼叫)
    ('risk', '風險總評', section('risk'), ['renderUS(merged().v)', 'renderRisk()', 'renderRiskHist()']),
    ('today', '全市場動向', today, ['renderPulse()', 'renderFive(mv)', 'renderUS(mv)', 'renderIntl()', 'renderFrame(mv)', 'renderToday()']),
    ('tw', '領先指標', section('tw'), ['renderLead()', 'renderInner()']),
    ('rot', '輪動', section('rot'), ['renderFlow()', 'renderHot()', 'renderEarly()', 'renderRS()', 'renderInner()', 'renderRev()']),
    ('obs', '觀察類股', section('obs'), ['renderObs()']),
    ('w50', '權值50大', section('w50'), ['renderW20(mv)', 'renderW50()', 'renderRev()']),
]

# ---------- 共用程式 ----------
js = s[s.index('<script>', s.index('<body')) + 8:s.rindex('</script>')]
js = js.strip()
assert js.startswith('{') and js.endswith('}')
js = js[1:-1]
cut = js.index('// ---------- routing ----------')
core = js[:cut]
# 分頁只放自己的區塊：找不到的元素回傳一個不在畫面上的空表單，避免其他分頁的繪圖出錯
core = core.replace("const $=s=>document.querySelector(s),", "const $=s=>document.querySelector(s)||document.createElement('form'),",1)
# 個人資料不上 GitHub：不讀寫雲端，只用預設設定
core = core.replace("try{S.items=JSON.parse(localStorage.getItem(LK)||'{}')}catch(e){}", "")
core = core.replace("const setSync=t=>$('#sync').textContent=t;", "const setSync=t=>{};")
core += r'''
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
'''

PAGE = '''<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{name}｜非常態市場觀察</title>
<link href="https://fonts.googleapis.com/css2?family=Red+Hat+Display:wght@600;800&family=Red+Hat+Text:wght@400;500;700&family=Noto+Sans+TC:wght@400;500;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="assets/app.css?v={ver}"></head>
<body data-tab="{tab}"><main>
{html}
</main>
{dlg}
<script src="assets/core.js?v={ver}"></script>
<script>
// 這個分頁自己的繪圖；出錯只影響這一頁
window.TAB_CALLS=[{calls}];
{extra}
</script>
</body></html>
'''

EXTRA = {
    'w50': "document.getElementById('w50-sort')?.addEventListener('change',()=>renderW50());",
    'left': "document.getElementById('p-budget')?.addEventListener('input',()=>renderLeft());",
}

os.makedirs(os.path.join(ROOT, 'assets'), exist_ok=True)
import hashlib
VER = hashlib.md5((css + core + open(os.path.join(ROOT, 'stock.html'), encoding='utf-8').read()).encode()).hexdigest()[:8]
open(os.path.join(ROOT, 'assets', 'app.css'), 'w', encoding='utf-8').write(css)
open(os.path.join(ROOT, 'assets', 'core.js'), 'w', encoding='utf-8').write(core)
for tab, name, html, calls in TABS:
    html = html.replace('class="view"', 'class="view on"', 1)
    page = PAGE.format(name=name, tab=tab, html=html, dlg=SHARED_DLG,
                       calls=','.join('mv=>%s' % c for c in calls), extra=EXTRA.get(tab, ''), ver=VER)
    open(os.path.join(ROOT, tab + '.html'), 'w', encoding='utf-8').write(page)

NAV = [('risk', '風險總評'), ('breadth', '廣度與維持率'), ('today', '全市場動向'), ('tw', '領先指標'), ('rot', '輪動'), ('obs', '觀察類股'),
       ('w50', '權值50大'), ('stock', '股票')]
shell = open(os.path.join(ROOT, 'tools', 'shell.html'), encoding='utf-8').read()
shell = shell.replace('{{NAV}}', ''.join('<a href="#%s" data-v="%s">%s</a>' % (k, k, v) for k, v in NAV))
shell = shell.replace('{{VER}}', VER)
shell = shell.replace('{{TABS}}', json.dumps([k for k, _ in NAV]))
open(os.path.join(ROOT, 'index.html'), 'w', encoding='utf-8').write(shell)
print('built', len(TABS), 'tabs')
