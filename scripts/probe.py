import sys,os,glob,hashlib
sys.path.insert(0,'tools')
import fetch_feed as F
h=lambda:{p:open(p).read() for p in glob.glob('data/feed/*.json')}
a=h();F.rv_repair();b=h()
print(F.LOG)
for p in b:
    if a.get(p)!=b[p]: print('@@',p,b[p])
