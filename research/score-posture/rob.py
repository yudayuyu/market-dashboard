from an import *
import an
G6=G.s6;print('分段 (6項): 回溫 vs 警戒 60日後均、勝率、段數')
for cut in(False,True):
  l=label(G6,'B',G.h3,cut,3)
  for a_,b_ in(('1999','2006'),('2007','2012'),('2013','2018'),('2019','2026')):
    x=(G.index>=a_)&(G.index<=b_+'-12-31')&G.f60.notna();r=[a_+'-'+b_,cut]
    for k in('回溫','警戒','積極','過熱'):
        m=x&(l==k);r+=[k,0] if not m.any() else [k,m.sum(),round(G.f60[m].mean(),1),round((G.f60[m]>0).mean()*100),round((G.d60[m]<=-10).mean()*100)]
    print(*r)
  # 以「進入該標籤」當天計，避免重疊
  e=l!=l.shift();
  for k in('回溫','警戒','積極','過熱'):
    m=e&(l==k)&G.f60.notna();print(' 進場日',cut,k,m.sum(),round(G.f60[m].mean(),1),round((G.f60[m]>0).mean()*100),round((G.d60[m]<=-10).mean()*100))
x=G6.notna()
print('高點當天標籤');o_=old(G6);n=label(G6,'B',G.h3,True,3);pk=[i for i,j in legs() if G.index[i]>=pd.Timestamp('1999')]
r=pd.DataFrame([(str(G.index[i])[:10],G6.iloc[i],o_.iloc[i],n.iloc[i]) for i in pk]);print(r[2].value_counts().to_dict(),r[3].value_counts().to_dict());print(pd.crosstab(r[2],r[3]))
i45=[(j,next((k for k in range(j,N) if n.iloc[k]=='回溫'),None)) for i,j in legs() if i in pk and G6.iloc[j]<50]
v=[(k-j,(a[k]/a[j]-1)*100) for j,k in i45 if k];print('低點到回溫',np.median(v,axis=0),len(v))
print('模擬只減碼不換標：現行+行動卡減到75/60');l=o_.where(~(G.cut&(o_=='積極')),'警戒');print(sim(l,x,{**E0,'警戒':.6}))
