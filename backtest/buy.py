from sim import *
R[250]=fwd(250);DD[250]=fdd(250)
F['ld5']=F.ldn.rolling(5).max()
B={'基準(2019-02起全部)':F.index>=pd.Timestamp('2019-02-01'),
'維持率<150':F.est<150,'維持率<140':F.est<140,'維持率<135':F.est<135,'維持率<130':F.est<130,
'p60<15':F.p60<15,'p60<10':F.p60<10,'p60<5':F.p60<5,'p20<10':F.p20<10,'p20<5':F.p20<5,
'跌停≥100':F.ldn>=100,'跌停≥300':F.ldn>=300,'創新低≥20%':F.nl>=20,'創新低≥40%':F.nl>=40,
'乖離200≤-10':F.bias200<=-10,'乖離200≤-15':F.bias200<=-15,'冰水區':F.z==0,'近2年線':F.tx<=F.m480*1.02,'距高≤-15':F.dd<=-15,'距高≤-20':F.dd<=-20}
pz=(F.est<140).astype(int)+(F.p60<10)+(F.p20<10)+(F.nl>=20)+(F.dd<=-15)+(F.ld5>=100)
F['pz']=pz
for k in(2,3,4,5):B[f'恐慌≥{k}/6']=pz>=k
armp=lambda k,n=20:(pz>=k).astype(float).rolling(n).max()>0
stop=(F.tx>F.tx.rolling(5).mean())&(F.est>F.est.rolling(10).min()+3)
up10=(F.tx>ma(F.tx,10))&(F.p20>=F.p20.rolling(10).min()+10)
for k in(3,4):
  B[f'恐慌≥{k}後止跌(5日線+維持率回升3)']=armp(k)&stop
  B[f'恐慌≥{k}後止跌(10日線+p20回升10)']=armp(k)&up10
if __name__=='__main__':
    rows=[];ok0=F.index>=pd.Timestamp('2019-02-01')
    for k,m in B.items():
        m=pd.Series(m,F.index).fillna(False).astype(bool)&ok0;e=eps(m,40)
        g=lambda X:[X.iloc[i] for i in e if X.iloc[i]==X.iloc[i]]
        f=lambda X:f'{np.median(g(X)):.1f}' if g(X) else '-'
        rows.append([k,int(m.sum()),len(e),f(DD[60]),f'{min(g(DD[60])):.0f}' if g(DD[60]) else '-',f(R[20]),f(R[60]),f(R[120]),f(R[250]),f'{sum(x>0 for x in g(R[120]))}/{len(g(R[120]))}',f'{sum(x>0 for x in g(R[250]))}/{len(g(R[250]))}',round(R[60][m].mean(),1),round(R[120][m].mean(),1),round(R[250][m].mean(),1)])
    print(pd.DataFrame(rows,columns=['規則','天','次','再跌中位60','最深','20中位','60中位','120中位','250中位','120勝','250勝','日均60','日均120','日均250']).to_string())
    for nm in('恐慌≥3/6','恐慌≥4/6','恐慌≥3後止跌(10日線+p20回升10)','恐慌≥3後止跌(5日線+維持率回升3)'):
        e=eps(B[nm]&ok0,40);print(nm);print(pd.DataFrame([(F.index[i].date(),pz.iloc[i],round(F.tx.iloc[i]),F.est.iloc[i],round(F.dd.iloc[i],1),round(DD[60].iloc[i],1),*(round(R[h].iloc[i],1) for h in(20,60,120,250))) for i in e],columns=['日','分','加權','維持率','距高','再跌','20','60','120','250']).to_string())
    print(F.loc['2026-10-26':,['tx','est','p60','p20','nl','ldn','dd','pz']].round(1).to_string())
