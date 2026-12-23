import sys,os,json,time,re
sys.path.insert(0,os.path.dirname(__file__))
import fetch_feed as F
g=lambda u:F.get(u,raw=True,tries=2,gap=.5).decode('utf8','replace')
h=g('https://ic.tpex.org.tw/sitemap.php');L=re.findall(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>',h,re.S);print('SITEMAP',[(a.replace('introduce.php?ic=',''),re.sub(r'<[^>]+>|\s+','',b)[:24]) for a,b in L if 'ic=' in a])
h=g('https://ic.tpex.org.tw/index.php');i=h.find('節能');print('GREEN',re.sub(r'\s+',' ',h[i-900:i+1800]))
h=g('https://ic.tpex.org.tw/introduce.php?ic=5300');print(len(h));
ids=re.findall(r'<div[^>]+(?:class|id)="([^"]+)"',h);import collections;print(collections.Counter(ids).most_common(40))
i=h.find('company_basic.php?stk_code=');print('A',re.sub(r'\s+',' ',h[i-2600:i+700]))
j=h.find('company_basic.php?stk_code=',i+9000);print('B',re.sub(r'\s+',' ',h[j-1500:j+300]))
h=g('https://ic.tpex.org.tw/introduce.php?ic=D000');i=h.find('IC設計');print('C',re.sub(r'\s+',' ',h[i-1200:i+1500]))
j=F.twse_all('2026-12-23');t=F.table(j,'每日收盤行情');print(t['fields']);print([r for r in t['data'] if r[0] in('2330','1101')]);print([r for r in t['data'] if 'X' in str(r[9])][:2])
k=F.get('https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=2026%2F12%2F23&type=EW&response=json');t=F.table(k,'每日收盤行情') or k['tables'][0];print(t['fields']);print([r for r in t['data'] if r[0] in('5388','6488')],[r for r in t['data'] if '除' in str(r[3])][:2])
