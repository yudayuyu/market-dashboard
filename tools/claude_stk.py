#!/usr/bin/env python3
"""Claude 版「股票」分頁的資料。

歷史（到 PACK 月為止）：打包成 PN 份檔案，隨網頁一起發布一次，之後不動。
  python3 tools/claude_stk.py pack 輸出資料夾 → <輸出>/stk/<PACK>/cal.json、P000～.json
之後的月份與每日：由 bundle.py 放進 data/feed/kpack/（S-*），跟著原本的同步寫進資料庫 kline 集合：
  S-d-NN      當月第 NN 個交易日的全市場 K 棒；每天只新增一份（下個月沿用同樣的編號）
  S-m-年月-K  已結束的月份，分 10 份，寫好就不動
  S-quote、S-meta、S-idx  最新報價、股票分類（有變才寫）、索引
注意：若重跑 stk_backfill（data/stk/h 重做、idx.rev 改變），要重新 pack 並更新網頁檔案。"""
import hashlib, json, os, sys, zlib, glob, math
from functools import reduce
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STK = os.path.join(ROOT, 'data', 'stk')
PACK, PN = '2026-11', 128
rd = lambda p: json.load(open(os.path.join(STK, p), encoding='utf-8'))
md5 = lambda o: hashlib.md5(json.dumps(o, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()[:10]
crc = lambda c: zlib.crc32(c.encode())


def parts():
    I = rd('idx.json')
    out = {}
    for i, d in enumerate(I['d']):
        out['S-d-%02d' % i] = rd('d/%s.json' % d)
    ms = [m for m in I['m'] if m > PACK]
    for m in ms:
        for k in range(10):
            P = [rd('m/%s/%02d.json' % (m, j)) for j in range(k * 4, k * 4 + 4)]
            out['S-m-%s-%d' % (m, k)] = {'d': P[0]['d'], 's': {c: v for p in P for c, v in p['s'].items()}}
    out['S-quote'], out['S-meta'] = rd('quote.json'), rd('meta.json')
    out['S-idx'] = {'pack': PACK, 'pn': PN, 'rev': I.get('rev', ''), 'm': ms, 'd': I['d'], 'adj': I['adj'],
                    'mh': md5(out['S-meta']), 'qh': md5(out['S-quote'])}  # 分類、報價的雜湊：沒變就不用重讀
    return out


def pack(dst):
    I = rd('idx.json')
    ms = [m for m in I['m'] if m <= PACK]
    cal = rd('h/cal.json')
    nh = len(cal)
    M = {}
    for m in ms:
        for j in range(I['sh']):
            o = rd('m/%s/%02d.json' % (m, j))
            for c, v in o['s'].items():
                M.setdefault(c, []).extend((len(cal) + i, r) for i, r in enumerate(v) if r)
        cal += o['d']
    codes = sorted({os.path.basename(p)[:-5] for p in glob.glob(os.path.join(STK, 'h', '[1-9]*.json'))} | set(M))
    P = [{} for _ in range(PN)]
    for c in codes:
        r = []
        if os.path.exists(os.path.join(STK, 'h', c + '.json')):
            h = rd('h/%s.json' % c)
            x, p, k, i, f = set(h['x']), 0, 0, h['s'], h['f']
            while k < h['n']:
                if i not in x:
                    p += h['c'][k]
                    r.append((i, [p * f, h['o'][k] * f, h['h'][k] * f, h['l'][k] * f, h['v'][k], h['r'][k]]))
                    k += 1
                i += 1
        r += [(i, v if len(v) > 5 else v + [0]) for i, v in M.get(c, [])]
        f = reduce(math.gcd, (abs(z) for _, v in r for z in v[:4])) or 1
        have = {i for i, _ in r}
        cl = [v[0] // f for _, v in r]
        P[crc(c) % PN][c] = {'f': f, 's': r[0][0], 'n': len(r), 'x': [i for i in range(r[0][0], r[-1][0]) if i not in have], 'c': [a - b for a, b in zip(cl, [0] + cl)],
                             **{k: [v[j] // f for _, v in r] for j, k in ((1, 'o'), (2, 'h'), (3, 'l'))}, 'v': [v[4] for _, v in r], 'r': [v[5] for _, v in r]}
    d = os.path.join(dst, 'stk', PACK)
    os.makedirs(d, exist_ok=True)
    w = lambda n, o: open(os.path.join(d, n + '.json'), 'w', encoding='utf-8').write(json.dumps(o, separators=(',', ':')))
    t = w('cal', cal)
    z = [w('P%03d' % i, p) for i, p in enumerate(P)]
    print(len(codes), '檔，', cal[0], '～', cal[-1], len(cal), '天；', PN, '份，共', (t + sum(z)) // 1048576, 'MB，最大', max(z) // 1024, 'KB')


if __name__ == '__main__' and sys.argv[1:2] == ['pack']:
    pack(sys.argv[2])
