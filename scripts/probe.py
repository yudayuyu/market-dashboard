import json, os, sys
# 一次性：抓櫃買指數 2018 年起的官方開高低收，印出來供補進 data/index.json
sys.path.insert(0, os.getcwd())
import fetch_data as f
a = [(y, m) for y in range(2018, 2027) for m in range(1, 13)]
for y, m in a:
    print("ROW" + json.dumps(f.fetch_tpex_month(y, m), separators=(",", ":")), flush=True)
