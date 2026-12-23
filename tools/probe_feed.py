import sys,os,json
sys.path.insert(0,os.path.dirname(__file__))
import fetch_feed as F
F.flow()
print(json.dumps(F.LOG,ensure_ascii=False))
