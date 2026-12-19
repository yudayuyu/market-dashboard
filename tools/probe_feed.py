import urllib.request
UA={'User-Agent':'Mozilla/5.0 Chrome/124'}
t=urllib.request.urlopen(urllib.request.Request('https://www.taifex.com.tw/file/taifex/Dailydownload/vix/log2data/202611new.txt',headers=UA),timeout=60).read().decode('big5','replace')
L=t.splitlines(); print(len(L)); print('\n'.join(L[:5]))
for d in ('20261124','20261125'):
    x=[l for l in L if l.startswith(d) or l.replace('/','').startswith(d)]
    print(d,len(x)); print('\n'.join(x[:3])); print('...'); print('\n'.join(x[-4:]))
    vals=[]
    for l in x:
        try: vals.append(float(l.split()[-1]))
        except: pass
    print('max',max(vals) if vals else None,'min',min(vals) if vals else None)
