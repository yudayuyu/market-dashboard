import urllib.request, json, time

UA = {"User-Agent": "Mozilla/5.0"}

def get(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode("utf-8", "replace"))

def show_tables(j, rows=6):
    print("頂層欄位:", list(j.keys()))
    for i, t in enumerate(j.get("tables", [])):
        d = t.get("data") or []
        print("表%d 標題=%s 筆數=%d 欄位鍵=%s" % (i, t.get("title"), len(d), list(t.keys())))
        if t.get("fields"):
            print("  欄位:", t["fields"])
        for r in d[:rows]:
            print("  ", r)
        for k, v in t.items():
            if k not in ("data", "fields", "title"):
                print("  [%s]" % k, str(v)[:300])

TESTS = [
    ("證交所 信用交易統計 2026-12-09",
     "https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=20261209&selectType=MS&response=json", 6),
    ("證交所 信用交易統計 2022-08-23",
     "https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=20220823&selectType=MS&response=json", 6),
    ("櫃買 融資融券 結構 115/12/09",
     "https://www.tpex.org.tw/web/stock/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&o=json&d=115/12/09", 0),
    ("櫃買 融資融券 新站候選 2026/12/09",
     "https://www.tpex.org.tw/www/zh-tw/margin/balance?date=2026%2F12%2F09&id=&response=json", 0),
]

for name, url, rows in TESTS:
    print("=" * 60)
    print(name)
    try:
        j = get(url)
        show_tables(j, rows)
        if "SUMMARY" in name or rows == 0:
            for t in j.get("tables", []):
                d = t.get("data") or []
                print("  最後 3 筆:", d[-3:])
    except Exception as e:
        print("失敗:", repr(e))
    time.sleep(6)