"""探查：用選擇權歷史行情試算台指 VIX，和已存的官方數字逐日比對。"""
import json, os, sys, time, urllib.request
from datetime import date
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import twvix_calc as T

UA = {"User-Agent": "market-dashboard (github actions)"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def f(x):
    try: return float(x)
    except (TypeError, ValueError): return 0.0


off = json.load(open("data/feed/px-TWVIX.json"))["closes"]
days = sorted(off)
D = {}
for i in range(0, len(days), 6):
    a, b = days[i], days[min(i + 5, len(days) - 1)]
    for x in get("https://api.finmindtrade.com/api/v4/data?dataset=TaiwanOptionDaily&data_id=TXO&start_date=%s&end_date=%s" % (a, b)).get("data") or []:
        if x["trading_session"] == "position":
            D.setdefault(x["date"], []).append((x["contract_date"], x["strike_price"], x["call_put"][0], f(x["settlement_price"]), f(x["close"]), x["volume"], x["open_interest"]))
    time.sleep(1)


def books(rows, pick):
    o = {}
    for m, k, s, *r in rows:
        v = pick(*r)
        o.setdefault(m, {}).setdefault(k, {})[s] = v if v and v > 0 else None
    return o


P = {
    "結算": lambda s, c, v, oi: s,
    "結算有量或倉": lambda s, c, v, oi: s if v or oi else None,
    "結算有量": lambda s, c, v, oi: s if v else None,
    "收盤": lambda s, c, v, oi: c if v else None,
}
V = [(n, w, md) for n in P for w in (False, True) for md in (2, 7)]
print("COL", "|".join("%s/%s/%d" % (n, "週" if w else "月", m) for n, w, m in V))
for d in days:
    y = date.fromisoformat(d)
    r = []
    for n, w, md in V:
        try: r.append(T.index(y, books(D.get(d, []), P[n]), w, md))
        except Exception as e: r.append(None)
    print("ROW", d, off[d], *r)
o = [x for x in get("https://openapi.taifex.com.tw/v1/DailyMarketReportOpt") if x["Contract"] == "TXO" and x["TradingSession"] == "一般"]
dd = o[0]["Date"]; y = date(int(dd[:4]), int(dd[4:6]), int(dd[6:]))
R = [(x["ContractMonth(Week)"].strip(), f(x["StrikePrice"]), "c" if x["CallPut"] == "買權" else "p", f(x["BestBid"]), f(x["BestAsk"]), f(x["SettlementPrice"])) for x in o]
for w in (False, True):
    for md in (2, 7):
        print("OPEN", y, w, md, "買賣中價", T.index(y, books(R, lambda b, a, s: (a + b) / 2 if a and b else None), w, md), "結算", T.index(y, books(R, lambda b, a, s: s), w, md))
for m in sorted({x[0] for x in R}):
    print("EXP", m, T.expiry(m), *[(lambda v: v and round(100 * v ** .5, 2))(T.variance(books(R, p).get(m, {}), max((T.expiry(m) - y).days, 1) / 365)) for p in (lambda b, a, s: (a + b) / 2 if a and b else None, lambda b, a, s: s)])
print("PC", get("https://openapi.taifex.com.tw/v1/PutCallRatio")[:2])
print("INST", get("https://openapi.taifex.com.tw/v1/MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate")[:1])
