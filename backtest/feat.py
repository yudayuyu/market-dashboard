from base import *
P=pickle.load(open('panel.pkl','rb'));C=P['c'].copy();C.index=pd.to_datetime(C.index);V=P['v'].copy();V.index=C.index
C=C.loc[C.index.isin(tx.index)];V=V.loc[C.index]
r=C.pct_change(fill_method=None);n=C.notna().sum(axis=1)
F=pd.DataFrame(index=tx.index);F['tx']=tx;F['tp']=tp
for k in(20,50,60,200,240,480,1200):F[f'm{k}']=ma(tx,k);F[f'o{k}']=ma(tp,k)
F['bias200']=(tx/F.m200-1)*100;F['bias60']=(tx/F.m60-1)*100
for k in['est','p20','p60','up','dn']:F[k]=D[k]
F['p60']=F.p60.where(F.index>='2018-04-10')
F['est']=F.est.where(F.index>='2019-01-01')  # 成本線暖機一年
F['ld']=((r<=-.095).sum(axis=1)/n*100);F['lu']=((r>=.095).sum(axis=1)/n*100);F['ldn']=(r<=-.095).sum(axis=1)
hi=C.rolling(240,min_periods=200).max();lo=C.rolling(240,min_periods=200).min()
F['nh']=(C>=hi).where(hi.notna()).mean(axis=1)*100;F['nl']=(C<=lo).where(lo.notna()).mean(axis=1)*100
F.loc[F.index<'2017-12-01',['nh','nl']]=np.nan
m20=C.rolling(20).mean();F['p200']=(C>C.rolling(200).mean()).where(C.rolling(200).mean().notna()).mean(axis=1)*100
F.loc[F.index<'2017-11-01','p200']=np.nan
F['tv']=(C*V).sum(axis=1)/1e5; F['tvr']=F.tv.rolling(20).mean()/F.tv.rolling(240).mean()
rs=tp/tx;F['rs20']=(rs/rs.shift(20)-1)*100;F['rsm']=rs/ma(rs,60)-1
F['r20']=(tx/tx.shift(20)-1)*100;F['r60']=(tx/tx.shift(60)-1)*100;F['r120']=(tx/tx.shift(120)-1)*100
F['dd']=(tx/tx.rolling(250,min_periods=60).max()-1)*100
F['vol20']=np.log(tx).diff().rolling(20).std()*np.sqrt(250)*100
d=lambda s:np.sign(((s/s.shift(5)-1)).where(lambda x:x.abs()>.001,0))
dS,dM,dL=d(ma(tx,10)),d(ma(tx,50)),d(F.m200);p=F.bias200
z=pd.Series(2,F.index);
z[:]=np.select([(dL==-1)&(p<=-10)&(dS!=1)&(dM!=1),(dL==1)&(dM==1)&(dS==1)&(p>=10),(dL==-1)|(p<-3),(dL==1)&(p>3),p>=10,p<=-10],[0,4,1,3,3,1],2)
F['z']=z.where(F.m200.notna())
def score(r):
    if np.isnan(r.z):return np.nan
    I=[(18,[8,28,55,80,95][int(r.z)])]
    if r.p60==r.p60:I.append((9,min(100,r.p60*1.6)))
    if r.o240==r.o240 and r.m240==r.m240:
        ob=r.tp<r.o240;ta=r.tx>r.m240;I.append((6,(30 if ta else 20) if ob else (85 if ta else 45)))
    return round(sum(a*b for a,b in I)/sum(a for a,_ in I))
F['score']=F.apply(score,axis=1)
F.to_pickle('F.pkl')
# 10% 以上修正（收盤高低點）
ev=[];pk=0;tr=0;state='up'
a=tx.values
for i in range(1,len(a)):
    if state=='up':
        if a[i]>a[pk]:pk=i
        elif a[i]<=a[pk]*.9:state='dn';tr=i;cf=i
    else:
        if a[i]<a[tr]:tr=i
        elif a[i]>=a[tr]*1.1:ev.append((pk,tr,cf));state='up';pk=i
if state=='dn':ev.append((pk,tr,cf))
E=pd.DataFrame([(tx.index[p],tx.index[t],(a[t]/a[p]-1)*100,t-p,tx.index[c]) for p,t,c in ev],columns=['pk','tr','dd','n','cf']);E.to_pickle('E.pkl')
pd.set_option('display.width',250);pd.set_option('display.max_columns',40)
print(E.round(1))
cols=['score','z','bias200','bias60','r60','r120','est','p20','p60','p200','nh','nl','rs20','lu','tvr','vol20']
print('--高點');print(F.loc[E.pk,cols].round(1));print('--低點');print(F.loc[E.tr,cols+['ldn']].round(1))
print('--now');print(F[cols].tail(3).round(1))
print(F[cols].describe().loc[['5%' if 0 else '25%','50%','75%','max']].round(1))
