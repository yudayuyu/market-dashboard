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
