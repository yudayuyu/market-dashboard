from base import *
F=pd.read_pickle('F.pkl');P=pickle.load(open('panel.pkl','rb'));P={k:v.set_axis(pd.to_datetime(v.index)) for k,v in P.items()}
ix=P['c'].index.intersection(tx.index);meta=json.load(open(R+'data/stk/meta.json'))['s']
cols=[c for c in P['c'].columns if c in meta and '生技' not in str(meta[c][2])];ind=pd.Series({c:meta[c][2] for c in cols});print(ind.value_counts().head(5).to_dict(),len(cols))
c=P['c'].loc[ix,cols];o=P['o'].loc[ix,cols];h=P['h'].loc[ix,cols];v=P['v'].loc[ix,cols];x=tx[ix]
c=c.ffill(limit=3)
turn=(c*v*1000).rolling(20).mean();liq=(turn>=3e7)&c.notna()
def rel(n):return ((c/c.shift(n)).div(x/x.shift(n),axis=0)-1)*100
r5,r20,r60=rel(5),rel(20),rel(60);sc=r5*.2+r20*.5+r60*.3;rk=sc.rank(axis=1,pct=True)*100
rl=c.div(x,axis=0);M=lambda a,n:a.rolling(n).mean()
m20,m60=M(c,20),M(c,60);hh=h.rolling(20).max().shift(1);hc=c.rolling(20).max().shift(1);va=M(v,20).shift(1)
early=(r5>0)&(r20>0)&(r60>0)&(rl>rl.rolling(20).max().shift(1))&(M(rl,20)>M(rl,20).shift(5))&(c>m20)&(m20>m60)&(m20>m20.shift(5))&(c<=hc)&(c>=hc*.95)&(c<=hh)&(c>=hh*.95)&(v>=va)&liq
h240=c.rolling(240,min_periods=200).max().shift(1);h60=c.rolling(60).max().shift(1)
brk240=(c>h240)&(v>=2*va)&liq;brk60=(c>h60)&(v>=2*va)&liq
first=~((c>h240).rolling(20).max().shift(1)>0);b1=brk240&first
g=lambda s:s.T.groupby(ind).transform('sum').T
grp=g(b1.astype(float))>=2; grpS=(c>h240).astype(float).T.groupby(ind).transform('mean').T>=.10
lim=(c/c.shift(1)-1)>=.095   # 收漲停隔天可能買不到，另計
ent=o.shift(-1);reg=pd.DataFrame({k:(x>F.m60[ix]) for k in cols[:1]}).iloc[:,0]
res={n:(c.shift(-n)/ent-1)*100 for n in(20,60)}
mx={n:(h.iloc[::-1].rolling(n).max().iloc[::-1].shift(-1)/ent-1)*100 for n in(60,)}
base={n:res[n].where(liq).mean(axis=1) for n in res}
S={'全部流動股':liq,'RS≥90':(rk>=90)&liq,'RS≥95':(rk>=95)&liq,'提前轉強(現行)':early,'提前轉強且RS≥90':early&(rk>=90),'突破一年高+量2倍(首次)':b1,'突破+RS≥90':b1&(rk>=90),'突破+同產業≥2檔同日':b1&grp,'突破+同產業1成創高':b1&grpS,'突破+共振+RS≥90':b1&grpS&(rk>=90)}
X20,X60,B20,B60,MX=res[20].values,res[60].values,base[20].values[:,None],base[60].values[:,None],mx[60].values
mon=np.array([d.year*12+d.month for d in ix])
def rep(S,sel,nm):
    rows=[]
    for k,m in S.items():
        mm=m.values&sel.values[:,None]&np.isfinite(X60);i,_=np.where(mm);a20=X20[mm];a60=X60[mm];e20=a20-B20[i,0];e60=a60-B60[i,0];w=np.clip(e60,*np.percentile(e60,[1,99])) if len(e60) else e60
        me=pd.Series(e60).groupby(mon[i]).mean();q=me.values[::1];t=q.mean()/(q.std(ddof=1)/np.sqrt(len(q)/3)) if len(q)>5 else np.nan
        rows.append([k,round(m.values[sel.values].sum()/sel.sum(),1),len(a60),*np.round([a20.mean(),a60.mean(),np.median(a60),e20.mean(),e60.mean(),w.mean(),(e60>0).mean()*100,(MX[mm]>=30).mean()*100,(a60<=-15).mean()*100,t],1)])
    print('##',nm);print(pd.DataFrame(rows,columns=['規則','每日檔數','樣本','20日均','60日均','60日中位','20超額','60超額','去極端','贏平均%','60內曾漲30%','60日跌15%','t']).to_string())
yr=pd.Series(ix,ix);al=yr>='2018-01-01'
if __name__=='__main__':
    print('漲停收盤占突破比例',round((b1&lim).sum().sum()/b1.sum().sum()*100))
    rep(S,al,'2018~2026');rep(S,(yr>='2018')&(yr<'2023'),'2018-2022');rep(S,yr>='2023','2023-2026')
    T={k:S[k] for k in('全部流動股','RS≥90','提前轉強(現行)','突破一年高+量2倍(首次)','突破+同產業1成創高')}
    rep(T,al&reg,'加權在季線上');rep(T,al&~reg,'加權在季線下')
    p6=F.p60[ix];rep(T,al&(p6>=40),'站上季線家數≥40%');rep(T,al&(p6<40),'<40%')
