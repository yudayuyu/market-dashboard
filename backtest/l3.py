from long import *
hi=G.t.rolling(250).max();base=(DN[60]<=-10);n5=G.t>=hi*.95
m=n5&(G.soxdd<=-10)&(G.index>='1999')
print('持續天數穩健性 (次命中/總次, 60日內跌10%; 中位最大跌)')
for sd in(-8,-10,-12):
  for k in(1,2,3,4,5,6,8):
    q=((G.t>=hi*.95)&(G.soxdd<=sd)&(G.index>='1999')).rolling(k).sum()==k
    ev=[i for i in eps(q,20) if i+60<N];a=[i for i in ev if G.index[i]<pd.Timestamp('2013')]
    print(sd,k,f'{sum(base.iloc[i] for i in ev)}/{len(ev)}','前半',f'{sum(base.iloc[i] for i in a)}/{len(a)}',round(np.median([DN[60].iloc[i] for i in ev]),1),end=' | ')
  print()
q=m.rolling(5).sum()==5
print([(str(G.index[i].date()),round(G.dd.iloc[i],1),round(DN[60].iloc[i],1),round(FW[60].iloc[i],1)) for i in eps(q,20)])
r=G.t.pct_change().fillna(0)
m20=G.m20;up20=(G.t>m20)&(m20>m20.shift(5));b20=G.t<m20*.99
heat=(G.b>=15).astype(int)+(G.r60>=12)+(G.mg60>=15)
arm=lambda x,k=20:x.fillna(False).astype(float).rolling(k).max()>0
def latch(on,off,lo=.5):
    w=[];s=1.
    for a_,b_ in zip(on.fillna(False).values,off.fillna(False).values):
        if s==1 and a_:s=lo
        elif s<1 and b_ and not a_:s=1.
        w.append(s)
    return pd.Series(w,G.index)
def sim(w,s,e,cost=.002):
    x=(w.shift(1)*r-w.diff().abs().shift(1).fillna(0)*cost)[s:e];c=(1+x).cumprod();y=len(x)/247
    return [round((c.iloc[-1]**(1/y)-1)*100,1),round((c/c.cummax()-1).min()*100,1),round(w[s:e].mean()*100),round(w[s:e].diff().abs().sum()/y,1)]
W={'一直持有':G.t*0+1,'費半持續5天→減半,站回月線且費半<8%加回':latch(q,up20&(G.soxdd>-8)),'過熱≥1(20日)+破月線減半':latch(arm(heat>=1)&b20,up20),'過熱≥2(20日)+破月線減半':latch(arm(heat>=2)&b20,up20),
'破月線減半':latch(b20,up20),'破季線減半':latch(G.t<G.m60,G.t>G.m60*1.01),'破年線減半':latch(G.t<G.m240*.99,G.t>G.m240*1.01),'過熱≥2+破月線 或 費半5天':latch(q|(arm(heat>=2)&b20),up20&(G.soxdd>-8)),'過熱≥2+破月線 或 破年線':latch((arm(heat>=2)&b20)|(G.t<G.m240*.99),up20&(G.t>G.m240))}
for s,e in(('2001-06-01','2012-12-31'),('2013-01-01','2018-12-31'),('2019-01-01','2099'),('2001-06-01','2099')):
    print(s,e);print(pd.DataFrame({k:sim(w,s,e) for k,w in W.items()},index=['年化','最大回落','投入%','換手']).T.to_string())
ev=[i for i in eps(arm(heat>=2)&b20,20) if G.index[i]>=pd.Timestamp('2001-06-01') and i+60<N]
print('過熱≥2+破月線 次',len(ev),'60內再跌≥10',sum(base.iloc[i] for i in ev),'再跌≥8',sum(DN[60].iloc[i]<=-8 for i in ev))
for nm,x in(('破月線且無過熱',b20&~arm(heat>=1)&n5),):
    ev=[i for i in eps(x,20) if G.index[i]>=pd.Timestamp('2001-06-01') and i+60<N];print(nm,len(ev),sum(base.iloc[i] for i in ev),sum(DN[60].iloc[i]<=-8 for i in ev))
# 進場分批：恐慌分數（長期版）
pz=(G.dd<=-15).astype(int)+(G.b<=-10)+(G.vix>30)+(G.mg60<=-15);G['pz']=pz
print('長期恐慌分數');
for s,e in(('1999-01-01','2012-12-31'),('2013-01-01','2099')):
    w=G.index<=e;tab({'≥2/4':(pz>=2)&w,'≥3/4':(pz>=3)&w,'4/4':(pz>=4)&w},s)
# 分批模擬：每個恐慌事件，A=一次買 B=20/30/50 依(首次、止跌、站回季線) C=三角型均線(2/5/10年線)
ev=[i for i in eps(pz>=3,60) if G.index[i]>=pd.Timestamp('1999')]
rows=[]
for i in ev:
    end=min(N-1,i+250);a=G.t.values;W_=range(i,end)
    st=next((j for j in range(i+1,end) if a[j]>a[j-9:j+1].mean() and G.m20.iloc[j]*0==0 and a[j]>=a[i:j+1].min()*1.05),None)
    sj=next((j for j in range((st or i)+1,end) if a[j]>G.m60.iloc[j]*1.01),None)
    fx=a[end]
    inv=[(.2,i)]+([(.3,st)] if st else [])+([(.5,sj)] if sj else [])
    ret=sum(w*(fx/a[j]-1) for w,j in inv)*100;path=[sum(w*(a[k]/a[j]-1) for w,j in inv if j<=k)*100 for k in W_]
    path1=[(a[k]/a[i]-1)*100 for k in W_]
    rows.append((G.index[i].date(),pz.iloc[i],G.index[st].date() if st else None,G.index[sj].date() if sj else None,round((fx/a[i]-1)*100,1),round(min(path1),1),round(ret,1),round(min(path),1),round(sum(w for w,_ in inv),1),end-i))
z=pd.DataFrame(rows,columns=['首日','分','止跌','站回季線','一次買1年','途中最深','分批1年','分批最深','投入','天']);print(z.to_string());z=z[z.天==250];print(z[['一次買1年','途中最深','分批1年','分批最深']].describe().round(1).to_string())
