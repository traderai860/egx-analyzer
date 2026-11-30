"""فاحص الأسهم: لقطة واحدة لكل أسهم EGX من ماسح TradingView (أداء، حجم، 52 أسبوع، مؤشرات فنية)."""
import time
import requests
from fastapi import APIRouter, HTTPException

router = APIRouter()
SCAN_URL = "https://scanner.tradingview.com/egypt/scan"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"}
COLS = ["name", "type", "close", "change", "volume", "average_volume_30d_calc",
        "Perf.W", "Perf.1M", "Perf.3M", "Perf.6M", "Perf.YTD", "Perf.Y",
        "price_52_week_high", "price_52_week_low",
        "RSI", "Stoch.K", "Stoch.D", "ADX", "ADX+DI", "ADX-DI", "MACD.macd", "MACD.signal",
        "SMA20", "SMA50", "SMA200", "EMA20", "EMA50", "EMA200", "Recommend.All", "sector"]
# اسم قصير لكل عمود في الرد (الرد بيتحمل مرة كل دقيقة لكل المستخدمين، فنصغره)
KEY = {"close": "c", "change": "ch", "volume": "v", "average_volume_30d_calc": "av",
       "Perf.W": "pw", "Perf.1M": "p1", "Perf.3M": "p3", "Perf.6M": "p6", "Perf.YTD": "py", "Perf.Y": "p12",
       "price_52_week_high": "h", "price_52_week_low": "l", "RSI": "rsi", "Stoch.K": "sk", "Stoch.D": "sd",
       "ADX": "adx", "ADX+DI": "dip", "ADX-DI": "dim", "MACD.macd": "mac", "MACD.signal": "sig",
       "SMA20": "s20", "SMA50": "s50", "SMA200": "s200", "EMA20": "e20", "EMA50": "e50", "EMA200": "e200",
       "Recommend.All": "tv", "sector": "sec"}
_cache = [0.0, None]
TTL = 60


def _num(v):
    if isinstance(v, float):
        if v != v or v in (float("inf"), float("-inf")):
            return None
        return round(v, 4)
    return v


@router.get("/api/screener")
def screener():
    ts, hit = _cache
    if hit and time.time() - ts < TTL:
        return hit
    try:
        r = requests.post(SCAN_URL, json={"columns": COLS, "range": [0, 1000]}, headers=UA, timeout=20)
        r.raise_for_status()
        rows = {}
        for d in r.json().get("data", []):
            v = dict(zip(COLS, d["d"]))
            sym = d["s"].split(":")[1]
            if v.get("type") != "stock" or "-" in sym:
                continue
            rows[sym] = {KEY[k]: _num(v[k]) for k in KEY}
        out = {"t": int(time.time()), "rows": rows}
        if rows:
            _cache[0], _cache[1] = time.time(), out
        return out
    except Exception as e:
        if hit:
            return hit
        raise HTTPException(502, f"تعذر جلب بيانات الفاحص: {e}")
