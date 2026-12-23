import sys,os,json
sys.path.insert(0,os.path.dirname(__file__))
import fetch_feed as F
for u in ('https://www.twse.com.tw/rwd/zh/reducation/TWTAUU?startDate=20161201&endDate=20261223&response=json',
 'https://www.twse.com.tw/rwd/zh/change/TWTB8U?startDate=20161201&endDate=20261223&response=json',
 'https://www.tpex.org.tw/www/zh-tw/bulletin/revivt?startDate=2016%2F12%2F01&endDate=2026%2F12%2F23&response=json',
 'https://www.tpex.org.tw/www/zh-tw/bulletin/pvChgRslt?startDate=2016%2F12%2F01&endDate=2026%2F12%2F23&response=json',
 'https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=2020%2F05%2F12&type=EW&response=json',
 'https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=20200512&type=ALLBUT0999&response=json'):
    try:
        j=F.get(u,tries=2,gap=3);t=F.table(j,'每日收盤行情') or (j.get('tables') or [j])[0];print('##',u[:80],j.get('stat'),j.get('date'),t.get('title'),t.get('fields'),len(t.get('data') or []),(t.get('data') or [])[:2],(t.get('data') or [])[-1:])
    except Exception as e:print('##',u[:80],repr(e)[:200])
