import urllib.request, json, time

UA = {"User-Agent": "Mozilla/5.0"}
TW = "https://www.twse.com.tw/rwd/zh"
TP = "https://www.tpex.org.tw/web/stock"

TESTS = [
 ("證交所 收盤價 2022-08-23", TW + "/afterTrading/MI_INDEX?date=20220823&type=ALLBUT0999&response=json", "2330"),
 ("證交所 融資融券 2022-08-23", TW + "/marginTrading/MI_MARGN?date=20220823&selectType=STOCK&response=json", "2330"),
 ("證交所 收盤價 2014-01-02", TW + "/afterTrading/MI_INDEX?date=20140102&type=ALLBUT0999&response=json", "2330"),
 ("證交所 融資融券 2014-01-02", TW + "/marginTrading/MI_MARGN?date=20140102&selectType=STOCK&response=json", "2330"),
 ("證交所 加權指數 2014-01", TW + "/TAIEX/MI_5MINS_HIST?date=20140101&response=json", ""),
 ("櫃買 收盤價 民國格式 111/08/23", TP + "/aftertrading/daily_close_quotes/stk_quote_result.php?l=zh-tw&o=json&d=111/08/23", "8069"),
 ("櫃買 收盤價 西元格式 2022/08/23", TP + "/aftertrading/daily_close_quotes/stk_quote_result.php?l=zh-tw&o=json&d=2022/08/23", "8069"),
 ("櫃買 融資融券 111/08/23", TP + "/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&o=json&d=111/08/23", "8069"),
 ("櫃買 融資融券 103/01/02", TP + "/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&o=json&d=103/01/02", "8069"),
 ("櫃買 收盤價 民國格式 103/01/02", TP + "/aftertrading/daily_close_quotes/stk_quote_result.php?l=zh-tw&o=json&d=103/01/02", "8069"),
 ("櫃買 櫃買指數 103/01", TP + "/aftertrading/daily_trading_index/st41_result.php?l=zh-tw&o=json&d=103/01", ""),
]

def show(j, code):
    print("  stat:", j.get("stat"), " date:", j.get("date"))
    if "data" in j:
        d = j["data"]
        print("  頂層 data 筆數:", len(d), " 第1筆:", d[0] if d else None, " 最後1筆:", d[-1] if d else None)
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
                print("解析失敗:", repr(e), body[:200])
    except Exception as e:
        print("失敗:", repr(e))
    time.sleep(6)
