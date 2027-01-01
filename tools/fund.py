#!/usr/bin/env python3
"""全市場基本面：公開資訊觀測站的整批彙總表（綜合損益表、現金流量表、月營收），全部上市櫃公司一次抓。

data/feed/fund/Q-2026Q3.json  該季「累計」數字 {代號: [營收, 毛利, 營業利益, 淨利, EPS, 營業現金流]}（千元；EPS 為元）
data/feed/fund/R-2026-11.json 該月營收 {代號: [營收（千元）, 年增率 %]}
parts() 換算成單季、億元，分成 12 份給基本面卡（kpack/F-NN，代號除以 12 的餘數）。

用法：python3 tools/fund.py [最多幾分鐘]；已過申報期的季、月抓過就不再抓，沒抓完的下次接著抓。
"""
import glob, json, os, re, sys, time, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, 'data', 'feed', 'fund')
TODAY = datetime.now(timezone(timedelta(hours=8))).date()
NQ, NM, NS = 12, 36, 12
VER = 2  # 抓法改了就加一，季報會整批重抓
BASE = 'https://mopsov.twse.com.tw'
UA = {'User-Agent': 'Mozilla/5.0'}
# 各產業的報表欄位名稱不同；金融業沒有營業利益，用稅前淨利代替
COL = [('營業收入', '淨收益', '收益', '收入'), ('營業毛利(毛損)淨額', '營業毛利(毛損)'),
       ('營業利益(損失)', '營業利益', '繼續營業單位稅前淨利(淨損)', '繼續營業單位稅前損益', '稅前淨利(淨損)'),
       ('本期淨利(淨損)', '本期稅後淨利(淨損)'), ('基本每股盈餘(元)', '基本每股盈餘')]
OCF = ('營業活動之淨現金流入(流出)',)


def num(s):
    try:
        return float(s.replace(',', ''))
    except ValueError:
        return None


def get(url, data=None):
    err = None
    for k in range(3):
        time.sleep(1.5 + 8 * k)
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode() if data else None, headers=UA)
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except Exception as e:
            err = e
    raise RuntimeError('%s %r' % (url, err))


def table(t):
    """逐列回傳 (欄位名稱 → 值)；欄位名稱取自最近一列表頭"""
    head = []
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', t, re.S | re.I):
        c = [re.sub(r'<[^>]+>|&nbsp;|\s', '', x).replace('（', '(').replace('）', ')') for x in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', tr, re.S | re.I)]
        if c and c[0] == '公司代號':
            head = c
        elif c and re.fullmatch(r'\d{4}', c[0]) and head:
            yield dict(zip(head, c))


def pick(r, names):
    for n in names:
        if n in r and num(r[n]) is not None:
            return num(r[n])
    return None


def quarter(y, q):
    out = {}
    for page, k in [(p, k) for p in ('ajax_t163sb04', 'ajax_t163sb20') for k in ('sii', 'otc')]:
        b = get(BASE + '/mops/web/' + page, dict(encodeURIComponent=1, step=1, firstin=1, off=1, isQuery='Y', TYPEK=k, year=y - 1911, season='%02d' % q))
        for r in table(b.decode('utf-8', 'replace')):
            o = out.setdefault(r['公司代號'], [None] * 6)
            if page == 'ajax_t163sb04':
                o[:5] = [pick(r, n) for n in COL]
                if o[0] is None:  # 銀行：淨收益＝利息淨收益＋利息以外淨損益
                    a, b_ = pick(r, ('利息淨收益',)), pick(r, ('利息以外淨損益', '利息以外淨收益'))
                    o[0] = a + b_ if a is not None and b_ is not None else None
            else:
                o[5] = pick(r, OCF)
    return out


def month(y, m):
    out = {}
    for k in ('sii', 'otc'):
        for i in (0, 1):  # 0 國內公司、1 KY 公司
            b = get(BASE + '/nas/t21/%s/t21sc03_%d_%d_%d.html' % (k, y - 1911, m, i))
            for r in table(b.decode('big5', 'replace')):
                v = num(r.get('當月營收', ''))
                if v is not None:
                    out[r['公司代號']] = [v, num(r.get('去年同月增減(%)', ''))]
    return out


def back(y, k, n, per):
    """從 (y, k) 往回 n 期，新的在前"""
    for _ in range(n):
        yield y, k
        y, k = (y - 1, per) if k == 1 else (y, k - 1)


def path(i):
    return os.path.join(DIR, i + '.json')


def load(i):
    return json.load(open(path(i), encoding='utf-8')) if os.path.exists(path(i)) else None


def main(minutes):
    os.makedirs(DIR, exist_ok=True)
    end = time.time() + minutes * 60
    y, m = TODAY.year, TODAY.month
    # (檔名, 抓法, 申報結束日)：申報期內每次重抓，過了就不再動。金融業、補申報較晚，留幾週緩衝
    due = {1: (0, 6, 15), 2: (0, 9, 15), 3: (0, 12, 15), 4: (1, 4, 30)}
    jobs = []
    months = list(back(y, m, NM + 2, 12))[1:]
    qs = list(back(y, (m - 1) // 3 + 1, NQ + 3, 4))[1:]  # 最近一季可能還沒公布，再多抓一季：算第一個單季要減前一季累計
    for (a, k) in qs:
        dy, dm, dd = due[k]
        jobs.append(('Q-%dQ%d' % (a, k), quarter, a, k, date(a + dy, dm, dd)))
    for (a, k) in months:
        n = date(a + (k == 12), k % 12 + 1, 20)
        jobs.append(('R-%d-%02d' % (a, k), month, a, k, n))
    done = fail = 0
    for i, fn, a, k, last in jobs:
        old = load(i)
        if old and old['at'] > last.isoformat() and (i[0] == 'R' or old.get('v') == VER):
            continue
        if time.time() > end:
            print('時間到，下次接著抓')
            break
        try:
            s = fn(a, k)
        except Exception as e:
            fail += 1
            print(i, repr(e)[:160])
            if fail >= 4:
                break
            continue
        # 只抓到一半（或還沒開始申報）就不蓋掉舊的
        if not s or (old and len(s) < len(old['s']) * .97):
            print(i, '筆數', len(s), '，不更新')
            continue
        if not old or old['s'] != s or old.get('v') != VER or TODAY > last:
            json.dump({'at': TODAY.isoformat(), 'v': VER, 's': s}, open(path(i), 'w', encoding='utf-8'), separators=(',', ':'))
            done += 1
            print(i, len(s), '家')
    keep = {j[0] for j in jobs}
    for p in glob.glob(path('*')):
        if os.path.basename(p)[:-5] not in keep:
            os.remove(p)
    print('完成', done, '份，失敗', fail)


def parts():
    """{F-NN: {q:[季], m:[月], s:{代號: [營收, 毛利率, 營益率, 淨利率, EPS, 營業利益, 營業現金流, 月營收, 年增率]}}}，金額為億元、單季"""
    ids = sorted(os.path.basename(p)[:-5] for p in glob.glob(path('*')))
    Q = {i[2:]: load(i)['s'] for i in ids if i[0] == 'Q'}
    R = {i[2:]: load(i)['s'] for i in ids if i[0] == 'R'}
    if not Q or not R:
        return {}
    qs, ms = sorted(Q)[-NQ:], sorted(R)[-NM:]
    r = lambda v, d=2: None if v is None else int(v) if round(v, d) == int(v) else round(v, d)
    out = {'F-%02d' % i: {'q': qs, 'm': ms, 's': {}} for i in range(NS)}

    def one(c, q):
        cur = Q[q].get(c)
        if not cur:
            return [None] * 6
        if q[-1] == '1':
            return cur
        p = Q.get(q[:5] + str(int(q[-1]) - 1), {}).get(c) or [None] * 6
        v = [a - b if a is not None and b is not None else None for a, b in zip(cur, p)]
        # 年中分割、減資時，累計 EPS 前後股數不同，相減會錯：與淨利對不上就留空
        if v[4] is not None and v[3] is not None and cur[3]:
            e = v[3] * cur[4] / cur[3]
            if abs(v[4] - e) > max(.5, abs(e) * .5):
                v[4] = None
        return v

    for c in sorted({c for s in list(Q.values()) + list(R.values())[-3:] for c in s}):
        if c not in R[ms[-1]] and c not in Q[qs[-1]] and c not in Q[qs[-2]]:
            continue  # 已下市
        v = [one(c, q) for q in qs]
        pc = lambda x, k: r(x[k] / x[0] * 100) if x[k] is not None and x[0] and x[0] > 0 else None
        yi = lambda a: None if a is None else r(a / 1e5, 3)
        m = [R[k].get(c) or [None, None] for k in ms]
        out['F-%02d' % (int(c) % NS)]['s'][c] = [[yi(x[0]) for x in v], [pc(x, 1) for x in v], [pc(x, 2) for x in v], [pc(x, 3) for x in v],
                                                [r(x[4]) for x in v], [yi(x[2]) for x in v], [yi(x[5]) for x in v], [yi(x[0]) for x in m], [r(x[1], 1) for x in m]]
    return out


if __name__ == '__main__':
    main(float(sys.argv[1]) if len(sys.argv) > 1 else 8)
