import os, sys, json
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
import fetch_feed as F
out = {}
for k, s in (('VIX', '%5EVIX'), ('SOX', '%5ESOX'), ('SPX', '%5EGSPC'), ('IXIC', '%5EIXIC'), ('DJI', '%5EDJI')):
    j = F.get('https://query1.finance.yahoo.com/v8/finance/chart/%s?period1=1483228800&period2=4000000000&interval=1d' % s, tries=5)
    r = j['chart']['result'][0]
    q = r['indicators']['quote'][0]['close']
    out[k] = {datetime.fromtimestamp(t, timezone.utc).date().isoformat(): round(c, 2) for t, c in zip(r['timestamp'], q) if c}
    print(k, len(out[k]))
json.dump(out, open(os.path.join(F.FEED, '_ushist.json'), 'w'), separators=(',', ':'))
