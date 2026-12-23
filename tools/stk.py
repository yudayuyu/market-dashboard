#!/usr/bin/env python3
"""「股票」分頁的資料（data/stk/）。原則：新增 K 棒只新增檔案，寫好的歷史檔不重寫。

  h/cal.json、h/<代號>.json   截止日（idx.cut）以前的日 K，每檔一份，寫好就不動
  y/<年>/<代號>.json          之後每滿一年收成一份（由 m/ 合併），寫好就不動
  m/<年月>/<00-39>.json       當年已結束的月份，每月 40 小份，寫好就不動
  d/<日期>.json               當月每個交易日一份（全市場），每天只新增這一份；月底過後收進 m/
  idx.json                    有哪些 年／月／日 檔、分割減資的調整倍數（讀取時換算，不改舊檔）
  meta.json                   名稱、市場、產業、股數、族群、題材（有變才寫）
  quote.json                  最新一天的報價、成交量、RS（每天一份小檔）

價格單位：分（元×100）的整數；量：張。每根＝[收, 開-收, 高-收, 低-收, 量, RS]。
h 檔用欄位分開存並取差值，f＝所有價格的最大公因數。

用法：stk.py fetch｜fill｜build｜themes｜daily
"""
import json, os, re, sys, time, math, zlib, glob, shutil, threading
from datetime import date, timedelta, datetime
from functools import reduce
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_feed as F

ROOT = os.path.join(F.ROOT, 'data', 'stk')
RAW = os.environ.get('STK_RAW', '/tmp/stkraw')
SH = 40
OKC = re.compile(r'^[1-9]\d{3}$')
shard = lambda c: '%02d' % (zlib.crc32(c.encode()) % SH)
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))


def rd(p, default=None):
    p = os.path.join(ROOT, p)
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else default


def wr(p, o):
    """內容沒變就不寫；回傳有沒有寫"""
    p = os.path.join(ROOT, p)
    t = dump(o)
    if os.path.exists(p) and open(p, encoding='utf-8').read() == t:
        return False
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p + '.tmp', 'w', encoding='utf-8').write(t)
    os.replace(p + '.tmp', p)
    return True


def taiex():
    L = json.load(open(os.path.join(F.FEED, 'lead.json'), encoding='utf-8'))
    return {d: v for d, v in zip(L['d'], L['tx']) if v}


# ---------------------------------------------------------------- 回補：抓原始資料

def http(url, tries=3):
    import urllib.request
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=F.UA), timeout=40) as r:
                return json.loads(r.read().decode('utf-8', 'replace'))
        except Exception as e:
            err = e
            if getattr(e, 'code', 0) == 404:
                break
            time.sleep(4 + 15 * k)
    raise err


def day_of(t):
    return datetime.fromtimestamp(t + 28800, F.timezone.utc).date().isoformat()


def raw_yahoo(c, otc):
    for suf in (('.TWO', '.TW') if otc else ('.TW', '.TWO')):
        try:
            r = http('https://query1.finance.yahoo.com/v8/finance/chart/%s%s?range=10y&interval=1d&includePrePost=false' % (c, suf))['chart']['result'][0]
        except Exception:
            continue
        q = r['indicators']['quote'][0]
        out = {}
        for i, t in enumerate(r.get('timestamp') or []):
            v = [q[k][i] for k in ('open', 'high', 'low', 'close', 'volume')]
            if None not in v and v[3] > 0 and v[4] > 0:
                out[day_of(t)] = [round(x, 4) for x in v[:4]] + [v[4] / 1000]
        if len(out) > 5:
            return out
    return {}


def raw_cnyes(c, otc):
    now = int(time.time())
    d = http('https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=D&symbol=TWS:%s:STOCK&from=%d&to=%d' % (c, now, now - 11 * 365 * 86400)).get('data') or {}
    out = {}
    for t, o, h, l, cl, v in zip(*(d.get(k) or [] for k in 'tohlcv')):
        if None not in (o, h, l, cl) and cl > 0:
            out[day_of(t)] = [o, h, l, cl, v or 0]
    return out


def fetch():
    B = F.basic()
    CL = json.load(open(os.path.join(F.FEED, '_closes.json'), encoding='utf-8'))['c']
    codes = sorted({c for c in list(B) + list(CL) if OKC.match(c)})
    print('共', len(codes), '檔', flush=True)
    t0 = time.time()

    def work(nm, fn, gap):
        os.makedirs(os.path.join(RAW, nm), exist_ok=True)
        ok = bad = row = 0
        for i, c in enumerate(codes):
            p = os.path.join(RAW, nm, c + '.json')
            if os.path.exists(p):
                continue
            t = time.time()
            try:
                r = fn(c, (B.get(c) or {}).get('otc'))
                json.dump(r, open(p, 'w'))
                ok += bool(r)
                row = 0 if r else row + 1
            except Exception as e:
                bad += 1
                row += 1
                if bad < 20:
                    print(nm, c, repr(e)[:120], flush=True)
            if row >= 25:  # 可能被限速
                print(nm, '連續失敗，休息 90 秒', flush=True)
                time.sleep(90)
                row = 0
            if i % 200 == 0:
                print(nm, i, 'ok', ok, 'bad', bad, round(time.time() - t0), 's', flush=True)
            time.sleep(max(0, gap - (time.time() - t)))
        print(nm, '完成 ok', ok, 'bad', bad, round(time.time() - t0), 's', flush=True)
    T = [threading.Thread(target=work, args=a) for a in (('y', raw_yahoo, .7), ('k', raw_cnyes, .6))]
    [t.start() for t in T]
    [t.join() for t in T]


def events(a, b):
    """官方減資、面額變更（分割）恢復買賣：[(日期, 代號, 倍數＝參考價÷停止買賣前收盤)]"""
    out = {}
    q = lambda d: d.replace('-', '')
    z = lambda d: d.replace('-', '%2F')
    for u in ('https://www.twse.com.tw/rwd/zh/reducation/TWTAUU?startDate=%s&endDate=%s&response=json' % (q(a), q(b)),
              'https://www.twse.com.tw/rwd/zh/change/TWTB8U?startDate=%s&endDate=%s&response=json' % (q(a), q(b)),
              'https://www.tpex.org.tw/www/zh-tw/bulletin/revivt?startDate=%s&endDate=%s&response=json' % (z(a), z(b)),
              'https://www.tpex.org.tw/www/zh-tw/bulletin/pvChgRslt?startDate=%s&endDate=%s&response=json' % (z(a), z(b))):
        j = F.get(u, tries=3, gap=3)
        for r in (j.get('tables') or [j])[0].get('data') or []:
            n = re.sub(r'\D', '', str(r[0]))
            p0, p1 = F.num(r[3]), F.num(r[4])
            c = str(r[1]).strip()
            if len(n) == 7 and p0 and p1 and OKC.match(c):
                out[('%d-%s-%s' % (int(n[:3]) + 1911, n[3:5], n[5:]), c)] = p1 / p0
    return sorted((d, c, round(f, 6)) for (d, c), f in out.items())


def fill():
    """Yahoo 缺漏的日子改用官方每日收盤補（連同前一個交易日，用來換算倍數）；並抓官方減資、分割事件"""
    import bisect
    os.makedirs(os.path.join(RAW, 'x'), exist_ok=True)
    json.dump(events('2016-12-01', F.TODAY.isoformat()), open(os.path.join(RAW, 'ev.json'), 'w'))
    days = sorted(d for d in taiex() if '2016-12-20' <= d)
    ix = {d: i for i, d in enumerate(days)}
    miss = {}
    for p in glob.glob(os.path.join(RAW, 'y', '*.json')):
        c = os.path.basename(p)
        k = set(json.load(open(p))) | set(json.load(open(os.path.join(RAW, 'k', c))) if os.path.exists(os.path.join(RAW, 'k', c)) else {})
        k = sorted(ix[d] for d in k if d in ix)
        s = set(k)
        if not k:
            continue
        for i in range(k[0] + 20, k[-1]):
            if i not in s and bisect.bisect(k, i) - bisect.bisect(k, i - 120) > 95:
                miss[days[i]] = miss.get(days[i], 0) + 1
    need = {d for d, n in miss.items() if n > 15} | {d for d in days if '2020-03-25' <= d <= '2020-08-10'}
    need |= {days[ix[d] - 1] for d in need if ix[d]}
    print('官方補日', len(need), flush=True)
    for d in sorted(need):
        p = os.path.join(RAW, 'x', d + '.json')
        if os.path.exists(p):
            continue
        try:
            x = market(d, True)
            if x:
                json.dump(x[0], open(p, 'w'))
        except Exception as e:
            print('官方', d, repr(e)[:100], flush=True)


# ---------------------------------------------------------------- 回補：合成與寫檔

def merge(Y, K, cal):
    """近 5 年用鉅亨原始價 × 調整倍數（由 Yahoo 還原價推出分割、減資、配股），更早用 Yahoo。回傳 {日期: [o,h,l,c,v]}"""
    Y = {d: v for d, v in Y.items() if d in cal}
    K = {d: v for d, v in K.items() if d in cal and v[4] > 0}
    if not K:
        return Y, 0
    ks = sorted(K)
    cm = [d for d in ks if d in Y]
    seg = []  # [(起始日, 倍數)]
    if len(cm) >= 3:
        rt = [Y[d][3] / K[d][3] for d in cm]
        tol = [max(.006, .016 / K[d][3]) for d in cm]
        cur, st = [rt[0]], cm[0]
        for i in range(1, len(cm)):
            m = sorted(cur)[len(cur) // 2]
            nx = rt[i:i + 3]
            if len(nx) == 3 and all(abs(x / m - 1) > tol[i] for x in nx) and max(nx) / min(nx) - 1 < 2 * tol[i]:
                seg.append((st, m))
                cur, st = [], cm[i]
            cur.append(rt[i])
            cur = cur[-61:]
        seg.append((st, sorted(cur)[len(cur) // 2]))
        ci = {d: i for i, d in enumerate(cm)}
        q = seg[:1]
        for i, (d, r) in enumerate(seg[1:], 1):  # 短暫跳掉又回來的不算調整
            nx = seg[i + 1] if i + 1 < len(seg) else None
            if nx and ci[nx[0]] - ci[d] < 12 and abs(nx[1] / q[-1][1] - 1) < .03:
                continue
            if abs(r / q[-1][1] - 1) > .003:
                q.append((d, r))
        seg = q
    last = seg[-1][1] if seg else 1
    seg = [(d, r / last) for d, r in seg]
    out = {}
    j = 0
    for d in ks:
        while j + 1 < len(seg) and d >= seg[j + 1][0]:
            j += 1
        r = seg[j][1] if seg else 1
        if abs(r - 1) < .004:
            r = 1
        o, h, l, c, v = K[d]
        out[d] = [o * r, h * r, l * r, c * r, v / r]
    for d, v in Y.items():
        if d < ks[0]:
            out[d] = [x / last for x in v[:4]] + [v[4] * last]
    return out, len(seg) - 1


def patch(r, c, X, EV):
    """補官方收盤、剔除錯價、套用官方減資與分割"""
    k = sorted(r)
    add = {}
    for d, x in X.items():
        if d in r or c not in x or not k or d < k[0]:
            continue
        near = [e for e in X if e in r and c in X[e]]
        if near:
            e = min(near, key=lambda e: (abs((date.fromisoformat(e) - date.fromisoformat(d)).days), e > d))
            f = r[e][3] / X[e][c][3]
            f = 1 if abs(f - 1) < .004 else f
            o, h, l, cl, v = x[c]
            add[d] = [o * f, h * f, l * f, cl * f, v / f]
    r.update(add)
    k = sorted(r)
    n = len(r)
    for a, b, e in zip(k, k[1:], k[2:]):
        if a in r and r[e][3] and r[a][3] and .8 < r[e][3] / r[a][3] < 1.25 and not .6 < r[b][3] / r[a][3] < 1.65:
            del r[b]
    k = sorted(r)
    while len(k) > 1 and r[k[-1]][3] / r[k[-2]][3] < .05:
        del r[k.pop()]
    bad = n - len(r)
    m = 0
    for t, f in EV:
        if abs(math.log(f)) < .06:
            continue
        a, b = [d for d in k if d < t], [d for d in k if d >= t]
        if not a or not b or (date.fromisoformat(b[0]) - date.fromisoformat(t)).days > 10:
            continue
        x = r[b[0]][0] / r[a[-1]][3]
        if abs(math.log(x / f)) < abs(math.log(x)):
            m += 1
            for d in a:
                o, h, l, cl, v = r[d]
                r[d] = [o * f, h * f, l * f, cl * f, v / f]
    return len(add), bad, m


def cents(v):
    o, h, l, c = (round(x * 100) for x in v[:4])
    return [c, o - c, max(h, o, c) - c, min(l, o, c) - c, max(1, round(v[4]))]


def rate(closes, days, TX, i):
    """{代號: (綜合, RS5, RS20, RS60)}；closes＝{代號: {日期: 收盤}}"""
    if i < 60 or not TX.get(days[i]):
        return {}
    t, L = days[i], [(n, days[i - n]) for n in (5, 20, 60)]
    if any(not TX.get(d) for _, d in L):
        return {}
    k = [TX[d] / TX[t] for _, d in L]
    out = {}
    for c, m in closes.items():
        a = m.get(t)
        if not a:
            continue
        p = [m.get(d) for _, d in L]
        if all(p):
            r = [(a / x * q - 1) * 100 for x, q in zip(p, k)]
            out[c] = (r[0] * .2 + r[1] * .5 + r[2] * .3, *r)
    return out


def build():
    TX = taiex()
    B = F.basic()
    CL = json.load(open(os.path.join(F.FEED, '_closes.json'), encoding='utf-8'))
    end = max(TX)
    days = sorted(d for d in TX if d >= '2016-01-01')
    ds = set(days)
    CUT = '%d-12-31' % (int(end[:4]) - 1)
    D, nadj, jump, pt = {}, 0, [], [0, 0, 0]
    X = {os.path.basename(p)[:-5]: json.load(open(p)) for p in glob.glob(os.path.join(RAW, 'x', '*.json'))}
    EV = {}
    for d, c, f in json.load(open(os.path.join(RAW, 'ev.json'))):
        EV.setdefault(c, []).append((d, f))
    for p in sorted(glob.glob(os.path.join(RAW, 'k', '*.json')) + glob.glob(os.path.join(RAW, 'y', '*.json'))):
        c = os.path.basename(p)[:-5]
        if c in D:
            continue
        g = lambda k: json.load(open(os.path.join(RAW, k, c + '.json'))) if os.path.exists(os.path.join(RAW, k, c + '.json')) else {}
        r, n = merge(g('y'), g('k'), ds)
        nadj += n
        if len(r) < 1:
            continue
        pt = [a + b for a, b in zip(pt, patch(r, c, X, EV.get(c, [])))]
        r = dict(sorted((d, cents(v)) for d, v in r.items()))
        r = {d: v for d, v in r.items() if v[0] > 0 and v[0] + v[3] > 0}
        k = list(r)
        for a, b in zip(k[5:], k[6:]):
            q = r[b][0] / r[a][0]
            if not .88 < q < 1.12 and r[b][0] > 300:
                jump.append((c, b, round(q, 2)))
        D[c] = r
    first = min(min(r) for r in D.values() if r)
    days = [d for d in days if d >= first]
    print('合成', len(D), '檔，', days[0], '～', days[-1], len(days), '天；調整', nadj, '次；補官方收盤', pt[0], '根、剔除錯價', pt[1], '根、官方減資分割', pt[2], '次；剩餘跳動', len(jump), jump[:40], flush=True)
    C = {c: {d: v[0] for d, v in r.items()} for c, r in D.items()}
    t0 = time.time()
    for i, t in enumerate(days):
        sc = rate(C, days, TX, i)
        if len(sc) > 300:
            for c, v in F.pct_rank({c: v[0] for c, v in sc.items()}).items():
                D[c][t].append(v)
    print('RS', round(time.time() - t0), 's', flush=True)
    for x in ('h', 'm', 'd', 'y'):
        shutil.rmtree(os.path.join(ROOT, x), ignore_errors=True)
    cal = [d for d in days if d <= CUT]
    ix = {d: i for i, d in enumerate(cal)}
    wr('h/cal.json', cal)
    nh = 0
    for c, r in D.items():
        k = [d for d in r if d <= CUT]
        if not k:
            continue
        f = reduce(math.gcd, (abs(x) for d in k for x in r[d][:4])) or 1
        s, e = ix[k[0]], ix[k[-1]]
        have = {ix[d] for d in k}
        o = {'f': f, 's': s, 'x': [i for i in range(s, e + 1) if i not in have], 'n': len(k)}
        pc = 0
        cc = []
        for d in k:
            v = r[d][0] // f
            cc.append(v - pc)
            pc = v
        o['c'] = cc
        for j, nm in ((1, 'o'), (2, 'h'), (3, 'l')):
            o[nm] = [r[d][j] // f for d in k]
        o['v'] = [r[d][4] for d in k]
        o['r'] = [r[d][5] if len(r[d]) > 5 else 0 for d in k]
        wr('h/%s.json' % c, o)
        nh += 1
    rec = [d for d in days if d > CUT]
    months = sorted({d[:7] for d in rec})
    for m in months[:-1]:
        put_month(m, {d: {c: r[d] for c, r in D.items() if d in r} for d in rec if d[:7] == m})
    dd = [d for d in rec if d[:7] == months[-1]]
    for d in dd:
        wr('d/%s.json' % d, {'d': d, 'tx': TX[d], 's': {c: r[d] for c, r in D.items() if d in r}})
    wr('idx.json', {'cut': CUT, 'sh': SH, 'y': [], 'm': months[:-1], 'd': dd, 'adj': {}, 'base': days[-1], 'h': nh, 'rev': F.TODAY.isoformat()})
    if not rd('meta.json'):
        themes()
    meta()
    quote()
    print('h', nh, '檔', sum(os.path.getsize(p) for p in glob.glob(ROOT + '/h/*')) // 1024, 'KB；m', months[:-1], sum(os.path.getsize(p) for p in glob.glob(ROOT + '/m/*/*')) // 1024, 'KB；d', len(dd), sum(os.path.getsize(p) for p in glob.glob(ROOT + '/d/*')) // 1024, 'KB')


def put_month(m, by):
    """by＝{日期: {代號: 根}} → m/<年月>/<分片>.json"""
    ds = sorted(by)
    P = {}
    for c in sorted({c for v in by.values() for c in v}):
        P.setdefault(shard(c), {})[c] = [by[d].get(c, 0) for d in ds]
    for i in range(SH):
        k = '%02d' % i
        wr('m/%s/%s.json' % (m, k), {'d': ds, 's': P.get(k, {})})


# ---------------------------------------------------------------- 題材、基本資料、報價

ICBASE = 'https://ic.tpex.org.tw/'


def themes():
    """櫃買中心產業價值鏈：每條鏈＝題材，鏈內各段＝細項"""
    g = lambda u: F.get(ICBASE + u, raw=True, tries=3, gap=1).decode('utf-8', 'replace')
    h = g('introduce.php?ic=D000')
    op = re.findall(r"<option value='(\w{4})'\s*(?:selected)?[^>]*>([^<]+)</option>", h)
    op = list(dict.fromkeys(op))
    out = []
    for ic, nm in op:
        try:
            h = g('introduce.php?ic=' + ic)
        except Exception as e:
            print('題材', ic, repr(e)[:80])
            continue
        lab = {k: re.sub(r'<[^>]+>|\s', '', v) for k, v in re.findall(r'id="ic_link_(\w+)"[^>]*>(.*?)</div>', h, re.S)}
        sub = []
        parts = re.split(r'<div id="companyList_(\w+)" title="([^"]*)"', h)
        for i in range(1, len(parts) - 2, 3):
            cs = list(dict.fromkeys(re.findall(r'stk_code=([1-9]\d{3})"', parts[i + 2])))
            if cs:
                sub.append([re.sub(r'<[^>]+>|\s', '', parts[i + 1]) or lab.get(parts[i], parts[i]), cs])
        if sub:
            out.append([nm.strip(), sub])
    n = len({c for _, s in out for _, cs in s for c in cs})
    print('題材', len(out), '條鏈', sum(len(s) for _, s in out), '個細項', n, '檔', [x[0] for x in out])
    if len(out) < 30 or n < 1000:
        raise RuntimeError('題材資料不完整，沿用舊檔')
    wr('themes.json', {'src': '櫃買中心產業價值鏈資訊平台', 't': out})


def meta():
    B = F.basic()
    I = rd('idx.json')
    now = set()
    for d in I['d'][-5:]:
        now |= set(rd('d/%s.json' % d)['s'])
    if len(now) < 1500:  # 月初剛收檔時，用上個月補
        now |= {c for k in range(SH) for c in rd('m/%s/%02d.json' % (I['m'][-1], k))['s']}
    old = (rd('meta.json') or {}).get('s') or {}
    R = json.load(open(os.path.join(F.FEED, 'rot.json'), encoding='utf-8'))
    s = {}
    for c in sorted(now):
        b = B.get(c)
        if b and b.get('name'):
            s[c] = [b['name'], 1 if b['otc'] else 0, F.IND.get(b['ind'], '其他'), round((b.get('sh') or 0) / 1e4)]  # 股數：萬股
        elif c in old:
            s[c] = old[c]
    ok = set(s)
    G = [[g['n'], [c for c in g['s'] if c in ok]] for g in R['groups']]
    T = [[n, [[a, [c for c in cs if c in ok]] for a, cs in sub if any(c in ok for c in cs)]] for n, sub in (rd('themes.json') or {}).get('t', [])]
    print('meta', len(s), '檔', '已更新' if wr('meta.json', {'s': s, 'g': G, 't': T}) else '沒變')


def recent():
    """近一年收盤（元×100，已套用調整倍數）：({代號:{日期:收盤}}, 日期清單, 加權)"""
    I = rd('idx.json')
    C, days, tx = {}, [], taiex()
    for m in I['m'][-13:]:
        for k in range(SH):
            o = rd('m/%s/%02d.json' % (m, k))
            if not k:
                days += o['d']
            for c, v in o['s'].items():
                e = C.setdefault(c, {})
                for d, r in zip(o['d'], v):
                    if r:
                        e[d] = r[0]
    for d in I['d']:
        o = rd('d/%s.json' % d)
        days.append(d)
        if o.get('tx'):
            tx.setdefault(d, o['tx'])
        for c, r in o['s'].items():
            C.setdefault(c, {})[d] = r[0]
    for c, a in I['adj'].items():
        for t, f in a:
            if c in C:
                C[c] = {d: v * f if d < t else v for d, v in C[c].items()}
    return C, days, tx


def quote(R=None):
    C, days, tx = R or recent()
    t = days[-1]
    o = rd('d/%s.json' % t)['s']
    sw = rate(C, days, tx, len(days) - 1)
    q = {}
    for c, r in o.items():
        e = C[c]
        k = [d for d in days if d < t and d in e]
        p = e[k[-1]] if k else None
        hi = max(e.values())
        w = sw.get(c)
        q[c] = [r[0] / 100, round((e[t] / p - 1) * 100, 2) if p else None, r[4], round(r[0] * r[4] / 1e7, 2), r[5] if len(r) > 5 else None,
                *([round(x, 1) for x in w[1:]] if w else [None] * 3), round((e[t] / hi - 1) * 100, 1)]
    wr('quote.json', {'d': t, 'k': ['收盤', '漲跌%', '量（張）', '額（億）', 'RS', 'RS5', 'RS20', 'RS60', '距一年高%'], 's': q})
    print('quote', t, len(q))


# ---------------------------------------------------------------- 每天：新增一份當日檔

def market(t, raw=False):
    """證交所＋櫃買某交易日全部股票：({代號: 根}, 加權收盤)；資料不齊回傳 None"""
    j = F.twse_all(t)
    if not j:
        return None
    y, m, d = t.split('-')
    k = F.get('https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=%s%%2F%s%%2F%s&type=EW&response=json' % (y, m, d))
    if str(k.get('date')) != t.replace('-', ''):
        return None
    A, P = F.table(j, '每日收盤行情'), F.table(k, '每日收盤行情') or k['tables'][0]
    fa, fp = [x.strip() for x in A['fields']], [x.strip() for x in P['fields']]
    ia = [fa.index(x) for x in ('開盤價', '最高價', '最低價', '收盤價', '成交股數')]
    ip = [fp.index(x) for x in ('開盤', '最高', '最低', '收盤', '成交股數')]
    out = {}
    for T, ix in ((A, ia), (P, ip)):
        for r in T['data']:
            c = str(r[0]).strip()
            if not OKC.match(c):
                continue
            v = [F.num(r[i]) for i in ix]
            if None in v or v[3] <= 0 or not v[4]:
                continue
            out[c] = v[:4] + [v[4] / 1000] if raw else cents(v[:4] + [v[4] / 1000])
    tx = None
    for tb in j.get('tables', []):
        if '價格指數' in (tb.get('title') or ''):
            for r in tb.get('data') or []:
                if str(r[0]).strip() == '發行量加權股價指數':
                    tx = F.num(r[1])
    if len(out) < (1300 if raw else 1600) or not tx:
        raise RuntimeError('%s 只有 %d 檔、加權 %s' % (t, len(out), tx))
    return out, tx


def close_month(I):
    """已結束的月份：當日檔收成 40 小份"""
    cur = I['d'][-1][:7]
    for m in sorted({d[:7] for d in I['d'] if d[:7] < cur}):
        ds = [d for d in I['d'] if d[:7] == m]
        put_month(m, {d: rd('d/%s.json' % d)['s'] for d in ds})
        I['m'].append(m)
        I['d'] = [d for d in I['d'] if d[:7] != m]
        for d in ds:
            os.remove(os.path.join(ROOT, 'd', d + '.json'))
        print('月份收檔', m)


def close_year(I):
    """月檔超過 18 個月時，把最早的一整年收成每檔一份"""
    if len(I['m']) <= 18:
        return
    y = I['m'][0][:4]
    ms = [m for m in I['m'] if m[:4] == y]
    for k in range(SH):
        P = {}
        cal = []
        for m in ms:
            o = rd('m/%s/%02d.json' % (m, k))
            for c in set(P) | set(o['s']):
                P.setdefault(c, [0] * len(cal))
                P[c] += o['s'].get(c, [0] * len(o['d']))
            cal += o['d']
        for c, v in P.items():
            wr('y/%s/%s.json' % (y, c), v)
        if not k:
            wr('y/%s/cal.json' % y, cal)
    for m in ms:
        shutil.rmtree(os.path.join(ROOT, 'm', m))
    I['m'] = [m for m in I['m'] if m[:4] != y]
    I['y'].append(y)
    print('年度收檔', y)


def splits(I):
    """官方減資、分割：恢復買賣日已經有 K 棒的，把倍數記在 idx.adj（舊檔不動）"""
    if not I['d']:
        return 0
    n = 0
    for t, c, f in events((F.TODAY - timedelta(days=25)).isoformat(), F.TODAY.isoformat()):
        if I.get('base', '') < t <= I['d'][-1] and not any(a[0] == t for a in I['adj'].get(c, [])):
            I['adj'].setdefault(c, []).append([t, f])
            n += 1
            print('調整倍數', c, t, f)
    return n


def daily():
    I = rd('idx.json')
    last = (I['d'] or [max(max(rd('m/%s/00.json' % I['m'][-1])['d']), '')])[-1]
    d = date.fromisoformat(last) + timedelta(days=1)
    n = 0
    while d <= F.TODAY:
        t = d.isoformat()
        d += timedelta(days=1)
        if date.fromisoformat(t).weekday() > 4 or (t == F.TODAY.isoformat() and F.NOW.hour < 15):
            continue
        x = market(t)
        if not x:
            print(t, '休市或還沒公布')
            continue
        new, tx = x
        I['d'].append(t)
        try:
            n += splits(I)
        except Exception as e:
            print('減資分割讀取失敗，下次再補', repr(e)[:120])
        I['d'].pop()
        wr('idx.json', I)
        C, days, TX = recent()
        days.append(t)
        TX[t] = tx
        for c, r in new.items():
            C.setdefault(c, {})[t] = r[0]
        sc = rate(C, days, TX, len(days) - 1)
        for c, v in F.pct_rank({c: v[0] for c, v in sc.items()}).items():
            new[c].append(v)
        wr('d/%s.json' % t, {'d': t, 'tx': tx, 's': new})
        I['d'].append(t)
        n += 1
        print('新增', t, len(new), '檔，RS', len(sc))
    if n:
        close_month(I)
        close_year(I)
    else:
        try:
            n += splits(I)
        except Exception as e:
            print('減資分割讀取失敗，下次再補', repr(e)[:120])
    wr('idx.json', I)
    if F.TODAY.day <= 7 and F.TODAY.weekday() == 0:
        try:
            themes()
        except Exception as e:
            print('題材更新失敗，沿用舊檔', repr(e)[:120])
    meta()
    if n:
        quote()


if __name__ == '__main__':
    for a in sys.argv[1:]:
        {'fetch': fetch, 'fill': fill, 'build': build, 'themes': themes, 'daily': daily, 'meta': meta, 'quote': quote}[a]()
