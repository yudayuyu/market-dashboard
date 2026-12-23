import sys,os,json
sys.path.insert(0,os.path.dirname(__file__))
import fetch_feed as F
def show(u):
    try:
        j=F.get(u,gap=3)
        t=(j.get('tables') or [j])[0]
        print('URL',u[:110]);print('keys',list(j)[:12],j.get('date'),j.get('stat'),t.get('date'),t.get('title'));print('fields',json.dumps(t.get('fields'),ensure_ascii=False));d=t.get('data') or [];print('n',len(d),json.dumps(d[:1],ensure_ascii=False));print([r for r in d if str(r[0]).strip() in('2330','5388','6488')])
    except Exception as e: print('ERR',u,repr(e)[:200])
show('https://www.twse.com.tw/rwd/zh/fund/T86?date=20261222&selectType=ALLBUT0999&response=json')
show('https://www.twse.com.tw/rwd/zh/fund/T86?date=20261223&selectType=ALLBUT0999&response=json')
show('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=2026%2F12%2F22&response=json')
show('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=2026%2F10%2F22&response=json')
show('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=2026%2F12%2F20&response=json')
