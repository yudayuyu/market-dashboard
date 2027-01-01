#!/usr/bin/env python3
"""把 data/feed/*.json 合併成 data/feed/bundle.json，網頁只要讀一次。"""
import json, os, glob, datetime, zlib
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FEED = os.path.join(ROOT, 'data', 'feed')


def closes(c, I, cal):
    """股票分頁的全歷史日收盤（data/stk，已調整分割、減資、配股）：{日期: 元×100}"""
    stk = os.path.join(ROOT, 'data', 'stk')
    rd = lambda p: json.load(open(os.path.join(stk, p), encoding='utf-8'))
    o = {}
    if os.path.exists(os.path.join(stk, 'h', c + '.json')):
        h = rd('h/%s.json' % c)
        x, p, k, i = set(h['x']), 0, 0, h['s']
        while k < h['n']:
            if i not in x:
                p += h['c'][k]
                o[cal[i]] = p * h['f']
                k += 1
            i += 1
    for y in I['y']:
        if os.path.exists(os.path.join(stk, 'y', y, c + '.json')):
            o.update((d, r[0]) for d, r in zip(rd('y/%s/cal.json' % y), rd('y/%s/%s.json' % (y, c))) if r)
    sh = '%02d' % (zlib.crc32(c.encode()) % I['sh'])
    for m in I['m']:
        q = rd('m/%s/%s.json' % (m, sh))
        o.update((d, r[0]) for d, r in zip(q['d'], q['s'].get(c) or []) if r)
    for d in I['d']:
        r = rd('d/%s.json' % d)['s'].get(c)
        if r:
            o[d] = r[0]
    for t, f in I['adj'].get(c, []):
        o = {d: v * f if d < t else v for d, v in o.items()}
    return o


def above(codes):
    """每天有幾檔收盤 ≥ 季線（60 日）、年線（240 日），以及當天算得出均線的檔數；從九成個股都有年線那天開始"""
    rd = lambda p: json.load(open(os.path.join(ROOT, 'data', 'stk', p), encoding='utf-8'))
    I, cal = rd('idx.json'), rd('h/cal.json')
    R = {}
    for c in codes:
        o = closes(c, I, cal)
        ds = sorted(o)
        v = [o[d] for d in ds]
        for j, n in ((0, 60), (2, 240)):
            t = sum(v[:n - 1])
            for i in range(n - 1, len(v)):
                t += v[i]
                a = R.setdefault(ds[i], [0, 0, 0, 0])
                a[j] += v[i] * n >= t - 1e-6
                a[j + 1] += 1
                t -= v[i - n + 1]
    ds = [d for d in sorted(R) if R[d][3] >= len(codes) * .9]
    return {'dm': ds, **{k: [R[d][i] for d in ds] for i, k in enumerate(('ab60', 'n60', 'ab240', 'n240'))}}


def b50():
    """前 50 大權值股每天有幾檔跌破年線（240 日）：近期紀錄回推當天亮燈數用，留 60 天。
    另存 above() 的結果：每天有幾檔站上季線、年線，權值50大分頁的比例曲線用"""
    try:
        codes = [str(x['code']) for x in json.load(open(os.path.join(FEED, 's50.json'), encoding='utf-8'))['list']]
        days = sorted(json.load(open(os.path.join(FEED, 'px-TAIEX.json'), encoding='utf-8'))['closes'])[-60:]
        lo, n = [0] * len(days), [0] * len(days)
        for c in codes:
            p = os.path.join(FEED, 'kline', c + '.json')
            if not os.path.exists(p):
                continue
            cl = sorted((d, v) for d, v in json.load(open(p, encoding='utf-8'))['closes'].items() if v is not None)
            ix = {d: i for i, (d, _) in enumerate(cl)}
            v = [x[1] for x in cl]
            for j, d in enumerate(days):
                i = ix.get(d)
                if i is not None and i >= 239:
                    n[j] += 1
                    lo[j] += v[i] < sum(v[i - 239:i + 1]) / 240
        try:
            ab = above(codes)
        except Exception as e:
            ab = {}
            print('b50 站上均線比例', repr(e)[:200])
        json.dump({'d': days, 'lo': lo, 'n': n, **ab, 'upd': days[-1], 'src': '由個股日 K 計算'}, open(os.path.join(FEED, 'b50.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    except Exception as e:
        print('b50', e)


def lv():
    """全市場現價、漲跌%、月線、季線（持股頁自動帶入現價用；全部公開行情，不含任何持股資訊）"""
    try:
        stk = os.path.join(os.path.dirname(os.path.dirname(FEED)), 'data', 'stk')
        rd = lambda p: json.load(open(os.path.join(stk, p), encoding='utf-8'))
        I, C = rd('idx.json'), {}
        for m in I['m'][-4:]:
            for p in sorted(glob.glob(os.path.join(stk, 'm', m, '*.json'))):
                for c, v in json.load(open(p, encoding='utf-8'))['s'].items():
                    C.setdefault(c, []).extend(x[0] / 100 for x in v if x)
        for d in I['d']:
            for c, x in rd('d/%s.json' % d)['s'].items():
                if x:
                    C.setdefault(c, []).append(x[0] / 100)
        q = rd('quote.json')
        ma = lambda v, n: round(sum(v[-n:]) / n, 2) if len(v) >= n else None
        S = {c: [x[0], x[1], ma(C.get(c, []), 20), ma(C.get(c, []), 60)] for c, x in q['s'].items()}
        ed, nm = '', {}
        p = os.path.join(FEED, '_etf.json')
        if os.path.exists(p):
            E = json.load(open(p, encoding='utf-8'))
            nm, E = E.get('n') or {}, E['d']
            ds = sorted(E)
            ed = ds[-1] if ds else ''
            for c, x in (E[ed] if ds else {}).items():
                v = [E[d][c] for d in ds if E[d].get(c)]
                for i in range(len(v) - 1, 0, -1):  # 分割前的價格不能混算均線
                    if not .7 < v[i] / v[i - 1] < 1.4:
                        v = v[i:]
                        break
                S[c] = [x, round((x / v[-2] - 1) * 100, 2) if len(v) > 1 else None, ma(v, 20), ma(v, 60)]
        json.dump({'d': q['d'], 'ed': ed, 'k': ['收盤', '漲跌%', '月線', '季線'], 'n': nm, 's': S}, open(os.path.join(FEED, 'lv.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    except Exception as e:
        print('lv', e)


b50()
lv()
docs = {}
for p in sorted(glob.glob(os.path.join(FEED, '*.json'))):
    k = os.path.basename(p)[:-5]
    if k in ('bundle', 'lv') or k.startswith('_'):
        continue
    try:
        docs[k] = json.load(open(p, encoding='utf-8'))
    except Exception as e:
        print('skip', k, e)
days = sorted(k[2:] for k in docs if k.startswith('d-'))
out = {'upd': days[-1] if days else '', 'built': datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).isoformat(timespec='minutes') + 'Z', 'docs': docs}
json.dump(out, open(os.path.join(FEED, 'bundle.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('bundle', len(docs), 'docs, upd', out['upd'])



# ---------------------------------------------------------------- 給 Claude 版的 K 線包（data/feed/kpack/）
# 歷史包 P-NN：十幾檔股票一份，截止日（CUT）以前的 K 線，寫好就不動，半年才重做一次。
# 近期包 M-年月-分片：截止日之後，每月分成 5 份；每天只有當月這 5 份會變。
# BD-年份：廣度與維持率的歷史資料。IDX：代號 → [歷史包, 分片]，以及每份文件的雜湊值（同步時只寫有變的）。
import hashlib
KP = os.path.join(FEED, 'kpack')
PER, SHARD, LIMIT = 11, 5, 250000


def dump(o):
    return json.dumps(o, ensure_ascii=False, separators=(',', ':'))


def num(x):
    return int(x) if isinstance(x, float) and x == int(x) else x


def cut_of(last):
    """截止日：最近一個已過的 5/31 或 11/30"""
    y, md = int(last[:4]), last[5:]
    return '%d-11-30' % y if md > '11-30' else '%d-05-31' % y if md > '05-31' else '%d-11-30' % (y - 1)


def row(k, d):
    r = [num(x) for x in k['ohlc'][d]] + [num((k.get('vol') or {}).get(d))]
    rs = (k.get('rs') or {}).get(d)
    return r + [rs] if rs is not None else r


def kpack():
    os.makedirs(KP, exist_ok=True)
    rd = lambda i: json.load(open(os.path.join(KP, i + '.json'), encoding='utf-8')) if os.path.exists(os.path.join(KP, i + '.json')) else None
    out = {}
    K = {}
    for p in sorted(glob.glob(os.path.join(FEED, 'kline', '*.json'))):
        i = os.path.basename(p)[:-5]
        if i.isascii():
            k = json.load(open(p, encoding='utf-8'))
            if k.get('ohlc'):
                K[i] = k
    last = max(max(k['ohlc']) for k in K.values())
    cut = cut_of(last)
    old = rd('IDX') or {}
    keep = old.get('cut') == cut
    where = {c: v[0] for c, v in (old.get('s') or {}).items() if c in K} if keep else {}
    size = {}
    for v in where.values():
        size[v] = size.get(v, 0) + 1
    n = 0
    for c in K:
        if c in where:
            continue
        while size.get('P-%02d' % n, 0) >= PER:
            n += 1
        where[c] = 'P-%02d' % n
        size[where[c]] = size.get(where[c], 0) + 1
    packs = {}
    for c, v in where.items():
        packs.setdefault(v, []).append(c)
    q = lambda k: (1 if len(k.get('vol') or {}) >= len(k['ohlc']) * .9 else 0) + (2 if len(k.get('rs') or {}) > 200 else 0)
    for pid, cs in packs.items():
        o = rd(pid) if keep else None
        if o and sorted(o['s']) == sorted(cs) and all(o['s'][c]['q'] >= q(K[c]) and o['s'][c].get('a', []) == K[c].get('adj', []) for c in cs):
            out[pid] = o
            continue
        ds = sorted({d for c in cs for d in K[c]['ohlc'] if d <= cut})
        out[pid] = {'cut': cut, 'd': ds, 's': {c: {'n': K[c].get('name', ''), 'q': q(K[c]), **({'a': K[c]['adj']} if K[c].get('adj') else {}), 'r': [row(K[c], d) if d in K[c]['ohlc'] else 0 for d in ds]} for c in sorted(cs)}}
    sh = {c: zlib.crc32(c.encode()) % SHARD for c in K}
    days = sorted({d for k in K.values() for d in k['ohlc'] if d > cut})
    months = sorted({d[:7] for d in days})
    for m in months:
        ds = [d for d in days if d[:7] == m]
        for j in range(SHARD):
            out['M-%s-%d' % (m, j)] = {'d': ds, 's': {c: [row(k, d) if d in k['ohlc'] else 0 for d in ds] for c, k in K.items() if sh[c] == j and any(d in k['ohlc'] for d in ds)}}
    out.update(breadth_parts())
    try:  # 股票分頁：當月日檔、月檔、報價、索引（歷史在網頁檔案裡，不進資料庫）
        import sys
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import claude_stk
        out.update(claude_stk.parts())
        for i in (old.get('h') or {}):  # 新月份還沒用到的日檔編號先留著，等當天再覆蓋
            if i.startswith('S-d-') and i not in out and rd(i):
                out[i] = rd(i)
    except Exception as e:
        print('股票分頁資料', repr(e)[:200])
        for i in (old.get('h') or {}):
            if i.startswith('S-') and rd(i):
                out[i] = rd(i)
    try:  # 全市場基本面（基本面卡用）
        import fund
        F = fund.parts()
    except Exception as e:
        F = {}
        print('基本面資料', repr(e)[:200])
    out.update(F or {i: rd(i) for i in (old.get('h') or {}) if i.startswith('F-') and rd(i)})
    h = {}
    for i, o in sorted(out.items()):
        t = dump(o)
        if len(t.encode()) > LIMIT:
            print('!! 太大', i, len(t.encode()))
        h[i] = hashlib.md5(t.encode()).hexdigest()[:10]
        open(os.path.join(KP, i + '.json'), 'w', encoding='utf-8').write(t)
    for p in glob.glob(os.path.join(KP, '*.json')):
        i = os.path.basename(p)[:-5]
        if i != 'IDX' and i not in out:
            os.remove(p)
    open(os.path.join(KP, 'IDX.json'), 'w', encoding='utf-8').write(dump({'upd': last, 'cut': cut, 'm': months, 's': {c: [where[c], sh[c]] for c in K}, 'h': h}))
    ch = [i for i in h if (old.get('h') or {}).get(i) != h[i]]
    print('kpack', len(K), '檔', len(out), '份，cut', cut, '，變動', len(ch), '份', sum(os.path.getsize(os.path.join(KP, i + '.json')) for i in ch) // 1024, 'KB')


def breadth_parts():
    days = json.load(open(os.path.join(ROOT, 'data', 'data.json'), encoding='utf-8'))['days']
    r = {}
    for y in range(2018, int(days[-1]['t'][:4]) + 1, 2):
        part = [x for x in days if y <= int(x['t'][:4]) < y + 2]
        if not part:
            continue
        keys = sorted({k for x in part for k in x if k != 'cnt'})
        doc = {'kind': 'breadth', 'date': part[-1]['t'], 'n': len(part), 'f': {k: [x.get(k) for x in part] for k in keys}}
        doc['f']['cnt'] = [','.join(map(str, x['cnt'] or [])) for x in part]  # 融資還沒公布的那天是空字串
        r['BD-%d' % y] = doc
    return r


try:
    kpack()
except Exception as e:
    import traceback
    traceback.print_exc()
