from long import *
import sys
pz=(G.dd<=-15).astype(int)+(G.b<=-10)+(G.vix>30)+(G.mg60<=-15);a=G.t.values
m10=G.t.rolling(10).mean().values;m60=G.m60.values;m240=G.m240.values
rows=[]
def nxt(i,f,end):return next((j for j in range(i+1,end) if f(j)),None)
for i in [i for i in eps(pz>=3,60) if G.index[i]>=pd.Timestamp('1999') and i+250<N]:
    end=i+250;st=nxt(i,lambda j:a[j]>m10[j] and a[j]>=a[i:j+1].min()*1.05,end)
    s60=nxt(st,lambda j:a[j]>m60[j]*1.01,end) if st else None;s240=nxt(st,lambda j:a[j]>m240[j]*1.01,end) if st else None
    def pl(inv):
        inv=[(w,j) for w,j in inv if j];return round(sum(w*(a[end]/a[j]-1) for w,j in inv)*100,1),round(min(sum(w*(a[k]/a[j]-1) for w,j in inv if j<=k) for k in range(i,end+1))*100,1)
    tri=[(.2,nxt(i-1,lambda j:a[j]<=G.m480.values[j]*1.02,end)),(.3,nxt(i-1,lambda j:a[j]<=G.m1200.values[j]*1.02,end)),(.5,nxt(i-1,lambda j:a[j]<=G.m2400.values[j]*1.02,end))]
    rows.append([G.index[i].date(),*pl([(1,i)]),*pl([(.2,i),(.3,st),(.5,s60)]),*pl([(.2,i),(.3,st),(.5,s240)]),*pl(tri),round(sum(w for w,j in tri if j),1),round(m240[i]/m240[i-20]*100-100,1)])
z=pd.DataFrame(rows,columns=['首日','一次','最深','20/30/50季線','深','20/30/50年線','深2','三角均線','深3','三角投入','年線斜率']);print(z.to_string());print(z.iloc[:,1:].agg(['mean','median','min']).round(1).to_string())
print(G.iloc[-1].round(1).to_dict());print(pz.iloc[-30:].tolist())
