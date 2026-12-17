import json, urllib.request, time
UA = {'User-Agent': 'Mozilla/5.0 Chrome/124'}
for n in list(range(1, 80)):
    for sym in ('TWS:TSE%02d:INDEX' % n, 'TWS:OTC%02d:INDEX' % n):
        try:
            b = urllib.request.urlopen(urllib.request.Request('https://ws.api.cnyes.com/ws/api/v1/quote/quotes/' + sym, headers=UA), timeout=20).read().decode()
            j = json.loads(b); d = (j.get('data') or [{}])[0]
            nm = d.get('200009') or d.get('name') or ''
            if nm: print(sym, nm, d.get('6'))
        except Exception as e:
            pass
        time.sleep(0.3)
