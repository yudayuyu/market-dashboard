import json,gzip,numpy as np,pandas as pd
R='/home/user/work/backtest/raw/';M='/home/user/yudayuyu-tw-notes/data/'
rd=lambda n:json.load(gzip.open(R+n+'.json.gz'))
J=lambda n:json.load(open(M+n))
def y(n):
    s=pd.Series({r[0]:r[4] for r in rd(n) if r[4]});
    try:
        c=J(f'feed/px-{n}.json')['closes'];s=pd.Series(c,dtype=float).combine_first(s) if n!='TWII' else s
    except FileNotFoundError: pass
    s.index=pd.to_datetime(s.index);return s.sort_index()
L=J('feed/lead.json');ix=pd.to_datetime(L['d'])
q=pd.DataFrame(rd('fm_taiex'));q.index=pd.to_datetime(q.date);f=q.close.astype(float);f=f[f>0]
t=pd.Series(L['tx'],ix,dtype=float).combine_first(f.combine_first(y('TWII'))).sort_index()
o=pd.DataFrame(rd('fm_tpex'));o.index=pd.to_datetime(o.date);o=o.close.astype(float);o=o[o>0]
o=pd.Series(L['tp'],ix,dtype=float).combine_first(o).reindex(t.index).ffill(limit=3)
def us(s):  # 台股當天只看得到前一個美股交易日
    s=s.copy();s.index=s.index+pd.Timedelta(days=1);return s.reindex(t.index.union(s.index)).ffill().reindex(t.index)
D=pd.DataFrame(J('data.json')['days']);D.index=pd.to_datetime(D.t);D=D.reindex(t.index)
G=pd.DataFrame({'t':t,'o':o})
ma=lambda s,n:s.rolling(n).mean()
d=lambda s:np.sign((s/s.shift(5)-1).where(lambda x:x.abs()>.001,0))
m200=ma(t,200);p=(t/m200-1)*100;dS,dM,dL=d(ma(t,10)),d(ma(t,50)),d(m200)
z=pd.Series(np.select([(dL==-1)&(p<=-10)&(dS!=1)&(dM!=1),(dL==1)&(dM==1)&(dS==1)&(p>=10),(dL==-1)|(p<-3),(dL==1)&(p>3),p>=10,p<=-10],[0,4,1,3,3,1],2),t.index)
G['z']=z;G['bias']=p
raw={n:y(n) for n in('SOX','IXIC','SPX','DJI')};vix=us(y('VIX'));G['vix']=vix
q60=sum(us((s<ma(s,60)).astype(float)) for s in raw.values());q240=sum(us((s<ma(s,240)).astype(float)) for s in raw.values())
G['soxdd']=us((raw['SOX']/raw['SOX'].rolling(63).max()-1)*100);spxdd=us((raw['SPX']/raw['SPX'].rolling(63).max()-1)*100)
G['est']=D.est.where(D.index>='2019-01-01').astype(float).ffill(limit=2);G['p60']=D.p60.where(D.index>='2018-04-10').astype(float);G['p20']=D.p20.astype(float)
b=J('feed/b50.json');bp=pd.Series([(1-a/n)*100 if n else np.nan for a,n in zip(b['ab240'],b['n240'])],pd.to_datetime(b['dm'])).reindex(t.index)
I=pd.DataFrame(rd('fm_inst'));fi=I[I.name=='Foreign_Investor'].set_index('date');fi=(fi.buy-fi.sell);fi.index=pd.to_datetime(fi.index);fi=fi.reindex(t.index)
for k,v in J('feed/chips.json').items() if False else []:pass
c=J('feed/chips.json');fi=fi.combine_first(pd.Series(c['fi'],pd.to_datetime(c['d'])).reindex(t.index))
st=[];r=0
for v in fi:
    if v!=v:r=0;st.append(np.nan);continue
    s=1 if v>0 else -1;r=r+s if r*s>0 else s;st.append(r)
st=pd.Series(st,t.index)
vs=lambda x,e,v,dflt:pd.Series(np.select([x.isna()]+e,[np.nan]+v,dflt),t.index)
m1200=ma(t,1200);m240=ma(t,240);o240=ma(o,240)
lamps=(z==0).astype(int)+((t<=m1200*1.02)|(bp>=30)).astype(int)+(G.est<150).astype(int)+(vix>30).astype(int)+((G.soxdd<=-15)|(spxdd<=-5)|(q60>=3)).astype(int)
S={'z':(18,z.map(dict(enumerate([8,28,55,80,95]))).where(m200.notna())),
'lamp':(14,(100-lamps*20).where(m200.notna())),
'est':(10,vs(G.est,[G.est>=166,G.est>=150,G.est>=140,G.est>=130],[95,70,45,25],10)),
'vix':(10,vs(vix,[vix<15,vix<20,vix<30,vix<40],[95,80,55,28],10)),
'us':(10,100-q60/4*75-q240/4*25),
'bp':(10,(100-bp*1.4).clip(0,100)),
'br':(9,(G.p60*1.6).clip(upper=100)),
'fi':(7,vs(st,[st>=3,st>0,st<=-5,st<0],[80,65,20,40],50)),
'otc':(6,pd.Series(np.where(o240.isna()|m240.isna(),np.nan,np.where(o<o240,np.where(t>m240,30,20),np.where(t>m240,85,45))),t.index))}
def comb(ks):
    A=pd.DataFrame({k:S[k][1] for k in ks});w=pd.Series({k:S[k][0] for k in ks})
    return ((A*w).sum(axis=1)/(A.notna()*w).sum(axis=1)).round()
G['s9']=comb(list(S)).where(G.index>='2019-01-02')
G['s6']=comb(['z','lamp','vix','us','fi','otc']).where((G.index>='1999-01-04')&m200.notna())
G['s3']=comb(['z','br','otc']).where(G.index>='1999-01-04')
G['r60']=(t/t.shift(60)-1)*100;G['m20']=ma(t,20);G['m60']=ma(t,60);G['dd']=(t/t.rolling(250,min_periods=60).max()-1)*100
G['h3']=((G.bias>=15).astype(int)+(G.est>=170)+(G.r60>=12))>=2      # 行動卡燈1（長期資料沒有維持率時＝另兩項都要）
near=(G.dd>=-5)&(G.soxdd<=-10);run=near.groupby((~near).cumsum()).cumsum()
l2=run>=5;l3=(t<G.m20*.99)&(G.h3.rolling(20,min_periods=1).max()>0);cut=[];cu=False
bk=(t>G.m20)&(G.m20>G.m20.shift(5))&(G.soxdd>-8)
for a_,b_ in zip(l2|l3,bk):
    if a_:cu=True
    elif cu and b_:cu=False
    cut.append(cu)
G['cut']=cut
G.to_pickle('G.pkl')
if __name__=='__main__':
    pd.set_option('display.width',250)
    print(G[['t','z','est','p60','vix','s9','s6','s3','h3','cut']].iloc[[-1,-20,-60,-120]])
    print({k:(v[1].iloc[-1]) for k,v in S.items()}, 'lamps',lamps.iloc[-1])
    x=G[G.s9.notna()];print(x[['s9','s6','s3']].corr().round(2),(x.s9-x.s3).describe().round(1),(x.s9-x.s6).abs().median(),len(t),(t.pct_change().abs()>.1).sum())
