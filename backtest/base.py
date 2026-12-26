import json,numpy as np,pandas as pd,pickle,glob,gzip
R='/home/user/market-dashboard/'
L=json.load(open(R+'data/feed/lead.json'))
tx=pd.Series(L['tx'],pd.to_datetime(L['d']),dtype=float);tp=pd.Series(L['tp'],tx.index,dtype=float)
D=pd.DataFrame(json.load(open(R+'data/data.json'))['days']);D.index=pd.to_datetime(D.t)
def ma(s,n):return s.rolling(n).mean()
