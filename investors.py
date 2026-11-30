"""فئات المستثمرين: بيانات رسمية من موقع البورصة المصرية (GetInvestorTables) لجلسة التداول الحالية."""
import time
import requests
from fastapi import APIRouter, HTTPException

router = APIRouter()
URL = "https://www.egx.com.eg/WebService.asmx/GetInvestorTables"
HDR = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
       "Accept": "application/json, text/plain, */*", "Accept-Language": "ar,en;q=0.8",
       "Referer": "https://www.egx.com.eg/ar/InvestorsTypeCharts.aspx"}
NAT = {"مصريين": "eg", "عرب": "ar", "أجانب": "fo", "اجانب": "fo"}
GROUP = {"1": "all", "2": "ind", "3": "inst"}
_cache = {}
TTL = 60


def _get(sb):
    c = _cache.get(sb)
    if c and time.time() - c[0] < TTL:
        return c[1]
    try:
        r = requests.get(URL, params={"Lang": "ar", "SB": sb}, headers=HDR, timeout=20)
    except Exception as e:
        raise HTTPException(502, "EGX connect: " + type(e).__name__ + " " + str(e)[:150])
    if r.status_code != 200:
        raise HTTPException(502, f"EGX HTTP {r.status_code}")
    try:
        rows = r.json()
    except Exception:
        raise HTTPException(502, "EGX non-json: " + r.text[:120].replace("\n", " "))
    out = {"all": {}, "ind": {}, "inst": {}}
    for x in rows:
        g, n = GROUP.get(str(x.get("Group"))), NAT.get(str(x.get("Type", "")).strip())
        if g and n:
            out[g][n] = {"b": x.get("Buy") or 0, "s": x.get("Sell") or 0, "n": x.get("Net") or 0}
    res = {"sb": sb, "ts": int(time.time()), "d": out}
    _cache[sb] = (time.time(), res)
    return res


@router.get("/api/investors")
def investors(sb: str = "1"):
    if sb not in ("1", "2", "3", "4"):
        raise HTTPException(400, "sb")
    return _get(sb)
