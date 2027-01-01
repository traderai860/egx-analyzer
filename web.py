"""موقع ويب لتحليل البورصة المصرية. يستخدم نفس منطق التحليل بتاع البوت وبيانات TradingView."""
import asyncio, time, math, json
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
try:
    from dotenv import load_dotenv; load_dotenv()
except ImportError:
    pass
import bot, tv_data, time_analysis

app = FastAPI(title="EGX Analyzer")

from fastapi.middleware.gzip import GZipMiddleware
app.add_middleware(GZipMiddleware, minimum_size=1024)
import screener
app.include_router(screener.router)
import investors
app.include_router(investors.router)
STATIC = Path(__file__).parent / "static"
_cache: dict = {}
TTL = 300


def _clean(o):
    if isinstance(o, dict): return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)): return [_clean(v) for v in o]
    if hasattr(o, "item"): o = o.item()
    if isinstance(o, float) and (math.isnan(o) or math.isinf(o)): return None
    return o


_df_cache = {}
# إعادة تشغيل الشموع: بيانات يومية أطول للتحليل لحد تاريخ معيّن (تتحسب مرة لكل سهم)
_rp_df_cache: dict = {}


def _rp_df(sym: str):
    """شموع يومية أطول من اللي التحليل العادي بيستخدمها، عشان إعادة التشغيل ترجع لورا أكتر."""
    hit = _rp_df_cache.get(sym)
    if hit is not None:
        return hit
    df = None
    try:
        df = bot._clean_ohlcv(tv_data.fetch_tv_history(sym.replace(".CA", ""), bars=1200))
    except Exception:
        df = None
    if df is None or len(df) < 60:
        df = bot.fetch_data(sym)
    if df is not None:
        _rp_df_cache[sym] = df
    return df


def _cut(df, to: str):
    """قص البيانات على تاريخ (YYYY-MM-DD): الشموع لحد اليوم ده بس — التحليل على الشموع الظاهرة."""
    if not to or df is None:
        return df
    try:
        return df[[str(d)[:10] <= to for d in df.index]]
    except Exception:
        return df


_tier_lock = __import__("threading").Lock()
_tier_running = [False]


def _warm_tiers():
    """يحسب تصنيف السيولة في الخلفية مرة واحدة، من غير ما يوقف التحليل."""
    if bot._LIQUIDITY_TIER_CACHE.get("tiers") or _tier_running[0]:
        return
    with _tier_lock:
        if _tier_running[0]:
            return
        _tier_running[0] = True

    def _run():
        try:
            bot.build_liquidity_tiers(bot.EGYPTIAN_STOCKS)
        except Exception:
            pass
        finally:
            _tier_running[0] = False
    __import__("threading").Thread(target=_run, daemon=True).start()


def _tiers_ready(wait=20):
    """Single-stock endpoints must not rebuild the liquidity tiers (about 295 data fetches, minutes) inside the request.
    Use the cache when there is one (stale is fine), refresh in the background, and wait only a bounded time on a cold start."""
    c = bot._LIQUIDITY_TIER_CACHE
    ts = c.get("computed_at")
    stale = ts is None or (__import__("datetime").datetime.now() - ts).total_seconds() > bot._LIQUIDITY_TIER_TTL_HOURS * 3600
    if stale and not _tier_running[0]:
        _tier_running[0] = True

        def _run():
            try:
                bot.build_liquidity_tiers(bot.EGYPTIAN_STOCKS)
            except Exception:
                pass
            finally:
                _tier_running[0] = False
        __import__("threading").Thread(target=_run, daemon=True).start()
    t0 = time.time()
    while not c.get("tiers") and _tier_running[0] and time.time() - t0 < wait:
        time.sleep(0.5)


def _analyze(sym: str, to: str = ""):
    sym = sym.upper().replace(".CA", "") + ".CA"
    if not to:
        hit = _cache.get(sym)
        if hit and time.time() - hit[0] < TTL:
            return hit[1]
    df = _rp_df(sym) if to else bot.fetch_data(sym)
    if df is None:
        raise HTTPException(404, f"لا توجد بيانات لـ {sym}")
    if to:
        df = _cut(df, to)
        if df is None or len(df) < 60:
            raise HTTPException(400, "مفيش شموع كفاية قبل التاريخ ده للتحليل")
    _warm_tiers()
    ind = bot.calculate_indicators(df)
    kl = bot.find_key_levels(df)
    rec = bot.generate_recommendation(df, ind, kl, symbol=sym)
    candles = [{"time": d.strftime("%Y-%m-%d"), "open": r.Open, "high": r.High,
                "low": r.Low, "close": r.Close, "value": r.Volume}
               for d, r in df.tail(250).iterrows()]
    out = _clean({"symbol": sym.replace(".CA", ""), "name": bot.EGYPTIAN_STOCKS.get(sym, sym),
                  "indicators": ind, "levels": kl, "recommendation": rec, "candles": candles})
    if not to:  # إعادة التشغيل بتتحسب كل مرة على القص، مش بتتخزن في كاش التحليل العادي
        _cache[sym] = (time.time(), out)
        _df_cache[sym] = df
    return out


_stocks_cache = [0, []]


def _bundled_stocks():
    """لقطة محفوظة من ماسح TradingView لكل أسهم EGX (تتحدث مع كل نشر)."""
    try:
        import json as _json
        with open(Path(__file__).parent / "egx_stocks.json", encoding="utf-8") as fh:
            return _json.load(fh)
    except Exception:
        return []


@app.get("/api/stocks")
def stocks():
    """قائمة كل أسهم البورصة المصرية من TradingView (مع الأسماء العربية المعروفة)،
    وترجع للقطة المحفوظة ثم للقائمة الثابتة لو الماسح تعذر."""
    ts, cached = _stocks_cache
    res = cached if (cached and time.time() - ts < 3600) else _stocks_build()
    return tv_data.INDICES + [s for s in res if s["symbol"] not in {i["symbol"] for i in tv_data.INDICES}]


def _stocks_build():
    ar = {k.replace(".CA", ""): v for k, v in bot.EGYPTIAN_STOCKS.items()}
    out = []
    try:
        full = tv_data.fetch_tv_all_stocks()
        if full:
            out = [{"symbol": s["symbol"], "name": ar.get(s["symbol"], s["name_en"])} for s in full]
            known = {s["symbol"] for s in full}
            out += [{"symbol": k, "name": v} for k, v in ar.items() if k not in known]
    except Exception as e:
        print("stocks: live scanner failed:", e)
    if not out:
        out = _bundled_stocks()
    if not out:
        out = [{"symbol": k, "name": v} for k, v in ar.items()]
    _stocks_cache[0], _stocks_cache[1] = time.time(), out
    return out


@app.get("/api/analyze/{symbol}")
async def analyze(symbol: str, to: str = ""):
    # to=YYYY-MM-DD: إعادة تشغيل الشموع — التحليل على الشموع لحد اليوم ده بس
    return await asyncio.to_thread(_analyze, symbol, to)


@app.get("/api/ai-diag")
async def ai_diag(key: str = "", model: str = "", think: str = ""):
    if not _is_admin_key(key):
        return {"error": "forbidden"}
    out = {"provider": bot.AI_PROVIDER, "key_set": bool(bot.GEMINI_API_KEY or bot.GROQ_API_KEY),
           "models": list(bot.GEMINI_MODELS), "last_error": bot.LAST_AI_ERR}
    if model:
        import time as _t
        t0 = _t.time()
        bot.LAST_AI_MODEL = ""
        old = bot.GEMINI_MODELS
        bot.GEMINI_MODELS = (model,)
        try:
            r = await asyncio.to_thread(bot._groq_completion, messages=[{"role": "user", "content": "اكتب جملتين عن البنك التجاري الدولي"}], max_tokens=200, temperature=0.3)
            out["test"] = (r.text or "")[:100]
        except Exception as e:
            out["test_error"] = str(e)[:300]
        finally:
            bot.GEMINI_MODELS = old
        out["secs"] = round(_t.time() - t0, 1)
        return out
    try:
        lm = await asyncio.to_thread(lambda: bot.requests.get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", headers={"x-goog-api-key": bot.GEMINI_API_KEY}, timeout=30))
        out["list_status"] = lm.status_code
        out["available"] = [m["name"].split("/")[-1] for m in (lm.json().get("models") or []) if "generateContent" in m.get("supportedGenerationMethods", [])]
    except Exception as e:
        out["list_error"] = f"{type(e).__name__}"[:80]
    try:
        r = await asyncio.to_thread(bot._groq_completion, messages=[{"role": "user", "content": "قول مرحبا"}], max_tokens=20, temperature=0.2)
        out["test"] = (r.text or "")[:80]; out["model"] = bot.LAST_AI_MODEL
    except Exception as e:
        out["test_error"] = f"{type(e).__name__}: {e}"[:400]
    return out


@app.get("/api/ai/{symbol}")
async def ai(symbol: str):
    if not bot.groq_client:
        return {"text": "⚠️ التحليل بالـ AI مش مفعّل: ضيف "+bot.AI_KEY_NAME+" في ملف .env"}
    a = await asyncio.to_thread(_analyze, symbol)
    sym = a["symbol"] + ".CA"
    df = _df_cache.get(sym)
    if df is None:
        df = await asyncio.wait_for(asyncio.to_thread(bot.fetch_data, sym), 40)
    ind = bot.calculate_indicators(df)
    kl = bot.find_key_levels(df)
    rec = bot.generate_recommendation(df, ind, kl, symbol=sym)
    try:
        text = await bot.ai_analysis(a["name"], ind, kl, rec, df)
    except Exception as e:
        text = f"⚠️ فشل التحليل بالـ AI: {e}"
    return {"text": text}


_snap_cache = {"t": 0.0, "data": {}, "err": ""}


async def _snapshot_data():
    """لقطة TradingView مع محاولة إعادة محدودة وكاش لآخر لقطة ناجحة: انقطاع المصدر مايكسرش الماسح."""
    syms = [k.replace(".CA", "") for k in bot.EGYPTIAN_STOCKS]
    out = {}
    err = ""
    for i in range(0, len(syms), 100):
        try:
            part = await asyncio.to_thread(tv_data.fetch_tv_snapshot, syms[i:i + 100])
            if part:
                out.update(part)
        except Exception as e:
            err = f"{type(e).__name__}: {str(e)[:160]}"
            break
    now = time.time()
    if out:
        _snap_cache.update(t=now, data=out, err=err)
        return out
    if _snap_cache["data"] and now - _snap_cache["t"] < 600:  # آخر لقطة ناجحة (10 دقايق)
        _snap_cache["err"] = err or _snap_cache["err"]
        return _snap_cache["data"]
    _snap_cache["err"] = err or _snap_cache["err"]
    return {}


@app.get("/api/snapshot")
async def snapshot():
    data = await _snapshot_data()
    return Response(content=json.dumps(_clean(data)), media_type="application/json",
                    headers={"x-tv-err": ((_snap_cache["err"] or "none")[:180])})


@app.get("/api/time/{symbol}")
async def time_api(symbol: str, to: str = ""):
    sym = symbol.upper().replace(".CA", "") + ".CA"
    df = await asyncio.to_thread(_rp_df, sym) if to else await asyncio.to_thread(bot.fetch_data, sym)
    if df is None:
        raise HTTPException(404, f"لا توجد بيانات لـ {sym}")
    if to:
        df = _cut(df, to)
        if df is None or len(df) < 60:
            raise HTTPException(400, "مفيش شموع كفاية قبل التاريخ ده للتحليل الزمني")
    return _clean(await asyncio.to_thread(time_analysis.analyze, df))


_bars_cache: dict = {}
# how many candles to ask TradingView for, per timeframe. These sit just above what the source
# actually holds, so the chart gets the whole history it can: ~5.1k bars of 5m (about two months),
# ~5.9k of 1h (back to 2022), ~6.2k daily (back to 2001) and ~1.3k weekly.
TF_MAP = {"5": ("5", 6000), "15": ("15", 6000), "30": ("30", 6000), "60": ("60", 7000),
          "240": ("240", 7000), "D": ("1D", 8000), "W": ("1W", 2000), "M": ("1M", 400)}


def _bar_time(ts, tf):
    """Daily bars from the fallback source carry a midnight index; put them at the EGX open like TradingView does."""
    if tf == "D":
        try:
            from datetime import datetime
            from zoneinfo import ZoneInfo
            d = ts.date() if hasattr(ts, "date") else ts
            return int(datetime(d.year, d.month, d.day, 10, 0, tzinfo=ZoneInfo("Africa/Cairo")).timestamp())
        except Exception:
            pass
    return int(ts.timestamp())


# --- USD/LYD parallel-market rate (unofficial). A third-party page is the only source; it is cached hard so
# the site never polls someone else's server on every page load, and the last good set is served if it is down.
LYD_SYM = "USDLYD-P"
LYD_TF = {"5": 300, "15": 900, "30": 1800, "60": 3600, "240": 14400, "D": 86400, "W": 604800}
LYD_URL = "https://158.220.74.168.nip.io/prochart/api/candles?tf={}"
LYD_TTL = 900  # 15 minutes between refreshes from the source
_lyd_cache = {}  # tf -> (fetched_at, bars)


def _lyd_fetch(tf):
    """One timeframe from the parallel-market source. Returns (bars, error)."""
    secs = LYD_TF.get(tf)
    if not secs:
        return None, "الفريم ده مش متاح للدولار/الدينار الليبي"
    try:
        r = _rq.get(LYD_URL.format(secs), timeout=12,
                    headers={"User-Agent": "Mozilla/5.0 (EGX Analyzer site)"})
        r.raise_for_status()
        raw = r.json()
    except Exception as ex:
        return None, "مصدر سعر السوق الموازي مش بيرد دلوقتي (" + type(ex).__name__ + ")"
    bars = []
    for x in (raw if isinstance(raw, list) else []):
        try:
            t = int(x["time"])
            o, h, l, c = (float(x[k]) for k in ("open", "high", "low", "close"))
        except Exception:
            continue
        if not all(math.isfinite(v) for v in (o, h, l, c)):
            continue
        bars.append({"time": t, "open": o, "high": h, "low": l, "close": c, "value": 0})
    bars.sort(key=lambda b: b["time"])
    if not bars:
        return None, "مصدر سعر السوق الموازي رجع بيانات فاضية"
    return bars, ""


def _lyd_bars(tf):
    """Served from cache for LYD_TTL; a failed refresh falls back to the last good set, and only a
    request with no cache at all raises, so the page can say plainly that the source is unreachable."""
    now = time.time()
    hit = _lyd_cache.get(tf)
    if hit and now - hit[0] < LYD_TTL:
        return {"symbol": LYD_SYM, "tf": tf, "bars": hit[1]}
    bars, err = _lyd_fetch(tf)
    if bars:
        _lyd_cache[tf] = (now, bars)
        return {"symbol": LYD_SYM, "tf": tf, "bars": bars}
    if hit:
        return {"symbol": LYD_SYM, "tf": tf, "bars": hit[1], "stale": True, "note": err}
    raise HTTPException(404, err or "سعر السوق الموازي مش متاح دلوقتي")


# --- Binance crypto pairs (public market data, no key). api.binance.com answers 451 from cloud/US
# locations, so Binance's public data host is tried first and the API hosts are only fallbacks.
BN_TF = {"5": "5m", "15": "15m", "30": "30m", "60": "1h", "240": "4h", "D": "1d", "W": "1w", "M": "1M"}
BN_BASES = ["https://data-api.binance.vision", "https://api.binance.com", "https://api1.binance.com",
            "https://api2.binance.com", "https://api3.binance.com"]
BN_TTL = 600  # 10 minutes for the pair list
_bn_base = [None]  # the host that answered last, tried first next time
_bn_bars_cache = {}  # (symbol, tf) -> (fetched_at, bars)
_bn_sym_cache = {"t": 0, "listed": [], "all": [], "err": "", "set": set()}


def _bn_get(path, timeout=6):
    """GET on the first Binance host that answers; remembers it for the next call."""
    order = ([_bn_base[0]] if _bn_base[0] else []) + [b for b in BN_BASES if b != _bn_base[0]]
    err = ""
    for base in order:
        try:
            r = _rq.get(base + path, timeout=timeout,
                        headers={"User-Agent": "Mozilla/5.0 (EGX Analyzer site)"})
            if r.status_code == 200:
                _bn_base[0] = base
                return r.json(), ""
            if r.status_code == 400:
                # a real answer from the API (bad symbol, bad interval): stop hopping hosts
                msg = ""
                try:
                    msg = (r.json() or {}).get("msg") or ""
                except Exception:
                    pass
                return None, "بينانس رفضت الطلب: " + (msg or "رمز غير صحيح")
            err = "HTTP " + str(r.status_code)
        except Exception as ex:
            err = type(ex).__name__
    return None, "مصدر بينانس مش بيرد دلوقتي (" + err + ")"


def _bn_symbols():
    """USDT pairs ranked by 24h quote volume: the top ones get listed, the rest stay searchable."""
    now = time.time()
    c = _bn_sym_cache
    if c["all"] and now - c["t"] < BN_TTL:
        return c
    info, err = _bn_get("/api/v3/exchangeInfo")
    if not info:
        if c["all"]:
            return c
        c["err"] = err
        return c
    tick, _e = _bn_get("/api/v3/ticker/24hr")
    vol, px = {}, {}
    for t in (tick or []):
        try:
            vol[t["symbol"]] = float(t.get("quoteVolume") or 0)
            px[t["symbol"]] = (float(t.get("lastPrice") or 0), float(t.get("priceChangePercent") or 0))
        except Exception:
            pass
    rows = []
    for s in info.get("symbols", []):
        if s.get("quoteAsset") != "USDT" or s.get("status") != "TRADING":
            continue
        if not s.get("isSpotTradingAllowed"):
            continue
        # كل أزواج USDT المتاحة للتداول بتتضمن: أزواج الستيبل والرموز غير اللاتينية
        # الاتنين بيشتغلوا على endpoint الشموع (اتأكدنا من كل واحد فيهم واحد واحد).
        last_px, chg = px.get(s["symbol"], (0.0, 0.0))
        rows.append({"symbol": s["symbol"], "name": s["baseAsset"] + "/USDT",
                     "v": vol.get(s["symbol"], 0.0), "c": last_px, "ch": chg})
    rows.sort(key=lambda r: -r["v"])
    c.update({"t": now, "listed": rows[:48], "all": rows, "err": "",
               "set": {r["symbol"] for r in rows}})
    return c


BN_2020 = 1577836800000  # 2020-01-01 00:00 UTC in ms: how far back the daily/weekly history goes
# pages of 1000 candles to pull per interval: daily reaches 2020, weekly too, intraday takes
# as much as is sensible to hold in a browser (about two pages).
BN_PAGES = {"5m": 2, "15m": 2, "30m": 2, "1h": 2, "4h": 2, "1d": 4, "1w": 2, "1M": 1}


def _bn_bars(sym, tf):
    iv = BN_TF.get(tf)
    if not iv:
        raise HTTPException(400, "الفريم ده مش متاح للكريبتو")
    key = (sym, tf)
    now = time.time()
    ttl = 300 if iv in ("1d", "1w") else 60
    hit = _bn_bars_cache.get(key)
    if hit and now - hit[0] < ttl:
        return {"symbol": sym, "tf": tf, "bars": hit[1], "from": hit[1][0]["time"] if hit[1] else None}
    want_2020 = iv in ("1d", "1w")
    pages = BN_PAGES.get(iv, 2)
    got, end, err = [], None, ""
    for _ in range(pages):
        q = "/api/v3/klines?symbol=" + sym + "&interval=" + iv + "&limit=1000"
        if end:
            q += "&endTime=" + str(end)
        raw, e = _bn_get(q)
        if not raw:
            err = e or err
            break
        chunk = []
        for k in raw:
            try:
                chunk.append({"time": int(k[0]) // 1000, "open": float(k[1]), "high": float(k[2]),
                              "low": float(k[3]), "close": float(k[4]), "value": float(k[5])})
            except Exception:
                continue
        if not chunk:
            break
        got = chunk + got
        first = int(raw[0][0])
        if want_2020 and first <= BN_2020:
            break
        if len(chunk) < 1000:
            break
        end = first - 1
    bars, seen = [], set()
    for b in got:
        if b["time"] in seen:
            continue
        seen.add(b["time"])
        bars.append(b)
    bars.sort(key=lambda b: b["time"])
    if bars:
        _bn_bars_cache[key] = (now, bars)
        return {"symbol": sym, "tf": tf, "bars": bars, "from": bars[0]["time"]}
    if hit:
        return {"symbol": sym, "tf": tf, "bars": hit[1], "stale": True,
                "note": err or "بيانات فاضية", "from": hit[1][0]["time"] if hit[1] else None}
    raise HTTPException(404, err or ("مفيش بيانات لـ " + sym))


@app.on_event("startup")
def _warm_crypto():
    """قائمة الأزواج بتتجاب مرة عند التشغيل عشان أول زائر ما يستناش بينانس."""
    import threading
    def _go():
        try:
            _bn_symbols()
        except Exception:
            pass
    threading.Thread(target=_go, daemon=True).start()


@app.get("/api/crypto")
async def crypto_pairs():
    """The crypto group for the symbol list: top pairs by volume, plus every USDT pair for search."""
    c = await asyncio.to_thread(_bn_symbols)
    if not c.get("all"):
        raise HTTPException(404, c.get("err") or "قائمة الكريبتو مش متاحة دلوقتي")
    return {"listed": [{"symbol": r["symbol"], "name": r["name"], "c": r.get("c"), "ch": r.get("ch")}
                       for r in c["listed"]],
            "all": [{"symbol": r["symbol"], "name": r["name"], "c": r.get("c"), "ch": r.get("ch")}
                    for r in c["all"]],
            "src": _bn_base[0] or ""}


_bn_q_cache = {"t": 0, "q": {}}


@app.get("/api/crypto/quotes")
async def crypto_quotes():
    """آخر سعر وتغير 24 ساعة لكل أزواج USDT — بيتحدث كل دقيقة، عشان اللستة تعرض أرقام بينانس نفسها."""
    if _bn_q_cache["q"] and time.time() - _bn_q_cache["t"] < 60:
        return _bn_q_cache["q"]
    tick, err = await asyncio.to_thread(_bn_get, "/api/v3/ticker/24hr")
    if not tick:
        if _bn_q_cache["q"]:
            return _bn_q_cache["q"]
        raise HTTPException(503, err or "أسعار بينانس مش متاحة دلوقتي")
    out = {}
    for t in tick:
        try:
            sym = t.get("symbol") or ""
            if not sym.endswith("USDT"):
                continue
            out[sym] = {"c": float(t.get("lastPrice") or 0), "ch": float(t.get("priceChangePercent") or 0)}
        except Exception:
            continue
    _bn_q_cache["t"], _bn_q_cache["q"] = time.time(), out
    return out


def _to_months(daily):
    """A month candle built from the daily ones: open of the first day, high/low of the month,
    close of the last day, volumes added up. TradingView's monthly series is not always there."""
    out, cur = [], None
    for b in daily:
        t = time.gmtime(b["time"])
        k = (t.tm_year, t.tm_mon)
        if cur is None or cur["_k"] != k:
            if cur:
                out.append(cur)
            cur = {"_k": k, "time": b["time"], "open": b["open"], "high": b["high"],
                   "low": b["low"], "close": b["close"], "value": b.get("value") or 0}
        else:
            cur["high"] = max(cur["high"], b["high"])
            cur["low"] = min(cur["low"], b["low"])
            cur["close"] = b["close"]
            cur["value"] = (cur["value"] or 0) + (b.get("value") or 0)
    if cur:
        out.append(cur)
    for x in out:
        x.pop("_k", None)
    return out


@app.get("/api/bars/{symbol}")
async def bars(symbol: str, tf: str = "D"):
    if tf not in TF_MAP:
        raise HTTPException(400, "إطار غير مدعوم")
    sym = symbol.upper().replace(".CA", "")
    if sym == LYD_SYM:
        return await asyncio.to_thread(_lyd_bars, tf)
    if sym.endswith("USDT"):
        if not _bn_sym_cache.get("set"):
            try:  # أول طلب قبل ما حد يفتح القايمة: نجيب قائمة الأزواج عشان نعرف ده كريبتو ولا لأ
                await asyncio.to_thread(_bn_symbols)
            except Exception:
                pass
        st = _bn_sym_cache.get("set", ())
        if st and sym not in st:
            # ممكن يكون زوج جديد اتضاف على بينانس بعد آخر تحديث للقايمة: نحدّثها مرة ونجرب تاني
            _bn_sym_cache["t"] = 0
            try:
                await asyncio.to_thread(_bn_symbols)
            except Exception:
                pass
            st = _bn_sym_cache.get("set", ())
        if sym in st or (not st and len(sym) > 6):
            return await asyncio.to_thread(_bn_bars, sym, tf)
    key = (sym, tf)
    hit = _bars_cache.get(key)
    if hit and time.time() - hit[0] < 45:
        return hit[1]
    if hit:
        # نسخة قديمة موجودة: بنرجّعها فوراً والتحميل الجديد بيكمل في الخلفية، فالصفحة ماتستناش المصدر
        if key not in _bars_refreshing:
            _bars_refreshing.add(key)
            asyncio.create_task(_bars_refresh(key, sym, tf))
        return hit[1]
    out = await _bars_fetch(sym, tf, key)
    if out is None:
        raise HTTPException(404, f"لا توجد بيانات لـ {sym} على إطار {tf}")
    return out


_bars_refreshing = set()
BARS_TV_TIMEOUT = 8.0    # حد أقصى لنداء TradingView
BARS_FB_TIMEOUT = 12.0   # حد أقصى للبديل (yfinance)


async def _bars_fetch(sym, tf, key=None):
    """جلب شموع من المصدر بحدود زمنية صريحة: مفيش طلب بيفضل معلّق لحد ما المصدر يرد."""
    mon = tf == "M"
    iv, n = TF_MAP["D"] if mon else TF_MAP[tf]
    data = None
    for attempt in range(2):
        try:
            data = await asyncio.wait_for(asyncio.to_thread(tv_data.fetch_tv_bars, sym, iv, n), timeout=BARS_TV_TIMEOUT)
        except Exception:
            data = None
        if data:
            break
    if not data and (mon or tf in ("D", "W")):
        # TradingView رفض الطلب من السيرفر ده: نستخدم نفس بيانات التحليل اليومية
        df = None
        try:
            df = await asyncio.wait_for(asyncio.to_thread(bot.fetch_data, sym), timeout=BARS_FB_TIMEOUT)
        except Exception:
            df = None
        if df is not None and len(df):
            data = [{"time": _bar_time(ts, tf), "open": float(r["Open"]), "high": float(r["High"]),
                     "low": float(r["Low"]), "close": float(r["Close"]), "value": float(r["Volume"] or 0)}
                    for ts, r in df.iterrows()]
    if not data:
        return None
    if mon:
        data = _to_months(data)
    out = {"symbol": sym, "tf": tf, "bars": data, "from": data[0]["time"] if data else None}
    if key is not None:
        _bars_cache[key] = (time.time(), out)
    return out


async def _bars_refresh(key, sym, tf):
    try:
        out = await _bars_fetch(sym, tf, key)
        if out is not None:
            _bars_cache[key] = (time.time(), out)
    except Exception:
        pass
    finally:
        _bars_refreshing.discard(key)


_quotes_cache = [0, {}]


@app.get("/api/quotes")
async def quotes():
    """سعر وتغير لكل أسهم EGX لقائمة المتابعة (من ماسح TradingView، تأخير حوالي 15 دقيقة)."""
    if _quotes_cache[1] and time.time() - _quotes_cache[0] < 60:
        return _quotes_cache[1]
    syms = [s["symbol"] for s in (stocks() or [])]
    def _get():
        return tv_data.fetch_tv_quotes_ws(syms)
    try:
        out = _clean(await asyncio.to_thread(_get))
        _quotes_cache[0], _quotes_cache[1] = time.time(), out
        return out
    except Exception:
        return _quotes_cache[1]


@app.get("/api/scan")
async def scan(direction: str = "long", limit: int = 10):
    snap = await _snapshot_data()
    ranked = sorted(snap.items(), key=lambda kv: (kv[1].get("Recommend.All") or 0),
                    reverse=(direction == "long"))[:max(limit * 2, 10)]
    res = []
    for sym, _ in ranked:
        try:
            a = await asyncio.to_thread(_analyze, sym)
        except Exception:
            continue
        r = a["recommendation"]
        if r["direction"] == direction:
            row = {"symbol": sym, "name": a["name"], "score": r["score"], "entry": r["entry"],
                   "stop_loss": r["stop_loss"], "target1": r["target1"], "rr1": r["rr1"]}
            try:  # priority star: Wyckoff event + low volatility, computed from the candles we already have
                _cdf = _pd.DataFrame(a.get("candles") or [])
                if len(_cdf) > 20:
                    _cdf = _cdf.rename(columns={"open": "Open", "high": "High", "low": "Low", "close": "Close", "value": "Volume"})
                    _w = bot.detect_wyckoff(_cdf, sym)
                    _ap = _atr_pct(_cdf)
                    row["atr_pct"] = _ap
                    row["wyckoff_phase"] = (_w or {}).get("phase")
                    row["wyckoff_score"] = (_w or {}).get("score")
                    row["priority"] = bool(_is_wyk_event(_w) and _ap is not None and _ap <= _prio_cap("1D"))
            except Exception as _e:
                print("scan priority error:", sym, _e, flush=True)
            res.append(row)
    return sorted(res, key=lambda x: (not x.get("priority"), -abs(x["score"])))[:limit]


# ---------- شات AI يشوف المؤشرات ----------
import os, requests as _rq
CHAT_MODELS = [m for m in dict.fromkeys([
    os.environ.get("GEMINI_CHAT_MODEL", ""),
    "gemini-3.5-flash", "gemini-3-flash-preview", "gemma-4-31b-it", "gemini-3.1-flash-lite", "gemini-3.1-pro-preview"]) if m]
CHAT_SYSTEM = (
    "انت محلل فني خبير في البورصة المصرية (EGX) جوه موقع للشارت. بتكلم المستخدم بالمصري الواضح وبشكل مختصر ومنظم. "
    "هتستلم مع كل رسالة لقطة من الشارت (السهم، الفريم، آخر الشموع، SMA/EMA/RSI، توصية النظام، التحليل الزمني، "
    "وحالة مؤشر Gann الكواكب: نقطة الارتكاز ووحدة السعر وأسعار كل كوكب الحالية والمستقبلية). "
    "اعتمد على الأرقام اللي في اللقطة بس، ولو رقم مش موجود قول إنه مش موجود ومتخترعوش. "
    "ربط بين المؤشرات (اتجاه، زخم، دعم ومقاومة، خطوط الكواكب القريبة من السعر) وادي سيناريوهات واضحة مع مستويات دخول ووقف وأهداف لما يكون منطقي، "
    "ووضح إن تحويل الدرجات لسعر في Gann أسلوب تجريبي مش دليل علمي. التحليل للمعلومات فقط وليس نصيحة مالية، قولها في سطر واحد في الآخر.")



# ---------- نماذج مجانية احتياطية (OpenAI-compatible) بدون كارت ----------
def _free_providers():
    L = []
    if os.environ.get("GROQ_API_KEY"):
        for m in ("qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"):
            L.append(("Groq/" + m, "https://api.groq.com/openai/v1/chat/completions", os.environ["GROQ_API_KEY"], m))
    if os.environ.get("OPENROUTER_API_KEY"):
        for m in ("deepseek/deepseek-chat-v3.1:free", "qwen/qwen3-235b-a22b:free", "meta-llama/llama-3.3-70b-instruct:free"):
            L.append(("OpenRouter/" + m, "https://openrouter.ai/api/v1/chat/completions", os.environ["OPENROUTER_API_KEY"], m))
    L += [("LLM7/gpt-oss-20b", "https://api.llm7.io/v1/chat/completions", "unused", "gpt-oss:20b"),
          ("LLM7/codestral", "https://api.llm7.io/v1/chat/completions", "unused", "codestral-latest"),
          ("Pollinations/gpt-oss", "https://text.pollinations.ai/openai", "", "openai"),
          ("ch.at", "https://ch.at/v1/chat/completions", "", "gpt-4o")]
    return L


def _free_call(system, msgs, tried, max_tokens=4096, only=None):
    import re as _re
    for name, url, key, model in _free_providers():
        if only and only != name:
            continue
        try:
            hdr = {"Authorization": "Bearer " + key} if key else {}
            r = _rq.post(url, headers=hdr, timeout=90, json={
                "model": model, "max_tokens": max_tokens, "temperature": 0.4,
                "messages": [{"role": "system", "content": system}] + msgs})
        except Exception as e:
            tried.append(f"{name}: {type(e).__name__}"); continue
        if r.status_code == 200:
            try:
                t = (r.json()["choices"][0]["message"].get("content") or "")
            except Exception:
                t = ""
            t = _re.sub(r"<think>.*?</think>", "", t, flags=_re.S).strip()
            if t:
                return t, name
            tried.append(f"{name}: empty"); continue
        tried.append(f"{name}: {r.status_code}")
    return None, None


def _chat_call(messages, context, only=None):
    key = bot.GEMINI_API_KEY
    import json as _j
    contents = []
    for i, m in enumerate(messages[-14:]):
        role = "user" if m.get("role") == "user" else "model"
        txt = str(m.get("content", ""))[:6000]
        if role == "user" and i == len(messages[-14:]) - 1:
            txt = "لقطة الشارت الحالية (JSON):\n" + _j.dumps(context, ensure_ascii=False)[:30000] + "\n\nسؤالي:\n" + txt
        contents.append({"role": role, "parts": [{"text": txt}]})
    while contents and contents[0]["role"] != "user":
        contents.pop(0)
    body = {"contents": contents, "systemInstruction": {"parts": [{"text": CHAT_SYSTEM}]},
            "generationConfig": {"temperature": 0.5, "maxOutputTokens": 8192}}
    tried = []
    for model in ([] if (only and only.startswith(("Groq/","OpenRouter/","LLM7/","Pollinations/","ch.at"))) or not key else ([only] if only else CHAT_MODELS)):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        try:
            r = _rq.post(url, json=body, timeout=110, headers={"x-goog-api-key": key})
        except Exception as e:
            tried.append(f"{model}: {type(e).__name__}"); continue
        if r.status_code == 200:
            parts = (r.json().get("candidates") or [{}])[0].get("content", {}).get("parts", [])
            text = "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()
            if text:
                return {"text": text, "model": model, "tried": tried}
            tried.append(f"{model}: empty"); continue
        tried.append(f"{model}: {r.status_code} {r.text[:300].replace(chr(10),' ')}")
    ctxt = "لقطة الشارت الحالية (JSON):\n" + _j.dumps(context, ensure_ascii=False)[:20000]
    fm = [{"role": "user" if m.get("role") == "user" else "assistant", "content": str(m.get("content", ""))[:4000]} for m in messages[-8:]]
    if fm and fm[-1]["role"] == "user":
        fm[-1]["content"] = ctxt + "\n\nسؤالي:\n" + fm[-1]["content"]
    t, name = _free_call(CHAT_SYSTEM, fm, tried, only=only if only and only in [x[0] for x in _free_providers()] else None)
    if t:
        return {"text": t, "model": name + " (احتياطي مجاني)", "tried": tried}
    raise HTTPException(502, "فشل كل النماذج: " + " | ".join(tried))


@app.post("/api/chat")
async def chat(req: Request):
    j = await req.json()
    msgs = j.get("messages") or []
    if not msgs:
        raise HTTPException(400, "no messages")
    return await asyncio.to_thread(_chat_call, msgs, j.get("context") or {}, j.get("probe"))


@app.get("/api/models")
async def models():
    key = bot.GEMINI_API_KEY
    if not key:
        return {"error": "no key"}
    def go():
        r = _rq.get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", headers={"x-goog-api-key": key}, timeout=30)
        return [m["name"].split("/")[-1] for m in r.json().get("models", []) if "generateContent" in m.get("supportedGenerationMethods", [])]
    return {"chat_order": CHAT_MODELS, "free_fallbacks": [p[0] for p in _free_providers()], "available": await asyncio.to_thread(go)}


# ---------- Pump / Dump (نفس منطق أمر /pump في البوت) ----------
import threading, concurrent.futures as _cf
import pandas as _pd
import patterns as _patterns


def _pump_series(df, n=140):
    c, v = df["Close"], df["Volume"]
    sma = c.rolling(20).mean(); sd = c.rolling(20).std()
    e12 = c.ewm(span=12, adjust=False).mean(); e26 = c.ewm(span=26, adjust=False).mean()
    macd = e12 - e26; sig = macd.ewm(span=9, adjust=False).mean()
    rv = v / v.rolling(20).mean()
    def pack(x):
        return [[d.strftime("%Y-%m-%d"), (None if _pd.isna(val) else round(float(val), 4))] for d, val in x.tail(n).items()]
    return {"bb_mid": pack(sma), "bb_up": pack(sma + 2 * sd), "bb_low": pack(sma - 2 * sd),
            "macd": pack(macd), "macd_signal": pack(sig), "macd_hist": pack(macd - sig), "rvol": pack(rv)}


def _pump_one(sym):
    sym = sym.upper().replace(".CA", "") + ".CA"
    df = bot.fetch_pump_data(sym)
    if df is None:
        raise HTTPException(404, f"لا توجد بيانات كافية لـ {sym}")
    _tiers_ready()
    idx_df = None
    try:
        idx_df = bot._clean_ohlcv(tv_data.fetch_tv_history("EGX30", bars=60, interval="1D"))
    except Exception:
        idx_df = None
    setup = bot.detect_strong_setup(df, sym, idx_df=idx_df)
    if setup is None:
        raise HTTPException(404, "بيانات غير كافية (أقل من 30 شمعة)")
    ind = bot.calculate_indicators(df); kl = bot.find_key_levels(df)
    trade = bot.generate_recommendation(df, ind, kl, symbol=sym)
    ref = df.iloc[-45:-5]
    lb = min(21, len(df) - 1)
    levels = {"wyckoff_range_high": float(ref["High"].max()), "wyckoff_range_low": float(ref["Low"].min()),
              "high20": float(df["High"].iloc[-lb:-1].max()), "low20": float(df["Low"].iloc[-lb:-1].min())}
    return _clean({"symbol": sym.replace(".CA", ""), "name": bot.EGYPTIAN_STOCKS.get(sym, sym),
                   "setup": setup, "trade": trade, "levels": levels, "series": _pump_series(df),
                   "breakouts": _patterns.recent_breakouts(df),
                   "rtargets": _res_targets(df, float(trade["entry"]) if trade and trade.get("entry") else float(df["Close"].iloc[-1]))})


@app.get("/api/pump/{symbol}")
async def pump(symbol: str):
    return await asyncio.to_thread(_pump_one, symbol)


def _gem(system, user, max_tokens=8192):
    key = bot.GEMINI_API_KEY
    body = {"contents": [{"role": "user", "parts": [{"text": user}]}], "systemInstruction": {"parts": [{"text": system}]},
            "generationConfig": {"temperature": 0.3, "maxOutputTokens": max_tokens}}
    tried = []
    for model in (CHAT_MODELS if key else []):
        try:
            r = _rq.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent", json=body, timeout=110, headers={"x-goog-api-key": key})
        except Exception as e:
            tried.append(f"{model}: {type(e).__name__}"); continue
        if r.status_code == 200:
            parts = (r.json().get("candidates") or [{}])[0].get("content", {}).get("parts", [])
            t = "".join(p.get("text", "") for p in parts if not p.get("thought")).strip()
            if t:
                return t, model
        tried.append(f"{model}: {r.status_code}")
    t, name = _free_call(system, [{"role": "user", "content": user}], tried)
    if t:
        return t, name + " (احتياطي مجاني)"
    raise HTTPException(502, "فشل كل النماذج: " + " | ".join(tried))


def _pump_ai(sym):
    sym = sym.upper().replace(".CA", "") + ".CA"
    df = bot.fetch_pump_data(sym)
    if df is None:
        raise HTTPException(404, "لا توجد بيانات")
    _tiers_ready()
    idx_df = None
    try:
        idx_df = bot._clean_ohlcv(tv_data.fetch_tv_history("EGX30", bars=60, interval="1D"))
    except Exception:
        idx_df = None
    setup = bot.detect_strong_setup(df, sym, idx_df=idx_df)
    trade = bot.generate_recommendation(df, bot.calculate_indicators(df), bot.find_key_levels(df), symbol=sym)
    prompt = bot._build_pump_ai_prompt(sym.replace(".CA", ""), df["Close"].tolist()[-30:], df["High"].tolist()[-30:], df["Low"].tolist()[-30:],
                                       df["Volume"].tolist()[-30:], "يومي", liquidity_tier=bot.get_stock_tier(sym),
                                       avg_liquidity=bot._avg_liquidity(df, lookback=25), direction=setup.get("direction", "neutral"), trade=trade)
    text, model = _gem(bot.PUMP_AI_SYSTEM, prompt)
    return {"text": text, "model": model}


@app.get("/api/pump-ai/{symbol}")
async def pump_ai(symbol: str):
    return await asyncio.to_thread(_pump_ai, symbol)


_pscans = {}
_pscans_priv = {}  # "tf|owner" -> private scan state (site visitor id or subscriber chat id)
_PSCAN_TFS = {"5", "15", "30", "60", "240", "1D", "1W"}
_PSCAN_PREV = {}  # tf -> set of STRONG symbols from the previous auto-scan run, for new-pick alerts
_PSCAN_PREV_SENT = {}  # tf -> symbols covered by the previous batch message, so fallback picks are not repeated
_MAX_SCANS = 2     # concurrent scan jobs cap: TradingView rate limits


def _new_pscan():
    return {"state": "idle", "done": 0, "total": 0, "t": 0, "bull": [], "bear": [], "nodata": [], "short": [], "patterns": [], "mkt_gate": True}


def _pscan_state(tf, owner=None):
    if owner:
        return _pscans_priv.setdefault(f"{tf}|{owner}", _new_pscan())
    return _pscans.setdefault(tf, _new_pscan())


def _pscan_gc():
    # Drop idle private scans older than ~2h.
    try:
        for k in [k for k, s in _pscans_priv.items() if s.get("state") not in ("running", "prep") and time.time() - s.get("t", 0) > 7200]:
            _pscans_priv.pop(k, None)
    except Exception:
        pass


def _scans_busy():
    return sum(1 for s in list(_pscans.values()) + list(_pscans_priv.values()) if s.get("state") in ("running", "prep"))


def _is_admin_key(key):
    # The site's admin key is the same shared secret as the daily-scan cron.
    import secrets as _sec
    secret = os.environ.get("DAILY_SCAN_SECRET", "")
    return bool(secret and key) and _sec.compare_digest(str(key), secret)


_tier_lock = threading.Lock()

# ---------- Telegram bot: signals + subscriptions ----------
import json as _json
_TG_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", os.environ.get("BOT_TOKEN", ""))
_TG_ADMIN = os.environ.get("TG_CHAT_ID", "")  # owner/admin chat id
# owner + co-admins. Co-admins come from the TG_ADMIN_IDS env var (comma-separated chat ids); only the owner can edit it (Render env).
_TG_ADMINS = {a for a in ([_TG_ADMIN] + os.environ.get("TG_ADMIN_IDS", "").replace(" ", "").split(",")) if a.isdigit()}


def _is_admin_chat(c):
    return str(c) in _TG_ADMINS
_GH_TOKEN = os.environ.get("GH_SYNC_TOKEN", "")
_GIST_ID = os.environ.get("TG_GIST_ID", "")
_SUBS_TOKEN = os.environ.get("GH_SUBS_TOKEN", "")
_SUBS_REPO = os.environ.get("GH_SUBS_REPO", "")   # e.g. traderai860/egx-subs (private)
_TG_FILE = Path("data/tg_signals.json")            # dedupe keys: survives restarts of the same deploy (Render ephemeral disk)
_TG_SUBS_FILE = Path("data/tg_subscribers.json")   # local cache; the secret gist is the durable copy
_TG_DAILY_FILE = Path("data/tg_daily_prev.json")   # last daily-scan batch: date + symbols, survives restarts of the same deploy
_TG_SENT = set()
_TG_SENT_PRIV = {}  # owner -> set of dedup keys: private-scan signals, in-memory only (the shared scan's broadcast dedup in _TG_SENT must stay untouched)
_TG_SUBS = {}   # chat_id(str) -> {name, username, status(pending/active/inactive), expires}
_TG_ALERTS = {}  # chat_id(str) -> [{sym, name, target, dir, set_at}]: server-side price alerts, DM'd to their owner only (durable copy rides in the subs store payload)
_TG_STORE = "local"   # repo | gist | local
_SIG_PAUSED = True    # automatic signal broadcasts (daily scan batch + shared-scan pick messages). Default OFF; the admin toggles it with /signals or the button, saved in the subscribers store
_TG_REPO_SHA = None
_DAILY_PREV = None  # durable copy of the daily baseline (rides in the subscribers store, so a restart/deploy does not wipe it)
_TG_LOCK = threading.Lock()
_TG_TF_AR = {"5": "5 دقايق", "15": "15 دقيقة", "30": "30 دقيقة", "60": "ساعة", "240": "4 ساعات", "1D": "يومي", "1W": "أسبوعي"}
try:
    _TG_SENT = set(_json.loads(_TG_FILE.read_text()).get("sent", []))
except Exception:
    pass


def _tg_today():
    return time.strftime("%Y-%m-%d", time.gmtime(time.time() + 2 * 3600))  # Cairo (UTC+2)


def _repo_read():
    """Read subscribers.json from the private repo. Returns (data_dict_or_None, sha_or_None, status)."""
    try:
        r = _rq.get(f"https://api.github.com/repos/{_SUBS_REPO}/contents/subscribers.json",
                    headers={"Authorization": f"Bearer {_SUBS_TOKEN}", "Accept": "application/vnd.github+json"}, timeout=10)
        if r.status_code == 404:
            return None, None, 404
        j = r.json()
        import base64 as _b64
        return _json.loads(_b64.b64decode(j["content"]).decode("utf-8")), j.get("sha"), 200
    except Exception as ex:
        print(f"tg: repo load failed {type(ex).__name__}: {ex}", flush=True)
        return None, None, -1


def _repo_write(payload, sha=None):
    """Write subscribers.json to the private repo. Returns the new file sha or None."""
    import base64 as _b64
    body = {"message": "update subscribers", "content": _b64.b64encode(_json.dumps(payload, ensure_ascii=False).encode("utf-8")).decode("ascii")}
    if sha:
        body["sha"] = sha
    r = _rq.put(f"https://api.github.com/repos/{_SUBS_REPO}/contents/subscribers.json",
                headers={"Authorization": f"Bearer {_SUBS_TOKEN}", "Accept": "application/vnd.github+json"},
                json=body, timeout=10)
    if r.status_code in (200, 201):
        return r.json().get("content", {}).get("sha")
    if r.status_code == 409 and sha:  # stale sha: re-read and retry once
        _, fresh, st = _repo_read()
        if st == 200 and fresh != sha:
            return _repo_write(payload, fresh)
    print(f"tg: repo write HTTP {r.status_code}", flush=True)
    return None


def _subs_load():
    global _TG_SUBS, _TG_STORE, _TG_REPO_SHA, _TG_ALERTS
    data = None
    if _SUBS_TOKEN and _SUBS_REPO:
        data, _TG_REPO_SHA, st = _repo_read()
        if st == 200:
            _TG_STORE = "repo"
        elif st == 404:
            _TG_STORE = "repo"  # first boot on repo storage: initialize below
        else:
            print("tg: repo read error, falling back to local cache", flush=True)
    if data is None and _TG_STORE != "repo" and _GH_TOKEN and _GIST_ID:
        try:
            r = _rq.get(f"https://api.github.com/gists/{_GIST_ID}",
                        headers={"Authorization": f"Bearer {_GH_TOKEN}", "Accept": "application/vnd.github+json"}, timeout=10)
            data = _json.loads(r.json()["files"]["subscribers.json"]["content"])
            _TG_STORE = "gist"
        except Exception as ex:
            print(f"tg: gist load failed {type(ex).__name__}: {ex}", flush=True)
            data = None
    if data is None:
        try:
            data = _json.loads(_TG_SUBS_FILE.read_text())
        except Exception:
            data = {}
    _TG_SUBS = data.get("subs", {}) if isinstance(data, dict) else {}
    _TG_ALERTS = data.get("alerts", {}) if isinstance(data, dict) else {}
    global _SIG_PAUSED, _DAILY_PREV
    if isinstance(data, dict) and isinstance(data.get("daily_prev"), dict):
        _DAILY_PREV = data["daily_prev"]
        try:
            if not _TG_DAILY_FILE.exists():  # fresh disk after a deploy: restore the baseline
                _TG_DAILY_FILE.parent.mkdir(exist_ok=True)
                _TG_DAILY_FILE.write_text(_json.dumps(_DAILY_PREV, ensure_ascii=False))
        except Exception:
            pass
    if isinstance(data, dict) and "sig_paused" in data:
        _SIG_PAUSED = bool(data.get("sig_paused"))
    for _cid, _s in list(_TG_SUBS.items()):  # drop legacy unused fields
        if isinstance(_s, dict):
            _s.pop("requested_at", None)
    if _TG_ADMIN:  # the owner always has an active, non-expiring seat
        _TG_SUBS.setdefault(_TG_ADMIN, {"name": "الأدمن", "username": "", "status": "active", "expires": None})
        _TG_SUBS[_TG_ADMIN]["status"] = "active"
        _TG_SUBS[_TG_ADMIN]["expires"] = None
    if _TG_STORE == "repo" and data is None:
        _subs_save()  # initialize the private-repo file on first boot


# The durable copy lives on GitHub, and that call can take seconds. It never runs on the caller's
# thread (the poll thread serves every user): one background writer keeps the newest payload and
# collapses a burst of new subscribers into a single write.
_subs_wlock = threading.Lock()
_subs_pending = [None]
_subs_writing = [False]


def _subs_remote_write(payload):
    global _TG_REPO_SHA
    if _TG_STORE == "repo" and _SUBS_TOKEN and _SUBS_REPO:
        try:
            if not _TG_REPO_SHA:  # unknown sha (e.g. older boots): re-read so the write includes it
                _, cur_sha, st = _repo_read()
                if st == 200:
                    _TG_REPO_SHA = cur_sha
            new_sha = _repo_write(payload, _TG_REPO_SHA)
            if new_sha:
                _TG_REPO_SHA = new_sha
                print("tg: repo save ok", flush=True)
            else:
                print("tg: repo save failed", flush=True)
        except Exception as ex:
            print(f"tg: repo save failed {type(ex).__name__}: {ex}", flush=True)
    elif _GH_TOKEN and _GIST_ID:
        try:
            _rq.patch(f"https://api.github.com/gists/{_GIST_ID}",
                      headers={"Authorization": f"Bearer {_GH_TOKEN}", "Accept": "application/vnd.github+json"},
                      json={"files": {"subscribers.json": {"content": _json.dumps(payload, ensure_ascii=False)}}}, timeout=10)
        except Exception:
            pass


def _subs_writer():
    while True:
        with _subs_wlock:
            payload = _subs_pending[0]
            _subs_pending[0] = None
            if payload is None:
                _subs_writing[0] = False
                return
        try:
            _subs_remote_write(payload)
        except Exception as ex:
            print(f"tg: subs writer error {type(ex).__name__}: {ex}", flush=True)


def _subs_save():
    payload = {"subs": _TG_SUBS, "alerts": _TG_ALERTS, "sig_paused": _SIG_PAUSED, "updated": _tg_today()}
    if _DAILY_PREV:
        payload["daily_prev"] = _DAILY_PREV
    try:
        _TG_SUBS_FILE.parent.mkdir(exist_ok=True)
        _TG_SUBS_FILE.write_text(_json.dumps(payload, ensure_ascii=False))
    except Exception:
        pass
    with _subs_wlock:
        _subs_pending[0] = payload
        if _subs_writing[0]:
            return
        _subs_writing[0] = True
    threading.Thread(target=_subs_writer, daemon=True).start()


def _sub_active(cid):
    s = _TG_SUBS.get(str(cid))
    if not s or s.get("status") != "active":
        return False
    exp = s.get("expires")
    return not exp or exp >= _tg_today()


_TG_SEND_LOCK = threading.Lock()
_TG_SEND_LAST = [0.0]
_TG_SEND_GAP = 0.05   # ~20 messages a second across the whole bot, under Telegram's ~30/s limit


def _tg_rate_wait():
    """One pace for every send in the process: a signal that fans out to many subscribers must not
    trip Telegram's flood control and silently drop the rest."""
    with _TG_SEND_LOCK:
        gap = _TG_SEND_GAP - (time.time() - _TG_SEND_LAST[0])
        if gap > 0:
            time.sleep(gap)
        _TG_SEND_LAST[0] = time.time()


def _tg_send_one(cid, txt, kb=None):
    try:
        payload = {"chat_id": cid, "text": txt}
        if kb:
            payload["reply_markup"] = {"inline_keyboard": kb}
        _tg_rate_wait()
        r = _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/sendMessage", json=payload, timeout=8)
        if r.status_code == 429:  # flood control: wait what Telegram asks (capped) and try once more
            try:
                wait = min(3.0, float((r.json().get("parameters") or {}).get("retry_after", 1)))
            except Exception:
                wait = 1.0
            time.sleep(wait)
            _tg_rate_wait()
            r = _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/sendMessage", json=payload, timeout=8)
        if r.status_code != 200:
            print(f"tg: sendMessage to {cid} HTTP {r.status_code}: {r.text[:150]}", flush=True)
            return False
        return True
    except Exception as ex:
        print(f"tg: sendMessage to {cid} error {type(ex).__name__}: {ex}", flush=True)
        return False


def _tg_send(cid, txt, kb=None):
    """Telegram rejects text over 4096 characters, so anything longer is split and the keyboard rides
    on the last part. Without this a long /users list or scan result would vanish with a 400."""
    txt = str(txt)
    if len(txt) <= 4000:
        return _tg_send_one(cid, txt, kb)
    parts = []
    rest = txt
    while len(rest) > 4000:
        cut = rest.rfind("\n", 0, 4000)
        if cut < 2000:
            cut = 4000
        parts.append(rest[:cut])
        rest = rest[cut:].lstrip("\n")
    parts.append(rest)
    ok = True
    for i, part in enumerate(parts):
        ok = _tg_send_one(cid, part, kb if i == len(parts) - 1 else None) and ok
    return ok


def _tg_answer_cb(qid, txt=""):
    try:
        _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/answerCallbackQuery", json={"callback_query_id": qid, "text": txt}, timeout=8)
    except Exception:
        pass


def _tg_edit_admin_msg(mid, txt, cid=None):
    try:
        _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/editMessageText",
                 json={"chat_id": cid or _TG_ADMIN, "message_id": mid, "text": txt}, timeout=8)
    except Exception:
        pass


def _users_kb():
    rows = []
    for cid, s in _TG_SUBS.items():
        if cid == _TG_ADMIN:
            continue
        name = (s.get("name") or cid)[:20]
        st = s.get("status")
        if st == "pending":
            rows.append([{"text": f"✅ {name}", "callback_data": f"a:{cid}"},
                         {"text": f"❌ {name}", "callback_data": f"r:{cid}"}])
        elif st == "active":
            rows.append([{"text": f"⛔ إيقاف {name}", "callback_data": f"d:{cid}"}])
        else:
            rows.append([{"text": f"✅ تفعيل {name}", "callback_data": f"a:{cid}"}])
    return rows or None


_SCAN_BTN_TFS = {"15": "ربع ساعة", "30": "نص ساعة", "60": "ساعة", "1D": "يومي"}


def _scan_btn_kb():
    return [[{"text": "⏱ ربع ساعة", "callback_data": "s:15"}, {"text": "⏱ نص ساعة", "callback_data": "s:30"}],
            [{"text": "🕐 ساعة", "callback_data": "s:60"}, {"text": "📅 يومي", "callback_data": "s:1D"}]]


_PRIO_CAP = {"5": 0.66, "15": 1.2, "30": 1.6, "60": 2.3, "240": 4.6, "1D": 5.9, "D": 5.9}


def _prio_cap(tf):
    """ATR cap for the priority star, scaled from the 1h value (2.3%) by sqrt of the bar length."""
    return _PRIO_CAP.get(str(tf), 2.3)


def _atr_pct(df):
    """ATR(14) as a percentage of the last close."""
    try:
        h = df["High"].astype(float); l = df["Low"].astype(float); c = df["Close"].astype(float)
        tr = (h - l).to_frame("a")
        tr["b"] = (h - c.shift()).abs(); tr["c"] = (l - c.shift()).abs()
        atr = tr.max(axis=1).rolling(14).mean().iloc[-1]
        px = float(c.iloc[-1])
        return round(float(atr) / px * 100, 2) if px and atr == atr else None
    except Exception:
        return None


def _strong_buy(e, df):
    """Strong-buy profile, used ONLY to filter auto-scan alerts and for the UI badge; scoring is
    untouched. On top of the priority star (bullish Wyckoff Phase D/E event + ATR under the
    timeframe cap), it demands non-weak volume (RVOL >= 0.75x the 20-bar average) and price
    within 3% of the 20-bar high. These are the conditions the 1h backtest found separating
    winners; 5m/30m themselves were never backtested."""
    try:
        if not e.get("priority"):
            return False
        if (e.get("rvol") or 0) < 0.75:
            return False
        h20 = float(df["High"].astype(float).tail(20).max())
        px = float(e.get("price") or 0)
        return bool(h20 and px and px >= 0.97 * h20)
    except Exception:
        return False


def _daily_prev_load():
    """Symbols from the last completed daily (1D) auto batch, kept on disk so a server restart
    between the cron trigger and the scan finish does not re-alert the same picks."""
    try:
        return set(_json.loads(_TG_DAILY_FILE.read_text()).get("symbols", []))
    except Exception:
        return set()


def _daily_prev_load_sent():
    """Symbols covered by the last daily batch message (strong or fallback), for fallback dedupe."""
    try:
        return set(_json.loads(_TG_DAILY_FILE.read_text()).get("sent", []))
    except Exception:
        return set()


def _daily_prev_save(cur, admin_only=False, sent=None, pending=None):
    """pending = symbols of today's batch not yet delivered to the admin. While it is non-empty the
    cron endpoint does not treat today as done, so a retry can finish the job."""
    global _DAILY_PREV
    rec = {"batch_date": _tg_today(), "admin_only": admin_only, "symbols": sorted(cur),
           "sent": sorted(cur if sent is None else sent), "pending": sorted(pending or [])}
    try:
        _TG_DAILY_FILE.parent.mkdir(exist_ok=True)
        _TG_DAILY_FILE.write_text(_json.dumps(rec, ensure_ascii=False))
    except Exception:
        pass
    if not admin_only:
        _DAILY_PREV = rec
        try:
            _subs_save()
        except Exception:
            pass


def _sig_kb():
    if _SIG_PAUSED:
        return [[{"text": "▶️ شغّل الإشارات", "callback_data": "sg:on"}]]
    return [[{"text": "⏸ وقف الإشارات", "callback_data": "sg:off"}]]


def _sig_status_text():
    return ("⏸ الإشارات التلقائية موقوفة (لا مسح يومي ولا رسائل للمشتركين)." if _SIG_PAUSED
            else "▶️ الإشارات التلقائية شغالة (المسح اليومي بعد الإغلاق + رسائل الإشارات للمشتركين).")


def _sig_set(paused):
    global _SIG_PAUSED
    _SIG_PAUSED = bool(paused)
    _subs_save()


def _tg_auto_batch(tf, pscan, gate=True, admin_only=False):
    """Auto-scan batch: one Telegram message to the admin AND every active, approved subscriber
    (status active + not expired; pending/inactive/removed never get it). Contents:
    - normally: the NEW strong-buy picks since the previous auto run on this timeframe;
    - on a negative-market day (gate False = EGX30 under its 50-day SMA) with no new strong picks:
      the new bullish picks instead, with an explicit negative-market warning and its reason in
      plain words, per the user's standing instruction (signals still arrive in a negative market,
      with the warning written clearly).
    Quiet when nothing new. Two baselines, each advanced only after the admin copy is sent
    successfully: _PSCAN_PREV = the prior STRONG set (a symbol that was bullish-but-not-strong
    last run and turns strong now counts as new, not a repeat), and _PSCAN_PREV_SENT = symbols
    covered by the last batch message (fallback picks are not repeated). Both have a disk copy
    for 1D. A failed send leaves both untouched, so the next run still sees its picks as new (the
    daily endpoint is single-flight and idempotent per day, and the intraday loops are dormant,
    so the after-send save does not double-alert). A quiet 1D day still writes the date marker,
    so a late cron retry skips instead of re-scanning.
    admin_only=True is the dry-run mode: admin receives it marked as a test, subscribers get
    nothing, and no baseline advances, so the real run still sees its picks as new.
    Manual scans and bot scan buttons are untouched: those still use _tg_signal per pick."""
    if not _TG_TOKEN or not _TG_ADMIN:
        return
    if _SIG_PAUSED and not admin_only:
        return
    bull = pscan.get("bull", [])
    strong = [x for x in bull if x.get("strong")]
    prev = _PSCAN_PREV.get(tf)
    if prev is None and str(tf) == "1D":
        prev = _daily_prev_load()
    prev = prev or set()
    prev_sent = _PSCAN_PREV_SENT.get(tf)
    if prev_sent is None and str(tf) == "1D":
        prev_sent = _daily_prev_load_sent()
    prev_sent = prev_sent or set()
    new = [x for x in strong if x["symbol"] not in prev]
    fallback = False
    if not new and not gate:
        # negative market with no new strong picks: deliver the new bullish picks with the warning
        fallback = True
        new = [x for x in bull if x["symbol"] not in prev and x["symbol"] not in prev_sent]
    if not new:
        if not admin_only and str(tf) == "1D":
            _daily_prev_save(prev, sent=prev_sent)  # a quiet day still marks today as run, so a late cron retry skips; baselines unchanged
        return
    lbl = _TG_TF_AR.get(tf, tf)
    _wides = [x for x in new if x.get("wide")]
    _nsub = len(new) - len(_wides)  # picks a subscriber may receive: never one with a stop wider than 5%
    if fallback:
        head_a = f"⏱ سكان تلقائي ({lbl}): مفيش إشارات قوية جديدة النهارده، دي فرص الشراء الجديدة ({len(new)}):"
        head_s = f"⏱ سكان تلقائي ({lbl}): مفيش إشارات قوية جديدة النهارده، دي فرص الشراء الجديدة ({_nsub}):"
    else:
        head_a = f"⏱ سكان تلقائي ({lbl}) — فرص شراء قوية جديدة ({len(new)}):"
        head_s = f"⏱ سكان تلقائي ({lbl}) — فرص شراء قوية جديدة ({_nsub}):"
    lines = [head_a, "📨 كل سهم في رسالة لوحده تحت، من الأعلى نقاط (مع الهدف % والوقف %)."]
    if not fallback:
        lines.append("💪 القوي = Wyckoff صاعد (SOS/LPS) + تذبذب منخفض + حجم ≥ 0.75× + قريب من قمة 20 شمعة")
    if str(tf) == "1D":
        lines.append("📌 الدخول الطبيعي يكون على فتح الجلسة الجاية مش سعر الإقفال — الفجوات ممكن تاكل حوالي 0.5-0.7% من الصفقة")
    if not gate:
        lines.append("⚠️ تحذير: السوق سلبي. السبب: مؤشر EGX30 تحت متوسط 50 يوم، فخد بالك من المخاطرة.")
    lines.append("بيانات متأخرة ~15 دقيقة. للمعلومة فقط مش نصيحة مالية.")
    _wide_line = f"⚠️ منهم {len(_wides)} سهم وقفهم أوسع من 5% — وصلوك أنت بس، مش للمشتركين" if _wides else ""
    body = "\n".join(lines + ([_wide_line] if _wide_line else []))
    body_sub = "\n".join([head_s] + lines[1:])  # the subscriber header never counts the admin-only picks
    subs = [] if admin_only else [cid for cid in _TG_SUBS if cid != _TG_ADMIN and _sub_active(cid)]
    footer = "\n📨 تجريبي: للأدمن بس (مش للمشتركين)" if admin_only else f"\n📨 جاري الإرسال لـ {len(subs)} مشترك مفعّل، وهتوصلك رسالة بنتيجة التسليم الفعلية بعد ما يخلص"
    ok = _tg_send_retry(_TG_ADMIN, body + footer, kb=_sig_kb())
    strong_syms = {x["symbol"] for x in strong}
    new_syms = [x["symbol"] for x in new]
    st = {"prev": set(prev) & strong_syms, "sent": set(), "lock": threading.Lock()}

    def _commit(sym):
        # called once a pick is really delivered to the admin chat: advance the baselines for that
        # symbol only, so a crash or redeploy mid-queue leaves the rest unmarked and retryable
        if admin_only:
            return
        with st["lock"]:
            if sym in strong_syms:
                st["prev"].add(sym)
            st["sent"].add(sym)
            _PSCAN_PREV[tf] = set(st["prev"])
            _PSCAN_PREV_SENT[tf] = set(st["sent"])
            if str(tf) == "1D":
                _daily_prev_save(st["prev"], sent=st["sent"], pending=[x for x in new_syms if x not in st["sent"]])

    if ok:
        def _rest():
            # header to the subscribers, then every pick as its own message to admin + subscribers
            chats = [_TG_ADMIN] + subs
            hdr_ok = 0
            for cid in (subs if _nsub else []):  # nothing to show subscribers when every pick is admin-only
                if _tg_send_retry(cid, body_sub):
                    hdr_ok += 1
            time.sleep(_PICK_GAP)
            r = _tg_send_picks(chats, tf, new, gate, on_admin_ok=_commit)
            print(f"tg: batch picks sent {r} header_subs_ok={hdr_ok}/{len(subs)}", flush=True)
            pscan["batch"]["delivery"] = r
            if not admin_only:
                miss = [p for p in new_syms if p not in st["sent"]]
                bad = {k: v for k, v in r["per_stock"].items() if v["subs_fail"] or not v["admin"]}
                msg = (f"📬 نتيجة التسليم الفعلية: {len(new_syms) - len(miss)}/{len(new_syms)} سهم وصلوا للأدمن، "
                       f"المشتركين: {r['subs_ok']} رسالة نجحت و {r['subs_fail']} فشلت (من {len(subs)} مشترك، وهيدر المشتركين وصل لـ {hdr_ok}).")
                if miss:
                    msg += "\n⚠️ لسه متعلّمة غير مرسلة (هتتبعت في المحاولة الجاية): " + ", ".join(miss)
                if _wides:
                    msg += f"\n🔒 {len(_wides)} سهم وقفهم أوسع من 5% اتبعتوا ليك أنت بس (مش للمشتركين): " + ", ".join(x["symbol"] for x in _wides)
                if bad:
                    msg += "\nفيها فشل: " + ", ".join(f"{k}(أدمن {'ok' if v['admin'] else 'فشل'}، مشتركين فشل {v['subs_fail']})" for k, v in list(bad.items())[:15])
                _tg_send_retry(_TG_ADMIN, msg)
        threading.Thread(target=_rest, daemon=True).start()
    pscan["batch"] = {"kind": "fallback" if fallback else "strong", "picks": new_syms,
                      "subs": len(subs), "admin_ok": ok, "t": time.time()}
    if not ok and not admin_only and str(tf) == "1D":
        print("tg: admin header failed, nothing marked, the cron retry can run again", flush=True)


def _is_wyk_event(w):
    """True only for a bullish Phase D/E Wyckoff event (SOS or LPS). Springs/Tests are Phase C tests and
    Upthrust/SOW are distribution: on the 1h backtest the star only carried an edge on Phase D/E."""
    if not isinstance(w, dict):
        return False
    return bool(w.get("sos") or w.get("lps")) and not (w.get("upthrust") or w.get("sow"))


def _wyk_line(phase):
    """Wyckoff phase line for scan rows. The neutral 'داخل النطاق' phase is dropped: it is on almost
    every stock, so in a list it is noise. Event phases (Spring/Test/SOS/LPS/Upthrust/SOW) are shown."""
    if not phase or str(phase).startswith("⚪"):
        return ""
    return f"🧭 Wyckoff: {phase}"


_PICK_GAP = 1.1  # seconds between messages to the same chat (Telegram allows about 1 per second per chat)
_PICK_SENDING = set()
_ADMIN_WAIT_TFS = set()


def _tg_copy(chat_id, from_chat_id, message_id, kb=None, tries=4):
    """copyMessage: send a message (text, photo, video, document, voice, sticker...) exactly as it is,
    captions and formatting kept. Same 429 handling as _tg_send_retry. True when delivered."""
    for _ in range(tries):
        try:
            payload = {"chat_id": chat_id, "from_chat_id": from_chat_id, "message_id": message_id}
            if kb:
                payload["reply_markup"] = {"inline_keyboard": kb}
            r = _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/copyMessage", json=payload, timeout=20)
            if r.status_code == 200:
                return True
            if r.status_code == 429:
                try:
                    ra = int(r.json().get("parameters", {}).get("retry_after", 3))
                except Exception:
                    ra = 3
                time.sleep(min(ra, 30))
                continue
            print(f"tg: copyMessage {r.status_code} {str(r.text)[:160]}", flush=True)
            return False
        except Exception as ex:
            print(f"tg: copyMessage error {type(ex).__name__}", flush=True)
            time.sleep(1)
    return False


def _tg_send_retry(cid, txt, kb=None, tries=4):
    """sendMessage that waits out a 429 (retry_after) and retries a few times. True when delivered."""
    for _ in range(tries):
        try:
            payload = {"chat_id": cid, "text": txt}
            if kb:
                payload["reply_markup"] = {"inline_keyboard": kb}
            r = _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/sendMessage", json=payload, timeout=10)
            if r.status_code == 200:
                return True
            if r.status_code == 429:
                try:
                    ra = int(r.json().get("parameters", {}).get("retry_after", 3))
                except Exception:
                    ra = 3
                print(f"tg: 429 to {cid}, waiting {ra}s", flush=True)
                time.sleep(min(ra + 1, 40))
                continue
            print(f"tg: sendMessage to {cid} HTTP {r.status_code}: {r.text[:120]}", flush=True)
            if r.status_code in (400, 403):
                return False  # bad request / blocked bot: retrying will not help
            time.sleep(2)
        except Exception as ex:
            print(f"tg: sendMessage to {cid} error {type(ex).__name__}: {ex}", flush=True)
            time.sleep(2)
    return False


_MS_TOKENS = {}  # confirm token -> (payload digest, expiry); one use, 10 minutes, memory only


def _tg_send_photo(cid, photo, caption, tries=4):
    """sendPhoto with a JPEG/PNG (bytes) or a Telegram file_id (str). Returns (ok, file_id)."""
    for _ in range(tries):
        try:
            if isinstance(photo, (bytes, bytearray)):
                r = _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/sendPhoto", data={"chat_id": cid, "caption": caption},
                             files={"photo": ("chart.png" if bytes(photo[:4]) == b"\x89PNG" else "chart.jpg", bytes(photo), "image/png" if bytes(photo[:4]) == b"\x89PNG" else "image/jpeg")}, timeout=30)
            else:
                r = _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/sendPhoto", json={"chat_id": cid, "photo": photo, "caption": caption}, timeout=15)
            if r.status_code == 200:
                try:
                    return True, r.json()["result"]["photo"][-1]["file_id"]
                except Exception:
                    return True, None
            if r.status_code == 429:
                try:
                    ra = int(r.json().get("parameters", {}).get("retry_after", 3))
                except Exception:
                    ra = 3
                time.sleep(min(ra + 1, 40))
                continue
            print(f"tg: sendPhoto to {cid} HTTP {r.status_code}: {r.text[:120]}", flush=True)
            if r.status_code in (400, 403):
                return False, None
            time.sleep(2)
        except Exception as ex:
            print(f"tg: sendPhoto to {cid} error {type(ex).__name__}", flush=True)
            time.sleep(2)
    return False, None


def _res_targets(df, entry, n=3):
    """Up to n real resistance levels above entry (pivots R1-R3, 5/10/20-day and 52-week highs, from bot.find_key_levels).
    Levels under 1.5% above entry are skipped and levels within 1% of the previous one are merged. Fewer than n is fine: nothing is invented."""
    try:
        out = []
        for r in bot.find_key_levels(df).get("resistances", []):
            v = float(r["value"])
            if v < entry * 1.015:
                continue
            if out and v < out[-1] * 1.01:
                continue
            out.append(v)
        return [round(v, 2) for v in out[:n]]
    except Exception:
        return []


def _tgt_text(en, stop, tgts, tf_daily=True):
    """Target lines for a signal: one line per resistance target with % from entry, then the stop line with RR to target 1."""
    lines = [f"🎯 هدف {i}: {t:g} (+{(t - en) / en * 100:.1f}%)" for i, t in enumerate(tgts, 1)]
    sp = abs(en - stop) / en * 100
    rr = (tgts[-1] - en) / (en - stop) if en > stop else 0
    lines.append(f"🛑 الوقف بالإغلاق: لو الشمعة {'اليومية ' if tf_daily else ''}قفلت تحت {stop:g} (-{sp:.1f}%) | RR {'للهدف الأخير ' if len(tgts) > 1 else ''}1:{rr:.2f}")
    if len(tgts) < 3:
        lines.append(f"(ده المتاح من المقاومات الحقيقية فوق السعر: {len(tgts)} من 3)")
    return "\n".join(lines)


_MT_NAMES = {"near": "قريب", "mid": "متوسط", "far": "بعيد"}
_MT_TF_AR = {"near": "مقاومة فريم ساعة", "mid": "مقاومة يومي", "far": "مقاومة أسبوعي"}
_PICK_DF = {}   # sym -> daily df kept from the scan so the chart image needs no second fetch (small, scan lifetime)


def _swing_highs(df, k):
    """Prices of swing highs (a bar whose high is the max of k bars on each side). The last k bars cannot confirm one."""
    try:
        h = df["High"].values.astype(float)
        return [float(h[j]) for j in range(k, len(h) - k) if h[j] == max(h[j - k:j + k + 1])]
    except Exception:
        return []


def _lowest_above(levels, floor):
    c = sorted(v for v in levels if v > floor)
    return round(c[0], 2) if c else None


def _mtf_targets(sym, entry, df_d=None):
    """near = nearest 1-hour swing-high resistance above entry, mid = nearest daily one above near, far = nearest weekly one above mid.
    A timeframe with no swing high above gets v=None (never invented). Needs TradingView 1h/1D/1W bars (free)."""
    sym = sym.replace(".CA", "")
    out, floor = [], entry * 1.005
    _near_min = entry * 1.02  # near target must be at least 2% away: tiny resistances just above entry are skipped for the next one
    for key, iv, nb, k in (("near", "60", 2500, 4), ("mid", "1D", 400, 4), ("far", "1W", 800, 3)):
        df = None
        if key == "near":
            floor = max(floor, _near_min)
        if key == "mid" and df_d is not None and len(df_d) >= 60:
            df = df_d
        else:
            for _try in range(3):  # TradingView sometimes refuses under load: retry before calling the data unavailable
                try:
                    df = bot._clean_ohlcv(tv_data.fetch_tv_history(sym, bars=nb, interval=iv))
                except Exception:
                    df = None
                if df is not None and len(df) > 2 * k + 5:
                    break
                time.sleep(0.8 * (_try + 1))
        v = _lowest_above(_swing_highs(df, k), floor) if df is not None and len(df) > 2 * k + 5 else None
        out.append({"k": key, "v": v, "pct": round((v - entry) / entry * 100, 1) if v else None, "ok": df is not None})
        if v:
            floor = v * 1.005
    return out


def _tgt_text2(en, stop, mt, daily=True, main=None):
    """Entry block: optional main target (2x risk) first, then each resistance level with its real RR, then the stop."""
    lines = []
    last = None
    risk = (en - stop) if en > stop else None
    if main and risk:
        lines.append(f"🎯 الهدف الرئيسي (2× المخاطرة): {main:g} (+{(main - en) / en * 100:.1f}%) | RR 1:{(main - en) / risk:.2f}")
    for m in mt:
        nm = f"{_MT_NAMES[m['k']]} ({_MT_TF_AR[m['k']]})"
        if m["v"]:
            rr_i = f" | RR 1:{(m['v'] - en) / risk:.2f}" if risk else ""
            lines.append(f"{'📍' if main else '🎯'} {nm}: {m['v']:g} (+{m['pct']}%){rr_i}")
            last = m["v"]
        else:
            lines.append(f"{'📍' if main else '🎯'} {nm}: مفيش مقاومة فوق السعر على الفريم ده" if m.get("ok", True) else f"{'📍' if main else '🎯'} {nm}: البيانات مش متاحة دلوقتي")
    sp = abs(en - stop) / en * 100
    rr = f" | RR للهدف الأبعد 1:{(last - en) / (en - stop):.2f}" if (last and en > stop and not main) else ""
    lines.append(f"🛑 الوقف بالإغلاق: لو الشمعة {'اليومية ' if daily else ''}قفلت تحت {stop:g} (-{sp:.1f}%)" + rr)
    if main:
        lines.append("ℹ️ المقاومات مستويات في الطريق، مش أهداف مضمونة")
    return "\n".join(lines)


def _chart_jpeg(sym, df, entry, stop, levels, title=None):
    """Daily candlestick chart (last ~100 bars) with SMA20/50, volume, entry/stop and target lines. Returns JPEG bytes or None. Latin labels only (no Arabic shaping in matplotlib)."""
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import io
        d = df.tail(100)
        if len(d) < 20:
            return None
        o, h, l, c = (d[x].values.astype(float) for x in ("Open", "High", "Low", "Close"))
        v = d["Volume"].values.astype(float) if "Volume" in d else None
        ma20 = df["Close"].rolling(20).mean().tail(100).values
        ma50 = df["Close"].rolling(50).mean().tail(100).values
        fig, (ax, av) = plt.subplots(2, 1, figsize=(9, 5.6), gridspec_kw={"height_ratios": [4, 1]}, sharex=True, facecolor="#131722")
        for a in (ax, av):
            a.set_facecolor("#131722"); a.tick_params(colors="#b2b5be", labelsize=8)
            for sp in a.spines.values():
                sp.set_color("#363a45")
            a.grid(color="#2a2e39", lw=0.5)
        x = range(len(d))
        up = c >= o
        col = ["#26a69a" if u else "#ef5350" for u in up]
        ax.vlines(x, l, h, colors=col, lw=0.8)
        ax.bar(x, abs(c - o) + 1e-9, bottom=[min(a, b) for a, b in zip(o, c)], color=col, width=0.65)
        ax.plot(x, ma20, color="#f5a623", lw=1.1, label="SMA20")
        ax.plot(x, ma50, color="#42a5f5", lw=1.1, label="SMA50")
        n = len(d)
        marks = [("Entry", entry, "#ffffff", "--")]
        if stop:
            marks.append(("Stop (close)", stop, "#ef5350", "-"))
        for lab, val, colr in levels:
            if val:
                marks.append((lab, val, colr, "-"))
        for lab, val, colr, ls in marks:
            ax.axhline(val, color=colr, lw=1, ls=ls, alpha=0.9)
            ax.text(n + 0.5, val, f" {lab} {val:g}", color=colr, fontsize=8, va="center")
        ax.set_xlim(-1, n + 24)
        lo = min(l.min(), stop or l.min()); hi = max(h.max(), *(v2 for _, v2, _ in levels if v2), entry)
        pad = (hi - lo) * 0.05
        ax.set_ylim(lo - pad, hi + pad)
        ax.legend(loc="upper left", fontsize=8, facecolor="#1e222d", edgecolor="#363a45", labelcolor="#d1d4dc")
        ax.set_title(title or f"{sym}  Daily", color="#d1d4dc", fontsize=11, loc="left")
        if v is not None:
            av.bar(x, v, color=col, width=0.65)
        step = max(1, n // 6)
        av.set_xticks(list(range(0, n, step)))
        av.set_xticklabels([str(d.index[i])[5:10] for i in range(0, n, step)])
        fig.tight_layout()
        buf = io.BytesIO()
        fig.savefig(buf, format="jpeg", dpi=110, facecolor=fig.get_facecolor(), pil_kwargs={"quality": 85})
        plt.close(fig)
        return buf.getvalue()
    except Exception as ex:
        print(f"chart: render failed for {sym}: {type(ex).__name__}: {ex}", flush=True)
        try:
            plt.close("all")
        except Exception:
            pass
        return None


_MT_EN = {"near": "Near 1h", "mid": "Mid D", "far": "Far W"}
_MT_COL = {"near": "#66bb6a", "mid": "#26c6da", "far": "#ab47bc"}


def _pick_jpeg(e):
    """Chart image for one scan pick (None when it cannot be drawn: the message then goes out as text only)."""
    try:
        df = _PICK_DF.get(e["symbol"])
        if df is None:
            df = bot._clean_ohlcv(tv_data.fetch_tv_history(e["symbol"], bars=250, interval="1D"))
        lv = [(_MT_EN[m["k"]], m["v"], _MT_COL[m["k"]]) for m in (e.get("mt") or [])]
        return _chart_jpeg(e["symbol"], df, float(e["entry"]), float(e["stop"]), lv)
    except Exception as ex:
        print(f"chart: pick {e.get('symbol')} failed: {type(ex).__name__}", flush=True)
        return None


def _ms_build(body):
    """Validate a manual signal and build its text. Returns (text, clean_fields) or raises HTTPException."""
    sym = str(body.get("symbol", "")).upper().replace(".CA", "").strip()
    name = bot.EGYPTIAN_STOCKS.get(sym + ".CA")
    if not sym or not name:
        raise HTTPException(400, "رمز السهم غير معروف")
    try:
        en, tg, sl = (float(body.get(k)) for k in ("entry", "target", "stop"))
    except Exception:
        raise HTTPException(400, "املا الدخول والهدف والوقف بأرقام")
    named = [("near", tg)]
    for k, nm in (("target2", "mid"), ("target3", "far")):
        v = body.get(k)
        if v in (None, ""):
            continue
        try:
            named.append((nm, float(v)))
        except Exception:
            raise HTTPException(400, "الأهداف لازم تكون أرقام")
    tgts = [v for _, v in named]
    if not (0 < sl < en < tgts[0]) or any(b <= a for a, b in zip(tgts, tgts[1:])):
        raise HTTPException(400, "لازم الوقف < الدخول < هدف قريب < متوسط < بعيد")
    note = " ".join(str(body.get("note", "")).split())[:300]
    if len(named) == 1:
        tp = (tg - en) / en * 100; sp = (en - sl) / en * 100; rr = (tg - en) / (en - sl)
        txt = (f"🟢 شراء (إشارة يدوية) | {sym} {name}\n"
               f"📥 دخول: {en:g} | 🎯 هدف: {tg:g} (+{tp:.1f}%)\n"
               f"🛑 الوقف بالإغلاق: لو الشمعة اليومية قفلت تحت {sl:g} (-{sp:.1f}%) | RR 1:{rr:.2f}")
    else:
        sp = (en - sl) / en * 100
        txt = f"🟢 شراء (إشارة يدوية) | {sym} {name}\n📥 دخول: {en:g}\n"
        txt += "\n".join(f"🎯 هدف {_MT_NAMES[k]}: {v:g} (+{(v - en) / en * 100:.1f}%)" for k, v in named)
        txt += f"\n🛑 الوقف بالإغلاق: لو الشمعة اليومية قفلت تحت {sl:g} (-{sp:.1f}%) | RR للهدف الأبعد 1:{(tgts[-1] - en) / (en - sl):.2f}"
    if note:
        txt += f"\n📝 {note}"
    txt += "\nللمعلومة فقط مش نصيحة مالية."
    return txt, {"symbol": sym, "entry": en, "target": tg, "stop": sl, "note": note, "targets": tgts, "server_chart": bool(body.get("server_chart"))}


def _ms_server_chart(f):
    try:
        df = bot._clean_ohlcv(tv_data.fetch_tv_history(f["symbol"], bars=250, interval="1D"))
        tg = f.get("targets") or []
        lv = [(_MT_EN[k], v, _MT_COL[k]) for k, v in zip(("near", "mid", "far"), tg)]
        return _chart_jpeg(f["symbol"], df, f["entry"], f["stop"], lv)
    except Exception as ex:
        print(f"chart: manual {f.get('symbol')} failed: {type(ex).__name__}", flush=True)
        return None


@app.get("/api/mtf/{symbol}")
async def mtf(symbol: str):
    """Near (1h) / medium (daily) / far (weekly) swing-high resistances above the latest daily close, for the bot-deals fill button."""
    sym = symbol.upper().replace(".CA", "")
    df = await asyncio.to_thread(lambda: bot._clean_ohlcv(tv_data.fetch_tv_history(sym, bars=250, interval="1D")))
    if df is None or len(df) < 30:
        raise HTTPException(404, "لا توجد بيانات")
    px = float(df["Close"].iloc[-1])
    return {"symbol": sym, "price": round(px, 2), "mt": await asyncio.to_thread(_mtf_targets, sym, px, df)}


def _img_ok(b):
    return b[:3] == b"\xff\xd8\xff" or b[:8] == b"\x89PNG\r\n\x1a\n"


def _ms_run(body):
    import hashlib as _hl, secrets as _sec, base64 as _b64, re as _re
    txt, f = _ms_build(body)
    mode = body.get("mode", "dry")
    img = None
    d = body.get("image")
    if d:
        m = _re.match(r"data:image/(png|jpeg|jpg);base64,(.+)$", str(d), _re.S)
        if not m:
            raise HTTPException(400, "صورة غير صالحة")
        img = _b64.b64decode(m.group(2))
        if not _img_ok(img):
            raise HTTPException(400, "الصورة لازم تكون JPEG أو PNG")
        if len(img) > 5_000_000:
            raise HTTPException(400, "الصورة كبيرة (أكتر من 5MB)")
    use_srv = bool(f.get("server_chart")) and not img
    digest = _hl.sha256((_json.dumps(f, sort_keys=True) + "|" + (_hl.sha256(img).hexdigest() if img else "")).encode()).hexdigest()
    subs = [cid for cid in _TG_SUBS if cid != _TG_ADMIN and _sub_active(cid)]
    out = {"text": txt, "subs": len(subs), "has_image": bool(img) or use_srv}
    for k in [k for k, v in _MS_TOKENS.items() if v[1] < time.time()]:
        _MS_TOKENS.pop(k, None)
    if mode == "dry":
        return out
    if not _TG_TOKEN or not _TG_ADMIN:
        raise HTTPException(503, "البوت مش متوصل")
    if mode == "preview":
        if use_srv:
            img = _ms_server_chart(f)
            out["has_image"] = bool(img)
            if not img:
                raise HTTPException(503, "مقدرتش أرسم الشارت دلوقتي، جرب تاني أو اختار صورة الشارت من الموقع")
        cap = "🧪 معاينة للأدمن بس (لم تُرسل للمشتركين)\n" + txt
        ok = _tg_send_photo(_TG_ADMIN, img, cap)[0] if img else _tg_send_retry(_TG_ADMIN, cap)
        tok = _sec.token_urlsafe(16)
        _MS_TOKENS[tok] = (digest, time.time() + 600, img if use_srv else None)
        out.update(admin_preview_ok=bool(ok), token=tok if ok else None)
        if use_srv and img:
            out["image"] = "data:image/jpeg;base64," + _b64.b64encode(img).decode()
        return out
    if mode == "send":
        tok = body.get("token")
        rec = _MS_TOKENS.pop(tok, None) if tok else None
        if not rec or rec[0] != digest or rec[1] < time.time():
            raise HTTPException(409, "لازم تعمل معاينة بنفس البيانات الأول (والتأكيد صالح 10 دقايق)")
        if use_srv:
            img = rec[2]  # the exact image the admin saw in the preview
        if body.get("confirm_subs") != len(subs):
            raise HTTPException(409, f"عدد المشتركين اتغير ({len(subs)} دلوقتي)، اعمل معاينة تاني")
        res = {"admin": False, "ok": 0, "fail": 0, "failed_chats": []}
        fid = None
        for cid in [_TG_ADMIN] + subs:
            if img:
                good, nf = _tg_send_photo(cid, fid or img, txt)
                if good and nf and not fid:
                    fid = nf
            else:
                good = _tg_send_retry(cid, txt)
            if cid == _TG_ADMIN:
                res["admin"] = bool(good)
            elif good:
                res["ok"] += 1
            else:
                res["fail"] += 1
                res["failed_chats"].append(str(cid)[-4:])
        print(f"tg: manual signal {f['symbol']} admin={res['admin']} subs ok={res['ok']} fail={res['fail']}", flush=True)
        out.update(result=res)
        return out
    raise HTTPException(400, "mode")


_DEAL_HITS = []  # timestamps of site->admin deal sends (global rate limit)


def _deal_admin_run(body):
    import base64 as _b64, re as _re
    now = time.time()
    _DEAL_HITS[:] = [t for t in _DEAL_HITS if now - t < 3600]
    if _DEAL_HITS and now - _DEAL_HITS[-1] < 8:
        raise HTTPException(429, "استنى كام ثانية وجرب تاني")
    if len(_DEAL_HITS) >= 40:
        raise HTTPException(429, "عدد كبير في الساعة دي، جرب بعد شوية")
    txt, f = _ms_build({k: body.get(k) for k in ("symbol", "entry", "target", "target2", "target3", "stop")} | {"note": str(body.get("note") or "")[:300]} | {"server_chart": bool(body.get("server_chart"))})
    if not _TG_TOKEN or not _TG_ADMIN:
        raise HTTPException(503, "البوت مش متوصل")
    img = None
    d = body.get("image")
    if d:
        m = _re.match(r"data:image/(png|jpeg|jpg);base64,(.+)$", str(d), _re.S)
        if not m or len(str(d)) > 4_000_000:
            raise HTTPException(400, "صورة غير صالحة أو كبيرة")
        img = _b64.b64decode(m.group(2))
        if not _img_ok(img) or len(img) > 3_000_000:
            raise HTTPException(400, "الصورة لازم تكون JPEG أو PNG وأقل من 3MB")
    elif f.get("server_chart"):
        img = _ms_server_chart(f)
    _DEAL_HITS.append(now)
    ok = _check_send(_TG_ADMIN, txt, img)  # admin chat only, no subscriber path
    print(f"tg: deal {f['symbol']} to admin only ok={bool(ok)} chart={bool(img)}", flush=True)
    return {"text": txt, "sent": bool(ok), "has_image": bool(img), "chart_failed": bool(f.get("server_chart") and not d and not img)}


@app.post("/api/deal-to-admin")
async def deal_to_admin(req: Request):
    """Public site button: formats the manual deal and sends it to the ADMIN Telegram chat only. No key, no subscriber send; validated numbers and a global rate limit."""
    try:
        body = await req.json()
    except Exception:
        raise HTTPException(400, "bad json")
    if not isinstance(body, dict):
        raise HTTPException(400, "bad json")
    return await asyncio.to_thread(_deal_admin_run, body)


_DEAL_PW_FAILS = []  # timestamps of wrong-password attempts (global lockout)


def _deal_pw_check(pw):
    """Subscriber send from the site needs the password the owner chose (env DEAL_SEND_PASSWORD, set on the host; never in the repo). Missing env = feature off. 5 wrong tries in 15 min lock it for 15 min."""
    import secrets as _sec
    secret = os.environ.get("DEAL_SEND_PASSWORD", "")
    if not secret:
        raise HTTPException(403, "الإرسال للمشتركين من الموقع مش مفعّل")
    now = time.time()
    _DEAL_PW_FAILS[:] = [t for t in _DEAL_PW_FAILS if now - t < 900]
    if len(_DEAL_PW_FAILS) >= 5:
        raise HTTPException(429, "محاولات غلط كتير، جرب بعد 15 دقيقة")
    if not pw or not _sec.compare_digest(str(pw).encode(), secret.encode()):
        _DEAL_PW_FAILS.append(now)
        raise HTTPException(403, "الباسورد غلط")


@app.post("/api/manual-signal")
async def manual_signal(req: Request):
    """Admin-only manual signal to the bot's subscribers. mode=dry (nothing sent), preview (admin copy only, returns a confirm
    token), send (needs that token + the subscriber count shown). Never touches the daily baselines."""
    try:
        body = await req.json()
    except Exception:
        raise HTTPException(400, "bad json")
    if not isinstance(body, dict):
        raise HTTPException(400, "bad json")
    if not _is_admin_key(body.get("key")):
        _deal_pw_check(body.get("password"))
    return await asyncio.to_thread(_ms_run, body)


def _wide_label(e, en):
    """Label for a long pick whose real stop is wider than the 5% cap. Those picks go to the admin chat only."""
    if not e.get("wide") or not en:
        return ""
    sup = e.get("sup")
    where = f" (الدعم على {(sup - en) / en * 100:.1f}%)" if sup and sup < en else ""
    return f"⚠️ وقف أوسع من 5%{where} — الإشارة دي للأدمن بس، مش بتروح للمشتركين"


def _pick_text(tf, e, gate=True, idx=None, n=None):
    """One stock = one message: score, price, entry, target (+x%), stop (-x%), R/R, Wyckoff and pattern lines."""
    num = f" {idx}/{n}" if idx and n else ""
    ch = e.get("change", 0) or 0
    txt = (f"{'⭐ ' if e.get('priority') else ''}🟢 شراء{num} | {e['symbol']} {e.get('name', '')}\n"
           f"نقاط: {e['score']} | RVOL: {e['rvol']}× | RSI: {e.get('rsi', '-')}\n"
           f"السعر: {e['price']} ({'+' if ch >= 0 else ''}{ch}%)\n"
           f"الفريم: {_TG_TF_AR.get(tf, tf)}")
    if e.get("volbrk"):
        txt += "\n🚨 كسر قمة 20 مؤكد بحجم عالي"
    wl = _wyk_line(e.get("wyckoff_phase"))
    if wl:
        txt += "\n" + wl
    if e.get("pattern"):
        _pk = e["pattern"]
        txt += f"\n📐 نموذج: {_PAT_AR.get(_pk['kind'], _pk['kind'])} | خط العنق {_pk['neck']} | هدف النموذج {_pk['target']} | وقف تحت العنق {_pk['stop']}"
    if e.get("rs") is not None:
        txt += f"\n💪 القوة النسبية مقابل المؤشر: {'+' if e['rs'] >= 0 else ''}{e['rs']}%"
    for _b in (e.get("brk") or [])[:3]:
        txt += "\n" + _b
    if e.get("entry") and e.get("target") and e.get("stop"):
        en = e["entry"]
        tp = e.get("t_pct")
        if tp is None:
            tp = round((e["target"] - en) / en * 100, 1)
        sp = round(abs(en - e["stop"]) / en * 100, 1)
        _wl = _wide_label(e, en)
        if _wl:
            txt += "\n" + _wl
        if e.get("mt") and e["stop"] < en:
            txt += f"\n📥 دخول: {en}\n" + _tgt_text2(en, e["stop"], e["mt"], tf == "1D", main=e.get("target"))
        else:
            txt += (f"\n📥 دخول: {en} | 🎯 هدف: {e['target']} (+{tp}%)"
                    f"\n🛑 الوقف بالإغلاق: لو الشمعة {'اليومية ' if tf == '1D' else ''}قفلت تحت {e['stop']} (-{sp}%) | RR 1:{e.get('rr', 0)}")
    if not gate:
        txt += "\n⚠️ السوق سلبي (EGX30 تحت متوسط 50 يوم) — خد بالك من المخاطرة"
    return txt


def _picks_sorted(picks):
    return sorted(picks, key=lambda x: (-(x.get("score") or 0), x.get("symbol", "")))


def _tg_send_picks(chats, tf, picks, gate=True, header=None, cap=None, on_admin_ok=None):
    """Header (optional) then every pick as its own message, best score first, to each chat in `chats`.
    Round-robin over chats with a gap per round so each chat gets about 1 message/second."""
    picks = _picks_sorted(picks)
    if cap:
        picks = picks[:cap]
    n = len(picks)
    t0 = time.time()
    ok = {c: 0 for c in chats}
    fail = {c: 0 for c in chats}
    if header:
        for c in chats:
            (ok if _tg_send_retry(c, header) else fail)[c] += 1
        time.sleep(_PICK_GAP)
    per = {}
    for i, e in enumerate(picks, 1):
        txt = _pick_text(tf, e, gate, i, n)
        rec = {"admin": False, "subs_ok": 0, "subs_fail": 0}
        jpg = _pick_jpeg(e) if (e.get("entry") and e.get("stop")) else None
        fid = None
        cap = txt if len(txt) <= 1000 else txt[:1000]
        _chats = [c for c in chats if c == _TG_ADMIN or not e.get("wide")]  # a stop wider than 5% never reaches a subscriber
        for c in _chats:
            good = False
            if jpg:
                good, nf = _tg_send_photo(c, fid or jpg, cap)
                if good and nf and not fid:
                    fid = nf
                if good and len(txt) > 1000:
                    _tg_send_retry(c, txt)
            if not good:
                good = _tg_send_retry(c, txt)
            (ok if good else fail)[c] += 1
            if c == _TG_ADMIN:
                rec["admin"] = good
                if good and on_admin_ok:
                    try:
                        on_admin_ok(e["symbol"])
                    except Exception as ex:
                        print(f"tg: commit failed for {e['symbol']}: {type(ex).__name__}: {ex}", flush=True)
            elif good:
                rec["subs_ok"] += 1
            else:
                rec["subs_fail"] += 1
        per[e["symbol"]] = rec
        print(f"tg: pick {e['symbol']} {i}/{n} admin={'ok' if rec['admin'] else 'FAIL'} subs ok={rec['subs_ok']} fail={rec['subs_fail']}", flush=True)
        time.sleep(_PICK_GAP)
    return {"picks": n, "ok": sum(ok.values()), "failed": sum(fail.values()), "secs": round(time.time() - t0, 1),
            "subs_ok": sum(v["subs_ok"] for v in per.values()), "subs_fail": sum(v["subs_fail"] for v in per.values()), "per_stock": per}


def _scan_results_send(cid, tf, owner=None, cap=None):
    """/scan output: a short summary message, then one message per stock (best score first)."""
    key = (cid, tf)
    if key in _PICK_SENDING:
        _tg_send(cid, "⏳ لسه ببعتلك نتايج المسح السابق، استنى دقيقة.")
        return

    def run():
        _PICK_SENDING.add(key)
        try:
            st = _pscan_state(tf, owner)
            bull = list(st["bull"])
            est = int(len(bull) * _PICK_GAP) + 1
            head = _scan_results_text(tf, owner, with_picks=False)
            if bull:
                head += f"\n\n📨 هبعتلك كل سهم في رسالة لوحده ({len(bull) if not cap else min(cap, len(bull))} رسالة، ترتيب من الأعلى نقاط، حوالي {est} ثانية)."
            _tg_send_picks([cid], tf, bull, bool(st.get("mkt_gate", True)), header=head, cap=cap)
        finally:
            _PICK_SENDING.discard(key)
            if cid == _TG_ADMIN and owner is None:
                _ADMIN_WAIT_TFS.discard(tf)
    threading.Thread(target=run, daemon=True).start()


def _scan_results_text(tf, owner=None, with_picks=True):
    """Summary of the last finished scan on tf, with entry/target/stop and the market caution line."""
    st = _pscan_state(tf, owner)
    lbl = _TG_TF_AR.get(tf, tf)
    bull = sorted(st["bull"], key=lambda x: (not x.get("priority"), -x["score"]))
    scanned = st["total"] - len(st["nodata"]) - len(st["short"])
    lines = [f"🔍 نتايج مسح البامب ({lbl}، شراء فقط)" + (" — 🔒 مسح خاص بيك" if owner else ""),
             f"🟢 شراء: {len(bull)} | اتمسح {scanned} من {st['total']} سهم"]
    for e in (bull[:10] if with_picks else []):
        ln = (f"{'⭐ ' if e.get('priority') else ''}🟢 {e['symbol']} {e.get('name', '')} | نقاط {e['score']} | RVOL {e['rvol']}× | RSI {e['rsi']}"
              f" | {e['price']} ({'+' if e.get('change', 0) >= 0 else ''}{e.get('change', 0)}%)")
        if e.get("entry") and e.get("target") and e.get("stop"):
            ln += f"\n📥 دخول {e['entry']} | 🎯 هدف {e['target']} | 🛑 وقف بالإغلاق {e['stop']} | RR 1:{e.get('rr', 0)}"
        wl = _wyk_line(e.get("wyckoff_phase"))
        if wl:
            ln += "\n" + wl
        lines.append(ln)
    if not bull:
        lines.append("مفيش مرشحات حالياً.")
    elif with_picks and len(bull) > 10:
        lines.append(f"…وفيه {len(bull) - 10} تانيين على الموقع.")
    if any(e.get("priority") for e in bull):
        lines.append(f"⭐ = أولوية: حدث Wyckoff صاعد (Phase D/E) + تذبذب منخفض (ATR ≤ {_prio_cap(tf)}% على فريم {lbl})")
    if not st.get("mkt_gate", True):
        lines.append("⚠️ تنبيه: مؤشر EGX30 تحت متوسط 50 يوم — السوق سلبي، خد بالك من المخاطرة")
    return "\n".join(lines)


def _tg_scan_waiter(cid, tf, owner=None):
    """Wait for the tf scan to finish, then deliver results to the chat that asked."""
    lbl = _SCAN_BTN_TFS.get(tf, tf)
    t0 = time.time()
    if cid == _TG_ADMIN and owner is None:
        _ADMIN_WAIT_TFS.add(tf)  # the admin gets the per-stock list from this waiter, so _tg_signal must not also DM the same picks
        threading.Timer(900, lambda: _ADMIN_WAIT_TFS.discard(tf)).start()
    while time.time() - t0 < 900:
        time.sleep(10)
        st = _pscan_state(tf, owner)
        if st["state"] == "done":
            _scan_results_send(cid, tf, owner)
            return
        if st["state"] == "error":
            _tg_send(cid, f"⚠️ المسح ({lbl}) وقف بمشكلة: {st.get('error', 'غير معروفة')}\nجرب /scan تاني.")
            return
    _tg_send(cid, f"⚠️ المسح ({lbl}) خد وقت أطول من المتوقع. جرب /scan تاني.")


def _tg_scan_press(cid, tf):
    """A scan button press: only ever starts a scan on demand, never automatically.
    The admin's scan is THE shared scan (everyone sees it, picks go out as signals);
    any other user's scan is private - results go to them only, nothing is broadcast."""
    lbl = _SCAN_BTN_TFS.get(tf)
    if not lbl:
        return
    glob = _pscan_state(tf)
    if cid == _TG_ADMIN:
        fresh = glob["state"] == "done" and time.time() - glob["t"] < 900
        busy = glob["state"] in ("running", "prep")
        if fresh:
            _scan_results_send(cid, tf, None)
            return
        if not busy:
            glob.update(state="prep", done=0, total=0, error="", batch=None, loop=False, dry=False)
            threading.Thread(target=_pump_scan_job_safe, args=(tf,), daemon=True).start()
            _tg_send(cid, f"🔍 بدأ مسح ({lbl}) — أول مسح بياخد 4-8 دقايق. النتايج هتظهر للكل وتوصلك هنا.")
        else:
            _tg_send(cid, f"⏳ فيه مسح شغال على ({lbl}) دلوقتي — هبعتلك النتايج أول ما يخلص.")
        threading.Thread(target=_tg_scan_waiter, args=(cid, tf, None), daemon=True).start()
        return
    if glob["state"] in ("running", "prep"):
        # a shared scan is public anyway: attach them to it instead of doubling the load
        _tg_send(cid, f"⏳ فيه مسح عام شغال على ({lbl}) دلوقتي — هبعتلك نتايجه أول ما يخلص.")
        threading.Thread(target=_tg_scan_waiter, args=(cid, tf, None), daemon=True).start()
        return
    priv = _pscan_state(tf, cid)
    if priv["state"] == "done" and time.time() - priv["t"] < 900:
        _scan_results_send(cid, tf, cid)
        return
    if priv["state"] in ("running", "prep"):
        _tg_send(cid, f"⏳ مسحك على ({lbl}) لسه شغال — هبعتلك النتايج أول ما يخلص.")
        threading.Thread(target=_tg_scan_waiter, args=(cid, tf, cid), daemon=True).start()
        return
    if _scans_busy() >= _MAX_SCANS:
        _tg_send(cid, "⏳ السيرفر مشغول بمسح تاني دلوقتي — جرب تاني بعد شوية.")
        return
    priv.update(state="prep", done=0, total=0, error="", batch=None, loop=False)
    threading.Thread(target=_pump_scan_job_safe, args=(tf, cid), daemon=True).start()
    _tg_send(cid, f"🔍 بدأ مسح ({lbl}) — 4-8 دقايق. ده مسح خاص بيك: نتايجه ليك بس 🔒")
    threading.Thread(target=_tg_scan_waiter, args=(cid, tf, cid), daemon=True).start()


def _tg_callback(q):
    qid = q.get("id")
    frm_id = str(q.get("from", {}).get("id", ""))
    data = q.get("data") or ""
    if data.startswith("s:"):  # scan timeframe buttons: owner + active subscribers
        if frm_id != _TG_ADMIN and not _sub_active(frm_id):
            _tg_answer_cb(qid, "الأزرار دي للمشتركين النشطين بس")
            return
        _tg_answer_cb(qid, "تمام 🔍")
        _tg_scan_press(frm_id, data[2:])
        return
    if not _is_admin_chat(frm_id):
        _tg_answer_cb(qid, "الأزرار دي للأدمن بس")
        return
    if data in ("ds:ok", "ds:no"):
        with _DS_LOCK:
            job = _DS_PENDING.pop(frm_id, None)
        m0 = q.get("message", {})
        mid0 = m0.get("message_id")
        base0 = (m0.get("text") or "").strip()
        if not job:
            _tg_answer_cb(qid, "مفيش سكان مستني تأكيد")
            return
        if data == "ds:no":
            _tg_answer_cb(qid, "اتلغى ❌")
            _tg_edit_admin_msg(mid0, f"{base0}\n\n❌ اتلغى — مفيش حاجة اتبعتت.", frm_id)
            return
        if job["expires"] < time.time():
            _tg_answer_cb(qid, "التأكيد انتهى، ابعت /dailyscan تاني")
            _tg_edit_admin_msg(mid0, f"{base0}\n\n⌛ التأكيد انتهى — مفيش حاجة اتبعتت. ابعت /dailyscan تاني.", frm_id)
            return
        _tg_answer_cb(qid, "جاري السكان…")
        _tg_edit_admin_msg(mid0, f"{base0}\n\n⏳ بيشتغل…", frm_id)
        threading.Thread(target=_ds_run, args=(mid0, base0, frm_id), daemon=True).start()
        return
    if data == "bs:wno":
        with _BC_LOCK:
            was = _BC_WAIT.pop(frm_id, None)
        print("tg: /send wait cancelled by button", flush=True)
        _tg_answer_cb(qid, "اتلغى ❌")
        if was:
            _tg_edit_admin_msg(q.get("message", {}).get("message_id"), "❌ اتلغى — مفيش حاجة اتبعتت.", frm_id)
        return
    if data in ("bs:ok", "bs:no"):
        with _BC_LOCK:
            job = _BC_PENDING.pop(frm_id, None)
        m0 = q.get("message", {})
        mid0 = m0.get("message_id")
        base0 = (m0.get("text") or "").strip()
        if not job:
            _tg_answer_cb(qid, "مفيش رسالة مستنية تأكيد")
            return
        if data == "bs:no":
            _tg_answer_cb(qid, "اتلغت ❌")
            _tg_edit_admin_msg(mid0, f"{base0}\n\n❌ اتلغت — مفيش حاجة اتبعتت.", frm_id)
            return
        if job["expires"] < time.time():
            _tg_answer_cb(qid, "التأكيد انتهى، ابعت /send تاني")
            _tg_edit_admin_msg(mid0, f"{base0}\n\n⌛ التأكيد انتهى — مفيش حاجة اتبعتت. ابعت /send تاني.", frm_id)
            return
        _tg_answer_cb(qid, "جاري الإرسال…")
        _tg_edit_admin_msg(mid0, f"{base0}\n\n⏳ بيتبعت…", frm_id)
        def _bc_run():
            if job.get("msgs"):
                n, ok, failed = _bc_send_all_msgs(job["msgs"])
            else:
                n, ok, failed = _bc_send_all(job.get("text") or "")
            _tg_send(frm_id, f"✅ اتبعتت: {ok} من {n}" + (f" (فشل {failed})" if failed else ""))
        threading.Thread(target=_bc_run, daemon=True).start()
        return
    if data in ("sg:on", "sg:off"):
        _sig_set(data == "sg:off")
        _tg_answer_cb(qid, "اتوقفت ⏸" if _SIG_PAUSED else "اشتغلت ▶️")
        _tg_send(frm_id, _sig_status_text(), kb=_sig_kb())
        return
    msg = q.get("message", {})
    mid = msg.get("message_id")
    base = (msg.get("text") or "").split("\n")[0]
    try:
        action, cid = (q.get("data") or "").split(":", 1)
    except ValueError:
        _tg_answer_cb(qid)
        return
    s = _TG_SUBS.get(cid)
    if not s:
        _tg_answer_cb(qid, "المشترك ده مش موجود")
        return
    name = s.get("name", cid)
    if action == "a":
        exp = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 2 * 3600 + 30 * 86400))
        s["status"] = "active"
        s["expires"] = exp
        _subs_save()
        _tg_send(cid, f"🎉 اشتراكك اتفعل حتى {exp}. إشارات البامب (شراء فقط) هتوصلك هنا، وابعت /scan تدوس مسح على أي فريم.")
        _tg_answer_cb(qid, "اتفعل ✅")
        _tg_edit_admin_msg(mid, f"{base}\n✅ اتفعل {name} حتى {exp}", frm_id)
    elif action == "r":
        s["status"] = "inactive"
        s["expires"] = None
        _subs_save()
        _tg_send(cid, "طلب الاشتراك اترفض.")
        _tg_answer_cb(qid, "اترفض ❌")
        _tg_edit_admin_msg(mid, f"{base}\n❌ اترفض {name}", frm_id)
    elif action == "d":
        s["status"] = "inactive"
        _subs_save()
        _tg_send(cid, "اتوقف اشتراكك ⛔ ابعت /start في أي وقت عشان ترجع.")
        _tg_answer_cb(qid, "اتوقف ⛔")
        _tg_edit_admin_msg(mid, f"{base}\n⛔ اتوقف {name}", frm_id)
    else:
        _tg_answer_cb(qid)


def _tg_admin(cmd, caller=None):
    parts = cmd.split()
    if parts[0] == "/users":
        if not _TG_SUBS:
            return "مفيش مشتركين لسه."
        lines = []
        for cid, s in _TG_SUBS.items():
            st = {"active": "✅ نشط", "pending": "⏳ معلق", "inactive": "⛔ موقوف"}.get(s.get("status"), s.get("status"))
            if s.get("status") == "active" and s.get("expires") and s["expires"] < _tg_today():
                st = "⌛ منتهي"
            exp = f" حتى {s['expires']}" if s.get("expires") else ""
            un = f" @{s['username']}" if s.get("username") else ""
            lines.append(f"{st}{exp} | {s.get('name', '')}{un} | id {cid}")
        return "👥 المشتركين:\n" + "\n".join(lines)
    if parts[0] in ("/activate", "/deactivate"):
        if len(parts) < 2:
            return "الصيغة: /activate <id> [أيام] أو /deactivate <id>"
        cid = parts[1]
        s = _TG_SUBS.get(cid)
        if not s:
            return f"مفيش مشترك بالـ id ده: {cid}"
        if parts[0] == "/deactivate":
            s["status"] = "inactive"
            _subs_save()
            return f"⛔ اتوقف {s.get('name', '')} ({cid})"
        days = 30
        if len(parts) > 2:
            try:
                days = int(parts[2])
            except Exception:
                return "عدد الأيام لازم يكون رقم. مثال: /activate 123456 30 (أو 0 = بدون انتهاء)"
        s["status"] = "active"
        if days > 0:
            exp = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 2 * 3600 + days * 86400))
            s["expires"] = exp
        else:
            exp = None
            s["expires"] = None
        _subs_save()
        _tg_send(cid, "🎉 اشتراكك اتفعل" + (f" حتى {exp}." if exp else " بدون تاريخ انتهاء.") + " إشارات البامب (شراء فقط) هتوصلك هنا، وابعت /scan تدوس مسح على أي فريم.")
        return f"✅ اتفعل {s.get('name', '')} ({cid})" + (f" حتى {exp}" if exp else " بدون انتهاء")
    if parts[0] == "/site":
        if caller is not None and str(caller) != _TG_ADMIN:
            return "لينك الأدمن للمالك بس."
        secret = os.environ.get("DAILY_SCAN_SECRET", "")
        if not secret:
            return "مفيش مفتاح أدمن متظبط على السيرفر (DAILY_SCAN_SECRET)."
        # اللينك لازم يتبني على العنوان اللي الموقع شغال عليه فعلاً: المفتاح بيتخزن لكل أصل (origin) لوحده
        bases = []
        _b = os.environ.get("APP_BASE_URL", "").strip().rstrip("/")
        if _b:
            bases.append(_b)
        for _x in ("https://egx-proxy.traderai860.workers.dev", "https://egx-analyzer-eyma.onrender.com"):
            if _x not in bases:
                bases.append(_x)
        links = "\n".join(f"{b}/?adm={secret}" for b in bases)
        return ("🔗 لينك الموقع كأدمن — افتحه مرة على جهازك والمتصفح هيفتكرك:\n"
                f"{links}\n\n"
                "أول لينك هو العنوان الجديد، والتاني القديم. افتح اللي بتستخدمه — المفتاح بيتحفظ على العنوان اللي فتحته بس.\n"
                "باللينك ده: مسحك على الموقع يظهر للكل وتوصل إشاراته للمشتركين، والسكان التلقائي يشتغل. من غيره هتبقى زائر: مسحك خاص بيك بس. متبعت اللينك ده لحد ⚠️")
    return "أوامر الأدمن: /users • /activate <id> [أيام] • /deactivate <id> • /site"


def _tg_mystop(cid, txt):
    """/mystop SYMBOL STOP: recalculates risk %, RR and a 2R target from the user's own close-based stop."""
    parts = txt.replace("،", " ").split()
    try:
        sym = parts[1].upper().replace(".CA", "")
        sv = float(parts[2].replace(",", "."))
    except Exception:
        _tg_send(cid, "الاستخدام: /mystop رمز_السهم سعر_الوقف\nمثال: /mystop COMI 120.5")
        return
    def run():
        try:
            df = bot.fetch_pump_data(sym + ".CA")
            if df is None:
                _tg_send(cid, f"مفيش بيانات كفاية لـ {sym}")
                return
            rec = bot.generate_recommendation(df, bot.calculate_indicators(df), bot.find_key_levels(df), symbol=sym + ".CA")
            en = float(rec["entry"]); tg = float(rec["target1"])
            if not (0 < sv < en):
                _tg_send(cid, f"الوقف لازم يكون أقل من سعر الدخول {en:.2f}")
                return
            risk = en - sv
            _tg_send(cid, f"✏️ {sym} بوقفك أنت\n📥 دخول: {en:.2f}\n🛑 الوقف بالإغلاق: لو الشمعة اليومية قفلت تحت {sv:.2f} (-{risk / en * 100:.1f}%)\n"
                          f"🎯 هدف: {tg:.2f} (+{(tg - en) / en * 100:.1f}%) | RR 1:{(tg - en) / risk:.2f}\n"
                          f"لو عايز RR 1:2 من وقفك: هدف {en + 2 * risk:.2f} (+{risk * 2 / en * 100:.1f}%)")
        except Exception as ex:
            _tg_send(cid, f"حصلت مشكلة في الحساب: {type(ex).__name__}")
    threading.Thread(target=run, daemon=True).start()


def _norm_ar(t):
    t = str(t or "").strip().lower()
    for a, b in (("أ", "ا"), ("إ", "ا"), ("آ", "ا"), ("ى", "ي"), ("ة", "ه"), ("ـ", "")):
        t = t.replace(a, b)
    return " ".join(t.split())


def _check_lookup(q):
    """Ticker (COMI) or part of the Arabic name. Returns (list of (sym, name)); one item = resolved."""
    q = str(q or "").strip()
    qs = q.upper().replace(".CA", "")
    if qs + ".CA" in bot.EGYPTIAN_STOCKS:
        return [(qs, bot.EGYPTIAN_STOCKS[qs + ".CA"])]
    nq = _norm_ar(q)
    if len(nq) < 2:
        return []
    hits = [(k.replace(".CA", ""), v) for k, v in bot.EGYPTIAN_STOCKS.items() if nq in _norm_ar(v)]
    exact = [h for h in hits if _norm_ar(h[1]) == nq]
    return exact if len(exact) == 1 else hits


def _check_build(sym, name):
    """Same analysis and message as a daily-scan pick for ONE stock, with an honest note when it is below the cutoff.
    Returns (text, jpeg_or_None) or raises ValueError(message for the user)."""
    df = bot._clean_ohlcv(tv_data.fetch_tv_history(sym, bars=250, interval="1D"))
    if df is None or len(df) < 30:
        raise ValueError(f"مفيش بيانات كفاية لـ {sym} دلوقتي")
    try:
        idx_df = bot._clean_ohlcv(tv_data.fetch_tv_history("EGX30", bars=60, interval="1D"))
    except Exception:
        idx_df = None
    st = bot.detect_strong_setup(df, sym + ".CA", idx_df=idx_df)
    if not st or st["signal"] == "ERROR":
        raise ValueError(f"مقدرتش أحسب تحليل {sym} دلوقتي")
    e = _clean({"symbol": sym, "name": name, "price": st["price"], "change": st.get("price_change", 0),
                "signal": st["signal"], "score": st["score"], "rvol": st["rvol"], "rsi": st["rsi"],
                "wyckoff_phase": st.get("wyckoff_phase"), "volbrk": st.get("vol_breakout"), "rs": st.get("rs_pct")})
    try:
        for pt in _patterns.scan_df(df):
            if pt["dir"] == "long":
                e["pattern"] = {"kind": pt["kind"], "neck": round(pt["neck"], 2), "target": round(pt["target"], 2), "stop": round(pt["stop"], 2)}
    except Exception:
        pass
    try:
        e["brk"] = [x["text"] for x in _patterns.recent_breakouts(df)]
    except Exception:
        e["brk"] = []
    e.update(_scan_trade(df, sym + ".CA", "long"))
    ok = st["score"] >= _BULL_MIN_SCORE
    body = _pick_text("1D", e, True)
    if ok:
        head = f"🔎 فحص سهم واحد (نفس تحليل السكان اليومي) ✅ بيعدي الحد ({st['score']} من {_BULL_MIN_SCORE}): بيتحسب إشارة شراء\n"
    else:
        head = (f"🔎 فحص سهم واحد (نفس تحليل السكان اليومي)\n⚠️ تحت حد الإشارة: نقاطه {st['score']} والحد {_BULL_MIN_SCORE}. "
                f"ده مش إشارة شراء ومش هيتبعت للمشتركين، معلومات للاطلاع بس.\n")
    tail = "\nالشمعة النهاردة لو لسه مقفلتش (قبل 14:30) النقاط ممكن تتغير." if not _egx_closed_now() else ""
    txt = head + body.replace("🟢 شراء", "🟢 شراء" if ok else "⚪ تحليل", 1) + tail + "\nللمعلومة فقط مش نصيحة مالية."
    jpg = _pick_jpeg(e) if (e.get("entry") and e.get("stop")) else None
    return txt, jpg


def _egx_closed_now():
    try:
        import datetime as _dt, zoneinfo as _zi
        n = _dt.datetime.now(_zi.ZoneInfo("Africa/Cairo"))
        return n.weekday() in (4, 5) or n.hour * 60 + n.minute >= 14 * 60 + 35 or n.hour < 10
    except Exception:
        return False


def _check_send(cid, txt, jpg):
    """Reply to ONE chat only (never a broadcast): photo with caption when it fits, else photo then text; text alone if the photo fails."""
    if jpg:
        if len(txt) <= 1000:
            if _tg_send_photo(cid, jpg, txt)[0]:
                return True
        else:
            if _tg_send_photo(cid, jpg, txt.split("\n")[0])[0]:
                return bool(_tg_send_retry(cid, txt))
    return bool(_tg_send_retry(cid, txt))


def _tg_check(cid, txt):
    parts = txt.split(None, 1)
    q = parts[1].strip() if len(parts) > 1 else ""
    if not q:
        _tg_send(cid, "الاستخدام: /check رمز_السهم أو اسمه\nمثال: /check TMGH أو /check طلعت مصطفى\nبيرجعلك نفس تحليل السكان اليومي لسهم واحد (مع شارت)، ليك انت بس.")
        return
    hits = _check_lookup(q)
    if not hits:
        _tg_send(cid, f"مش لاقي سهم باسم «{q[:30]}». جرب الرمز (مثلا COMI) أو جزء من الاسم بالعربي.")
        return
    if len(hits) > 1:
        _tg_send(cid, "لقيت أكتر من سهم، ابعت الرمز:\n" + "\n".join(f"{a} — {b}" for a, b in hits[:8]))
        return
    sym, name = hits[0]
    _tg_send(cid, f"⏳ بحلل {sym} {name}...")

    def run():
        try:
            t, j = _check_build(sym, name)
            _check_send(cid, t, j)
        except ValueError as ex:
            _tg_send(cid, f"⚠️ {ex}")
        except Exception as ex:
            print(f"tg: /check {sym} failed: {type(ex).__name__}: {ex}", flush=True)
            _tg_send(cid, "حصلت مشكلة في التحليل، جرب تاني بعد شوية.")
    threading.Thread(target=run, daemon=True).start()


@app.get("/api/check-admin")
async def check_admin_api(sym: str = "", key: str = ""):
    """Admin key only: run the single-stock check and deliver it to the ADMIN chat only. Never touches subscribers."""
    if not _is_admin_key(key):
        raise HTTPException(404)
    hits = _check_lookup(sym)
    if len(hits) != 1:
        raise HTTPException(400, "رمز غير واضح")
    if not _TG_TOKEN or not _TG_ADMIN:
        raise HTTPException(503, "البوت مش متوصل")
    t, j = await asyncio.to_thread(_check_build, *hits[0])
    ok = await asyncio.to_thread(_check_send, _TG_ADMIN, t, j)
    return {"sent_to_admin": bool(ok), "symbol": hits[0][0], "has_image": bool(j), "chars": len(t)}


@app.get("/api/admin/audience")
async def admin_audience(key: str = ""):
    """Admin key only: how many activated subscribers a broadcast would reach. Sends nothing."""
    if not _is_admin_key(key):
        raise HTTPException(404)
    targets = [cid for cid in _TG_SUBS if cid != _TG_ADMIN and _sub_active(cid)]
    return {"recipients": len(targets), "bot": bool(_TG_TOKEN)}


@app.post("/api/admin/broadcast")
async def admin_broadcast(request: Request, key: str = ""):
    """Admin key only: one message to the activated subscribers (never the admin), paced, with a delivery report."""
    if not _is_admin_key(key):
        raise HTTPException(404)
    if not _TG_TOKEN:
        raise HTTPException(503, "البوت مش متوصل")
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "طلب غير صالح")
    if not body.get("confirm"):
        raise HTTPException(400, "الإرسال محتاج تأكيد")
    text = str(body.get("text") or "").strip()
    if not text:
        raise HTTPException(400, "الرسالة فاضية")
    if len(text) > 4000:
        raise HTTPException(400, "الرسالة أطول من حد تليجرام (4000 حرف)")
    n, ok, failed = await asyncio.to_thread(_bc_send_all, text)
    return {"recipients": n, "ok": ok, "failed": failed}


# ---- admin broadcast from the bot: /send ----
_BC_PENDING = {}   # admin chat id -> {"text": str, "expires": float}: a preview waiting for the تأكيد tap
_BC_TTL = 600      # the confirmation dies after 10 minutes
_BC_LOCK = threading.Lock()
_BC_WAIT = {}      # admin chat id -> expiry: /send was sent alone, the next message (text or media) becomes the broadcast
_BC_GROUP = {}     # admin chat id -> {"gid": str, "msgs": [message], "timer": Timer}: an album being collected
_BC_KINDS = ("text", "photo", "video", "document", "audio", "voice", "animation", "sticker", "video_note")


def _bc_kind(m):
    """Which kind of message this is (photo, video, text...), or "" when the bot cannot copy it."""
    for k in _BC_KINDS:
        if m.get(k):
            return k
    return ""


def _bc_src(m):
    """(chat_id, message_id) of a source message, or None when it cannot be copied."""
    if not _bc_kind(m):
        return None
    mid = m.get("message_id")
    fc = (m.get("chat") or {}).get("id")
    if not mid or not fc:
        return None
    return (str(fc), int(mid))


def _bc_send_all_msgs(msgs):
    """Copy the source message (or every item of an album) to each activated subscriber, paced."""
    targets = _bc_targets()
    ok = 0
    failed = 0
    for i, cid in enumerate(targets):
        good = True
        for fc, mid in msgs:
            if not _tg_copy(cid, fc, mid):
                good = False
        if good:
            ok += 1
        else:
            failed += 1
        if i < len(targets) - 1:
            time.sleep(0.08)  # ~12 recipients a second, well under Telegram's limit
    print(f"admin media broadcast: {ok}/{len(targets)} ok, {failed} failed, items={len(msgs)}", flush=True)
    return len(targets), ok, failed


def _bc_targets():
    """Activated subscribers only, never the admin chat."""
    return [cid for cid in _TG_SUBS if not _is_admin_chat(cid) and _sub_active(cid)]


def _bc_send_all(text):
    """One message to every activated subscriber, paced. Returns (recipients, ok, failed)."""
    targets = _bc_targets()
    ok = 0
    failed = 0
    for i, cid in enumerate(targets):
        if _tg_send(cid, text):
            ok += 1
        else:
            failed += 1
        if i < len(targets) - 1:
            time.sleep(0.08)  # ~12 messages a second, well under Telegram's limit
    print(f"admin broadcast: {ok}/{len(targets)} ok, {failed} failed", flush=True)
    return len(targets), ok, failed


def _tg_send_cmd(cid, txt, msg):
    """Admin only: /send TEXT, or reply to any message with /send to use that message. Preview + count + a
    تأكيد tap. Nothing goes out until the tap, and the confirmation expires."""
    body = txt[len("/send"):].strip()
    if not body:
        rep = msg.get("reply_to_message") or {}
        if _bc_src(rep):
            with _BC_LOCK:
                _BC_WAIT.pop(cid, None)
            print(f"tg: /send from a replied {_bc_kind(rep)}", flush=True)
            _bc_preview_msgs(cid, [_bc_src(rep)])
            return
        body = (rep.get("text") or rep.get("caption") or "").strip()
    if not body:
        with _BC_LOCK:
            _BC_WAIT[cid] = time.time() + _BC_TTL
        print("tg: /send waiting for text", flush=True)
        _tg_send(cid, "ابعت الرسالة أو الصورة أو الفيديو أو الملف اللي عايز تبعته للمشتركين (رسالة واحدة، أو ألبوم صور). هتشوف معاينة قبل ما يتبعت أي حاجة.",
                 kb=[[{"text": "❌ إلغاء", "callback_data": "bs:wno"}]])
        return
    with _BC_LOCK:
        _BC_WAIT.pop(cid, None)
    _bc_preview(cid, body)


def _bc_preview(cid, body):
    if len(body) > 4000:
        _tg_send(cid, "الرسالة أطول من حد تليجرام (4000 حرف).")
        return
    n = len(_bc_targets())
    with _BC_LOCK:
        _BC_PENDING[cid] = {"text": body, "expires": time.time() + _BC_TTL}
    kb = [[{"text": "✅ تأكيد", "callback_data": "bs:ok"},
           {"text": "❌ إلغاء", "callback_data": "bs:no"}]]
    print(f"tg: /send preview subs={n} chars={len(body)}", flush=True)
    _tg_send(cid, f"📣 هيوصل للمشتركين المفعّلين ({n}):\n\n{body}\n\n"
                  f"مفيش حاجة هتتبعت غير لما تدوس تأكيد. التأكيد بيقف بعد 10 دقايق.", kb=kb)


def _bc_preview_msgs(cid, srcs):
    """Preview a media (or copied text) broadcast: copy the item back to the admin chat, then a summary
    with the recipient count and the تأكيد/إلغاء buttons. Nothing goes out until the tap."""
    srcs = [s for s in srcs if s]
    if not srcs:
        _tg_send(cid, "مقدرتش أقرا الرسالة دي. ابعت تاني.")
        return
    n = len(_bc_targets())
    with _BC_LOCK:
        _BC_PENDING[cid] = {"msgs": srcs, "expires": time.time() + _BC_TTL}
    for fc, mid in srcs:
        _tg_copy(cid, fc, mid)
    kb = [[{"text": "✅ تأكيد", "callback_data": "bs:ok"},
           {"text": "❌ إلغاء", "callback_data": "bs:no"}]]
    extra = f" ({len(srcs)} حاجات)" if len(srcs) > 1 else ""
    print(f"tg: /send preview subs={n} items={len(srcs)}", flush=True)
    _tg_send(cid, f"📣 ده اللي هيوصل للمشتركين المفعّلين ({n}){extra}. راجعه فوق ☝️\n\n"
                  "مفيش حاجة هتتبعت غير لما تدوس تأكيد. التأكيد بيقف بعد 10 دقايق.", kb=kb)


def _bc_group_done(cid, gid):
    """The album stopped arriving: preview every item that came in."""
    with _BC_LOCK:
        g = _BC_GROUP.pop(cid, None)
        _BC_WAIT.pop(cid, None)
    if not g or g.get("gid") != gid:
        return
    srcs = [_bc_src(m) for m in g.get("msgs") or []]
    print(f"tg: /send album done items={len(g.get('msgs') or [])}", flush=True)
    _bc_preview_msgs(cid, srcs)


# ---- manual daily scan from the bot: /dailyscan ----
_DS_PENDING = {}   # admin chat id -> {"expires": float}: a /dailyscan preview waiting for the تأكيد tap
_DS_LOCK = threading.Lock()
_DS_WHY_AR = {
    "signals paused": "⏸ الإشارات موقوفة دلوقتي، والسكان اليومي ماشي على نفس القاعدة — شغّلها من /signals وبعدها ابعت /dailyscan.",
    "no EGX bar today (holiday or data unavailable)": "📅 مفيش شمعة يومية لـ EGX30 النهارده — السوق مقفول أو البيانات لسه مجتش. مش هشغل السكان دلوقتي؛ جرب تاني بعد الإغلاق بشوية.",
    "already ran today": "✅ السكان اليومي اشتغل خلاص النهارده — مش هبعت نفس الحاجة تاني. لو محتاج تجبره، قولي.",
    "daily scan already running": "⏳ السكان شغال دلوقتي — استنى يخلص الأول.",
}


def _tg_dailyscan(cid):
    """Admin only: /dailyscan runs the daily (1D) batch by hand. Same gates, same job and same
    delivery as the 15:00 trigger (_daily_scan_start), behind a preview + تأكيد like /send, so
    nothing reaches a subscriber until the tap. Off the poll thread: the holiday gate fetches a
    live daily bar."""
    why = _daily_scan_block()
    if why:
        _tg_send(cid, _DS_WHY_AR.get(why, f"⚠️ مش هشغل السكان: {why}"))
        print(f"tg: /dailyscan blocked {why}", flush=True)
        return
    n = len(_bc_targets())
    with _DS_LOCK:
        _DS_PENDING[cid] = {"expires": time.time() + _BC_TTL}
    kb = [[{"text": "✅ تأكيد", "callback_data": "ds:ok"},
           {"text": "❌ إلغاء", "callback_data": "ds:no"}]]
    _tg_send(cid, f"🕘 السكان اليومي — {_tg_today()}\n\n"
                  f"هيوصل لـ {n} مشترك مفعّل + نسخة ليك.\n"
                  "سكان الإغلاق اليومي (1D)، بياخد دقيقة–دقيقتين. لو مفيش إشارات قوية جديدة، مش هيتبعت حاجة لحد.\n\n"
                  "مفيش حاجة هتتبعت غير لما تدوس تأكيد. التأكيد بيقف بعد 10 دقايق.", kb=kb)
    print(f"tg: /dailyscan preview subs={n}", flush=True)


def _ds_run(mid, base, cid=None):
    """After the تأكيد tap: start the same daily batch the cron starts, wait for it to finish and
    report the same result the batch produces (picks + recipients), or the honest quiet/blocked case."""
    cid = cid or _TG_ADMIN
    try:
        r = _daily_scan_start()
        if not r.get("started"):
            why = r.get("reason")
            _tg_edit_admin_msg(mid, f"{base}\n\n{_DS_WHY_AR.get(why, f'⚠️ مش هشغل السكان: {why}')}", cid)
            print(f"tg: /dailyscan refused {why}", flush=True)
            return
        st = _pscan_state("1D")
        t0 = time.time()
        while st["state"] in ("prep", "running") and time.time() - t0 < 1200:
            time.sleep(5)
        b = st.get("batch") or {}
        picks = b.get("picks") or []
        if st["state"] in ("prep", "running"):
            msg = "⏳ السكان لسه شغال بعد 20 دقيقة. مش هقفل حاجة — النتيجة هتوصلك زي العادي لما يخلص."
        elif st["state"] == "error":
            msg = f"⚠️ السكان وقف بخطأ: {str(st.get('error') or '')[:160]}\nمفيش رسالة اتبعتت للمشتركين."
        elif not picks:
            msg = (f"✅ السكان اليومي خلص ({_tg_today()}) — مفيش إشارات قوية جديدة النهارده، "
                   "فمفيش رسالة اتبعتت لحد، والنهارده اتسجل إنه اشتغل.")
        elif not b.get("admin_ok"):
            msg = "⚠️ السكان خلص بس رسالة الأدمن مأوصلتش، فمفيش حاجة اتبعتت للمشتركين. جرب تاني."
        else:
            kind = "فرص شراء في سوق سلبي" if b.get("kind") == "fallback" else "إشارات قوية"
            msg = (f"✅ السكان اليومي خلص ({_tg_today()}): {len(picks)} سهم {kind} — {', '.join(picks)}.\n"
                   f"اتبعتوا ليك ولـ {b.get('subs', 0)} مشترك. نتيجة التسليم التفصيلية هتوصلك في رسالة لوحدها.")
        _tg_send(cid, msg)
        print(f"tg: /dailyscan done state={st['state']} picks={len(picks)} subs={b.get('subs', 0)}", flush=True)
    except Exception as ex:
        print(f"tg: /dailyscan failed {type(ex).__name__}: {ex}", flush=True)
        _tg_send(cid, "⚠️ حصلت مشكلة وأنا بشغل السكان اليومي. جرب تاني.")


def _tg_deal(cid, txt):
    """Admin only: /deal SYM entry near [mid [far]] stop. Replies to the ADMIN chat only with the exact subscriber-style manual message + chart. Sends nothing to subscribers."""
    use = ("الاستخدام: /deal الرمز الدخول القريب [المتوسط [البعيد]] الوقف\n"
           "مثال: /deal ORHD 11.2 11.6 12.1 13 10.4\n"
           "آخر رقم هو الوقف، والرقم اللي بعد الدخول هو أهداف (من 1 لـ 3). بيرجعلك الرسالة بشكل المشتركين مع الشارت، ليك انت بس، وتبعتها بنفسك.")
    p = txt.replace("،", " ").split()[1:]
    if len(p) < 4 or len(p) > 6:
        _tg_send(cid, use)
        return
    try:
        nums = [float(x.replace(",", ".")) for x in p[1:]]
    except Exception:
        _tg_send(cid, use)
        return
    body = {"symbol": p[0], "entry": nums[0], "stop": nums[-1], "server_chart": True}
    t = nums[1:-1]
    body["target"] = t[0]
    if len(t) > 1:
        body["target2"] = t[1]
    if len(t) > 2:
        body["target3"] = t[2]
    try:
        text, f = _ms_build(body)
    except HTTPException as ex:
        _tg_send(cid, f"⚠️ {ex.detail}\n\n{use}")
        return
    _tg_send(cid, "⏳ بجهز الرسالة والشارت...")

    def run():
        try:
            jpg = _ms_server_chart(f)
            ok = _check_send(cid, text, jpg)
            print(f"tg: /deal {f['symbol']} admin-only ok={bool(ok)} chart={bool(jpg)}", flush=True)
            if jpg is None:
                _tg_send(cid, "ملحوظة: الشارت معملش، الرسالة نصية بس.")
        except Exception as ex:
            print(f"tg: /deal failed: {type(ex).__name__}", flush=True)
            _tg_send(cid, "حصلت مشكلة، جرب تاني.")
    threading.Thread(target=run, daemon=True).start()


def _tg_handle(msg):
    chat = msg.get("chat", {})
    cid = str(chat.get("id", ""))
    if chat.get("type") != "private" or not cid:
        return
    txt = (msg.get("text") or "").strip()
    frm = msg.get("from", {})
    if _is_admin_chat(cid) and cid in _BC_WAIT:
        # /send was sent alone: this message is the broadcast text, unless it is a command or not text
        with _BC_LOCK:
            exp = _BC_WAIT.pop(cid, 0)
        if exp < time.time():
            print("tg: /send wait expired", flush=True)
            if not txt.startswith("/"):
                _tg_send(cid, "⌛ الوقت خلص ومفيش حاجة اتبعتت. ابعت /send من الأول.")
                return
        elif txt.startswith("/cancel"):
            print("tg: /send wait cancelled by /cancel", flush=True)
            _tg_send(cid, "❌ اتلغى — مفيش حاجة اتبعتت.")
            return
        elif txt.startswith("/"):
            print("tg: /send wait cancelled by another command", flush=True)
        elif not _bc_kind(msg):
            with _BC_LOCK:
                _BC_WAIT[cid] = exp
            _tg_send(cid, "النوع ده مش مدعوم في الإرسال. ابعت نص أو صورة أو فيديو أو ملف أو صوت أو ستيكر.")
            return
        elif msg.get("media_group_id"):
            gid = msg.get("media_group_id")
            with _BC_LOCK:
                g = _BC_GROUP.get(cid)
                if g and g.get("gid") == gid:
                    g["msgs"].append(msg)
                else:
                    g = {"gid": gid, "msgs": [msg]}
                    _BC_GROUP[cid] = g
                _BC_WAIT[cid] = exp  # keep waiting: the rest of the album is on its way
                try:
                    if g.get("timer"):
                        g["timer"].cancel()
                except Exception:
                    pass
                t = threading.Timer(1.5, _bc_group_done, args=(cid, gid))
                t.daemon = True
                g["timer"] = t
                t.start()
            print(f"tg: /send album item n={len(g['msgs'])}", flush=True)
            return
        else:
            print(f"tg: /send {_bc_kind(msg)} received", flush=True)
            _bc_preview_msgs(cid, [_bc_src(msg)])
            return
    if txt.startswith("/mystop"):
        if cid == _TG_ADMIN or _sub_active(cid):
            _tg_mystop(cid, txt)
        else:
            _tg_send(cid, "الأمر ده للمشتركين النشطين بس. ابعت /start للاشتراك.")
        return
    if txt.startswith("/deal"):
        if _is_admin_chat(cid):
            threading.Thread(target=_tg_deal, args=(cid, txt), daemon=True).start()
        else:
            _tg_send(cid, "الأمر ده للأدمن بس.")
        return
    if txt.startswith("/contact"):
        _tg_send(cid, "للتواصل مع فريق SMC: @SMC_EGX\nابعت رسالتك على تليجرام وهنرد عليك في أقرب وقت.")
        return
    if txt.startswith("/dailyscan"):
        if _is_admin_chat(cid):
            # the holiday gate fetches a live daily bar: keep it off the poll thread
            threading.Thread(target=_tg_dailyscan, args=(cid,), daemon=True).start()
        return  # admin only: nobody else gets an answer
    if txt.startswith("/send"):
        if _is_admin_chat(cid):
            _tg_send_cmd(cid, txt, msg)
        return  # admin only: nobody else gets an answer
    if txt.startswith("/check"):
        if cid == _TG_ADMIN or _sub_active(cid):
            # a /check fetches live data: keep it off the poll thread like /alert,
            # or one slow lookup holds up everybody else's messages
            threading.Thread(target=_tg_check, args=(cid, txt), daemon=True).start()
        else:
            _tg_send(cid, "الأمر ده للمشتركين النشطين بس. ابعت /start للاشتراك.")
        return
    if txt.startswith("/scan"):
        if cid == _TG_ADMIN or _sub_active(cid):
            _tg_send(cid, "اختار فريم المسح 🔍 (شراء فقط — المسح بيبدأ بس لما تدوس زرار):", kb=_scan_btn_kb())
        else:
            _tg_send(cid, "الأمر ده للمشتركين النشطين بس. ابعت /start للاشتراك.")
        return
    if txt.startswith("/alert") or txt.startswith("/delalert"):
        if cid == _TG_ADMIN or _sub_active(cid):
            # /alert may fetch a live quote to work out the direction: never on the poll thread,
            # or one user's command holds up everybody else's messages
            threading.Thread(target=_tg_alert_cmd, args=(cid, txt), daemon=True).start()
        else:
            _tg_send(cid, "تنبيهات السعر للمشتركين النشطين بس. ابعت /start للاشتراك.")
        return
    if _is_admin_chat(cid) and txt.startswith("/"):
        if txt.startswith("/signals"):
            _a = txt.split()[1:2]
            if _a and _a[0] in ("on", "off"):
                _sig_set(_a[0] == "off")
            _tg_send(cid, _sig_status_text(), kb=_sig_kb())
        elif txt.startswith("/users"):
            _tg_send(cid, _tg_admin(txt), kb=_users_kb())
        else:
            _tg_send(cid, _tg_admin(txt, cid))
        return
    if txt.startswith("/start"):
        s = _TG_SUBS.get(cid)
        if s and _sub_active(cid):
            _tg_send(cid, "اشتراكك شغال بالفعل ✅ إشارات البامب بتوصلك هنا. ابعت /scan عشان تدوس مسح على أي فريم.")
            return
        if not s:
            name = " ".join(x for x in [frm.get("first_name", ""), frm.get("last_name", "")] if x).strip() or "مستخدم"
            _TG_SUBS[cid] = {"name": name, "username": frm.get("username", ""), "status": "pending",
                             "expires": None, "requested_at": _tg_today()}
            _subs_save()
            _tg_send(cid, "أهلاً بيك 👋 طلبك اتسجل. الاشتراك مدفوع — هيتفعل بعد تأكيد الدفع.")
            if _TG_ADMIN:
                un = f" @{frm['username']}" if frm.get("username") else ""
                _tg_send(_TG_ADMIN, f"🔔 طلب اشتراك جديد: {name}{un} | id {cid}",
                         kb=[[{"text": "✅ تفعيل 30 يوم", "callback_data": f"a:{cid}"}],
                             [{"text": "❌ رفض", "callback_data": f"r:{cid}"}]])
        elif s.get("status") == "pending":
            _tg_send(cid, "طلبك لسه مستني التفعيل.")
        else:
            s["status"] = "pending"
            _subs_save()
            _tg_send(cid, "تمام، طلبك اتبعت للتفعيل تاني.")
        return
    if txt.startswith("/stop"):
        s = _TG_SUBS.get(cid)
        if s:
            s["status"] = "inactive"
            _subs_save()
        _tg_send(cid, "اتوقف اشتراكك ⛔ ابعت /start في أي وقت عشان ترجع.")
        return
    if txt:
        _tg_send(cid, "الأوامر المتاحة: /start للاشتراك • /scan للمسح • للتواصل: @SMC_EGX")


def _tg_alert_cmd(cid, txt):
    """Price alerts over Telegram: /alert COMI 25.5 [فوق|تحت] sets a one-shot alert DM'd to the
    setter only; /alerts lists them; /delalert <number|SYM|الكل> removes. Runs on the server,
    so it fires with the app closed. Free and light: one batched quote fetch per tick, only
    while alerts exist."""
    parts = txt.split()
    cmd = parts[0]
    if cmd == "/alerts":
        with _TG_LOCK:
            mine = list(_TG_ALERTS.get(cid, []))
        if not mine:
            _tg_send(cid, "مفيش تنبيهات مظبوطة عندك. ابعت مثلًا: /alert COMI 25.5")
            return
        lines = ["🔔 تنبيهاتك الحالية:"]
        for i, a in enumerate(mine, 1):
            lines.append(f"{i}. {a['sym']} {a.get('name') or ''} — {'فوق' if a['dir'] == 'above' else 'تحت'} {a['target']}")
        lines.append("لمسح واحد: /delalert رقمه أو رمزه • لمسح الكل: /delalert الكل")
        _tg_send(cid, "\n".join(lines))
        return
    if cmd == "/delalert":
        if len(parts) < 2:
            _tg_send(cid, "الصيغة: /delalert رقم التنبيه من /alerts (أو الرمز أو الكل)")
            return
        arg = parts[1].upper()
        with _TG_LOCK:
            cur = list(_TG_ALERTS.get(cid, []))
            if arg in ("الكل", "ALL"):
                _TG_ALERTS[cid] = []
            elif arg.isdigit() and 1 <= int(arg) <= len(cur):
                cur.pop(int(arg) - 1)
                _TG_ALERTS[cid] = cur
            else:
                _TG_ALERTS[cid] = [a for a in cur if a["sym"] != arg]
            left = len(_TG_ALERTS.get(cid, []))
        _subs_save()
        _tg_send(cid, f"تمام 🗑 فاضل ليك {left} تنبيه. /alerts للعرض")
        return
    # /alert SYM PRICE [فوق|تحت|above|below]
    if len(parts) < 3:
        _tg_send(cid, "الصيغة: /alert الرمز السعر — مثال: /alert COMI 25.5\nبهديك تنبيه لما السعر يوصله (فوق أو تحت على حسب سعره دلوقتي). عايز تحدد بنفسك؟ /alert COMI 25.5 فوق")
        return
    sym = parts[1].upper().replace(".CA", "")
    try:
        target = float(parts[2])
    except Exception:
        _tg_send(cid, "السعر لازم يكون رقم. مثال: /alert COMI 25.5")
        return
    if target <= 0:
        _tg_send(cid, "السعر لازم يكون أكبر من صفر.")
        return
    known = {k.replace(".CA", "") for k in bot.EGYPTIAN_STOCKS} | {i["symbol"] for i in tv_data.INDICES}
    if sym not in known:
        _tg_send(cid, f"الرمز {sym} مش معروف عندي — تأكد منه من قايمة الأسهم على الموقع.")
        return
    direction = None
    if len(parts) > 3:
        w = parts[3]
        if w in ("فوق", "above", "اعلى", "أعلى"):
            direction = "above"
        elif w in ("تحت", "below", "اسفل", "أسفل"):
            direction = "below"
    if direction is None:
        try:
            q = tv_data.fetch_tv_quotes_ws([sym]) or {}
            cur = (q.get(sym) or {}).get("c")
        except Exception:
            cur = None
        if cur is None:
            _tg_send(cid, "مقدرتش أجيب السعر الحالي عشان أحدد الاتجاه — حددها بنفسك: /alert COMI 25.5 فوق (أو تحت)")
            return
        if abs(cur - target) < 1e-9:
            _tg_send(cid, f"السعر واقف عند {target} بالفعل 😅 حدد الاتجاه: فوق أو تحت.")
            return
        direction = "above" if target > cur else "below"
    name = bot.EGYPTIAN_STOCKS.get(sym + ".CA", sym)
    with _TG_LOCK:
        lst = _TG_ALERTS.setdefault(cid, [])
        if len(lst) >= 20:
            _tg_send(cid, "وصلت للحد الأقصى (20 تنبيه). امسح شوية بـ /delalert الأول.")
            return
        if any(a["sym"] == sym and a["target"] == target and a["dir"] == direction for a in lst):
            _tg_send(cid, "التنبيه ده متظبط عندك بالفعل.")
            return
        lst.append({"sym": sym, "name": name, "target": target, "dir": direction, "set_at": _tg_today()})
    _subs_save()
    _tg_send(cid, (f"تم ✅ هبعتلك هنا أول ما {sym} {name} {'يوصل فوق' if direction == 'above' else 'ينزل تحت'} {target}.\n"
                   "التنبيه شغال من السيرفر، يوصلك حتى والتطبيق مقفول. بيانات متأخرة ~15 دقيقة. /alerts للعرض • /delalert للمسح"))


def _tg_alert_tick():
    """One price-alert check: batched quotes for the symbols that have alerts, DM the owner on a
    cross, remove fired alerts, persist. Skips the fetch entirely when nobody has alerts."""
    with _TG_LOCK:
        snap = {cid: list(lst) for cid, lst in _TG_ALERTS.items() if lst}
    if not snap:
        return
    syms = sorted({a["sym"] for lst in snap.values() for a in lst})
    try:
        q = tv_data.fetch_tv_quotes_ws(syms)
    except Exception:
        return
    if not q:
        return
    changed = False
    for cid, lst in snap.items():
        for a in lst:
            qq = q.get(a["sym"]) or {}
            px = qq.get("c")
            if px is None:
                continue
            hit = (a["dir"] == "above" and px >= a["target"]) or (a["dir"] == "below" and px <= a["target"])
            if not hit:
                continue
            with _TG_LOCK:
                cur = _TG_ALERTS.get(cid, [])
                if not any(x is a for x in cur):
                    continue  # fired or removed already
                _TG_ALERTS[cid] = [x for x in cur if x is not a]
                changed = True
            ch = qq.get("ch")
            _tg_send(cid, (f"🔔 تنبيه سعر: {a['sym']} {a.get('name') or ''}\n"
                           f"السعر {'وصل فوق' if a['dir'] == 'above' else 'نزل تحت'} {a['target']} — دلوقتي {round(float(px), 3)}"
                           + (f" ({'+' if (ch or 0) >= 0 else ''}{round(float(ch), 2)}%)" if ch is not None else "")
                           + "\nبيانات متأخرة ~15 دقيقة. التنبيه ده ليك بس 🔒"))
    if changed:
        _subs_save()


def _tg_alert_loop():
    while True:
        time.sleep(75)
        try:
            _tg_alert_tick()
        except Exception as ex:
            print(f"tg: alert loop error {type(ex).__name__}: {ex}", flush=True)


def _tg_poll():
    print("tg: poll thread started", flush=True)
    offset = 0
    fails = 0
    while True:
        try:
            r = _rq.get(f"https://api.telegram.org/bot{_TG_TOKEN}/getUpdates",
                        params={"offset": offset, "timeout": 25}, timeout=35)
            if r.status_code != 200:
                fails += 1
                if fails <= 5 or fails % 20 == 0:
                    print(f"tg: getUpdates HTTP {r.status_code}: {r.text[:150]}", flush=True)
                time.sleep(5)
                continue
            fails = 0
            for u in r.json().get("result", []):
                offset = u["update_id"] + 1
                m = u.get("message") or {}
                cb = u.get("callback_query") or {}
                who = (m.get("chat") or {}).get("id") or ((cb.get("message") or {}).get("chat") or {}).get("id") or ""
                t0 = time.time()
                try:
                    if u.get("message"):
                        _tg_handle(u["message"])
                    elif u.get("callback_query"):
                        _tg_callback(u["callback_query"])
                except Exception as ex:
                    print(f"tg: handle error {type(ex).__name__}: {ex}", flush=True)
                txt0 = (m.get("text") or "").strip()
                what = (txt0.split()[0].split("@")[0][:20] if txt0.startswith("/") else ("text" if txt0 else "")) or ("cb:" + (cb.get("data") or "").split(":")[0][:16] if cb else "other")
                print(f"tg: upd {what} chat={who} {int((time.time() - t0) * 1000)}ms", flush=True)
        except Exception as ex:
            fails += 1
            if fails <= 5 or fails % 20 == 0:
                print(f"tg: poll error {type(ex).__name__}: {ex}", flush=True)
            time.sleep(5)


_PAT_AR = {"double_bottom": "قاع مزدوج (W) صاعد", "double_top": "قمة مزدوجة (M) هابط", "inverse_hs": "رأس وكتفين مقلوب (صاعد)", "head_shoulders": "رأس وكتفين (هابط)"}


def _tg_signal(tf, e, kind, gate=True, owner=None, only=None, prefix=""):
    """One Telegram message per new signal, deduped per tf/symbol/kind/day. Shared scan: to every
    active subscriber. Private scan (owner set): DM to the owner only, per-owner in-memory dedup."""
    if not _TG_TOKEN:
        return
    if _SIG_PAUSED and not owner and not only:
        return
    key = f"{_tg_today()}:{tf}:{e['symbol']}:{kind}"
    if only:
        pass  # one-off test to a single chat: no dedup, nothing recorded
    elif owner:
        with _TG_LOCK:
            seen = _TG_SENT_PRIV.setdefault(owner, set())
            if key in seen:
                return
            seen.add(key)
    else:
        with _TG_LOCK:
            if key in _TG_SENT:
                return
            _TG_SENT.add(key)
            try:
                _TG_FILE.parent.mkdir(exist_ok=True)
                _TG_FILE.write_text(_json.dumps({"sent": sorted(_TG_SENT)}))
            except Exception:
                pass
    arrow = "🟢 بامب" if kind == "pump" else "🔻 دامب"
    txt = (f"{arrow} | {e['symbol']} {e.get('name', '')}\n"
           f"الإشارة: {e['signal']}\n"
           f"نقاط: {e['score']} | RVOL: {e['rvol']}× | RSI: {e['rsi']}\n"
           f"السعر: {e['price']} ({'+' if e.get('change', 0) >= 0 else ''}{e.get('change', 0)}%)\n"
           f"الفريم: {_TG_TF_AR.get(tf, tf)}")
    if e.get("volbrk"):
        txt += "\n🚨 كسر قمة 20 مؤكد بحجم عالي"
    wl = _wyk_line(e.get("wyckoff_phase"))
    if wl:
        txt += "\n" + wl
    if e.get("pattern"):
        _pk = e["pattern"]
        txt += f"\n📐 نموذج: {_PAT_AR.get(_pk['kind'], _pk['kind'])} | خط العنق {_pk['neck']} | هدف النموذج {_pk['target']} | وقف تحت العنق {_pk['stop']}"
    if e.get("rs") is not None:
        txt += f"\n💪 القوة النسبية مقابل المؤشر: {'+' if e['rs'] >= 0 else ''}{e['rs']}%"
    if e.get("entry") and e.get("target") and e.get("stop"):
        sign = "+" if kind == "pump" else "-"
        _sp = round(abs(e['entry'] - e['stop']) / e['entry'] * 100, 1) if e.get('entry') else 0
        if kind == "pump" and e.get("mt") and e["stop"] < e["entry"]:
            _wl = _wide_label(e, e["entry"])
            if _wl:
                txt += "\n" + _wl
            txt += f"\n📥 دخول: {e['entry']}\n" + _tgt_text2(e["entry"], e["stop"], e["mt"], False)
        else:
            txt += (f"\n📥 دخول: {e['entry']} | 🎯 هدف: {e['target']} ({sign}{e.get('t_pct', 0)}%)"
                    f"\n🛑 الوقف بالإغلاق: لو الشمعة قفلت تحت {e['stop']} (-{_sp}%) | RR 1:{e.get('rr', 0)}")
    if not gate:
        txt += "\n⚠️ تنبيه: مؤشر EGX30 تحت متوسط 50 يوم — السوق سلبي، خد بالك من المخاطرة"
    if owner:
        txt += "\n🔒 من مسحك الخاص — ليك بس"
    if prefix:
        txt = prefix + txt
    with _TG_LOCK:
        if only:
            targets = [only]
        elif owner:
            # DM only when the owner is a Telegram chat id; site-visitor vids get no Telegram send (never broadcast)
            targets = [owner] if (str(owner).isdigit() and len(str(owner)) <= 11) else []
        else:
            targets = [cid for cid in _TG_SUBS if _sub_active(cid) and not (cid == _TG_ADMIN and tf in _ADMIN_WAIT_TFS)]
        if e.get("wide"):  # a stop wider than 5% goes to the admin chat only, never to a subscriber
            targets = [c for c in targets if c == _TG_ADMIN]
    for cid in targets:
        _tg_send(cid, txt, kb=(_sig_kb() if (cid == _TG_ADMIN and not owner and not only) else None))


# Subscribers see only these two in the menu button. The rest still work when typed.
_TG_CMDS_USER = [
    ("start", "الاشتراك وبدء البوت"),
    ("scan", "مسح الأسهم (شراء فقط) على الفريم اللي تختاره"),
    ("contact", "التواصل مع الدعم"),
]
_TG_CMDS_ALL = _TG_CMDS_USER + [
    ("check", "تحليل سهم واحد مع شارت، مثال: /check TMGH"),
    ("alert", "تنبيه سعر، مثال: /alert COMI 25.5"),
    ("alerts", "عرض تنبيهاتك"),
    ("delalert", "مسح تنبيه، مثال: /delalert 1 أو /delalert الكل"),
    ("stop", "إيقاف الاشتراك"),
]
_TG_CMDS_ADMIN = _TG_CMDS_ALL + [
    ("send", "رسالة لكل المشتركين المفعّلين، بمعاينة وتأكيد قبل الإرسال"),
    ("dailyscan", "تشغيل السكان اليومي بإيدك، بمعاينة وتأكيد قبل الإرسال"),
    ("signals", "تشغيل أو إيقاف الإشارات"),
    ("deal", "رسالة صفقة بشكل المشتركين ليك انت بس، مثال: /deal ORHD 11.2 11.6 12.1 13 10.4"),
    ("users", "المشتركين وحالتهم"),
    ("activate", "تفعيل مشترك: /activate id [أيام]"),
    ("deactivate", "إلغاء تفعيل مشترك: /deactivate id"),
    ("site", "لينك الموقع كأدمن"),
]


def _tg_call(method, payload=None):
    import requests as _rq
    try:
        r = _rq.post(f"https://api.telegram.org/bot{_TG_TOKEN}/{method}", json=payload or {}, timeout=10)
        return r.json()
    except Exception as ex:
        return {"ok": False, "error": str(ex)[:120]}


def _tg_setup_menu():
    """Commands menu (the button next to the message box): user commands for everyone, admin extras only in the admin chat."""
    out = {}
    cm = lambda L: [{"command": c, "description": d} for c, d in L]
    out["set_default"] = _tg_call("setMyCommands", {"commands": cm(_TG_CMDS_USER), "scope": {"type": "default"}})
    out["set_private"] = _tg_call("setMyCommands", {"commands": cm(_TG_CMDS_USER), "scope": {"type": "all_private_chats"}})
    for _a in sorted(_TG_ADMINS):
        out["set_admin_" + _a] = _tg_call("setMyCommands", {"commands": cm(_TG_CMDS_ADMIN), "scope": {"type": "chat", "chat_id": int(_a)}})
        out["menu_admin_" + _a] = _tg_call("setChatMenuButton", {"chat_id": int(_a), "menu_button": {"type": "commands"}})
    out["menu_default"] = _tg_call("setChatMenuButton", {"menu_button": {"type": "commands"}})
    return out


if _TG_TOKEN:
    _subs_load()
    threading.Thread(target=_tg_setup_menu, daemon=True).start()
    print(f"tg: bot wiring up, admin={_TG_ADMIN}, subs={len(_TG_SUBS)}, store={_TG_STORE}", flush=True)
    threading.Thread(target=_tg_poll, daemon=True).start()
    threading.Thread(target=_tg_alert_loop, daemon=True).start()
else:
    print("tg: TELEGRAM_BOT_TOKEN missing - bot disabled", flush=True)


def _scan_is_daily(df):
    try:
        return (df.index[-1] - df.index[-2]).days >= 1
    except Exception:
        return False


def _scan_trade(df, sym, want):
    r = _scan_trade0(df, sym, want)
    if want == "long" and r and r.get("entry") and r.get("stop") and r["entry"] > 0:
        _en = float(r["entry"]); _st = float(r["stop"])
        if _en - _st > _en * bot.STOP_CAP_PCT / 100 and not r.get("wide"):
            # a fallback path produced a stop wider than 5%: keep the real stop, flag the pick admin-only.
            # Never clamp it into a stop that sits above its own support. Subscribers never see these.
            r = dict(r, wide=True, target=round(_en + 2 * (_en - _st), 3),
                     t_pct=round(2 * (_en - _st) / _en * 100, 1), rr=2.0)
    if want == "long" and r and r.get("entry"):
        try:
            mt = _mtf_targets(sym, float(r["entry"]), df if len(df) >= 60 and _scan_is_daily(df) else None)
            if any(m["v"] for m in mt):
                r["mt"] = mt
            if _scan_is_daily(df):
                _PICK_DF[sym.replace(".CA", "")] = df
        except Exception:
            pass
    return r


def _scan_trade0(df, sym, want):  # entry/target/stop for scan picks, on the scan timeframe
    # want: "long" for pump picks, "short" for dump picks. Same recommendation
    # engine as the single-stock page (generate_recommendation), on the scan's
    # own timeframe df. Falls back to ATR levels when the engine disagrees.
    price = float(df["Close"].iloc[-1])
    rec = None
    atr = price * 0.02
    try:
        ind = bot.calculate_indicators(df)
        if ind.get("atr") and not _pd.isna(ind["atr"]):
            atr = float(ind["atr"])
        kl = bot.find_key_levels(df)
        rec = bot.generate_recommendation(df, ind, kl, symbol=sym)
    except Exception:
        rec = None
    if want == "long":
        # Long picks: stop just below the nearest support (highest confirmed daily swing low under entry, minus 0.2 ATR),
        # never more than bot.STOP_CAP_PCT (5%) from entry, and the first target at 2x the risk, so R/R is always 2:1.
        # Backtest (2250 signals, 99 EGX100 stocks, 4.5y daily): first target hit about 47% in 20d, stopped 45%, profit factor 1.5.
        try:
            entry = float(rec["entry"]) if rec and rec.get("entry") else price
            _cl = df.iloc[:-1] if len(df) > 1 else df
            _lw = _cl["Low"].values.astype(float)
            _sup = [_lw[j] for j in range(4, len(_lw) - 4) if _lw[j] == min(_lw[j - 4:j + 5]) and _lw[j] < entry * 0.995]
            _cap = entry * (1 - bot.STOP_CAP_PCT / 100)
            if _sup:
                stop = max(_sup) - 0.2 * atr
                wide = stop < _cap  # the nearest support sits further than 5%: the cap would put the stop above it
            else:
                stop, wide = _cap, False
            if not wide:
                stop = max(stop, _cap)  # never more than the 5% cap when the support allows it
            risk = entry - stop
            if risk > 0:
                target = entry + 2 * risk
                return {"entry": round(entry, 3), "target": round(target, 3), "stop": round(stop, 3),
                        "t_pct": round((target - entry) / entry * 100, 1), "rr": 2.0,
                        "wide": bool(wide), "sup": round(max(_sup), 3) if _sup else None}
        except Exception:
            pass
    if rec and (rec.get("direction") == want or (want == "long" and rec.get("direction") == "neutral")):
        return {"entry": round(float(rec["entry"]), 3), "target": round(float(rec["target1"]), 3),
                "stop": round(float(rec["stop_loss"]), 3), "t_pct": round(float(rec["t1_pct"]), 1),
                "rr": round(float(rec["rr1"]), 2)}
    if want == "long":
        entry = price; stop = price - max(atr * 1.5, price * 0.03); target = price + max(atr * 2.0, price * 0.04)
    else:
        entry = price; stop = price + max(atr * 1.5, price * 0.03); target = price - max(atr * 2.0, price * 0.04)
    risk = abs(entry - stop) or entry * 0.03
    return {"entry": round(entry, 3), "target": round(target, 3), "stop": round(stop, 3),
            "t_pct": round(abs(target - entry) / entry * 100, 1), "rr": round(abs(target - entry) / risk, 2)}


_BULL_MIN_SCORE = 12   # positive-pick cutoff (backtest 2023-26: 12 beat 10; set by the user 2026-12-01)

_MKT_GATE = {"t": 0.0, "ok": True}

def _market_gate_ok():
    # buy signals only when EGX30 is above its 50-day average (walk-forward validated 2026-11-28)
    if time.time() - _MKT_GATE["t"] < 3600:
        return _MKT_GATE["ok"]
    ok = True
    try:
        idx = bot._clean_ohlcv(tv_data.fetch_tv_history("EGX30", bars=120, interval="1D"))
        if idx is not None and len(idx) >= 55:
            sma = idx["Close"].rolling(50).mean().iloc[-1]
            if not _pd.isna(sma):
                ok = bool(idx["Close"].iloc[-1] > sma)
    except Exception:
        ok = True  # fail open: a data hiccup never silences the scan
    _MKT_GATE["t"] = time.time(); _MKT_GATE["ok"] = ok
    return ok


def _load_egx100():
    try:
        with open(Path(__file__).parent / "egx100.json", encoding="utf-8") as fh:
            return set(_json.load(fh).get("symbols", []))
    except Exception as ex:
        print(f"egx100 list unavailable, scan falls back to all stocks: {ex}", flush=True)
        return set()


_EGX100 = _load_egx100()


def _pump_scan_job(tf="1D", owner=None):
    _gate = _market_gate_ok()
    _pscan = _pscan_state(tf, owner)
    shared = owner is None  # global scan: visible to everyone and allowed to notify
    loop_mode = shared and bool(_pscan.get("loop"))  # set by the site auto-scan button (admin key only)
    admin_only = bool(_pscan.get("admin_only"))  # dry-run flag from /api/daily-scan?admin=1
    dry = bool(_pscan.get("dry"))  # admin preview from the site: shared results, no Telegram signals
    _pscan.update(state="prep", done=0, total=0, bull=[], bear=[], nodata=[], short=[], patterns=[], error="", batch=None, mkt_gate=_gate)
    ts, cached = _stocks_cache
    res = cached if (cached and time.time() - ts < 3600) else _stocks_build()
    idx = {i["symbol"] for i in tv_data.INDICES}
    syms = [(r["symbol"], r["name"]) for r in res if r["symbol"] not in idx]
    if _EGX100:  # the scan covers the EGX100 constituents only; single-stock lookups still use the full list
        syms = [it for it in syms if it[0] in _EGX100]
    with _tier_lock:  # one liquidity rebuild at a time, shared by all timeframes
        bot.build_liquidity_tiers(bot.EGYPTIAN_STOCKS)
    idx_df = None
    try:  # EGX30 on the same timeframe: relative-strength input for the score
        idx_df = bot._clean_ohlcv(tv_data.fetch_tv_history("EGX30", bars=60, interval=tf))
    except Exception:
        idx_df = None
    _pscan.update(state="running", done=0, total=len(syms))

    def getdf(sym):
        for _ in range(2):
            try:
                df = bot._clean_ohlcv(tv_data.fetch_tv_history(sym, bars=250, interval=tf))
                if df is not None and len(df) >= 1:
                    return df
            except Exception:
                pass
            time.sleep(0.7)
        return None

    def one(item):
        sym, name = item
        try:
            df = getdf(sym)
            if df is None:
                _pscan["nodata"].append(sym); return
            if len(df) < 30:
                _pscan["short"].append(sym); return
            st = bot.detect_strong_setup(df, sym + ".CA", idx_df=idx_df)
            if not st or st["signal"] == "ERROR":
                _pscan["short"].append(sym); return
            e = _clean({"symbol": sym, "name": name, "price": st["price"], "change": st.get("price_change", 0),
                        "signal": st["signal"], "score": st["score"], "rvol": st["rvol"], "rsi": st["rsi"],
                        "core_pump": st.get("core_pump"), "core_dump": st.get("core_dump"), "wyckoff_phase": st.get("wyckoff_phase"),
                        "volbrk": st.get("vol_breakout"), "rs": st.get("rs_pct")})
            _ap = _atr_pct(df)
            e["atr_pct"] = _ap
            e["priority"] = bool(_is_wyk_event(st.get("wyckoff")) and _ap is not None and _ap <= _prio_cap(tf))
            e["strong"] = _strong_buy(e, df)
            try:  # chart patterns breaking out on the last bar; shown separately, never part of the score or the signals
                for pt in _patterns.scan_df(df):
                    px = float(st["price"]); ent = px
                    _pscan["patterns"].append(_clean({"symbol": sym, "name": name, "price": st["price"], "kind": pt["kind"], "dir": pt["dir"],
                        "neck": round(pt["neck"], 2), "target": round(pt["target"], 2), "stop": round(pt["stop"], 2),
                        "t_pct": round(abs(pt["target"] - ent) / ent * 100, 1), "s_pct": round(abs(pt["stop"] - ent) / ent * 100, 1),
                        "rr": round(abs(pt["target"] - ent) / max(abs(pt["stop"] - ent), 1e-9), 2), "score": st["score"]}))
                    if pt["dir"] == "long":
                        e["pattern"] = {"kind": pt["kind"], "neck": round(pt["neck"], 2), "target": round(pt["target"], 2), "stop": round(pt["stop"], 2)}
            except Exception:
                pass
            try:
                e["brk"] = [x["text"] for x in _patterns.recent_breakouts(df)]
            except Exception:
                e["brk"] = []
            if st["score"] >= _BULL_MIN_SCORE:  # market gate no longer suppresses picks; it only drives the warning
                e.update(_scan_trade(df, sym + ".CA", "long"))
                _pscan["bull"].append(e)
                if shared and not loop_mode and not dry:  # auto-scan loops notify once per run via _tg_auto_batch
                    _tg_signal(tf, e, "pump", gate=_gate)
                elif not shared:  # private scan: signals DM'd to the owner only
                    _tg_signal(tf, e, "pump", gate=_gate, owner=owner)
            # dump/short picks removed per user decision: scan and signals are buy-only
        except Exception:
            _pscan["short"].append(sym)
        finally:
            _pscan["done"] = min(_pscan["done"] + 1, _pscan["total"])
    with _cf.ThreadPoolExecutor(6) as ex:
        list(ex.map(one, syms))
    for _pass in range(2):  # retry the ones TradingView refused (rate limit), slower
        retry = [it for it in syms if it[0] in set(_pscan["nodata"])]
        if not retry: break
        _pscan["nodata"] = []
        _pscan["total"] += 0
        with _cf.ThreadPoolExecutor(2) as ex:
            list(ex.map(one, retry))
        _pscan["done"] = min(_pscan["done"], _pscan["total"])
        time.sleep(1)
    _pscan["bull"].sort(key=lambda x: (not x.get("priority"), -x["score"])); _pscan["bear"].sort(key=lambda x: x["score"])
    _pscan.update(state="done", t=time.time())
    if shared and loop_mode:
        try:
            _tg_auto_batch(tf, _pscan, gate=_gate, admin_only=admin_only)
        except Exception as ex:
            print(f"tg: auto batch error {type(ex).__name__}: {ex}", flush=True)


def _pump_scan_job_safe(tf="1D", owner=None):
    try:
        _pump_scan_job(tf, owner)
    except Exception as e:
        _pscan_state(tf, owner).update(state="error", error=str(e)[:200], t=time.time())


def _egx_traded_today():
    """True when TradingView shows an EGX30 daily bar dated today (Cairo): keeps the scheduled
    daily scan off on EGX holidays and data outages without a hardcoded holiday list."""
    try:
        idx = bot._clean_ohlcv(tv_data.fetch_tv_history("EGX30", bars=5, interval="1D"))
        return bool(idx is not None and len(idx) and idx.index[-1].strftime("%Y-%m-%d") == _tg_today())
    except Exception:
        return False


_NOTICE_TEXT = "تنبيه: تجاهلوا إشارات النهارده، اتبعتت بالغلط أثناء تعديلات على النظام. الإشارات التلقائية واقفة حالياً."
_NOTICE_FLAG = Path("data/notice_signals_sent.json")
_NOTICE_LOCK = threading.Lock()


_TSIG_FLAG = Path("data/test_signal_sent.json")


@app.get("/api/tg-menu")
async def tg_menu_api(key: str = "", apply: int = 0):
    """Admin only: (re)apply the Telegram commands menu and return getMyCommands / getChatMenuButton results."""
    import secrets as _sec
    secret = os.environ.get("DAILY_SCAN_SECRET", "")
    if not secret or not key or not _sec.compare_digest(key, secret):
        raise HTTPException(404)
    if not _TG_TOKEN:
        return {"ok": False, "reason": "bot disabled"}
    res = {"applied": _tg_setup_menu()} if apply else {}
    ad = int(_TG_ADMIN) if _TG_ADMIN else None
    res["get_default"] = _tg_call("getMyCommands", {"scope": {"type": "default"}})
    res["get_private"] = _tg_call("getMyCommands", {"scope": {"type": "all_private_chats"}})
    if ad:
        res["get_admin"] = _tg_call("getMyCommands", {"scope": {"type": "chat", "chat_id": ad}})
        res["menu_admin"] = _tg_call("getChatMenuButton", {"chat_id": ad})
    res["menu_default"] = _tg_call("getChatMenuButton", {})
    return res


@app.get("/api/send-test-signal")
async def send_test_signal_api(key: str = "", sym: str = ""):
    """One-off test signal to the ADMIN chat only (never subscribers), labelled as a test. Once only."""
    import secrets as _sec, re as _re
    secret = os.environ.get("DAILY_SCAN_SECRET", "")
    if not secret or not key or not _sec.compare_digest(key, secret):
        raise HTTPException(404)
    if not _TG_TOKEN or not _TG_ADMIN:
        return {"sent": False, "reason": "bot disabled"}
    sym = (sym or "").upper()
    if not _re.fullmatch(r"[A-Z0-9]{2,8}", sym):
        return {"sent": False, "reason": "bad symbol"}
    if _TSIG_FLAG.exists():
        return {"sent": False, "reason": "already sent"}
    df = bot._clean_ohlcv(tv_data.fetch_tv_history(sym, bars=250, interval="1D"))
    idx_df = None
    try:
        idx_df = bot._clean_ohlcv(tv_data.fetch_tv_history("EGX30", bars=60, interval="1D"))
    except Exception:
        pass
    st = bot.detect_strong_setup(df, sym + ".CA", idx_df=idx_df)
    if not st or st["signal"] == "ERROR" or st["score"] < _BULL_MIN_SCORE:
        return {"sent": False, "reason": "not a bull pick now", "score": (st or {}).get("score")}
    e = _clean({"symbol": sym, "name": (bot.EGYPTIAN_STOCKS.get(sym + ".CA") or ""), "price": st["price"], "change": st.get("price_change", 0),
                "signal": st["signal"], "score": st["score"], "rvol": st["rvol"], "rsi": st["rsi"],
                "wyckoff_phase": st.get("wyckoff_phase"), "volbrk": st.get("vol_breakout"), "rs": st.get("rs_pct")})
    e.update(_scan_trade(df, sym + ".CA", "long"))
    _TSIG_FLAG.parent.mkdir(exist_ok=True)
    _TSIG_FLAG.write_text(_json.dumps({"t": time.time(), "sym": sym}))
    _tg_signal("1D", e, "pump", gate=_market_gate_ok(), only=_TG_ADMIN, prefix="🧪 اختبار وليست للدخول\n\n")
    return {"sent": True, "to": "admin", "sym": sym, "score": e["score"]}


@app.get("/api/send-notice")
async def send_notice_api(key: str = ""):
    """One-shot notice to the active subscribers (not the admin), exact approved text, sent at most once."""
    import secrets as _sec
    secret = os.environ.get("DAILY_SCAN_SECRET", "")
    if not secret or not key or not _sec.compare_digest(key, secret):
        raise HTTPException(404)
    if not _TG_TOKEN:
        return {"sent": False, "reason": "bot disabled"}
    with _NOTICE_LOCK:
        if _NOTICE_FLAG.exists():
            return {"sent": False, "reason": "already sent"}
        targets = [cid for cid in _TG_SUBS if cid != _TG_ADMIN and _sub_active(cid)]
        _NOTICE_FLAG.parent.mkdir(exist_ok=True)
        _NOTICE_FLAG.write_text(_json.dumps({"t": time.time(), "targets": len(targets)}))
        ok = 0; failed = []
        for cid in targets:
            if _tg_send(cid, _NOTICE_TEXT):
                ok += 1
            else:
                failed.append(cid)
    return {"sent": True, "recipients": len(targets), "ok": ok, "failed": len(failed)}


@app.get("/api/tg-test-picks")
async def tg_test_picks(key: str = "", tf: str = "1D", cap: int = 3, mode: str = "scan"):
    """Admin-key only. Sends the last finished shared scan's picks (max 3) to the ADMIN chat only,
    in the per-stock format: mode=scan (like /scan) or mode=batch (like the daily batch). Never touches subscribers or baselines."""
    if not _is_admin_key(key):
        raise HTTPException(404)
    tf = {"D": "1D", "W": "1W"}.get(tf, tf)
    st = _pscan_state(tf)
    if st["state"] != "done" or not st["bull"]:
        return {"sent": False, "reason": "no finished scan with picks", "state": st["state"]}
    cap = max(1, min(int(cap), 3))
    gate = bool(st.get("mkt_gate", True))
    if mode == "batch":
        head = f"⏱ سكان تلقائي ({_TG_TF_AR.get(tf, tf)}) — تجريبي للأدمن بس ({cap} من {len(st['bull'])})"
        r = _tg_send_picks([_TG_ADMIN], tf, st["bull"], gate, header=head, cap=cap)
    else:
        _scan_results_send(_TG_ADMIN, tf, None, cap=cap)
        r = {"started": True}
    return {"sent": True, "mode": mode, "cap": cap, "bull_total": len(st["bull"]), "result": r}


@app.get("/api/tg-admin-ops")
async def tg_admin_ops(key: str = "", act: str = "status", tf: str = "1D", skip: int = 0, txt: str = ""):
    """Admin-key only. act=status | send_picks (every pick of the last finished shared scan to the ADMIN chat only,
    skipping the first `skip`) | seed (record today's scan as the daily baseline, so tomorrow's batch only
    sends picks that are new vs today) | unpause | pause."""
    if not _is_admin_key(key):
        raise HTTPException(404)
    st = _pscan_state(tf)
    out = {"act": act, "scan_state": st["state"], "bull": len(st.get("bull") or [])}
    if act == "send_picks":
        if st["state"] != "done" or not st["bull"]:
            return {**out, "sent": False}
        picks = _picks_sorted(st["bull"])
        n = len(picks)
        gate = bool(st.get("mkt_gate", True))
        # keep the 'i/N' numbering of the full list
        def run():
            r = {"ok": 0, "failed": 0}
            t0 = time.time()
            for i, e in enumerate(picks, 1):
                if i <= skip:
                    continue
                if _tg_send_retry(_TG_ADMIN, _pick_text(tf, e, gate, i, n)):
                    r["ok"] += 1
                else:
                    r["failed"] += 1
                time.sleep(_PICK_GAP)
            r["secs"] = round(time.time() - t0, 1)
            _OPS_LAST.update(r)
            print(f"tg: admin picks sent {r}", flush=True)
        _OPS_LAST.clear()
        threading.Thread(target=run, daemon=True).start()
        return {**out, "sent": True, "will_send": max(0, n - skip), "chat": "admin only"}
    if act == "notice":
        # admin-key only: send ONE plain text, exactly as given, to every active subscriber and the admin chat. No scan, no baseline, no pause change.
        txt = (txt or "").strip()
        if not txt or len(txt) > 1000:
            return {**out, "sent": False, "why": "empty or too long"}
        if txt in _NOTICE_DONE:
            return {**out, "sent": False, "why": "same text already sent since last restart"}
        _NOTICE_DONE.add(txt)
        chats = [c for c in list(_TG_SUBS) if _sub_active(c) and str(c) != str(_TG_ADMIN)]
        res = {"admin": None, "ok": 0, "failed": 0, "failed_last4": []}
        res["admin"] = bool(_tg_send_retry(_TG_ADMIN, txt))
        for c in chats:
            if _tg_send_retry(c, txt):
                res["ok"] += 1
            else:
                res["failed"] += 1
                res["failed_last4"].append(str(c)[-4:])
            time.sleep(0.2)
        res["subs_total"] = len(chats)
        print(f"tg: notice sent {res}", flush=True)
        return {**out, "sent": True, **res}
    if act == "seed":
        if st["state"] != "done":
            return {**out, "seeded": False}
        strong = {x["symbol"] for x in st["bull"] if x.get("strong")}
        _PSCAN_PREV[tf] = strong
        _PSCAN_PREV_SENT[tf] = {x["symbol"] for x in st["bull"]}
        _daily_prev_save(strong, sent=_PSCAN_PREV_SENT[tf])
        return {**out, "seeded": True, "strong": len(strong), "sent_marked": len(_PSCAN_PREV_SENT[tf])}
    if act in ("unpause", "pause"):
        _sig_set(act == "pause")
    # status (also after a toggle): live value + what the durable store holds
    dur = None
    try:
        if _TG_STORE == "repo":
            dur, _, _s = _repo_read()
        elif _GH_TOKEN and _GIST_ID:
            r = _rq.get(f"https://api.github.com/gists/{_GIST_ID}", headers={"Authorization": f"Bearer {_GH_TOKEN}", "Accept": "application/vnd.github+json"}, timeout=10)
            dur = _json.loads(r.json()["files"]["subscribers.json"]["content"])
    except Exception as ex:
        dur = {"error": type(ex).__name__}
    out.update(paused=_SIG_PAUSED, store=_TG_STORE, durable_paused=(dur or {}).get("sig_paused"),
               durable_daily_prev=((dur or {}).get("daily_prev") or {}).get("batch_date"),
               durable_daily_symbols=len(((dur or {}).get("daily_prev") or {}).get("symbols", [])),
               local_daily=(_json.loads(_TG_DAILY_FILE.read_text()) if _TG_DAILY_FILE.exists() else None),
               last_send=dict(_OPS_LAST), active_subs=len([c for c in _TG_SUBS if _sub_active(c)]))
    return out


_OPS_LAST = {}
_NOTICE_DONE = set()


def _ds_json(obj, status=200):
    """Tiny JSON answer for the scan trigger. cron-job.org records a job as failed when the response
    body passes 64 KB and disables the job after 25 of those, so every branch here stays a few dozen
    bytes. Separators are spaced on purpose: the GitHub workflow greps the body for '"started": true',
    and FastAPI's default compact JSON would never match that pattern."""
    return Response(content=_json.dumps(obj, ensure_ascii=False), media_type="application/json", status_code=status)


@app.get("/api/daily-scan")
async def daily_scan_api(key: str = "", admin: int = 0, force: int = 0):
    """External scheduler trigger (GitHub Actions cron, Sun-Thu ~15:00 Cairo, after the 14:30
    close): runs the daily (1D) pump scan; on completion the NEW strong-buy batch goes to the
    admin and all active approved subscribers. Protected by the DAILY_SCAN_SECRET env var and
    hidden as a plain 404 when it is unset or the key is wrong. Idempotent: one real run per
    trading day (force=1 overrides); the batch itself also dedupes via the persisted prev file.
    admin=1 is the dry run: admin-only, marked as a test, and it does not advance the baseline.
    Every answer is a tiny JSON body with the same status codes as before (200 for started and for
    every skip, 404 for a bad key, 500 for an unexpected error)."""
    try:
        # off the event loop: the holiday check fetches a daily bar from TradingView
        return await asyncio.to_thread(_daily_scan_run, key, admin, force)
    except HTTPException:
        raise
    except Exception as ex:
        print(f"daily-scan: {type(ex).__name__}: {ex}", flush=True)
        return _ds_json({"started": False, "reason": "error"}, 500)


def _daily_scan_block(admin=False, force=False):
    """The daily (1D) batch's gates, as one reason string ('' = clear to run). Shared by the cron
    endpoint and the admin /dailyscan command, so both obey exactly the same rules."""
    if _SIG_PAUSED and not admin:
        return "signals paused"
    if not _egx_traded_today():
        return "no EGX bar today (holiday or data unavailable)"
    if not force:
        try:
            d = _json.loads(_TG_DAILY_FILE.read_text())
            if d.get("batch_date") == _tg_today() and not d.get("admin_only") and not d.get("pending"):
                return "already ran today"
        except Exception:
            pass
    if _pscan_state("1D")["state"] in ("running", "prep"):
        return "daily scan already running"
    return ""


def _daily_scan_start(admin=False, force=False):
    """Start the daily batch after the gates pass: the same job, the same batch and the same dedupe
    as the external trigger (_pump_scan_job with loop=True ends in _tg_auto_batch: admin copy plus
    every active subscriber)."""
    why = _daily_scan_block(admin, force)
    if why:
        return {"started": False, "reason": why}
    _pscan = _pscan_state("1D")
    _pscan.update(state="prep", done=0, total=0, error="", batch=None, loop=True, admin_only=bool(admin), dry=False)
    threading.Thread(target=_pump_scan_job_safe, args=("1D",), daemon=True).start()
    return {"started": True, "tf": "1D", "admin_only": bool(admin)}


def _daily_scan_run(key, admin, force):
    import secrets as _sec
    secret = os.environ.get("DAILY_SCAN_SECRET", "")
    import hashlib as _hl
    scan_tok = _hl.sha256(("daily-scan-only:" + secret).encode()).hexdigest()[:32] if secret else ""
    # a scan-only token (derived, cannot be turned back into the admin secret) is accepted so an
    # external scheduler URL never has to carry the admin key
    if not secret or not key or not (_sec.compare_digest(key, secret) or _sec.compare_digest(key, scan_tok)):
        raise HTTPException(404)
    return _ds_json(_daily_scan_start(bool(admin), bool(force)))


def _pscan_vis(s):
    # worth showing to its owner right now: active, recently finished, or a fresh error
    if s["state"] in ("running", "prep"):
        return True
    dt = time.time() - s.get("t", 0)
    return (s["state"] == "done" and dt < 1800) or (s["state"] == "error" and dt < 600)


@app.get("/api/pump-scan")
async def pump_scan_api(refresh: int = 0, tf: str = "1D", auto: int = 0, loop: int = 0, vid: str = "", key: str = "", dry: int = 0):
    """Scan state. The global (shared) scan belongs to the admin: only a trigger carrying the
    admin key touches it. Anyone else who triggers gets a private scan keyed by their vid,
    visible only to polls carrying the same vid, and never broadcast to Telegram."""
    tf = {"D": "1D", "W": "1W"}.get(tf, tf)
    if tf not in _PSCAN_TFS:
        raise HTTPException(400, "فريم غير مدعوم")
    _pscan_gc()
    is_adm = _is_admin_key(key)
    vid = (vid or "")[:64]
    glob = _pscan_state(tf)
    priv = _pscan_state(tf, vid) if vid else None
    own = priv if (priv and _pscan_vis(priv)) else None
    show = own or glob

    busy_note = ""
    want = bool(refresh) or (not auto and own is None and not _pscan_vis(glob))
    if want:
        if is_adm:
            if glob["state"] not in ("running", "prep"):
                glob.update(state="prep", done=0, total=0, error="", batch=None, loop=bool(loop), dry=bool(dry))  # mark busy before the thread's slow gate check, so the first poll never sees a stale idle
                threading.Thread(target=_pump_scan_job_safe, args=(tf,), daemon=True).start()
                await asyncio.sleep(0.2)
            show = glob
        elif vid:
            if priv["state"] not in ("running", "prep"):
                if _scans_busy() >= _MAX_SCANS:
                    busy_note = "السيرفر مشغول بمسح تاني دلوقتي — جرب بعد دقايق."
                else:
                    priv.update(state="prep", done=0, total=0, error="", batch=None, loop=False)
                    threading.Thread(target=_pump_scan_job_safe, args=(tf, vid), daemon=True).start()
                    await asyncio.sleep(0.2)
            show = priv if _pscan_vis(priv) else glob
        # a poll without vid and without the admin key never triggers anything

    out = {"tf": tf, **{k: show.get(k) for k in ("state", "done", "total", "bull", "bear", "nodata", "short", "patterns", "mkt_gate", "batch")}}
    out["private"] = show is not glob
    if is_adm:
        out["admin"] = True
    if busy_note:
        out["busy_note"] = busy_note
    if show.get("error"):
        out["error"] = show["error"]
    return out



_tiers_ready(wait=0)  # warm the liquidity tiers in the background at boot, so the first analysis after a deploy is not slow

@app.middleware("http")
async def _fresh_shell(request: Request, call_next):
    """الصفحة نفسها وsw.js لازم يتأكدوا من السيرفر كل مرة، والـAPI ميتخزنش خالص.
    من غير الهيدرز دي المتصفح بيخدم نسخة قديمة من غير ما يسأل، وده اللي بيخلي التحديث مش باين."""
    resp = await call_next(request)
    p = request.url.path
    if p.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    elif p in ("/", "/sw.js", "/static/index.html"):
        resp.headers["Cache-Control"] = "no-cache, must-revalidate"
    return resp


@app.get("/static/index.html")
def index_static():
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache, must-revalidate"})


app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache, must-revalidate"})


@app.get("/manifest.webmanifest")
def webmanifest():
    return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json")


@app.get("/favicon.ico")
def favicon():
    import icons
    return Response(icons.png("icon-192"), media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/icons/{name}.png")
def app_icon(name: str):
    import icons
    from fastapi import Response
    if name not in icons.B64:
        return Response(status_code=404)
    return Response(icons.png(name), media_type="image/png", headers={"Cache-Control": "public, max-age=86400"})


@app.get("/sw.js")
def service_worker():
    return FileResponse(STATIC / "sw.js", media_type="application/javascript",
                        headers={"Cache-Control": "no-cache, must-revalidate"})
