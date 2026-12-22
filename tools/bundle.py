#!/usr/bin/env python3
"""把 data/feed/*.json 合併成 data/feed/bundle.json，網頁只要讀一次。"""
import json, os, glob, datetime
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEED = os.path.join(ROOT, 'data', 'feed')
docs = {}
for p in sorted(glob.glob(os.path.join(FEED, '*.json'))):
    k = os.path.basename(p)[:-5]
    if k == 'bundle' or k.startswith('_'):
        continue
    try:
        docs[k] = json.load(open(p, encoding='utf-8'))
    except Exception as e:
        print('skip', k, e)
days = sorted(k[2:] for k in docs if k.startswith('d-'))
out = {'upd': days[-1] if days else '', 'built': datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).isoformat(timespec='minutes') + 'Z', 'docs': docs}
json.dump(out, open(os.path.join(FEED, 'bundle.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('bundle', len(docs), 'docs, upd', out['upd'])


# 廣度與維持率的歷史資料（data/data.json）拆成幾個直欄格式的小檔，給 Claude 版的「廣度與維持率」分頁用。
# 放在 kline/ 底下，Claude 版同步時會跟 K 線一起帶過去；沒有變動的年份內容不變，不會重寫。
def breadth_parts():
    days = json.load(open(os.path.join(ROOT, 'data', 'data.json'), encoding='utf-8'))['days']
    kd = os.path.join(FEED, 'kline')
    os.makedirs(kd, exist_ok=True)
    y1 = int(days[-1]['t'][:4])
    for y in range(2018, y1 + 1, 2):
        part = [x for x in days if y <= int(x['t'][:4]) < y + 2]
        if not part:
            continue
        keys = sorted({k for x in part for k in x if k != 'cnt'})
        doc = {'kind': 'breadth', 'date': part[-1]['t'], 'n': len(part), 'f': {k: [x.get(k) for x in part] for k in keys}}
        doc['f']['cnt'] = [','.join(map(str, x['cnt'])) for x in part]
        json.dump(doc, open(os.path.join(kd, 'BD-%d.json' % y), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('breadth parts to', days[-1]['t'])


try:
    breadth_parts()
except Exception as e:
    print('breadth parts failed', repr(e))
