import json, os, sys
sys.path.insert(0, "tools")
import fetch_feed as F
px = F.load("px-TWVIX"); off = {}
for t in ("2026-12-15", "2026-12-22", "2026-12-23", "2026-12-24"):
    off[t] = px["closes"].pop(t); d = F.load("d-" + t); d.pop("twvix", None); F.save("d-" + t, d)
F.save("px-TWVIX", px)
c0 = F.load("chips"); c = json.loads(json.dumps(c0))
for k in ("pc", "pcv", "fut"): c[k][-1] = None
F.save("chips", c)
F.twvix(); F.twvix(); F.taifex(); F.chips()
p2 = F.load("px-TWVIX")
print("RES", {t: (off[t], p2["closes"].get(t), F.load("d-" + t).get("twvix"), F.load("d-" + t).get("twvixEst")) for t in off}, p2.get("est"))
c1 = F.load("chips")
print("RES", [(k, c0[k][-3:], c1[k][-3:]) for k in ("d", "pc", "pcv", "fut")], [k for k in c0 if k != "upd" and c0[k] != c1[k]])
print("RES", json.dumps(F.LOG, ensure_ascii=False))
