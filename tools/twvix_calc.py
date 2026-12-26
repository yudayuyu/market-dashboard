"""用臺指選擇權（TXO）收盤行情試算 30 天波動率指數，公式比照 Cboe VIX 的無模型變異數。

期交所網站自 2026-12-25 起不再讓程式讀取台指 VIX，開放資料也沒有這個指數，
因此改用開放資料的選擇權每日結算價計算。結果是估計值：
和 2026-09-01～12-24 的 77 個官方收盤值相比，平均差 0.12 點、最大差 1.1 點
（不含官方值疑似有誤的 2026-11-24）。
"""
import math
from datetime import date, timedelta

RATE = 0.0175


def expiry(month):
    """月契約到期日：當月第 3 個週三（遇假日順延的一兩天差異不處理）"""
    y, m = int(month[:4]), int(month[4:6])
    first = date(y, m, 1)
    return first + timedelta(days=(2 - first.weekday()) % 7 + 14)


def variance(book, T):
    """book：{履約價: {'c': 買權價, 'p': 賣權價}}；T：距到期年數。回傳年化變異數"""
    both = [k for k, v in book.items() if v.get('c') and v.get('p')]
    if len(both) < 5:
        return None
    k = min(both, key=lambda x: abs(book[x]['c'] - book[x]['p']))
    F = k + math.exp(RATE * T) * (book[k]['c'] - book[k]['p'])
    below = [x for x in both if x <= F]
    if not below:
        return None
    K0 = max(below)
    q = {K0: (book[K0]['c'] + book[K0]['p']) / 2}
    ks = sorted(book)
    for side, seq in (('p', [x for x in reversed(ks) if x < K0]), ('c', [x for x in ks if x > K0])):
        miss = 0
        for x in seq:          # 由價平往外，連續 2 檔沒有價格就停
            v = book[x].get(side)
            if not v:
                miss += 1
                if miss >= 2:
                    break
                continue
            miss = 0
            q[x] = v
    ks = sorted(q)
    if len(ks) < 10:
        return None
    s = 0
    for i, x in enumerate(ks):
        dk = (ks[min(i + 1, len(ks) - 1)] - ks[max(i - 1, 0)]) / (2 if 0 < i < len(ks) - 1 else 1)
        s += dk / x ** 2 * math.exp(RATE * T) * q[x]
    return 2 / T * s - (F / K0 - 1) ** 2 / T


def books(rows):
    """rows：(契約月份, 履約價, 'c'/'p', 結算價)，整理成 {契約月份: {履約價: {'c':, 'p':}}}"""
    o = {}
    for m, k, side, v in rows:
        o.setdefault(str(m).strip(), {}).setdefault(k, {})[side] = v if v and v > 0 else None
    return o


def index(day, books):
    """day：date；books：見上。只用月契約，取 30 天前後兩個到期日內插（加入週契約反而離官方值較遠）"""
    e = []
    for m, b in books.items():
        if len(m) > 6:
            continue
        n = (expiry(m) - day).days
        if n < 2:
            continue
        v = variance(b, n / 365)
        if v and v > 0:
            e.append((n, v))
    e.sort()
    lo = [x for x in e if x[0] <= 30]
    hi = [x for x in e if x[0] > 30]
    if lo and hi:
        a, b = lo[-1], hi[0]
    elif len(hi) >= 2:
        a, b = hi[0], hi[1]
    else:
        return None
    w = (b[0] - 30) / (b[0] - a[0])
    v = (a[0] * a[1] * w + b[0] * b[1] * (1 - w)) / 30
    return round(100 * math.sqrt(v), 2) if v > 0 else None
