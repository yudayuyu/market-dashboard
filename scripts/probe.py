import urllib.request, json, time

TESTS = [
 ("證交所 融資融券(全部個股)", "https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=20261209&selectType=STOCK&response=json"),
 ("證交所 個股收盤價(全部)", "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20261209&type=ALLBUT0999&response=json"),
 ("證交所 加權指數(整月)", "https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST?date=20261201&response=json"),
 ("櫃買 融資融券", "https://www.tpex.org.tw/web/stock/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&o=json&d=115/12/09"),
 ("櫃買 個股收盤價", "https://www.tpex.org.tw/web/stock/aftertrading/daily_close_quotes/stk_quote_result.php?l=zh-tw&o=json&d=115/12/09"),
 ("櫃買 櫃買指數", "https://www.tpex.org.tw/web/stock/aftertrading/daily_trading_index/st41_result.php?l=zh-tw&o=json&d=115/12"),
]
UA = {"User-Agent": "Mozilla/5.0"}

for name, url in TESTS:
    print("=" * 60)
    print(name)
    print(url)
    try:
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read().decode("utf-8", "replace")
            print("狀態碼:", r.status, "長度:", len(body))
            try:
                j = json.loads(body)
                print("頂層欄位:", list(j.keys()) if isinstance(j, dict) else type(j).__name__)
                print("前 400 字:", body[:400])
            except Exception:
                print("不是 JSON:", body[:300])
    except Exception as e:
        print("失敗:", repr(e))
    time.sleep(6)
