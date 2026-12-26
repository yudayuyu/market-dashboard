import json, urllib.request, urllib.parse, collections
UA = {"User-Agent": "market-dashboard (github actions)"}
def raw(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=20) as r: return r.status, r.read().decode("utf-8", "replace")
    except Exception as e: return repr(e)[:90], getattr(e, "read", lambda: b"")()[:200].decode("utf-8", "replace")
s, t = raw("https://cdn.cboe.com/api/global/us_indices/definitions/all_indices.json")
L = json.loads(t); print("RES n", len(L), dict(collections.Counter(str(x.get("source")) for x in L)))
print("RES vix", [(x["index_symbol"], x["name"]) for x in L if ("VIX" in x["name"].upper() or "VOLAT" in x["name"].upper() or "VIX" in x["index_symbol"] or x["index_symbol"].startswith("TW"))])
for q in ("VIXTWN", "台指VIX", "波動率"):
    s, t = raw("https://ess.api.cnyes.com/ess/api/v1/siteSearch/multi?" + urllib.parse.urlencode({"q": q, "category": "TWS,TWF,GI", "limit": 10})); print("RES cnyes", q, s, t[:700].replace("\n", " "))
s, t = raw("https://openapi.twse.com.tw/v1/swagger.json")
try: print("RES twse", [(p, v["get"].get("summary")) for p, v in json.loads(t)["paths"].items() if "波動" in json.dumps(v, ensure_ascii=False) or "vix" in p.lower()])
except Exception as e: print("RES twse", s, repr(e))
s, t = raw("https://finmind.github.io/DataQuality/TaiwanOptionVix/")
import re, html
x = re.sub(r"\s+", " ", html.unescape(re.sub(r"<(script|style)[\s\S]*?</\1>|<[^>]+>", " ", t))); i = x.find("波動率指數"); print("RES fmdq", s, len(x), x[-3500:])
s, t = raw("https://finmind.github.io/Pricing/"); x = re.sub(r"\s+", " ", html.unescape(re.sub(r"<(script|style)[\s\S]*?</\1>|<[^>]+>", " ", t))); i = x.find("699"); print("RES price", x[max(0, i-500):i+700])
