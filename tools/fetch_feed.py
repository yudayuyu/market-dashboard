#!/usr/bin/env python3
"""非常態市場觀察：每日自動更新 data/feed/*.json。

每一段各自獨立，某段失敗只記錄在 data/feed/_log.json，不影響其他段。
需要人工判斷的資料（族群分組由 Claude 依觀察類股與新題材偵測調整）（國安基金、觀察類股、庫藏股、董監持股、護城河說明）不在這裡處理，沿用既有內容。
"""
import bisect, json, os, re, sys, time, math, glob, traceback, urllib.request, urllib.parse
from datetime import datetime, date, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEED = os.path.join(ROOT, 'data', 'feed')
TZ = timezone(timedelta(hours=8))
NOW = datetime.now(TZ)
TODAY = NOW.date()
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'}
LOG = {'run': NOW.isoformat(timespec='minutes'), 'ok': [], 'fail': {}, 'note': []}
_last = [0.0]


# ---------------------------------------------------------------- 共用

def get(url, tries=3, gap=1.2, raw=False):
    err = None
    for k in range(tries):
        w = gap - (time.time() - _last[0])
        if w > 0:
            time.sleep(w)
        _last[0] = time.time()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=45) as r:
                b = r.read()
            return b if raw else json.loads(b.decode('utf-8', 'replace'))
        except Exception as e:
            err = e
            time.sleep(3 + 7 * k)
    raise RuntimeError('%s → %s' % (url[:120], repr(err)[:160]))


def num(s):
    if s is None:
        return None
    s = re.sub(r'<[^>]+>', '', str(s)).replace(',', '').replace('+', '').strip()
    if s in ('', '--', '---', '----', 'X', '-'):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def load(id, default=None):
    p = os.path.join(FEED, id + '.json')
    if os.path.exists(p):
        with open(p, encoding='utf-8') as f:
            return json.load(f)
    return default


def save(id, obj):
    p = os.path.join(FEED, id + '.json')
    tmp = p + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
    os.replace(tmp, p)


def step(name):
    def deco(fn):
        def run(*a, **k):
            t = time.time()
            try:
                r = fn(*a, **k)
                LOG['ok'].append('%s (%.0fs)' % (name, time.time() - t))
                print('✓', name, flush=True)
                return r
            except Exception as e:
                LOG['fail'][name] = repr(e)[:300]
                print('✗', name, repr(e)[:300], flush=True)
                traceback.print_exc()
        return run
    return deco


def r2(x, d=2):
    return None if x is None else round(x, d)


def monday(d):
    return d - timedelta(days=d.weekday())


# ---------------------------------------------------------------- Yahoo

def yahoo(sym, rng='3mo', interval='1d'):
    """回傳 [(date, o, h, l, c, v)]，只含已收盤的K棒。"""
    q = urllib.parse.quote(sym)
    j = None
    for host in ('query1', 'query2'):
        try:
            j = get('https://%s.finance.yahoo.com/v8/finance/chart/%s?range=%s&interval=%s&includePrePost=false' % (host, q, rng, interval), tries=2)
            break
        except Exception as e:
            last = e
    if j is None:
        raise last
    res = j['chart']['result'][0]
    meta = res['meta']
    off = meta.get('gmtoffset', 0)
    ts = res.get('timestamp') or []
    qd = res['indicators']['quote'][0]
    reg = (meta.get('currentTradingPeriod') or {}).get('regular') or {}
    now = time.time()
    out = []
    for i, t in enumerate(ts):
        o, h, l, c, v = (qd.get(k, [None] * len(ts))[i] for k in ('open', 'high', 'low', 'close', 'volume'))
        if c is None:
            continue
        d = datetime.fromtimestamp(t + off, timezone.utc).date()
        if interval == '1d' and reg and reg.get('start', 0) <= t < reg.get('end', 0) + 60 and now < reg.get('end', 0) + 900:
            continue  # 今天還沒收盤
        out.append((d, o, h, l, c, v))
    return out


# ---------------------------------------------------------------- 1. 自己 repo 的 data.json（加權、櫃買、維持率、廣度）

GH = None


def gh():
    global GH
    if GH is None:
        with open(os.path.join(ROOT, 'data', 'data.json'), encoding='utf-8') as f:
            GH = json.load(f)['days']
    return GH


@step('GitHub 儀表板：維持率、廣度、加權櫃買')
def from_dashboard():
    # 廣度算出來就用；下午那次執行時當天融資還沒公布（est 為空），維持率欄位先不寫，晚上再補
    days = [r for r in gh() if r.get('p60') is not None]
    recent = days[-15:]
    # 每日文件
    for r in recent:
        t = r['t']
        d = load('d-' + t, {'date': t})
        d.update({'date': t, 'taiex': r['c'], 'otc': r['bc']})
        if r.get('est') is not None:
            d.update({'maint': r['est'], 'mcnt': r.get('cnt'), 'mtot': r.get('tot'),
                      'maintSrc': 'yudayuyu.github.io/yudayuyu-tw-notes（上市櫃合併，官方融資金額）'})
            d.pop('maintGhMiss', None)
        d.setdefault('at', 'GitHub 自動')
        save('d-' + t, d)
    # 廣度
    b = load('breadth', {'d': [], 'p20': [], 'p60': [], 'up': [], 'dn': [], 'src': 'yudayuyu.github.io/yudayuyu-tw-notes'})
    have = set(b['d'])
    for r in recent:
        if r['t'] not in have and (not b['d'] or r['t'] > b['d'][-1]):
            for k, v in (('d', r['t']), ('p20', r.get('p20')), ('p60', r.get('p60')), ('up', r.get('up')), ('dn', r.get('dn'))):
                b[k].append(v)
    save('breadth', b)
    # 櫃買領先
    L = load('lead')
    have = set(L['d'])
    for r in recent:
        if r['t'] not in have and r['t'] > L['d'][-1]:
            L['d'].append(r['t']); L['tx'].append(r['c']); L['tp'].append(r['bc'])
        elif r['t'] in have:  # 下午先用鉅亨收盤，晚上換成官方值
            i = L['d'].index(r['t'])
            L['tx'][i], L['tp'][i] = r['c'] or L['tx'][i], r['bc'] or L['tp'][i]
    L['upd'] = L['d'][-1]
    save('lead', L)
    pt = load('px-TPEX', {'sym': 'TPEX', 'name': '櫃買指數', 'closes': {}})
    for k, v in zip(L['d'][-30:], L['tp'][-30:]):
        if v is not None:
            pt['closes'][k] = v
    save('px-TPEX', pt)
    # 櫃買長均線
    r = days[-1]
    save('otcma', {'date': r['t'], 'bc': r['bc'], 'b20': r.get('b20'), 'b60': r.get('b60'), 'b200': r.get('b200'), 'b400': r.get('b400'),
                   'b600': r.get('b600'), 'b1000': r.get('b1000'), 'p20': r.get('p20'), 'p60': r.get('p60'), 'src': 'yudayuyu.github.io/yudayuyu-tw-notes data.json'})
    # 加權 K 線
    px = load('px-TAIEX', {'sym': 'TAIEX', 'name': '加權指數', 'closes': {}, 'ohlc': {}})
    for r in days[-30:]:
        px['closes'][r['t']] = r['c']
        px.setdefault('ohlc', {})[r['t']] = [r['o'], r['h'], r['l'], r['c']]
    trim(px, 520)
    save('px-TAIEX', px)
    # 5、10 年線（交易日 1200、2400）
    tx = L['tx']
    for r in recent:
        i = L['d'].index(r['t']) if r['t'] in L['d'] else None
        if i is None:
            continue
        d = load('d-' + r['t'])
        if i + 1 >= 1200:
            d['ma5y'] = round(sum(tx[i - 1199:i + 1]) / 1200, 2)
        if i + 1 >= 2400:
            d['ma10y'] = round(sum(tx[i - 2399:i + 1]) / 2400, 2)
        save('d-' + r['t'], d)


def trim(px, n, keep_all=False):
    if not keep_all:
        for k in ('closes', 'ohlc', 'vol'):
            if px.get(k) and len(px[k]) > n:
                px[k] = dict(sorted(px[k].items())[-n:])


# ---------------------------------------------------------------- 2. 國際指數、匯率、商品

INTL = [('VIX', '^VIX', True), ('SOX', '^SOX', True), ('IXIC', '^IXIC', True), ('SPX', '^GSPC', True), ('DJI', '^DJI', True),
        ('KOSPI', '^KS11', True), ('N225', '^N225', True), ('DXY', 'DX-Y.NYB', True), ('TNX', '^TNX', True),
        ('GOLD', 'GC=F', True), ('OIL', 'CL=F', True), ('TWD', 'TWD=X', False)]
KEEP_ALL = {'IXIC', 'SOX', 'SPX', 'KOSPI', 'TNX'}


@step('國際指數與匯率（Yahoo）')
def intl():
    bad = []
    for sym, ysym, ohlc in INTL:
        try:
            rows = yahoo(ysym, '3mo', '1d')
            px = load('px-' + sym, {'sym': sym, 'closes': {}})
            for d, o, h, l, c, v in rows[-40:]:
                k = d.isoformat()
                px['closes'][k] = r2(c, 4 if c < 50 else 2)
                if ohlc and None not in (o, h, l):
                    px.setdefault('ohlc', {})[k] = [r2(o, 4 if c < 50 else 2), r2(h, 4 if c < 50 else 2), r2(l, 4 if c < 50 else 2), r2(c, 4 if c < 50 else 2)]
            trim(px, 260 if sym == 'TWD' else 520, keep_all=sym in KEEP_ALL)
            if sym in KEEP_ALL and px.get('ohlc') and len(px['ohlc']) > 520:
                px['ohlc'] = dict(sorted(px['ohlc'].items())[-520:])
            save('px-' + sym, px)
        except Exception as e:
            bad.append('%s:%s' % (sym, repr(e)[:80]))
    if bad:
        LOG['note'].append('國際指數未更新：' + '；'.join(bad))
    # 每日文件的美國 VIX 與台積電 ADR
    v = load('px-VIX')
    vk = sorted(v['closes'])[-1]
    tsm = yahoo('TSM', '1mo', '1d')
    for t in recent_days(3):
        d = load('d-' + t)
        if d is None:
            continue
        prior = [k for k in sorted(v['closes']) if k < t]
        if prior:
            d['vix'] = v['closes'][prior[-1]]
        us = [i for i, r in enumerate(tsm) if r[0].isoformat() < t]
        if us and us[-1] >= 1:
            i = us[-1]
            d['adr'] = round((tsm[i][4] / tsm[i - 1][4] - 1) * 100, 2)
        save('d-' + t, d)


def recent_days(n):
    return sorted(k[2:-5] for k in map(os.path.basename, glob.glob(os.path.join(FEED, 'd-*.json'))))[-n:]


# ---------------------------------------------------------------- 3. 證交所、櫃買：跌停、外資、個股收盤

def twse_all(t):
    j = get('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=%s&type=ALLBUT0999&response=json' % t.replace('-', ''))
    if j.get('stat') != 'OK' or j.get('date') != t.replace('-', ''):
        return None
    return j


def table(j, key):
    for tb in j.get('tables', []):
        if key in (tb.get('title') or '') and tb.get('data'):
            return tb
    return None


@step('ETF 收盤（持股現價用）')
def etf_close(keep=65, per=70):
    """證交所掛牌 ETF（代號 00 開頭）收盤，留 65 天；缺的日子自動補"""
    E = load('_etf') or {'d': {}}
    want = sorted(load('px-TAIEX')['closes'])[-keep:]
    t = TODAY.isoformat()
    if TODAY.weekday() < 5 and NOW.hour >= 15 and t not in want:
        want.append(t)
    n = 0
    miss = [x for x in want if x not in E['d']]
    if not E.get('n') and not miss:
        miss = [max(E['d'])]  # 還沒有名稱：重抓最近一天
    for d in sorted(miss, reverse=True)[:per]:
        try:
            tb = table(twse_all(d) or {}, '每日收盤行情')
        except Exception:
            tb = None
        if tb:
            E['d'][d] = {str(r[0]).strip(): num(r[8]) for r in tb['data'] if re.match(r'^00\d{2,4}[A-Z]?$', str(r[0]).strip()) and num(r[8]) is not None}
            for r in tb['data']:
                if str(r[0]).strip() in E['d'][d]:
                    E.setdefault('n', {}).setdefault(str(r[0]).strip(), str(r[1]).strip())
            n += 1
        time.sleep(2)
    E['d'] = {d: E['d'][d] for d in sorted(E['d'])[-keep:]}
    save('_etf', E)
    LOG['note'].append('ETF 收盤新增 %d 天，共 %d 天' % (n, len(E['d'])))


@step('跌停家數、外資買賣超、個股收盤')
def twse_daily():
    j = None
    if TODAY.weekday() < 5 and NOW.hour >= 15:
        t = TODAY.isoformat()
        j = twse_all(t)
    if j is None:
        t = recent_days(1)[0]
        j = twse_all(t)
    if j is None:
        raise RuntimeError('證交所 %s 無資料' % t)
    d = load('d-' + t) or {'date': t, 'at': 'GitHub 自動'}
    for tb in j.get('tables', []):
        if '價格指數' in (tb.get('title') or ''):
            for r in tb.get('data') or []:
                if str(r[0]).strip() == '發行量加權股價指數' and num(r[1]):
                    d.setdefault('taiex', num(r[1]))
                    px = load('px-TAIEX')
                    px['closes'].setdefault(t, num(r[1]))
                    save('px-TAIEX', px)
    closes, vols = {}, {}
    tb = table(j, '每日收盤行情')
    for r in tb['data']:
        c = num(r[8])
        if c is not None:
            closes[str(r[0]).strip()] = c
            vols[str(r[0]).strip()] = (num(r[2]) or 0) / 1000
    tb = table(j, '漲跌證券數合計')
    if tb:
        for r in tb['data']:
            if '下跌' in str(r[0]):
                m = re.search(r'\((\d+)\)', str(r[2]) if len(r) > 2 else '')
                if m:
                    d['limitDownTse'] = int(m.group(1))
            if '上漲' in str(r[0]):
                m = re.search(r'\((\d+)\)', str(r[2]) if len(r) > 2 else '')
                if m:
                    d['limitUpTse'] = int(m.group(1))
    # 櫃買
    yy, mm, dd = t.split('-')
    try:
        k = get('https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s%%2F%s%%2F%s&type=EW&response=json' % (yy, mm, dd))
        if k.get('date') == t.replace('-', ''):
            tb = table(k, '每日收盤行情') or (k.get('tables') or [None])[0]
            ldo = 0
            for r in tb['data']:
                code = str(r[0]).strip()
                c, ch = num(r[2]), num(r[3])
                if c is None:
                    continue
                closes[code] = c
                vols[code] = (num(r[7]) or 0) / 1000 if len(r) > 7 else 0
                if re.match(r'^[1-9]\d{3}$', code) and ch is not None and ch < 0 and (c - ch) > 0 and ch / (c - ch) <= -0.095:
                    ldo += 1
            d['limitDownOtc'] = ldo
    except Exception as e:
        LOG['note'].append('櫃買收盤：' + repr(e)[:120])
    if d.get('limitDownTse') is not None and d.get('limitDownOtc') is not None:
        d['limitDown'] = d['limitDownTse'] + d['limitDownOtc']
    # 外資買賣超（億元）
    try:
        b = get('https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=%s&type=day&response=json' % t.replace('-', ''))
        for r in b.get('data') or []:
            if '外資及陸資' in str(r[0]) and '不含' in str(r[0]):
                d['fiNet'] = round(num(r[3]) / 1e8, 2)
        if d.get('fiNet') is None:
            for r in b.get('data') or []:
                if str(r[0]).startswith('外資'):
                    d['fiNet'] = round(num(r[3]) / 1e8, 2)
                    break
    except Exception as e:
        LOG['note'].append('外資現貨：' + repr(e)[:120])
    # 連續買賣超
    if d.get('fiNet') is not None:
        days = recent_days(30)
        s = 1 if d['fiNet'] > 0 else -1
        n = 0
        for k in reversed(days):
            x = (load('d-' + k) or {}).get('fiNet') if k != t else d['fiNet']
            if x is None or (x > 0) != (s > 0):
                break
            n += 1
        d['fiStreak'] = n * s
    # 外資個股買賣超
    try:
        f = get('https://www.twse.com.tw/rwd/zh/fund/T86?date=%s&selectType=ALLBUT0999&response=json' % t.replace('-', ''))
        s50 = {x['code'] for x in load('s50')['list']}
        by = {}
        for r in f.get('data') or []:
            code = str(r[0]).strip()
            if code in s50:
                by[code] = round(num(r[4]) / 1000)
        if by:
            d['fiBy'] = by
    except Exception as e:
        LOG['note'].append('外資個股：' + repr(e)[:120])
    save('d-' + t, d)
    save('_closes', {'date': t, 'c': closes, 'v': {k: round(v) for k, v in vols.items()}})


@step('加權、櫃買當日收盤（不等晚上的融資資料）')
def index_today():
    L = load('lead')
    a, b = ({r[0].isoformat(): r[4] for r in cnyes('TWS:%s:INDEX' % x, 'D', 10)} for x in ('TSE01', 'OTC01'))
    pt = load('px-TPEX')
    for d in sorted(set(a) & set(b)):
        if d <= L['d'][-1] or (d == TODAY.isoformat() and NOW.hour < 14) or not a[d] or not b[d]:
            continue
        L['d'].append(d); L['tx'].append(r2(a[d])); L['tp'].append(r2(b[d]))
        pt['closes'][d] = r2(b[d])
        x = load('d-' + d)
        if x is not None and x.get('otc') is None:
            x['otc'] = r2(b[d])
            save('d-' + d, x)
        LOG['note'].append('當日指數 %s：加權 %s、櫃買 %s' % (d, a[d], b[d]))
    L['upd'] = L['d'][-1]
    save('lead', L)
    save('px-TPEX', pt)


@step('外資台指期淨部位（期交所）')
def taifex():
    sw = get('https://openapi.taifex.com.tw/swagger.json')
    path = None
    for p, spec in sw.get('paths', {}).items():
        if 'DetailsOfFuturesContractsBytheDate' in p:
            path = p
            break
    if not path:
        raise RuntimeError('找不到期交所 API')
    rows = get('https://openapi.taifex.com.tw/v1' + path)
    net = t = None
    for r in rows:
        if '臺股期貨' in str(r.get('ContractCode', '')) and '外資' in str(r.get('Item', '')):
            for k, v in r.items():
                if 'OpenInterest' in k and 'Net' in k and 'Value' not in k:
                    net = num(v)
            ds = str(r.get('Date', ''))
            t = '%s-%s-%s' % (ds[:4], ds[4:6], ds[6:8])
    if net is None:
        raise RuntimeError('期交所資料找不到外資臺股期貨淨未平倉｜%s' % json.dumps(rows[:3], ensure_ascii=False)[:900])
    # 開放資料常晚一天，最新一天改抓期交所下載檔
    latest = recent_days(1)[0]
    if latest > t:
        try:
            body = urllib.parse.urlencode({'queryStartDate': latest.replace('-', '/'), 'queryEndDate': latest.replace('-', '/'), 'commodityId': 'TXF'}).encode()
            req = urllib.request.Request('https://www.taifex.com.tw/cht/3/futContractsDateDown', data=body, headers=UA)
            with urllib.request.urlopen(req, timeout=45) as r:
                txt = r.read().decode('big5', 'replace')
            for line in txt.splitlines():
                c = [x.strip() for x in line.split(',')]
                if len(c) >= 14 and '外資' in c[2] and ('臺股期貨' in c[1] or 'TX' in c[1]):
                    n2 = num(c[13])
                    if n2 is not None:
                        ds = c[0].replace('/', '-')
                        if ds == latest:
                            prev_t, prev_n = t, net
                            d0 = load('d-' + prev_t)
                            if d0 is not None:
                                d0['fiFut'] = int(prev_n)
                                save('d-' + prev_t, d0)
                            t, net = latest, n2
        except Exception as e:
            LOG['note'].append('期交所下載檔：' + repr(e)[:150])
    d = load('d-' + t)
    if d is None:
        raise RuntimeError('期交所資料日期 %s 尚無每日文件' % t)
    prev = None
    for k in reversed([x for x in recent_days(15) if x < t]):
        x = (load('d-' + k) or {}).get('fiFut')
        if x is not None:
            prev = x
            break
    d['fiFut'] = int(net)
    if prev is not None:
        d['fiFutChg'] = int(net - prev)
    save('d-' + t, d)


def taifex_csv(name, a, b, **kw):
    """期交所下載檔（日期區間最多約一個月）"""
    body = urllib.parse.urlencode({'queryStartDate': a.replace('-', '/'), 'queryEndDate': b.replace('-', '/'), **kw}).encode()
    req = urllib.request.Request('https://www.taifex.com.tw/cht/3/' + name, data=body, headers=UA)
    with urllib.request.urlopen(req, timeout=45) as r:
        t = r.read()
    try:
        t = t.decode('utf-8')
    except UnicodeDecodeError:
        t = t.decode('cp950', 'replace')
    return [[x.strip() for x in ln.split(',')] for ln in t.splitlines()[1:] if re.match(r'^\d{4}/', ln)]


@step('今日盤勢：法人、期貨、選擇權、融資的近 60 天')
def chips():
    old = load('chips') or {}
    ds = sorted(set(load('lead')['d'][-70:]) | set(recent_days(5)))[-60:]
    keys = ('fi', 'it', 'dl', 'fut', 'pc', 'pcv', 'mT', 'mO', 'up', 'dn', 'oc', 'tv')
    V = {k: dict(zip(old.get('d') or [], old.get(k) or [])) for k in keys}
    # 三大法人現貨（億元，上市）
    t0, bad = time.time(), 0
    for d in reversed(ds):
        if V['fi'].get(d) is not None or bad >= 3 or time.time() - t0 > 420:
            continue
        try:
            j = get('https://www.twse.com.tw/rwd/zh/fund/BFI82U?dayDate=%s&type=day&response=json' % d.replace('-', ''), gap=3.2, tries=2)
        except Exception as e:
            bad += 1
            LOG['note'].append('三大法人 %s：%s' % (d, repr(e)[:80]))
            continue
        if str(j.get('date')) != d.replace('-', '') or not j.get('data'):
            continue
        q = {'fi': 0, 'it': 0, 'dl': 0}
        for r in j['data']:
            k = 'fi' if str(r[0]).startswith('外資') else 'it' if str(r[0]).startswith('投信') else 'dl' if str(r[0]).startswith('自營商') else None
            if k:
                q[k] += num(r[3]) or 0
        for k, v in q.items():
            V[k][d] = round(v / 1e8, 1)
    # 期交所：外資臺股期貨淨未平倉、選擇權 P/C 比
    for i in range(0, len(ds), 18):
        c = ds[i:i + 18]
        if i + 18 < len(ds) and all(V['fut'].get(d) is not None and V['pc'].get(d) is not None for d in c):
            continue
        try:
            for r in taifex_csv('futContractsDateDown', c[0], c[-1], commodityId='TXF'):
                if len(r) >= 14 and '外資' in r[2] and '臺股期貨' in r[1]:
                    V['fut'][r[0].replace('/', '-')] = int(num(r[13]))
            for r in taifex_csv('pcRatioDown', c[0], c[-1]):
                if len(r) >= 7:
                    V['pcv'][r[0].replace('/', '-')] = num(r[3])
                    V['pc'][r[0].replace('/', '-')] = num(r[6])
        except Exception as e:
            LOG['note'].append('期交所 %s：%s' % (c[0], repr(e)[:100]))
    # 櫃買收盤、加權成交金額（億元）
    try:
        n = 20 if sum(v is not None for v in V['tv'].values()) >= 50 else 100
        for d, r in kfetch('TWS:OTC01:INDEX', n, True).items():
            V['oc'][d] = r[3]
        for d, r in kfetch('TWS:TSE01:INDEX', n, True).items():
            V['tv'][d] = r[4]
    except Exception as e:
        LOG['note'].append('指數收盤與成交：' + repr(e)[:80])
    # 融資餘額（億元）：廣度儀表板每晚抓的上市、上櫃融資金額
    try:
        A = json.load(open(os.path.join(os.path.dirname(FEED), 'amounts.json'), encoding='utf-8'))
        for d in ds:
            if A.get(d):
                V['mT'][d], V['mO'][d] = round(A[d][0] / 1e5, 1), round(A[d][1] / 1e5, 1)
    except Exception as e:
        LOG['note'].append('融資金額：' + repr(e)[:80])
    # 上漲、下跌家數；當天儀表板還沒更新時，先用收盤價和前一天比較
    b = load('breadth') or {}
    for d, u, n in zip(b.get('d') or [], b.get('up') or [], b.get('dn') or []):
        if d in ds and u:
            V['up'][d], V['dn'][d] = u, n
    c = load('_closes') or {}
    d = c.get('date')
    if d in ds and d not in (b.get('d') or [])[-5:] and ds.index(d):
        p0 = mkt_load().get(ds[ds.index(d) - 1]) or {}
        x = [(v > p0[k]) - (v < p0[k]) for k, v in (c.get('c') or {}).items() if v and p0.get(k) and re.match(r'^[1-9]\d{3}$', k)]
        if len(x) > 1500:
            V['up'][d], V['dn'][d] = x.count(1), x.count(-1)
    out = {'upd': ds[-1], 'd': ds}
    for k in keys:
        out[k] = [V[k].get(d) for d in ds]
    save('chips', out)
    LOG['note'].append('今日盤勢：' + '、'.join('%s %d' % (k, sum(v is not None for v in out[k])) for k in keys))


@step('台指 VIX（期交所）')
def twvix():
    vals = {}
    diag = []
    # 1) 期交所開放資料
    try:
        sw = get('https://openapi.taifex.com.tw/swagger.json')
        cand = [p for p in sw.get('paths', {}) if 'vix' in p.lower() or 'volatility' in p.lower()]
        diag.append('openapi:' + ','.join(cand[:5]))
        for p in cand:
            rows = get('https://openapi.taifex.com.tw/v1' + p)
            for r in rows if isinstance(rows, list) else []:
                ds = next((str(v) for k, v in r.items() if 'date' in k.lower() or '日期' in k), '')
                ds = re.sub(r'\D', '', ds)
                cl = next((num(v) for k, v in r.items() if 'close' in k.lower() or '收盤' in k), None)
                if len(ds) == 8 and cl:
                    vals['%s-%s-%s' % (ds[:4], ds[4:6], ds[6:])] = cl
            if vals:
                break
    except Exception as e:
        diag.append('openapi錯誤:' + repr(e)[:80])
    # 2) 期交所網頁（近三個月每日收盤）
    if not vals:
        try:
            html = get('https://www.taifex.com.tw/cht/7/vixDaily3MNew', raw=True).decode('utf-8', 'replace')
            for row in re.findall(r'<tr[^>]*>(.*?)</tr>', html, re.S):
                cells = [re.sub(r'<[^>]+>|\s', '', c) for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, re.S)]
                if len(cells) >= 2 and re.match(r'^\d{4}/\d{1,2}/\d{1,2}$', cells[0]):
                    y, m, d = cells[0].split('/')
                    nums = [num(c) for c in cells[1:] if num(c) is not None]
                    if nums:
                        vals['%s-%02d-%02d' % (y, int(m), int(d))] = nums[-1]
            links = re.findall(r"['\"](/?[^'\"]*?(?:file|download)[^'\"]*?\.(?:txt|csv))['\"]", html, re.I)
            diag.append('下載檔:' + ','.join(links[:3]))
            for ln in links[:4]:
                url = ln if ln.startswith('http') else 'https://www.taifex.com.tw' + ('' if ln.startswith('/') else '/') + ln
                txt = get(url, raw=True).decode('big5', 'replace')
                for line in txt.splitlines():
                    c = re.split(r'[\s,]+', line.strip())
                    if len(c) >= 2:
                        ds = re.sub(r'\D', '', c[0])
                        if len(ds) == 8 and ds.startswith('20'):
                            nums = [num(x) for x in c[1:] if num(x) is not None]
                            if nums:  # 欄位：時間、13:45 指數、收盤前 1 分鐘平均；取 13:45 指數
                                vals['%s-%s-%s' % (ds[:4], ds[4:6], ds[6:])] = nums[1] if len(nums) >= 3 else nums[-1]
                if not vals:
                    diag.append('檔案內容:' + txt[:200].replace('\n', '/'))
            diag.append('網頁筆數:%d' % len(vals))
            if not vals:
                i = html.find('<input')
                diag.append('網頁片段:' + re.sub(r'\s+', ' ', html[i:i + 700]))
        except Exception as e:
            diag.append('網頁錯誤:' + repr(e)[:80])
    # 3) 期交所每日分鐘檔（最後一筆＝收盤）
    if not vals:
        for t in recent_days(6):
            try:
                txt = get('https://www.taifex.com.tw/file/taifex/Dailydownload/vix/log2data/%snew.txt' % t.replace('-', ''), tries=1, raw=True).decode('big5', 'replace')
                last = None
                for line in txt.splitlines():
                    c = line.split()
                    if len(c) >= 3 and c[0].replace('/', '') == t.replace('-', '') and num(c[-1]):
                        last = num(c[-1])
                if last:
                    vals[t] = last
                else:
                    diag.append('%s分鐘檔:%s' % (t, txt[:120].replace('\n', '/')))
            except Exception as e:
                diag.append('%s分鐘檔錯誤:%s' % (t, repr(e)[:60]))
    if not vals:
        raise RuntimeError('抓不到台指 VIX｜' + '｜'.join(diag))
    px = load('px-TWVIX', {'sym': 'TWVIX', 'name': '台指 VIX', 'closes': {}})
    for k, v in vals.items():
        if 5 < v < 150:
            px['closes'][k] = round(v, 2)
    px['closes'] = dict(sorted(px['closes'].items())[-520:])
    save('px-TWVIX', px)
    n = 0
    for t in recent_days(60):
        if t in vals and 5 < vals[t] < 150:
            d = load('d-' + t)
            d['twvix'] = round(vals[t], 2)
            save('d-' + t, d)
            n += 1
    LOG['note'].append('台指 VIX 寫入 %d 天（%s）' % (n, '｜'.join(diag)))


# ---------------------------------------------------------------- 4. 權值 50 大

def ysym(code, otc):
    return code + ('.TWO' if otc else '.TW')


@step('權值 50 大：收盤、均線、本益比')
def s50():
    lst = load('s50')['list']
    pe = {}
    try:
        for r in get('https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL'):
            pe[r.get('Code')] = (num(r.get('PEratio')), num(r.get('DividendYield')), num(r.get('PBratio')))
    except Exception as e:
        LOG['note'].append('本益比：' + repr(e)[:120])
    bad = []
    CL = load('_closes', {}) or {}
    CL.setdefault('c', {})
    for x in lst:
        code = x['code']
        try:
            rows = yahoo(ysym(code, x.get('otc')), '10y', '1d')
            cs = [r[4] for r in rows]
            cd = rows[-1][0].isoformat()
            if CL.get('date', '') > cd and CL['c'].get(code):
                cs.append(CL['c'][code]); cd = CL['date']
            f = load('f-' + code, {})
            if (f.get('cdate') or '') > cd:
                continue  # 不讓舊資料蓋掉新資料
            f['close'] = r2(cs[-1]); f['cdate'] = cd
            for k, n in (('m20', 20), ('m60', 60), ('m240', 240), ('m480', 480), ('m1200', 1200), ('m2400', 2400)):
                if len(cs) >= n:
                    f[k] = r2(sum(cs[-n:]) / n)
            p = pe.get(code)
            if p and p[0]:
                f['pe'], f['dy'], f['pb'] = p
                f['eps'] = r2(f['close'] / p[0])
                if p[2]:
                    f['roe'] = r2(p[2] / p[0] * 100)
            elif f.get('eps'):
                f['pe'] = r2(f['close'] / f['eps'])
            save('f-' + code, f)
            # 前 20 大的日收盤（領先指標頁的漲跌）
            px = load('px-' + code)
            if px is not None:
                for r in rows[-30:]:
                    px['closes'][r[0].isoformat()] = r2(r[4])
                px['closes'][cd] = r2(cs[-1])
                trim(px, 520)
                save('px-' + code, px)
        except Exception as e:
            bad.append(code)
    if bad:
        LOG['note'].append('權值股未更新：' + ','.join(bad))


@step('權值 50 站上季線家數')
def w50():
    lst = load('s50')['list']
    ab = n = 0
    for x in lst:
        f = load('f-' + x['code'], {})
        if f.get('close') is not None and f.get('m60') is not None:
            n += 1
            ab += f['close'] >= f['m60']
    W = load('w50')
    wk = monday(TODAY).isoformat()
    if W['w'] and W['w'][-1] == wk:
        W['ab'][-1], W['n'][-1] = ab, n
    else:
        W['w'].append(wk); W['ab'].append(ab); W['n'].append(n)
    W['upd'] = recent_days(1)[0]
    save('w50', W)


# ---------------------------------------------------------------- 5. 族群輪動週線

@step('族群輪動週線與成交量')
def rot():
    R = load('rot')
    w = R['w']
    wk = monday(TODAY).isoformat()
    new_week = wk > w[-1]
    if new_week:
        w.append(wk)
        for s in R['sec'].values():
            s['c'].append(s['c'][-1] if s['c'] else None)
        for s in R['stk'].values():
            s['c'].append(None); s.setdefault('v', [None] * (len(w) - 1)).append(None)
    idx = {d: i for i, d in enumerate(w)}
    bad = []
    for code, s in R['stk'].items():
        rows = None
        for suf in ('.TW', '.TWO'):
            try:
                rows = yahoo(code + suf, '3y', '1wk')
                if rows:
                    break
            except Exception:
                rows = None
        if not rows:
            bad.append(code)
            continue
        s.setdefault('v', [None] * len(w))
        while len(s['v']) < len(w):
            s['v'].append(None)
        for d, o, h, l, c, v in rows:
            k = monday(d).isoformat()
            if k in idx:
                s['c'][idx[k]] = r2(c)
                if v is not None:
                    s['v'][idx[k]] = round(v / 1000)
    # 有日 K（鉅亨網）的股票，週收盤以日 K 為準（Yahoo 偶有代號對應錯誤）
    for code, st in R['stk'].items():
        kp = os.path.join(FEED, 'kline', code + '.json')
        if not os.path.exists(kp):
            continue
        try:
            kc = json.load(open(kp, encoding='utf-8'))['closes']
        except Exception:
            continue
        wk = {}
        for d in sorted(kc):
            lab = [x for x in w if x <= d]  # 週標籤＝該週第一個交易日（遇週一休市為週二）
            if lab and (date.fromisoformat(d) - date.fromisoformat(lab[-1])).days < 7:
                wk[lab[-1]] = kc[d]
        for k, v in wk.items():
            if k in idx:
                st['c'][idx[k]] = v
    # 類股指數：證交所當日收盤寫進本週
    try:
        t = recent_days(1)[0]
        j = twse_all(t)
        names = {}
        for tb in j.get('tables', []):
            if '指數' in (tb.get('title') or ''):
                for r in tb.get('data') or []:
                    names[str(r[0]).strip()] = num(r[1])
        for k, s in R['sec'].items():
            nm = s.get('n', '')
            for name in (nm + '類指數', nm + '類', nm + '指數'):
                if nm and names.get(name) is not None:
                    s['c'][-1] = names[name]
                    break
    except Exception as e:
        LOG['note'].append('類股指數：' + repr(e)[:120])
    for key in ('sec', 'stk'):
        for s in R[key].values():
            for a in ('c', 'v'):
                if a in s and len(s[a]) > 120:
                    s[a] = s[a][-120:]
    if len(w) > 120:
        R['w'] = w[-120:]
    R['upd'] = recent_days(1)[0]
    R['ran'] = NOW.strftime('%Y-%m-%d %H')
    if bad:
        R['note'] = '未更新：' + ','.join(bad)
        LOG['note'].append('族群個股未更新：' + ','.join(bad))
    save('rot', R)


# ---------------------------------------------------------------- 6. 月營收、季報

@step('月營收（證交所、櫃買公開資料）')
def revenue():
    rows = []
    for url in ('https://openapi.twse.com.tw/v1/opendata/t187ap05_L', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O'):
        try:
            rows += get(url)
        except Exception as e:
            LOG['note'].append('月營收來源：' + repr(e)[:100])
    n = 0
    for r in rows:
        code = str(r.get('公司代號', '')).strip()
        ym = str(r.get('資料年月', '')).strip()
        if not code or not ym:
            continue
        y = int(ym[:-2]) + (1911 if int(ym[:-2]) < 1911 else 0)
        m = '%04d-%02d' % (y, int(ym[-2:]))
        rev = num(r.get('營業收入-當月營收'))
        yoy = num(r.get('營業收入-去年同月增減(%)'))
        if rev is None:
            continue
        rv = load('rv-' + code)
        if rv is not None and m not in rv['m'] and m > rv['m'][-1]:
            rv['m'].append(m); rv['rev'].append(round(rev / 1e5, 2)); rv['yoy'].append(r2(yoy))
            for k in ('m', 'rev', 'yoy'):
                rv[k] = rv[k][-60:]
            rv['upd'] = TODAY.isoformat()
            save('rv-' + code, rv)
            n += 1
        f = load('f-' + code)
        if f is not None and (f.get('revYm') or '') < m:
            f.update({'rev': round(rev / 1e5, 2), 'revYoY': r2(yoy), 'revCum': r2(num(r.get('累計營業收入-前期比較增減(%)'))), 'revYm': m})
            save('f-' + code, f)
    LOG['note'].append('月營收新增 %d 檔' % n)


def roc(s):
    """'1151216'、'115/12/16'、'11511' → ISO 日期或年月"""
    d = re.sub(r'\D', '', str(s))
    if len(d) == 7:
        return '%d-%s-%s' % (int(d[:3]) + 1911, d[3:5], d[5:7])
    if len(d) == 5:
        return '%d-%s' % (int(d[:3]) + 1911, d[3:5])
    return None


def code_of(r):
    return str(r.get('公司代號') or r.get('SecuritiesCompanyCode') or '').strip()


def both(twse, tpex):
    rows = []
    for u in (twse, tpex):
        try:
            rows += get(u)
        except Exception as e:
            LOG['note'].append('%s：%s' % (u.rsplit('/', 1)[-1], repr(e)[:80]))
    return rows


def s50codes():
    return [x['code'] for x in load('s50')['list']]


IND = {'01': '水泥', '02': '食品', '03': '塑膠', '04': '紡織', '05': '電機機械', '06': '電器電纜', '08': '玻璃陶瓷', '09': '造紙',
       '10': '鋼鐵', '11': '橡膠', '12': '汽車', '14': '建材營造', '15': '航運', '16': '觀光', '17': '金融保險', '18': '貿易百貨',
       '19': '綜合', '20': '其他', '21': '化學', '22': '生技醫療', '23': '油電燃氣', '24': '半導體', '25': '電腦及週邊', '26': '光電',
       '27': '通信網路', '28': '電子零組件', '29': '電子通路', '30': '資訊服務', '31': '其他電子', '32': '文化創意', '35': '綠能環保',
       '36': '數位雲端', '37': '運動休閒', '38': '居家生活'}
BASIC = {}


def basic():
    """公司基本資料（名稱、股本、產業別）。抓不到時改用上次存下的 _basic.json，不使用只抓到一半的資料"""
    if not BASIC:
        old = load('_basic', {}) or {}
        out = {}
        for u, otc in (('https://openapi.twse.com.tw/v1/opendata/t187ap03_L', False), ('https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O', True)):
            part = {}
            try:
                for r in get(u, tries=5):
                    c = code_of(r)
                    part[c] = {'otc': otc, 'name': (r.get('公司簡稱') or r.get('CompanyAbbreviation') or '').strip(),
                               'sh': num(r.get('已發行普通股數或TDR原股發行股數') or r.get('IssueShares')),
                               'ind': str(r.get('產業別') or r.get('SecuritiesIndustryCode') or '').strip()}
            except Exception as e:
                part = {}
                print('basic', repr(e)[:160])
            if len(part) < 500:
                part = {c: x for c, x in old.items() if x['otc'] == otc}
                if len(part) < 500:
                    raise RuntimeError('公司基本資料抓取失敗：' + u)
                LOG['note'].append('公司基本資料改用上次存檔（%s）' % ('上櫃' if otc else '上市'))
            out.update(part)
        BASIC.update(out)
        with open(os.path.join(FEED, '_basic.json'), 'w', encoding='utf-8') as f:
            json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    return BASIC


@step('權值 50 名單（每月初依市值重排）')
def s50list():
    S = load('s50')
    CL = load('_closes', {}) or {}
    if not CL.get('c'):
        return
    newmonth = (S.get('date') or '')[:7] < CL['date'][:7]
    B = basic()
    cap = []
    for c, x in B.items():
        if re.match(r'^[1-9]\d{3}$', c) and x['sh'] and CL['c'].get(c):
            cap.append((x['sh'] * CL['c'][c], c))
    cap.sort(reverse=True)
    if len(cap) < 200:
        raise RuntimeError('市值資料不足（%d 檔）' % len(cap))
    old = {x['code']: x for x in S['list']}
    lst = []
    for _, c in cap[:50]:
        x = B[c]
        lst.append(old.get(c) or {'code': c, 'name': x['name'], 'ind': IND.get(x['ind'], ''), 'otc': x['otc']})
    add = [x['code'] for x in lst if x['code'] not in old]
    out = [c for c in old if c not in {x['code'] for x in lst}]
    if newmonth:
        save('s50', {'date': CL['date'], 'src': '上市櫃已發行股數×收盤（自動，排除 ETF）', 'list': lst})
    LOG['note'].append('權值 50 名單%s：新增 %s；移出 %s' % ('更新' if newmonth else '試算（月初才更新）', ','.join(add) or '無', ','.join(out) or '無'))


@step('董監持股與質押（每月）')
def insiders():
    rows = both('https://openapi.twse.com.tw/v1/opendata/t187ap11_L', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap11_O')
    if not rows:
        raise RuntimeError('無資料')
    B = basic()
    by = {}
    for r in rows:
        by.setdefault(code_of(r), []).append(r)
    n = 0
    for c in s50codes():
        rs = by.get(c)
        f = load('f-' + c)
        if not rs or f is None:
            continue
        ym = roc(rs[0].get('資料年月'))
        old = f.get('ins') or {}
        if old.get('ym') and old['ym'] > ym:
            continue
        cur = lambda r: num(r.get('目前持股')) or 0

        def uniq(sel):  # 同一人可能以多種身分重複列出，依姓名只算一次
            u = {}
            for r in sel:
                k = str(r.get('姓名')).strip()
                if k not in u or cur(r) > cur(u[k]):
                    u[k] = r
            return list(u.values())
        dr = uniq([r for r in rs if re.search('董事|監察人', str(r.get('職稱'))) and '本人' in str(r.get('職稱')) and '代表人' not in str(r.get('職稱'))])
        dh = sum(cur(r) for r in dr)
        dp = sum(num(r.get('設質股數')) or 0 for r in dr)
        tot = round(sum(cur(r) for r in uniq([r for r in rs if '本人' in str(r.get('職稱'))])) / 1000)
        sh = (B.get(c) or {}).get('sh')
        hold = round(dh / sh * 100, 2) if sh else None
        pledge = round(dp / dh * 100, 2) if dh else 0.0
        same = old.get('auto')
        if old.get('ym') == ym and same and old.get('v') == 2:
            continue
        if same and old.get('v') != 2:  # 舊版算法的結果不當作上月值
            old = {}
            same = False
        prevT = old.get('tot') if same else None
        f['ins'] = {'ym': ym, 'hold': hold, 'holdPrev': old.get('hold') if same else None, 'chg': (tot - prevT) if prevT is not None else None,
                    'pledge': pledge, 'pledgePrev': old.get('pledge') if same else None, 'tot': tot, 'auto': True, 'v': 2,
                    'src': '證交所／櫃買中心 董監事持股餘額明細（董監本人合計÷已發行股數；增減為全體內部人本人持股變化）'}
        save('f-' + c, f)
        n += 1
    LOG['note'].append('董監持股更新 %d 檔' % n)


@step('內部人持股轉讓申報（每天）')
def insider_sell():
    rows = both('https://openapi.twse.com.tw/v1/opendata/t187ap12_L', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap12_O')
    S = set(s50codes())
    cut = (TODAY - timedelta(days=60)).isoformat()
    n = 0
    for r in rows:
        c = code_of(r)
        if c not in S:
            continue
        f = load('f-' + c)
        if f is None:
            continue
        e = {'date': roc(r.get('出表日期') or r.get('Date')), 'who': (r.get('申報人身分') or r.get('申請人身分') or '').strip(),
             'qty': round((num(r.get('預定轉讓總股數-自有持股')) or 0) / 1000), 'way': (r.get('預定轉讓方式及股數-轉讓方式') or '').strip()}
        L = [x for x in (f.get('insSell') or []) if (x.get('date') or '') >= cut]
        if not any(x.get('date') == e['date'] and x.get('who') == e['who'] and x.get('qty') == e['qty'] for x in L):
            L.append(e)
            n += 1
        f['insSell'] = sorted(L, key=lambda x: x.get('date') or '')
        save('f-' + c, f)
    LOG['note'].append('內部人轉讓申報新增 %d 筆' % n)


@step('庫藏股（公開資訊觀測站）')
def buyback():
    S = set(s50codes())
    d1 = TODAY - timedelta(days=400)
    rows = []
    for typ in ('sii', 'otc'):
        body = urllib.parse.urlencode({'encodeURIComponent': '1', 'step': '1', 'firstin': '1', 'off': '1', 'TYPEK': typ,
                                       'd1': '%d%02d%02d' % (d1.year - 1911, d1.month, d1.day),
                                       'd2': '%d%02d%02d' % (TODAY.year - 1911, TODAY.month, TODAY.day), 'RD': '1'}).encode()
        req = urllib.request.Request('https://mopsov.twse.com.tw/mops/web/ajax_t35sc09', data=body, headers=UA)
        with urllib.request.urlopen(req, timeout=60) as r:
            html = r.read().decode('utf-8', 'replace')
        for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', html, re.S):
            c = [re.sub(r'<[^>]+>|&nbsp;|\s+', ' ', x).strip() for x in re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>', tr, re.S)]
            if len(c) >= 19 and re.match(r'^\d+$', c[0]) and c[1] in S:
                rows.append(c)
        time.sleep(2)
    latest = {}
    for c in rows:
        if c[1] not in latest or roc(c[3]) > roc(latest[c[1]][3]):
            latest[c[1]] = c
    n = 0
    for code, c in latest.items():
        f = load('f-' + code)
        if f is None:
            continue
        start, end = roc(c[9]), roc(c[10])
        if end and end < (TODAY - timedelta(days=365)).isoformat():
            continue
        pct, avg = num(c[15]), num(c[17])
        done = c[11].upper() == 'Y'
        status = '執行中' if not done else ('已完成' if (pct or 0) >= 99.5 else '期滿未買足')
        old = f.get('bb') or {}
        if old.get('start') and old['start'] > start:
            continue
        if done and old.get('start') == start and str(old.get('status', '')).startswith('已完成'):
            status = old['status']
        bb = {'start': start, 'end': end, 'lo': num(c[7]), 'hi': num(c[8]), 'qty': round((num(c[6]) or 0) / 1000),
              'pct': pct, 'avg': avg, 'status': status}
        if bb != old:
            f['bb'] = bb
            save('f-' + code, f)
            n += 1
        bk = load('bk-' + code)
        if bk is not None and done and not any(h.get('start') == start for h in bk.get('bbh') or []):
            bk.setdefault('bbh', []).append({'start': start, 'end': end, 'qty': bb['qty'], 'bought': round((num(c[13]) or 0) / 1000),
                                             'pct': pct, 'avg': avg, 'status': status})
            bk['upd'] = TODAY.isoformat()
            save('bk-' + code, bk)
    LOG['note'].append('庫藏股：權值 50 中 %d 檔有紀錄，更新 %d 檔' % (len(latest), n))


@step('季報（證交所、櫃買綜合損益表）')
def quarterly():
    rows = both('https://openapi.twse.com.tw/v1/opendata/t187ap06_L_ci', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap06_O_ci')
    n = 0
    for r in rows:
        c = code_of(r)
        fq, f = load('fq-' + c), load('f-' + c)
        if fq is None and f is None:
            continue
        y = int(r.get('年度') or r.get('Year')) + 1911
        k = int(r.get('季別') or r.get('Season'))
        qq = '%dQ%d' % (y, k)
        cum = {'rev': num(r.get('營業收入')), 'gp': num(r.get('營業毛利（毛損）淨額')) or num(r.get('營業毛利（毛損）')),
               'op': num(r.get('營業利益（損失）')), 'ni': num(r.get('本期淨利（淨損）')), 'eps': num(r.get('基本每股盈餘（元）'))}
        if not cum['rev']:
            continue
        for x in ('rev', 'gp', 'op', 'ni'):
            if cum[x] is not None:
                cum[x] /= 1e5  # 千元 → 億元
        one = None
        if k == 1:
            one = dict(cum)
        elif fq is not None:
            prev = ['%dQ%d' % (y, i) for i in range(1, k)]
            if all(p in fq['q'] for p in prev):
                ix = [fq['q'].index(p) for p in prev]
                g = lambda a, i: (fq.get(a) or [None] * len(fq['q']))[i]
                try:
                    pr = sum(g('rev', i) for i in ix)
                    one = {'rev': cum['rev'] - pr,
                           'gp': cum['gp'] - sum(g('rev', i) * g('gm', i) / 100 for i in ix) if cum['gp'] is not None else None,
                           'op': cum['op'] - sum(g('op', i) for i in ix) if cum['op'] is not None else None,
                           'ni': cum['ni'] - sum(g('rev', i) * g('nm', i) / 100 for i in ix) if cum['ni'] is not None else None,
                           'eps': cum['eps'] - sum(g('eps', i) for i in ix) if cum['eps'] is not None else None}
                except TypeError:
                    one = None
        src = one or cum
        pct = lambda a: r2(src[a] / src['rev'] * 100) if src.get(a) is not None and src['rev'] else None
        if f is not None and (f.get('q') or '') <= qq:
            f.update({'q': qq, 'gm': pct('gp'), 'om': pct('op'), 'nm': pct('ni')})
            save('f-' + c, f)
        if fq is not None and one and qq not in fq['q'] and qq > fq['q'][-1]:
            vals = {'rev': r2(one['rev']), 'gm': pct('gp'), 'om': pct('op'), 'nm': pct('ni'), 'eps': r2(one['eps']), 'op': r2(one['op']), 'ocf': None, 'fcf': None}
            fq['q'].append(qq)
            for a in ('gm', 'om', 'nm', 'eps', 'rev', 'op', 'ocf', 'fcf'):
                fq.setdefault(a, [None] * (len(fq['q']) - 1)).append(vals[a])
            for a in ('q', 'gm', 'om', 'nm', 'eps', 'rev', 'op', 'ocf', 'fcf'):
                if a in fq:
                    fq[a] = fq[a][-12:]
            fq['upd'] = TODAY.isoformat()
            fq['src'] = (fq.get('src') or '') + '；%s 起取自證交所／櫃買綜合損益表（單季＝累計相減；現金流暫缺）' % qq if '綜合損益表' not in (fq.get('src') or '') else fq['src']
            save('fq-' + c, fq)
            n += 1
    LOG['note'].append('季報新增 %d 檔' % n)


# ---------------------------------------------------------------- 7. 鉅亨網 K 線、FinMind 歷史資料

def cnyes(sym, res, days):
    now = int(time.time())
    j = get('https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=%s&symbol=%s&from=%d&to=%d' % (res, sym, now, now - days * 86400))
    d = j.get('data') or {}
    out = []
    for i, t in enumerate(d.get('t') or []):
        o, h, l, c = (d.get(k)[i] for k in ('o', 'h', 'l', 'c'))
        if None in (o, h, l, c) or h < max(o, c) - 1e-6 or l > min(o, c) + 1e-6:
            continue
        out.append((datetime.fromtimestamp(t + 8 * 3600, timezone.utc).date(), o, h, l, c))
    return sorted(out)


@step('櫃買指數 K 線（鉅亨網）')
def tpex_ohlc():
    rows = cnyes('TWS:OTC01:INDEX', 'D', 25)
    L = load('lead')
    tp = dict(zip(L['d'], L['tp']))
    px = load('px-TPEX')
    n = 0
    for d, o, h, l, c in rows:
        k = d.isoformat()
        if k in tp and tp[k] and abs(c - tp[k]) <= 0.06:
            px.setdefault('ohlc', {})[k] = [r2(o), r2(h), r2(l), r2(c)]
            px['closes'][k] = r2(c)
            n += 1
    if px.get('ohlc') and len(px['ohlc']) > 520:
        px['ohlc'] = dict(sorted(px['ohlc'].items())[-520:])
    save('px-TPEX', px)
    LOG['note'].append('櫃買 K 線對上收盤 %d 天' % n)


@step('庫藏股週 K 線（鉅亨網）')
def bk_weekly():
    import glob as _g
    have = {os.path.basename(p)[3:-5] for p in _g.glob(os.path.join(FEED, 'bk-*.json'))}
    S = {x['code']: x for x in load('s50')['list']}
    new = [c for c in S if c not in have and (load('f-' + c) or {}).get('bb', {}) and (load('f-' + c)['bb'].get('status') == '執行中')]
    for c in sorted(have) + new[:3]:
        bk = load('bk-' + c) or {'code': c, 'name': S.get(c, {}).get('name', ''), 'ohlcW': {}, 'bbh': [],
                                 'src': '鉅亨網週K；庫藏股資料取自公開資訊觀測站', 'note': ''}
        span = 35 if bk['ohlcW'] else 5 * 365
        rows = []
        for back in range(0, span, 700):
            now = int(time.time()) - back * 86400
            j = get('https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=W&symbol=TWS:%s:STOCK&from=%d&to=%d' % (c, now, now - min(700, span - back) * 86400))
            d = j.get('data') or {}
            for i, t in enumerate(d.get('t') or []):
                o, h, l, cl = (d.get(k)[i] for k in ('o', 'h', 'l', 'c'))
                if None not in (o, h, l, cl) and h >= max(o, cl) - 1e-6 and l <= min(o, cl) + 1e-6:
                    rows.append((monday(datetime.fromtimestamp(t + 8 * 3600, timezone.utc).date()).isoformat(), [o, h, l, cl]))
        if not rows:
            continue
        for k, v in rows:
            bk['ohlcW'][k] = v
        bk['ohlcW'] = dict(sorted(bk['ohlcW'].items()))
        bk['upd'] = TODAY.isoformat()
        save('bk-' + c, bk)
    LOG['note'].append('庫藏股週K：更新 %d 檔，新建 %s' % (len(have), ','.join(new[:3]) or '無'))


def finmind(ds, code, start):
    j = get('https://api.finmindtrade.com/api/v4/data?dataset=%s&data_id=%s&start_date=%s' % (ds, code, start), tries=2, gap=2.5)
    if j.get('status') not in (200, None):
        raise RuntimeError('FinMind %s %s：%s' % (ds, code, str(j.get('msg'))[:80]))
    return j.get('data') or []


def names():
    out = {x['code']: x['name'] for x in load('s50')['list']}
    R = load('rot')
    for code, s in R['stk'].items():
        out.setdefault(code, s.get('n', ''))
    return out


@step('新股票月營收歷史（FinMind）')
def rv_create():
    R = load('rot')
    want = [x['code'] for x in load('s50')['list']] + [c for g in R['groups'] for c in g['s']]
    seen, todo = set(), []
    for c in want:
        if c not in seen and load('rv-' + c) is None:
            todo.append(c)
        seen.add(c)
    N = names()
    done = []
    start = '%d-01-01' % (TODAY.year - 6)
    for c in todo[:12]:
        rows = finmind('TaiwanStockMonthRevenue', c, start)
        mv = {}
        for r in rows:
            y, m = int(r.get('revenue_year')), int(r.get('revenue_month'))
            if r.get('revenue'):
                mv['%04d-%02d' % (y, m)] = r['revenue'] / 1e8
        if len(mv) < 13:
            continue
        ms = sorted(mv)[-60:]
        yoy = []
        for m in ms:
            p = '%04d-%s' % (int(m[:4]) - 1, m[5:])
            yoy.append(r2((mv[m] / mv[p] - 1) * 100) if mv.get(p) else None)
        save('rv-' + c, {'code': c, 'name': N.get(c, ''), 'm': ms, 'rev': [r2(mv[m]) for m in ms], 'yoy': yoy,
                         'src': 'FinMind 月營收（公開資訊觀測站）', 'unit': '億元', 'upd': TODAY.isoformat()})
        done.append(c)
    LOG['note'].append('月營收新建 %s（尚缺 %d 檔）' % (','.join(done) or '無', len(todo) - len(done)))


@step('月營收缺月補齊（FinMind）')
def rv_repair():
    """月營收停在舊月份的股票重抓補齊；基本面卡（f-）缺營收欄位時從 rv- 補上。
    每月 10 日為申報期限，13 日起才把上個月當成應有的月份。"""
    y, m = TODAY.year, TODAY.month - (1 if TODAY.day >= 13 else 2)
    if m < 1:
        y, m = y - 1, m + 12
    want = '%04d-%02d' % (y, m)
    back = lambda k: '%d-%s' % (int(k[:4]) - 1, k[5:])
    late, fixed, miss, filled = [], [], [], 0
    for p in sorted(glob.glob(os.path.join(FEED, 'rv-*.json'))):
        with open(p, encoding='utf-8') as f:
            if json.load(f)['m'][-1] < want:
                late.append(os.path.basename(p)[3:-5])
    for c in late[:12]:
        rv = load('rv-' + c)
        try:
            rows = finmind('TaiwanStockMonthRevenue', c, '%d-01-01' % (y - 2))
        except Exception as e:
            LOG['note'].append('月營收補齊 %s：%s' % (c, repr(e)[:80]))
            miss.append(c)
            continue
        mv = {'%04d-%02d' % (int(r['revenue_year']), int(r['revenue_month'])): r['revenue'] / 1e8 for r in rows if r.get('revenue')}
        add = [k for k in sorted(mv) if k > rv['m'][-1]]
        for k in add:
            rv['m'].append(k)
            rv['rev'].append(r2(mv[k]))
            rv['yoy'].append(r2((mv[k] / mv[back(k)] - 1) * 100) if mv.get(back(k)) else None)
        if add:
            for k in ('m', 'rev', 'yoy'):
                rv[k] = rv[k][-60:]
            rv['upd'] = TODAY.isoformat()
            save('rv-' + c, rv)
        (fixed if rv['m'][-1] >= want else miss).append(c)
    for c in s50codes():
        f, rv = load('f-' + c), load('rv-' + c)
        if f is None or rv is None or (f.get('revYm') or '') >= rv['m'][-1]:
            continue
        k, V = rv['m'][-1], dict(zip(rv['m'], rv['rev']))
        ms = ['%s-%02d' % (k[:4], i) for i in range(1, int(k[5:]) + 1)]
        full = all(V.get(x) is not None and V.get(back(x)) is not None for x in ms)
        base = sum(V[back(x)] for x in ms) if full else 0
        f.update({'rev': rv['rev'][-1], 'revYoY': rv['yoy'][-1], 'revYm': k,
                  'revCum': r2((sum(V[x] for x in ms) / base - 1) * 100) if base > 0 else None})
        save('f-' + c, f)
        filled += 1
    LOG['note'].append('月營收補齊 %s；仍缺 %s；基本面卡補營收 %d 檔' % (','.join(fixed) or '無', ','.join(miss + late[12:]) or '無', filled))


def fin_quarters(c, start):
    """回傳 {季: {rev,gp,op,ni,eps,ocf,fcf}}，單位億元；現金流由累計值相減成單季。"""
    inc = finmind('TaiwanStockFinancialStatements', c, start)
    cf = finmind('TaiwanStockCashFlowsStatement', c, start)
    Q = {}
    qk = lambda d: '%sQ%d' % (d[:4], (int(d[5:7]) - 1) // 3 + 1)
    T = {'Revenue': 'rev', 'GrossProfit': 'gp', 'OperatingIncome': 'op', 'IncomeAfterTaxes': 'ni', 'EPS': 'eps'}
    for r in inc:
        k = T.get(r.get('type'))
        if k:
            Q.setdefault(qk(r['date']), {})[k] = r['value'] if k == 'eps' else r['value'] / 1e8
    cum = {}
    for r in cf:
        t = r.get('type')
        if t in ('CashFlowsFromOperatingActivities', 'NetCashInflowFromOperatingActivities'):
            cum.setdefault(r['date'], {})['ocf'] = r['value'] / 1e8
        elif t in ('PropertyAndPlantAndEquipment', 'AcquisitionOfPropertyPlantAndEquipment'):
            cum.setdefault(r['date'], {})['capex'] = r['value'] / 1e8
    for d in sorted(cum):
        q = qk(d)
        prev = [x for x in cum if x[:4] == d[:4] and x < d]
        p = cum[max(prev)] if prev else {}
        cur = cum[d]
        if 'ocf' in cur and (not prev or 'ocf' in p):
            ocf = cur['ocf'] - p.get('ocf', 0)
            Q.setdefault(q, {})['ocf'] = ocf
            if 'capex' in cur and (not prev or 'capex' in p):
                Q[q]['fcf'] = ocf - abs(cur['capex'] - p.get('capex', 0))
    if not Q:
        types = sorted({r.get('type') for r in inc + cf})[:40]
        raise RuntimeError('FinMind 無可用欄位：%s' % types)
    return Q


@step('季報卡新建與現金流（FinMind）')
def fq_fill():
    R = load('rot')
    want = [x['code'] for x in load('s50')['list']] + [c for c in R.get('leaders', []) if isinstance(c, str)]
    N = names()
    made, filled = [], []
    start = '%d-01-01' % (TODAY.year - 4)
    calls = 0
    for c in dict.fromkeys(want):
        fq = load('fq-' + c)
        need_new = fq is None
        need_cf = fq is not None and any(fq.get('ocf', [None])[-k] is None for k in (1, 2) if len(fq.get('ocf') or []) >= k)
        if not (need_new or need_cf) or calls >= 16:
            continue
        calls += 2
        Q = fin_quarters(c, start)
        if need_new:
            qs = [q for q in sorted(Q) if Q[q].get('rev')][-12:]
            if len(qs) < 4:
                continue
            g = lambda q, a: Q[q].get(a)
            pc = lambda q, a: r2(g(q, a) / g(q, 'rev') * 100) if g(q, a) is not None and g(q, 'rev') else None
            save('fq-' + c, {'code': c, 'name': N.get(c, ''), 'q': qs, 'gm': [pc(q, 'gp') for q in qs], 'om': [pc(q, 'op') for q in qs],
                             'nm': [pc(q, 'ni') for q in qs], 'eps': [r2(g(q, 'eps')) for q in qs], 'rev': [r2(g(q, 'rev')) for q in qs],
                             'op': [r2(g(q, 'op')) for q in qs], 'ocf': [r2(g(q, 'ocf')) for q in qs], 'fcf': [r2(g(q, 'fcf')) for q in qs],
                             'moat': '', 'note': '', 'src': 'FinMind 財報（公開資訊觀測站）', 'unit': '億元', 'upd': TODAY.isoformat()})
            made.append(c)
        else:
            ch = False
            for i, q in enumerate(fq['q']):
                for a in ('ocf', 'fcf'):
                    if fq[a][i] is None and Q.get(q, {}).get(a) is not None:
                        fq[a][i] = r2(Q[q][a])
                        ch = True
            if ch:
                fq['upd'] = TODAY.isoformat()
                save('fq-' + c, fq)
                filled.append(c)
    LOG['note'].append('季報卡新建 %s；補現金流 %s' % (','.join(made) or '無', ','.join(filled) or '無'))


# ---------------------------------------------------------------- 8. 官方類股全部、新題材偵測

SEC_SKIP = ('生技醫療', '水泥窯製', '塑膠化工', '機電', '電子工業', '化學生技醫療', '未含', '發行量', '臺灣', '台灣', '寶島', '報酬', '高股息', '公司治理', '永續', '中小型', '漲跌')


def ind_table(t):
    j = get('https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=%s&type=IND&response=json' % t.replace('-', ''))
    if j.get('stat') != 'OK':
        return None
    out = {}
    for tb in j.get('tables', []):
        if '價格指數' not in (tb.get('title') or ''):
            continue
        for r in tb.get('data') or []:
            name = str(r[0]).strip()
            if name.endswith('類指數') and not any(k in name for k in SEC_SKIP) and num(r[1]):
                out[name[:-3]] = num(r[1])
    return out or None


@step('官方類股：補齊全部類股週線')
def sec_all():
    R = load('rot')
    if R.get('secAll'):
        return
    L = load('lead')
    days = L['d']
    have = {s['n'] for s in R['sec'].values()}
    ALIAS = {'電腦週邊': '電腦及週邊設備'}
    have |= {ALIAS.get(n, n) for n in have}
    newsec = {}
    for i, w in enumerate(R['w']):
        nxt = R['w'][i + 1] if i + 1 < len(R['w']) else '9999'
        wd = [d for d in days if w <= d < nxt]
        if not wd:
            continue
        tb = ind_table(wd[-1])
        if not tb:
            continue
        for name, v in tb.items():
            if name in have:
                continue
            newsec.setdefault(name, [None] * len(R['w']))[i] = v
    for name, c in newsec.items():
        R['sec']['X' + name] = {'n': name, 'c': c}
    R['secAll'] = True
    save('rot', R)
    LOG['note'].append('官方類股新增 %d 個：%s' % (len(newsec), '、'.join(newsec)))


def snap(t):
    """某交易日全市場 {代號: (收盤, 漲跌幅%)}"""
    out = {}
    j = twse_all(t)
    if j:
        tb = table(j, '每日收盤行情')
        for r in tb['data'] if tb else []:
            c, d = num(r[8]), num(r[10])
            if c is None:
                continue
            sg = -1 if '-' in str(r[9]) else 1
            prev = c - sg * (d or 0)
            out[str(r[0]).strip()] = (c, round(sg * (d or 0) / prev * 100, 2) if prev else None)
    yy, mm, dd = t.split('-')
    try:
        k = get('https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s%%2F%s%%2F%s&type=EW&response=json' % (yy, mm, dd))
        if k.get('date') == t.replace('-', ''):
            tb = table(k, '每日收盤行情') or (k.get('tables') or [None])[0]
            for r in tb['data']:
                c, ch = num(r[2]), num(r[3])
                if c is not None and ch is not None and c - ch > 0:
                    out[str(r[0]).strip()] = (c, round(ch / (c - ch) * 100, 2))
    except Exception:
        pass
    return out


@step('新題材偵測（全市場強勢股依產業分組）')
def hot():
    H = load('_ch', {'d': [], 'c': {}, 'lu': {}})
    L = load('lead')
    want = L['d'][-21:]
    miss = [d for d in want if d not in H['d']][-25:]
    for d in miss[:22]:
        sn = snap(d)
        if len(sn) < 1000:
            continue
        H['d'].append(d)
        for code, (c, pct) in sn.items():
            if re.match(r'^[1-9]\d{3}$', code):
                H['c'].setdefault(code, {})[d] = c
                if pct is not None and pct >= 9.5:
                    H['lu'].setdefault(d, []).append(code)
    H['d'] = sorted(set(H['d']))[-21:]
    keep = set(H['d'])
    for code in list(H['c']):
        H['c'][code] = {d: v for d, v in H['c'][code].items() if d in keep}
        if not H['c'][code]:
            del H['c'][code]
    H['lu'] = {d: v for d, v in H['lu'].items() if d in keep}
    save('_ch', H)
    if len(H['d']) < 6:
        raise RuntimeError('歷史不足')
    d0, dl = H['d'][0], H['d'][-1]
    last5 = H['d'][-5:]
    B = basic()
    R = load('rot')
    ing = {c for g in R['groups'] for c in g['s']}
    strong = {}
    for code, cs in H['c'].items():
        if dl not in cs:
            continue
        r4 = (cs[dl] / (cs[d0] * fac(code, d0)) - 1) * 100 if cs.get(d0) else None
        lu = sum(code in H['lu'].get(d, []) for d in last5)
        if r4 is not None and r4 > 0 and (r4 >= 25 or lu >= 2):
            strong[code] = (r2(r4, 1), lu)
    by = {}
    for code, (r4, lu) in strong.items():
        b = B.get(code) or {}
        cap = round(b['sh'] * H['c'][code][dl] / 1e8) if b.get('sh') else None  # 億元
        by.setdefault(IND.get(b.get('ind'), '其他'), []).append({'c': code, 'n': b.get('name', ''), 'r4': r4, 'lu': lu, 'in': code in ing, 'cap': cap})
    by.pop('生技醫療', None)  # 使用者不追蹤生技股
    flags = []
    for ind, lst in by.items():
        out = [x for x in lst if not x['in']]
        lst.sort(key=lambda x: -(x['cap'] or 0))
        flags.append({'ind': ind, 'n': len(lst), 'out': len(out), 's': lst[:40]})
    flags.sort(key=lambda f: -f['out'])
    save('hot', {'upd': dl, 'from': d0, 'flags': flags,
                 'rule': '近 20 個交易日上漲，且漲幅 ≥25% 或近 5 日漲停 2 次以上的股票，依官方產業分組；同產業有 3 檔以上不在概念股族群名單時提示'})
    for th in (50, 100, 200, 500):
        z = []
        for f in flags:
            o = [x for x in f['s'] if not x['in'] and (x['cap'] or 0) >= th]
            if len(o) >= 3:
                z.append('%s %d' % (f['ind'], len(o)))
        LOG['note'].append('新題材偵測（市值≥%d億）：%s' % (th, '；'.join(z) or '無'))


# ---------------------------------------------------------------- 9. 個股、族群、類股日 K（存在 data/feed/kline/，網頁點開時才讀）

KDIR = os.path.join(FEED, 'kline')
SECMAP = {'食品': 16, '塑膠': 17, '鋼鐵': 24, '建材營造': 28, '航運': 29, '金融保險': 31, '油電燃氣': 35, '半導體': 36, '電腦週邊': 37,
          '光電': 38, '通信網路': 39, '電子零組件': 40, '水泥': 15, '紡織纖維': 18, '電機機械': 19, '電器電纜': 20, '化學': 4,
          '玻璃陶瓷': 22, '造紙': 23, '橡膠': 25, '汽車': 26, '電子通路': 41, '資訊服務': 42, '其他電子': 43, '觀光餐旅': 30,
          '貿易百貨': 32, '其他': 33}


def kfetch(sym, days, idx=False):
    """日 K：[開, 高, 低, 收, 量]。個股的量是張；指數與類股（idx=True）的量是成交金額（億元）"""
    rows = {}
    now = int(time.time())
    for back in range(0, days, 365):
        a = now - back * 86400
        j = get('https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=D&symbol=%s&from=%d&to=%d' % (sym, a, a - min(365, days - back) * 86400), gap=0.6)
        d = j.get('data') or {}
        for i, t in enumerate(d.get('t') or []):
            o, h, l, c = (d.get(k)[i] for k in ('o', 'h', 'l', 'c'))
            v = (d.get('v') or [])[i:i + 1]
            v = v[0] if v and v[0] is not None else None
            if None not in (o, h, l, c) and h >= max(o, c) - 1e-6 and l <= min(o, c) + 1e-6:
                rows[datetime.fromtimestamp(t + 8 * 3600, timezone.utc).date().isoformat()] = [r2(o), r2(h), r2(l), r2(c), None if v is None else round(v / 1e8, 1) if idx else round(v)]
    return rows


def ksave(fid, sym, name, rows):
    os.makedirs(KDIR, exist_ok=True)
    p = os.path.join(KDIR, fid + '.json')
    k = json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {'sym': fid, 'name': name, 'closes': {}, 'ohlc': {}}
    done = k.setdefault('adj', [])
    for t, f in adj_events().get(fid, []):
        if t not in done:
            for d in [d for d in k['ohlc'] if d < t]:
                k['ohlc'][d] = [r2(x * f) for x in k['ohlc'][d]]
                k['closes'][d] = k['ohlc'][d][3]
                if (k.get('vol') or {}).get(d) is not None:
                    k['vol'][d] = round(k['vol'][d] / f)
            done.append(t)
    if not done:
        k.pop('adj')
    for d, v in rows.items():
        f = fac(fid, d)
        if f != 1:
            v = [r2(x * f) for x in v[:4]] + [None if v[4] is None else round(v[4] / f)]
        if NOW.hour < 14 and d == TODAY.isoformat():
            continue  # 盤中不寫當天
        k['ohlc'][d] = v[:4]
        k['closes'][d] = v[3]
        if v[4] is not None:
            k.setdefault('vol', {})[d] = v[4]
    k.setdefault('vol', {})
    for a in ('ohlc', 'closes', 'vol'):
        k[a] = dict(sorted(k[a].items())[-500:])
    k['name'] = name or k.get('name', '')
    k['upd'] = TODAY.isoformat()
    with open(p, 'w', encoding='utf-8') as f:
        json.dump(k, f, ensure_ascii=False, separators=(',', ':'))


def khas(fid):
    """已有完整 K 線與成交量 → 每天只補最近 30 天；沒有就整段補"""
    p = os.path.join(KDIR, fid + '.json')
    if not os.path.exists(p):
        return False
    k = json.load(open(p, encoding='utf-8'))
    return len(k.get('vol') or {}) >= len(k.get('ohlc') or {}) * .9


@step('加權與櫃買成交金額（鉅亨網）')
def index_vol():
    for fid, sym in (('px-TAIEX', 'TWS:TSE01:INDEX'), ('px-TPEX', 'TWS:OTC01:INDEX')):
        px = load(fid)
        O = px.get('ohlc') or {}
        V = px.get('vol') or {}
        for d, r in kfetch(sym, 30 if len(V) >= min(400, len(O) * .8) else 800, True).items():
            if r[4]:
                V[d] = r[4]
        px['vol'] = {d: V[d] for d in sorted(V) if d in O}
        save(fid, px)


@step('個股與類股日 K（鉅亨網）')
def klines():
    R = load('rot')
    N = names()
    codes = list(R['stk'])
    codes += [x['code'] for x in load('s50')['list']]
    RS = load('rs') or {}
    for c in RS.get('big') or []:
        codes.append(c)
        N.setdefault(c, (RS.get('nm') or {}).get(c, ''))
    for x in (RS.get('early') or []) + [y for f in RS.get('top') or [] for y in f['s']] + [y for f in (load('hot') or {}).get('flags') or [] for y in f['s']]:
        codes.append(x['c'])
        N.setdefault(x['c'], x.get('n', ''))
    O = load('obs') or {}
    for day in (O.get('days') or {}).values():
        for k in ('main', 'minor'):
            for it in day.get(k) or []:
                codes.append(it['c'])
                N.setdefault(it['c'], it.get('n', ''))
    codes = list(dict.fromkeys(c for c in codes if re.match(r'^\d{4}$', c)))
    bad, n = [], 0
    for c in codes:
        have = khas(c)
        try:
            rows = kfetch('TWS:%s:STOCK' % c, 30 if have else 730)
            if rows:
                ksave(c, c, N.get(c, ''), rows)
                n += 1
            else:
                bad.append(c)
        except Exception:
            bad.append(c)
    for key, s in R['sec'].items():
        nm = s['n']
        if nm not in SECMAP:
            continue
        fid = 'SEC%02d' % SECMAP[nm]
        have = khas(fid)
        try:
            rows = kfetch('TWS:TSE%02d:INDEX' % SECMAP[nm], 30 if have else 730, True)
            if rows:
                ksave(fid, fid, nm + '類指數', rows)
        except Exception:
            bad.append(fid)
    LOG['note'].append('日 K 更新 %d 檔%s' % (n, '；失敗 ' + ','.join(bad[:20]) if bad else ''))


def etf_events(a, b):
    """官方 ETF 分割、反分割：{代號: [[恢復買賣日, 倍數＝參考價÷停止買賣前收盤]]}"""
    out = {}
    j = get('https://www.twse.com.tw/rwd/zh/split/TWTCAU?startDate=%s&endDate=%s&response=json' % (a.replace('-', ''), b.replace('-', '')), gap=3)
    k = get('https://www.tpex.org.tw/www/zh-tw/bulletin/etfSplitRslt?startDate=%s&endDate=%s&response=json' % (a.replace('-', '%2F'), b.replace('-', '%2F')), gap=3)
    for rows, i in ((j.get('data') or [], 4), (((k.get('tables') or [{}])[0]).get('data') or [], 3)):
        for r in rows:
            n = re.sub(r'\D', '', str(r[0]))
            p0, p1 = num(r[i]), num(r[i + 1])
            if len(n) == 7 and p0 and p1:
                out.setdefault(str(r[1]).strip(), []).append(['%d-%s-%s' % (int(n[:3]) + 1911, n[3:5], n[5:]), round(p1 / p0, 6)])
    return out


@step('ETF 日 K（鉅亨網）')
def etf_klines(minutes=12):
    """全部上市、上櫃 ETF（代號 00 開頭）的日 K，存成和個股一樣的檔案；已有最新一天的不重抓"""
    E = load('_etf') or {}
    N = dict(E.get('n') or {})
    codes = set(E['d'][max(E['d'])]) if E.get('d') else set()
    days = sorted(load('px-TAIEX')['closes'])
    for d in days[:-6:-1]:  # 上櫃 ETF 名單：最近一個有資料的交易日
        j = get('https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s&type=EW&response=json' % d.replace('-', '%2F'), gap=3)
        L = [r for r in ((j.get('tables') or [{}])[0]).get('data') or [] if re.match(r'^00\d{2,4}[A-Z]?$', str(r[0]).strip())]
        if L:
            for r in L:
                codes.add(str(r[0]).strip())
                N[str(r[0]).strip()] = str(r[1]).strip()
            break
    A, new = adj_events(), 0
    for c, ev in etf_events((TODAY - timedelta(days=760)).isoformat(), TODAY.isoformat()).items():
        for t, f in ev:
            if t not in [x[0] for x in A.get(c, [])]:
                A.setdefault(c, []).append([t, f])
                new += 1
    if new:
        save('_adj', A)
    t0, n, skip, bad = time.time(), 0, 0, []
    for c in sorted(codes):
        p = os.path.join(KDIR, c + '.json')
        have = khas(c)
        if have and max(json.load(open(p, encoding='utf-8'))['ohlc']) >= days[-1]:
            skip += 1
            continue
        if time.time() - t0 > minutes * 60:
            bad.append('時間到，其餘下次補')
            break
        try:
            rows = kfetch('TWS:%s:STOCK' % c, 30 if have else 730)
            if rows:
                ksave(c, c, N.get(c, ''), rows)
                n += 1
            else:
                bad.append(c)
        except Exception:
            bad.append(c)
    LOG['note'].append('ETF 日 K 更新 %d 檔、已是最新 %d 檔、分割 %d 筆%s' % (n, skip, new, '；失敗 ' + ','.join(bad[:20]) if bad else ''))


def stk_days(n=30):
    """股票分頁的官方每日 K（data/stk/d、m）最近 n 天：{日期: {代號: [開,高,低,收,量]}}（已還原）"""
    S, out = os.path.join(ROOT, 'data', 'stk'), {}
    put = lambda d, c, x: x and out.setdefault(d, {}).__setitem__(c, [r2((x[0] + x[1]) / 100), r2((x[0] + x[2]) / 100), r2((x[0] + x[3]) / 100), r2(x[0] / 100), x[4]])
    for m in sorted(glob.glob(os.path.join(S, 'm', '*')))[-2:]:
        for p in glob.glob(os.path.join(m, '*.json')):
            o = json.load(open(p, encoding='utf-8'))
            for c, v in o['s'].items():
                for d, x in zip(o['d'], v):
                    put(d, c, x)
    for p in glob.glob(os.path.join(S, 'd', '*.json')):
        for c, x in json.load(open(p, encoding='utf-8'))['s'].items():
            put(os.path.basename(p)[:-5], c, x)
    return {d: out[d] for d in sorted(out)[-n:]}


@step('日 K 缺漏補齊、族群週線同步')
def ksync():
    D, n, cl = stk_days(), 0, load('_closes') or {}
    R = load('rot')
    w = R['w']
    for p in glob.glob(os.path.join(KDIR, '*.json')):
        c = os.path.basename(p)[:-5]
        if not re.match(r'^\d{4}$', c):
            continue
        k = json.load(open(p, encoding='utf-8'))
        old = [t for t, _ in adj_events().get(c, []) if t not in k.get('adj', [])]
        add = {}
        if k.get('ohlc'):
            a = min(k['ohlc'])
            add = {d: v[c] for d, v in D.items() if d > a and d not in k['ohlc'] and c in v and v[c][4]}
        if old or add:
            ksave(c, c, k.get('name', ''), {})  # 先套用還原
            k = json.load(open(p, encoding='utf-8'))
            for d, v in add.items():
                k['ohlc'][d], k['closes'][d] = v[:4], v[3]
                k['vol'][d] = v[4]
            for a in ('ohlc', 'closes', 'vol'):
                k[a] = dict(sorted(k[a].items())[-500:])
            with open(p, 'w', encoding='utf-8') as f:
                json.dump(k, f, ensure_ascii=False, separators=(',', ':'))
            n += 1
        s = R['stk'].get(c)
        if not s:
            continue
        s.setdefault('v', [None] * len(w))
        C, V = {}, {}
        kc = dict(k['closes'])
        if cl.get('date', '') > max(kc) and (cl.get('c') or {}).get(c):  # 當天的日 K 還沒進來，先用官方收盤
            kc[cl['date']] = cl['c'][c]
            k['vol'][cl['date']] = (cl.get('v') or {}).get(c)
        first = min(kc)
        for d in sorted(kc):
            i = bisect.bisect_right(w, d) - 1
            if i >= 0 and kc[d] is not None:
                C[i] = kc[d]
                if k['vol'].get(d) is not None:
                    V[i] = V.get(i, 0) + k['vol'][d]
        for i in C:
            s['c'][i] = C[i]
            if i in V and w[i] >= first:
                s['v'][i] = V[i]
    save('rot', R)
    LOG['note'].append('日 K 補齊 %d 檔，族群週線同步到 %s' % (n, recent_days(1)[0]))


# ---------------------------------------------------------------- 10. RS 評分（全市場 1～99）

@step('RS 評分（全市場波段相對強度）與提前轉強名單')
def rs_rating():
    M = mkt_adj()
    dates = sorted(M)
    TX = taiex_map()
    i = len(dates) - 1
    dl = dates[i]
    sw = swing_scores(M, dates, i, TX)
    if not sw:
        raise RuntimeError('%s 資料不足' % dl)
    score = pct_rank({c: v[0] for c, v in sw.items()})
    yr = dates[-250:]
    hd = {}
    for c in sw:
        hs = [M[d][c] for d in yr if M[d].get(c)]
        if hs:
            hd[c] = round((M[dl][c] / max(hs) - 1) * 100, 1)
    B = basic()
    R = load('rot')
    ing = {c for g in R['groups'] for c in g['s']}
    by = {}
    for c, sc in score.items():
        if sc < 90:
            continue
        b = B.get(c) or {}
        ind = IND.get(b.get('ind'), '其他')
        if ind == '生技醫療':
            continue
        cap = round(b['sh'] * M[dl][c] / 1e8) if b.get('sh') else None
        by.setdefault(ind, []).append({'c': c, 'n': b.get('name', ''), 'rs': sc, 'cap': cap, 'r3': sw[c][3], 'hd': hd.get(c), 'in': c in ing})
    top = sorted(({'ind': k, 's': sorted(v, key=lambda x: -(x['cap'] or 0))} for k, v in by.items()), key=lambda x: -len(x['s']))
    early, chk = early_list(M, dates, TX, sw, B, ing)
    for x in early:
        x['hd'] = hd.get(x['c'])
        x['rs'] = score.get(x['c'])
    nm = {c: (B.get(c) or {}).get('name', '') for c in M[dl] if (B.get(c) or {}).get('name')}
    big = sorted(c for c in M[dl] if (B.get(c) or {}).get('sh') and B[c]['sh'] * M[dl][c] >= 1e10 and IND.get(B[c].get('ind')) != '生技醫療')
    try:
        ldr = leader_basket(M, dates, TX, B, score)
    except Exception as e:
        ldr = (load('rs') or {}).get('ldr')
        LOG['note'].append('動態領頭羊計算失敗，沿用上次：' + repr(e)[:120])
    save('rs', {'ldr': ldr, 'date': dl, 'n': len(score), 'r': score, 'nm': nm, 'big': big, 'x': {c: [v[1], v[2], v[3], hd.get(c)] for c, v in sw.items()},
                'top': top, 'early': early, 'chk': chk,
                'rule': 'RS5／RS20／RS60＝個股相對加權的 5、20、60 日強度（報酬比率－1）；綜合分數＝RS5×20%＋RS20×50%＋RS60×30%；RS 評分＝綜合分數在全市場上市櫃股票中的百分位，1～99'})
    LOG['note'].append('RS 評分：%d 檔，90 分以上 %d 檔；提前轉強 %d 檔（初篩 %d）' % (len(score), sum(1 for v in score.values() if v >= 90), len(early), chk.get('pre', 0)))


def leader_basket(M, dates, TX, B, score, n=10, capmin=1000):
    """動態領頭羊：每月第一個交易日，用前一交易日的 RS 評分，從市值 1000 億以上（生技除外）選最強 10 檔，等權重持有到月底，串成指數"""
    ds = [d for d in dates if d in TX][-400:]
    N = len(ds)
    ix, cur, months = {}, None, []
    v = 100.0
    for i in range(61, N):
        if cur is None or ds[i][:7] != ds[i - 1][:7]:
            sw = swing_scores(M, ds, i - 1, TX)
            if sw:
                t = ds[i - 1]
                pr = pct_rank({c: x[0] for c, x in sw.items()})
                pool = [c for c in sw if (B.get(c) or {}).get('sh') and IND.get(B[c].get('ind')) != '生技醫療' and B[c]['sh'] * M[t][c] >= capmin * 1e8]
                cur = sorted(pool, key=lambda c: -sw[c][0])[:n]
                months.append({'d': ds[i], 's': [[c, B[c]['name'], pr[c]] for c in cur]})
        if not cur:
            continue
        r = []
        for c in cur:
            a, b = M[ds[i - 1]].get(c), M[ds[i]].get(c)
            if a and b:
                x = b / a - 1
                r.append(x if abs(x) <= .105 else 0)  # 減資、分割等價格跳動不計
        if r:
            v *= 1 + sum(r) / len(r)
        ix[ds[i]] = round(v, 2)
    if len(ix) < 100 or not months or len(months[-1]['s']) < n:
        raise RuntimeError('資料不足')
    now = []
    for c, nm, r0 in months[-1]['s']:
        cl = [M[d].get(c) for d in ds[-65:]]
        cl = [x for x in cl if x]
        c0 = M[ds[-21]].get(c)
        now.append({'c': c, 'n': nm, 'r0': r0, 'rs': score.get(c), 'r4': round((cl[-1] / c0 - 1) * 100, 1) if c0 and cl else None,
                    'ab': bool(cl) and cl[-1] >= sum(cl) / len(cl)})
    return {'ix': ix, 'd': months[-1]['d'], 'now': now, 'hist': months[-6:], 'cap': capmin}


def taiex_map():
    L = load('lead')
    return {d: v for d, v in zip(L['d'], L['tx']) if v}


def pct_rank(sc):
    order = sorted(sc, key=lambda c: sc[c])
    n = len(order)
    return {c: max(1, min(99, int(j / (n - 1) * 98) + 1)) for j, c in enumerate(order)}


def swing_scores(M, dates, i, TX):
    """{代號: (綜合分數, RS5, RS20, RS60)}，RSn＝(個股 n 日報酬÷加權 n 日報酬－1)×100"""
    if i < 60:
        return None
    t = dates[i]
    tx = TX.get(t)
    if not tx:
        return None
    out = {}
    for code, c0 in M[t].items():
        r = []
        for n in (5, 20, 60):
            d = dates[i - n]
            p, q = M.get(d, {}).get(code), TX.get(d)
            if not p or not q:
                break
            r.append(round(((c0 / p) / (tx / q) - 1) * 100, 2))
        if len(r) == 3:
            out[code] = (round(r[0] * .2 + r[1] * .5 + r[2] * .3, 2), r[0], r[1], r[2])
    return out if len(out) >= 500 else None


def early_pre(M, dates, TX, i):
    """收盤價初篩：第 i 天出現「RS 線創 20 日新高、股價距 20 日高 5% 內但未突破」"""
    sw = swing_scores(M, dates, i, TX)
    if not sw:
        return {}
    ds = dates[i - 65:i + 1]
    ma = lambda a, n, k=0: sum(a[len(a) - n - k:len(a) - k]) / n
    out = {}
    for code, v in sw.items():
        sc, r5, r20, r60 = v
        if not (r5 > 0 and r20 > 0 and r60 > 0 and sc > 0):
            continue
        cl = [M[d].get(code) for d in ds]
        tx = [TX.get(d) for d in ds]
        if None in cl or None in tx:
            continue
        rl = [c / t for c, t in zip(cl, tx)]
        if rl[-1] <= max(rl[-21:-1]) or not ma(rl, 20) > ma(rl, 20, 5):
            continue
        c, m20, m60 = cl[-1], ma(cl, 20), ma(cl, 60)
        if not (c > m20 > m60 and m20 > ma(cl, 20, 5)):
            continue
        hi = max(cl[-21:-1])
        if hi * 0.95 <= c <= hi:
            out[code] = v
    return out


def early_list(M, dates, TX, sw, B, ing, look=5):
    """近 look 個交易日內出現提前轉強訊號的股票，依今天的綜合分數取前 20 名"""
    i = len(dates) - 1
    sig = {}
    for j in range(i - look + 1, i + 1):
        for code in early_pre(M, dates, TX, j):
            sig[code] = dates[j]
    pre = sorted((c for c in sig if c in sw), key=lambda c: -sw[c][0])
    out, unit = [], None
    for code in pre[:60]:
        if len(out) >= 20:
            break
        try:
            rows = cnyes_v('TWS:%s:STOCK' % code, 60)
        except Exception:
            continue
        idx = [k for k, r in enumerate(rows) if r[0] == sig[code]]
        if not idx or idx[0] < 21:
            continue
        k = idx[0]
        hi = max(r[2] for r in rows[k - 20:k])
        c = rows[k][4]
        vs = [r[5] for r in rows]
        va = sum(vs[k - 20:k]) / 20
        if not (hi * 0.95 <= c <= hi) or not va or vs[k] < va:
            continue
        if unit is None:
            unit = 1000 if va * c < 5e6 else 1
        turn = sum(r[4] * r[5] for r in rows[k - 19:k + 1]) / 20 * unit
        if turn < 3e7:
            continue
        b = B.get(code) or {}
        ind = IND.get(b.get('ind'), '其他')
        if ind == '生技醫療':
            continue
        now = rows[-1][4]
        sc, r5, r20, r60 = sw[code]
        out.append({'c': code, 'n': b.get('name', ''), 'ind': ind, 'sig': sig[code], 'sc': sc, 'rs5': r5, 'rs20': r20, 'rs60': r60,
                    'dh': round((c / hi - 1) * 100, 1), 'hi': hi, 'brk': now > hi, 'vr': round(vs[k] / va, 2), 'turn': round(turn / 1e8, 2),
                    'cap': round(b['sh'] * now / 1e8) if b.get('sh') else None, 'in': code in ing})
    return out, {'pre': len(pre), 'unit': unit, 'look': look}


def cnyes_v(sym, days):
    now = int(time.time())
    j = get('https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=D&symbol=%s&from=%d&to=%d' % (sym, now, now - days * 86400), gap=0.4)
    d = j.get('data') or {}
    out = []
    for k, t in enumerate(d.get('t') or []):
        o, h, l, c, v = (d.get(x)[k] if d.get(x) else None for x in ('o', 'h', 'l', 'c', 'v'))
        if None in (o, h, l, c, v):
            continue
        out.append((datetime.fromtimestamp(t + 8 * 3600, timezone.utc).date().isoformat(), o, h, l, c, v))
    return sorted(out)


# ---------------------------------------------------------------- 11. 全市場收盤歷史（每月一檔）與每日 RS 評分歷史

MDIR = os.path.join(FEED, 'mkt')


ADJ = None


def adj_events():
    """分割、減資、大額配股：{代號: [[恢復買賣日, 倍數]]}；這天以前的價格要乘上倍數。新事件由 stk.py 向官方抓（idx.adj）"""
    global ADJ
    if ADJ is None:
        ADJ = load('_adj') or {}
        p = os.path.join(ROOT, 'data', 'stk', 'idx.json')
        new = json.load(open(p, encoding='utf-8')).get('adj', {}) if os.path.exists(p) else {}
        n = 0
        for c, ev in new.items():
            for t, f in ev:
                near = lambda a: abs((date.fromisoformat(a) - date.fromisoformat(t)).days) <= 7
                if not .88 < f < 1.12 and not any(near(a[0]) for a in ADJ.get(c, [])):
                    ADJ.setdefault(c, []).append([t, f])
                    n += 1
        if n:
            save('_adj', ADJ)
            LOG['note'].append('分割減資還原：新增 %d 筆' % n)
    return ADJ


def fac(c, d, skip=()):
    f = 1
    for t, k in adj_events().get(c, []):
        if d < t and t not in skip:
            f *= k
    return f


def mkt_adj():
    """全市場收盤，分割、減資前的價格已還原（算漲跌幅用；mkt_load 是原始價）"""
    M = mkt_load()
    for c in adj_events():
        for d in M:
            if c in M[d]:
                f = fac(c, d)
                if f != 1:
                    M[d][c] = M[d][c] * f
    return M


def mkt_load():
    out = {}
    for p in sorted(glob.glob(os.path.join(MDIR, '*.json'))):
        try:
            m = json.load(open(p, encoding='utf-8'))
        except Exception:
            continue
        for j, d in enumerate(m['d']):
            out[d] = {c: v[j] for c, v in m['c'].items() if j < len(v) and v[j] is not None}
    return out


def mkt_save(day_map):
    os.makedirs(MDIR, exist_ok=True)
    by = {}
    for d, cs in day_map.items():
        by.setdefault(d[:7], {})[d] = cs
    for ym, days in by.items():
        ds = sorted(days)
        codes = sorted({c for v in days.values() for c in v})
        m = {'d': ds, 'c': {c: [days[d].get(c) for d in ds] for c in codes}}
        with open(os.path.join(MDIR, ym + '.json'), 'w', encoding='utf-8') as f:
            json.dump(m, f, ensure_ascii=False, separators=(',', ':'))


@step('全市場收盤歷史回補（RS 歷史用）')
def mkt_backfill(budget=900):
    L = load('lead')
    want = L['d'][-520:]
    M = mkt_load()
    H = load('_ch', {'d': [], 'c': {}})
    for d in H['d']:
        if d not in M:
            M[d] = {c: v[d] for c, v in H['c'].items() if v.get(d) and re.match(r'^[1-9]\d{3}$', c)}
    for d, cs in load('_rs', {}).items():
        M.setdefault(d, cs)
    miss = [d for d in reversed(want) if d not in M]
    t0, n = time.time(), 0
    changed = {}
    for d in miss:
        if time.time() - t0 > budget:
            break
        sn = snap(d)
        time.sleep(1.5)
        if len(sn) < 1000:
            continue
        cs = {c: v[0] for c, v in sn.items() if re.match(r'^[1-9]\d{3}$', c)}
        M[d] = cs
        n += 1
        if n % 20 == 0:
            mkt_save(M)
    mkt_save(M)
    left = len([d for d in want if d not in M])
    LOG['note'].append('全市場收盤歷史：本次補 %d 天，尚缺 %d 天' % (n, left))


def rs_scores(M, dates, i, TX):
    sw = swing_scores(M, dates, i, TX)
    return pct_rank({c: v[0] for c, v in sw.items()}) if sw else None


@step('RS 評分歷史（寫入各股 K 線檔）')
def rs_history():
    M = mkt_adj()
    dates = sorted(M)
    if len(dates) < 70:
        raise RuntimeError('全市場歷史只有 %d 天，還在回補' % len(dates))
    TX = taiex_map()
    hist = {}
    for i in range(max(0, len(dates) - 260), len(dates)):
        sc = rs_scores(M, dates, i, TX)
        if sc:
            hist[dates[i]] = sc
    n = 0
    for p in glob.glob(os.path.join(KDIR, '*.json')):
        code = os.path.basename(p)[:-5]
        if not re.match(r'^\d{4}$', code):
            continue
        k = json.load(open(p, encoding='utf-8'))
        k['rs'] = {d: sc[code] for d, sc in sorted(hist.items()) if code in sc}
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(k, f, ensure_ascii=False, separators=(',', ':'))
        n += 1
    LOG['note'].append('RS 評分歷史：%d 天（%s～%s），寫入 %d 檔' % (len(hist), min(hist) if hist else '—', max(hist) if hist else '—', n))


# ---------------------------------------------------------------- 法人資金泡泡圖

IDIR = os.path.join(FEED, 'inst')


def inst_day(d):
    """某交易日三大法人個股買賣（上市＋上櫃，單位：張）：{代號: [買賣超, 買進＋賣出, 外資, 投信]}；資料還沒公布就回傳 None"""
    n = lambda x: int(str(x).replace(',', '').strip() or 0)
    k = lambda x: round(x / 1000)
    y, m, dd = d.split('-')
    a = get('https://www.twse.com.tw/rwd/zh/fund/T86?date=%s&selectType=ALLBUT0999&response=json' % d.replace('-', ''), gap=3.5, tries=2)
    if a.get('stat') != 'OK' or str(a.get('date')) != d.replace('-', '') or len(a.get('data') or []) < 500:
        return None
    b = get('https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?type=Daily&sect=EW&date=%s%%2F%s%%2F%s&response=json' % (y, m, dd), gap=3, tries=2)
    t = (b.get('tables') or [{}])[0]
    if str(b.get('date')) != d.replace('-', '') or len(t.get('data') or []) < 300:
        return None
    if a['fields'][18] != '三大法人買賣超股數' or len(t['fields']) != 24:
        raise RuntimeError('法人買賣超欄位有變動')
    out = {}
    for r in a['data']:
        c = r[0].strip()
        if re.match(r'^[1-9]\d{3}$', c):
            out[c] = [k(n(r[18])), k(sum(n(r[i]) for i in (2, 3, 5, 6, 8, 9, 12, 13, 15, 16))), k(n(r[4]) + n(r[7])), k(n(r[10]))]
    for r in t['data']:
        c = r[0].strip()
        if re.match(r'^[1-9]\d{3}$', c):
            out[c] = [k(n(r[23])), k(sum(n(r[i]) for i in (8, 9, 11, 12, 20, 21))), k(n(r[10])), k(n(r[13]))]
    return out


@step('法人資金泡泡圖（族群與產業）')
def flow():
    M = mkt_load()
    ds = sorted(M)[-45:]
    os.makedirs(IDIR, exist_ok=True)
    got, new, bad, t0 = {}, 0, 0, time.time()
    for d in reversed(ds):  # 由新到舊；一次抓不完下次接著補
        p = os.path.join(IDIR, d + '.json')
        if os.path.exists(p):
            got[d] = json.load(open(p, encoding='utf-8'))
            continue
        if bad >= 3 or time.time() - t0 > 900:
            continue
        try:
            x = inst_day(d)
            print('法人', d, len(x or {}), round(time.time() - t0), flush=True)
        except Exception as e:
            bad += 1
            print('法人', d, repr(e)[:200], round(time.time() - t0), flush=True)
            LOG['note'].append('法人買賣超 %s：%s' % (d, repr(e)[:100]))
            continue
        if x:
            got[d] = x
            new += 1
            with open(p, 'w', encoding='utf-8') as f:
                json.dump(x, f, separators=(',', ':'))
    for p in glob.glob(os.path.join(IDIR, '*.json')):
        if os.path.basename(p)[:-5] < ds[0]:
            os.remove(p)
    if ds[-1] not in got:
        ds = ds[:-1]  # 當天法人資料還沒公布
    miss = [d for d in ds if d not in got]
    if miss:
        raise RuntimeError('缺 %d 天法人資料：%s' % (len(miss), ','.join(miss[:5])))
    B, R, N = basic(), load('rot'), names()
    # 金額（億元）＝張 × 1000 × 當日收盤 ÷ 1 億；當天沒有收盤價就用前一次的
    px, amt = {}, []
    for d in ds:
        px.update({c: v for c, v in M[d].items() if v})
        amt.append({c: [x * px[c] / 1e5 for x in v] for c, v in got[d].items() if c in px})
    G = [{'n': g['n'], 'k': 'g', 'c': list(g['s'])} for g in R['groups']]
    by = {}
    for c in {c for a in amt for c in a}:
        ind = IND.get((B.get(c) or {}).get('ind'))
        if ind and ind != '生技醫療':
            by.setdefault(ind, []).append(c)
    G += [{'n': i, 'k': 'i', 'c': sorted(cs)} for i, cs in sorted(by.items()) if len(cs) >= 3]
    S = {}
    z = [0, 0, 0, 0]
    sm = lambda c, k, j: sum(a.get(c, z)[j] for a in amt[-k:])
    for g in G:
        g['v'] = [round(sum(a.get(c, z)[0] for c in g['c']), 2) for a in amt]
        g['t'] = [round(sum(a.get(c, z)[1] for c in g['c']), 1) for a in amt]
        g['m'] = len(g['c'])
        if g['k'] == 'i':  # 產業檔數多，只留近 5 日買超、賣超各前 6 名
            o = sorted(g['c'], key=lambda c: -sm(c, 5, 0))
            g['c'] = o if len(o) <= 12 else o[:6] + o[-6:]
        for c in g['c']:
            if c not in S:
                p0 = M[ds[-6]].get(c)
                S[c] = [(B.get(c) or {}).get('name') or N.get(c, ''), round(sm(c, 1, 0), 2), round(sm(c, 5, 0), 2), round(sm(c, 20, 0), 2),
                        round(sm(c, 5, 2), 2), round(sm(c, 5, 3), 2), round((px[c] / p0 - 1) * 100, 1) if p0 and c in px else None]
    allv = [round(sum(v[0] for v in a.values()), 1) for a in amt]
    # 上櫃權值股的外資買賣超（證交所那份只有上市）
    for d in ds[-10:]:
        x = load('d-' + d)
        if x and x.get('fiBy'):
            add = {c: got[d][c][2] for c in s50codes() if c not in x['fiBy'] and c in got[d]}
            if add:
                x['fiBy'].update(add)
                save('d-' + d, x)
    save('flow', {'upd': ds[-1], 'd': ds, 'g': G, 's': S, 'all': allv, 'src': '證交所、櫃買中心三大法人買賣超（股數×收盤價估算）'})
    LOG['note'].append('法人資金：%d 天（新抓 %d）、%d 個板塊，最新 %s' % (len(ds), new, len(G), ds[-1]))


# ---------------------------------------------------------------- 主程式

def main():
    os.makedirs(FEED, exist_ok=True)
    from_dashboard()
    twse_daily()
    intl()
    index_today()
    taifex()
    twvix()
    s50list()
    s50()
    w50()
    _R = load('rot') or {}
    _new = any(all(x is None for x in st.get('c', [])) for st in (_R.get('stk') or {}).values())  # 新加入的成分股
    if _new or _R.get('ran') == '' or (TODAY.weekday() <= 4 and (_R.get('ran', '') < TODAY.isoformat() + ' 14' or os.environ.get('FORCE_ROT'))):
        rot()
    if 10 <= TODAY.day <= 16:
        revenue()
    quarterly()
    insider_sell()
    buyback()
    if TODAY.day >= 10:
        insiders()
    tpex_ohlc()
    index_vol()
    sec_all()
    hot()
    mkt_backfill()
    etf_close()
    chips()
    rs_rating()
    flow()
    bk_weekly()
    klines()
    etf_klines()
    ksync()
    rs_history()
    rv_create()
    rv_repair()
    fq_fill()
    # 國安基金：沿用前一天的設定（人工判斷）
    days = recent_days(2)
    if len(days) == 2:
        a, b = load('d-' + days[0]), load('d-' + days[1])
        for k in ('fund', 'fundNote'):
            if k not in b and k in a:
                b[k] = a[k]
        save('d-' + days[1], b)
    save('_log', LOG)
    print(json.dumps(LOG, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
