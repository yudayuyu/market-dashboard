"""一次性檢查：ETF 分割／反分割的官方公告。"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools'))
import fetch_feed as F
for u in ('https://www.twse.com.tw/rwd/zh/split/TWTCAU?startDate=20241201&endDate=20261225&response=json',
          'https://www.twse.com.tw/rwd/zh/ETF/split?startDate=20241201&endDate=20261225&response=json',
          'https://www.tpex.org.tw/www/zh-tw/bulletin/etfSplitRslt?startDate=2024%2F12%2F01&endDate=2026%2F12%2F25&response=json',
          'https://www.tpex.org.tw/www/zh-tw/bulletin/pvChgRslt?startDate=2024%2F12%2F01&endDate=2026%2F12%2F25&response=json'):
    try:
        j = F.get(u)
        t = (j.get('tables') or [j])[0]
        print(u, j.get('stat'), t.get('title'), t.get('fields'), len(t.get('data') or []))
        for r in (t.get('data') or [])[:40]:
            print('  ', r)
    except Exception as e:
        print(u, repr(e)[:200])
