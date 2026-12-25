"""一次性檢查：鉅亨網有沒有 ETF（上市、上櫃）的日 K，以及櫃買每日行情裡的 ETF 代號。"""
import os, sys, re, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools'))
import fetch_feed as F

E = F.load('_etf')['d']
last = E[max(E)]
for c in ('0050', '0056', '00878', '00919', '00631L', '00400A', '00679B', '00937B', '006208', '006201'):
    try:
        r = F.kfetch('TWS:%s:STOCK' % c, 730)
        k = sorted(r)
        print(c, len(k), k[0] if k else '', k[-1] if k else '', r[k[-1]] if k else '', '證交所', last.get(c))
        for a, b in zip(k, k[1:]):
            if not .7 < r[b][3] / r[a][3] < 1.4:
                print('   跳價', a, r[a][3], b, r[b][3])
    except Exception as e:
        print(c, repr(e))
for u in ('https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=2026%2F12%2F24&type=EW&response=json', 'https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=2026%2F12%2F24&type=AL&response=json'):
    try:
        j = F.get(u)
        for t in j.get('tables') or []:
            d = [x for x in t.get('data') or [] if re.match(r'^00', str(x[0]).strip())]
            print(u[-24:], t.get('title'), t.get('fields'), len(t.get('data') or []), 'ETF', len(d), d[:2])
    except Exception as e:
        print(u, repr(e))
