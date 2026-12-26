import json,glob,numpy as np,pandas as pd,pickle
R='/home/user/market-dashboard/data/stk/'
cal=json.load(open(R+'h/cal.json'));ix=json.load(open(R+'idx.json'))
cols={k:{} for k in 'cohlv'}
for f in glob.glob(R+'h/[0-9]*.json'):
    code=f.split('/')[-1][:-5];d=json.load(open(f));n=d['n'];
    miss=set(d['x']);pos=[];i=d['s']
    while len(pos)<n:
        if i not in miss: pos.append(i)
        i+=1
    c=np.cumsum(d['c'])*d['f']; dt=[cal[p] for p in pos]
    cols['c'][code]=pd.Series(c/100,dt)
    for k in 'ohl': cols[k][code]=pd.Series((c+np.array(d[k])*d['f'])/100,dt)
    cols['v'][code]=pd.Series(np.array(d['v'],float),dt)
H={k:pd.DataFrame(v) for k,v in cols.items()}
new={k:{} for k in 'cohlv'}
def add(day,code,r):
    if not r: return
    c=r[0]
    for k,val in zip('cohlv',(c/100,(c+r[1])/100,(c+r[2])/100,(c+r[3])/100,r[4])): new[k].setdefault(day,{})[code]=val
for m in ix['m']:
    for f in glob.glob(R+f'm/{m}/*.json'):
        d=json.load(open(f))
        for code,rows in d['s'].items():
            for day,r in zip(d['d'],rows): add(day,code,r)
for dd in ix['d']:
    d=json.load(open(R+f'd/{dd}.json'))
    for code,r in d['s'].items(): add(dd,code,r)
P={k:pd.concat([H[k],pd.DataFrame(new[k]).T]).sort_index() for k in 'cohlv'}
pickle.dump(P,open('/home/user/w/panel.pkl','wb'))
c=P['c'];print(c.shape,c.index[0],c.index[-1],c.notna().sum(1).iloc[[0,500,1000,1500,-1]].tolist())
r=c.pct_change(fill_method=None);b=r.stack();b=b[(b.abs()>.11)];print('單日變動>11%:',len(b));print(b.groupby(level=0).size().sort_values().tail(5))
print(c[['2330','6697']].tail(3))
