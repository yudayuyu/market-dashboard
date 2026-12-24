import sys
sys.path.insert(0,'tools')
src=open('tools/fetch_feed.py',encoding='utf-8').read()
i=src.index("@step('ETF 收盤（持股現價用）')");j=src.index("@step('跌停家數、外資買賣超、個股收盤')")
k=src.index("# ---------------------------------------------------------------- 3.")
import re
# 只取工具函式與 ETF 這一步
ns={'__file__':'tools/fetch_feed.py','__name__':'probe'}
head=src[:src.index("@step(")]
exec(head,ns)
tw=src[src.index("def twse_all(t):"):src.index("@step(",src.index("def twse_all(t):"))]
exec(tw,ns)
exec(src[i:j].split('\n',1)[1],ns)
ns['etf_close']()
E=ns['load']('_etf');d=sorted(E['d']);print(len(d),d[-1] if d else '',[(c,E['d'][d[-1]].get(c),E['n'].get(c)) for c in ('006208','00631L','00685L')] if d else '')
