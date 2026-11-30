"""فئات المستثمرين (مصريين/عرب/أجانب × أفراد/مؤسسات). المصدر الرسمي (egx.com.eg) بيرفض سيرفرات الاستضافة،
فبنقرأ نفس الأرقام من foudalens.com (بيعيد نشر أرقام البورصة) ونطابقها مع الموقع الرسمي."""
import json
import re
import time
from datetime import datetime
import requests
from fastapi import APIRouter, HTTPException

router = APIRouter()
SRC = "https://foudalens.com/en/trading-summary"
HDR = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
       "Accept": "text/html", "Accept-Language": "en,ar;q=0.8"}
NATK = {"Egyptians": "eg", "Arab": "ar", "Non-Arab Foreigners": "fo"}
TYPK = {"Individuals": "ind", "Institutions": "inst"}
_cache = [0.0, None]
TTL = 120


def _obj_around(h, key):
    i = h.find(key)
    if i < 0:
        return None
    d, j = 0, i
    while j > 0:
        j -= 1
        c = h[j]
        if c == "}":
            d += 1
        elif c == "{":
            if d == 0:
                break
            d -= 1
    d, k = 0, j
    while k < len(h):
        c = h[k]
        if c == "{":
            d += 1
        elif c == "}":
            d -= 1
            if d == 0:
                break
        k += 1
    return json.loads(h[j:k + 1])


def _v(x):
    return {"b": round(x.get("buyValue") or 0), "s": round(x.get("sellValue") or 0), "n": round(x.get("netValue") or 0)}


def _nat(lst):
    return {NATK[x["name"]]: _v(x) for x in lst if x.get("name") in NATK}


def _mx(lst):
    out = {"ind": {}, "inst": {}}
    for x in lst:
        n, t = NATK.get(x.get("nationalityEn")), TYPK.get(x.get("typeEn"))
        if n and t:
            out[t][n] = _v(x)
    return out


def fetch():
    r = requests.get(SRC, headers=HDR, timeout=25)
    if r.status_code != 200:
        raise HTTPException(502, f"source HTTP {r.status_code}")
    h = r.text.replace('\\"', '"').replace("\\\\u0026", "&")
    o = _obj_around(h, '"matrix"')
    if not o:
        raise HTTPException(502, "source format changed")
    m = re.search(r"(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), (\d{1,2}) (\w+) (\d{4})", r.text)
    day = None
    if m:
        try:
            day = datetime.strptime(" ".join(m.groups()), "%d %B %Y").strftime("%Y-%m-%d")
        except Exception:
            pass
    allm, stk = _mx(o.get("matrix", [])), _mx(o.get("matrixStocks", []))
    res = {"ts": int(time.time()), "day": day, "src": "foudalens.com",
           "all": {"nat": _nat(o.get("byNationality", [])), **allm},
           "stocks": {"nat": {k: {"b": allm["ind"][k]["b"] - 0, "s": 0, "n": 0} for k in ()}, **stk},
           "bonds": _nat(o.get("bonds", [])), "bills": _nat(o.get("bills", []))}
    # إجمالي الأسهم لكل جنسية = أفراد + مؤسسات
    res["stocks"]["nat"] = {k: {f: stk["ind"].get(k, {}).get(f, 0) + stk["inst"].get(k, {}).get(f, 0) for f in ("b", "s", "n")}
                            for k in ("eg", "ar", "fo")}
    return res


@router.get("/api/investors")
def investors():
    ts, hit = _cache
    if hit and time.time() - ts < TTL:
        return hit
    try:
        res = fetch()
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(502, "source error: " + type(e).__name__ + " " + str(e)[:120])
    _cache[0], _cache[1] = time.time(), res
    return res
