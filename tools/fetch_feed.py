#!/usr/bin/env python3
"""非常態市場觀察：每日自動更新 data/feed/*.json。

每一段各自獨立，某段失敗只記錄在 data/feed/_log.json，不影響其他段。
需要人工判斷的資料（國安基金、觀察類股、庫藏股、董監持股、護城河說明）不在這裡處理，沿用既有內容。
"""
import json, os, re, sys, time, math, glob, traceback, urllib.request, urllib.parse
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
    # 只用維持率與廣度都已算出的日子（下午那次執行時，當天融資資料還沒公布）
    days = [r for r in gh() if r.get('est') is not None and r.get('p60') is not None]
    recent = days[-15:]
    # 每日文件
    for r in recent:
        t = r['t']
        d = load('d-' + t, {'date': t})
        d.update({'date': t, 'taiex': r['c'], 'otc': r['bc'], 'maint': r.get('est'), 'mcnt': r.get('cnt'), 'mtot': r.get('tot'),
                  'maintSrc': 'yudayuyu.github.io/market-dashboard（上市櫃合併，官方融資金額）'})
        d.pop('maintGhMiss', None)
        d.setdefault('at', 'GitHub 自動')
        save('d-' + t, d)
    # 廣度
    b = load('breadth', {'d': [], 'p20': [], 'p60': [], 'up': [], 'dn': [], 'src': 'yudayuyu.github.io/market-dashboard'})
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
                   'b600': r.get('b600'), 'b1000': r.get('b1000'), 'p20': r.get('p20'), 'p60': r.get('p60'), 'src': 'yudayuyu.github.io/market-dashboard data.json'})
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
        for k in ('closes', 'ohlc'):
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
            for ln in links[:2]:
                url = ln if ln.startswith('http') else 'https://www.taifex.com.tw' + ('' if ln.startswith('/') else '/') + ln
                txt = get(url, raw=True).decode('big5', 'replace')
                for line in txt.splitlines():
                    c = re.split(r'[\s,]+', line.strip())
                    if len(c) >= 2:
                        ds = re.sub(r'\D', '', c[0])
                        if len(ds) == 8 and ds.startswith('20'):
                            nums = [num(x) for x in c[1:] if num(x) is not None]
                            if nums:
                                vals['%s-%s-%s' % (ds[:4], ds[4:6], ds[6:])] = nums[-1]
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
    n = 0
    for t in recent_days(10):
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
    R['ran'] = TODAY.isoformat()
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


@step('季報三率（證交所公開資料）')
def quarterly():
    rows = get('https://openapi.twse.com.tw/v1/opendata/t187ap17_L')
    for r in rows:
        code = str(r.get('公司代號', '')).strip()
        f = load('f-' + code)
        if f is None:
            continue
        y = str(r.get('年度', '')).strip()
        q = str(r.get('季別', '')).strip()
        if not y or not q:
            continue
        qq = '%dQ%s' % (int(y) + 1911 if int(y) < 1911 else int(y), q)
        gm = num(r.get('毛利率(%)(營業毛利)/(營業收入)'))
        om = num(r.get('營業利益率(%)(營業利益)/(營業收入)'))
        nm = num(r.get('稅後純益率(%)(稅後純益)/(營業收入)'))
        if (f.get('q') or '') < qq:
            f.update({'q': qq, 'gm': gm, 'om': om, 'nm': nm})
            save('f-' + code, f)


# ---------------------------------------------------------------- 主程式

def main():
    os.makedirs(FEED, exist_ok=True)
    from_dashboard()
    twse_daily()
    intl()
    taifex()
    twvix()
    s50()
    w50()
    if TODAY.weekday() <= 4 and ((load('rot') or {}).get('ran') != TODAY.isoformat() or os.environ.get('FORCE_ROT')):
        rot()
    if 10 <= TODAY.day <= 16:
        revenue()
    if TODAY.month in (3, 5, 8, 11) and TODAY.day >= 14:
        quarterly()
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
