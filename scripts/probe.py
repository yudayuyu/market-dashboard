"""探查：期交所開放資料與 FinMind 的臺指選擇權每日行情，能不能用來計算台指 VIX。"""
import json, time, collections, urllib.request

UA = {"User-Agent": "market-dashboard (github actions)"}


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


sw = get("https://openapi.taifex.com.tw/swagger.json")
for p, s in sw.get("paths", {}).items():
    print(p, (s.get("get") or {}).get("summary"))
for p in ("/DailyMarketReportOpt",):
    r = get("https://openapi.taifex.com.tw/v1" + p)
    t = [x for x in r if x.get("Contract") == "TXO"]
    print(p, len(r), "TXO", len(t))
    print(json.dumps(t[:3] + t[len(t) // 2:len(t) // 2 + 6], ensure_ascii=False))
    for k in t[0]:
        c = collections.Counter(str(x[k]) for x in t)
        if len(c) < 40:
            print(k, dict(c))
for u in ("dataset=TaiwanOptionDaily&data_id=TXO&start_date=2026-12-24&end_date=2026-12-24",):
    try:
        j = get("https://api.finmindtrade.com/api/v4/data?" + u)
        d = j.get("data") or []
        print(u, j.get("msg"), len(d), json.dumps(d[:3] + d[len(d) // 2:len(d) // 2 + 3], ensure_ascii=False))
        for k in ("date", "contract_date", "trading_session", "option_id"):
            print(k, dict(collections.Counter(str(x.get(k)) for x in d)))
    except Exception as e:
        print(u, repr(e), getattr(e, "read", lambda: b"")()[:300])
