"""探查：下載近幾個月臺指選擇權每日行情（FinMind）與期交所開放資料，供試算台指 VIX。"""
import gzip, json, os, time, urllib.request
from datetime import date, timedelta

UA = {"User-Agent": "market-dashboard (github actions)"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


os.makedirs("out", exist_ok=True)
for n in ("DailyMarketReportOpt", "PutCallRatio", "MarketDataOfMajorInstitutionalTradersDetailsOfFuturesContractsBytheDate"):
    r = get("https://openapi.taifex.com.tw/v1/" + n)
    if n == "DailyMarketReportOpt":
        r = [x for x in r if x["Contract"] == "TXO"]
    json.dump(r, gzip.open("out/%s.json.gz" % n, "wt"), ensure_ascii=False)
    print(n, len(r))
days = sorted(json.load(open("data/feed/px-TWVIX.json"))["closes"])
rows, t0 = [], time.time()
for i in range(0, len(days), 6):
    a, b = days[i], days[min(i + 5, len(days) - 1)]
    try:
        d = get("https://api.finmindtrade.com/api/v4/data?dataset=TaiwanOptionDaily&data_id=TXO&start_date=%s&end_date=%s" % (a, b)).get("data") or []
    except Exception as e:
        print(a, b, repr(e)); continue
    k = [[x["date"], x["contract_date"], x["strike_price"], x["call_put"][0], x["close"], x["settlement_price"], x["volume"]] for x in d if x["trading_session"] == "position"]
    rows += k
    print(a, b, len(d), len(k), sorted({x["date"] for x in d})[-1:], round(time.time() - t0))
    time.sleep(1)
json.dump(rows, gzip.open("out/txo.json.gz", "wt"))
