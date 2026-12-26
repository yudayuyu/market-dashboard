import contextlib,io
with contextlib.redirect_stdout(io.StringIO()):
    from stk import *
b=S['突破+同產業≥2檔同日'];gap=ent/c-1
locked=(gap>=.095)
D3={'基準:流動股(季線上)':liq,'突破+同產業≥2檔':b,'同左,排除隔天開盤漲停':b&~locked,'同左,且加權在季線上':b&~locked&pd.DataFrame(np.repeat((x>F.m60[ix]).values[:,None],len(cols),1),ix,cols),'提前轉強,加權季線上':S['提前轉強(現行)']&pd.DataFrame(np.repeat((x>F.m60[ix]).values[:,None],len(cols),1),ix,cols)}
rep(D3,al,'2018+')
n=b[al].sum(axis=1);print('有名單的天數%',round((n>0).mean()*100),'有名單時中位檔數',n[n>0].median(),'p90',n[n>0].quantile(.9),'最多',n.max())
names=json.load(open(R+'data/stk/meta.json'))['s']
for d in ix[-12:]:print(d.date(),[(k,names[k][0],names[k][2]) for k in b.columns[b.loc[d]]])
# 月別超額分布
m=b&~locked;e=(res[60].sub(base[60],axis=0)).where(m);print(e.groupby(ix.year).agg(lambda s:s.mean()).mean(axis=1).round(1).to_dict() if 0 else {y:round(np.nanmean(e[ix.year==y].values),1) for y in range(2018,2027)})
a=res[60].where(m).values;a=np.sort(a[np.isfinite(a)]);print('前10%貢獻', round(a[int(len(a)*.9):].sum()/a.sum()*100),'%', '扣成本0.6%後平均',round(a.mean()-.6,1))
