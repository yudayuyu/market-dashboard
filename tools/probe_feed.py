#!/usr/bin/env python3
import json, re, urllib.request, urllib.parse
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36'}
def get(url, data=None):
    with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=UA), timeout=60) as r:
        return r.read().decode('utf-8', 'replace')
for typ in ('sii', 'otc'):
    b = get('https://mopsov.twse.com.tw/mops/web/ajax_t35sc09', urllib.parse.urlencode({'encodeURIComponent': '1', 'step': '1', 'firstin': '1', 'off': '1', 'TYPEK': typ, 'd1': '1150601', 'd2': '1151216', 'RD': '1'}).encode())
    rows = []
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', b, re.S):
        cells = [re.sub(r'<[^>]+>|&nbsp;|\s+', ' ', c).strip() for c in re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>', tr, re.S)]
        if cells: rows.append(cells)
    print('=====', typ, len(rows))
    for r in rows[:12]: print(r)
    for r in rows:
        if any(x in ('3008', '5274', '3653', '2454') for x in r): print('HIT', r)
