from warn import *
r=F.tx.pct_change().fillna(0)
def sim(w,start,end='2099',cost=.002):
    w=w.astype(float);x=(w.shift(1)*r-w.diff().abs().shift(1).fillna(0)*cost)[start:end];c=(1+x).cumprod()
    y=len(x)/245;return dict(CAGR=(c.iloc[-1]**(1/y)-1)*100,MDD=((c/c.cummax()-1).min())*100,投入=w[start:end].mean()*100,換手=w[start:end].diff().abs().sum()/y)
def latch(on,off,lo=.5):
    w=[];s=1.
    for a_,b_ in zip(on.fillna(False).values,off.fillna(False).values):
        if s==1 and a_:s=lo
        elif s<1 and b_ and not a_:s=1.
        w.append(s)
    return pd.Series(w,F.index)
t=F.tx;arm=lambda m,k=20:m.fillna(False).astype(float).rolling(k).max()>0
H1=heat>=1;H2=heat>=2
b20=(t<F.m20*.99);b60=(t<F.m60);lo20=t<=t.rolling(20).min();up20=(t>F.m20)&(F.m20>F.m20.shift(5));up60=t>F.m60*1.01
W={'一直持有':pd.Series(1.,F.index),
'過熱≥2就減半,過熱退且站回月線加回':latch(heat>=2,(heat<1)|((heat<2)&up20)),
'跌破季線減半,站回加回(純趨勢)':latch(b60,up60),
'跌破月線減半(純趨勢)':latch(b20,up20),
'過熱≥1(20日內)+跌破月線':latch(arm(H1)&b20,up20),
'過熱≥2(20日內)+跌破月線':latch(arm(H2)&b20,up20),
'過熱≥2+20日新低':latch(arm(H2)&lo20,up20),
'背離≥2(20日內)+跌破月線':latch(arm(nr&(div>=2))&b20,up20),
'過熱≥1或背離≥2 +跌破月線':latch((arm(H1)|arm(nr&(div>=2)))&b20,up20),
'過熱≥1且背離≥1 +跌破月線':latch(arm(nr&H1&(div>=1))&b20,up20),
'簡化分數<50減半,≥60加回(現行近似)':latch(F.score<50,F.score>=60),
'簡化分數<70減半,≥70加回(現行積極/警戒)':latch(F.score<70,F.score>=70)}
if __name__=='__main__':
  for a_,b_ in(('2019-02-01','2022-12-31'),('2023-01-01','2099'),('2019-02-01','2099')):
    print(a_,b_);print(pd.DataFrame({k:sim(w,a_,b_) for k,w in W.items()}).T.round(1).to_string())
  # 觸發事件
  for nm,m in (('過熱≥1或背離≥2 +跌破月線',(arm(H1)|arm(nr&(div>=2)))&b20),('過熱≥2+跌破月線',arm(H2)&b20),('單純跌破月線(近高點20日內)',arm(nr)&b20)):
    e=[i for i in eps(m) if F.index[i]>=pd.Timestamp('2019-02-01')]
    print(nm,len(e));print(pd.DataFrame([(F.index[i].date(),int(heat.iloc[i-20:i+1].max()),int(div.iloc[i-20:i+1].max()),round(F.dd.iloc[i],1),round(DD[60].iloc[i],1),round(R[20].iloc[i],1),round(R[60].iloc[i],1)) for i in e],columns=['日','熱','背','距高','60日內最大跌','20日','60日']).to_string())
