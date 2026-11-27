"""التحليل الزمني (مدرسة التحليل الزمني / Time Cycles).

يكتشف القمم والقيعان السعرية (swings) ويحسب الفواصل الزمنية بينها:
- الفاصل الإيجابي: فاصل صاعد، السعر تحرك فيه من قاع إلى قمة.
- الفاصل السلبي: فاصل هابط، السعر تحرك فيه من قمة إلى قاع.

ثم يتوقع مواعيد الفواصل القادمة من متوسط أطوال الفواصل السابقة ومن
أطوال فيبوناتشي الزمنية. كل التوقعات احتمالية وليست ضماناً.
"""
from typing import Optional
import pandas as pd


def find_swings(df: pd.DataFrame, k: int = 5) -> list:
    """إرجاع القمم والقيعان بالترتيب الزمني: [(تاريخ, سعر, 'high'|'low'), ...]"""
    highs = df["High"].values
    lows = df["Low"].values
    idx = df.index
    n = len(df)
    pivots = []
    # آخر k جلسات غير مؤكدة (قد يتغير فيها السعر)، فنكتشف حتى n-k فقط
    for i in range(k, n - k):
        window_h = highs[i - k:i + k + 1]
        window_l = lows[i - k:i + k + 1]
        if highs[i] == window_h.max():
            pivots.append([idx[i], float(highs[i]), "high"])
        elif lows[i] == window_l.min():
            pivots.append([idx[i], float(lows[i]), "low"])
    # فرض التناوب قمة/قاع، مع الإبقاء على الأكثر تطرفاً عند التكرار
    out: list = []
    for p in pivots:
        if out and out[-1][2] == p[2]:
            if (p[2] == "high" and p[1] >= out[-1][1]) or (p[2] == "low" and p[1] <= out[-1][1]):
                out[-1] = p
        else:
            out.append(p)
    return [tuple(p) for p in out]


def _sessions_between(index, d1, d2) -> int:
    try:
        return int(index.get_loc(d2) - index.get_loc(d1))
    except Exception:
        return 0


def _nth_session(index, start, n: int) -> Optional[pd.Timestamp]:
    try:
        loc = index.get_loc(start) + n
        if 0 <= loc < len(index):
            return index[loc]
    except Exception:
        pass
    return None


def analyze(df: pd.DataFrame, k: int = 5, lookback: int = 10) -> dict:
    """تحليل زمني كامل لإطار يومي. يعيد قاموساً جاهزاً للـ JSON."""
    if df is None or len(df) < 4 * k + 10:
        return {"error": "بيانات غير كافية للتحليل الزمني"}

    pivots = find_swings(df, k)
    if len(pivots) < 4:
        return {"error": "لا توجد قمم وقيعان كافية لاستخراج فواصل زمنية"}

    intervals = []
    for a, b in zip(pivots, pivots[1:]):
        sess = _sessions_between(df.index, a[0], b[0])
        if sess <= 0:
            continue
        up = b[2] == "high"  # قاع -> قمة = صاعد
        pct = (b[1] / a[1] - 1.0) * 100.0 if a[1] else 0.0
        intervals.append({
            "from": a[0].strftime("%Y-%m-%d"),
            "to": b[0].strftime("%Y-%m-%d"),
            "sessions": sess,
            "direction": "up" if up else "down",
            "sign": "إيجابي" if up else "سلبي",
            "pct_change": round(pct, 2),
        })
    if len(intervals) < 3:
        return {"error": "فواصل زمنية غير كافية"}

    recent = intervals[-lookback:]
    up_lens = [x["sessions"] for x in recent if x["direction"] == "up"]
    dn_lens = [x["sessions"] for x in recent if x["direction"] == "down"]

    def _avg(v):
        return round(sum(v) / len(v), 1) if v else None

    def _med(v):
        s = sorted(v)
        return s[len(s) // 2] if s else None

    stats = {
        "avg_up_sessions": _avg(up_lens),
        "avg_down_sessions": _avg(dn_lens),
        "median_cycle_sessions": _med([x["sessions"] for x in recent]),
        "intervals_count": len(intervals),
    }

    # آخر قاع/قمة مؤكدة (آخر pivot مكتمل لأن آخر k جلسات مستبعدة من الاكتشاف)
    last_pivot = pivots[-1]
    last_date, last_price, last_kind = last_pivot
    # الاتجاه الحالي منذ آخر pivot
    last_close = float(df["Close"].iloc[-1])
    if last_kind == "low":
        current_leg = "up"
        current_since = last_date.strftime("%Y-%m-%d")
        current_change = round((last_close / last_price - 1) * 100, 2)
    else:
        current_leg = "down"
        current_since = last_date.strftime("%Y-%m-%d")
        current_change = round((last_close / last_price - 1) * 100, 2)

    # توقع الفواصل القادمة بالتناوب وبأطوال وسيطة من الفواصل الأخيرة
    last_bar = df.index[-1]
    projections = []
    start = last_date
    expected_kind = "high" if last_kind == "low" else "low"
    for step in range(3):
        pool = up_lens if expected_kind == "high" else dn_lens
        length = _med(pool) or _med([x["sessions"] for x in recent])
        if not length:
            break
        d = _nth_session(df.index, start, length)
        if d is None:
            # بعد نهاية البيانات: نقدّر بأيام تقويمية (جلسة تقريباً = 1.4 يوم)
            d = start + pd.Timedelta(days=round(length * 1.4))
            approx = True
        else:
            approx = False
        projections.append({
            "expected_date": d.strftime("%Y-%m-%d"),
            "expected_pivot": "قمة متوقعة" if expected_kind == "high" else "قاع متوقع",
            "sign": "إيجابي" if expected_kind == "high" else "سلبي",
            "in_sessions": int(length),
            "approximate": approx,
            "due": d <= last_bar,  # الموعد داخل نافذة البيانات: قد يكون تكوّن فعلاً
        })
        start = d
        expected_kind = "low" if expected_kind == "high" else "high"

    # مواعيد فيبوناتشي زمنية من آخر pivot (13/21/34/55 جلسة)
    fib_marks = []
    for f in (13, 21, 34, 55):
        d = _nth_session(df.index, last_date, f)
        if d is None:
            d = last_date + pd.Timedelta(days=round(f * 1.4))
        if d.strftime("%Y-%m-%d") > df.index[-1].strftime("%Y-%m-%d"):
            fib_marks.append({"sessions": f, "date": d.strftime("%Y-%m-%d")})

    return {
        "intervals": recent[::-1],  # الأحدث أولاً
        "stats": stats,
        "current_leg": {
            "direction": current_leg,
            "sign": "إيجابي" if current_leg == "up" else "سلبي",
            "since": current_since,
            "change_pct": current_change,
            "last_pivot": ("قاع" if last_kind == "low" else "قمة") + f" عند {round(last_price, 2)}",
        },
        "projections": projections,
        "fib_marks": fib_marks,
        "note": "التحليل الزمني احتمالي: المواعيد المتوقعة مستنتجة من أطوال الفواصل السابقة وقد تتقدم أو تتأخر. ليست نصيحة مالية ولا ضماناً للاتجاه.",
    }
