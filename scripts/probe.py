import json, urllib.request, urllib.parse, re, time
UA = {"User-Agent": "market-dashboard (github actions)"}
def raw(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30) as r: return r.status, r.read().decode("utf-8", "replace")
    except Exception as e:
        return repr(e)[:80], getattr(e, "read", lambda: b"")()[:300].decode("utf-8", "replace")
s, t = raw("https://cdn.cboe.com/api/global/us_indices/definitions/all_indices.json")
print("RES cboe", s, len(t))
try:
    for x in json.loads(t):
        if re.search("taiwan|taifex|taiex|TWN|TWVIX", json.dumps(x), re.I): print("RES hit", json.dumps(x)[:600])
except Exception as e: print("RES", repr(e), t[:200])
for k in ("VIXTWN", "TWVIX", "VIXTW"):
    s, t = raw("https://cdn.cboe.com/api/global/delayed_quotes/quotes/_%s.json" % k); print("RES cboeq", k, s, t[:500].replace("\n", " "))
s, t = raw("https://www.cboe.com/robots.txt"); print("RES robots", s, t[:600].replace("\n", " / "))
s, t = raw("https://api.finmindtrade.com/api/v4/data?dataset=TaiwanOptionVix&start_date=2026-12-21&end_date=2026-12-24"); print("RES finmind", s, t[:400])
for k in ("TWS:VIX:INDEX", "TWS:VIXTWN:INDEX", "TWF:VIX:INDEX", "TWF:VIXTWN:INDEX"):
    n = int(time.time()); s, t = raw("https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=D&symbol=%s&from=%d&to=%d" % (k, n, n - 20 * 86400)); print("RES cnyes", k, s, t[:250])
s, t = raw("https://data.gov.tw/api/front/dataset/list?" + urllib.parse.urlencode({"q": "波動率指數"})); print("RES gov", s, t[:400])
