from base import *
F=pd.read_pickle('F.pkl');E=pd.read_pickle('E.pkl');a=F.tx.values;N=len(a)
def fwd(h):return pd.Series([a[i+h]/a[i]-1 if i+h<N else np.nan for i in range(N)],F.index)*100
def fdd(h):return pd.Series([a[i+1:i+1+h].min()/a[i]-1 if i+h<N else np.nan for i in range(N)],F.index)*100
R={h:fwd(h) for h in(20,60,120,250)};DD={h:fdd(h) for h in(20,60,120)}
def eps(m,gap=20):
    out=[];last=-999
    for i,x in enumerate(m.fillna(False).values):
        if x:
            if i-last>gap:out.append(i)
            last=i
    return out
hi60=F.tx.rolling(60).max();hi250=F.tx.rolling(250).max()
near=F.tx>=hi60*.95
p60m=F.p60.rolling(20).mean()
tpn=F.tp/F.tp.rolling(60).max()-1
newhi5=(F.tx>=hi60).rolling(5).max()>0
S={
'全部交易日(基準)':F.tx>0,
'現行:簡化分數≥70(積極)':F.score>=70,'現行:簡化分數<50':F.score<50,
'現行:滾水區':F.z==4,
'現行h1:櫃買相對弱':(F.rsm<0)&(F.rs20<=-3),
'現行h2:加權新高櫃買離高4%':newhi5&(tpn<-.04),
'現行g1:近高點且p60<50且低於均5':near&(F.p60<50)&(F.p60<p60m-5),
'現行:櫃買先破季線':(F.tp<F.o60)&(F.tx>F.m60),
'乖離200≥15':F.bias200>=15,'乖離200≥20':F.bias200>=20,'乖離200≥25':F.bias200>=25,'乖離200≥30':F.bias200>=30,
'維持率≥170':F.est>=170,'維持率≥175':F.est>=175,
'60日漲≥15':F.r60>=15,
'近高點且p60<60':(F.tx>=hi250*.97)&(F.p60<60),'近高點且p60<50':(F.tx>=hi250*.97)&(F.p60<50),
'近高點且p200<60':(F.tx>=hi250*.97)&(F.p200<60),
'近高點且創新低>創新高':(F.tx>=hi250*.95)&(F.nl>F.nh),
'近高點且創新低≥2%':(F.tx>=hi250*.97)&(F.nl>=2),
'近高點且波動≥18':(F.tx>=hi250*.97)&(F.vol20>=18),
}
heat=((F.bias200>=15).astype(int)+(F.est>=170)+(F.r60>=12))
div=(((F.rsm<0)&(F.rs20<=-3)).astype(int)+((F.p60<60)|(F.p60<p60m-5)).astype(int)+(F.nl>=2).astype(int))
nr=F.tx>=hi250*.95
S['過熱≥2/3']=heat>=2;S['過熱≥1且背離≥1']=nr&(heat>=1)&(div>=1);S['過熱≥1且背離≥2']=nr&(heat>=1)&(div>=2);S['過熱≥2且背離≥1']=nr&(heat>=2)&(div>=1);S['過熱≥2且背離≥2']=nr&(heat>=2)&(div>=2);S['背離≥2(近高點)']=nr&(div>=2)
if __name__=='__main__':
    bull=E[E.pk.map(lambda t:F.tx[t]>=hi250[t]*.97)] ;print(bull)
    rows=[]
    for k,m in S.items():
        m=m.fillna(False).astype(bool);ok=m&R[60].notna();e=eps(m)
        e60=[i for i in e if i+60<N]
        hit=sum(1 for i in e60 if DD[60].iloc[i]<=-10)
        cov=0;lead=[];nc=0
        for p in bull.pk:
            j=F.index.get_loc(p)
            if j<0 or (('p60' in k or '維持率' in k or '背離' in k or 'p200' in k or '新低' in k) and p<pd.Timestamp('2019-02-01')):continue
            nc+=1;w=m.values[max(0,j-20):j+6]
            if w.any():cov+=1;lead.append(20-int(np.argmax(w)))
        rows.append([k,int(m.sum()),round(m.mean()*100),f'{cov}/{nc}',np.median(lead) if lead else None,len(e60),f'{hit/len(e60)*100:.0f}%' if e60 else '-',round((DD[60][ok]<=-10).mean()*100),round(R[20][ok].mean(),1),round(R[60][ok].mean(),1),round((R[60][ok]>0).mean()*100),round(R[120][m].mean(),1)])
    print(pd.DataFrame(rows,columns=['規則','天數','%','高點前20~後5日命中','領先中位','次數','60日內跌10%(次)','同(日%)','20日均','60日均','60日勝率','120日均']).to_string())
