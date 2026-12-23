import sys,os,json,time,re
sys.path.insert(0,os.path.dirname(__file__))
import fetch_feed as F
def T(n,f):
    t=time.time()
    try:r=f();print('##',n,round(time.time()-t,2),'s');return r
    except Exception as e:print('##',n,'ERR',repr(e)[:200])
now=int(time.time())
def cn(c,y,res='D'):
    j=F.get('https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=%s&symbol=TWS:%s:STOCK&from=%d&to=%d'%(res,c,now,now-y*365*86400),gap=0,tries=1);d=j['data'];return d
import datetime as D
day=lambda t:D.datetime.fromtimestamp(t+28800,D.timezone.utc).date().isoformat()
for c in('2330','6669','5388','3661','2327'):
    for y in(2,11,20):
        d=T('cnyes %s %dy'%(c,y),lambda:cn(c,y))
        if d:
            t=d['t'];print(len(t),day(min(t)),day(max(t)),[k for k in d])
            q=sorted(zip(t,d['o'],d['h'],d['l'],d['c'],d['v']))
            if y==11:
                J=[(day(q[i][0]),q[i-1][4],q[i][1],q[i][4]) for i in range(1,len(q)) if abs(q[i][1]/q[i-1][4]-1)>.105];print('jumps',J[:12],q[-2:])
    for s in('.TW','.TWO'):
        r=T('yahoo %s%s 10y'%(c,s),lambda:F.yahoo(c+s,'10y','1d'))
        if r:
            print(len(r),r[0][0],r[-1]);J=[(str(r[i][0]),r[i-1][4],r[i][1],r[i][4]) for i in range(1,len(r)) if r[i][1] and abs(r[i][1]/r[i-1][4]-1)>.105];print('jumps',J[:12]);break
t=time.time()
for c in('1101','1102','1103','1104','1108','1109','1110','1201','1203','1210'):cn(c,11)
print('10 cnyes no gap',time.time()-t)
for u in('https://ic.tpex.org.tw/','https://ic.tpex.org.tw/introduce.php?ic=D000','https://ic.tpex.org.tw/index.php'):
    b=T(u,lambda:F.get(u,raw=True,tries=1))
    if b:
        h=b.decode('utf8','replace');print(len(h));L=re.findall(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>',h,re.S);print(len(L),[(a,re.sub(r'<[^>]+>|\s+','',b)[:20]) for a,b in L][:110]);i=h.find('stk_code');print(h[i-600:i+500] if i>0 else 'no stk_code')
