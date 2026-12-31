import pandas as pd,numpy as np
pd.set_option('display.width',250);pd.set_option('display.max_columns',40)
G=pd.read_pickle('G.pkl');a=G.t.values;N=len(a)
def fw(h):return pd.Series([a[i+h]/a[i]*100-100 if i+h<N else np.nan for i in range(N)],G.index)
def dn(h):return pd.Series([a[i+1:i+h+1].min()/a[i]*100-100 if i+h<N else np.nan for i in range(N)],G.index)
G['f20'],G['f60'],G['f120'],G['d60']=fw(20),fw(60),fw(120),dn(60)
# 10% 修正的高低點
def legs(th=.1):
    ev=[];pk=tr=0;st='u'
    for i in range(1,N):
        if st=='u':
            if a[i]>a[pk]:pk=i
            elif a[i]<=a[pk]*(1-th):st='d';tr=i
        else:
            if a[i]<a[tr]:tr=i
            elif a[i]>=a[tr]*(1+th):ev.append((pk,tr));st='u';pk=i
    if st=='d':ev.append((pk,tr))
    return ev
def tab(lab,x):
    r=[]
    for k in lab.dropna().unique():
        m=x&(lab==k);e=(m&~m.shift(1,fill_value=False)).sum();g=G[m&G.f60.notna()]
        r.append([k,m.sum(),e,g.f20.mean(),g.f60.mean(),(g.f60>0).mean()*100,g.f120.mean(),(g.d60<=-10).mean()*100])
    g=G[x&G.f60.notna()];r.append(['全部',x.sum(),0,g.f20.mean(),g.f60.mean(),(g.f60>0).mean()*100,g.f120.mean(),(g.d60<=-10).mean()*100])
    return pd.DataFrame(r,columns=['標籤','天','段','20日後','60日後','60勝%','120日後','60日內跌10%的%']).round(1).to_string()
def direc(s,kind):
    """50~69 分時的方向：up=由低往上、dn=由高往下"""
    out=[];d_='dn' if s.dropna().iloc[0]>=50 else 'up';run=0;pk=0;lo=100
    m20=s.shift(20)
    for i,v in enumerate(s):
        if v!=v:out.append(None);continue
        if kind=='A':       # 上一個離開的區
            if v<50:d_='up'
            elif v>=70:d_='dn'
        elif kind=='B':     # 真的到過低檔(≤45)才算由低往上；到過 70 算由高往下
            if v<=45:d_='up'
            elif v>=70:d_='dn'
        elif kind=='C':     # B + 回溫中從這波最高分掉 10 分以上，改為警戒；警戒中從最低分升 10 分恢復
            if v<=45:d_='up';pk=v
            elif v>=70:d_='dn';lo=v
            elif d_=='up':
                pk=max(pk,v)
                if v<=pk-10:d_='dn';lo=v
            else:
                lo=min(lo,v)
                if v>=lo+10:d_='up';pk=v
        elif kind=='D':     # 跟 20 日前比
            o=m20.iloc[i];d_='up' if v>=o else 'dn'
        out.append(d_)
    return pd.Series(out,s.index)
def label(s,kind,hot,cut=False,buf=0):
    dr=direc(s,kind);r=[];band=None
    for v,q,h,c in zip(s,dr,hot,G.cut):
        if v!=v:r.append(None);continue
        n=0 if v<30 else 1 if v<50 else 2 if v<70 else 3
        if band is None:band=n
        elif n!=band:  # 緩衝：要越過界線 buf 分才換級
            L=[0,30,50,70,101]
            if v>=L[band+1]+buf-(0) and n>band or v<L[band]-buf and n<band:band=n
        x=['留現金','保守','回溫' if q=='up' else '警戒','過熱' if h else '積極'][band]
        if cut and c and x in('積極','過熱','回溫'):x='警戒'
        r.append(x)
    return pd.Series(r,s.index)
old=lambda s:pd.Series(pd.cut(s,[-1,29.5,49.5,69.5,101],labels=['留現金','保守','警戒','積極']).astype(object),s.index)
def sim(lab,x,E,cost=.002):
    w=lab.map(E).astype(float)[x].shift(1);r=G.t.pct_change()[x];w=w.fillna(.5)
    R=w*r-w.diff().abs().fillna(0)*cost;c=(1+R).cumprod();y=x.sum()/245
    return [round((c.iloc[-1]**(1/y)-1)*100,1),round((c/c.cummax()-1).min()*100),round(R.mean()/R.std()*245**.5,2),round(w.mean()*100)]
def sw(l,x):
    l=l[x];return round((l!=l.shift()).sum()/(x.sum()/245),1)
E0={'留現金':.2,'保守':.5,'警戒':.75,'積極':1};E1={**E0,'警戒':.6,'回溫':.75,'過熱':1}
if __name__=='__main__':
    for nm,s,since in(('9項 2019起',G.s9,'2019'),('6項 1999起',G.s6,'1999')):
        x=s.notna()&(G.index>=since)
        print('=====',nm);print(tab(old(s),x));print('換級/年',sw(old(s),x),'模擬',sim(old(s),x,E0),'買進持有',sim(old(s)*0+'z' if 0 else pd.Series('z',s.index),x,{'z':1}))
        for k in 'ABCD':
            for c in(False,True):
                for bf in((0,3) if k in 'BC' else (0,)):
                    l=label(s,k,G.h3,c,bf);print('--',k,'行動卡減碼優先' if c else '','緩衝',bf,'換級/年',sw(l,x),'模擬',sim(l,x,E1))
                    if bf==(3 if k in 'BC' else 0) :print(tab(l,x))
    print('高低點');r=[]
    for i,j in legs():
        if G.index[i]<pd.Timestamp('1999'):continue
        z=lambda s:s.iloc[i] if s.iloc[i]==s.iloc[i] else None
        for nm,s in(('9',G.s9),('6',G.s6)):
            if s.iloc[i]!=s.iloc[i]:continue
            nx=lambda th:next((k for k in range(j,N) if s.iloc[k]>=th),None);k5,k7=nx(50),nx(70)
            r.append([nm,str(G.index[i])[:10],int(s.iloc[i]),bool(G.h3.iloc[max(0,i-10):i+1].any()),str(G.index[j])[:10],round((a[j]/a[i]-1)*100),int(s.iloc[j])]+[w for k in(k5,k7) for w in((k-j,round((a[k]/a[j]-1)*100)) if k else (None,None))])
    r=pd.DataFrame(r,columns=['分','高點','高點分','前10日過熱','低點','跌%','低點分','到50天','漲%','到70天','漲%7']);print(r.to_string());print(r.groupby('分').median(numeric_only=True))
