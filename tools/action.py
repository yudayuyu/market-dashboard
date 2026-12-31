#!/usr/bin/env python3
"""首頁「每日行動卡」的資料 → data/feed/act.json。

規則與回測見 backtest/ 與報告；門檻集中在 RULE，改門檻只改這裡（網頁的文字也由這裡輸出）。
  過熱三燈：1 過熱（提醒）、2 費半裂痕（連續 5 天）、3 熱後轉弱
  恐慌分數：6 項各 1 分，3 分起分三批（20／30／50），各批要拉開間距：
    第 2 批＝比第 1 批低 10%，或隔 20 個交易日且止跌（站上 10 日線、站上月線家數回升 10 點）
    第 3 批＝第 2 批後再隔 20 個交易日，且站回季線 1%
  突破名單：首次突破一年高＋2 倍量，且同產業同一天至少 2 檔
當天的維持率與廣度要到晚上才公布；還沒有的項目不計分，列在 wait。
"""
import glob, json, os
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEED = os.path.join(ROOT, 'data', 'feed')
STK = os.path.join(ROOT, 'data', 'stk')
RULE = {'bias': 15, 'est': 170, 'r60': 12, 'sox': -10, 'soxback': -8, 'near': 5, 'run': 5, 'brk': 1,
        'pest': 140, 'p60': 10, 'p20': 10, 'nl': 20, 'dd': -15, 'ld': 100, 'panic': 3, 'up20': 10, 'm60': 1, 'deep': 10, 'gap': 20,
        'vol': 2, 'turn': 3e7, 'peer': 2}
SPAN = 520  # 往回看幾個交易日：批次紀錄約一年，再加一年高低點


def rd(*p):
    with open(os.path.join(*p), encoding='utf-8') as f:
        return json.load(f)


def avg(a, i, n):
    """a[i] 為止 n 日平均；資料不足回傳 None"""
    w = a[i - n + 1:i + 1] if i >= n - 1 else []
    return sum(w) / n if w and None not in w else None


# ---------------------------------------------------------------- 個股

def panel(days):
    """{代號: [(收盤, 量) 或 None]}，順序同 days；分割與減資已調整"""
    I, at = rd(STK, 'idx.json'), {d: i for i, d in enumerate(days)}
    P = defaultdict(lambda: [None] * len(days))

    def put(c, d, close, vol):
        if d in at:
            P[c][at[d]] = (close / 100, vol)
    cal = rd(STK, 'h', 'cal.json')
    if cal[-1] >= days[0]:
        for p in glob.glob(os.path.join(STK, 'h', '[1-9]*.json')):
            h, c = rd(p), os.path.basename(p)[:-5]
            gone, i, close = set(h['x']), h['s'], 0
            for k in range(h['n']):
                while i in gone:
                    i += 1
                close += h['c'][k]
                put(c, cal[i], close * h['f'], h['v'][k])
                i += 1
    for y in I['y']:
        cal = rd(STK, 'y', y, 'cal.json')
        if cal[-1] < days[0]:
            continue
        for p in glob.glob(os.path.join(STK, 'y', y, '[1-9]*.json')):
            for d, r in zip(cal, rd(p)):
                if r:
                    put(os.path.basename(p)[:-5], d, r[0], r[4])
    for m in I['m']:
        for p in glob.glob(os.path.join(STK, 'm', m, '*.json')):
            o = rd(p)
            for c, v in o['s'].items():
                for d, r in zip(o['d'], v):
                    if r:
                        put(c, d, r[0], r[4])
    for d in I['d']:
        for c, r in rd(STK, 'd', d + '.json')['s'].items():
            put(c, d, r[0], r[4])
    for c, a in I['adj'].items():
        for t, f in a:
            if c in P:
                P[c] = [(x[0] * f, x[1]) if x and d < t else x for d, x in zip(days, P[c])]
    return P


def stocks(days, meta, tail):
    """每天的跌停家數、創一年新低比例，以及突破名單"""
    n = len(days)
    ld, low, seen, hit = [0] * n, [0] * n, [0] * n, [[] for _ in range(n)]
    listed = [0] * n
    for c, row in panel(days).items():
        cl, vo, last, gap = [], [], None, 0
        for x in row:  # 停牌 3 天以內沿用前一天收盤
            gap = 0 if x else gap + 1
            last = x[0] if x else last if gap <= 3 else None
            cl.append(last)
            vo.append(x[1] if x else None)
        ind = (meta.get(c) or ['', 0, ''])[2]
        new = [False] * n
        for i in range(1, n):
            if row[i]:
                listed[i] += 1
                if row[i - 1] and row[i][0] / row[i - 1][0] - 1 <= -.095:
                    ld[i] += 1
            if i < n - tail - 21:
                continue
            if row[i]:
                w = [x[0] for x in row[max(0, i - 239):i + 1] if x]
                if len(w) >= 200:
                    seen[i] += 1
                    low[i] += row[i][0] <= min(w)
            w = [x for x in cl[max(0, i - 240):i] if x is not None]
            if cl[i] is None or i < 240 or len(w) < 200:
                continue
            new[i] = cl[i] > max(w)
            v20 = vo[i - 20:i]
            if not new[i] or any(new[i - 20:i]) or None in v20 or vo[i] is None or not sum(v20) or not ind or '生技' in ind:
                continue
            tw = [(a, b) for a, b in zip(cl[i - 19:i + 1], vo[i - 19:i + 1])]
            if None in [x for t in tw for x in t] or sum(a * b for a, b in tw) * 50 < RULE['turn']:
                continue
            vr = vo[i] / (sum(v20) / 20)
            if vr >= RULE['vol'] and cl[i - 1]:
                hit[i].append({'c': c, 'n': meta[c][0], 'ind': ind, 'p': round(cl[i], 2), 'ch': round((cl[i] / cl[i - 1] - 1) * 100, 1), 'vr': round(vr, 1)})
    out = []
    for h in hit:
        k = defaultdict(int)
        for x in h:
            k[x['ind']] += 1
        out.append(sorted((x for x in h if k[x['ind']] >= RULE['peer']), key=lambda x: (-k[x['ind']], x['ind'], -x['vr'])))
    return {d: {'ld': ld[i], 'nl': low[i] / seen[i] * 100 if seen[i] else None, 'list': out[i]} for i, d in enumerate(days) if listed[i] > 500}


# ---------------------------------------------------------------- 大盤

def sox_dd(days):
    """費半距 3 個月高點 %：台股當天看得到的是前一個美股交易日收盤"""
    c = rd(FEED, 'px-SOX.json')['closes']
    ks, j, v, out = sorted(c), -1, [], []
    for d in days:
        while j + 1 < len(ks) and ks[j + 1] < d:
            j += 1
        v.append(c[ks[j]] if j >= 0 else None)
        w = v[-63:]
        out.append((v[-1] / max(w) - 1) * 100 if len(w) == 63 and None not in w else None)
    return out


def build():
    L = rd(FEED, 'lead.json')
    D = {x['t']: x for x in rd(ROOT, 'data', 'data.json')['days']}
    days, tx = L['d'], L['tx']
    N, s0 = len(days), len(days) - SPAN
    tail = SPAN - 262
    S = stocks(days[s0:], rd(STK, 'meta.json')['s'], tail)
    sox = [None] * s0 + sox_dd(days[s0:])
    g = lambda i, k: (D.get(days[i]) or {}).get(k)
    R, rows = RULE, []
    for i in range(N - tail, N):
        t, m20, m60, m200 = tx[i], avg(tx, i, 20), avg(tx, i, 60), avg(tx, i, 200)
        st = S.get(days[i])
        ld5 = [S[d]['ld'] for d in days[i - 4:i + 1] if d in S]
        p20w = [x for x in (g(j, 'p20') for j in range(i - 9, i + 1)) if x is not None]
        x = {'d': days[i], 't': t, 'm20': m20, 'm60': m60, 'm10': avg(tx, i, 10), 'up': m20 > avg(tx, i - 5, 20),
             'bias': (t / m200 - 1) * 100, 'r60': (t / tx[i - 60] - 1) * 100, 'dd': (t / max(tx[i - 249:i + 1]) - 1) * 100,
             'est': g(i, 'est'), 'p20': g(i, 'p20'), 'p60': g(i, 'p60'), 'sox': sox[i],
             'nl': st['nl'] if st else None, 'ld': max(ld5) if st else None, 'list': st['list'] if st else None}
        x['p20up'] = x['p20'] - min(p20w) if x['p20'] is not None else None
        ok = lambda v, f: None if v is None else bool(f(v))
        x['heat'] = [ok(x['bias'], lambda v: v >= R['bias']), ok(x['est'], lambda v: v >= R['est']), ok(x['r60'], lambda v: v >= R['r60'])]
        x['pan'] = [ok(x['est'], lambda v: v < R['pest']), ok(x['p60'], lambda v: v < R['p60']), ok(x['p20'], lambda v: v < R['p20']),
                    ok(x['nl'], lambda v: v >= R['nl']), ok(x['dd'], lambda v: v <= R['dd']), ok(x['ld'], lambda v: v >= R['ld'])]
        x['hn'], x['pn'] = sum(map(bool, x['heat'])), sum(map(bool, x['pan']))
        rows.append(x)

    # 三燈與減碼狀態
    run, cut = 0, None
    for k, x in enumerate(rows):
        run = run + 1 if x['sox'] is not None and x['dd'] >= -R['near'] and x['sox'] <= R['sox'] else 0
        x['run'] = run
        x['L'] = [x['hn'] >= 2, run >= R['run'], x['t'] < x['m20'] * (1 - R['brk'] / 100) and any(y['hn'] >= 2 for y in rows[max(0, k - 19):k + 1])]
        if x['L'][1] or x['L'][2]:
            cut = cut or {'d': x['d'], 't': x['t'], 'by': 2 if x['L'][1] else 3}
        elif cut and x['t'] > x['m20'] and x['up'] and x['sox'] is not None and x['sox'] > R['soxback']:
            cut = None
        x['cut'] = cut

    # 恐慌事件與三批
    ev, last = None, -999
    for k, x in enumerate(rows):
        if x['pn'] >= R['panic']:
            if (ev is None or ev['b'][2] or k - ev['k'] > 250) and k - last > 40:
                ev = {'k': k, 'k2': k, 'b': [{'d': x['d'], 't': x['t']}, None, None], 'top': 0}  # k2：最近一批投入的那天
            last = k
            if ev:
                ev['top'] = max(ev['top'], x['pn'])
        if not ev or ev['k'] == k:
            continue
        if not ev['b'][1]:
            calm = x['t'] > x['m10'] and x['p20up'] is not None and x['p20up'] >= R['up20']
            if x['t'] <= ev['b'][0]['t'] * (1 - R['deep'] / 100) or k - ev['k'] >= R['gap'] and calm:
                ev['b'][1], ev['k2'] = {'d': x['d'], 't': x['t']}, k
        elif not ev['b'][2] and k - ev['k2'] >= R['gap'] and x['t'] > x['m60'] * (1 + R['m60'] / 100):
            ev['b'][2] = {'d': x['d'], 't': x['t']}
    x = rows[-1]
    if ev and (len(rows) - 1 - ev['k'] > 250 or ev['b'][2] and ev['b'][2]['d'] < rows[-20]['d']):
        ev = None

    f = lambda v, n=1: None if v is None else round(v, n)
    out = {'date': x['d'], 'taiex': x['t'], 'rule': R,
           'wait': [n for n, v in (('融資維持率', x['est']), ('站上均線家數', x['p60']), ('個股收盤', x['nl'])) if v is None],
           'lamps': x['L'], 'heat': [[f(x['bias']), x['heat'][0]], [f(x['est']), x['heat'][1]], [f(x['r60']), x['heat'][2]]],
           'sox': {'dd': f(x['sox']), 'run': x['run'], 'tdd': f(x['dd'])}, 'm20': f(x['m20'], 0), 'm60': f(x['m60'], 0), 'up': x['up'], 'cut': x['cut'],
           'panic': {'n': x['pn'], 'it': [[f(v), ok] for v, ok in zip((x['est'], x['p60'], x['p20'], x['nl'], x['dd'], x['ld']), x['pan'])]},
           'ev': {'b': ev['b'], 'top': ev['top'], 'n': len(rows) - 1 - ev['k2']} if ev else None,
           'p20up': f(x['p20up']), 'm10': f(x['m10'], 0),
           'list': [{'d': y['d'], 's': y['list']} for y in rows[-10:] if y['list'] is not None]}
    return out, rows


if __name__ == '__main__':
    out, rows = build()
    try:  # 市場強弱分數的建議姿態；算不出來時沿用上次的，不影響行動卡
        import posture
        out['ps'] = posture.update(rows)
    except Exception as e:
        print('posture', repr(e)[:200])
        try:
            out['ps'] = rd(FEED, 'act.json')['ps']
        except Exception:
            pass
    with open(os.path.join(FEED, 'act.json'), 'w', encoding='utf-8') as fp:
        json.dump(out, fp, ensure_ascii=False, separators=(',', ':'))
    print('act', out['date'], '三燈', out['lamps'], '恐慌', out['panic']['n'], '名單', [len(x['s']) for x in out['list']], '待公布', out['wait'])
