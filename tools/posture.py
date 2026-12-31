#!/usr/bin/env python3
"""市場強弱分數的歷史與建議姿態 → act.json 的 ps（由 tools/action.py 呼叫）。

分數每天用網頁 riskCalc 的同一套權重重算 9 項（少「觀察類股」，沒有長歷史），存在 data/feed/_posture.json，2019 年起。
姿態規則（回測見 research/score-posture/）；網頁 src/app.html 的 postureStep／postureK 是同一套，改這裡要一起改：
  級別 0～3＝0／30／50／70 分起，超過界線 BUF 分才換級
  方向：到過 LOW 分以下＝由低往上，到過 70 分以上＝由高往下
  標籤 k：0 留現金、1 保守、2 警戒（由高往下）、3 回溫（由低往上）、4 積極、5 過熱（行動卡燈 1 亮）；行動卡減碼中，50 分以上一律是 2 警戒
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEED = os.path.join(ROOT, 'data', 'feed')
FILE = os.path.join(FEED, '_posture.json')
CUTS, BUF, LOW = [0, 30, 50, 70, 101], 3, 45
REDO, YEARS = 20, 740  # 每次重算最近幾天（維持率晚上才公布）；給網頁幾天歷史


def rd(n):
    with open(os.path.join(FEED, n + '.json'), encoding='utf-8') as f:
        return json.load(f)


def step(st, v):
    """前一天的 (級別, 由低往上?) ＋今天分數 → 今天的狀態"""
    n = sum(v >= c for c in CUTS[1:4])
    if st is None:
        return n, v < 50
    b, up = st
    if v <= LOW:
        up = True
    elif v >= 70:
        up = False
    if n > b and v >= CUTS[b + 1] + BUF or n < b and v < CUTS[b] - BUF:
        b = n
    return b, up


def kind(st, hot, cut):
    b, up = st
    return b if b < 2 else 2 if cut else (3 if up else 2) if b == 2 else 5 if hot else 4


def scores(rows):
    """rows：action.build() 的每日資料 → {日期: 分數}"""
    L, B, C = rd('lead'), rd('b50'), rd('chips')
    ix = {d: i for i, d in enumerate(L['d'])}
    b50 = {d: (1 - a / n) * 100 for d, a, n in zip(B['dm'], B['ab240'], B['n240']) if n}
    streak, r = {}, 0
    for d, v in zip(C['d'], C['fi']):
        if v is not None:
            s = 1 if v > 0 else -1
            r = r + s if r * s > 0 else s
            streak[d] = r
    us = {k: rd('px-' + k)['closes'] for k in ('SOX', 'IXIC', 'SPX', 'DJI', 'VIX')}

    def before(k, d):  # 台股當天看得到的是前一個美股交易日
        return [us[k][x] for x in sorted(us[k]) if x < d and us[k][x] is not None]
    ma = lambda a, i, n: sum(a[i - n + 1:i + 1]) / n
    out, est = {}, None
    for x in rows:
        i, tx, tp = ix[x['d']], L['tx'], L['tp']
        t, m = tx[i], ma(tx, i, 200)
        p = (t / m - 1) * 100

        def dr(n):
            c = ma(tx, i, n) / ma(tx, i - 5, n) - 1
            return 1 if c > .001 else -1 if c < -.001 else 0
        S, M, G = dr(10), dr(50), dr(200)
        z = (0 if G == -1 and p <= -10 and S != 1 and M != 1 else 4 if G == M == S == 1 and p >= 10 else 1 if G == -1 or p < -3
             else 3 if G == 1 and p > 3 else 3 if p >= 10 else 1 if p <= -10 else 2)
        P = {k: before(k, x['d']) for k in us}
        avg = lambda a, n: sum(a[-n:]) / n if len(a) >= n else None
        lo = lambda k, n: avg(P[k], n) is not None and P[k][-1] < avg(P[k], n)
        ix4 = ('SOX', 'IXIC', 'SPX', 'DJI')
        q, y = sum(lo(k, 60) for k in ix4), sum(lo(k, 240) for k in ix4)
        off = lambda k: (P[k][-1] / max(P[k][-63:]) - 1) * 100
        vix, bp = P['VIX'][-1], b50.get(x['d'])
        est = x['est'] if x['est'] is not None else est  # 還沒公布就先用前一天，和網頁相同
        lamps = (z == 0) + (t <= ma(tx, i, 1200) * 1.02 or (bp or 0) >= 30) + (est is not None and est < 150) + (vix > 30) + (off('SOX') <= -15 or off('SPX') <= -5 or q >= 3)
        f, ob, ta = streak.get(x['d']), tp[i] < ma(tp, i, 240), t > ma(tx, i, 240)
        I = [(18, [8, 28, 55, 80, 95][z]), (14, 100 - lamps * 20),
             (10, None if est is None else 95 if est >= 166 else 70 if est >= 150 else 45 if est >= 140 else 25 if est >= 130 else 10),
             (10, 95 if vix < 15 else 80 if vix < 20 else 55 if vix < 30 else 28 if vix < 40 else 10),
             (10, 100 - q / 4 * 75 - y / 4 * 25),
             (10, None if bp is None else min(100, max(0, 100 - bp * 1.4))),
             (9, None if x['p60'] is None else min(100, x['p60'] * 1.6)),
             (7, None if f is None else 80 if f >= 3 else 65 if f > 0 else 20 if f <= -5 else 40),
             (6, (30 if ta else 20) if ob else (85 if ta else 45))]
        I = [(w, v) for w, v in I if v is not None]
        out[x['d']] = int(sum(w * v for w, v in I) / sum(w for w, _ in I) + .5)
    return out


def update(rows):
    with open(FILE, encoding='utf-8') as f:
        H = {d: (s, h, c) for d, s, h, c in json.load(f)}
    last = max(H)
    todo = [x for i, x in enumerate(rows) if x['d'] > last or i >= len(rows) - REDO]
    sc = scores(todo)
    H.update({x['d']: (sc[x['d']], int(x['L'][0]), int(bool(x['cut']))) for x in todo})
    A = [(d, *H[d]) for d in sorted(H)]
    with open(FILE, 'w', encoding='utf-8') as f:
        f.write('[' + ',\n'.join(json.dumps(a, separators=(',', ':')) for a in A) + ']\n')
    st, R = None, []
    for d, s, h, c in A:
        st = step(st, s)
        R.append((d, s, st, kind(st, h, c)))
    W = R[-YEARS:]
    # s：每天兩位數分數（100 記成 99）；k：每天的標籤；st：最近幾天收盤後的狀態，網頁用前一天的狀態接今天的完整分數
    return {'from': W[0][0], 's': ''.join('%02d' % min(99, s) for _, s, _, _ in W), 'k': ''.join(str(k) for *_, k in W),
            'st': [[d, b, int(up)] for d, _, (b, up), _ in R[-8:]], 'buf': BUF, 'low': LOW}
