#!/usr/bin/env python3
"""一次性探測：列出各開放資料的欄位與第一筆，供撰寫抓取程式用。"""
import json, sys, urllib.request, urllib.parse, time
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36'}
def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()
U = [
 'https://openapi.twse.com.tw/v1/opendata/t187ap11_L',
 'https://openapi.twse.com.tw/v1/opendata/t187ap09_L',
 'https://openapi.twse.com.tw/v1/opendata/t187ap12_L',
 'https://openapi.twse.com.tw/v1/opendata/t187ap06_L_ci',
 'https://openapi.twse.com.tw/v1/opendata/t187ap06_L_fh',
 'https://openapi.twse.com.tw/v1/opendata/t187ap07_L_ci',
 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',
 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap11_O',
 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap09_O',
 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap12_O',
 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap06_O_ci',
 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',
]
out = {}
for u in U:
    try:
        j = json.loads(get(u).decode('utf-8', 'replace'))
        row = next((r for r in j if str(r.get('公司代號', r.get('SecuritiesCompanyCode', ''))).strip() in ('2330', '2454', '5274', '8299')), j[0] if j else None)
        out[u] = {'n': len(j), 'keys': list(j[0].keys()) if j else [], 'row': row}
    except Exception as e:
        out[u] = {'err': repr(e)[:200]}
    time.sleep(1)
# 公開資訊觀測站：庫藏股
for name, url, form in [
  ('mops_t35sc09', 'https://mops.twse.com.tw/mops/web/ajax_t35sc09', {'encodeURIComponent': '1', 'step': '1', 'firstin': '1', 'off': '1', 'TYPEK': 'sii', 'd1': '1151101', 'd2': '1151216', 'RD': '1'}),
  ('mopsov_t35sc09', 'https://mopsov.twse.com.tw/mops/web/ajax_t35sc09', {'encodeURIComponent': '1', 'step': '1', 'firstin': '1', 'off': '1', 'TYPEK': 'sii', 'd1': '1151101', 'd2': '1151216', 'RD': '1'}),
]:
    try:
        b = get(url, urllib.parse.urlencode(form).encode()).decode('utf-8', 'replace')
        out[name] = {'len': len(b), 'head': b[:1500]}
    except Exception as e:
        out[name] = {'err': repr(e)[:200]}
json.dump(out, open('data/feed/_probe.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False)[:20000])
