#!/usr/bin/env python3
"""Claude 版網頁附帶的 ETF 日 K 檔：python3 tools/etf_pack.py 輸出資料夾 → <輸出>/stk/etf/E0～E15.json
平常 ETF 的 K 線走 K 線包（data/feed/kpack/），這份只在 K 線包還沒收錄某檔時備用，隨網頁發布，不必每天更新。
格式：{d:[日期], s:{代號:{n:名稱, r:[[開,高,低,收,量]|0]}}}；分檔規則要和 src/app.html 的 loadEtf 一致。"""
import glob, json, os, re, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def shard(c):
    h = 0
    for x in c:
        h = (h * 31 + ord(x)) % 16
    return h


P = [{} for _ in range(16)]
for p in glob.glob(os.path.join(ROOT, 'data', 'feed', 'kline', '00*.json')):
    c = os.path.basename(p)[:-5]
    if re.match(r'^00\d{2,4}[A-Z]?$', c):
        P[shard(c)][c] = json.load(open(p, encoding='utf-8'))
dst = os.path.join(sys.argv[1], 'stk', 'etf')
os.makedirs(dst, exist_ok=True)
size = 0
for i, K in enumerate(P):
    ds = sorted({d for k in K.values() for d in k['ohlc']})
    o = {'d': ds, 's': {c: {'n': k.get('name', ''), 'r': [k['ohlc'][d] + [(k.get('vol') or {}).get(d)] if d in k['ohlc'] else 0 for d in ds]} for c, k in sorted(K.items())}}
    size += open(os.path.join(dst, 'E%d.json' % i), 'w', encoding='utf-8').write(json.dumps(o, ensure_ascii=False, separators=(',', ':')))
print(sum(map(len, P)), '檔 ETF，共', size // 1024, 'KB')
