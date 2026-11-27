"""موقع ويب لتحليل البورصة المصرية. يستخدم نفس منطق التحليل بتاع البوت وبيانات TradingView."""
import asyncio, time, math
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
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


_bars_cache: dict = {}
TF_MAP = {"5": ("5", 2500), "15": ("15", 2500), "30": ("30", 2500), "60": ("60", 2500),
          "240": ("240", 2000), "D": ("1D", 1500), "W": ("1W", 800)}


@app.get("/api/bars/{symbol}")
async def bars(symbol: str, tf: str = "D"):
    if tf not in TF_MAP:
        raise HTTPException(400, "إطار غير مدعوم")
    sym = symbol.upper().replace(".CA", "")
    key = (sym, tf)
    hit = _bars_cache.get(key)
    if hit and time.time() - hit[0] < 45:
        return hit[1]
    iv, n = TF_MAP[tf]
    data = await asyncio.to_thread(tv_data.fetch_tv_bars, sym, iv, n)
    if not data:
        raise HTTPException(404, f"لا توجد بيانات لـ {sym} على إطار {tf}")
    out = {"symbol": sym, "tf": tf, "bars": data}
    _bars_cache[key] = (time.time(), out)
    return out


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


# ---------- شات AI يشوف المؤشرات ----------
import os, requests as _rq
CHAT_MODELS = [m for m in dict.fromkeys([
    os.environ.get("GEMINI_CHAT_MODEL", ""),
    "gemini-3.1-pro-preview", "gemini-pro-latest", "gemini-2.5-pro", "gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.5-flash", "gemini-flash-latest", "gemini-2.5-flash"]) if m]
CHAT_SYSTEM = (
    "انت محلل فني خبير في البورصة المصرية (EGX) جوه موقع للشارت. بتكلم المستخدم بالمصري الواضح وبشكل مختصر ومنظم. "
    "هتستلم مع كل رسالة لقطة من الشارت (السهم، الفريم، آخر الشموع، SMA/EMA/RSI، توصية النظام، التحليل الزمني، "
    "وحالة مؤشر Gann الكواكب: نقطة الارتكاز ووحدة السعر وأسعار كل كوكب الحالية والمستقبلية). "
    "اعتمد على الأرقام اللي في اللقطة بس، ولو رقم مش موجود قول إنه مش موجود ومتخترعوش. "
    "ربط بين المؤشرات (اتجاه، زخم، دعم ومقاومة، خطوط الكواكب القريبة من السعر) وادي سيناريوهات واضحة مع مستويات دخول ووقف وأهداف لما يكون منطقي، "
    "ووضح إن تحويل الدرجات لسعر في Gann أسلوب تجريبي مش دليل علمي. التحليل للمعلومات فقط وليس نصيحة مالية، قولها في سطر واحد في الآخر.")


def _chat_call(messages, context, only=None):
    key = bot.GEMINI_API_KEY
    if not key:
        raise HTTPException(503, "مفتاح Gemini غير مفعّل")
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
    for model in ([only] if only else CHAT_MODELS):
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
    return {"chat_order": CHAT_MODELS, "available": await asyncio.to_thread(go)}


app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")
