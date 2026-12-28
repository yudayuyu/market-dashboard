import sys, urllib.request
from datetime import date
sys.path.insert(0, "tools")
import fetch_feed as F, twvix_calc as T
rows = [r for r in F.get('https://openapi.taifex.com.tw/v1/DailyMarketReportOpt') if r.get('Contract') == 'TXO' and r.get('TradingSession') == '一般']
d = rows[0]['Date']
print("RES calc", d, T.index(date(int(d[:4]), int(d[4:6]), int(d[6:])), T.books([(r['ContractMonth(Week)'], F.num(r['StrikePrice']), 'c' if r['CallPut'] == '買權' else 'p', F.num(r['SettlementPrice'])) for r in rows])))
for u in ("https://www.taifex.com.tw/robots.txt", "https://www.taifex.com.tw/file/taifex/Dailydownload/vix/log2data/202612new.txt"):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "market-dashboard (github actions)"}), timeout=30) as r:
            print("RES", u, r.status, r.geturl(), r.read().decode("big5", "replace")[-330:].replace("\r", "").replace("\n", " / "))
    except Exception as e: print("RES", u, repr(e), (getattr(e, "headers", None) or {}).get("cf-mitigated"))
