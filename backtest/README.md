# 訊號規則回測（研究用，不影響網頁）
路徑寫死在 /home/user/w 與 /home/user/market-dashboard。先跑 panel.py（組出個股日 K）、feat.py（特徵），再跑：
- warn.py、sim.py：過熱警示與減碼模擬（2014 起）
- buy.py：恐慌分數與分批進場（2019 起）
- long.py、l1～l4.py：1997 年起的長期檢驗（資料在 raw/，由 scripts/probe.py 抓取）
- stk.py、fin.py：找飆股條件
