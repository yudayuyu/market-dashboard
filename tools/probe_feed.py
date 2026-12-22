import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
import fetch_feed as F
B = F.basic()
json.dump({c: [x['sh'], x['ind']] for c, x in B.items() if x['sh']}, open(os.path.join(F.FEED, '_sh.json'), 'w'), separators=(',', ':'))
print(len(B))
