import urllib.request, json, time
# 測試櫃買指數「開高低收」的官方來源
UA = {"User-Agent": "Mozilla/5.0"}
B = "https://www.tpex.org.tw"
T = ["/www/zh-tw/indexInfo/inx?date=2026%2F12%2F01&response=json", "/www/zh-tw/indexInfo/inx?date=2018%2F01%2F01&response=json",
     "/www/zh-tw/indexInfo/inx?date=2014%2F01%2F01&response=json",
     "/web/stock/iNdex_info/inxh/Inx_result.php?l=zh-tw&d=107/01&o=json",
     "/openapi/v1/tpex_index"]
for u in T:
    print("=" * 50, u)
    try:
        with urllib.request.urlopen(urllib.request.Request(B + u, headers=UA), timeout=60) as r:
            s = r.read().decode("utf-8", "replace")
        print(r.status, r.geturl(), len(s)); print(s[:900]); print("...", s[-500:])
    except Exception as e:
        print("失敗", repr(e))
    time.sleep(4)
