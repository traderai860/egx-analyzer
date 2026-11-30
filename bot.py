import logging
try:
    from dotenv import load_dotenv; load_dotenv()
except ImportError:
    pass
import asyncio
import os
import re
import time
from io import StringIO
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from typing import Optional

import requests
import yfinance as yf
import pandas as pd
import numpy as np

from egypt_stock_fetcher import get_stock_data

from telegram import (
    Update,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    BotCommand,
)
from telegram.ext import (
    Application,
    CommandHandler,
    MessageHandler,
    CallbackQueryHandler,
    ContextTypes,
    filters,
)

BOT_TOKEN         = os.environ.get("TELEGRAM_BOT_TOKEN", os.environ.get("BOT_TOKEN", ""))

# مزوّد الـ AI: gemini (الافتراضي) أو groq. حلل الأسهم فقط، مفيش شات.
AI_PROVIDER    = os.environ.get("AI_PROVIDER", "gemini").lower()
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
GEMINI_MODELS  = tuple(dict.fromkeys([m for m in [
    os.environ.get("GEMINI_MODEL", ""),
    "gemini-3.5-flash",
    "gemini-3-flash-preview",
    "gemini-flash-latest",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
] if m]))
GROQ_API_KEY   = os.environ.get("GROQ_API_KEY", "")
GROQ_MODEL     = os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")

if AI_PROVIDER == "groq" and GROQ_API_KEY:
    from groq import Groq  # اختياري: pip install groq
    _groq = Groq(api_key=GROQ_API_KEY)
else:
    _groq = None

# متغير بيتشيك عليه في كل مكان: لو فاضي يبقى AI مش مفعّل
groq_client = (_groq or True) if (
    (AI_PROVIDER == "gemini" and GEMINI_API_KEY) or _groq) else None
AI_KEY_NAME = "GEMINI_API_KEY" if AI_PROVIDER == "gemini" else "GROQ_API_KEY"


LAST_AI_ERR = ''
LAST_AI_MODEL = ''


class _LLMResult:
    def __init__(self, text):
        self.text = text


def _gemini_completion(messages, max_tokens=800, temperature=0.4, **_):
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    user = "\n\n".join(m["content"] for m in messages if m["role"] != "system")
    body = {
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {"temperature": temperature,
                             "maxOutputTokens": max(max_tokens * 4, 2048)},
    }
    if system:
        body["systemInstruction"] = {"parts": [{"text": system}]}
    last = None
    errs = []
    order = ([LAST_AI_MODEL] if LAST_AI_MODEL else []) + [m for m in GEMINI_MODELS if m != LAST_AI_MODEL]
    for model in order:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        for attempt in range(2):
            try:
                r = requests.post(url, json=body, timeout=25,
                                  headers={"x-goog-api-key": GEMINI_API_KEY})
            except requests.RequestException as ex:
                errs.append(f"{model}: {type(ex).__name__}")
                last = RuntimeError(" | ".join(errs))
                break
            if r.status_code == 404:
                errs.append(f"{model}: 404 {r.text[:80]}")
                last = RuntimeError(" | ".join(errs))
                break
            if r.status_code == 503 and attempt == 0:
                time.sleep(2)
                continue
            if r.status_code in (429, 503):
                try:
                    em = (r.json().get("error") or {}).get("message", "")[:160]
                except Exception:
                    em = r.text[:160]
                errs.append(f"{model}: {r.status_code} {em}")
                last = RuntimeError(" | ".join(errs))
                break
            if r.status_code != 200:
                raise RuntimeError(f"Gemini {r.status_code}: {r.text[:200]}")
            data = r.json()
            parts = (data.get("candidates") or [{}])[0].get("content", {}).get("parts", [])
            globals()['LAST_AI_MODEL'] = model
            return _LLMResult("".join(p.get("text", "") for p in parts if not p.get("thought")))
    raise last or RuntimeError("Gemini failed")


def _groq_completion(**kwargs):
    """نقطة الدخول الموحدة للـ AI (الاسم قديم للتوافق)."""
    if not groq_client:
        raise RuntimeError(f"{AI_KEY_NAME} غير مفعّل")
    if AI_PROVIDER == "gemini":
        return _gemini_completion(**kwargs)
    resp = _groq.chat.completions.create(model=GROQ_MODEL, **kwargs)
    return _LLMResult((resp.choices[0].message.content or "") if resp.choices else "")


def _groq_text(response) -> str:
    text = (getattr(response, "text", "") or "").strip()
    return text or "⚠️ الـ AI مرجعش نص. جرب تاني."

EGYPTIAN_STOCKS = {
    "COMI.CA":  "البنك التجاري الدولي CIB",
    "ADIB.CA":  "مصرف أبوظبي الإسلامي مصر",
    "HDBK.CA":  "بنك الإسكان والتعمير",
    "CIEB.CA":  "بنك كريدي أجريكول مصر",
    "CANA.CA":  "بنك قناة السويس",
    "FAIT.CA":  "بنك فيصل الإسلامي المصري",
    "EXPA.CA":  "بنك تنمية الصادرات",
    "SAUD.CA":  "بنك البركة مصر",
    "EGBE.CA":  "بنك الخليج المصري",
    "SAIB.CA":  "الشركة العربية الدولية للبنوك",
    "HRHO.CA":  "EFG القابضة",
    "BTFH.CA":  "بلتون القابضة",
    "CICH.CA":  "CI كابيتال القابضة",
    "FWRY.CA":  "فوري للتكنولوجيا المالية",
    "EFIH.CA":  "إي فاينانس للاستثمارات الرقمية",
    "CNFN.CA":  "كونتاكت للخدمات المالية",
    "ATLC.CA":  "شركة التوفيق للتأجير",
    "TMGH.CA":  "مجموعة طلعت مصطفى القابضة",
    "PHDC.CA":  "بالم هيلز للتعمير",
    "EMFD.CA":  "إعمار مصر للتطوير",
    "OCDI.CA":  "أكتوبر للتنمية والاستثمار SODIC",
    "ORHD.CA":  "أوراسكوم للتطوير مصر",
    "HELI.CA":  "هليوبوليس للإسكان والتعمير",
    "MASR.CA":  "مدينة مصر للإسكان والتعمير",
    "EGTS.CA":  "شركة المنتجعات المصرية",
    "PRDC.CA":  "رواد العقارات للتنمية العمرانية",
    "UNIT.CA":  "المتحدة للإسكان والتعمير",
    "ELKA.CA":  "القاهرة للإسكان والتعمير",
    "ZMID.CA":  "زهراء المعادي للاستثمار والتعمير",
    "ETEL.CA":  "المصرية للاتصالات",
    "RAYA.CA":  "راية القابضة للاستثمارات المالية",
    "SCTS.CA":  "قناة السويس للتسوية التقنية",
    "EGSA.CA":  "النيل للبث الفضائي نايلسات",
    "SWDY.CA":  "السويدي إليكتريك",
    "SKPC.CA":  "سيدي كرير للبتروكيماويات",
    "AMOC.CA":  "الإسكندرية لتكرير البترول أموك",
    "ALCN.CA":  "الإسكندرية للحاويات والبضائع",
    "EGCH.CA":  "الصناعات الكيماوية المصرية",
    "MOIL.CA":  "ماريدايف وخدمات البترول",
    "ATQA.CA":  "مصر الوطنية للصلب عتاقة",
    "IRON.CA":  "الحديد والصلب المصرية",
    "EFIC.CA":  "المالية والصناعية المصرية",
    "ELEC.CA":  "الكابلات الكهربائية المصرية",
    "EGAL.CA":  "الألومنيوم المصرية",
    "ISMQ.CA":  "الحديد والصلب للمناجم والمحاجر",
    "SPIN.CA":  "الإسكندرية للغزل والنسيج",
    "KABO.CA":  "النصر للملابس والمنسوجات KABO",
    "DSCW.CA":  "دايس للملابس الجاهزة",
    "ENGC.CA":  "الهندسية للإنشاء والتعمير",
    "LCSW.CA":  "ليسيكو مصر",
    "GDWA.CA":  "جدوى للتنمية الصناعية",
    "MFPC.CA":  "مصر لإنتاج الأسمدة موبكو",
    "ABUK.CA":  "أبو قير للأسمدة والصناعات الكيماوية",
    "FERC.CA":  "فيركيم مصر للأسمدة والكيماويات",
    "KZPC.CA":  "كفر الزيات للمبيدات والكيماويات",
    "MICH.CA":  "مصر للصناعات الكيماوية",
    "ARCC.CA":  "الأسمنت العربية",
    "MCQE.CA":  "مصر قنا للأسمنت",
    "MBSC.CA":  "مصر بني سويف للأسمنت",
    "SCEM.CA":  "أسمنت سيناء",
    "ORAS.CA":  "أوراسكوم للإنشاء",
    "SVCE.CA":  "أسمنت جنوب الوادي",
    "ASCM.CA":  "أسيك للتعدين أسكوم",
    "EAST.CA":  "الشركة الشرقية للسجائر",
    "JUFO.CA":  "جهينة للصناعات الغذائية",
    "EFID.CA":  "إيديتا للصناعات الغذائية",
    "DOMT.CA":  "الصناعات الغذائية العربية دومتي",
    "OLFI.CA":  "أرض العبور للصناعات الغذائية",
    "POUL.CA":  "القاهرة للدواجن",
    "BINV.CA":  "B للاستثمارات القابضة",
    "SUGR.CA":  "دلتا للسكر",
    "AJWA.CA":  "أجواء للصناعات الغذائية",
    "INFI.CA":  "الإسماعيلية الوطنية للصناعات الغذائية فوديكو",
    "ADPC.CA":  "الشركة العربية لمنتجات الألبان",
    "AFMC.CA":  "مطاحن الإسكندرية",
    "WCDF.CA":  "مطاحن وسط وغرب الدلتا",
    "UEFM.CA":  "مطاحن جنوب مصر",
    "EDFM.CA":  "مطاحن شرق الدلتا",
    "GOUR.CA":  "جورميه إيجيبت للأغذية",
    "PHAR.CA":  "المصرية الدولية للأدوية EIPICO",
    "RMDA.CA":  "رامدا للصناعات الدوائية",
    "CLHO.CA":  "مجموعة مستشفيات كليوباترا",
    "ISPH.CA":  "ابن سينا فارما",
    "CIRA.CA":  "CIRA للتعليم والتطوير العقاري",
    "MIPH.CA":  "ميناهارم للأدوية",
    "NIPH.CA":  "النيل للأدوية والصناعات الكيماوية",
    "AXPH.CA":  "الإسكندرية للأدوية والصناعات الكيماوية",
    "MPCI.CA":  "ممفيس للأدوية والصناعات الكيماوية",
    "CPCI.CA":  "القاهرة للأدوية والصناعات الكيماوية",
    "ADCI.CA":  "الشركة العربية للأدوية",
    "OCPH.CA":  "أكتوبر فارما",
    "BIOC.CA":  "جلاكسو سميث كلاين مصر",
    "AMES.CA":  "الإسكندرية للمراكز الطبية الجديدة",
    "NINH.CA":  "مستشفى نزهة الدولي",
    "MHOT.CA":  "مصر للفنادق",
    "GPPL.CA":  "الأهرامات الذهبية بلازا",
    "PHTV.CA":  "بيراميزا للفنادق والمنتجعات",
    "SPHT.CA":  "الشمس للأهرامات للفنادق والمشاريع السياحية",
    "SDTI.CA":  "شرم درييمز للاستثمار السياحي",
    "TALM.CA":  "تعليم لخدمات الإدارة",
    "EGAS.CA":  "مصر للغاز",
    "CSAG.CA":  "وكالات الشحن بالقناة",
    "GBCO.CA":  "GB كورب",
    "ORWE.CA":  "الشرقية للسجاد",
    "MTIE.CA":  "مجموعة MM للصناعة والتجارة",
    "IFAP.CA":  "الدولية للمحاصيل الزراعية",
    "CCAP.CA":  "قالا للاستثمارات المالية",
    "MOIN.CA":  "المهندس للتأمين",
    "OIH.CA":   "أوراسكوم للاستثمار القابضة",
    "MPRC.CA":  "مدينة الإنتاج الإعلامي",
    "MFSC.CA":  "مصر للمحلات الحرة",
    "GSSC.CA":  "الشركة العامة للصوامع والتخزين",
    "ACGC.CA":  "شركة العربية لحليج الأقطان",
    "AMIA.CA":  "العربية ملتقى للاستثمار",
    "DAPH.CA":  "التطوير والاستشارات الهندسية",
}

# رموز مؤشرات البورصة المصرية على Yahoo Finance
EGX_INDICES = {
    "^CASE30": "مؤشر EGX30",
    "^CCSI":   "مؤشر EGX70",
}

import pathlib
pathlib.Path("logs").mkdir(exist_ok=True)
logging.basicConfig(
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    level=logging.INFO,
    handlers=[
        logging.FileHandler("logs/recommendations_bot.log", encoding="utf-8"),
        logging.StreamHandler(),
    ],
)
logger = logging.getLogger(__name__)


# ──────────────────────────────────────────────────────────────────
# تصنيف الأسهم لمجموعات سيولة (Tiers) — نسبيًا داخل السوق المصري
# ──────────────────────────────────────────────────────────────────

_LIQUIDITY_TIER_CACHE: dict = {"computed_at": None, "tiers": {}, "avg_liq": {}}
_LIQUIDITY_TIER_TTL_HOURS = 12

LIQUIDITY_TIERS = {
    "large": {
        "name": "كبير",
        "strong_threshold": 5_000_000,
        "ok_threshold":     1_500_000,
        "weak_threshold":   500_000,
    },
    "mid": {
        "name": "متوسط",
        "strong_threshold": 800_000,
        "ok_threshold":     250_000,
        "weak_threshold":   80_000,
    },
    "small": {
        "name": "صغير",
        "strong_threshold": 150_000,
        "ok_threshold":     40_000,
        "weak_threshold":   10_000,
    },
}


def _avg_liquidity(df: pd.DataFrame, lookback: int = 20) -> float:
    if df is None or df.empty:
        return 0.0
    tail = df.iloc[-lookback:] if len(df) >= lookback else df
    liq = (tail["Close"] * tail["Volume"]).dropna()
    liq = liq[liq > 0]
    return float(liq.mean()) if len(liq) else 0.0


def build_liquidity_tiers(stocks: dict, force: bool = False) -> dict:
    now = datetime.now()
    cached_time = _LIQUIDITY_TIER_CACHE.get("computed_at")
    if (
        not force
        and cached_time is not None
        and (now - cached_time) < timedelta(hours=_LIQUIDITY_TIER_TTL_HOURS)
        and _LIQUIDITY_TIER_CACHE["tiers"]
    ):
        return _LIQUIDITY_TIER_CACHE["tiers"]

    avg_liq = {}
    for symbol in stocks:
        try:
            df = fetch_data(symbol, period="3mo")
            if df is None or df.empty:
                continue
            liq = _avg_liquidity(df, lookback=25)
            if liq > 0:
                avg_liq[symbol] = liq
        except Exception as e:
            logger.debug(f"liquidity calc failed {symbol}: {e}")

    if not avg_liq:
        return _LIQUIDITY_TIER_CACHE["tiers"] or {}

    sorted_symbols = sorted(avg_liq.items(), key=lambda kv: kv[1])
    n = len(sorted_symbols)
    cut1 = n // 3
    cut2 = (2 * n) // 3

    tiers = {}
    for i, (symbol, _) in enumerate(sorted_symbols):
        if i < cut1:
            tiers[symbol] = "small"
        elif i < cut2:
            tiers[symbol] = "mid"
        else:
            tiers[symbol] = "large"

    _LIQUIDITY_TIER_CACHE["computed_at"] = now
    _LIQUIDITY_TIER_CACHE["tiers"] = tiers
    _LIQUIDITY_TIER_CACHE["avg_liq"] = avg_liq
    logger.info(
        f"📊 تصنيف السيولة: small={list(tiers.values()).count('small')} "
        f"mid={list(tiers.values()).count('mid')} large={list(tiers.values()).count('large')}"
    )
    return tiers


def get_stock_tier(symbol: str) -> str:
    tiers = _LIQUIDITY_TIER_CACHE.get("tiers") or {}
    return tiers.get(symbol, "mid")


def score_liquidity(liquidity: float, tier: str) -> tuple:
    cfg = LIQUIDITY_TIERS.get(tier, LIQUIDITY_TIERS["mid"])
    if liquidity > cfg["strong_threshold"]:
        return 2, f"💧 سيولة جيدة لفئة {cfg['name']} — {liquidity/1e6:.1f}M ج"
    elif liquidity > cfg["ok_threshold"]:
        return 1, f"💧 سيولة مقبولة لفئة {cfg['name']} — {liquidity/1e3:.0f}K ج"
    elif liquidity < cfg["weak_threshold"]:
        return -2, f"🚫 سيولة ضعيفة حتى لفئة {cfg['name']} — {liquidity/1e3:.0f}K ج"
    return 0, f"💧 سيولة عادية لفئة {cfg['name']} — {liquidity/1e3:.0f}K ج"


# ───────────────────────── فولباك Investing.com ─────────────────────────
# كل سهم محتاج slug من رابط صفحته: investing.com/equities/<slug>
# ضيف باقي الأسهم بنفس الشكل (تفتح صفحة السهم على investing.com وتنسخ الجزء الأخير من الرابط)
INVESTING_SLUGS = {
    "EFID.CA": "edita-food-industries",
    # "TANM.CA": "ضع-الـslug-هنا",
    # "COMI.CA": "commercial-international-bank",
}


def _parse_number(value):
    if pd.isna(value):
        return np.nan
    text = re.sub(r"[^\d.\-]", "", str(value).strip().replace(",", ""))
    return pd.to_numeric(text, errors="coerce")


def _parse_volume(value):
    if pd.isna(value):
        return np.nan
    text = str(value).strip().upper().replace(",", "")
    if text in {"", "-", "N/A", "NA", "NAN"}:
        return np.nan
    mult = 1
    if text.endswith("K"):
        mult, text = 1_000, text[:-1]
    elif text.endswith("M"):
        mult, text = 1_000_000, text[:-1]
    elif text.endswith("B"):
        mult, text = 1_000_000_000, text[:-1]
    try:
        return float(text) * mult
    except ValueError:
        return np.nan


def _parse_investing_html(html: str) -> pd.DataFrame:
    if "captcha" in html.lower():
        raise RuntimeError("Investing رجّع صفحة حماية (captcha)")
    table = None
    for cand in pd.read_html(StringIO(html)):
        cols = {str(c).strip() for c in cand.columns}
        if {"Date", "Price"}.issubset(cols):
            table = cand.copy()
            break
    if table is None:
        raise ValueError("جدول الأسعار التاريخية مش موجود في الصفحة")
    table.columns = [str(c).strip() for c in table.columns]
    table = table.rename(columns={"Price": "Close", "Vol.": "Volume"})
    missing = [c for c in ["Date", "Open", "High", "Low", "Close", "Volume"] if c not in table.columns]
    if missing:
        raise ValueError(f"أعمدة ناقصة: {missing}")
    table["Date"] = pd.to_datetime(table["Date"], errors="coerce")
    for c in ["Open", "High", "Low", "Close"]:
        table[c] = table[c].map(_parse_number)
    table["Volume"] = table["Volume"].map(_parse_volume).fillna(0)
    table = table.dropna(subset=["Date", "Open", "High", "Low", "Close"])
    table = table[["Date", "Open", "High", "Low", "Close", "Volume"]]
    return table.sort_values("Date").drop_duplicates("Date").set_index("Date")


def fetch_from_investing(symbol: str) -> Optional[pd.DataFrame]:
    """فولباك: بيشتغل بس لو المصدر الأساسي فشل. ملحوظة: الصفحة بترجع ~20-30 يوم بس."""
    slug = INVESTING_SLUGS.get(symbol if symbol.endswith(".CA") else symbol + ".CA")
    if not slug:
        logger.warning(f"Investing: مفيش slug للسهم {symbol} — ضيفه في INVESTING_SLUGS")
        return None
    try:
        headers = {
            "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                           "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"),
            "Accept-Language": "en-US,en;q=0.9",
            "Referer": "https://www.investing.com/",
        }
        resp = requests.get(
            f"https://www.investing.com/equities/{slug}-historical-data",
            headers=headers, timeout=15,
        )
        resp.raise_for_status()
        df = _parse_investing_html(resp.text)
        logger.info(f"✅ Investing فولباك: {symbol} — {len(df)} صف، آخر تاريخ {df.index[-1].date()}")
        return df
    except Exception as e:
        logger.error(f"Investing فولباك فشل لـ {symbol}: {e}")
        return None


def _clean_ohlcv(df: Optional[pd.DataFrame]) -> Optional[pd.DataFrame]:
    if df is None or df.empty:
        return None
    df = df[["Open", "High", "Low", "Close", "Volume"]].copy()
    df.dropna(subset=["Close"], inplace=True)
    df = df[df["Close"] > 0]
    df.sort_index(inplace=True)
    return df


def fetch_data(symbol: str, period: str = "6mo") -> Optional[pd.DataFrame]:
    df = None
    try:
        import tv_data
        tv = _clean_ohlcv(tv_data.fetch_tv_history(symbol.replace(".CA", ""), bars=250))
        if tv is not None and len(tv) >= 20:
            return tv
    except Exception as e:
        logger.warning(f"TradingView فشل لـ {symbol}: {e}")
    try:
        df = _clean_ohlcv(get_stock_data(
            symbol.replace(".CA", ""),
            period=period,
            days=180,
            verbose=False,
        ))
    except Exception as e:
        logger.error(f"خطأ في المصدر الأساسي لـ {symbol}: {e}")

    if df is None or len(df) < 20:
        logger.warning(f"⚠️ المصدر الأساسي مش كفاية لـ {symbol} — بجرب Investing.com")
        fb = _clean_ohlcv(fetch_from_investing(symbol))
        if fb is not None and len(fb) >= 20:
            df = fb

    if df is None or len(df) < 20:
        logger.warning(f"❌ فشل جلب {symbol} من كل المصادر")
        return None
    return df


def fetch_index_data(symbol: str, period: str = "6mo") -> Optional[pd.DataFrame]:
    """جلب بيانات مؤشر (EGX30/EGX70) مباشرة من yfinance — لا يمر عبر egypt_stock_fetcher
    لأن الفيتشر المخصص لأسهم مصرية فردية وليس لمؤشرات تبدأ بـ ^."""
    try:
        df = yf.download(symbol, period=period, interval="1d",
                          progress=False, auto_adjust=True)
        if df is None or df.empty:
            logger.warning(f"❌ فشل جلب مؤشر {symbol}")
            return None
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = df.columns.get_level_values(0)
        df = df[["Open", "High", "Low", "Close", "Volume"]].copy()
        df.dropna(subset=["Close"], inplace=True)
        df = df[df["Close"] > 0]
        df.sort_index(inplace=True)
        return df if len(df) >= 20 else None
    except Exception as e:
        logger.error(f"خطأ في جلب مؤشر {symbol}: {e}")
        return None


def calculate_pivot_points(df: pd.DataFrame) -> dict:
    if len(df) < 2:
        row = df.iloc[-1]
    else:
        row = df.iloc[-2]
    H = row["High"]
    L = row["Low"]
    C = row["Close"]
    PP  = (H + L + C) / 3
    R1  = 2 * PP - L
    S1  = 2 * PP - H
    R2  = PP + (H - L)
    S2  = PP - (H - L)
    R3  = H + 2 * (PP - L)
    S3  = L - 2 * (H - PP)
    return {"PP": PP, "R1": R1, "R2": R2, "R3": R3, "S1": S1, "S2": S2, "S3": S3}


def calculate_price_levels(df: pd.DataFrame) -> dict:
    close = df["Close"]
    high  = df["High"]
    low   = df["Low"]
    levels = {}
    for days in [5, 10, 20]:
        if len(df) >= days:
            levels[f"high_{days}d"] = high.iloc[-days:].max()
            levels[f"low_{days}d"]  = low.iloc[-days:].min()
    if len(df) >= 52:
        levels["high_52w"] = high.iloc[-252:].max() if len(df) >= 252 else high.max()
        levels["low_52w"]  = low.iloc[-252:].min()  if len(df) >= 252 else low.min()
    return levels


def find_key_levels(df: pd.DataFrame) -> dict:
    price  = df["Close"].iloc[-1]
    pivots = calculate_pivot_points(df)
    levels = calculate_price_levels(df)
    all_levels = []
    for key, val in pivots.items():
        if not np.isnan(val):
            all_levels.append({"value": val, "type": "pivot", "name": key})
    for key, val in levels.items():
        if not np.isnan(val):
            kind = "resistance" if "high" in key else "support"
            days = key.replace("high_", "").replace("low_", "")
            all_levels.append({"value": val, "type": kind, "name": f"أعلى/أدنى {days}"})
    try:
        _pc = df["Close"].shift(1)
        _tr = pd.concat([df["High"]-df["Low"], (df["High"]-_pc).abs(), (df["Low"]-_pc).abs()], axis=1).max(axis=1)
        _atr = float(_rma(_tr.dropna(), 14).iloc[-1])
        if not _atr == _atr: _atr = 0.0
    except Exception:
        _atr = 0.0
    _gap = 0.3 * _atr
    # دعم = تحت السعر فقط، مقاومة = فوقه فقط، وبنتخطى أي مستوى أقرب من 0.3 ATR للسعر
    supports    = sorted([l for l in all_levels if l["value"] < price - _gap], key=lambda x: x["value"], reverse=True)
    resistances = sorted([l for l in all_levels if l["value"] > price + _gap], key=lambda x: x["value"])
    def _dedupe(lst):
        out = []
        for l in lst:
            if not out or abs(l["value"] - out[-1]["value"]) > max(0.1 * _atr, price * 0.002):
                out.append(l)
        return out
    supports, resistances = _dedupe(supports), _dedupe(resistances)
    return {
        "price":              price,
        "level_atr":          _atr,
        "pivots":             pivots,
        "levels":             levels,
        "supports":           supports[:4],
        "resistances":        resistances[:4],
        "nearest_support":    supports[0]["value"]    if supports    else price * 0.95,
        "nearest_resistance": resistances[0]["value"] if resistances else price * 1.05,
    }


def _rma(x: pd.Series, n: int) -> pd.Series:
    """Wilder RMA زي TradingView: أول قيمة = متوسط بسيط لأول n، وبعدها (السابق*(n-1)+الحالي)/n."""
    x = pd.Series(x, dtype=float)
    out = pd.Series(np.nan, index=x.index)
    v = x.dropna()
    if len(v) < n:
        return out
    first = v.iloc[:n].mean()
    vals = [first]
    for val in v.iloc[n:].values:
        vals.append((vals[-1] * (n - 1) + val) / n)
    out.loc[v.index[n - 1:]] = vals
    return out


def _ema_tv(x: pd.Series, n: int) -> pd.Series:
    """EMA زي TradingView: أول قيمة = متوسط بسيط لأول n، alpha = 2/(n+1)."""
    x = pd.Series(x, dtype=float)
    out = pd.Series(np.nan, index=x.index)
    v = x.dropna()
    if len(v) < n:
        return out
    k = 2.0 / (n + 1)
    vals = [v.iloc[:n].mean()]
    for val in v.iloc[n:].values:
        vals.append(val * k + vals[-1] * (1 - k))
    out.loc[v.index[n - 1:]] = vals
    return out


def _live_partial_bar(df: pd.DataFrame) -> bool:
    """آخر شمعة يومية لسه جلسة النهارده شغالة (ناقصة)؟ بس للإطارات اليومية (التواريخ من غير ساعات)."""
    try:
        ts = pd.Timestamp(df.index[-1])
        if ts != ts.normalize():
            return False
        now = datetime.now(ZoneInfo("Africa/Cairo"))
        if ts.date() != now.date() or now.weekday() in (4, 5):
            return False
        return now.hour * 60 + now.minute < 14 * 60 + 45
    except Exception:
        return False


def calculate_indicators(df: pd.DataFrame) -> dict:
    full = df
    partial = len(df) > 30 and _live_partial_bar(df)
    if partial:
        df = df.iloc[:-1]   # المؤشرات على الشموع المقفولة بس
    close  = df["Close"]
    high   = df["High"]
    low    = df["Low"]
    volume = df["Volume"]
    ind    = {}
    ind["price"]      = full["Close"].iloc[-1]          # السعر الحالي (حي لو الجلسة شغالة)
    ind["prev_price"] = full["Close"].iloc[-2] if len(full) > 1 else full["Close"].iloc[-1]
    ind["change"]     = ind["price"] - ind["prev_price"]
    ind["change_pct"] = (ind["change"] / ind["prev_price"]) * 100
    ind["live_partial"] = bool(partial)
    ind["closed_price"] = close.iloc[-1]
    ind["closed_date"]  = pd.Timestamp(df.index[-1]).strftime("%Y-%m-%d")
    delta = close.diff()
    avg_g = _rma(delta.clip(lower=0), 14)
    avg_l = _rma(-delta.clip(upper=0), 14)
    rs    = avg_g / avg_l.replace(0, np.nan)
    rsi   = 100 - (100 / (1 + rs))
    rsi   = rsi.where(avg_l != 0, 100.0)
    ind["rsi"] = rsi.iloc[-1]
    ema12 = _ema_tv(close, 12)
    ema26 = _ema_tv(close, 26)
    macd  = ema12 - ema26
    sig   = _ema_tv(macd, 9)
    ind["macd"]        = macd.iloc[-1]
    ind["macd_signal"] = sig.iloc[-1]
    ind["macd_hist"]   = (macd - sig).iloc[-1]
    ind["sma_20"]  = close.rolling(20).mean().iloc[-1]
    ind["sma_50"]  = close.rolling(50).mean().iloc[-1]
    ind["sma_200"] = close.rolling(200).mean().iloc[-1]
    ind["ema_9"]   = _ema_tv(close, 9).iloc[-1]
    sma20 = close.rolling(20).mean()
    std20 = close.rolling(20).std(ddof=0)
    ind["bb_upper"]  = (sma20 + 2 * std20).iloc[-1]
    ind["bb_middle"] = sma20.iloc[-1]
    ind["bb_lower"]  = (sma20 - 2 * std20).iloc[-1]
    tr = pd.concat([
        high - low,
        (high - close.shift()).abs(),
        (low  - close.shift()).abs()
    ], axis=1).max(axis=1)
    tr.iloc[0] = (high - low).iloc[0]
    ind["atr"]        = _rma(tr, 14).iloc[-1]
    ind["volume"]     = volume.iloc[-1]
    ind["avg_volume"] = volume.rolling(20).mean().iloc[-1]
    if partial:
        ind["live_volume"] = full["Volume"].iloc[-1]
        # قيم بالشمعة الحية (زي ما TradingView بيعرض أثناء الجلسة) للمقارنة بس، مش للتقييم
        lc = full["Close"]; ld = lc.diff()
        lg = _rma(ld.clip(lower=0), 14); ll = _rma(-ld.clip(upper=0), 14)
        ind["rsi_live"] = (100 - 100 / (1 + lg / ll.replace(0, np.nan))).iloc[-1]
        lm = _ema_tv(lc, 12) - _ema_tv(lc, 26)
        ind["macd_live"] = lm.iloc[-1]
        ind["macd_signal_live"] = _ema_tv(lm, 9).iloc[-1]
    try:
        ind["last_date"] = pd.Timestamp(full.index[-1]).strftime("%Y-%m-%d")
    except Exception:
        ind["last_date"] = "—"
    return ind


def _build_analysis_prompt(name: str, ind: dict, key_levels: dict, rec: dict, df: pd.DataFrame = None) -> str:
    price    = ind["price"]
    rsi      = ind.get("rsi", 0)
    macd     = ind.get("macd", 0)
    sma20    = ind.get("sma_20", 0)
    sma50    = ind.get("sma_50", 0)
    sma200   = ind.get("sma_200", 0)
    near_sup = key_levels["nearest_support"]
    near_res = key_levels["nearest_resistance"]
    pp       = key_levels["pivots"]["PP"]
    liquidity     = rec.get("liquidity", 0)
    tier          = rec.get("liquidity_tier", "mid")
    tier_name_map = {"large": "كبير", "mid": "متوسط", "small": "صغير"}
    tier_name     = tier_name_map.get(tier, "متوسط")
    direction     = rec.get("direction", "long")
    direction_note_map = {
        "long":  "هذه توصية *شراء (Long)*: ركّز تحليلك على مبررات الشراء عند الدعم/الاختراق ونقطة إبطال الشراء لو كُسر الدعم.",
        "short": "هذه توصية *بيع على المكشوف (Short Selling)*: ركّز تحليلك على مبررات فتح مركز بيع عند المقاومة/الكسر الهابط، وهدف التغطية (Cover)، ونقطة إبطال الشورت لو تم اختراق المقاومة صعودًا.",
        "neutral": "لا توجد إشارة واضحة كفاية حاليًا لشراء أو بيع — وضّح ذلك واذكر أقرب سيناريو (شراء أم شورت) قد يتفعّل ومتى.",
    }
    direction_note = direction_note_map.get(direction, direction_note_map["neutral"])

    smc_block = ""
    if df is not None and len(df) >= 15:
        tail    = df.iloc[-30:] if len(df) >= 30 else df
        closes  = [round(float(x), 2) for x in tail["Close"].tolist()]
        highs   = [round(float(x), 2) for x in tail["High"].tolist()]
        lows    = [round(float(x), 2) for x in tail["Low"].tolist()]
        volumes = [int(x) for x in tail["Volume"].tolist()]
        smc_block = f"""
بيانات آخر {len(closes)} شمعة يومية (للتحليل بمنهجية SMC):
الإغلاق: {closes}
الأعلى: {highs}
الأدنى: {lows}
الحجم: {volumes}"""

    return f"""أنت محلل مالي متخصص في البورصة المصرية، وعندك خلفية في منهجية Smart Money Concepts (SMC).

⚠️ خصوصية السوق المصري يجب مراعاتها في التحليل:
- السيولة ضحلة في أغلب الأسهم غير القيادية، فحركة السعر ممكن تكون ناتجة عن صفقة أو اتنين مش ضغط مؤسسي حقيقي.
- فيه حدود يومية لتذبذب السعر (Price Limits) في EGX، فمتفسرش الوصول لحد التذبذب اليومي على إنه Liquidity Sweep بالضرورة.
- السوق مركّز في عدد محدود من الأسهم الكبرى، فحركته أحيانًا مدفوعة بأخبار الشركة نفسها أكتر من تدفقات سيولة موزعة.

السهم: {name}
السعر الحالي: {price:.2f} جنيه
RSI: {rsi:.0f}
MACD: {macd:.3f}
SMA20: {sma20:.2f} | SMA50: {sma50:.2f} | SMA200: {sma200:.2f}
Pivot Point: {pp:.2f}
أقرب دعم: {near_sup:.2f} | أقرب مقاومة: {near_res:.2f}
فئة السهم من حيث السيولة: {tier_name} (يُقاس بمعيار فئته لا بمعيار السوق كله)
السيولة الحالية (سعر × حجم): {liquidity:,.0f} جنيه
التوصية الحالية: {rec['rec_type']} (نقاط: {rec['score']:+d})
سعر الدخول: {rec['entry']:.2f} | هدف: {rec['target1']:.2f} | وقف الخسارة: {rec['stop_loss']:.2f}

🎯 اتجاه الصفقة: {direction_note}
{smc_block}

اكتب تحليلاً موجزاً واحدًا متكاملاً (5-6 جمل، بدون مقدمات) يدمج:
1) وضع السهم الحالي وأهم نقطة في المؤشرات الكلاسيكية، مع ذكر صريح هل التحليل يدعم الشراء أم البيع (شورت) حاليًا.
2) قراءة SMC مختصرة إن وُجدت بيانات الشموع: هل في مؤشر BOS/CHoCH حديث، أقرب Order Block أو منطقة سيولة قريبة من السعر الحالي، وهل السعر في منطقة Premium أم Discount (السعر في منطقة Premium يدعم فكرة الشورت، ومنطقة Discount تدعم فكرة الشراء).
3) ملاحظة عن كفاية السيولة بالنسبة لحجم السهم (لا تقارنه بالأسهم الكبيرة إن كان صغيرًا)، مع مراعاة أن قراءة SMC أقل موثوقية كلما قلّت السيولة، وأن تنفيذ الشورت في الأسهم ضعيفة السيولة أصعب تنفيذيًا.
4) توقعك القريب ونقطة الإبطال (Invalidation) لو رأيك اتغير."""


async def ai_analysis(name: str, ind: dict, key_levels: dict, rec: dict, df: pd.DataFrame = None) -> str:
    if not groq_client:
        return f"⚠️ _لا يوجد AI مفعّل (أضف {AI_KEY_NAME})_"
    prompt = _build_analysis_prompt(name, ind, key_levels, rec, df)
    try:
        response = await asyncio.to_thread(
            _groq_completion,
            messages=[{"role": "user", "content": prompt}],
            max_tokens=450,
            temperature=0.4,
        )
        return _groq_text(response)
    except Exception as e:
        logger.error(f"AI error: {e}")
        global LAST_AI_ERR
        LAST_AI_ERR = f"{type(e).__name__}: {e}"[:400]
        return "⚠️ _تعذّر الحصول على تحليل AI الآن_"


def _calc_adx(df: pd.DataFrame, n: int = 14, closed: bool = False):
    """ADX بطريقة Wilder (زي TradingView). closed=True يتجاهل الشمعة الناقصة."""
    try:
        d = df.iloc[:-1] if closed and len(df) > 1 else df
        if len(d) < n * 2 + 1:
            return None
        h, l, c = d["High"].astype(float), d["Low"].astype(float), d["Close"].astype(float)
        up, dn = h.diff(), -l.diff()
        pdm = pd.Series(np.where((up > dn) & (up > 0), up, 0.0), index=d.index)
        mdm = pd.Series(np.where((dn > up) & (dn > 0), dn, 0.0), index=d.index)
        pc = c.shift(1)
        tr = pd.concat([h - l, (h - pc).abs(), (l - pc).abs()], axis=1).max(axis=1)
        a = _rma(tr.iloc[1:], n)
        pdi = 100 * _rma(pdm.iloc[1:], n) / a
        mdi = 100 * _rma(mdm.iloc[1:], n) / a
        dx = (100 * (pdi - mdi).abs() / (pdi + mdi)).replace([np.inf, -np.inf], np.nan).dropna()
        v = float(_rma(dx, n).iloc[-1])
        return v if v == v else None
    except Exception:
        return None


def generate_recommendation(df: pd.DataFrame, ind: dict, key_levels: dict, symbol: str = "") -> dict:
    price = ind["price"]
    atr   = ind.get("atr", price * 0.02)
    rsi   = ind.get("rsi", 50)
    macd  = ind.get("macd", 0)
    macd_hist = ind.get("macd_hist", 0)
    nearest_sup = key_levels["nearest_support"]
    nearest_res = key_levels["nearest_resistance"]
    score   = 0
    reasons = []
    tier = get_stock_tier(symbol) if symbol else "mid"
    # السيولة من آخر شمعة مقفولة (حجم شمعة الجلسة الناقصة بيظلم السهم)
    _vi = -2 if (ind.get("live_partial") and len(df) > 1) else -1
    liquidity = float(price * df["Volume"].iloc[_vi]) if "Volume" in df.columns and len(df) else 0.0
    liq_score, liq_reason = score_liquidity(liquidity, tier)
    score += liq_score
    reasons.append(liq_reason)
    _basis = " على إغلاق أمس" if ind.get("live_partial") else ""
    if not np.isnan(rsi):
        if rsi < 35:
            score += 3; reasons.append(f"✅ RSI = {rsi:.0f} (تشبع بيعي — فرصة شراء{_basis})")
        elif rsi < 45:
            score -= 1; reasons.append(f"📉 RSI = {rsi:.0f} (ضعيف — أقل من 45{_basis})")
        elif rsi > 70:
            score -= 3; reasons.append(f"⚠️ RSI = {rsi:.0f} (تشبع شرائي — تحذير{_basis})")
        elif rsi > 55:
            score += 1; reasons.append(f"📈 RSI = {rsi:.0f} (إيجابي — فوق 55{_basis})")
        else:
            reasons.append(f"📊 RSI = {rsi:.0f} (محايد — بين 45 و55{_basis})")
    adx = _calc_adx(df, closed=bool(ind.get("live_partial")))
    if adx is not None:
        if adx < 20:
            reasons.append(f"〰️ ADX = {adx:.0f} (اتجاه ضعيف/عرضي)")
        elif adx < 25:
            reasons.append(f"〰️ ADX = {adx:.0f} (اتجاه بيتكوّن)")
        else:
            reasons.append(f"💪 ADX = {adx:.0f} (اتجاه قوي)")
    macd_sig = ind.get("macd_signal", float("nan"))
    if not np.isnan(macd) and not np.isnan(macd_sig):
        if macd > macd_sig:
            if macd > 0:
                score += 2; reasons.append("✅ MACD فوق خط الإشارة وفوق الصفر (زخم صاعد)")
            else:
                score += 1; reasons.append("↗️ MACD فوق خط الإشارة (تحسن) لكنه لسه تحت الصفر")
        else:
            if macd < 0:
                score -= 2; reasons.append("❌ MACD تحت خط الإشارة وتحت الصفر (زخم هابط)")
            else:
                score -= 1; reasons.append("↘️ MACD تحت خط الإشارة (زخم بيضعف)")
    sma20  = ind.get("sma_20")
    sma50  = ind.get("sma_50")
    sma200 = ind.get("sma_200")
    if sma20 and not np.isnan(sma20):
        if price > sma20:
            score += 1; reasons.append(f"✅ السعر فوق المتوسط 20 ({sma20:.2f})")
        else:
            score -= 1; reasons.append(f"❌ السعر تحت المتوسط 20 ({sma20:.2f})")
    if sma50 and not np.isnan(sma50):
        if price > sma50:
            score += 1; reasons.append(f"✅ السعر فوق المتوسط 50 ({sma50:.2f})")
        else:
            score -= 1; reasons.append(f"❌ السعر تحت المتوسط 50 ({sma50:.2f})")
    if sma200 and not np.isnan(sma200):
        if price > sma200:
            score += 1; reasons.append("✅ السعر فوق المتوسط 200 — اتجاه عام صاعد")
        else:
            score -= 1; reasons.append("❌ السعر تحت المتوسط 200 — اتجاه عام هابط")
    dist_to_sup = (price - nearest_sup) / price * 100
    dist_to_res = (nearest_res - price) / price * 100
    if dist_to_sup < 2:
        score += 2; reasons.append(f"💎 السعر قريب جداً من الدعم ({nearest_sup:.2f}) — منطقة شراء")
    elif dist_to_sup < 5:
        score += 1; reasons.append(f"📍 السعر قريب من الدعم ({nearest_sup:.2f})")
    if dist_to_res < 2:
        score -= 2; reasons.append(f"🚧 السعر قريب جداً من المقاومة ({nearest_res:.2f}) — تحذير")
    if score >= 4:
        rec_type = "شراء قوي"; rec_emoji = "🟢🟢"; direction = "long"
    elif score >= 2:
        rec_type = "شراء"; rec_emoji = "🟢"; direction = "long"
    elif score <= -4:
        rec_type = "بيع قوي (شورت)"; rec_emoji = "🔴🔴"; direction = "short"
    elif score <= -2:
        rec_type = "بيع (شورت)"; rec_emoji = "🔴"; direction = "short"
    else:
        rec_type = "انتظار"; rec_emoji = "⚪"; direction = "neutral"

    resistances = key_levels["resistances"]
    supports    = key_levels["supports"]

    if direction == "short":
        # صفقة بيع على المكشوف (Short Selling): الدخول قرب مقاومة، الهدف أسفلها نحو الدعم،
        # ووقف الخسارة أعلى نقطة الدخول (لأن الخسارة في الشورت تكون مع صعود السعر).
        if dist_to_res <= 2:
            entry = nearest_res * 0.997
        else:
            entry = price
        _cl = df.iloc[:-1] if (ind.get("live_partial") and len(df) > 1) else df
        swing_high = float(_cl["High"].iloc[-10:].max())
        _struct = [v for v in (nearest_res, swing_high) if v >= entry + 0.5 * atr]
        stop_atr = entry + 1.5 * atr
        if _struct and (min(_struct) - entry) <= 3 * atr:
            stop_loss = min(_struct) + 0.2 * atr
        else:
            stop_loss = stop_atr
        stop_loss = min(stop_loss, entry * 1.10)
        risk = stop_loss - entry
        if risk <= 0:
            risk = entry * 0.03
            stop_loss = entry + risk

        t1_candidates = [x["value"] for x in supports if x["value"] < entry - 0.3 * atr]
        t2_real = False
        if t1_candidates:
            target1 = t1_candidates[0]
            t2_candidates = [x["value"] for x in supports if x["value"] < target1 - 0.5 * atr]
            if t2_candidates and (entry - t2_candidates[0]) / entry < 0.30:
                target2 = t2_candidates[0]; t2_real = True
            else:
                target2 = target1 - 1.5 * atr
        else:
            target1 = entry - 2.0 * atr
            target2 = entry - 3.5 * atr
        t1_real = bool(t1_candidates)
        target1 = max(target1, 0.01)
        target2 = max(target2, 0.01)

        rr1 = (entry - target1) / risk if risk > 0 else 0
        rr2 = (entry - target2) / risk if risk > 0 else 0
        t1_pct   = ((entry - target1) / entry) * 100   # نسبة الانخفاض المستهدفة = ربح الشورت
        t2_pct   = ((entry - target2) / entry) * 100
        sl_pct   = ((stop_loss - entry) / entry) * 100  # نسبة الارتفاع ضد الصفقة = خسارة الشورت
        risk_pct = (risk / entry) * 100

    elif direction == "long":
        if dist_to_sup <= 2:
            entry = nearest_sup * 1.003
        else:
            entry = price
        # وقف الخسارة: تحت أقرب دعم حقيقي أو قاع حديث (بعيد 0.5 ATR على الأقل)، وإلا 1.5 ATR
        _cl = df.iloc[:-1] if (ind.get("live_partial") and len(df) > 1) else df
        swing_low = float(_cl["Low"].iloc[-10:].min())
        _struct = [v for v in (nearest_sup, swing_low) if v <= entry - 0.5 * atr]
        stop_atr = entry - 1.5 * atr
        if _struct and (entry - max(_struct)) <= 3 * atr:
            stop_loss = max(_struct) - 0.2 * atr
        else:
            stop_loss = stop_atr
        stop_loss = max(stop_loss, entry * 0.90)
        risk = entry - stop_loss
        if risk <= 0:
            risk = entry * 0.03
            stop_loss = entry - risk

        # الأهداف: مستويات مقاومة حقيقية بس
        t1_candidates = [r["value"] for r in resistances if r["value"] > entry + 0.3 * atr]
        t2_real = False
        if t1_candidates:
            target1 = t1_candidates[0]
            t2_candidates = [r["value"] for r in resistances if r["value"] > target1 + 0.5 * atr]
            if t2_candidates and (t2_candidates[0] - entry) / entry < 0.30:
                target2 = t2_candidates[0]; t2_real = True
            else:
                target2 = target1 + 1.5 * atr
        else:
            target1 = entry + 2.0 * atr
            target2 = entry + 3.5 * atr
        t1_real = bool(t1_candidates)

        rr1 = (target1 - entry) / risk if risk > 0 else 0
        rr2 = (target2 - entry) / risk if risk > 0 else 0
        t1_pct   = ((target1 - entry) / entry) * 100
        t2_pct   = ((target2 - entry) / entry) * 100
        sl_pct   = ((entry - stop_loss) / entry) * 100
        risk_pct = (risk / entry) * 100

    else:  # neutral — لا توجد صفقة موصى بها، نعرض مستويات مرجعية فقط
        t1_real = t2_real = False
        entry     = price
        stop_loss = price - max(atr * 1.5, price * 0.03)
        target1   = price + max(atr * 2.0, price * 0.04)
        target2   = price + max(atr * 3.5, price * 0.07)
        risk = entry - stop_loss
        if risk <= 0:
            risk = entry * 0.03
        rr1 = (target1 - entry) / risk if risk > 0 else 0
        rr2 = (target2 - entry) / risk if risk > 0 else 0
        t1_pct   = ((target1 - entry) / entry) * 100
        t2_pct   = ((target2 - entry) / entry) * 100
        sl_pct   = ((entry - stop_loss) / entry) * 100
        risk_pct = (risk / entry) * 100

    # بوابة الجودة: العائد/المخاطرة >= 1.5، و"قوي" لازم اتجاه + زخم + حجم يأكدوا
    if direction in ("long", "short"):
        _vol_ok = False
        try:
            _vv = df["Volume"].astype(float)
            _vcl = _vv.iloc[:-1] if (ind.get("live_partial") and len(_vv) > 1) else _vv
            _vol_ok = bool(_vcl.iloc[-1] >= _vcl.iloc[-20:].mean())
        except Exception:
            pass
        _s20 = ind.get("sma_20"); _s50 = ind.get("sma_50")
        _ms = ind.get("macd_signal", float("nan"))
        _up = direction == "long"
        _trend_ok = bool(_s20 and _s50 and ((price > _s20 and price > _s50) if _up else (price < _s20 and price < _s50)))
        _mom_ok = bool(not np.isnan(macd) and not np.isnan(_ms) and not np.isnan(rsi) and
                       ((macd > _ms and 45 <= rsi <= 70) if _up else (macd < _ms and 30 <= rsi <= 55)))
        if rr1 < 1.5:
            rec_type = "انتظار"; rec_emoji = "⚪"; direction = "neutral"
            reasons.append(f"⏳ العائد/المخاطرة للهدف الأول 1:{rr1:.1f} أقل من 1.5 — مفيش صفقة")
        elif "قوي" in rec_type and not (_trend_ok and _mom_ok and _vol_ok):
            rec_type = "شراء" if _up else "بيع (شورت)"; rec_emoji = "🟢" if _up else "🔴"
            _miss = [n for n, ok in (("الاتجاه", _trend_ok), ("الزخم", _mom_ok), ("الحجم", _vol_ok)) if not ok]
            reasons.append("ℹ️ مش 'قوي': " + "، ".join(_miss) + " مش مأكدين")
    return {
        "adx":       adx,
        "t1_real":   t1_real,
        "t2_real":   t2_real,
        "rec_type":  rec_type,
        "rec_emoji": rec_emoji,
        "direction": direction,   # "long" | "short" | "neutral"
        "score":     score,
        "reasons":   reasons,
        "entry":     entry,
        "stop_loss": stop_loss,
        "target1":   target1,
        "target2":   target2,
        "rr1":       rr1,
        "rr2":       rr2,
        "risk_pct":  risk_pct,
        "t1_pct":    t1_pct,
        "t2_pct":    t2_pct,
        "sl_pct":    sl_pct,
        "liquidity": liquidity,
        "liquidity_tier": tier,
    }


def fetch_pump_data(symbol: str) -> Optional[pd.DataFrame]:
    try:
        df = fetch_data(symbol, period="6mo")
        if df is not None and not df.empty and len(df) >= 30:
            df.attrs["interval"] = "1d"
            return df
    except Exception as e:
        logger.error(f"fetch_pump_data {symbol}: {e}")
    return None


def detect_strong_setup(df: pd.DataFrame, symbol: str = "", idx_df: Optional[pd.DataFrame] = None) -> Optional[dict]:
    if len(df) < 30:
        return None
    tier = get_stock_tier(symbol) if symbol else "mid"
    try:
        close   = df["Close"]
        high    = df["High"]
        low     = df["Low"]
        volume  = df["Volume"]
        price   = close.iloc[-1]
        score   = 0
        reasons = []

        avg_vol_20  = volume.iloc[-20:].mean()
        avg_vol_5   = volume.iloc[-5:].mean()
        rvol        = volume.iloc[-1] / avg_vol_20 if avg_vol_20 > 0 else 0
        price_range_5d = (close.iloc[-5:].max() - close.iloc[-5:].min()) / close.iloc[-5].mean() * 100
        range20   = close.iloc[-20:].max() - close.iloc[-20:].min()
        price_pos = (price - close.iloc[-20:].min()) / range20 if range20 > 0 else 0.5

        accum_signal = avg_vol_5 > avg_vol_20 * 1.2 and price_range_5d < 5.0 and price_pos <= 0.6
        if avg_vol_5 > avg_vol_20 * 1.8 and price_range_5d < 4.0 and price_pos <= 0.6:
            score += 4
            reasons.append(f"🟣 تراكم صامت قوي (حجم ×{avg_vol_5/avg_vol_20:.1f} | تذبذب {price_range_5d:.1f}%)")
        elif accum_signal:
            score += 2
            reasons.append(f"🔵 تراكم صامت (حجم ×{avg_vol_5/avg_vol_20:.1f} | تذبذب {price_range_5d:.1f}%)")

        dist_signal = avg_vol_5 > avg_vol_20 * 1.2 and price_range_5d < 5.0 and price_pos > 0.6
        if avg_vol_5 > avg_vol_20 * 1.8 and price_range_5d < 4.0 and price_pos > 0.6:
            score -= 4
            reasons.append(f"🟠 توزيع صامت قوي (حجم ×{avg_vol_5/avg_vol_20:.1f} | تذبذب {price_range_5d:.1f}%) — خطر دامب")
        elif dist_signal:
            score -= 2
            reasons.append(f"🟤 توزيع صامت (حجم ×{avg_vol_5/avg_vol_20:.1f} | تذبذب {price_range_5d:.1f}%)")

        sma20        = close.rolling(20).mean()
        std20        = close.rolling(20).std()
        bb_upper     = sma20 + 2 * std20
        bb_lower     = sma20 - 2 * std20
        bb_width     = ((bb_upper - bb_lower) / sma20 * 100).iloc[-1]
        bb_width_avg = ((bb_upper - bb_lower) / sma20 * 100).iloc[-20:].mean()
        squeeze = bb_width < bb_width_avg * 0.75
        if bb_width < bb_width_avg * 0.55:
            score += 4
            reasons.append(f"💥 ضغط شديد BB ({bb_width:.1f}% vs avg {bb_width_avg:.1f}%) — انفجار وشيك")
        elif squeeze:
            score += 2
            reasons.append(f"⚡ ضغط BB ({bb_width:.1f}% vs avg {bb_width_avg:.1f}%)")

        lookback = min(21, len(high) - 1)
        high20   = high.iloc[-lookback:-1].max()
        breakout = price > high20
        if breakout and rvol > 1.5:
            score += 5
            reasons.append(f"💥 كسر قمة 20 يوم بحجم (RVOL {rvol:.1f}×)")
        elif breakout and rvol > 1.0:
            score += 3
            reasons.append(f"📈 كسر قمة 20 يوم (RVOL {rvol:.1f}×)")
        elif breakout:
            score += 2
            reasons.append(f"📈 كسر قمة 20 يوم")
        elif price > high.iloc[-lookback:-1].quantile(0.85):
            score += 1
            reasons.append("↗️ السعر في أعلى 15% من نطاق 20 يوم")

        low20     = low.iloc[-lookback:-1].min()
        breakdown = price < low20
        if breakdown and rvol > 1.5:
            score -= 5
            reasons.append(f"💥 كسر قاع 20 يوم بحجم (RVOL {rvol:.1f}×) — احتمال دامب")
        elif breakdown and rvol > 1.0:
            score -= 3
            reasons.append(f"📉 كسر قاع 20 يوم (RVOL {rvol:.1f}×)")
        elif breakdown:
            score -= 2
            reasons.append("📉 كسر قاع 20 يوم")
        elif price < low.iloc[-lookback:-1].quantile(0.15):
            score -= 1
            reasons.append("↘️ السعر في أدنى 15% من نطاق 20 يوم")

        delta      = close.diff()
        gain       = delta.clip(lower=0).rolling(14).mean()
        loss       = (-delta.clip(upper=0)).rolling(14).mean()
        rs         = gain / loss.replace(0, np.nan)
        rsi_series = 100 - (100 / (1 + rs))
        rsi        = rsi_series.iloc[-1]
        rsi_3d_ago = rsi_series.iloc[-4] if len(rsi_series) >= 4 else rsi
        rsi_delta  = rsi - rsi_3d_ago
        if 40 <= rsi_3d_ago <= 58 and rsi_delta > 6:
            score += 4
            reasons.append(f"🚀 RSI يتسارع {rsi_3d_ago:.0f}→{rsi:.0f} (+{rsi_delta:.0f} في 3 أيام)")
        elif rsi_delta > 4 and rsi < 72:
            score += 2
            reasons.append(f"📈 RSI صاعد ({rsi_3d_ago:.0f}→{rsi:.0f})")
        elif rsi > 55:
            score += 1
            reasons.append(f"💪 RSI {rsi:.0f} (زخم جيد)")
        elif rsi < 30:
            score -= 2
            reasons.append(f"⚠️ RSI {rsi:.0f} (ضعيف جداً)")

        if 42 <= rsi_3d_ago <= 60 and rsi_delta < -6:
            score -= 4
            reasons.append(f"📉 RSI ينهار {rsi_3d_ago:.0f}→{rsi:.0f} ({rsi_delta:.0f} في 3 أيام) — زخم هبوطي")
        elif rsi_delta < -4 and rsi > 28:
            score -= 2
            reasons.append(f"📉 RSI هابط ({rsi_3d_ago:.0f}→{rsi:.0f})")
        elif rsi > 75:
            score -= 2
            reasons.append(f"⚠️ RSI {rsi:.0f} (تشبع شرائي شديد — خطر انعكاس هابط)")

        if len(close) >= 26:
            ema12     = close.ewm(span=12, adjust=False).mean()
            ema26     = close.ewm(span=26, adjust=False).mean()
            macd_line = ema12 - ema26
            sig_line  = macd_line.ewm(span=9, adjust=False).mean()
            hist      = macd_line - sig_line
            fresh_cross = (
                hist.iloc[-1] > 0 and
                any(hist.iloc[i] <= 0 for i in [-2, -3, -4] if abs(i) <= len(hist))
            )
            if fresh_cross and macd_line.iloc[-1] < 0:
                score += 4
                reasons.append("🔔 MACD crossover تحت الصفر (reversal قوي)")
            elif fresh_cross:
                score += 3
                reasons.append("✅ MACD crossover (خط قطع signal)")
            elif hist.iloc[-1] > 0 and hist.iloc[-1] > hist.iloc[-2] > hist.iloc[-3]:
                score += 2
                reasons.append("📊 MACD يتسارع للأعلى")
            elif hist.iloc[-1] > 0:
                score += 1
                reasons.append("📊 MACD إيجابي")

            fresh_cross_down = (
                hist.iloc[-1] < 0 and
                any(hist.iloc[i] >= 0 for i in [-2, -3, -4] if abs(i) <= len(hist))
            )
            if fresh_cross_down and macd_line.iloc[-1] > 0:
                score -= 4
                reasons.append("🔔 MACD crossover فوق الصفر (reversal هابط قوي)")
            elif fresh_cross_down:
                score -= 3
                reasons.append("❌ MACD crossover هابط (خط قطع signal للأسفل)")
            elif hist.iloc[-1] < 0 and hist.iloc[-1] < hist.iloc[-2] < hist.iloc[-3]:
                score -= 2
                reasons.append("📊 MACD يتسارع للهبوط")
            elif hist.iloc[-1] < 0:
                score -= 1
                reasons.append("📊 MACD سلبي")

        o1, c1 = df["Open"].iloc[-2], close.iloc[-2]
        o0, c0, h0, l0 = df["Open"].iloc[-1], close.iloc[-1], high.iloc[-1], low.iloc[-1]
        body0         = abs(c0 - o0)
        candle_range0 = h0 - l0 if h0 != l0 else 0.0001
        lower_wick    = min(o0, c0) - l0
        upper_wick    = h0 - max(o0, c0)
        bullish_engulf = (c1 < o1) and (c0 > o0) and (c0 > o1) and (o0 < c1)
        hammer = (lower_wick > body0 * 1.2) and (c0 > o0) and (body0 / candle_range0 < 0.5)
        simple_green = (c0 > o0) and (c1 < o1)
        if bullish_engulf:
            score += 3
            reasons.append("🕯️ Bullish Engulfing")
        elif hammer:
            score += 2
            reasons.append("🔨 Hammer على دعم")
        elif simple_green:
            score += 1
            reasons.append("🟢 شمعة خضرا بعد هبوط")

        bearish_engulf = (c1 > o1) and (c0 < o0) and (c0 < o1) and (o0 > c1)
        shooting_star  = (upper_wick > body0 * 1.2) and (c0 < o0) and (body0 / candle_range0 < 0.5)
        simple_red     = (c0 < o0) and (c1 > o1)
        if bearish_engulf:
            score -= 3
            reasons.append("🕯️ Bearish Engulfing")
        elif shooting_star:
            score -= 2
            reasons.append("🌠 Shooting Star على مقاومة")
        elif simple_red:
            score -= 1
            reasons.append("🔴 شمعة حمرا بعد صعود")

        liquidity = price * volume.iloc[-1]
        liq_score, liq_reason = score_liquidity(liquidity, tier)
        score += liq_score
        if liq_score != 0:
            reasons.append(liq_reason)

        # 🧭 دمج كشف Wyckoff (Spring / Test / SOS / LPS / Upthrust / SOW)
        wyckoff = detect_wyckoff(df, symbol)
        wyckoff_phase = None
        if wyckoff:
            score += wyckoff["score"]
            reasons.extend(wyckoff["reasons"])
            wyckoff_phase = wyckoff["phase"]

        # 🧲 VWAP (20 شمعة): متوسط السعر المرجح بالحجم — مين كسبان، المشتري ولا البائع
        vwap_last = None
        if len(df) >= 22:
            tp = (high + low + close) / 3
            vroll = volume.rolling(20).sum().replace(0, np.nan)
            vwap = (tp * volume).rolling(20).sum() / vroll
            v_last = vwap.iloc[-1]
            if not pd.isna(v_last):
                vwap_last = float(v_last)
                above = price > v_last
                cross_up = (not pd.isna(vwap.iloc[-2])) and close.iloc[-2] <= vwap.iloc[-2] and above
                if cross_up:
                    score += 2
                    reasons.append(f"⚡ السعر قطع فوق VWAP ({v_last:.2f})")
                elif above:
                    score += 1
                    reasons.append(f"🧲 السعر فوق VWAP ({v_last:.2f}) — المشتري كسبان")
                else:
                    score -= 1
                    reasons.append(f"🧲 السعر تحت VWAP ({v_last:.2f}) — البائع كسبان")

        # 📈 OBV: الحجم التراكمي — هل الحجم بيأكد حركة السعر ولا ضدها
        obv_rising = None
        if len(close) >= 15:
            obv = (np.sign(close.diff().fillna(0)) * volume).cumsum()
            obv_rising = bool(obv.iloc[-5:].mean() > obv.iloc[-10:-5].mean())
            price_chg5 = close.iloc[-1] - close.iloc[-5]
            if obv_rising and price_chg5 >= 0:
                score += 2
                reasons.append("📈 OBV صاعد — الحجم بيأكد الصعود")
            elif obv_rising:
                score += 1
                reasons.append("🔎 OBV صاعد والسعر نازل — تراكم محتمل (دايفرجنس)")
            elif price_chg5 <= 0:
                score -= 2
                reasons.append("📉 OBV هابط — الحجم بيأكد الهبوط")
            else:
                score -= 1
                reasons.append("⚠️ السعر صاعد وOBV هابط — صعود بدون حجم")

        # 💪 القوة النسبية مقابل المؤشر على 20 شمعة
        rs_pct = None
        if idx_df is not None and len(idx_df) >= 21 and len(close) >= 21:
            try:
                stock_ret = (close.iloc[-1] / close.iloc[-21] - 1) * 100
                ic = idx_df["Close"]
                idx_ret = (ic.iloc[-1] / ic.iloc[-21] - 1) * 100
                rs_pct = float(stock_ret - idx_ret)
                if rs_pct >= 3:
                    score += 2
                    reasons.append(f"💪 أقوى من المؤشر ({rs_pct:+.1f}% في 20 شمعة)")
                elif rs_pct <= -3:
                    score -= 1
                    reasons.append(f"🪫 أضعف من المؤشر ({rs_pct:+.1f}% في 20 شمعة)")
            except Exception:
                rs_pct = None

        price_change = ((close.iloc[-1] - close.iloc[-2]) / close.iloc[-2]) * 100
        conditions_met = sum([
            accum_signal,
            squeeze,
            breakout,
            rvol > 1.2,
            rsi_delta > 4,
        ])
        conditions_met_bear = sum([
            dist_signal,
            squeeze,
            breakdown,
            rvol > 1.2,
            rsi_delta < -4,
        ])
        min_liq_floor = LIQUIDITY_TIERS.get(tier, LIQUIDITY_TIERS["mid"])["weak_threshold"]
        core_pump = conditions_met >= 2 and rsi > 30 and liquidity > min_liq_floor
        core_dump = conditions_met_bear >= 2 and rsi < 70 and liquidity > min_liq_floor

        if core_pump and score >= 7:
            signal_text = "🔥🔥 Pre-Pump مؤكد (شراء)"
        elif core_dump and score <= -7:
            signal_text = "🔻🔻 Pre-Dump مؤكد (بيع/شورت)"
        elif core_pump or score >= 6:
            signal_text = "🔥 إشارة صعود قوية (شراء)"
        elif core_dump or score <= -6:
            signal_text = "🔻 إشارة هبوط قوية (بيع/شورت)"
        elif score >= 4:
            signal_text = "🟢 مراقبة صعود جيدة"
        elif score <= -4:
            signal_text = "🟠 مراقبة هبوط"
        elif score >= 2:
            signal_text = "🟡 مراقبة صعود خفيفة"
        elif score <= -2:
            signal_text = "🟤 مراقبة هبوط خفيفة"
        else:
            signal_text = "⚪ ضعيف / بدون اتجاه واضح"

        if score >= 2:
            direction = "bullish"
        elif score <= -2:
            direction = "bearish"
        else:
            direction = "neutral"

        return {
            "signal":        signal_text,
            "direction":     direction,   # "bullish" (فرصة شراء) | "bearish" (فرصة بيع/شورت) | "neutral"
            "score":         score,
            "price":         round(price, 2),
            "price_change":  round(price_change, 2),
            "rsi":           round(rsi, 1),
            "rvol":          round(rvol, 2),
            "bb_squeeze":    squeeze,
            "breakout":      breakout,
            "breakdown":     breakdown,
            "accum":         accum_signal,
            "dist":          dist_signal,
            "core_pump":     core_pump,
            "core_dump":     core_dump,
            "reasons":       reasons,
            "wyckoff":       wyckoff,
            "wyckoff_phase": wyckoff_phase,
            "vol_breakout":  bool(breakout and rvol >= 1.5),
            "vwap":          round(vwap_last, 2) if vwap_last else None,
            "obv_rising":    obv_rising,
            "rs_pct":        round(rs_pct, 1) if rs_pct is not None else None,
        }
    except Exception as e:
        return {"signal": "ERROR", "direction": "neutral", "score": 0, "price": 0, "price_change": 0,
                "rsi": 0, "rvol": 0, "bb_squeeze": False, "breakout": False, "breakdown": False,
                "accum": False, "dist": False, "core_pump": False, "core_dump": False,
                "reasons": [str(e)], "wyckoff": None, "wyckoff_phase": None,
                "vol_breakout": False, "vwap": None, "obv_rising": None, "rs_pct": None}


def detect_wyckoff(df: pd.DataFrame, symbol: str = "", range_window: int = 40) -> Optional[dict]:
    """
    كشف مبسّط لأنماط منهجية Wyckoff اعتماداً على السعر والحجم فقط (بدون AI):
    - Trading Range (TR): نطاق التذبذب المرجعي قبل آخر 5 شمعات
    - 🟣 Spring: كسر وهمي تحت الدعم ثم ارتداد سريع فوقه (تراكم — Phase C)
    - 🔎 Test: إعادة اختبار قاع سابق بحجم أقل دون كسره (تراكم — Phase C)
    - ✅ SOS (Sign of Strength): اختراق قوي فوق النطاق بحجم مرتفع وإغلاق قوي (تراكم — Phase D)
    - 📍 LPS (Last Point of Support): ارتداد هادئ يحافظ فوق نقطة الاختراق (تراكم — Phase D)
    - 🟠 Upthrust: كسر وهمي فوق المقاومة ثم ارتداد هابط (توزيع — Phase C)
    - ❌ SOW (Sign of Weakness): كسر هابط قوي تحت النطاق بحجم مرتفع (توزيع — Phase D)
    ملاحظة: هذا كشف تقريبي (heuristic) مبني على آخر 5 شموع مقابل نطاق مرجعي، وليس تحليل Wyckoff دقيق بالكامل.
    """
    if len(df) < range_window + 10:
        return None
    try:
        close  = df["Close"]
        high   = df["High"]
        low    = df["Low"]
        volume = df["Volume"]

        ref_window = df.iloc[-(range_window + 5):-5]
        if ref_window.empty:
            return None
        range_high = ref_window["High"].max()
        range_low  = ref_window["Low"].min()
        range_mid  = (range_high + range_low) / 2
        avg_vol    = volume.iloc[-range_window:].mean()
        if avg_vol <= 0:
            return None

        recent          = df.iloc[-5:]
        recent_low_idx  = recent["Low"].idxmin()
        recent_low      = recent["Low"].min()
        recent_high     = recent["High"].max()
        rvol_last       = volume.iloc[-1] / avg_vol
        spread          = high.iloc[-1] - low.iloc[-1]
        close_near_high = ((close.iloc[-1] - low.iloc[-1]) / spread > 0.7) if spread > 0 else False
        close_near_low  = ((high.iloc[-1] - close.iloc[-1]) / spread > 0.7) if spread > 0 else False

        score   = 0
        reasons = []
        phase   = None
        flags   = {"spring": False, "test": False, "sos": False, "lps": False,
                   "upthrust": False, "sow": False}

        # 🟣 Spring: أدنى سعر في آخر 5 شموع كسر قاع النطاق المرجعي ثم أغلق فوقه
        if recent_low < range_low * 0.995 and close.iloc[-1] > range_low:
            flags["spring"] = True
            vol_at_low = volume.loc[recent_low_idx]
            vol_note   = "بحجم منخفض (إشارة إيجابية)" if vol_at_low < avg_vol else "بحجم مرتفع (يحتاج تأكيد)"
            score += 5
            reasons.append(f"🟣 Spring محتمل: كسر الدعم `{range_low:.2f}` ثم ارتداد {vol_note}")
            phase = "🔵 تراكم — Phase C (Spring)"

        # 🟠 Upthrust: أعلى سعر في آخر 5 شموع كسر قمة النطاق المرجعي ثم أغلق تحتها
        if recent_high > range_high * 1.005 and close.iloc[-1] < range_high:
            flags["upthrust"] = True
            score -= 5
            reasons.append(f"🟠 Upthrust محتمل: كسر المقاومة `{range_high:.2f}` ثم ارتداد هابط — تحذير توزيع")
            phase = "🟠 توزيع — Phase C (Upthrust)"

        # ✅ SOS: اختراق قوي فوق النطاق بحجم مرتفع وإغلاق قريب من قمة الشمعة
        if close.iloc[-1] > range_high and rvol_last > 1.5 and close_near_high:
            flags["sos"] = True
            score += 4
            reasons.append(f"✅ Sign of Strength (SOS): اختراق `{range_high:.2f}` بحجم ×{rvol_last:.1f} وإغلاق قوي")
            phase = "🟢 تراكم — Phase D/E (SOS)"

        # ❌ SOW: كسر هابط قوي تحت النطاق بحجم مرتفع وإغلاق قريب من قاع الشمعة
        if close.iloc[-1] < range_low and rvol_last > 1.5 and close_near_low:
            flags["sow"] = True
            score -= 4
            reasons.append(f"❌ Sign of Weakness (SOW): كسر `{range_low:.2f}` بحجم ×{rvol_last:.1f} وإغلاق ضعيف")
            phase = "🔴 توزيع — Phase D/E (SOW)"

        # 📍 LPS: ارتداد هادئ يحافظ فوق نقطة الاختراق بحجم منخفض (بدون SOS جديد)
        if not flags["sos"] and close.iloc[-1] > range_high and rvol_last < 1.0 and close.iloc[-2] >= range_high:
            flags["lps"] = True
            score += 2
            reasons.append(f"📍 Last Point of Support (LPS): ارتداد فوق `{range_high:.2f}` بحجم هادئ")
            if phase is None:
                phase = "🔵 تراكم — Phase D (LPS)"

        # 🔎 Test: إعادة اختبار قاع قريب من الدعم بحجم منخفض دون كسره (بدون Spring جديد)
        if not flags["spring"] and (range_low * 0.99) <= recent_low <= (range_low * 1.01) and rvol_last < 0.8:
            flags["test"] = True
            score += 2
            reasons.append(f"🔎 Test محتمل: إعادة اختبار الدعم `{range_low:.2f}` بحجم منخفض")
            if phase is None:
                phase = "🔵 تراكم — Phase C (Test)"

        if phase is None:
            phase = ("⚪ داخل النطاق — أقرب لجهة التراكم" if close.iloc[-1] > range_mid
                      else "⚪ داخل النطاق — أقرب لجهة التوزيع")

        return {
            "phase": phase, "score": score, "reasons": reasons,
            "range_high": round(float(range_high), 2), "range_low": round(float(range_low), 2),
            **flags,
        }
    except Exception as e:
        logger.error(f"detect_wyckoff error {symbol}: {e}")
        return None


def format_recommendation_report(symbol: str, name: str, ind: dict, key_levels: dict, rec: dict) -> str:
    price      = ind["price"]
    change     = ind["change"]
    change_pct = ind["change_pct"]
    arrow      = "🔺" if change >= 0 else "🔻"
    sign       = "+" if change >= 0 else ""
    last_date  = ind.get("last_date", "—")
    pivots = key_levels["pivots"]
    sups   = key_levels["supports"]
    ress   = key_levels["resistances"]
    rsi = ind.get("rsi", 50)
    if rsi < 30:   rsi_desc = "تشبع بيعي 🟢"
    elif rsi > 70: rsi_desc = "تشبع شرائي 🔴"
    elif rsi < 50: rsi_desc = "يميل للصعود"
    else:          rsi_desc = "يميل للهبوط"
    macd      = ind.get("macd", 0)
    macd_hist = ind.get("macd_hist", 0)
    macd_sig = ind.get("macd_signal", 0)
    if macd > macd_sig and macd > 0:   macd_desc = "فوق خط الإشارة وفوق الصفر 🟢"
    elif macd > macd_sig:              macd_desc = "فوق خط الإشارة (تحسن) ↗️"
    elif macd < 0:                     macd_desc = "تحت خط الإشارة وتحت الصفر 🔴"
    else:                              macd_desc = "تحت خط الإشارة ↘️"
    sma20  = ind.get("sma_20", 0)
    sma50  = ind.get("sma_50", 0)
    sma200 = ind.get("sma_200", 0)
    sma20_desc  = "فوقه ✅" if price > sma20  else "تحته ❌"
    sma50_desc  = "فوقه ✅" if price > sma50  else "تحته ❌"
    sma200_desc = "فوقه ✅" if price > sma200 else "تحته ❌"
    direction = rec.get("direction", "long")
    if direction == "short":
        entry_label  = "📥 *دخول بيع (شورت):*"
        t1_label     = "🎯 *هدف 1 (تغطية):*"
        t2_label     = "🎯 *هدف 2 (تغطية):*"
        sl_label     = "🛑 *وقف خسارة (شراء اضطراري):*"
        trade_note   = "🔻 _صفقة بيع على المكشوف — الربح مع هبوط السعر، الخسارة مع صعوده فوق الوقف_"
    elif direction == "long":
        entry_label  = "📥 *دخول شراء:*"
        t1_label     = "🎯 *هدف 1:*"
        t2_label     = "🎯 *هدف 2:*"
        sl_label     = "🛑 *وقف خسارة:*"
        trade_note   = "🟢 _صفقة شراء عادية — الربح مع صعود السعر_"
    else:
        entry_label  = "📥 *مرجعي (بدون صفقة موصى بها):*"
        t1_label     = "🎯 *هدف مرجعي 1:*"
        t2_label     = "🎯 *هدف مرجعي 2:*"
        sl_label     = "🛑 *وقف مرجعي:*"
        trade_note   = "⚪ _لا توجد إشارة واضحة كفاية للشراء أو البيع الآن — انتظر تأكيدًا_"

    report = f"""
📌 *{name}*
🏷️ `{symbol.replace('.CA','')}` | 📅 {last_date}
💰 *السعر:* `{price:.2f} جنيه`  {arrow} `{sign}{change_pct:.1f}%`

{'─'*34}
{rec['rec_emoji']} *التوصية: {rec['rec_type']}*
{'─'*34}
{trade_note}
{entry_label}       `{rec['entry']:.2f}` جنيه
{t1_label}      `{rec['target1']:.2f}` جنيه  _({'+' if direction!='short' else '-'}{rec['t1_pct']:.1f}%)_
{t2_label}      `{rec['target2']:.2f}` جنيه  _({'+' if direction!='short' else '-'}{rec['t2_pct']:.1f}%)_
{sl_label}  `{rec['stop_loss']:.2f}` جنيه  _({'-' if direction!='short' else '+'}{rec['sl_pct']:.1f}%)_
📐 *RR:*  هدف1 `1:{rec['rr1']:.1f}`  |  هدف2 `1:{rec['rr2']:.1f}`

{'─'*34}
🏗️ *الدعوم والمقاومات*
{'─'*34}
📊 *Pivot Points:*
`PP={pivots['PP']:.2f}`
`R1={pivots['R1']:.2f}`  `R2={pivots['R2']:.2f}`  `R3={pivots['R3']:.2f}`
`S1={pivots['S1']:.2f}`  `S2={pivots['S2']:.2f}`  `S3={pivots['S3']:.2f}`


🔴 *مقاومات:*
"""
    for r in ress[:3]:
        dist = (r["value"] - price) / price * 100
        report += f"  `{r['value']:.2f}` _(+{dist:.1f}%)_\n"
    report += "\n🟢 *دعوم:*\n"
    for s in sups[:3]:
        dist = (price - s["value"]) / price * 100
        report += f"  `{s['value']:.2f}` _(-{dist:.1f}%)_\n"
    report += f"""
{'─'*34}
📊 *قيم المؤشرات*
{'─'*34}
• RSI `{ind.get('rsi',0):.0f}` — {rsi_desc}
• MACD `{ind.get('macd',0):.3f}` — {macd_desc}
• SMA20 `{sma20:.2f}` — {sma20_desc}
• SMA50 `{sma50:.2f}` — {sma50_desc}
• SMA200 `{sma200:.2f}` — {sma200_desc}

{'─'*34}
🔢 *النقاط الإجمالية: {rec['score']:+d}*
{'─'*34}
"""
    for reason in rec["reasons"]:
        report += f"  {reason}\n"
    report += "\n⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
    return report.strip()


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    keyboard = [
        [InlineKeyboardButton("📊 توصية سهم معين",  callback_data="rec_one")],
        [InlineKeyboardButton("🔍 مسح كل الأسهم",   callback_data="scan_all")],
        [InlineKeyboardButton("🟢 أفضل فرص الشراء", callback_data="best_buy")],
        [InlineKeyboardButton("🔴 أفضل فرص البيع (شورت)", callback_data="best_short")],
        [InlineKeyboardButton("🔥 مرشحات Pump",      callback_data="pump_scan")],
        [InlineKeyboardButton("📊 مؤشرات EGX30/70",  callback_data="egx_indices")],
        [InlineKeyboardButton("🔄 تحديث البيانات",  callback_data="refresh")],
        [InlineKeyboardButton("📋 قائمة الأسهم",    callback_data="list_stocks")],
    ]
    text = """
🇪🇬 *بوت توصيات البورصة المصرية*

كل توصية بتشمل:
• 📥 سعر الدخول (شراء أو بيع على المكشوف/شورت)
• 🎯 هدف ربح 1 و 2
• 🛑 وقف الخسارة
• 📐 نسبة المخاطرة/العائد
• 🏗️ الدعوم والمقاومات (Pivot Points)

📌 البوت بيدعم توصيات الشراء (Long) والبيع على المكشوف (Short Selling) مع تحليل AI مخصص لكل اتجاه.

ابعت رمز السهم مباشرة أو اختار من القائمة:
"""
    await update.message.reply_text(text, parse_mode="Markdown", reply_markup=InlineKeyboardMarkup(keyboard))


async def refresh_data(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return
    if context.args:
        raw    = context.args[0].upper().strip()
        symbol = raw if raw.endswith(".CA") else raw + ".CA"
        name   = EGYPTIAN_STOCKS.get(symbol, raw)
        wait   = await msg.reply_text(f"🔄 جاري تحديث بيانات {name}...")
        df = await asyncio.to_thread(fetch_data, symbol, period="1y")
        if df is None:
            await wait.edit_text(f"❌ تعذّر تحديث بيانات {symbol}")
            return
        last  = pd.Timestamp(df.index[-1]).strftime("%Y-%m-%d")
        price = df["Close"].iloc[-1]
        await wait.edit_text(
            f"✅ *تم تحديث {name}*\n"
            f"📅 آخر بيانات: `{last}`\n"
            f"💰 آخر سعر: `{price:.2f} جنيه`\n\n"
            f"الآن ابعت `/rec {raw}` للتحليل الكامل",
            parse_mode="Markdown"
        )
    else:
        total = len(EGYPTIAN_STOCKS)
        wait = await msg.reply_text(
            f"🔄 *جاري تحديث كل الأسهم...*\n"
            f"📋 عدد الأسهم: `{total}`\n"
            f"⏳ قد يستغرق 3-5 دقائق، انتظر...",
            parse_mode="Markdown"
        )
        ok, fail, last_date = 0, 0, "—"
        failed_list = []
        symbols = list(EGYPTIAN_STOCKS.items())
        for i, (symbol, name) in enumerate(symbols, 1):
            try:
                df = await asyncio.to_thread(fetch_data, symbol, period="6mo")
                if df is not None:
                    ok += 1
                    last_date = pd.Timestamp(df.index[-1]).strftime("%Y-%m-%d")
                else:
                    fail += 1
                    failed_list.append(symbol.replace(".CA", ""))
            except Exception as e:
                fail += 1
                failed_list.append(symbol.replace(".CA", ""))
                logger.error(f"refresh {symbol}: {e}")
            if i % 20 == 0 or i == total:
                pct = int(i / total * 100)
                bar = "█" * (pct // 10) + "░" * (10 - pct // 10)
                try:
                    await wait.edit_text(
                        f"🔄 *جاري تحديث كل الأسهم...*\n"
                        f"`{bar}` {pct}%\n"
                        f"✅ متاح: `{ok}` | ❌ فشل: `{fail}` | الإجمالي: `{i}/{total}`",
                        parse_mode="Markdown"
                    )
                except Exception:
                    pass
            await asyncio.sleep(0.3)
        fail_text = ""
        if failed_list:
            fail_text = f"\n\n❌ *أسهم لم تُجلب ({len(failed_list)}):*\n"
            fail_text += " · ".join(failed_list[:20])
            if len(failed_list) > 20:
                fail_text += f" _و{len(failed_list)-20} أخرى_"
        await wait.edit_text(
            f"✅ *اكتمل تحديث كل الأسهم!*\n\n"
            f"📋 الإجمالي: `{total}` سهم\n"
            f"✅ تم جلبها: `{ok}`\n"
            f"❌ فشل: `{fail}`\n"
            f"📅 آخر يوم تداول: `{last_date}`"
            f"{fail_text}",
            parse_mode="Markdown"
        )


async def recommend_stock(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return
    if context.args:
        raw = context.args[0].upper().strip()
    else:
        await msg.reply_text("❗ استخدم: `/rec COMI`", parse_mode="Markdown")
        return
    symbol = raw if raw.endswith(".CA") or raw.startswith("^") else raw + ".CA"
    name   = EGYPTIAN_STOCKS.get(symbol, raw)
    wait = await msg.reply_text(f"⏳ جاري تحليل {name} وحساب التوصية...")
    await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)
    df = await asyncio.to_thread(fetch_data, symbol)
    if df is None:
        await wait.edit_text(
            f"❌ *لا توجد بيانات كافية لـ {raw}*\n\n"
            f"🔧 *الحلول:*\n"
            f"1️⃣ جرب لاحقاً — قد تكون الخدمة مشغولة\n"
            f"2️⃣ تحقق من رمز السهم: `{raw}` صحيح؟\n"
            f"3️⃣ استخدم /list لقائمة الأسهم المتاحة\n"
            f"4️⃣ السهم قد لا يتداول اليوم (عطلة رسمية)\n\n"
            f"_المصادر: yfinance → Stooq → Investing_",
            parse_mode="Markdown",
        )
        return
    try:
        ind        = calculate_indicators(df)
        key_levels = find_key_levels(df)
        rec        = generate_recommendation(df, ind, key_levels, symbol=symbol)
        report     = format_recommendation_report(symbol, name, ind, key_levels, rec)
        ai_text   = await ai_analysis(name, ind, key_levels, rec, df)
        ai_label  = "🤖 *تحليل AI:*"
        report += f"\n\n{ai_label}\n_{ai_text}_"
        await wait.edit_text(report, parse_mode="Markdown")
    except Exception as e:
        logger.error(f"خطأ في {symbol}: {e}")
        await wait.edit_text(f"❌ خطأ أثناء تحليل {symbol}: {str(e)}")


def analyze_tf(df: pd.DataFrame, mode: str = "daily", symbol: str = "") -> dict:
    close  = df["Close"]
    high   = df["High"]
    volume = df["Volume"]
    price  = close.iloc[-1]
    score  = 0
    reasons = []
    tier   = get_stock_tier(symbol) if symbol else "mid"

    ema20 = close.ewm(span=20).mean()
    ema50 = close.ewm(span=50).mean()
    if price > ema20.iloc[-1]:
        score += 2
        reasons.append("فوق EMA20")
    if ema20.iloc[-1] > ema50.iloc[-1]:
        score += 2
        reasons.append("EMA20 > EMA50")

    delta = close.diff()
    gain  = delta.clip(lower=0).rolling(14).mean()
    loss  = (-delta.clip(upper=0)).rolling(14).mean()
    rs    = gain / loss.replace(0, np.nan)
    rsi   = (100 - (100 / (1 + rs))).iloc[-1]
    if mode == "daily":
        if 50 <= rsi <= 70:
            score += 2
            reasons.append(f"RSI {rsi:.1f}")
    else:
        if 55 <= rsi <= 80:
            score += 2
            reasons.append(f"RSI {rsi:.1f}")

    avg_vol = volume.tail(20).mean()
    rvol    = volume.iloc[-1] / avg_vol if avg_vol > 0 else 0
    if mode == "daily":
        if rvol > 1.5:
            score += 2
            reasons.append(f"RVOL {rvol:.2f}")
    else:
        if rvol > 2:
            score += 4
            reasons.append(f"RVOL {rvol:.2f}")

    high20 = high.tail(20).max()
    if price >= high20:
        if mode == "daily":
            score += 2
            reasons.append("Breakout Daily")
        else:
            score += 4
            reasons.append("Breakout 15m")

    if volume.iloc[-1] > avg_vol * 2:
        score += 3
        reasons.append("Volume Spike")

    liquidity = price * volume.iloc[-1]
    liq_score, liq_reason = score_liquidity(liquidity, tier)
    score += max(liq_score, 0)
    if liq_score > 0:
        reasons.append(liq_reason)

    if mode == "daily":
        signal = "🟢 Daily قوي" if score >= 10 else ("🟡 Daily متوسط" if score >= 6 else "⚪ ضعيف")
    else:
        if score >= 12:
            signal = "🔥 15m قوي جداً"
        elif score >= 8:
            signal = "🟢 15m قوي"
        elif score >= 5:
            signal = "🟡 15m متوسط"
        else:
            signal = "⚪ ضعيف"

    return {"score": score, "rsi": round(rsi, 1), "rvol": round(rvol, 2),
            "signal": signal, "reasons": reasons, "price": round(price, 2)}


async def scan_all(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return

    if context.args:
        raw    = context.args[0].upper().strip()
        symbol = raw if raw.endswith(".CA") else raw + ".CA"
        name   = EGYPTIAN_STOCKS.get(symbol, raw)

        wait = await msg.reply_text(
            f"📊 جاري تحليل *{name}*...",
            parse_mode="Markdown"
        )
        await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)
        df = await asyncio.to_thread(fetch_data, symbol)
        if df is None:
            await wait.edit_text(f"❌ لا توجد بيانات كافية لـ `{raw}`", parse_mode="Markdown")
            return

        d = analyze_tf(df, "daily", symbol=symbol)
        report  = f"📊 *تحليل يومي — {name}*\n"
        report += f"🏷️ `{raw}` | 💰 السعر: `{d['price']:.2f}`\n\n"
        report += f"📈 نقاط: `{d['score']}` → {d['signal']}\n"
        report += f"RSI: `{d['rsi']}` | RVOL: `{d['rvol']}x`\n\n"
        report += "💡 *الأسباب:*\n"
        for r in d["reasons"][:6]:
            report += f"  • {r}\n"
        report += f"\n_للتوصية الكاملة: /rec {raw}_\n"
        report += "⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
        await wait.edit_text(report, parse_mode="Markdown")
        return

    wait = await msg.reply_text("🔍 جاري مسح كل الأسهم بالتحليل الكامل...\n⏳ انتظر دقيقتين...")
    await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)
    results = []
    errors  = []
    for symbol, name in EGYPTIAN_STOCKS.items():
        try:
            df = await asyncio.to_thread(fetch_data, symbol)
            if df is None:
                errors.append(symbol.replace(".CA", ""))
                continue
            ind        = calculate_indicators(df)
            key_levels = find_key_levels(df)
            rec        = generate_recommendation(df, ind, key_levels, symbol=symbol)
            results.append({
                "symbol": symbol, "name": name,
                "price": ind["price"], "change": ind["change_pct"],
                "rsi": ind.get("rsi", 0), "last_date": ind.get("last_date", "—"),
                "rec_type": rec["rec_type"], "rec_emoji": rec["rec_emoji"],
                "score": rec["score"], "entry": rec["entry"],
                "target1": rec["target1"], "target2": rec["target2"],
                "stop_loss": rec["stop_loss"], "rr1": rec["rr1"], "rr2": rec["rr2"],
                "t1_pct": rec["t1_pct"], "sl_pct": rec["sl_pct"],
                "reasons": rec["reasons"],
                "near_sup": key_levels["nearest_support"],
                "near_res": key_levels["nearest_resistance"],
                "ind": ind, "key_levels": key_levels, "rec": rec,
            })
        except Exception as e:
            logger.error(f"خطأ {symbol}: {e}")
            errors.append(symbol.replace(".CA", ""))
        await asyncio.sleep(0.5)
    if not results:
        await wait.edit_text("❌ لم أستطع جلب البيانات. حاول لاحقاً.")
        return
    results.sort(key=lambda x: x["score"], reverse=True)
    strong_buy = [r for r in results if r["score"] >= 4]
    buy        = [r for r in results if 2 <= r["score"] < 4]
    wait_list  = [r for r in results if -1 <= r["score"] <= 1]
    sell       = [r for r in results if r["score"] <= -2]
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    summary  = f"📊 *مسح البورصة المصرية — {now}*\n"
    summary += f"✅ تم تحليل `{len(results)}` سهم\n\n"
    summary += f"🟢🟢 شراء قوي: `{len(strong_buy)}` سهم\n"
    summary += f"🟢 شراء:       `{len(buy)}` سهم\n"
    summary += f"⚪ انتظار:     `{len(wait_list)}` سهم\n"
    summary += f"🔴 بيع/تحذير: `{len(sell)}` سهم\n"
    if errors:
        summary += f"\n⚠️ تعذّر جلب: `{'، '.join(errors[:5])}`"
    summary += "\n\n_التفاصيل في الرسائل التالية 👇_"
    await wait.edit_text(summary, parse_mode="Markdown")
    buy_stocks = strong_buy + buy
    if buy_stocks:
        await msg.reply_text("🟢 *توصيات الشراء:*", parse_mode="Markdown")
        for r in buy_stocks:
            arrow = "🔺" if r["change"] >= 0 else "🔻"
            text = (
                f"{r['rec_emoji']} *{r['name'][:28]}*\n"
                f"🏷️ `{r['symbol'].replace('.CA','')}` | {arrow}{r['change']:.1f}%\n"
                f"📥 شراء:  `{r['entry']:.2f}`\n"
                f"🎯 هدف:   `{r['target1']:.2f}` _(+{r['t1_pct']:.1f}%)_\n"
                f"🛑 وقف:   `{r['stop_loss']:.2f}` _(-{r['sl_pct']:.1f}%)_\n"
                f"🔢 نقاط:  `{r['score']:+d}` | RR: `1:{r['rr1']:.1f}`"
            )
            await msg.reply_text(text, parse_mode="Markdown")
            await asyncio.sleep(0.3)
    if sell:
        await msg.reply_text("🔴 *توصيات بيع (شورت):*", parse_mode="Markdown")
        for r in sell:
            arrow = "🔺" if r["change"] >= 0 else "🔻"
            rec_r = r["rec"]
            text = (
                f"{r['rec_emoji']} *{r['name'][:28]}*\n"
                f"🏷️ `{r['symbol'].replace('.CA','')}` | {arrow}{r['change']:.1f}%\n"
                f"📥 دخول شورت: `{rec_r['entry']:.2f}`\n"
                f"🎯 هدف (تغطية): `{rec_r['target1']:.2f}` _(-{rec_r['t1_pct']:.1f}%)_\n"
                f"🛑 وقف: `{rec_r['stop_loss']:.2f}` _(+{rec_r['sl_pct']:.1f}%)_\n"
                f"🔢 نقاط: `{r['score']:+d}` | RR: `1:{rec_r['rr1']:.1f}`"
            )
            await msg.reply_text(text, parse_mode="Markdown")
            await asyncio.sleep(0.3)
    await msg.reply_text("✅ _انتهى المسح_", parse_mode="Markdown")


async def best_buy(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return
    wait = await msg.reply_text("🔍 جاري البحث عن أفضل فرص الشراء...")
    await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)
    results = []
    for symbol, name in EGYPTIAN_STOCKS.items():
        try:
            df = await asyncio.to_thread(fetch_data, symbol)
            if df is None:
                continue
            ind        = calculate_indicators(df)
            key_levels = find_key_levels(df)
            rec        = generate_recommendation(df, ind, key_levels, symbol=symbol)
            if rec["score"] >= 2 and rec["rr1"] >= 1.5:
                results.append({
                    "symbol": symbol, "name": name,
                    "price": ind["price"], "change": ind["change_pct"],
                    "rsi": ind.get("rsi", 0), **rec
                })
        except Exception as e:
            logger.error(f"خطأ {symbol}: {e}")
        await asyncio.sleep(0.5)
    if not results:
        await wait.edit_text("😔 لا توجد فرص شراء قوية بنسبة مخاطرة/عائد مناسبة الآن.")
        return
    results.sort(key=lambda x: (x["score"], x["rr1"]), reverse=True)
    text  = "🟢 *أفضل فرص الشراء — البورصة المصرية*\n"
    text += f"📅 {datetime.now().strftime('%Y-%m-%d')}\n\n"
    for i, r in enumerate(results[:8], 1):
        arrow = "🔺" if r["change"] >= 0 else "🔻"
        text += f"*{i}. {r['name'][:25]}* (`{r['symbol'].replace('.CA','')}`)\n"
        text += f"💰 السعر: `{r['price']:.2f}` | {arrow}{r['change']:.1f}% | RSI: `{r['rsi']:.0f}`\n"
        text += f"📥 دخول: `{r['entry']:.2f}` | 🎯 هدف1: `{r['target1']:.2f}` (+{r['t1_pct']:.1f}%)\n"
        text += f"🛑 وقف: `{r['stop_loss']:.2f}` | 📐 RR: `1:{r['rr1']:.1f}`\n\n"
    text += "_للتوصية الكاملة: /rec + رمز السهم_\n"
    text += "⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
    await wait.edit_text(text, parse_mode="Markdown")


async def best_short(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return
    wait = await msg.reply_text("🔍 جاري البحث عن أفضل فرص البيع (شورت)...")
    await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)
    results = []
    for symbol, name in EGYPTIAN_STOCKS.items():
        try:
            df = await asyncio.to_thread(fetch_data, symbol)
            if df is None:
                continue
            ind        = calculate_indicators(df)
            key_levels = find_key_levels(df)
            rec        = generate_recommendation(df, ind, key_levels, symbol=symbol)
            if rec["direction"] == "short" and rec["rr1"] >= 1.5:
                results.append({
                    "symbol": symbol, "name": name,
                    "price": ind["price"], "change": ind["change_pct"],
                    "rsi": ind.get("rsi", 0), **rec
                })
        except Exception as e:
            logger.error(f"خطأ {symbol}: {e}")
        await asyncio.sleep(0.5)
    if not results:
        await wait.edit_text("😔 لا توجد فرص بيع (شورت) قوية بنسبة مخاطرة/عائد مناسبة الآن.")
        return
    results.sort(key=lambda x: (-x["score"], x["rr1"]), reverse=True)
    text  = "🔴 *أفضل فرص البيع (شورت) — البورصة المصرية*\n"
    text += f"📅 {datetime.now().strftime('%Y-%m-%d')}\n\n"
    for i, r in enumerate(results[:8], 1):
        arrow = "🔺" if r["change"] >= 0 else "🔻"
        text += f"*{i}. {r['name'][:25]}* (`{r['symbol'].replace('.CA','')}`)\n"
        text += f"💰 السعر: `{r['price']:.2f}` | {arrow}{r['change']:.1f}% | RSI: `{r['rsi']:.0f}`\n"
        text += f"📥 دخول شورت: `{r['entry']:.2f}` | 🎯 هدف: `{r['target1']:.2f}` (-{r['t1_pct']:.1f}%)\n"
        text += f"🛑 وقف: `{r['stop_loss']:.2f}` | 📐 RR: `1:{r['rr1']:.1f}`\n\n"
    text += "_للتوصية الكاملة: /rec + رمز السهم_\n"
    text += "⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
    await wait.edit_text(text, parse_mode="Markdown")


PUMP_AI_SYSTEM = """أنت خبير متخصص بشكل حصري في كشف وتحليل حركات الزخم الحاد في أسواق الأسهم: البامب (Pump — صعود حاد، فرصة شراء) والدامب (Dump — هبوط حاد، فرصة بيع على المكشوف/شورت).

مهمتك الأساسية:
- تشخيص البامب أو الدامب بدقة من خلال أنماط السعر والحجم، واستخدام الاتجاه المرصود آليًا في البيانات المرفقة كنقطة انطلاق (تحقق منه بالأرقام، لا تفترض صحته تلقائيًا)
- التمييز بين الحركة الحقيقية والفخ (Fakeout/Bull Trap للبامب، أو Bear Trap للدامب)
- تحديد مرحلة الحركة (تراكم/توزيع / انطلاق / ذروة / استنفاد)
- تقدير كمي لاحتمالية الاستمرار
- تقديم نقطة دخول وخروج مثالية تناسب اتجاه الصفقة الصحيح: شراء في حالة البامب، أو بيع على المكشوف (شورت) في حالة الدامب

أسلوبك: دقيق، مباشر، أرقام واضحة وليس كلاماً عاماً."""


def _build_pump_ai_prompt(symbol: str, prices: list, highs: list, lows: list,
                           volumes: list, timeframe: str, liquidity_tier: str = "mid",
                           avg_liquidity: float = 0.0, direction: str = "bullish",
                           trade: Optional[dict] = None) -> str:
    current = prices[-1]
    change  = ((prices[-1] - prices[0]) / prices[0]) * 100
    tier_name_map = {"large": "كبير", "mid": "متوسط", "small": "صغير"}
    tier_name = tier_name_map.get(liquidity_tier, "متوسط")
    cfg = LIQUIDITY_TIERS.get(liquidity_tier, LIQUIDITY_TIERS["mid"])

    is_bearish   = direction == "bearish"
    move_word    = "الدامب (هبوط حاد)" if is_bearish else "البامب (صعود حاد)"
    trade_side   = "بيع على المكشوف (شورت)" if is_bearish else "شراء"
    trade_block  = ""
    if trade:
        trade_block = (
            f"- إشارة اتجاه الصفقة المحسوبة آليًا: {trade_side}\n"
            f"- دخول مقترح: {trade['entry']:.2f} | هدف1: {trade['target1']:.2f} "
            f"({'−' if is_bearish else '+'}{trade['t1_pct']:.1f}%) | "
            f"هدف2: {trade['target2']:.2f} ({'−' if is_bearish else '+'}{trade['t2_pct']:.1f}%)\n"
            f"- وقف الخسارة المقترح: {trade['stop_loss']:.2f} "
            f"({'+' if is_bearish else '−'}{trade['sl_pct']:.1f}%) | RR هدف1: 1:{trade['rr1']:.1f}\n"
        )

    prompt  = f"""📊 بيانات السهم:
- الرمز: {symbol}
- الإطار: {timeframe}
- السعر الحالي: {current}
- نسبة التغيير: {change:.2f}%
- فئة السهم من حيث السيولة: {tier_name} (قارن سيولته بمتوسط فئته لا بالسوق كله)
- متوسط سيولته (سعر×حجم) آخر 25 يوم: {avg_liquidity:,.0f} جنيه
- عتبات فئة "{tier_name}": سيولة قوية > {cfg['strong_threshold']:,.0f} ج | ضعيفة < {cfg['weak_threshold']:,.0f} ج
- الاتجاه المرصود آليًا من كاشف الزخم: {"هبوطي (دامب محتمل)" if is_bearish else "صعودي (بامب محتمل)"}
{trade_block}- أسعار الإغلاق: {prices}
"""
    if highs:    prompt += f"- أعلى الأسعار: {highs}\n"
    if lows:     prompt += f"- أدنى الأسعار: {lows}\n"
    if volumes:  prompt += f"- أحجام التداول: {volumes}\n"

    if is_bearish:
        prompt += f"""
---
هذا السهم يُظهر إشارات {move_word} آليًا، وليس بامب صعودي. اعتبر أن سيناريو الفرصة هو {trade_side}.
قدم التحليل في 5 أقسام مختصرة (تيليغرام: أقل من 3500 حرف):

🔻 القسم 1: تشخيص الدامب
• هل يوجد دامب/توزيع حقيقي؟ (نعم/لا/تكوين)
• النوع: توزيع مؤسسي حقيقي / فخ هابط (Bear Trap) / بيع تجزئة ذعري
• المرحلة: 🔵تراكم قمة / 🟡انطلاق هبوطي / 🟠ذروة هبوط / 🔴استنفاد بيعي
• القوة: _/10 | الدليل الرقمي:

📊 القسم 2: الحجم والزخم
• الحجم يؤكد أم يكذب الهبوط؟
• نسبة زيادة حجم البيع: __% | تباعد (Divergence): نعم/لا
• تقييم السيولة بالنسبة لفئة السهم: كافية لتنفيذ شورت / ضعيفة (تنفيذ صعب) / قوية

🎯 القسم 3: فرصة البيع على المكشوف (Short)
• احتمالية استمرار الهبوط: ___% | احتمالية الارتداد الصاعد: ___%
• دخول شورت: ___ | TP1 (تغطية): ___ (−__%) | TP2 (تغطية): ___ (−__%)
• وقف الخسارة (فوق الدخول): ___ (+__%) | R:R: ___

🛡️ القسم 4: الدعم والمقاومة
• مقاومات (منطقة إبطال الشورت): ___ / ___ / ___
• دعوم (مناطق تغطية محتملة): ___ / ___ / ___
• المستوى الحاسم لتأكيد استمرار الهبوط: ___ | مستوى إبطال الشورت: ___

⚠️ القسم 5: إشارات الخطر
• علامات الفخ الهابط (Bear Trap)؟ | ماذا تراقب لحظة بلحظة؟ | هل ضعف السيولة يزيد صعوبة تنفيذ الشورت أو خطر الفخ؟

اكتب بالعربية بأرقام واضحة فقط.
"""
    else:
        prompt += """
---
قدم التحليل في 5 أقسام مختصرة (تيليغرام: أقل من 3500 حرف):

🚀 القسم 1: تشخيص البامب
• هل يوجد بامب؟ (نعم/لا/تكوين)
• النوع: حقيقي / فخ صاعد / مؤسسي / تجزئة FOMO
• المرحلة: 🔵تراكم / 🟡انطلاق / 🟠ذروة / 🔴توزيع
• القوة: _/10 | الدليل الرقمي:

📊 القسم 2: الحجم والزخم
• الحجم يؤكد أم يكذب البامب؟
• نسبة زيادة الحجم: __% | تباعد (Divergence): نعم/لا
• تقييم السيولة بالنسبة لفئة السهم (وليس بالنسبة للسوق كله): كافية / ضعيفة / قوية

🎯 القسم 3: فرصة الشراء
• احتمالية الاستمرار: ___% | احتمالية الانعكاس: ___%
• دخول: ___ | TP1: ___ (+__%) | TP2: ___ (+__%)
• SL: ___ (-__%) | R:R: ___

🛡️ القسم 4: الدعم والمقاومة
• مقاومات: ___ / ___ / ___
• دعوم: ___ / ___ / ___
• المستوى الحاسم للتأكيد: ___ | مستوى الفخ: ___

⚠️ القسم 5: إشارات الخطر
• علامات الفخ؟ | ماذا تراقب لحظة بلحظة؟ | هل ضعف السيولة (لو موجود) يزيد خطر الفخ؟

اكتب بالعربية بأرقام واضحة فقط.
"""
    return prompt


WYCKOFF_AI_SYSTEM = """أنت محلل متخصص حصريًا في منهجية Wyckoff لتحليل الأسهم.
تعتمد فقط على: نطاق التداول (Trading Range)، مراحل التراكم (Accumulation: Phase A/B/C/D/E)
ومراحل التوزيع (Distribution)، الأحداث المحورية (Spring, Test, Sign of Strength (SOS),
Last Point of Support (LPS), Upthrust, Upthrust After Distribution (UTAD),
Sign of Weakness (SOW))، وقانون العرض والطلب وجهد مقابل نتيجة (Effort vs Result) من خلال
العلاقة بين السعر والحجم. لا تستخدم مؤشرات كلاسيكية (RSI, MACD..) إلا كتأكيد ثانوي عابر إن لزم.
سيتم تزويدك بنتائج كشف آلي مبدئي (Spring/Upthrust/SOS/SOW إلخ) — تحقق منها بالأرقام المرفقة
بدل افتراض صحتها تلقائيًا، ووضّح إذا كانت البيانات غير كافية للجزم بمرحلة معينة.
أسلوبك: مباشر، بالأرقام، بدون حشو، ويوضح دائمًا نقطة الإبطال (Invalidation) لأي سيناريو."""


def _build_wyckoff_ai_prompt(symbol: str, name: str, df: pd.DataFrame,
                              wyckoff: Optional[dict], lookback: int = 40) -> str:
    tail    = df.iloc[-lookback:] if len(df) >= lookback else df
    closes  = [round(float(x), 2) for x in tail["Close"].tolist()]
    highs   = [round(float(x), 2) for x in tail["High"].tolist()]
    lows    = [round(float(x), 2) for x in tail["Low"].tolist()]
    volumes = [int(x) for x in tail["Volume"].tolist()]
    price   = closes[-1]

    detect_note = "لم يُكتشف حدث Wyckoff واضح آليًا في آخر 5 شموع."
    if wyckoff:
        active = [k for k in ("spring", "test", "sos", "lps", "upthrust", "sow") if wyckoff.get(k)]
        detect_note = (
            f"مرحلة مبدئية آليًا: {wyckoff['phase']}\n"
            f"نطاق التداول المرجعي: أعلى {wyckoff['range_high']} / أدنى {wyckoff['range_low']}\n"
            f"أحداث مكتشفة آليًا: {', '.join(active) if active else 'لا يوجد'}"
        )

    return f"""حلل السهم/المؤشر التالي بمنهجية Wyckoff فقط:

الاسم: {name} ({symbol})
السعر الحالي: {price}
عدد الشموع اليومية المرفقة: {len(closes)}
الإغلاق: {closes}
الأعلى: {highs}
الأدنى: {lows}
الحجم: {volumes}

📌 نتيجة كشف آلي مبدئي (تحقق منها ولا تفترض صحتها تلقائيًا):
{detect_note}

اكتب تحليل Wyckoff مختصر ومباشر (أقل من 3000 حرف) يغطي بالترتيب:

🔹 *نطاق التداول (Trading Range)*: حدوده التقريبية وهل ما زال ساريًا أم تم كسره
🔹 *المرحلة الحالية*: تراكم أم توزيع، وأي Phase (A/B/C/D/E) تقريبًا مع الدليل الرقمي
🔹 *الحدث المحوري الأخير*: Spring / Test / SOS / LPS / Upthrust / UTAD / SOW — عند أي سعر وهل الحجم يؤكده (Effort vs Result)
🔹 *جهد مقابل نتيجة*: هل حركة السعر تتناسب مع حجم التداول أم يوجد تباعد يستحق الانتباه؟
🔹 *السيناريو والدخول*: السيناريو الأرجح، نقطة الدخول المقترحة، الهدف، ونقطة الإبطال (Invalidation)

اكتب بالعربية، بدون مقدمات."""


async def pump_scan(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return

    if context.args:
        raw    = context.args[0].upper().strip()
        symbol = raw if raw.endswith(".CA") else raw + ".CA"
        name   = EGYPTIAN_STOCKS.get(symbol, raw)

        wait = await msg.reply_text(f"⏳ جاري تحليل Pump AI لـ *{name}*...", parse_mode="Markdown")
        await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)

        df = fetch_pump_data(symbol)
        if df is None:
            await wait.edit_text(f"❌ مفيش بيانات كافية لـ `{raw}`", parse_mode="Markdown")
            return

        setup = detect_strong_setup(df, symbol)
        if setup is None:
            await wait.edit_text("❌ بيانات غير كافية للتحليل (أقل من 30 شمعة)")
            return

        direction  = setup.get("direction", "neutral")
        is_bearish = direction == "bearish"
        pump_badge = (
            ("✅ Dump مؤكد (بيع/شورت)" if setup.get("core_dump") else "❌ لا يستوفي شروط الـ Dump")
            if is_bearish else
            ("✅ Pump مؤكد (شراء)" if setup.get("core_pump") else "❌ لا يستوفي شروط الـ Pump")
        )
        arrow      = "🔺" if setup.get("price_change", 0) >= 0 else "🔻"

        # نحسب توصية تداول كاملة (دخول/هدف/وقف) بنفس منطق /rec عشان تنسجم مع اتجاه الزخم
        ind        = calculate_indicators(df)
        key_levels = find_key_levels(df)
        trade      = generate_recommendation(df, ind, key_levels, symbol=symbol)

        title = "تحليل Dump (بيع/شورت)" if is_bearish else "تحليل Pump (شراء)"
        report  = f"🔥 *{title} — {name}*\n"
        report += f"🏷️ `{raw}` | 📅 {datetime.now().strftime('%Y-%m-%d %H:%M')}\n\n"
        report += f"💰 *السعر:* `{setup['price']:.2f}` جنيه {arrow} `{setup.get('price_change', 0):+.2f}%`\n"
        report += f"🎯 *الإشارة:* {setup['signal']} | 🔢 *نقاط:* `{setup['score']}`\n"
        report += f"📌 *{'Dump' if is_bearish else 'Pump'}:* {pump_badge}\n"
        if setup.get("wyckoff_phase"):
            report += f"🧭 *Wyckoff:* {setup['wyckoff_phase']}\n"
        report += f"📊 RSI: `{setup['rsi']}` | RVOL: `{setup['rvol']}×`\n\n"
        if trade["direction"] == "short":
            report += (
                f"📥 دخول شورت: `{trade['entry']:.2f}` | 🎯 هدف: `{trade['target1']:.2f}` "
                f"_(-{trade['t1_pct']:.1f}%)_ | 🛑 وقف: `{trade['stop_loss']:.2f}` "
                f"_(+{trade['sl_pct']:.1f}%)_ | RR `1:{trade['rr1']:.1f}`\n\n"
            )
        elif trade["direction"] == "long":
            report += (
                f"📥 دخول شراء: `{trade['entry']:.2f}` | 🎯 هدف: `{trade['target1']:.2f}` "
                f"_(+{trade['t1_pct']:.1f}%)_ | 🛑 وقف: `{trade['stop_loss']:.2f}` "
                f"_(-{trade['sl_pct']:.1f}%)_ | RR `1:{trade['rr1']:.1f}`\n\n"
            )
        report += "💡 *الأسباب:*\n"
        for r in setup["reasons"]:
            report += f"  • {r}\n"

        await wait.edit_text(report, parse_mode="Markdown")

        prices  = df["Close"].tolist()[-30:]
        highs   = df["High"].tolist()[-30:]
        lows    = df["Low"].tolist()[-30:]
        volumes = df["Volume"].tolist()[-30:]
        tier_for_ai    = get_stock_tier(symbol)
        avg_liq_for_ai = _avg_liquidity(df, lookback=25)
        prompt  = _build_pump_ai_prompt(
            raw, prices, highs, lows, volumes, "يومي",
            liquidity_tier=tier_for_ai, avg_liquidity=avg_liq_for_ai,
            direction=direction, trade=trade,
        )
        current  = prices[-1]
        change   = ((prices[-1] - prices[0]) / prices[0]) * 100
        ch_arrow = "🔺" if change >= 0 else "🔻"

        if groq_client:
            ai_wait = await msg.reply_text(
                "🤖 جاري تحليل AI للدامب..." if is_bearish else "🤖 جاري تحليل AI للبامب...",
                parse_mode="Markdown"
            )
            try:
                response = await asyncio.to_thread(
                    _groq_completion,
                    messages=[
                        {"role": "system", "content": PUMP_AI_SYSTEM},
                        {"role": "user",   "content": prompt},
                    ],
                    temperature=0.3,
                    max_tokens=1400,
                )
                ai_text   = _groq_text(response)
                header    = (
                    f"🤖 *AI — تحليل {'Dump' if is_bearish else 'Pump'} — {raw}*\n"
                    f"💰 السعر: `{current:.4f}` | {ch_arrow} `{change:+.2f}%`\n"
                    f"{'─'*30}\n\n"
                )
                full_text = header + ai_text + "\n\n⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
                for i in range(0, len(full_text), 4000):
                    chunk = full_text[i:i+4000]
                    if i == 0:
                        await ai_wait.edit_text(chunk, parse_mode="Markdown")
                    else:
                        await msg.reply_text(chunk, parse_mode="Markdown")
            except Exception as e:
                logger.error(f"pump AI error: {e}")
                await ai_wait.edit_text(f"❌ خطأ في تحليل AI: {str(e)[:200]}")

            wyckoff_prompt = _build_wyckoff_ai_prompt(raw, name, df, setup.get("wyckoff"), lookback=40)
            wk_wait = await msg.reply_text("🧭 جاري تحليل Wyckoff AI...", parse_mode="Markdown")
            try:
                wk_response = await asyncio.to_thread(
                    _groq_completion,
                    messages=[
                        {"role": "system", "content": WYCKOFF_AI_SYSTEM},
                        {"role": "user",   "content": wyckoff_prompt},
                    ],
                    temperature=0.3,
                    max_tokens=1400,
                )
                wk_text   = _groq_text(wk_response)
                wk_header = (
                    f"🧭 *AI — تحليل Wyckoff — {raw}*\n"
                    f"💰 السعر: `{current:.4f}` | {ch_arrow} `{change:+.2f}%`\n"
                    f"{'─'*30}\n\n"
                )
                wk_full = wk_header + wk_text + "\n\n⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
                for i in range(0, len(wk_full), 4000):
                    chunk = wk_full[i:i+4000]
                    if i == 0:
                        await wk_wait.edit_text(chunk, parse_mode="Markdown")
                    else:
                        await msg.reply_text(chunk, parse_mode="Markdown")
            except Exception as e:
                logger.error(f"wyckoff AI error: {e}")
                await wk_wait.edit_text(f"❌ خطأ في تحليل Wyckoff AI: {str(e)[:200]}")
        return

    wait = await msg.reply_text(
        "🔥 جاري مسح مرشحي الـ Pump (شراء) والـ Dump (بيع/شورت)...\n"
        "_(تراكم/توزيع صامت + ضغط BB + كسر مقاومة/دعم + زخم — بيانات يومية)_\n"
        "⏳ انتظر دقيقتين...",
        parse_mode="Markdown"
    )

    results_bull = []
    results_bear = []
    total  = len(EGYPTIAN_STOCKS)
    done   = 0
    await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)

    for symbol, name in EGYPTIAN_STOCKS.items():
        try:
            df = fetch_pump_data(symbol)
            if df is None or len(df) < 30:
                done += 1
                continue

            setup = detect_strong_setup(df, symbol)
            if setup is None or setup["signal"] == "ERROR":
                done += 1
                continue

            entry = {
                "symbol":        symbol,
                "name":          name,
                "price":         setup["price"],
                "change":        setup.get("price_change", 0),
                "signal":        setup["signal"],
                "score":         setup["score"],
                "rvol":          setup["rvol"],
                "rsi":           setup["rsi"],
                "core_pump":     setup.get("core_pump", False),
                "core_dump":     setup.get("core_dump", False),
                "reasons":       setup["reasons"],
                "wyckoff_phase": setup.get("wyckoff_phase"),
            }
            if setup["score"] >= 10:
                results_bull.append(entry)
            elif setup["score"] <= -10:
                results_bear.append(entry)
        except Exception as e:
            logger.error(f"خطأ pump {symbol}: {e}")

        done += 1
        if done % 20 == 0:
            try:
                await wait.edit_text(
                    f"🔍 جاري المسح... {done}/{total} سهم\n"
                    f"✅ لقينا {len(results_bull)} بامب و {len(results_bear)} دامب حتى الآن",
                    parse_mode="Markdown"
                )
            except Exception:
                pass
        await asyncio.sleep(0.2)

    if not results_bull and not results_bear:
        await wait.edit_text(
            "😔 لا توجد مرشحات Pump أو Dump حالياً\n_(لا يوجد حجم غير طبيعي أو اختراق)_",
            parse_mode="Markdown"
        )
        return

    results_bull.sort(key=lambda x: x["score"], reverse=True)
    results_bear.sort(key=lambda x: x["score"])

    now  = datetime.now().strftime("%Y-%m-%d %H:%M")
    summary  = f"🔥 *مرشحات Pump/Dump — البورصة المصرية*\n"
    summary += f"📅 {now} | فُحص `{len(EGYPTIAN_STOCKS)}` سهم\n"
    summary += f"🟢 فرص شراء (Pump): `{len(results_bull)}`\n"
    summary += f"🔴 فرص بيع/شورت (Dump): `{len(results_bear)}`\n\n"
    summary += "_لتحليل AI لسهم بعينه: /pump COMI_\n"
    summary += "⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
    await wait.edit_text(summary, parse_mode="Markdown")

    if results_bull:
        await msg.reply_text("🟢 *مرشحات Pump (شراء):*", parse_mode="Markdown")
    for r in results_bull:
        arrow = "🔺" if r["change"] >= 0 else "🔻"
        badge = "🔥🔥" if r.get("core_pump") else ("🔥" if r["score"] >= 7 else "🟡")
        text  = (
            f"{badge} {r['signal']} *{r['name'][:28]}*\n"
            f"🏷️ `{r['symbol'].replace('.CA','')}` | "
            f"💰 `{r['price']:.2f}` | {arrow}{r['change']:.1f}%\n"
            f"📊 RVOL: `{r['rvol']}x` | RSI: `{r['rsi']}` | 🔢 نقاط: `{r['score']}`\n"
        )
        if r.get("wyckoff_phase"):
            text += f"🧭 {r['wyckoff_phase']}\n"
        text += "  ".join(r["reasons"][:3])
        await msg.reply_text(text, parse_mode="Markdown")
        await asyncio.sleep(0.3)

    if results_bear:
        await msg.reply_text("🔴 *مرشحات Dump (بيع/شورت):*", parse_mode="Markdown")
    for r in results_bear:
        arrow = "🔺" if r["change"] >= 0 else "🔻"
        badge = "🔻🔻" if r.get("core_dump") else ("🔻" if r["score"] <= -7 else "🟤")
        text  = (
            f"{badge} {r['signal']} *{r['name'][:28]}*\n"
            f"🏷️ `{r['symbol'].replace('.CA','')}` | "
            f"💰 `{r['price']:.2f}` | {arrow}{r['change']:.1f}%\n"
            f"📊 RVOL: `{r['rvol']}x` | RSI: `{r['rsi']}` | 🔢 نقاط: `{r['score']}`\n"
        )
        if r.get("wyckoff_phase"):
            text += f"🧭 {r['wyckoff_phase']}\n"
        text += "  ".join(r["reasons"][:3])
        await msg.reply_text(text, parse_mode="Markdown")
        await asyncio.sleep(0.3)


SMC_AI_SYSTEM = """أنت محلل متخصص حصريًا في منهجية Smart Money Concepts (SMC) لتحليل الأسهم والمؤشرات.
تعتمد فقط على: هيكل السوق (Market Structure: BOS / CHoCH)، مناطق السيولة (Liquidity Pools /
Equal Highs-Lows)، الأوردر بلوكس (Order Blocks الصاعدة والهابطة)، فجوات القيمة العادلة
(Fair Value Gaps / Imbalance)، ومناطق Premium/Discount نسبة لآخر Swing واضح.
لا تستخدم مؤشرات كلاسيكية (RSI, MACD..) إلا كتأكيد ثانوي عابر إن لزم.
أسلوبك: مباشر، بالأرقام، بدون حشو، ويوضح دائمًا نقطة الإبطال (Invalidation) لأي سيناريو."""


def _build_smc_prompt(symbol: str, name: str, df: pd.DataFrame, lookback: int = 40) -> str:
    tail    = df.iloc[-lookback:] if len(df) >= lookback else df
    closes  = [round(float(x), 2) for x in tail["Close"].tolist()]
    highs   = [round(float(x), 2) for x in tail["High"].tolist()]
    lows    = [round(float(x), 2) for x in tail["Low"].tolist()]
    volumes = [int(x) for x in tail["Volume"].tolist()]
    price   = closes[-1]
    return f"""حلل السهم/المؤشر التالي بمنهجية SMC فقط:

الاسم: {name} ({symbol})
السعر الحالي: {price}
عدد الشموع اليومية المرفقة: {len(closes)}
الإغلاق: {closes}
الأعلى: {highs}
الأدنى: {lows}
الحجم: {volumes}

اكتب تحليل SMC مختصر ومباشر (أقل من 3000 حرف) يغطي بالترتيب:

🔹 *هيكل السوق*: آخر BOS أو CHoCH — عند أي مستوى وتاريخه التقريبي (رقم الشمعة من النهاية)
🔹 *مناطق السيولة*: أقرب Equal Highs/Lows أو سيولة محتملة فوق/تحت السعر الحالي
🔹 *Order Blocks*: أقرب Order Block صاعد وهابط للسعر الحالي (نطاق سعري تقريبي)
🔹 *Fair Value Gaps*: أي فجوات قيمة عادلة لم تُغلق بعد وموقعها
🔹 *Premium/Discount*: هل السعر الحالي في منطقة Premium أم Discount نسبة لآخر Swing واضح؟
🔹 *السيناريو والدخول*: السيناريو الأرجح، نقطة الدخول المقترحة، الهدف، ونقطة الإبطال (Invalidation)

اكتب بالعربية، بدون مقدمات."""


async def smc_analysis(symbol: str, name: str, df: pd.DataFrame) -> str:
    if not groq_client:
        return f"⚠️ لا يوجد AI مفعّل (أضف {AI_KEY_NAME})"
    prompt = _build_smc_prompt(symbol, name, df)
    try:
        response = await asyncio.to_thread(
            _groq_completion,
            max_tokens=900,
            temperature=0.3,
            messages=[
                {"role": "system", "content": SMC_AI_SYSTEM},
                {"role": "user",   "content": prompt},
            ],
        )
        return _groq_text(response)
    except Exception as e:
        logger.error(f"SMC AI error: {e}")
        return "⚠️ تعذّر الحصول على تحليل SMC الآن"


async def smc_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return
    if not context.args:
        await msg.reply_text(
            "❗ استخدم: `/smc COMI` أو `/smc ^CASE30` لتحليل مؤشر EGX30",
            parse_mode="Markdown"
        )
        return
    raw    = context.args[0].upper().strip()
    is_idx = raw.startswith("^")
    symbol = raw if (raw.endswith(".CA") or is_idx) else raw + ".CA"
    name   = EGYPTIAN_STOCKS.get(symbol) or EGX_INDICES.get(symbol) or raw

    wait = await msg.reply_text(f"🧠 جاري تحليل SMC لـ *{name}*...", parse_mode="Markdown")
    df = await asyncio.to_thread(fetch_index_data, symbol) if is_idx else await asyncio.to_thread(fetch_data, symbol)
    if df is None or len(df) < 30:
        await wait.edit_text(f"❌ لا توجد بيانات كافية لـ `{raw}` (محتاج 30 شمعة على الأقل)", parse_mode="Markdown")
        return

    ai_text = await smc_analysis(symbol, name, df)
    header  = f"🧠 *تحليل SMC — {name}*\n🏷️ `{raw}`\n{'─'*30}\n\n"
    full_text = header + ai_text + "\n\n⚠️ _للمعلومات فقط — ليس نصيحة مالية، وتحليل SMC اجتهاد AI وليس دقيقًا 100%_"
    for i in range(0, len(full_text), 4000):
        chunk = full_text[i:i+4000]
        if i == 0:
            await wait.edit_text(chunk, parse_mode="Markdown")
        else:
            await msg.reply_text(chunk, parse_mode="Markdown")


async def list_stocks(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return
    text = "📋 *قائمة الأسهم المتاحة:*\n\n"
    for symbol, name in EGYPTIAN_STOCKS.items():
        text += f"• `{symbol.replace('.CA','')}` ← {name}\n"
    text += "\n💡 _أرسل الرمز مباشرة أو /rec COMI_"
    chunks = [text[i:i+4000] for i in range(0, len(text), 4000)]
    for chunk in chunks:
        await msg.reply_text(chunk, parse_mode="Markdown")


async def egx_indices(update: Update, context: ContextTypes.DEFAULT_TYPE):
    msg = update.message or (update.callback_query.message if update.callback_query else None)
    if not msg:
        return
    wait = await msg.reply_text("⏳ جاري تحليل مؤشري EGX30 و EGX70...")
    text = "📊 *مؤشرات البورصة المصرية*\n\n"
    any_ok = False
    for symbol, name in EGX_INDICES.items():
        try:
            df = await asyncio.to_thread(fetch_index_data, symbol)
            if df is None:
                text += f"❌ تعذّر جلب بيانات *{name}* (`{symbol}`)\n\n"
                continue
            any_ok = True
            ind        = calculate_indicators(df)
            key_levels = find_key_levels(df)
            arrow = "🔺" if ind["change"] >= 0 else "🔻"
            rsi   = ind.get("rsi", 0)
            if rsi < 30:   rsi_desc = "تشبع بيعي 🟢"
            elif rsi > 70: rsi_desc = "تشبع شرائي 🔴"
            elif rsi < 50: rsi_desc = "يميل للصعود"
            else:          rsi_desc = "يميل للهبوط"
            trend = "صاعد 🟢" if ind["price"] > ind.get("sma_50", ind["price"]) else "هابط 🔴"
            text += (
                f"📌 *{name}* (`{symbol}`)\n"
                f"💰 `{ind['price']:.2f}`  {arrow} `{ind['change_pct']:+.2f}%`  | 📅 {ind.get('last_date','—')}\n"
                f"📊 RSI: `{rsi:.0f}` — {rsi_desc}\n"
                f"📈 المتوسط 50: `{ind.get('sma_50',0):.0f}` — الاتجاه {trend}\n"
                f"🟢 أقرب دعم: `{key_levels['nearest_support']:.0f}`  |  🔴 أقرب مقاومة: `{key_levels['nearest_resistance']:.0f}`\n\n"
            )
        except Exception as e:
            logger.error(f"egx_indices {symbol}: {e}")
            text += f"❌ خطأ أثناء تحليل *{name}*\n\n"
    if not any_ok:
        await wait.edit_text("❌ تعذّر جلب بيانات المؤشرين حاليًا، حاول لاحقًا.")
        return
    text += "⚠️ _للمعلومات فقط — ليس نصيحة مالية_"
    await wait.edit_text(text, parse_mode="Markdown")


async def handle_text(update: Update, context: ContextTypes.DEFAULT_TYPE):
    text = update.message.text.strip().upper()
    if len(text) > 10 or " " in text:
        await update.message.reply_text(
            "❓ ابعت رمز السهم مثل: `COMI` أو استخدم /rec COMI",
            parse_mode="Markdown"
        )
        return
    context.args = [text]
    await recommend_stock(update, context)


async def button_callback(update: Update, context: ContextTypes.DEFAULT_TYPE):
    query = update.callback_query
    await query.answer()
    data = query.data
    if data == "scan_all":
        await scan_all(update, context)
    elif data == "best_buy":
        await best_buy(update, context)
    elif data == "best_short":
        await best_short(update, context)
    elif data == "list_stocks":
        await list_stocks(update, context)
    elif data == "refresh":
        context.args = []
        await refresh_data(update, context)
    elif data == "rec_one":
        await query.message.reply_text("📌 أرسل رمز السهم مباشرة أو: `/rec COMI`", parse_mode="Markdown")
    elif data == "pump_scan":
        context.args = []
        await pump_scan(update, context)
    elif data == "egx_indices":
        await egx_indices(update, context)
    elif data == "home":
        await start(update, context)


import json as _json
from zoneinfo import ZoneInfo
CAIRO = ZoneInfo("Africa/Cairo")
_SUBS_FILE = pathlib.Path(os.environ.get("DATA_DIR", ".")) / "subscribers.json"


def _load_subs() -> set:
    try:
        return set(_json.loads(_SUBS_FILE.read_text()))
    except Exception:
        return set()


class _PersistentSet(set):
    def add(self, x):
        super().add(x); self._save()

    def discard(self, x):
        super().discard(x); self._save()

    def _save(self):
        try:
            _SUBS_FILE.write_text(_json.dumps(sorted(self)))
        except Exception as e:
            logger.error(f"تعذر حفظ المشتركين: {e}")


SUBSCRIBED_USERS: set = _PersistentSet(_load_subs())


async def subscribe(update: Update, context: ContextTypes.DEFAULT_TYPE):
    chat_id = update.effective_chat.id
    SUBSCRIBED_USERS.add(chat_id)
    await update.message.reply_text(
        "✅ *تم الاشتراك في التقرير اليومي!*\n"
        "📅 هتوصلك تقارير كل يوم الساعة 07:00 صباحاً تشمل:\n"
        "• 📊 فرص الشراء الجديدة\n"
        "• 🎯 تنبيهات الأهداف والوقف\n"
        "• 🤖 تحليل AI لأفضل الأسهم\n\n"
        "لإلغاء الاشتراك: /unsubscribe",
        parse_mode="Markdown"
    )


async def unsubscribe(update: Update, context: ContextTypes.DEFAULT_TYPE):
    chat_id = update.effective_chat.id
    SUBSCRIBED_USERS.discard(chat_id)
    await update.message.reply_text("❌ تم إلغاء الاشتراك في التقارير اليومية.")


async def daily_report(context):
    if not SUBSCRIBED_USERS:
        return
    now = datetime.now(CAIRO)
    if now.weekday() in (4, 5):
        return
    logger.info(f"📊 إرسال التقرير اليومي لـ {len(SUBSCRIBED_USERS)} مستخدم...")
    await asyncio.to_thread(build_liquidity_tiers, EGYPTIAN_STOCKS)
    results      = []
    short_results = []
    alerts  = []
    for symbol, name in EGYPTIAN_STOCKS.items():
        try:
            df = await asyncio.to_thread(fetch_data, symbol)
            if df is None:
                continue
            ind        = calculate_indicators(df)
            key_levels = find_key_levels(df)
            rec        = generate_recommendation(df, ind, key_levels, symbol=symbol)
            price      = ind["price"]
            entry_data = {
                "symbol": symbol, "name": name,
                "price": price, "change": ind["change_pct"],
                "rsi": ind.get("rsi", 0), "score": rec["score"],
                "rec_emoji": rec["rec_emoji"], "rec_type": rec["rec_type"],
                "entry": rec["entry"], "target1": rec["target1"],
                "stop_loss": rec["stop_loss"], "t1_pct": rec["t1_pct"],
                "sl_pct": rec["sl_pct"], "rr1": rec["rr1"],
                "ind": ind, "key_levels": key_levels, "rec": rec,
            }
            if rec["direction"] == "long" and rec["score"] >= 2:
                results.append(entry_data)
            elif rec["direction"] == "short" and rec["score"] <= -2:
                short_results.append(entry_data)

            if rec["direction"] == "long":
                if price >= rec["target1"]:
                    alerts.append(
                        f"🎯 *{name}* (`{symbol.replace('.CA','')}`) وصل هدف الشراء!\n"
                        f"   السعر: `{price:.2f}` ≥ هدف: `{rec['target1']:.2f}`"
                    )
                elif price <= rec["stop_loss"]:
                    alerts.append(
                        f"🛑 *{name}* (`{symbol.replace('.CA','')}`) كسر وقف الخسارة (شراء)!\n"
                        f"   السعر: `{price:.2f}` ≤ وقف: `{rec['stop_loss']:.2f}`"
                    )
            elif rec["direction"] == "short":
                if price <= rec["target1"]:
                    alerts.append(
                        f"🎯 *{name}* (`{symbol.replace('.CA','')}`) وصل هدف تغطية الشورت!\n"
                        f"   السعر: `{price:.2f}` ≤ هدف: `{rec['target1']:.2f}`"
                    )
                elif price >= rec["stop_loss"]:
                    alerts.append(
                        f"🛑 *{name}* (`{symbol.replace('.CA','')}`) كسر وقف خسارة الشورت!\n"
                        f"   السعر: `{price:.2f}` ≥ وقف: `{rec['stop_loss']:.2f}`"
                    )
        except Exception as e:
            logger.error(f"خطأ daily {symbol}: {e}")
        await asyncio.sleep(0.4)
    results.sort(key=lambda x: x["score"], reverse=True)
    short_results.sort(key=lambda x: x["score"])
    for chat_id in list(SUBSCRIBED_USERS):
        try:
            header = (
                f"🌅 *صباح الخير — تقرير البورصة المصرية*\n"
                f"📅 {now.strftime('%Y-%m-%d')} | الساعة 07:00 ص\n\n"
                f"✅ تم تحليل `{len(EGYPTIAN_STOCKS)}` سهم\n"
                f"🟢 فرص شراء: `{len(results)}` سهم\n"
                f"🔴 فرص بيع/شورت: `{len(short_results)}` سهم\n"
                f"⚠️ تنبيهات: `{len(alerts)}`\n"
            )
            await context.bot.send_message(chat_id, header, parse_mode="Markdown")
            if alerts:
                alert_text = "🔔 *تنبيهات مهمة:*\n\n" + "\n\n".join(alerts)
                await context.bot.send_message(chat_id, alert_text, parse_mode="Markdown")
                await asyncio.sleep(0.5)
            if results:
                await context.bot.send_message(chat_id, "📈 *أفضل فرص الشراء اليوم:*", parse_mode="Markdown")
                for r in results[:10]:
                    arrow = "🔺" if r["change"] >= 0 else "🔻"
                    text = (
                        f"{r['rec_emoji']} *{r['name'][:28]}*\n"
                        f"🏷️ `{r['symbol'].replace('.CA','')}` | {arrow}{r['change']:.1f}% | RSI:`{r['rsi']:.0f}`\n"
                        f"📥 شراء:  `{r['entry']:.2f}`\n"
                        f"🎯 هدف:   `{r['target1']:.2f}` _(+{r['t1_pct']:.1f}%)_\n"
                        f"🛑 وقف:   `{r['stop_loss']:.2f}` _(-{r['sl_pct']:.1f}%)_\n"
                        f"🔢 نقاط:  `{r['score']:+d}` | RR: `1:{r['rr1']:.1f}`"
                    )
                    await context.bot.send_message(chat_id, text, parse_mode="Markdown")
                    await asyncio.sleep(0.4)
            if short_results:
                await context.bot.send_message(chat_id, "📉 *أفضل فرص البيع (شورت) اليوم:*", parse_mode="Markdown")
                for r in short_results[:10]:
                    arrow = "🔺" if r["change"] >= 0 else "🔻"
                    text = (
                        f"{r['rec_emoji']} *{r['name'][:28]}*\n"
                        f"🏷️ `{r['symbol'].replace('.CA','')}` | {arrow}{r['change']:.1f}% | RSI:`{r['rsi']:.0f}`\n"
                        f"📥 دخول شورت: `{r['entry']:.2f}`\n"
                        f"🎯 هدف (تغطية): `{r['target1']:.2f}` _(-{r['t1_pct']:.1f}%)_\n"
                        f"🛑 وقف: `{r['stop_loss']:.2f}` _(+{r['sl_pct']:.1f}%)_\n"
                        f"🔢 نقاط:  `{r['score']:+d}` | RR: `1:{r['rr1']:.1f}`"
                    )
                    await context.bot.send_message(chat_id, text, parse_mode="Markdown")
                    await asyncio.sleep(0.4)
            await context.bot.send_message(
                chat_id,
                "⚠️ _للمعلومات فقط — ليس نصيحة مالية_\nللمسح الكامل: /scan",
                parse_mode="Markdown"
            )
        except Exception as e:
            logger.error(f"خطأ إرسال تقرير لـ {chat_id}: {e}")


def _install_safe_send():
    """لو Markdown فشل يعيد الإرسال نص عادي، ويقص الرسائل الأطول من 4096."""
    from telegram import Message, Bot
    from telegram.error import BadRequest

    def wrap(orig, text_pos):
        async def inner(self, *a, **kw):
            a = list(a)
            if text_pos < len(a) and isinstance(a[text_pos], str):
                a[text_pos] = a[text_pos][:4096]
            elif isinstance(kw.get("text"), str):
                kw["text"] = kw["text"][:4096]
            try:
                return await orig(self, *a, **kw)
            except BadRequest as e:
                if "parse entities" in str(e).lower() and kw.get("parse_mode"):
                    kw["parse_mode"] = None
                    return await orig(self, *a, **kw)
                raise
        return inner

    Message.reply_text = wrap(Message.reply_text, 0)
    Message.edit_text = wrap(Message.edit_text, 0)
    Bot.send_message = wrap(Bot.send_message, 1)


def main():
    _install_safe_send()
    if not BOT_TOKEN:
        print("❌ TELEGRAM_BOT_TOKEN غير موجود في متغيرات البيئة!")
        return

    print("🚀 تشغيل بوت التوصيات...")
    app = Application.builder().token(BOT_TOKEN).build()

    app.add_handler(CommandHandler("start",       start))
    app.add_handler(CommandHandler("rec",         recommend_stock))
    app.add_handler(CommandHandler("r",           recommend_stock))
    app.add_handler(CommandHandler("scan",        scan_all))
    app.add_handler(CommandHandler("buy",         best_buy))
    app.add_handler(CommandHandler("short",       best_short))
    app.add_handler(CommandHandler("sell",        best_short))
    app.add_handler(CommandHandler("pump",        pump_scan))
    app.add_handler(CommandHandler("list",        list_stocks))
    app.add_handler(CommandHandler("smc",         smc_command))
    app.add_handler(CommandHandler("egx",         egx_indices))
    app.add_handler(CommandHandler("indices",     egx_indices))
    app.add_handler(CommandHandler("refresh",     refresh_data))
    app.add_handler(CommandHandler("subscribe",   subscribe))
    app.add_handler(CommandHandler("unsubscribe", unsubscribe))
    app.add_handler(CallbackQueryHandler(button_callback))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, handle_text))

    job_queue = app.job_queue
    job_queue.run_daily(
        daily_report,
        time=datetime.strptime("07:00", "%H:%M").time().replace(tzinfo=CAIRO),
        days=(0, 1, 2, 3, 6),
    )

    async def set_commands(app):
        await app.bot.set_my_commands([
            BotCommand("start",       "القائمة الرئيسية"),
            BotCommand("rec",         "توصية سهم — مثال: /rec COMI"),
            BotCommand("scan",        "مسح كل الأسهم"),
            BotCommand("buy",         "أفضل فرص الشراء"),
            BotCommand("short",       "🔴 أفضل فرص البيع (شورت)"),
            BotCommand("pump",        "🔥 مرشحات Pump/Dump + AI — مثال: /pump أو /pump COMI"),
            BotCommand("smc",         "🧠 تحليل SMC بالـ AI — مثال: /smc COMI"),
            BotCommand("egx",         "📊 تحليل مؤشري EGX30 و EGX70"),
            BotCommand("refresh",     "تحديث البيانات — مثال: /refresh COMI"),
            BotCommand("list",        "قائمة الأسهم"),
            BotCommand("subscribe",   "اشترك في التقرير اليومي"),
            BotCommand("unsubscribe", "إلغاء الاشتراك"),
        ])
    app.post_init = set_commands

    print("✅ البوت شغال! التقرير اليومي الساعة 07:00 ص.")
    app.run_polling(drop_pending_updates=True)


if __name__ == "__main__":
    main()
