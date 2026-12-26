import json, urllib.request, time
UA = {"User-Agent": "market-dashboard (github actions)"}
def raw(u, body=None, h={}):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, data=body, headers={**UA, **h}), timeout=30) as r: return r.status, dict(r.headers).get("Content-Type"), r.read().decode("utf-8", "replace")
    except Exception as e:
        return repr(e)[:90], (getattr(e, "headers", None) or {}).get("cf-mitigated"), getattr(e, "read", lambda: b"")()[:300].decode("utf-8", "replace")
def show(n, r, k=1500): print("RES", n, r[0], r[1], r[2][:k].replace("\n", " "))
show("mis robots", raw("https://mis.taifex.com.tw/robots.txt"), 300)
show("mis VIX", raw("https://mis.taifex.com.tw/futures/api/getQuoteListVIX", b"{}", {"Content-Type": "application/json"}))
show("www", raw("https://www.taifex.com.tw/cht/7/vixDaily3MNew"), 200)
n = int(time.time())
for s in ("%5EVIXTWN", "%5ETWVIX", "VIXTWN.TW"):
    show("yahoo " + s, raw("https://query1.finance.yahoo.com/v8/finance/chart/%s?range=5d&interval=1d" % s), 300)
show("wantgoo robots", raw("https://www.wantgoo.com/robots.txt"), 500)
show("stooq", raw("https://stooq.com/q/d/l/?s=vixtwn&i=d"), 200)
