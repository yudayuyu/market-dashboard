"""只回補 RS 評分歷史：全市場每日收盤（data/feed/mkt）→ 各股 K 線檔的 rs 欄位。"""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
import fetch_feed as F

F.mkt_backfill(budget=int(os.environ.get('RS_BUDGET', '2400')))
F.rs_history()
print(json.dumps(F.LOG, ensure_ascii=False, indent=1))
