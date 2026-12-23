"""只補 K 線：輪動族群、權值 50、觀察類股、RS 名單、新題材偵測的個股與類股日 K，再寫入 RS 評分歷史。"""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
import fetch_feed as F

F.index_vol()
F.klines()
F.rs_history()
print(json.dumps(F.LOG, ensure_ascii=False, indent=1))
