"""موقع ويب لتحليل البورصة المصرية. يستخدم نفس منطق التحليل بتاع البوت وبيانات TradingView."""
import asyncio, time, math
from pathlib import Path
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
try:
    from dotenv import load_dotenv; load_dotenv()
except ImportError:
    pass
import bot, tv_data, time_analysis

app = FastAPI(title="EGX Analyzer")
STATIC = Path(__file__).parent / "static"
_cache: dict = {}
TTL = 300


def _clean(o):
    if isinstance(o, dict): return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)): return [_clean(v) for v in o]
    if hasattr(o, "item"): o = o.item()
    if isinstance(o, float) and (math.isnan(o) or math.isinf(o)): return None
    return o


def _analyze(sym: str):
    sym = sym.upper().replace(".CA", "") + ".CA"
    hit = _cache.get(sym)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    df = bot.fetch_data(sym)
    if df is None:
        raise HTTPException(404, f"لا توجد بيانات لـ {sym}")
    bot.build_liquidity_tiers(bot.EGYPTIAN_STOCKS)
    ind = bot.calculate_indicators(df)
    kl = bot.find_key_levels(df)
    rec = bot.generate_recommendation(df, ind, kl, symbol=sym)
    candles = [{"time": d.strftime("%Y-%m-%d"), "open": r.Open, "high": r.High,
                "low": r.Low, "close": r.Close, "value": r.Volume}
               for d, r in df.tail(250).iterrows()]
    out = _clean({"symbol": sym.replace(".CA", ""), "name": bot.EGYPTIAN_STOCKS.get(sym, sym),
                  "indicators": ind, "levels": kl, "recommendation": rec, "candles": candles})
    _cache[sym] = (time.time(), out)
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
    if cached and time.time() - ts < 3600:
        return cached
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
async def analyze(symbol: str):
    return await asyncio.to_thread(_analyze, symbol)


@app.get("/api/ai/{symbol}")
async def ai(symbol: str):
    if not bot.groq_client:
        return {"text": "⚠️ التحليل بالـ AI مش مفعّل: ضيف "+bot.AI_KEY_NAME+" في ملف .env"}
    a = await asyncio.to_thread(_analyze, symbol)
    sym = a["symbol"] + ".CA"
    df = await asyncio.to_thread(bot.fetch_data, sym)
    ind = bot.calculate_indicators(df)
    kl = bot.find_key_levels(df)
    rec = bot.generate_recommendation(df, ind, kl, symbol=sym)
    try:
        text = await bot.ai_analysis(a["name"], ind, kl, rec, df)
    except Exception as e:
        text = f"⚠️ فشل التحليل بالـ AI: {e}"
    return {"text": text}


@app.get("/api/snapshot")
async def snapshot():
    syms = [k.replace(".CA", "") for k in bot.EGYPTIAN_STOCKS]
    out = {}
    for i in range(0, len(syms), 100):
        out.update(await asyncio.to_thread(tv_data.fetch_tv_snapshot, syms[i:i + 100]))
    return _clean(out)


@app.get("/api/time/{symbol}")
async def time_api(symbol: str):
    sym = symbol.upper().replace(".CA", "") + ".CA"
    df = await asyncio.to_thread(bot.fetch_data, sym)
    if df is None:
        raise HTTPException(404, f"لا توجد بيانات لـ {sym}")
    return _clean(await asyncio.to_thread(time_analysis.analyze, df))


@app.get("/api/scan")
async def scan(direction: str = "long", limit: int = 10):
    snap = await snapshot()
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
            res.append({"symbol": sym, "name": a["name"], "score": r["score"], "entry": r["entry"],
                        "stop_loss": r["stop_loss"], "target1": r["target1"], "rr1": r["rr1"]})
    return sorted(res, key=lambda x: -abs(x["score"]))[:limit]


app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")
