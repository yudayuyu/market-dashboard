#!/usr/bin/env python3
"""台股市場廣度儀表板：資料抓取與計算。

資料來源（皆為證交所、櫃買中心公開資料）：
  證交所：每日收盤行情、融資融券彙總、加權指數月資料
  櫃買：  每日收盤行情、融資融券餘額、櫃買指數月資料

流程：增量處理，從上次處理到的日期往後做，時間到就存檔結束，下次接著跑。
當天收盤價先公布、融資晚上才公布：先輸出只有指數與廣度的暫定列（融資欄位為 null），
不寫進進度檔，所以之後每次執行都會重試，融資公布後自動補成完整資料。
"""
import argparse
import atexit
import gzip
import json
import os
import re
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone

UA = {"User-Agent": "Mozilla/5.0"}
TW = "https://www.twse.com.tw/rwd/zh"
TP_NEW = "https://www.tpex.org.tw/www/zh-tw"
TP_OLD = "https://www.tpex.org.tw/web/stock"

DATA = "data"
CACHE_DIR = os.path.join(DATA, "cache")
STATE_FILE = os.path.join(DATA, "state.json")
DAILY_FILE = os.path.join(DATA, "daily.json")
INDEX_FILE = os.path.join(DATA, "index.json")
AMOUNT_FILE = os.path.join(DATA, "amounts.json")
OUT_FILE = os.path.join(DATA, "data.json")

THRESHOLDS = [130, 140, 150, 160]
MA_LIST = [20, 60, 200, 400, 600, 1000]
STOCK = re.compile(r"^[1-9]\d{3}$")  # 4 碼、非 0 開頭：普通股（排除 ETF、權證等）
SLEEP = 3.0  # 每次請求之間至少間隔幾秒，避免被官方網站封鎖

_last_req = [0.0]


# ---------------------------------------------------------------- 網路

def throttle():
    wait = SLEEP - (time.time() - _last_req[0])
    if wait > 0:
        time.sleep(wait)
    _last_req[0] = time.time()


def get_json(url):
    last = None
    for backoff in (0, 20, 60, 120, 240):
        if backoff:
            time.sleep(backoff)
        throttle()
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:  # 連線錯誤、被擋、回傳不是 JSON
            last = e
            print("  請求失敗，稍後重試：%s" % repr(e)[:150], flush=True)
    raise RuntimeError("連線失敗：%s（%s）" % (url, last))


def num(s):
    if s is None:
        return None
    s = str(s).replace(",", "").replace("+", "").strip()
    if s in ("", "--", "---", "----"):
        return None
    try:
        return float(s)
    except ValueError:
        return None


def find_table(j, key):
    for t in j.get("tables", []):
        if key in (t.get("title") or "") and t.get("data"):
            return t
    return None


def roc(d):
    return "%d/%02d/%02d" % (d.year - 1911, d.month, d.day)


def roc_to_iso(s):
    y, m, dd = s.strip().split("/")
    return "%04d-%02d-%02d" % (int(y) + 1911, int(m), int(dd))


# ---------------------------------------------------------------- 每日資料

def twse_close(d):
    """回傳 {代號: 收盤價}；休市日回傳 None。"""
    j = get_json("%s/afterTrading/MI_INDEX?date=%s&type=ALLBUT0999&response=json" % (TW, d.strftime("%Y%m%d")))
    if j.get("stat") != "OK":
        return None
    if j.get("date") != d.strftime("%Y%m%d"):
        raise RuntimeError("證交所收盤資料日期不符：%s" % j.get("date"))
    t = find_table(j, "每日收盤行情")
    if t is None:
        raise RuntimeError("證交所收盤資料找不到行情表：%s" % d)
    out = {}
    for r in t["data"]:
        code = str(r[0]).strip()
        if STOCK.match(code):
            out[code] = num(r[8])
    return out


def twse_margin(d):
    """回傳 {代號: (融資買進, 融資餘額)}，單位：張。"""
    j = get_json("%s/marginTrading/MI_MARGN?date=%s&selectType=STOCK&response=json" % (TW, d.strftime("%Y%m%d")))
    if j.get("stat") != "OK":
        raise RuntimeError("證交所融資資料異常：%s %s" % (d, j.get("stat")))
    if j.get("date") != d.strftime("%Y%m%d"):
        raise RuntimeError("證交所融資資料日期不符：%s" % j.get("date"))
    t = find_table(j, "融資融券彙總")
    if t is None:
        raise RuntimeError("證交所融資資料找不到彙總表：%s" % d)
    out = {}
    for r in t["data"]:
        code = str(r[0]).strip()
        if STOCK.match(code):
            out[code] = (num(r[2]) or 0.0, num(r[6]) or 0.0)
    return out


def tpex_close(d):
    url = "%s/afterTrading/otc?date=%s%%2F%s%%2F%s&type=EW&response=json" % (
        TP_NEW, d.strftime("%Y"), d.strftime("%m"), d.strftime("%d"))
    j = get_json(url)
    if str(j.get("stat")).lower() != "ok":
        raise RuntimeError("櫃買收盤資料異常：%s %s" % (d, j.get("stat")))
    if j.get("date") != d.strftime("%Y%m%d"):
        raise RuntimeError("櫃買收盤資料日期不符（可能回傳了最新一天）：%s" % j.get("date"))
    t = find_table(j, "每日收盤行情")
    if t is None:
        raise RuntimeError("櫃買收盤資料找不到行情表：%s" % d)
    out = {}
    for r in t["data"]:
        code = str(r[0]).strip()
        if STOCK.match(code):
            out[code] = num(r[2])
    return out


def tpex_margin(d):
    url = "%s/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&o=json&d=%s" % (TP_OLD, roc(d))
    j = get_json(url)
    if str(j.get("stat")).lower() != "ok":
        raise RuntimeError("櫃買融資資料異常：%s %s" % (d, j.get("stat")))
    if j.get("date") != d.strftime("%Y%m%d"):
        raise RuntimeError("櫃買融資資料日期不符：%s" % j.get("date"))
    tabs = j.get("tables") or []
    if not tabs or not tabs[0].get("data"):
        raise RuntimeError("櫃買融資資料沒有表格：%s" % d)
    out = {}
    for r in tabs[0]["data"]:
        code = str(r[0]).strip()
        if STOCK.match(code):
            out[code] = (num(r[3]) or 0.0, num(r[6]) or 0.0)
    return out


def fetch_amounts(d):
    """官方公布的全市場融資金額（仟元）：回傳 [證交所, 櫃買]。"""
    j = get_json("%s/marginTrading/MI_MARGN?date=%s&selectType=MS&response=json" % (TW, d.strftime("%Y%m%d")))
    if j.get("stat") != "OK" or j.get("date") != d.strftime("%Y%m%d"):
        raise RuntimeError("證交所信用交易統計異常：%s %s %s" % (d, j.get("stat"), j.get("date")))
    tw = None
    for t in j.get("tables", []):
        for r in t.get("data") or []:
            if "融資金額" in str(r[0]):
                tw = num(r[5])
    if not tw:
        raise RuntimeError("證交所找不到融資金額：%s" % d)
    j = get_json("%s/margin_trading/margin_balance/margin_bal_result.php?l=zh-tw&o=json&d=%s" % (TP_OLD, roc(d)))
    if str(j.get("stat")).lower() != "ok" or j.get("date") != d.strftime("%Y%m%d"):
        raise RuntimeError("櫃買融資資料異常：%s %s %s" % (d, j.get("stat"), j.get("date")))
    tp = None
    for t in j.get("tables") or []:
        for r in t.get("summary") or []:
            if "融資金" in str(r[1]):
                tp = num(r[6])
    if not tp:
        raise RuntimeError("櫃買找不到融資金：%s" % d)
    return [tw, tp]


class MarginPending(RuntimeError):
    """收盤價已公布，融資還沒公布。closes、otc 可以先拿來算廣度。"""

    def __init__(self, msg, closes, otc):
        super().__init__(msg)
        self.closes, self.otc = closes, otc


def fetch_day(d):
    """抓一天的完整資料。休市日回傳 None；只差融資時丟出 MarginPending。"""
    tc = twse_close(d)
    if tc is None:
        return None
    pc = tpex_close(d)
    closes = dict(tc)
    closes.update(pc)
    otc = sorted(pc.keys())
    try:
        tm = twse_margin(d)
        pm = tpex_margin(d)
    except RuntimeError as e:
        raise MarginPending(str(e), closes, otc) from e
    margin = {}
    for src in (tm, pm):
        for code, (buy, bal) in src.items():
            if bal > 0:
                margin[code] = [buy, bal]
    return {"c": closes, "m": margin, "o": otc}


# ---------------------------------------------------------------- 快取（每月一個壓縮檔）

class Cache:
    def __init__(self):
        self.months = {}
        self.dirty = set()
        os.makedirs(CACHE_DIR, exist_ok=True)

    def _path(self, ym):
        return os.path.join(CACHE_DIR, ym + ".json.gz")

    def _load(self, ym):
        if ym not in self.months:
            p = self._path(ym)
            if os.path.exists(p):
                with gzip.open(p, "rt", encoding="utf-8") as f:
                    self.months[ym] = json.load(f)
            else:
                self.months[ym] = {}
        return self.months[ym]

    def has(self, d):
        return d.isoformat() in self._load(d.strftime("%Y%m"))

    def get(self, d):
        return self._load(d.strftime("%Y%m"))[d.isoformat()]

    def put(self, d, entry):
        ym = d.strftime("%Y%m")
        self._load(ym)[d.isoformat()] = entry
        self.dirty.add(ym)

    def save(self):
        for ym in sorted(self.dirty):
            with gzip.open(self._path(ym), "wt", encoding="utf-8") as f:
                json.dump(self.months[ym], f, ensure_ascii=False, separators=(",", ":"))
        self.dirty.clear()


# ---------------------------------------------------------------- 計算

def new_state():
    return {"done": None, "cost": {}, "hist": {}}


def breadth_day(hist, closes, otc):
    """用收盤價更新 hist，回傳當天的廣度（漲跌家數、站上均線比例）。"""
    otc = set(otc)
    u = [0, 0]  # [上市, 上櫃] 上漲家數
    dd = [0, 0]  # [上市, 上櫃] 下跌家數
    a20 = n20 = a60 = n60 = 0
    for code, c in closes.items():
        if c is None:
            continue
        h = hist.setdefault(code, [])
        if h:
            m = 1 if code in otc else 0
            if c > h[-1]:
                u[m] += 1
            elif c < h[-1]:
                dd[m] += 1
        h.append(c)
        if len(h) > 60:
            del h[0]
        if len(h) >= 20:
            n20 += 1
            if c > sum(h[-20:]) / 20:
                a20 += 1
        if len(h) >= 60:
            n60 += 1
            if c > sum(h[-60:]) / 60:
                a60 += 1
    return {
        "p20": round(a20 / n20 * 100, 2) if n20 else None,
        "p60": round(a60 / n60 * 100, 2) if n60 else None,
        "up": sum(u), "dn": sum(dd),
        "u1": u[0], "d1": dd[0], "u2": u[1], "d2": dd[1],
    }


def pending_day(state, closes, otc, iso):
    """融資還沒公布時的暫定紀錄：只有廣度，融資欄位為 None。不更動 state。"""
    hist = {k: list(v) for k, v in state["hist"].items()}
    return {"t": iso, "cnt": None, "tot": None, "est": None, **breadth_day(hist, closes, otc)}


def process_day(state, entry, iso):
    """處理一個交易日，更新 state，回傳當天的統計紀錄。"""
    closes = entry["c"]
    marg = entry["m"]
    hist = state["hist"]
    cost = state["cost"]
    br = breadth_day(hist, closes, entry.get("o") or [])

    cnt = [0] * len(THRESHOLDS)
    ntot = 0
    mv = fin = 0.0
    new_cost = {}
    for code, (buy, bal) in marg.items():
        if bal <= 0:
            continue
        c = closes.get(code)
        if c is None:
            h = hist.get(code)
            c = h[-1] if h else None
        if c is None:
            continue
        prev = cost.get(code)
        retained = max(0.0, bal - buy)
        if prev is None or retained <= 0:
            k = c
        else:
            k = (prev * retained + c * (bal - retained)) / bal
        new_cost[code] = k
        ratio = c / (k * 0.6) * 100
        ntot += 1
        mv += c * bal
        fin += k * 0.6 * bal
        for i, t in enumerate(THRESHOLDS):
            if ratio < t:
                cnt[i] += 1
    state["cost"] = new_cost

    rec = {
        "t": iso,
        "cnt": cnt,
        "tot": ntot,
        "p20": br["p20"],
        "p60": br["p60"],
        "up": br["up"],
        "dn": br["dn"],
        "est": round(mv / fin * 100, 2) if fin > 0 else None,  # 備用：自行推算分母
        "mv": round(mv, 1),  # 融資股票總市值（收盤價×融資餘額張數）
    }
    if "o" in entry:
        rec.update({k: br[k] for k in ("u1", "d1", "u2", "d2")})
    return rec


def backfill_otc(cache, daily, t0, max_min):
    """舊的快取沒有記錄哪些是上櫃股，補抓上櫃收盤清單（每天 1 個請求）。完成回傳 True。"""
    todo = []
    for rec in daily:
        d0 = date.fromisoformat(rec["t"])
        if cache.has(d0):
            e = cache.get(d0)
            if e is not None and "o" not in e:
                todo.append(d0)
    if not todo:
        return True
    print("需要補抓上櫃股清單：%d 天" % len(todo), flush=True)
    for k, d0 in enumerate(todo):
        if (time.time() - t0) / 60 > max_min:
            cache.save()
            print("已達時間上限，存檔後結束，下次會接著跑。", flush=True)
            return False
        pc = tpex_close(d0)
        e = cache.get(d0)
        e["o"] = sorted(pc.keys())
        cache.dirty.add(d0.strftime("%Y%m"))
        if (k + 1) % 20 == 0:
            cache.save()
            print("上櫃股清單進度：%s（%d/%d）" % (d0, k + 1, len(todo)), flush=True)
    cache.save()
    return True


def recompute_split(daily, cache):
    """用快取重算每天上市／上櫃各自的上漲、下跌家數。"""
    prev = {}
    bad = 0
    for rec in daily:
        e = cache.get(date.fromisoformat(rec["t"]))
        otc = set(e.get("o") or [])
        u = [0, 0]
        dd = [0, 0]
        for code, c in e["c"].items():
            if c is None:
                continue
            p = prev.get(code)
            if p is not None:
                m = 1 if code in otc else 0
                if c > p:
                    u[m] += 1
                elif c < p:
                    dd[m] += 1
            prev[code] = c
        rec.update({"u1": u[0], "d1": dd[0], "u2": u[1], "d2": dd[1]})
        if u[0] + u[1] != rec["up"] or dd[0] + dd[1] != rec["dn"]:
            bad += 1
    print("上市／上櫃漲跌家數重算完成，與合計不一致的天數：%d" % bad, flush=True)


# ---------------------------------------------------------------- 指數

def fetch_taiex_month(y, m):
    j = get_json("%s/TAIEX/MI_5MINS_HIST?date=%04d%02d01&response=json" % (TW, y, m))
    out = {}
    if j.get("stat") != "OK":
        return out
    for r in j.get("data", []):
        vals = [num(x) for x in r[1:5]]
        if None not in vals:
            out[roc_to_iso(r[0])] = vals
    return out


def fetch_tpex_month(y, m):
    """櫃買指數月資料（官方開高低收）：回傳 {日期: [開, 高, 低, 收]}。"""
    j = get_json("%s/indexInfo/inx?date=%04d%%2F%02d%%2F01&response=json" % (TP_NEW, y, m))
    out = {}
    tabs = j.get("tables") or []
    if not tabs:
        return out
    for r in tabs[0].get("data", []):
        t = r[0].replace("/", "-")
        vals = [num(x) for x in r[1:5]]
        if t.startswith("%04d-%02d-" % (y, m)) and None not in vals:  # 月份不符就不收
            out[t] = vals
    return out


def add_tpex(idx, rows):
    """收盤放 tpex（算均線用），開高低放 tpex_ohl。"""
    for t, (o, h, l, c) in rows.items():
        idx["tpex"][t] = c
        idx.setdefault("tpex_ohl", {})[t] = [o, h, l]


def update_index(start_ym, today):
    idx = {"taiex": {}, "tpex": {}, "done": []}
    if os.path.exists(INDEX_FILE):
        with open(INDEX_FILE, encoding="utf-8") as f:
            idx = json.load(f)
    y, m = start_ym
    months = []
    while (y, m) <= (today.year, today.month):
        months.append((y, m))
        m += 1
        if m == 13:
            y, m = y + 1, 1
    recent = set(months[-2:])  # 最近兩個月每次都重抓
    n = 0
    for (y, m) in months:
        key = "%04d%02d" % (y, m)
        if key in idx["done"] and (y, m) not in recent:
            continue
        idx["taiex"].update(fetch_taiex_month(y, m))
        add_tpex(idx, fetch_tpex_month(y, m))
        if key not in idx["done"]:
            idx["done"].append(key)
        n += 1
        if n % 12 == 0:
            save_json(INDEX_FILE, idx)
            print("  指數資料進度：%s" % key, flush=True)
    save_json(INDEX_FILE, idx)
    return idx


def fill_index_today(idx, iso):
    """證交所、櫃買的指數月資料還沒更新到當天時，先用鉅亨網當日日 K。只補在記憶體，不存檔，之後換成官方值。"""
    for key, sym in (("taiex", "TSE01"), ("tpex", "OTC01")):
        if iso in idx[key]:
            continue
        try:
            q = get_json("https://ws.api.cnyes.com/ws/api/v1/charting/history?resolution=D&symbol=TWS:%s:INDEX&from=%d&to=%d" % (
                sym, int(time.time()), int(time.time()) - 10 * 86400))["data"]
        except (RuntimeError, KeyError, TypeError) as e:
            print("  %s 當日指數補不到：%s" % (sym, str(e)[:80]), flush=True)
            continue
        for ts, o, h, l, c in zip(q["t"], q["o"], q["h"], q["l"], q["c"]):
            if datetime.fromtimestamp(ts, timezone(timedelta(hours=8))).date().isoformat() == iso and None not in (o, h, l, c):
                vals = [round(x, 2) for x in (o, h, l, c)]
                if key == "taiex":
                    idx[key][iso] = vals
                else:
                    add_tpex(idx, {iso: vals})
                print("  %s 官方月資料還沒有 %s，先用鉅亨網收盤 %s" % (sym, iso, c), flush=True)


def rolling_mean(dates, values, k):
    out = {}
    s = 0.0
    for i, v in enumerate(values):
        s += v
        if i >= k:
            s -= values[i - k]
        if i >= k - 1:
            out[dates[i]] = round(s / k, 2)
    return out


# ---------------------------------------------------------------- 輸出

def build_output(daily, idx):
    tx_dates = sorted(idx["taiex"])
    tp_dates = sorted(idx["tpex"])
    tx_ma = {k: rolling_mean(tx_dates, [idx["taiex"][d][3] for d in tx_dates], k) for k in MA_LIST}
    tp_ma = {k: rolling_mean(tp_dates, [idx["tpex"][d] for d in tp_dates], k) for k in MA_LIST}
    days = []
    for rec in daily:
        t = rec["t"]
        ix = idx["taiex"].get(t)
        ox = idx["tpex"].get(t)
        if ix is None or ox is None:
            continue
        row = {k: v for k, v in rec.items() if k != "mv"}
        row.update({"o": ix[0], "h": ix[1], "l": ix[2], "c": ix[3], "bc": ox})
        row.update(zip(("bo", "bh", "bl"), idx.get("tpex_ohl", {}).get(t) or (None,) * 3))  # 櫃買開高低；沒有官方值就留空
        for k in MA_LIST:
            row["m%d" % k] = tx_ma[k].get(t)
            row["b%d" % k] = tp_ma[k].get(t)
        days.append(row)
    return {"updated": days[-1]["t"] if days else None, "days": days}


def save_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def load_json(path, default):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return default


# ---------------------------------------------------------------- 主程式

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default="2018-01-01", help="第一次執行時從哪一天開始處理")
    ap.add_argument("--index-start", default="2014-01", help="指數歷史從哪個月開始抓（長天期均線需要）")
    ap.add_argument("--max-minutes", type=float, default=300, help="最多執行幾分鐘，時間到就存檔結束")
    args = ap.parse_args()

    t0 = time.time()
    tz = timezone(timedelta(hours=8))
    today = datetime.now(tz).date()

    os.makedirs(DATA, exist_ok=True)
    cache = Cache()
    state = load_json(STATE_FILE, None) or new_state()
    daily = load_json(DAILY_FILE, [])
    amounts = load_json(AMOUNT_FILE, {})

    def _save_all():  # 不論正常結束或中途出錯，都先把已完成的進度存起來
        cache.save()
        save_json(STATE_FILE, state)
        save_json(DAILY_FILE, daily)
        save_json(AMOUNT_FILE, amounts)
    atexit.register(_save_all)

    iy, im = [int(x) for x in args.index_start.split("-")]
    print("更新指數資料…", flush=True)
    idx = update_index((iy, im), today)

    d = (date.fromisoformat(state["done"]) + timedelta(days=1)) if state["done"] else date.fromisoformat(args.start)
    print("從 %s 開始處理到 %s" % (d, today), flush=True)

    processed = 0
    stopped_early = False
    pending = None  # 當天只有廣度、等融資公布的暫定紀錄
    while d <= today:
        if (time.time() - t0) / 60 > args.max_minutes:
            stopped_early = True
            print("已達時間上限，存檔後結束，下次會接著跑。", flush=True)
            break
        if d.weekday() >= 5:
            state["done"] = d.isoformat()
            d += timedelta(days=1)
            continue

        if cache.has(d):
            entry = cache.get(d)
        else:
            try:
                entry = fetch_day(d)
            except MarginPending as e:
                if d < today:
                    raise
                pending = pending_day(state, e.closes, e.otc, d.isoformat())
                print("%s 融資還沒公布，先更新廣度｜上漲 %d 下跌 %d｜站上 20 日 %s%%、60 日 %s%%（%s）" %
                      (d, pending["up"], pending["dn"], pending["p20"], pending["p60"], str(e)[:60]), flush=True)
                break
            except RuntimeError as e:
                if d >= today:  # 當天資料還沒全部公布，不算錯誤，下次再跑
                    print("%s 資料還沒全部公布，先停在這裡：%s" % (d, str(e)[:60]), flush=True)
                    break
                raise
            if entry is None and d >= today:
                print("%s 尚無資料（可能還沒公布），先停在這裡。" % d, flush=True)
                break
            cache.put(d, entry)

        if entry is None:
            print("%s 休市" % d, flush=True)
        else:
            rec = process_day(state, entry, d.isoformat())
            daily[:] = [r for r in daily if r["t"] != rec["t"]] + [rec]
            processed += 1
            print("%s 完成｜<130%%:%d 檔｜上漲 %d 下跌 %d｜推算維持率(舊法) %s" %
                  (d, rec["cnt"][0], rec["up"], rec["dn"], rec["est"]), flush=True)
        state["done"] = d.isoformat()
        d += timedelta(days=1)

        if processed and processed % 10 == 0:
            _save_all()

    _save_all()

    # 補上「哪些是上櫃股」，再重算上市／上櫃漲跌家數
    if not stopped_early:
        if backfill_otc(cache, daily, t0, args.max_minutes):
            if any("u1" not in r for r in daily):
                recompute_split(daily, cache)
        else:
            stopped_early = True

    # 補抓官方融資金額（只抓缺的日期）
    todo = [r["t"] for r in daily if r["t"] not in amounts]
    if todo and not stopped_early:
        print("需要補抓官方融資金額：%d 天" % len(todo), flush=True)
    for k, iso in enumerate(todo):
        if stopped_early or (time.time() - t0) / 60 > args.max_minutes:
            stopped_early = True
            print("已達時間上限，存檔後結束，下次會接著跑。", flush=True)
            break
        try:
            amounts[iso] = fetch_amounts(date.fromisoformat(iso))
        except RuntimeError as e:
            if iso >= (today - timedelta(days=3)).isoformat():
                print("%s 官方融資金額尚未公布，下次再補：%s" % (iso, str(e)[:80]), flush=True)
                continue
            raise
        if (k + 1) % 20 == 0:
            save_json(AMOUNT_FILE, amounts)
            print("融資金額進度：%s（%d/%d）" % (iso, k + 1, len(todo)), flush=True)
    save_json(AMOUNT_FILE, amounts)

    # 舊資料沒有市值欄位時，從快取重算；再用官方融資金額算大盤維持率
    for rec in daily:
        if "mv" not in rec:
            d0 = date.fromisoformat(rec["t"])
            e = cache.get(d0) if cache.has(d0) else None
            mv0 = 0.0
            if e:
                for code, (buy, bal) in e["m"].items():
                    c0 = e["c"].get(code)
                    if c0 is not None and bal > 0:
                        mv0 += c0 * bal
            rec["mv"] = round(mv0, 1)
        a = amounts.get(rec["t"])
        if a and rec.get("mv"):
            rec["est"] = round(rec["mv"] / (a[0] + a[1]) * 100, 2)
            rec["off"] = 1
    save_json(DAILY_FILE, daily)
    if pending:
        fill_index_today(idx, pending["t"])
    out = build_output(daily + ([pending] if pending else []), idx)
    save_json(OUT_FILE, out)
    print("完成：本次處理 %d 個交易日，資料到 %s，%s" %
          (processed, state["done"], "尚未全部補完，請再執行一次" if stopped_early else "已追上最新"), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print("錯誤：%s" % e, file=sys.stderr)
        raise
