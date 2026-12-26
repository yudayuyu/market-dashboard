"""回測用長期資料：一次性抓取，寫到 backtest/raw/。只在研究分支執行。"""
import gzip, json, os, time, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta

UA = {"User-Agent": "Mozilla/5.0"}
OUT = "backtest/raw"
os.makedirs(OUT, exist_ok=True)


def get(url):
    for k in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:
            print("重試", k, url[:90], repr(e)[:150], flush=True)
            time.sleep(5 + 15 * k)


def save(name, o):
    with gzip.open(f"{OUT}/{name}.json.gz", "wt", encoding="utf-8") as f:
        json.dump(o, f, ensure_ascii=False, separators=(",", ":"))


for name, sym in [("TWII", "^TWII"), ("TWOII", "^TWOII"), ("VIX", "^VIX"), ("SOX", "^SOX"), ("SPX", "^GSPC"),
                  ("IXIC", "^IXIC"), ("DJI", "^DJI"), ("0050", "0050.TW"), ("00631L", "00631L.TW")]:
    j = get("https://query1.finance.yahoo.com/v8/finance/chart/%s?period1=820454400&period2=%d&interval=1d&events=div%%2Csplit"
            % (urllib.parse.quote(sym), int(time.time())))
    try:
        r = j["chart"]["result"][0]
        off = r["meta"].get("gmtoffset", 0)
        q = r["indicators"]["quote"][0]
        adj = (r["indicators"].get("adjclose") or [{}])[0].get("adjclose")
        rows = [[datetime.fromtimestamp(t + off, timezone.utc).date().isoformat(), q["open"][i], q["high"][i], q["low"][i],
                 q["close"][i], q["volume"][i], adj[i] if adj else None] for i, t in enumerate(r["timestamp"])]
        save(name, rows)
        print(name, len(rows), rows[0][0], rows[-1], flush=True)
    except Exception as e:
        print(name, "失敗", repr(e)[:200], str(j)[:200], flush=True)
    time.sleep(2)

FM = "https://api.finmindtrade.com/api/v4/data?dataset=%s&start_date=%s"
for name, ds, start in [("fm_margin", "TaiwanStockTotalMarginPurchaseShortSale", "2001-01-01"),
                        ("fm_inst", "TaiwanStockTotalInstitutionalInvestors", "2004-01-01"),
                        ("fm_taiex", "TaiwanStockPrice&data_id=TAIEX", "2000-01-01"),
                        ("fm_tpex", "TaiwanStockPrice&data_id=TPEx", "2000-01-01")]:
    j = get(FM % (ds, start)) or {}
    d = j.get("data") or []
    print(name, len(d), d[:1], d[-1:], j.get("msg"), flush=True)
    if d:
        save(name, d)
    time.sleep(3)
