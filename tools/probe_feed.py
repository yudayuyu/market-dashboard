import urllib.request,urllib.parse,sys,os
sys.path.insert(0,os.path.dirname(__file__))
import fetch_feed as F
def post(u,d):
    r=urllib.request.Request(u,data=urllib.parse.urlencode(d).encode(),headers={**F.UA,'Content-Type':'application/x-www-form-urlencoded'})
    b=urllib.request.urlopen(r,timeout=45).read()
    try:return b.decode('utf-8')
    except Exception:return b.decode('cp950','replace')
for u,d in (('https://www.taifex.com.tw/cht/3/pcRatioDown',{'queryStartDate':'2026/11/24','queryEndDate':'2026/12/23'}),
 ('https://www.taifex.com.tw/cht/3/futContractsDateDown',{'queryStartDate':'2026/12/18','queryEndDate':'2026/12/23','commodityId':'TXF'}),
 ('https://www.taifex.com.tw/cht/3/futContractsDateDown',{'queryStartDate':'2026/10/01','queryEndDate':'2026/10/08','commodityId':'TXF'})):
    try:
        t=post(u,d);print('##',u,len(t));print('\n'.join('L '+x for x in t.splitlines()[:8]));print('E',t.splitlines()[-1])
    except Exception as e:print('ERR',u,repr(e))
j=F.get('https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=20261223&type=day&response=json',gap=3);print('L',j.get('date'),j['fields'],j['data'])
j=F.get('https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=20261015&type=day&response=json',gap=3);print('L',j.get('date'),j['data'][-2:])
