from long import *
hi=G.t.rolling(250).max()
def runs(m,gap):return [i for i in eps(m,gap)]
print('費半領先 門檻穩健性: 日%/次命中(60日內加權跌≥10%)')
base=(DN[60]<=-10)
for s,e in(('1999-01-01','2018-12-31'),('2019-01-01','2099')):
  print(s,'基準日%',round(base[s:e][DN[60][s:e].notna()].mean()*100))
  for nr in(.93,.95,.97):
    for sd in(-8,-10,-12,-15):
      m=(G.t>=hi*nr)&(G.soxdd<=sd)&(G.index>=s)&(G.index<=e);ev=[i for i in eps(m,20) if i+60<N];d=m&DN[60].notna()
      print(nr,sd,'天',int(m.sum()),'日%',round(base[d].mean()*100),'次',f'{sum(base.iloc[i] for i in ev)}/{len(ev)}',end=' | ')
    print()
m=(G.t>=hi*.95)&(G.soxdd<=-10)&(G.index>='1999')
print(pd.DataFrame([(G.index[i].date(),round(G.dd.iloc[i],1),round(G.soxdd.iloc[i],1),round(DN[60].iloc[i],1),round(FW[20].iloc[i],1),round(FW[60].iloc[i],1)) for i in eps(m,20)],columns=['日','加權距高','費半距高','60內最大跌','20日','60日']).to_string())
# 連續 n 天
for k in(3,5):
  mm=m.rolling(k).sum()==k;ev=[i for i in eps(mm,20) if i+60<N];print('連續',k,'天',f'{sum(base.iloc[i] for i in ev)}/{len(ev)}')
# 每次 10% 以上修正高點前後是否亮
a_=G.t.values;pk=tr=0;st=1;E=[]
for i in range(1,N):
    if st:
        if a_[i]>a_[pk]:pk=i
        elif a_[i]<=a_[pk]*.9:st=0;tr=i
    else:
        if a_[i]<a_[tr]:tr=i
        elif a_[i]>=a_[tr]*1.1:E.append((pk,tr));st=1;pk=i
if not st:E.append((pk,tr))
B=[(p,q) for p,q in E if a_[p]>=hi.iloc[p]*.97]
print('多頭高點',len(B),'修正',len(E));mv=m.fillna(False).values
usw2=((G.t>=hi*.95)&(G.usw==2)).values
for p,q in B:
    w=[i for i in range(p-20,q) if mv[i]];w2=[i for i in range(p-20,q) if usw2[i]]
    f=lambda w:(w[0]-p,round((a_[w[0]]/a_[p]-1)*100,1)) if w else None
    print(G.index[p].date(),G.index[q].date(),round((a_[q]/a_[p]-1)*100,1),'乖離',round(G.b.iloc[p],1),'融資60',round(G.mg60.iloc[p],1),'費半亮(離高點天數,當時已跌)',f(w),'美股季線',f(w2))
