"""Chart pattern detection on daily bars: double bottom (W), double top (M),
inverse head and shoulders (bullish), head and shoulders (bearish).
Pivots are confirmed only K bars after they form, so a detection on bar i never uses bars after i."""
import numpy as np

K = 5            # bars on each side to confirm a pivot
MIN_SWING_ATR = 1.5   # alternating pivots must be at least this many ATRs apart
STOP_ATR = 1.0   # stop distance beyond the neckline, in ATR (backtest tried 0.5, 1.0, 1.5)
MAXAGE = 40      # breakout must happen within this many bars of the last pivot


def _atr(h, l, c, n=14):
    pc = np.r_[c[0], c[:-1]]
    tr = np.maximum(h - l, np.maximum(abs(h - pc), abs(l - pc)))
    out = np.full(len(c), np.nan)
    if len(c) >= n:
        cs = np.cumsum(tr); out[n - 1:] = (cs[n - 1:] - np.r_[0, cs[:-n]]) / n
    return out


def pivots(h, l, atr):
    """Alternating list of (idx, price, 'H'|'L', confirm_idx), confirmed K bars later."""
    n = len(h); raw = []
    for j in range(K, n - K):
        if h[j] == max(h[j - K:j + K + 1]) and h[j] > max(h[j - K:j]) - 1e-12:
            raw.append((j, h[j], 'H', j + K))
        if l[j] == min(l[j - K:j + K + 1]) and l[j] < min(l[j - K:j]) + 1e-12:
            raw.append((j, l[j], 'L', j + K))
    raw.sort(key=lambda t: (t[0], t[2]))
    out = []
    for p in raw:
        if out and out[-1][2] == p[2]:
            if (p[2] == 'H' and p[1] > out[-1][1]) or (p[2] == 'L' and p[1] < out[-1][1]):
                out[-1] = p
            continue
        if out:
            a = atr[p[0]] if not np.isnan(atr[p[0]]) else None
            if a and abs(p[1] - out[-1][1]) < MIN_SWING_ATR * a:
                continue
        out.append(p)
    return out


def detect_at(i, h, l, c, atr, piv):
    """Patterns whose breakout (close beyond the neckline) happens on bar i. Uses only pivots confirmed by bar i.
    Returns a list of dicts: kind, dir, neck, height, target, stop, key."""
    ps = [p for p in piv if p[3] <= i]
    res = []
    a = atr[i]
    if np.isnan(a) or len(ps) < 3:
        return res
    px = c[i]
    def first_break(start, level, up):
        seg = c[start + 1:i]
        return (len(seg) == 0) or ((seg.max() <= level) if up else (seg.min() >= level))
    # double bottom / top: last 3 pivots
    t3 = ps[-3:]
    if [p[2] for p in t3] == ['L', 'H', 'L']:
        l1, hh, l2 = t3
        lo = min(l1[1], l2[1]); neck = hh[1]; height = neck - lo
        if abs(l1[1] - l2[1]) / lo <= 0.03 and 10 <= l2[0] - l1[0] <= 80 and height >= 2 * a \
           and px > neck and i - l2[0] <= MAXAGE and first_break(l2[0], neck, True):
            res.append(dict(kind='double_bottom', dir='long', neck=neck, height=height, target=neck + height,
                            stop=neck - STOP_ATR * a, key=('db', l1[0], l2[0])))
    if [p[2] for p in t3] == ['H', 'L', 'H']:
        h1, ll, h2 = t3
        hi = max(h1[1], h2[1]); neck = ll[1]; height = hi - neck
        if abs(h1[1] - h2[1]) / hi <= 0.03 and 10 <= h2[0] - h1[0] <= 80 and height >= 2 * a \
           and px < neck and i - h2[0] <= MAXAGE and first_break(h2[0], neck, False):
            res.append(dict(kind='double_top', dir='short', neck=neck, height=height, target=neck - height,
                            stop=neck + STOP_ATR * a, key=('dt', h1[0], h2[0])))
    # head and shoulders: last 5 pivots
    if len(ps) >= 5:
        t5 = ps[-5:]; tp = [p[2] for p in t5]
        if tp == ['L', 'H', 'L', 'H', 'L']:   # inverse H&S: L1 H1 L2(head) H2 L3
            s1, n1, hd, n2, s2 = t5
            if hd[1] < s1[1] and hd[1] < s2[1]:
                slope = (n2[1] - n1[1]) / (n2[0] - n1[0])
                neck_i = n1[1] + slope * (i - n1[0]); neck_h = n1[1] + slope * (hd[0] - n1[0])
                height = neck_h - hd[1]
                shoulder_depth = neck_h - (s1[1] + s2[1]) / 2
                if height >= 2 * a and abs(s1[1] - s2[1]) <= 0.4 * height and abs(n2[1] - n1[1]) <= 0.5 * height \
                   and shoulder_depth > 0.25 * height and px > neck_i and i - s2[0] <= MAXAGE \
                   and all(c[j] <= n1[1] + slope * (j - n1[0]) for j in range(s2[0] + 1, i)) :
                    res.append(dict(kind='inverse_hs', dir='long', neck=neck_i, height=height, target=neck_i + height,
                                    stop=neck_i - STOP_ATR * a, key=('ihs', s1[0], hd[0], s2[0])))
        if tp == ['H', 'L', 'H', 'L', 'H']:   # H&S: H1 L1 H2(head) L2 H3
            s1, n1, hd, n2, s2 = t5
            if hd[1] > s1[1] and hd[1] > s2[1]:
                slope = (n2[1] - n1[1]) / (n2[0] - n1[0])
                neck_i = n1[1] + slope * (i - n1[0]); neck_h = n1[1] + slope * (hd[0] - n1[0])
                height = hd[1] - neck_h
                shoulder_depth = (s1[1] + s2[1]) / 2 - neck_h
                if height >= 2 * a and abs(s1[1] - s2[1]) <= 0.4 * height and abs(n2[1] - n1[1]) <= 0.5 * height \
                   and shoulder_depth > 0.25 * height and px < neck_i and i - s2[0] <= MAXAGE \
                   and all(c[j] >= n1[1] + slope * (j - n1[0]) for j in range(s2[0] + 1, i)):
                    res.append(dict(kind='head_shoulders', dir='short', neck=neck_i, height=height, target=neck_i - height,
                                    stop=neck_i + STOP_ATR * a, key=('hs', s1[0], hd[0], s2[0])))
    return res


def scan_df(df):
    """Detect patterns breaking out on the LAST bar of df. df has Open/High/Low/Close columns."""
    h = df["High"].values.astype(float); l = df["Low"].values.astype(float); c = df["Close"].values.astype(float)
    if len(c) < 60:
        return []
    atr = _atr(h, l, c); piv = pivots(h, l, atr)
    return [r for r in detect_at(len(c) - 1, h, l, c, atr, piv) if r['dir'] == 'long']  # long-only


PAT_AR = {"double_bottom": "قاع مزدوج (W)", "inverse_hs": "رأس وكتفين مقلوب", "double_top": "قمة مزدوجة (M)", "head_shoulders": "رأس وكتفين"}


def recent_breakouts(df, n=5):
    """Bullish breakouts in the last n bars, using only what the detectors find (no guessing):
    - a long chart pattern whose close broke its neckline (detect_at on each recent bar);
    - a prior confirmed swing-high (resistance) that price first closed above in the last n bars.
    Each item: type, text (Arabic), level, date (breakout bar), bars_ago."""
    try:
        h = df["High"].values.astype(float); l = df["Low"].values.astype(float); c = df["Close"].values.astype(float)
        N = len(c)
        if N < 60:
            return []
        dts = [str(d)[:10] for d in df.index]
        atr = _atr(h, l, c); piv = pivots(h, l, atr)
        out, seen = [], set()
        for i in range(max(60, N - n), N):
            for r in detect_at(i, h, l, c, atr, piv):
                if r['dir'] != 'long' or r['key'] in seen:
                    continue
                seen.add(r['key'])
                out.append({"type": "pattern", "kind": r['kind'], "level": round(float(r['neck']), 2), "date": dts[i], "bars_ago": N - 1 - i,
                            "text": f"📐 نموذج {PAT_AR.get(r['kind'], r['kind'])} اخترق خط العنق {r['neck']:.2f} بإغلاق يوم {dts[i]}"})
        got = 0
        for p in reversed([q for q in piv if q[2] == 'H' and q[3] < N]):
            lvl = float(p[1]); j = None
            for k in range(p[0] + 1, N):
                if c[k] > lvl:
                    j = k; break
            if j is None or j < N - n or c[-1] <= lvl:
                continue
            out.append({"type": "resistance", "level": round(lvl, 2), "date": dts[j], "bars_ago": N - 1 - j,
                        "text": f"🔓 كسر مقاومة {lvl:.2f} (قمة {dts[p[0]]}) بإغلاق فوقها يوم {dts[j]}، والسعر لسه فوقها"})
            got += 1
            if got >= 2:
                break
        return out
    except Exception:
        return []
