import urllib.request, urllib.parse, http.cookiejar, re, html
cj = http.cookiejar.CookieJar(); op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124 Safari/537.36'}
URL = 'https://www.tdcc.com.tw/portal/zh/smWeb/qryStock'
pg = op.open(urllib.request.Request(URL, headers=UA), timeout=60).read().decode('utf-8', 'replace')
tok = re.search(r'name="SYNCHRONIZER_TOKEN" value="([^"]+)"', pg)
fl = re.search(r'name="firDate" value="([^"]*)"', pg)
dates = re.findall(r'<option value="(\d{8})"', pg)
print('token', bool(tok), 'dates', dates[:8])
for d in ('20261120', '20261218'):
    tok = re.search(r'name="SYNCHRONIZER_TOKEN" value="([^"]+)"', pg)
    body = urllib.parse.urlencode({'SYNCHRONIZER_TOKEN': tok.group(1) if tok else '', 'SYNCHRONIZER_URI': '/portal/zh/smWeb/qryStock', 'method': 'submit', 'firDate': fl.group(1) if fl else d, 'scaDate': d, 'sqlMethod': 'StockNo', 'stockNo': '1560', 'stockName': ''}).encode()
    pg = op.open(urllib.request.Request(URL, data=body, headers={**UA, 'Content-Type': 'application/x-www-form-urlencoded', 'Referer': URL}), timeout=60).read().decode('utf-8', 'replace')
    rows = []
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', pg, re.S):
        c = [html.unescape(re.sub(r'<[^>]+>|\s+', ' ', x)).strip() for x in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', tr, re.S)]
        if len(c) >= 4 and re.match(r'^\d+$', c[0]): rows.append(c)
    print('==', d, len(rows))
    for r in rows: print(' | '.join(r))
