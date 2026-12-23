import sys,os,time
sys.path.insert(0,os.path.dirname(__file__))
import fetch_feed as F
now=int(time.time())
for s in ['TWS:2330:STOCK','TWS:5388:STOCK','TWS:6488:STOCK','TWS:3105:STOCK','TWS:TSE01:INDEX','TWS:TSE36:INDEX','TWS:TSE29:INDEX','TWS:OTC01:INDEX']:
    try:
        d=F.get('https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=D&symbol=%s&from=%d&to=%d'%(s,now,now-8*86400),gap=.6)['data']
        print(s,list(d),d['t'][:3],d['c'][:3],(d.get('v') or [])[:3])
    except Exception as e: print(s,repr(e))
for u in ['https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?date=20261222&stockNo=2330&response=json','https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?date=20261222&response=json','https://www.twse.com.tw/rwd/zh/afterTrading/BFIAMU?date=20261222&response=json']:
    try:
        j=F.get(u,gap=3);print(j.get('fields'),j['data'][-3:], [r for r in j['data'] if '半導體' in str(r)])
    except Exception as e: print(u,repr(e))
