import json,gzip,numpy as np,pandas as pd
R='/home/user/market-dashboard/backtest/raw/'
rd=lambda n:json.load(gzip.open(R+n+'.json.gz'))
def y(n):
    d=[(r[0],r[4]) for r in rd(n) if r[4]];s=pd.Series(dict(d));s.index=pd.to_datetime(s.index);return s
T=y('TWII');L=json.load(open('/home/user/market-dashboard/data/feed/lead.json'));Lt=pd.Series(L['tx'],pd.to_datetime(L['d']),dtype=float)
q=pd.DataFrame(rd('fm_taiex'));q.index=pd.to_datetime(q.date);f=q.close.astype(float);f=f[f>0]
x=pd.concat([T,f,Lt],axis=1,keys=list('abc'));print('來源差>0.5%:',int(((x.a/x.b-1).abs()>.005).sum()),int(((x.b/x.c-1).abs()>.005).sum()))
t=f.combine_first(T);t=Lt.combine_first(t).sort_index();print(len(t),t.index[0],(t.pct_change().abs()>.075).sum())
m=pd.DataFrame(rd('fm_margin'));m=m[m.name=='MarginPurchaseMoney'].set_index('date').TodayBalance.astype(float);m.index=pd.to_datetime(m.index);m=m[m>0]
o=pd.DataFrame(rd('fm_tpex'));o.index=pd.to_datetime(o.date);o=o.close.astype(float);o=o[o>0]
def us(n):  # 台股當天能看到的是前一個美股交易日
    s=y(n);s.index=s.index+pd.Timedelta(days=1);return s.reindex(t.index.union(s.index)).ffill().reindex(t.index)
G=pd.DataFrame({'t':t});
G['vix'],G['sox'],G['spx']=us('VIX'),us('SOX'),us('SPX');G['mg']=m.reindex(t.index).ffill(limit=5);G['o']=o.reindex(t.index).ffill(limit=3)
for k in(20,60,200,240,480,1200,2400):G[f'm{k}']=t.rolling(k).mean()
G['b']=(t/G.m200-1)*100;G['r60']=(t/t.shift(60)-1)*100;G['dd']=(t/t.rolling(250,min_periods=60).max()-1)*100
G['mg60']=(G.mg/G.mg.shift(60)-1)*100;G['soxdd']=(G.sox/G.sox.rolling(63).max()-1)*100;G['spxdd']=(G.spx/G.spx.rolling(63).max()-1)*100
G['usw']=((G.sox<G.sox.rolling(60).mean()).astype(int)+(G.spx<G.spx.rolling(60).mean()))
a=t.values;N=len(a)
FW={h:pd.Series([a[i+h]/a[i]*100-100 if i+h<N else np.nan for i in range(N)],t.index) for h in(20,60,120,250)}
DN={h:pd.Series([a[i+1:i+h+1].min()/a[i]*100-100 if i+h<N else np.nan for i in range(N)],t.index) for h in(60,250)}
def eps(m,gap=40):
    out=[];last=-999
    for i,x in enumerate(m.fillna(False).values):
        if x:
            if i-last>gap:out.append(i)
            last=i
    return out
def tab(S,since='1999-01-01',gap=40):
    rows=[]
    for k,m in S.items():
        m=m&(G.index>=since);e=[i for i in eps(m,gap) if i+250<N];g=lambda X:np.array([X.iloc[i] for i in e])
        dd=m&FW[60].notna()
        rows.append([k,int(m.sum()),len(e)]+([round(np.median(g(DN[60])),1),round(g(DN[250]).min()),round(np.median(g(FW[60])),1),round(np.median(g(FW[120])),1),round(np.median(g(FW[250])),1),f'{(g(FW[250])>0).sum()}/{len(e)}',round((DN[60][dd]<=-10).mean()*100),round(FW[60][m].mean(),1),round(FW[250][m].mean(),1)] if e else ['']*9))
    print(pd.DataFrame(rows,columns=['規則','天','次','60內再跌中位','250內最深','60中位','120中位','250中位','250勝','日:60內跌10%','日均60','日均250']).to_string())
