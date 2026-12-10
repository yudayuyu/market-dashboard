import urllib.request, json, time

UA = {"User-Agent": "Mozilla/5.0"}
TW = "https://www.twse.com.tw/rwd/zh"
TP = "https://www.tpex.org.tw/web/stock"
TP2 = "https://www.tpex.org.tw/www/zh-tw"

TESTS = [
 ("櫃買 收盤價 候選A 新站 2022-08-23", TP2 + "/afterTrading/otc?date=2022%2F08%2F23&type=EW&response=json", "8069"),
 ("櫃買 收盤價 候選A 新站 2014-01-02", TP2 + "/afterTrading/otc?date=2014%2F01%2F02&type=EW&response=json", "8069"),
 ("櫃買 收盤價 候選B 舊站 111/08/23", TP + "/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=json&d=111/08/23&se=EW", "8069"),
 ("櫃買 收盤價 候選B 舊站 103/01/02", TP + "/aftertrading/otc_quotes_no1430/stk_wn1430_result.php?l=zh-tw&o=json&d=103/01/02&se=EW", "8069"),
 ("證交所 大盤維持率候選 BFIB9U", TW + "/marginTrading/BFIB9U?date=20261209&response=json", ""),
]

def show(j, code):
    print("  stat:", j.get("stat"), " date:", j.get("date"), " 頂層欄位:", list(j.keys()))
    if "data" in j and isinstance(j["data"], list):
        d = j["data"]
        print("  頂層 data 筆數:", len(d), " 第1筆:", d[0] if d else None)
        print("  欄位:", j.get("fields"))
    for i, t in enumerate(j.get("tables", [])):
        data = t.get("data") or []
        print("  表%d: 標題=%s 筆數=%d" % (i, t.get("title"), len(data)))
        if len(data) > 5:
            print("     欄位:", t.get("fields"))
            for row in data:
                if row and str(row[0]).strip() == code:
                    print("     %s 那一列:" % code, row)
                    break
        elif data:
            print("     第1筆:", data[0], " 最後1筆:", data[-1])

for name, url, code in TESTS:
    print("=" * 60)
    print(name)
    try:
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read().decode("utf-8", "replace")
            print("狀態碼:", r.status, "長度:", len(body))
            try:
                show(json.loads(body), code)
            except Exception as e:
                print("解析失敗:", repr(e), body[:300])
    except Exception as e:
        print("失敗:", repr(e))
    time.sleep(6)
