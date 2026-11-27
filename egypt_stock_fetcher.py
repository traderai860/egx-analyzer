import time
from typing import Optional

import pandas as pd
import yfinance as yf


def get_stock_data(symbol: str, period: str = "6mo", days: int = 180,
                   verbose: bool = False) -> Optional[pd.DataFrame]:
    """يجيب بيانات سهم مصري يومية من yfinance (بيضيف .CA لوحده).
    بيرجع DataFrame فيه Open/High/Low/Close/Volume أو None لو فشل."""
    ticker = symbol if symbol.upper().endswith(".CA") else f"{symbol.upper()}.CA"

    for attempt in range(3):
        try:
            df = yf.download(ticker, period=period, interval="1d",
                             progress=False, auto_adjust=True)
            if df is not None and not df.empty:
                if isinstance(df.columns, pd.MultiIndex):
                    df.columns = df.columns.get_level_values(0)
                df = df[["Open", "High", "Low", "Close", "Volume"]].copy()
                df.dropna(subset=["Close"], inplace=True)
                if not df.empty:
                    return df.tail(days)
        except Exception as e:
            if verbose:
                print(f"yfinance محاولة {attempt + 1} فشلت لـ {ticker}: {e}")
        time.sleep(1.5)

    if verbose:
        print(f"فشل جلب {ticker} من yfinance")
    return None
