"""جلب بيانات من TradingView (واجهة غير رسمية) + fallback على yfinance."""
import json
import os
import time, random, re, string, logging
from typing import Optional
import pandas as pd
import requests

log = logging.getLogger(__name__)
WS_URL = "wss://data.tradingview.com/socket.io/websocket"
SCAN_URL = "https://scanner.tradingview.com/egypt/scan"
# TradingView بيرفض IP بتاع Render على الماسح (403)، فبنعدي على الـ Worker بتاعنا على كلاودفلير كخط تاني.
SCAN_PROXY_URL = "https://egx-proxy.traderai860.workers.dev/tvscan"
# المفتاح اللي بيقفل مسار الماسح على الـ Worker: بيتقرأ من إعدادات السيرفر، ومش موجود في الكود.
SCAN_PROXY_KEY = os.environ.get("TV_PROXY_KEY", "").strip()


def _sid(prefix):
    return prefix + "".join(random.choices(string.ascii_lowercase, k=12))


def _msg(name, params):
    s = json.dumps({"m": name, "p": params}, separators=(",", ":"))
    return f"~m~{len(s)}~m~{s}"


INDEX_ALIAS = {"EGX70": "EGX70EWI", "EGX100": "EGX100EWI", "XAUUSD": "OANDA:XAUUSD"}
INDICES = [{"symbol": "EGX30", "name": "مؤشر EGX30"},
           {"symbol": "EGX70", "name": "مؤشر EGX70 متساوي الأوزان"},
           {"symbol": "EGX100", "name": "مؤشر EGX100 متساوي الأوزان"},
           {"symbol": "XAUUSD", "name": "الذهب XAUUSD (أوانس)"}]


def tv_symbol(symbol: str) -> str:
    s = symbol.upper().replace(".CA", "")
    s = INDEX_ALIAS.get(s, s)
    return s if ":" in s else f"EGX:{s}"


def fetch_tv_history(symbol: str, bars: int = 250, interval: str = "1D") -> Optional[pd.DataFrame]:
    import websocket
    ws = None
    try:
        ws = websocket.create_connection(
            WS_URL, timeout=15, origin="https://www.tradingview.com")
        cs = _sid("cs_")
        ws.send(_msg("set_auth_token", ["unauthorized_user_token"]))
        ws.send(_msg("chart_create_session", [cs, ""]))
        ws.send(_msg("resolve_symbol", [cs, "sds_sym_1",
                 "=" + json.dumps({"symbol": tv_symbol(symbol), "adjustment": "splits"})]))
        ws.send(_msg("create_series", [cs, "s1", "s1", "sds_sym_1", interval, bars, ""]))
        raw = ""
        _dl = time.time() + 25
        while True:
            if time.time() > _dl:
                raise TimeoutError("tv deadline")
            chunk = ws.recv()
            raw += chunk
            if chunk.startswith("~m~") and re.match(r"~m~\d+~m~~h~\d+", chunk):
                ws.send(chunk)  # heartbeat
            if "series_completed" in chunk or "symbol_error" in chunk or "critical_error" in chunk:
                break
        m = re.search(r'"s":(\[\{.*?\}\])', raw, re.S)
        if not m:
            return None
        rows = json.loads(m.group(1))
        data = [{"Date": pd.to_datetime(r["v"][0], unit="s").normalize(),
                 "Open": r["v"][1], "High": r["v"][2], "Low": r["v"][3],
                 "Close": r["v"][4], "Volume": r["v"][5] if len(r["v"]) > 5 else 0}
                for r in rows]
        df = pd.DataFrame(data).set_index("Date")
        return df if not df.empty else None
    except Exception as e:
        log.warning("TradingView history failed for %s: %s", symbol, e)
        return None
    finally:
        if ws:
            try: ws.close()
            except Exception: pass


_TV_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
          "(KHTML, like Gecko) Chrome/130.0 Safari/537.36")


def _tv_scan_post(body: dict, timeout: int = 15):
    """POST على ماسح TradingView: مباشر الأول، ولو اترفض (403) بنعيد على الـ Worker بتاعنا."""
    hdr = {"User-Agent": _TV_UA, "Referer": "https://www.tradingview.com/", "Origin": "https://www.tradingview.com"}
    last = None
    for url in (SCAN_URL, SCAN_PROXY_URL):
        try:
            h = dict(hdr)
            if url == SCAN_PROXY_URL and SCAN_PROXY_KEY:
                h["x-egx-tv"] = SCAN_PROXY_KEY
            r = requests.post(url, json=body, timeout=timeout, headers=h)
            r.raise_for_status()
            return r
        except Exception as e:
            last = e
    raise last


def fetch_tv_snapshot(symbols: list) -> dict:
    """لقطة لحظية: سعر، حجم، RSI، MACD، توصية TradingView.
    بترسل UA بتاع متصفح (الافتراضي بتاع requests بيترفض من بعض السيرفرات) وبتعيد محاولة واحدة بس."""
    cols = ["close", "volume", "change", "RSI", "MACD.macd", "MACD.signal",
            "SMA20", "SMA50", "SMA200", "Recommend.All"]
    body = {"symbols": {"tickers": [tv_symbol(s) for s in symbols]}, "columns": cols}
    r = _tv_scan_post(body, timeout=15)
    return {d["s"].split(":")[1]: dict(zip(cols, d["d"])) for d in r.json().get("data", [])}


def fetch_tv_all_stocks() -> list:
    """كل أسهم البورصة المصرية من ماسح TradingView (حوالي 300 سهم)."""
    r = _tv_scan_post({"columns": ["name", "description", "type"], "range": [0, 1000]}, timeout=20)
    out = []
    for d in r.json().get("data", []):
        name, desc, typ = d["d"]
        sym = d["s"].split(":")[1]
        if typ != "stock" or "-" in sym:
            continue  # استبعاد الحقوق والأدوات المؤقتة
        out.append({"symbol": sym, "name_en": desc or sym})
    return out


def get_history(symbol: str, bars: int = 250) -> Optional[pd.DataFrame]:
    df = fetch_tv_history(symbol, bars)
    if df is not None and len(df) >= 30:
        return df
    try:  # fallback
        import yfinance as yf
        t = tv_symbol(symbol).split(":")[1] + ".CA"
        d = yf.download(t, period="1y", interval="1d", progress=False, auto_adjust=True)
        if isinstance(d.columns, pd.MultiIndex):
            d.columns = d.columns.get_level_values(0)
        d = d[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"])
        return d if not d.empty else None
    except Exception as e:
        log.warning("yfinance fallback failed: %s", e)
        return None


def fetch_tv_bars(symbol: str, interval: str = "1D", bars: int = 1000) -> Optional[list]:
    """شموع خام بتوقيت يونكس (ثواني UTC) لأي إطار: 5 15 30 60 240 1D 1W."""
    import websocket
    ws = None
    try:
        ws = websocket.create_connection(
            WS_URL, timeout=20, origin="https://www.tradingview.com")
        cs = _sid("cs_")
        ws.send(_msg("set_auth_token", ["unauthorized_user_token"]))
        ws.send(_msg("chart_create_session", [cs, ""]))
        ws.send(_msg("resolve_symbol", [cs, "sds_sym_1",
                 "=" + json.dumps({"symbol": tv_symbol(symbol), "adjustment": "splits"})]))
        ws.send(_msg("create_series", [cs, "s1", "s1", "sds_sym_1", interval, bars, ""]))
        raw = ""
        _dl = time.time() + 25
        while True:
            if time.time() > _dl:
                raise TimeoutError("tv deadline")
            chunk = ws.recv()
            raw += chunk
            if chunk.startswith("~m~") and re.match(r"~m~\d+~m~~h~\d+", chunk):
                ws.send(chunk)
            if "series_completed" in chunk or "symbol_error" in chunk or "critical_error" in chunk:
                break
        m = re.search(r'"s":(\[\{.*?\}\])', raw, re.S)
        if not m:
            return None
        out = []
        for r in json.loads(m.group(1)):
            v = r["v"]
            out.append({"time": int(v[0]), "open": v[1], "high": v[2], "low": v[3],
                        "close": v[4], "value": v[5] if len(v) > 5 else 0})
        out.sort(key=lambda x: x["time"])
        return out or None
    except Exception as e:
        log.warning("TradingView bars failed for %s %s: %s", symbol, interval, e)
        return None
    finally:
        if ws:
            try: ws.close()
            except Exception: pass


def fetch_tv_quotes_ws(symbols: list) -> dict:
    """سعر وتغير % لحظي لقائمة رموز عبر جلسة quote (يشتغل من سيرفر Render عكس الماسح)."""
    import websocket, time
    ws = websocket.create_connection(WS_URL, timeout=5, origin="https://www.tradingview.com")
    try:
        qs = _sid("qs_")
        ws.send(_msg("set_auth_token", ["unauthorized_user_token"]))
        ws.send(_msg("quote_create_session", [qs]))
        ws.send(_msg("quote_set_fields", [qs, "lp", "chp"]))
        ws.send(_msg("quote_add_symbols", [qs] + [tv_symbol(s) for s in symbols]))
        out = {}
        end = time.time() + 10
        while time.time() < end and len(out) < len(symbols):
            try:
                c = ws.recv()
            except Exception:
                break
            if re.match(r"~m~\d+~m~~h~\d+", c):
                ws.send(c)
                continue
            for m in re.finditer(r'\{"m":"qsd".*?\}\]\}', c):
                try:
                    j = json.loads(m.group(0))
                except Exception:
                    continue
                d = j["p"][1]
                v = d.get("v", {})
                nm = d["n"].split(":")[1]
                nm = {v: k for k, v in INDEX_ALIAS.items()}.get(nm, nm)
                o = out.setdefault(nm, {})
                if "lp" in v: o["c"] = v["lp"]
                if "chp" in v: o["ch"] = v["chp"]
        return out
    finally:
        try: ws.close()
        except Exception: pass
