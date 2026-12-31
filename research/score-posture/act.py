import sys;sys.path.insert(0,'/home/user/yudayuyu-tw-notes/tools')
import action,pandas as pd,numpy as np
action.SPAN=2440   # 2017 起，恐慌分數用 2019 起
from an import *
out,rows=action.build();RR=action.RULE
ev=None;last=-999;hit=[]
for k,x in enumerate(rows):   # 與 action.build 同一段規則
    if x['pn']>=3:
        if (ev is None or ev['b'][2] or k-ev['k']>250) and k-last>40:ev={'k':k,'k2':k,'b':[x['t'],None,None]};hit.append((x['d'],1,x['t']))
        last=k
    if not ev or ev['k']==k:continue
    if not ev['b'][1]:
        calm=x['t']>x['m10'] and x['p20up'] is not None and x['p20up']>=10
        if x['t']<=ev['b'][0]*.9 or k-ev['k']>=20 and calm:ev['b'][1],ev['k2']=x['t'],k;hit.append((x['d'],2,x['t']))
    elif not ev['b'][2] and k-ev['k2']>=20 and x['t']>x['m60']*1.01:ev['b'][2]=x['t'];hit.append((x['d'],3,x['t']))
s=G.s9;fin=label(s,'B',G.h3,True,3);noc=label(s,'B',G.h3,False,3);o_=old(s)
print(pd.DataFrame([(d,b,round(t),s[d],o_[d],noc[d],fin[d],G.cut[d]) for d,b,t in hit if d>='2019'],columns=['日','批','加權','分','現行','新(不看行動卡)','新','行動卡減碼中']).to_string())
h=pd.Series({pd.Timestamp(x['d']):x['L'][0] for x in rows})['2019':];g=G.h3.reindex(h.index);print('燈1 與正式程式不同天數',(h!=g).sum(),'/',len(h))
x=s.notna()
print('現行積極而行動卡減碼中：',(x&(o_=='積極')&G.cut).sum(),'天；現行積極而過熱',(x&(o_=='積極')&G.h3).sum(),'；過熱但分數<70',(x&(s<70)&G.h3).sum())
print('目前',s.iloc[-1],o_.iloc[-1],fin.iloc[-1],fin.iloc[-45:].groupby((fin.iloc[-45:]!=fin.iloc[-45:].shift()).cumsum()).agg(['first','size']).values.tolist())
