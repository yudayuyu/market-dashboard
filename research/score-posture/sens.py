from an import *
G6=G.s6
src=open('an.py').read()
print('門檻敏感度');x=G6.notna()
import sys
for lo in(int(sys.argv[1]),):
  ns={'__name__':'q'};exec(src.replace('if v<=45:',f'if v<={lo}:'),ns)
  for bf in(0,2,3,5):
    l=ns['label'](G6,'B',G.h3,True,bf);f=lambda k:(round(G.f60[l==k].mean(),1),round((G.f60[(l==k)&G.f60.notna()]>0).mean()*100));print(lo,bf,'回溫',f('回溫'),'警戒',f('警戒'),'換級',sw(l,x),sim(l,x,E1))
