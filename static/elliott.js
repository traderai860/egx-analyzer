/* ===== نماذج التصحيحات التسعة — الفصل الرابع =====
   الزجزاج · الفلات المنتظم · الفلات الممتد · الفلات الجاري · المثلث المتقلص ·
   المثلث المتسع · المثلث الحاجز · التركيب المزدوج W-X-Y · التركيب الثلاثي W-X-Y-X-Z

   الحكم في النموذج هو شروط الصندوق (البنية + شرط B + شرط C + الفارق) من أرقام الشموع نفسها،
   مش الشكل بالعين: نسب ارتداد B من A، وهل C عدّت نهاية A ولا وقفت قبلها، وهل الضلعين بيتقاربوا
   ولا بيتباعدوا، وهل B و D على مستوى واحد. اللي شروطه مش متحققة مايتقالش عليه نموذج. */
(function () {
  'use strict';

  var NAMES = {
    zigzag: 'زجزاج',
    flat_regular: 'فلات منتظم',
    flat_expanded: 'فلات ممتد',
    flat_running: 'فلات جاري',
    triangle_contracting: 'مثلث متقلص',
    triangle_expanding: 'مثلث متسع',
    triangle_barrier: 'مثلث حاجز',
    combo_double: 'تركيب مزدوج W-X-Y',
    combo_triple: 'تركيب ثلاثي W-X-Y-X-Z'
  };
  var STRUCT = {
    zigzag: '5-3-5', flat_regular: '3-3-5', flat_expanded: '3-3-5', flat_running: '3-3-5',
    triangle_contracting: '3-3-3-3-3', triangle_expanding: '3-3-3-3-3', triangle_barrier: '3-3-3-3-3',
    combo_double: '7 موجات', combo_triple: '11 موجة'
  };
  /* عتبات الشروط — كل رقم هنا من صندوق في الفصل الرابع */
  var C = {
    thr: 1.5,          // أدنى ارتداد يعمل قمة/قاع: 1.5 ATR
    minPct: 0.012,     // أو 1.2% من السعر لو الـATR صغير
    zzMaxB: 0.90,      // الزجزاج: B ترتد أقل من 90% من A (وعمرها ما تتجاوز بدايتها)
    zzC: [0.60, 1.50], // الزجزاج: طول C النموذجي بالنسبة لـA (غالباً يساويها)
    zzMaxC: 2.00,      // وأقصى طول معقول لـC في الزجزاج
    frMinB: 0.90,      // الفلات المنتظم: B ترتد 90% من A على الأقل
    frMaxB: 1.05,      // وفوق 105% تخرج من المنتظم للممتد أو الجاري
    frC: [0.85, 1.65], // الفلات المنتظم: C عادة 100–165% من A
    frMaxC: 2.00,      // وأقصى طول معقول لـC في الفلات (فوق كده الحركة دافعة مش تصحيح)
    frShort: 0.12,     // المنتظم: C ممكن تقف قصيرة لحد 12% من A (زي مثال الكتاب 2002–2003)
    exMinB: 1.05,      // الفلات الممتد: B تتجاوز بداية A (عملياً أكثر من 105%)
    exMaxB: 1.65,      // وحتى 138% عادة
    exBeyond: 0.10,    // الممتد: C تتجاوز نهاية A تجاوزاً واضحاً (10% من A)
    exMaxC: 2.50,      // حد أقصى معقول لطول C في الفلات (فوق كده الحركة دافعة مش تصحيح)
    runShort: 0.02,    // الجاري: C تقف قبل نهاية A
    barTol: 0.04,      // الحاجز: B و D على مستوى واحد (4% من ارتفاع المثلث)
    triNarrow: 0.85,   // المتقلص: عرض C-D أضيق من A-B (تقارب واضح)
    triWiden: 1.15,    // المتسع: عرض C-D أوسع من A-B (تباعد واضح)
    xRetr: [0.25, 1.15], // التركيب: X ترتد جزءاً معتبراً من W
    netMax: 0.75,      // التصحيح لازم يكون جانبي: صافي الحركة ÷ مجموع أطوال الموجات ≤ 75%
    impTol4: 0.10,     // هامش تداخل الموجة 4 مع قمة 1 في اختبار الدافع (10% من طول 3)
    impTol3: 0.90,     // الموجة 3 تعتبر الأقصر لو أقصر من 90% من أقصر موجة دافعة
    impMinWave: 0.08,  // أصغر موجة في الدافع لازم تكون 8% من أطول موجة على الأقل (موجة من نفس الدرجة)
    extremeTol: 0.02,  // التركيب ما ينتهيش عند أعلى/أدنى سعر في النطاق (هامش 2%)
    minBars: 10,       // أقل عمر لنموذج بسيط
    minBarsTri: 18,    // أقل عمر لمثلث/تركيب
    minRange: 3.0,     // أقل ارتفاع للنموذج بالـATR (عشان ما نلقطش تذبذب أسبوع)
    minRangeTri: 4.0,
    subFrac: 0.12      // الموجة الفرعية المعتبرة = 12% من طول الموجة الأم
  };

  /* ---------- 1) القمم والقيعان ---------- */
  function atrArr(bars, n) {
    n = n || 14;
    var out = new Array(bars.length), tr, pc = bars.length ? bars[0].close : 0, acc = 0;
    for (var i = 0; i < bars.length; i++) {
      var b = bars[i];
      tr = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
      pc = b.close;
      if (i < n) { acc += tr; out[i] = acc / (i + 1); }
      else out[i] = (out[i - 1] * (n - 1) + tr) / n;
    }
    return out;
  }
  function thrArr(bars, atr, k, pct) {
    var out = new Array(bars.length);
    for (var i = 0; i < bars.length; i++) out[i] = Math.max(k * (atr[i] || 0), pct * bars[i].close);
    return out;
  }
  /* زجزاج: قمم وقيعان متبادلة، والانعكاس لازم يعدّي العتبة — مفيش نظرة للمستقبل */
  function zigzag(bars, thr, i0, i1) {
    var P = [], s = i0 == null ? 0 : i0, e = i1 == null ? bars.length - 1 : i1;
    if (e - s < 2) return P;
    var dir = 1, ext = bars[s].high, extI = s;
    for (var i = s + 1; i <= e; i++) {
      var b = bars[i], t = typeof thr === 'function' ? thr(i) : thr;
      if (dir === 1) {
        if (b.high >= ext) { ext = b.high; extI = i; }
        if (ext - b.low >= t) { P.push({ i: extI, p: ext, k: 'H' }); dir = -1; ext = b.low; extI = i; }
      } else {
        if (b.low <= ext) { ext = b.low; extI = i; }
        if (b.high - ext >= t) { P.push({ i: extI, p: ext, k: 'L' }); dir = 1; ext = b.high; extI = i; }
      }
    }
    P.push({ i: extI, p: ext, k: dir === 1 ? 'H' : 'L', live: true });   // الطرف اللي لسه شغال
    return P;
  }

  /* الموجات الفرعية بين نقطتين = عمود «البنية» (A خمس موجات ولا ثلاث).
     بتتحسب بدرجة أدق (نص مقياس الموجة الأم)، فالموجة الداخلية لازم تكون معتبرة
     بالنسبة للموجة الأم وللضوضاء اليومية مع بعض. */
  function waves(ctx, i0, i1, k) {
    var key = 'w' + i0 + ':' + i1 + ':' + k;
    if (ctx.memo[key] != null) return ctx.memo[key];
    var kk = k / 2;
    var thr = function (i) { return Math.max(kk * ctx.atr[i], C.minPct * kk * ctx.bars[i].close); };
    var P2 = zigzag(ctx.bars, thr, i0, i1), n = 0;
    for (var j = 0; j < P2.length; j++) if (P2[j].i > i0 + 1 && P2[j].i < i1 - 1) n++;
    ctx.memo[key] = n + 1;
    return ctx.memo[key];
  }

  /* ---------- 1.5) اختبار الدافع قبل أي تسمية تصحيحية ----------
     الحركة اللي بتعدّي اختبار الدافع (خمس موجات بالقواعد الثلاث) ما تتسماش تصحيح
     مهما كان شكلها الداخلي: الموجة 2 ما تتجاوزش بداية 1، والموجة 3 مش الأقصر،
     والموجة 4 ما تتداخلش مع قمة 1 (بهامش 10% من طول الموجة 3 لضجيج البيانات). */
  function impulseFit(ctx, i0, p0, i1, p5, k0) {
    var key = 'imp' + i0 + ':' + i1;
    if (ctx.memo[key] != null) return ctx.memo[key];
    var d = p5 > p0 ? 1 : -1, res = false;
    /* اختبار الدافع: بندور على الدرجة اللي المدى فيها خمس موجات بالظبط
       (أربع نقاط تحوّل جوّه). عند الدرجة دي بنطبّق القواعد الثلاث.
       لو مفيش درجة كده، يبقى مفيش قراءة دافعة — والنموذج يفضل تصحيح. */
    /* من الأدق للأوسع: أول درجة يوصل فيها عدد نقاط التحوّل الداخلية 4 بالظبط
       هي الدرجة اللي المدى فيها خمس موجات — عندها بنطبّق القواعد. */
    var scales = [0.4, 0.55, 0.75, 1.0, 1.4, 2.0, 3.0, 5.0];
    for (var si = 0; si < scales.length; si++) {
      var kk = k0 * scales[si];
      var thr = function (i) { return Math.max(kk * ctx.atr[i], C.minPct * kk * ctx.bars[i].close); };
      var P2 = zigzag(ctx.bars, thr, i0, i1), inner = [];
      for (var j = 0; j < P2.length; j++) if (P2[j].i > i0 + 1 && P2[j].i < i1 - 1) inner.push(P2[j]);
      if (inner.length > 8) continue;                                  /* لسه مفصّل أوي — نوسّع */
      if (inner.length < 4) break;                                     /* أوسع من كده: مفيش خمس موجات */
      if (inner.length === 4) {
        if (isImpulse([p0, inner[0].p, inner[1].p, inner[2].p, inner[3].p, p5], d)) { res = true; break; }
        continue;
      }
      /* بين 5 و8 نقاط: بنجرّب كل تقسيم لأربع نقاط، بشرط إن مفيش قمة/قاع متجاهَل
         يخرج بره النطاق السعري للجزء اللي هو فيه (يعني التقسيم بيغطي الحركة فعلاً). */
      var n = inner.length, ok = false;
      for (var b1 = 0; b1 < n - 3 && !ok; b1++)
        for (var b2 = b1 + 1; b2 < n - 2 && !ok; b2++)
          for (var b3 = b2 + 1; b3 < n - 1 && !ok; b3++)
            for (var b4 = b3 + 1; b4 < n && !ok; b4++) {
              var use = [b1, b2, b3, b4];
              var qp = [p0, inner[b1].p, inner[b2].p, inner[b3].p, inner[b4].p, p5];
              if (!isImpulse(qp, d)) continue;
              var qi = [i0, inner[b1].i, inner[b2].i, inner[b3].i, inner[b4].i, i1];
              var clean = true;
              for (var seg = 0; seg < 5 && clean; seg++) {
                var lo = Math.min(qp[seg], qp[seg + 1]), hi = Math.max(qp[seg], qp[seg + 1]);
                var tol = 0.05 * Math.abs(qp[seg + 1] - qp[seg]);
                for (var u = 0; u < n; u++) {
                  if (use.indexOf(u) >= 0) continue;
                  if (inner[u].i <= qi[seg] || inner[u].i >= qi[seg + 1]) continue;
                  if (inner[u].p < lo - tol || inner[u].p > hi + tol) { clean = false; break; }
                }
              }
              if (clean) ok = true;
            }
      if (ok) { res = true; break; }
    }
    ctx.memo[key] = res;
    return res;
  }
  /* القواعد الثلاث على خمس نقاط موجية */
  function isImpulse(q, d) {
    var l = [q[1] - q[0], q[2] - q[1], q[3] - q[2], q[4] - q[3], q[5] - q[4]];
    var sgn = [1, -1, 1, -1, 1];
    for (var i = 0; i < 5; i++) if (d * l[i] * sgn[i] <= 0) return false;      // الاتجاهات متبادلة صح
    if (d * (q[2] - q[0]) <= 0) return false;                                   // 2 ما تتجاوزش بداية 1
    var a1 = Math.abs(l[0]), a3 = Math.abs(l[2]), a5 = Math.abs(l[4]);
    if (a3 < C.impTol3 * Math.min(a1, a5)) return false;                        // 3 مش الأقصر
    var overlap = d * (q[1] - q[4]);                                            // تداخل 4 مع قمة 1
    if (overlap > C.impTol4 * a3) return false;
    var mx = Math.max(a1, a3, a5, Math.abs(l[1]), Math.abs(l[3]));
    var mn = Math.min(a1, a3, a5, Math.abs(l[1]), Math.abs(l[3]));
    if (mn < C.impMinWave * mx) return false;                                   // موجة صغيرة أوي مش من نفس الدرجة
    return true;
  }
  /* جانبية: صافي الحركة صغير بالنسبة لمجموع أطوال الموجات */
  function netRatio(pts) {
    var sum = 0;
    for (var i = 1; i < pts.length; i++) sum += Math.abs(pts[i] - pts[i - 1]);
    if (!(sum > 0)) return 1;
    return Math.abs(pts[pts.length - 1] - pts[0]) / sum;
  }
  /* التركيب ما ينتهيش عند أعلى أو أدنى سعر في النطاق كله (ده نهاية ترند مش تصحيح) */
  function atExtreme(ctx, i0, i1, pend) {
    var hi = -Infinity, lo = Infinity;
    for (var i = i0; i < ctx.bars.length; i++) {
      if (ctx.bars[i].high > hi) hi = ctx.bars[i].high;
      if (ctx.bars[i].low < lo) lo = ctx.bars[i].low;
    }
    return pend >= hi * (1 - C.extremeTol) || pend <= lo * (1 + C.extremeTol);
  }

  /* ---------- 2) التصحيح البسيط A-B-C ---------- */
  function simple(P, a, ctx) {
    if (a + 3 >= P.length) return null;
    var p0 = P[a].p, p1 = P[a + 1].p, p2 = P[a + 2].p, p3 = P[a + 3].p;
    var d = p1 > p0 ? 1 : (p1 < p0 ? -1 : 0);
    if (!d) return null;
    var A = Math.abs(p1 - p0), B = Math.abs(p2 - p1), Cc = Math.abs(p3 - p2);
    if (!(A > 0 && B > 0 && Cc > 0)) return null;
    var retrB = B / A;               // ارتداد B من A
    var beyond = d * (p3 - p1);      // >0: C عدّت نهاية A
    var rC = Cc / A;
    /* الشروط الصارمة: ارتداد B، وهل C عدّت نهاية A ولا وقفت قبلها.
       أطوال C النموذجية في الكتاب («غالباً») بتدخل في ترتيب النموذج مش في وجوده. */
    var kind = null, why = '';
    if (retrB < C.zzMaxB) {                                   // شرط B في الزجزاج: B جوه نطاق A
      if (beyond > 0 && rC <= C.zzMaxC) kind = 'zigzag';
      else why = 'الزجزاج لازم C تتجاوز نهاية A';
    } else if (retrB <= C.frMaxB) {                            // الفلات المنتظم: B عند بداية A أو قريباً منها
      if (beyond >= -C.frShort * A && rC <= C.frMaxC) kind = 'flat_regular';
      else why = 'C بعيدة تحت نهاية A — مش فلات منتظم';
    } else if (retrB <= C.exMaxB) {                            // ممتد أو جاري: B عدّت بداية A
      if (beyond > C.exBeyond * A && rC <= C.exMaxC) kind = 'flat_expanded';
      else if (beyond < -C.runShort * A) kind = 'flat_running';
      else why = 'C عند نهاية A بالظبط — مش ممتد ولا جاري';
    } else why = 'B أطول من 165% من A';

    var k = ctx.k;
    var wA = waves(ctx, P[a].i, P[a + 1].i, k);
    var wB = waves(ctx, P[a + 1].i, P[a + 2].i, k);
    var wC = waves(ctx, P[a + 2].i, P[a + 3].i, k);
    var facts = { retrB: retrB, rC: rC, beyond: beyond / A, subA: wA, subB: wB, subC: wC };
    if (!kind) return { rej: why, facts: facts };
    /* البنية من الصندوق: الزجزاج A و C دافعين (5 موجات) و B تصحيح ثلاثي،
       والفلات A ثلاثية و B ثلاثية و C خمس. الهامش ±1 لضجيج البيانات. */
    var exact, near;
    if (kind === 'zigzag') {
      exact = (wA === 5 && wB === 3 && wC === 5);
      near = (wA >= 4 && wA <= 6) && (wB >= 2 && wB <= 4) && (wC >= 4 && wC <= 6);
    } else {
      exact = (wA === 3 && wB === 3 && wC === 5);
      near = (wA >= 2 && wA <= 4) && (wB >= 2 && wB <= 4) && (wC >= 4 && wC <= 6);
    }
    /* قبل التسمية: لو المدى نفسه دافع، أو الحركة ماشية في اتجاه واحد، مفيش تصحيح */
    if (impulseFit(ctx, P[a].i, p0, P[a + 3].i, p3, ctx.k)) return { rej: 'المدى دافع (خمس موجات بالقواعد)' };
    var nr = netRatio([p0, p1, p2, p3]);
    if (nr > C.netMax) return { rej: 'الحركة مش جانبية: صافي/مجموع = ' + nr.toFixed(2) };
    var lenOk = kind === 'zigzag' ? (rC >= C.zzC[0] && rC <= C.zzC[1]) : (rC >= C.frC[0] && rC <= C.frC[1]);
    return { kind: kind, s: a, e: a + 3, facts: facts, structOk: exact,
             quality: (exact ? 2 : (near ? 1 : 0)) + (lenOk ? 1 : 0) };
  }

  /* ---------- 3) المثلث A-B-C-D-E ---------- */
  function triangle(P, a, ctx) {
    if (a + 5 >= P.length) return null;
    var q = [], j;
    for (j = 0; j <= 5; j++) q.push(P[a + j].p);
    var d = q[1] > q[0] ? 1 : (q[1] < q[0] ? -1 : 0);
    if (!d) return null;
    /* صلاحية الأصل: B مايتجاوزش نقطة الأصل. لو B عدّاها يبقى الأصل قبل كده، والموجة الأولى
       جزء من الدفعة اللي قبله مش من التصحيح. بنرفض النموذج، والمسح بيلاقي الأصل الصح عند
       التحوّل اللي بعده (نهاية الدفعة السابقة) بدل ما نرسم أصل غلط. */
    if (d * (q[2] - q[0]) < 0) return null;
    var hi = Math.max.apply(null, q), lo = Math.min.apply(null, q), rng = hi - lo;
    if (!(rng > 0)) return null;
    var cVsA = d * (q[3] - q[1]), dVsB = d * (q[4] - q[2]), eVsC = d * (q[5] - q[3]);
    var contract = cVsA < 0 && dVsB > 0 && eVsC < 0;   // C لا تتجاوز نهاية A، D لا تتجاوز نهاية B، E لا تتجاوز نهاية C
    var expand = cVsA > 0 && dVsB < 0 && eVsC > 0;     // كل موجة تتجاوز نهاية اللي قبلها في اتجاهها
    var wAB = Math.abs(q[1] - q[2]), wCD = Math.abs(q[3] - q[4]);
    var narrow = wAB > 0 ? wCD / wAB : 0;
    var kind = null;
    if (contract && narrow <= C.triNarrow) {
      kind = Math.abs(q[2] - q[4]) <= C.barTol * rng ? 'triangle_barrier' : 'triangle_contracting';
    } else if (expand && narrow >= C.triWiden) kind = 'triangle_expanding';
    if (!kind) return null;
    var subs5 = [], ok = 0, j2;
    for (j2 = 1; j2 <= 5; j2++) {
      var w = waves(ctx, P[a + j2 - 1].i, P[a + j2].i, ctx.k);
      subs5.push(w);
      if (w >= 2 && w <= 4) ok++;                 // 3-3-3-3-3: كل موجة ثلاثية
    }
    return {
      kind: kind, s: a, e: a + 5, running: kind === 'triangle_contracting' && d * (q[2] - q[0]) < 0,
      facts: { wAB: wAB, wCD: wCD, narrow: narrow, bOutside: d * (q[2] - q[0]) < 0, subs: subs5 },
      structOk: ok === 5, quality: ok === 5 ? 2 : (ok >= 3 ? 1 : 0)
    };
  }

  /* كل التصحيحات اللي تبدأ عند النقطة a (بسيط ينتهي عند a+3، مثلث ينتهي عند a+5) */
  function slots(P, a, ctx) {
    var out = [], s = simple(P, a, ctx), t = triangle(P, a, ctx);
    if (s && s.kind) out.push(s);
    if (t) out.push(t);
    return out;
  }

  /* ---------- 4) التركيبات W-X-Y و W-X-Y-X-Z ----------
     التركيب = تصحيحان بسيطان (أو ثلاثة) كل واحد متحقق بشروطه لوحده، بينهم ربط X تصحيح.
     العدد اللي بيميّزه عن التصحيح البسيط: 7 موجات للمزدوج و11 للثلاثي (3 لكل تصحيح + الربط). */
  function combos(P, ctx) {
    var out = [], a, W, X, Y, X2, Z, wd, Wsz, rX, ys, zs, k5, zig, tri;
    function simpleAt(b) { var r = simple(P, b, ctx); return r && r.kind ? r : null; }
    for (a = 0; a + 9 < P.length; a++) {
      var d0 = P[a + 1].p > P[a].p ? 1 : -1;
      /* نفس شرط الأصل: W ونهاية الموجة اللي بعدها مايتجاوزوش نقطة الأصل */
      if (d0 * (P[a + 3].p - P[a].p) < 0) continue;
      if (d0 * (P[a + 6].p - P[a].p) < 0) continue;
      W = simpleAt(a); if (!W) continue;
      X = simpleAt(a + 3); if (!X) continue;
      /* التركيب تصحيح: لازم المدى يكون جانبي، ومش دافع، ومش بينتهي عند أعلى/أدنى سعر في النطاق */
      if (impulseFit(ctx, P[a].i, P[a].p, P[a + 6].i, P[a + 6].p, ctx.k)) continue;
      if (netRatio([P[a].p, P[a + 1].p, P[a + 2].p, P[a + 3].p, P[a + 4].p, P[a + 5].p, P[a + 6].p]) > C.netMax) continue;
      if (atExtreme(ctx, P[a].i, P[a + 6].i, P[a + 6].p)) continue;
      wd = P[a + 3].p > P[a].p ? 1 : -1;
      if ((P[a + 6].p > P[a + 3].p ? 1 : -1) !== -wd) continue;          // X عكس W
      Wsz = Math.abs(P[a + 3].p - P[a].p);
      if (!(Wsz > 0)) continue;
      rX = Math.abs(P[a + 6].p - P[a + 3].p) / Wsz;
      if (rX < C.xRetr[0] || rX > C.xRetr[1]) continue;                  // X ترتد جزءاً معتبراً من W
      ys = slots(P, a + 6, ctx);
      for (var yi = 0; yi < ys.length; yi++) {
        Y = ys[yi];
        if ((P[Y.e].p > P[a + 6].p ? 1 : -1) !== wd) continue;           // Y في اتجاه W
        if (impulseFit(ctx, P[a].i, P[a].p, P[Y.e].i, P[Y.e].p, ctx.k)) continue;
        if (netRatio([P[a].p, P[a + 1].p, P[a + 2].p, P[a + 3].p, P[a + 4].p, P[a + 5].p, P[a + 6].p,
                      P[a + 7].p, P[a + 8].p, P[Y.e].p]) > C.netMax) continue;
        if (atExtreme(ctx, P[a].i, P[Y.e].i, P[Y.e].p)) continue;        // مش نهاية ترند
        k5 = [W.kind, X.kind, Y.kind];
        zig = k5.filter(function (k) { return k === 'zigzag'; }).length;
        if (zig > 1) continue;                                           // مفيش أكتر من زجزاج واحد
        if (Y.kind.indexOf('triangle') === 0 && zig > 0) continue;        // والمثلث آخر التركيب
        out.push({
          kind: 'combo_double', s: a, e: Y.e,
          parts: [W, X, Y],
          facts: { xRetr: rX, kinds: k5, parts: k5.map(function (k) { return NAMES[k]; }) },
          quality: 1 + [W, X, Y].filter(function (r) { return r.structOk; }).length
        });
        /* ثلاثي: W-X-Y-X-Z */
        X2 = simpleAt(Y.e); if (!X2) continue;
        if ((P[Y.e + 3].p > P[Y.e].p ? 1 : -1) !== -wd) continue;
        var Ysz = Math.abs(P[Y.e].p - P[a + 6].p);
        if (!(Ysz > 0)) continue;
        var rX2 = Math.abs(P[Y.e + 3].p - P[Y.e].p) / Ysz;
        if (rX2 < C.xRetr[0] || rX2 > C.xRetr[1]) continue;
        zs = slots(P, Y.e + 3, ctx);
        for (var zi = 0; zi < zs.length; zi++) {
          Z = zs[zi];
          if ((P[Z.e].p > P[Y.e + 3].p ? 1 : -1) !== wd) continue;
          if (impulseFit(ctx, P[a].i, P[a].p, P[Z.e].i, P[Z.e].p, ctx.k)) continue;
          if (atExtreme(ctx, P[a].i, P[Z.e].i, P[Z.e].p)) continue;
          k5 = [W.kind, X.kind, Y.kind, X2.kind, Z.kind];
          tri = k5.filter(function (k) { return k.indexOf('triangle') === 0; }).length;
          if (tri > 1) continue;                                          // المثلث ما يتكررش
          if (tri === 1 && Z.kind.indexOf('triangle') !== 0) continue;     // ولازم يقع آخراً
          if (k5.filter(function (k) { return k === 'zigzag'; }).length > 1) continue;
          out.push({
            kind: 'combo_triple', s: a, e: Z.e, parts: [W, X, Y, X2, Z],
            facts: { xRetr: rX, xRetr2: rX2, kinds: k5, parts: k5.map(function (k) { return NAMES[k]; }) },
            quality: 1 + [W, X, Y, X2, Z].filter(function (r) { return r.structOk; }).length
          });
          break;
        }
      }
    }
    return out;
  }

  /* ---------- 5) الكشف الكامل ---------- */
  /* الدرجات: نفس الشروط بتتطبق على أكتر من مقياس للموجة (1.5 / 3 / 6 ATR).
     الموجة في إليوت درجات — التصحيح الكبير على اليومي بيبان على المقياس الواسع،
     والجزء الجوهري منه على المقياس الضيق. من غير كده هنلاقي الزجزاج الصغير بس. */
  var DEGREES = [
    { k: 1.5, label: 'درجة صغيرة' },
    { k: 2.5, label: 'درجة صغيرة' },
    { k: 3.5, label: 'درجة متوسطة' },
    { k: 4.5, label: 'درجة متوسطة' },
    { k: 6.0, label: 'درجة كبيرة' },
    { k: 8.0, label: 'درجة كبيرة' }
  ];

  function detectOne(bars, atr, deg) {
    var thr = thrArr(bars, atr, deg.k, C.minPct * (deg.k / C.thr));
    var P = zigzag(bars, function (i) { return thr[i]; });
    /* الموجة اللي لسه شغالة: آخر نقطة حية في الزيج زاج هي طرف الحركة الحالية، والتحوّل
       اللي بعدها لسه ما اتكوّنش. بنضيفه كنقطة «قيد التكوين» من أقصى/أدنى سعر بعدها،
       بشرط إن الحركة عدّت 15% من عتبة الدرجة — كده المثلث الشغال بيظهر بـ ٠+A-B-C-D-E
       وآخر نقطة معلّمة إنها لسه بتتكوّن، ومش بنخترع نقطة من ولا حاجة. */
    var lp = P[P.length - 1];
    if (lp && lp.live && lp.i < bars.length - 1) {
      var want = lp.k === 'H' ? -1 : 1, ext = null, extI = -1, i2, b2;
      for (i2 = lp.i + 1; i2 < bars.length; i2++) {
        b2 = bars[i2];
        if (want < 0 ? (ext === null || b2.low < ext) : (ext === null || b2.high > ext)) {
          ext = want < 0 ? b2.low : b2.high; extI = i2;
        }
      }
      if (extI > lp.i && Math.abs(ext - lp.p) >= 0.10 * thr[extI]) {
        P.push({ i: extI, p: ext, k: want < 0 ? 'L' : 'H', live: true, forming: true });
      }
    }
    if (P.length < 4) return { patterns: [], pivots: P };
    var ctx = { bars: bars, atr: atr, memo: {}, k: deg.k };
    var res = [], a, s, t, i;

    function push(r) {
      var lo = Infinity, hi = -Infinity, j;
      for (j = r.s; j <= r.e; j++) { lo = Math.min(lo, P[j].p); hi = Math.max(hi, P[j].p); }
      r.rangeATR = (hi - lo) / (atr[P[r.s].i] || 1);
      r.name = NAMES[r.kind]; r.structure = STRUCT[r.kind];
      r.deg = deg.label; r.degK = deg.k;
      r.i0 = P[r.s].i; r.i1 = P[r.e].i;
      res.push(r);
    }

    for (a = 0; a + 3 < P.length; a++) {
      s = simple(P, a, ctx);
      if (s && s.kind && P[s.e].i - P[s.s].i >= C.minBars) push(s);
      if (a + 5 < P.length) {
        t = triangle(P, a, ctx);
        if (t && P[t.e].i - P[t.s].i >= C.minBarsTri) push(t);
      }
    }
    var cm = combos(P, ctx);
    for (i = 0; i < cm.length; i++) if (P[cm[i].e].i - P[cm[i].s].i >= C.minBarsTri) push(cm[i]);

    res = res.filter(function (r) {
      var need = r.kind.indexOf('triangle') === 0 || r.kind.indexOf('combo') === 0 ? C.minRangeTri : C.minRange;
      return r.rangeATR >= need;
    });

    /* الترقيم: A-B-C للبسيط، A-B-C-D-E للمثلث، W-X-Y و W-X-Y-X-Z للتركيب */
    res.forEach(function (r) {
      var pts = [], labels = [], j;
      for (j = r.s; j <= r.e; j++) pts.push({ i: P[j].i, t: bars[P[j].i].time, p: P[j].p, k: P[j].k });
      /* نقطة البداية بتتعلم ٠ زي أشكال الفصل الرابع، والموجات على نهاياتها:
         A-B-C للبسيط، A-B-C-D-E للمثلث، W-X-Y و W-X-Y-X-Z للتركيب. */
      labels.push({ k: '0', at: 0 });
      if (r.kind.indexOf('combo') === 0) {
        var seq = r.kind === 'combo_double' ? ['W', 'X', 'Y'] : ['W', 'X', 'Y', 'X', 'Z'];
        for (j = 0; j < r.parts.length; j++) labels.push({ k: seq[j], at: r.parts[j].e - r.s });
      } else {
        var abc = ['A', 'B', 'C', 'D', 'E'];
        for (j = 1; j <= r.e - r.s; j++) labels.push({ k: abc[j - 1], at: j });
      }
      r.pts = pts; r.labels = labels;
      r.start = bars[pts[0].i].time; r.end = bars[pts[pts.length - 1].i].time;
      r.bars = pts[pts.length - 1].i - pts[0].i + 1;
      r.live = !!P[r.e].live;
      r.score = r.quality + Math.min(3, r.rangeATR / 4) + (r.live ? 0.5 : 0);
    });
    return { patterns: res, pivots: P };
  }

  function detect(bars, opt) {
    opt = opt || {};
    if (!bars || bars.length < 60) return { patterns: [], pivots: [], note: 'شموع قليلة' };
    var atr = atrArr(bars, 14);
    var degs = opt.degrees || DEGREES, all = [], piv = [], d, out;
    for (d = 0; d < degs.length; d++) {
      out = detectOne(bars, atr, degs[d]);
      all = all.concat(out.patterns);
      if (!piv.length) piv = out.pivots;      /* أضيق درجة هي اللي بترسم القمم والقيعان */
    }
    /* نفس النموذج على نفس الموجات ما يتكررش (الدرجات بتلتقي عند الموجات الكبيرة) */
    var keep = [];
    all.sort(function (x, y) { return y.score - x.score; });
    all.forEach(function (r) {
      for (var j = 0; j < keep.length; j++) {
        var o = keep[j];
        if (o.kind !== r.kind) continue;
        var span = Math.max(4, r.i1 - r.i0);
        /* نفس النموذج على نفس الموجات بالظبط (درجتين متقاربتين) — مش أي تداخل */
        if (Math.abs(o.i0 - r.i0) <= 0.02 * span && Math.abs(o.i1 - r.i1) <= 0.02 * span) return;
      }
      keep.push(r);
    });
    keep.sort(function (x, y) { return y.i1 - x.i1 || y.score - x.score; });
    return { patterns: keep, pivots: piv };
  }

  /* اختيار اللي يترسم: الأحدث والأقوى، ومن غير ما نموذجين يتشاركوا نفس الموجات */
  function select(out, max) {
    var arr = (out.patterns || []).slice().sort(function (a, b) { return b.i1 - a.i1 || b.score - a.score; });
    var pick = [], used = [], i, j, clash;
    for (i = 0; i < arr.length && pick.length < max; i++) {
      clash = false;
      for (j = 0; j < used.length; j++) if (!(arr[i].i1 < used[j][0] || arr[i].i0 > used[j][1])) { clash = true; break; }
      if (clash) continue;
      used.push([arr[i].i0, arr[i].i1]); pick.push(arr[i]);
    }
    return pick;
  }

  var API = { detect: detect, select: select, NAMES: NAMES, STRUCT: STRUCT, CFG: C };
  API._int = { zigzag: zigzag, atrArr: atrArr, thrArr: thrArr, waves: waves, simple: simple, triangle: triangle, combos: combos, detectOne: detectOne, impulseFit: impulseFit, isImpulse: isImpulse, netRatio: netRatio, atExtreme: atExtreme };

  /* في المتصفح: الرسم واللوحة والمفتاح. في الاختبار (node) بنصدّر الدوال بس. */
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    return;
  }

  /* ================= الرسم على الشارت ================= */
  var COL = {
    zigzag: '#ab47bc', flat_regular: '#7e57c2', flat_expanded: '#5c6bc0', flat_running: '#42a5f5',
    triangle_contracting: '#ffa726', triangle_expanding: '#ff7043', triangle_barrier: '#ffca28',
    combo_double: '#26a69a', combo_triple: '#26c6da'
  };
  var defCfg = { max: 2 };
  var cfg = Object.assign({}, defCfg, (function () { try { return LS('egx_ell', {}) } catch (e) { return {} } })());
  var save = function () { try { SV('egx_ell', cfg) } catch (e) {} };
  var on = function () { try { return !!(S.tgl && S.tgl.ell) } catch (e) { return false } };
  var cache = { key: '', out: null };

  function keyOf() {
    var B = S.bars || [];
    return [S.sym, S.tf, B.length, B.length ? B[B.length - 1].time : 0].join('|');
  }
  function run() {
    var k = keyOf();
    if (cache.key === k && cache.out) return cache.out;
    var out;
    try { out = detect(S.bars || []); } catch (e) { out = { patterns: [], pivots: [], err: '' + e }; }
    cache.key = k; cache.out = out;
    return out;
  }
  function recent() {
    var out = run(), B = S.bars || [], n = B.length;
    if (!n) return [];
    var arr = out.patterns.filter(function (p) { return p.i1 >= n - 400; });
    return select({ patterns: arr }, Math.max(1, Math.min(3, cfg.max || 2)));
  }

  function Xof(i) { try { var b = S.bars[i]; if (!b) return null; return X(b.time); } catch (e) { return null; } }
  function Yof(p) { try { var y = Y(p); return (y == null || !isFinite(y)) ? null : y; } catch (e) { return null; } }

  function draw(c) {
    if (!on() || !S.bars || !S.bars.length) return;
    var list = recent();
    if (!list.length) return;
    var W = paneW(), H = paneH(), j;
    c.save(); c.beginPath(); c.rect(0, 0, W, H); c.clip(); c.direction = 'ltr';

    /* مرحلة أولى: نحسب مكان كل علامة في كل النماذج قبل الرسم، عشان اسم نموذج
       ما يغطّيش علامة في نموذج تاني مرسوم على نفس الشارت. */
    function freeBox(bx, by, bw, bh, list2) {
      for (var q = 0; q < list2.length; q++) {
        var o = list2[q];
        if (bx < o[0] + o[2] && bx + bw > o[0] && by < o[1] + o[3] && by + bh > o[1]) return false;
      }
      return true;
    }
    var geo = [], allLabels = [];
    list.forEach(function (p) {
      var xs = [], ys = [], ok = true;
      for (j = 0; j < p.pts.length; j++) {
        var x = Xof(p.pts[j].i), y = Yof(p.pts[j].p);
        if (x == null || y == null) { ok = false; break; }
        xs.push(x); ys.push(y);
      }
      if (!ok) { geo.push(null); return; }
      var boxes = [];
      p.labels.forEach(function (L) {
        var i = L.at, x = xs[i], y = ys[i];
        if (x == null || x < -20 || x > W + 20) { boxes.push(null); return; }
        var up = p.pts[i].k === 'H', w = 16, h = 15;
        var bx = Math.min(Math.max(2, x - w / 2), W - w - 2);
        var by = Math.min(Math.max(2, (up ? y - 15 : y + 15) - h / 2), H - h - 2);
        for (var t = 0; t < 8 && !freeBox(bx, by, w, h, allLabels); t++) {
          by += (up ? -1 : 1) * (h + 3);                       /* زحزحة رأسية لو العلامة واقعة على غيرها */
          by = Math.min(Math.max(2, by), H - h - 2);
        }
        var b = [bx, by, w, h];
        boxes.push(b); allLabels.push(b);
      });
      geo.push({ xs: xs, ys: ys, boxes: boxes });
    });

    var nameBoxes = [];
    list.forEach(function (p, pi) {
      var g = geo[pi]; if (!g) return;
      var xs = g.xs, ys = g.ys, col = COL[p.kind] || '#ab47bc';
      c.strokeStyle = col; c.lineWidth = 2; c.lineJoin = 'round';
      c.beginPath(); c.moveTo(xs[0], ys[0]);
      for (j = 1; j < xs.length; j++) c.lineTo(xs[j], ys[j]);
      c.stroke();
      for (j = 0; j < xs.length; j++) {
        if (xs[j] < -20 || xs[j] > W + 20) continue;
        c.fillStyle = '#131722'; c.strokeStyle = col; c.lineWidth = 1.6;
        c.beginPath(); c.arc(xs[j], ys[j], 3, 0, 7); c.fill(); c.stroke();
      }
      /* خطوط متقطعة عند بداية A ونهايتها (زي أشكال الكتاب) */
      if (p.kind.indexOf('triangle') !== 0 && p.kind.indexOf('combo') !== 0) {
        [0, 1].forEach(function (k) {
          var y = ys[k]; if (y == null) return;
          c.save(); c.setLineDash([4, 4]); c.strokeStyle = col; c.globalAlpha = .45; c.lineWidth = 1;
          c.beginPath(); c.moveTo(Math.max(0, xs[0] - 40), y); c.lineTo(Math.min(W, xs[xs.length - 1] + 40), y);
          c.stroke(); c.restore();
        });
      }
      /* الترقيم */
      c.font = 'bold 12px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
      p.labels.forEach(function (L, li) {
        var b = g.boxes[li]; if (!b) return;
        c.fillStyle = col; c.globalAlpha = .92;
        c.beginPath(); c.rect(b[0], b[1], b[2], b[3]); c.fill(); c.globalAlpha = 1;
        c.fillStyle = '#0b0e14'; c.fillText(L.k, b[0] + b[2] / 2, b[1] + b[3] / 2 + 1);
      });
      /* اسم النموذج + أرقام الشروط في أول مكان فاضي حوالين النموذج */
      var txt = p.name + (p.running ? ' (جاري)' : '') + ' · ' + p.structure;
      var f = p.facts || {};
      if (f.retrB != null) txt += ' · B ' + Math.round(f.retrB * 100) + '% من A · C ' + Math.round(f.rC * 100) + '%';
      else if (f.narrow != null) txt += ' · عرض C-D ' + Math.round(f.narrow * 100) + '% من A-B';
      else if (f.xRetr != null) txt += ' · X ' + Math.round(f.xRetr * 100) + '% من W';
      c.font = 'bold 11px system-ui'; c.textAlign = 'left'; c.textBaseline = 'top';
      var tw = c.measureText(txt).width + 12, th = 17;
      var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
      var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
      var cx = (minX + maxX) / 2;
      var cands = [
        [cx - tw / 2, minY - th - 9],                                  /* فوق أعلى نقطة */
        [cx - tw / 2, maxY + 11],                                      /* تحت أقل نقطة */
        [maxX + 14, ys[ys.length - 1] - th / 2],                       /* يمين آخر نقطة */
        [minX - tw - 14, ys[0] - th / 2],                              /* شمال أول نقطة */
        [cx - tw / 2, minY - 2 * th - 16],
        [cx - tw / 2, maxY + th + 18]
      ];
      var bx = 2, by = 2, placed = false;
      for (var ci = 0; ci < cands.length && !placed; ci++) {
        var qx = Math.min(Math.max(2, cands[ci][0]), Math.max(2, W - tw - 2));
        var qy = Math.min(Math.max(2, cands[ci][1]), Math.max(2, H - th - 2));
        if (freeBox(qx, qy, tw, th, allLabels) && freeBox(qx, qy, tw, th, nameBoxes)) { bx = qx; by = qy; placed = true; }
      }
      if (!placed) { bx = Math.min(Math.max(2, cx - tw / 2), Math.max(2, W - tw - 2)); by = Math.min(Math.max(2, minY - th - 9), Math.max(2, H - th - 2)); }
      nameBoxes.push([bx, by, tw, th]);
      c.globalAlpha = .9; c.fillStyle = '#1e222d'; c.fillRect(bx, by, tw, th); c.globalAlpha = 1;
      c.strokeStyle = col; c.lineWidth = 1; c.strokeRect(bx, by, tw, th);
      c.fillStyle = col; c.fillText(txt, bx + 6, by + 3);
    });
    c.restore();
  }

  /* ---------- لوحة النماذج ---------- */
  var css = document.createElement('style');
  css.textContent = '#ellpanel{position:absolute;left:62px;top:30px;z-index:8;width:340px;background:#1e222dee;border:1px solid var(--line,#2a2e39);' +
    'border-radius:8px;padding:9px;display:none;direction:rtl;font-size:12px;max-height:calc(100% - 60px);overflow:auto;color:#d1d4dc}' +
    '#ellpanel .hd{display:flex;justify-content:space-between;align-items:center;font-weight:700;margin-bottom:6px}' +
    '#ellpanel .it{border-top:1px solid #2a2e39;padding:5px 0}' +
    '#ellpanel .nm{font-weight:700}' +
    '#ellpanel .dt{color:#9aa4b2;font-size:11px}' +
    '#ellpanel .fx{color:#787b86;font-size:11px;line-height:1.7}' +
    '#ellpanel .x{background:#2a2e39;border:1px solid #363a45;color:#d1d4dc;border-radius:4px;width:22px;height:20px;cursor:pointer}' +
    '#ellpanel select{background:#2a2e39;border:1px solid #363a45;color:#d1d4dc;border-radius:5px;font-size:12px;padding:1px 4px}';
  document.head.appendChild(css);
  var box = document.createElement('div');
  box.id = 'ellpanel';
  var cw = document.getElementById('chartwrap');
  if (cw) cw.appendChild(box);

  function dstr(t) { try { return new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: TZ }) } catch (e) { return '' } }

  function renderPanel() {
    if (!box) return;
    var out = run();
    var near = (out.patterns || []).filter(function (p) { return p.i1 >= (S.bars.length - 400); });
    var arr = select({ patterns: near }, 8);
    var h = '<div class="hd"><span>🌊 نماذج التصحيحات (الفصل الرابع)</span><button class="x" id="ellx">×</button></div>' +
      '<div style="color:#9aa4b2;font-size:11px;margin-bottom:4px">' +
      (arr.length ? (S.sym || '') + ' · ' + (TFL[S.tf] || S.tf) + ' — ' + arr.length + ' نموذج قريب من آخر الشموع' +
        ' (من ' + (out.patterns || []).length + ' متحقق في التاريخ كله)' :
        'مفيش نموذج بشروط الفصل الرابع متحققة على الشموع دي') + '</div>' +
      '<div style="margin:4px 0 6px">يعرض على الشارت: <select id="ellmax">' +
      [1, 2, 3].map(function (n) { return '<option value="' + n + '"' + ((cfg.max || 2) === n ? ' selected' : '') + '>' + n + '</option>' }).join('') +
      '</select></div>';
    arr.slice(0, 10).forEach(function (p) {
      var f = p.facts || {}, fx = '';
      if (f.retrB != null) fx = 'B ترتد ' + Math.round(f.retrB * 100) + '% من A · C = ' + Math.round(f.rC * 100) + '% من A · البنية ' +
        f.subA + '-' + f.subB + '-' + f.subC + (p.structOk ? ' ✓' : '');
      else if (f.narrow != null) fx = 'عرض A-B ← C-D = ' + Math.round(f.narrow * 100) + '%' + (f.bOutside ? ' · B عدّت بداية A' : '') +
        ' · موجات ' + (f.subs || []).join('-');
      else if (f.kinds) fx = 'W ' + (NAMES[f.kinds[0]] || '') + ' · X ' + (NAMES[f.kinds[1]] || '') +
        ' · Y ' + (NAMES[f.kinds[2]] || '') + ' · X ترتد ' + Math.round(f.xRetr * 100) + '% من W';
      h += '<div class="it"><div class="nm" style="color:' + (COL[p.kind] || '#ab47bc') + '">' + p.name +
        (p.running ? ' (جاري)' : '') + ' · ' + p.structure + '</div>' +
        '<div class="dt">' + dstr(p.start) + ' ← ' + dstr(p.end) + ' · ' + p.bars + ' شمعة · ' + (p.deg || '') + (p.live ? ' · آخر موجة لسه شغالة' : '') + '</div>' +
        '<div class="fx">' + fx + '</div>' +
        '<div class="fx" dir="ltr" style="color:#9aa4b2;text-align:right">' + p.labels.map(function (L) {
          return L.k + ' ' + dstr(p.pts[L.at].t) + ' (' + (+p.pts[L.at].p).toFixed(2) + ')';
        }).join(' · ') + '</div></div>';
    });
    box.innerHTML = h;
    var x = document.getElementById('ellx'); if (x) x.onclick = function () { box.style.display = 'none'; };
    var m = document.getElementById('ellmax');
    if (m) m.onchange = function () { cfg.max = +m.value || 2; save(); renderPanel(); try { dirty = true } catch (e) {} };
  }

  /* ---------- مفتاح واحد للحالتين: لوحة المؤشرات + أيقونة Elliott wave ----------
     نفس المفتاح «نماذج التصحيحات» في المكانين، والحالة بتتخزن في localStorage
     زي باقي إعدادات الموقع (egx_tgl)، فأي واحد فيهم بيشغّل التاني. */
  function setOn(v) {
    v = !!v;
    try { S.tgl.ell = v; } catch (e) {}
    try { SV('egx_tgl', S.tgl); } catch (e) {}
    var cb = document.querySelector('#ind input[data-i="ell"]');
    if (cb) cb.checked = v;
    var row = document.querySelector('#flyout [data-ell]');
    if (row) flyRow(row);
    try { dirty = true; } catch (e) {}
    if (v && box && box.style.display !== 'block') { /* اللوحة تفتح بس من زرار ☰ */ }
    return v;
  }
  function isOn() { try { return !!(S.tgl && S.tgl.ell); } catch (e) { return false } }

  /* ---------- المفتاح في لوحة المؤشرات ---------- */
  function addToggle() {
    var host = document.getElementById('ind'); if (!host) return;
    if (host.querySelector('input[data-i="ell"]')) return;
    var lab = document.createElement('label');
    lab.innerHTML = '<input type="checkbox" data-i="ell"> 🌊 نماذج التصحيحات (إليوت) <button type="button" id="ellset" ' +
      'title="قائمة النماذج المتعرَّف عليها وأرقامها" style="background:#2a2e39;border:1px solid #363a45;border-radius:5px;color:#d1d4dc;font-size:12px;padding:0 5px;margin-inline-start:4px;cursor:pointer">☰</button>';
    host.appendChild(lab);
    var inp = lab.querySelector('input');
    inp.checked = isOn();
    inp.onchange = function () { setOn(inp.checked); if (inp.checked) { box.style.display = 'block'; renderPanel(); } };
    var g = lab.querySelector('#ellset');
    if (g) g.onclick = function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      box.style.display = box.style.display === 'block' ? 'none' : 'block';
      if (box.style.display === 'block') renderPanel();
    };
  }

  /* ---------- نفس المفتاح جوه أيقونة Elliott wave في شريط الأدوات ----------
     بنحقن سطر في قائمة الأيقونة وقت ما تفتح، من غير ما نلمس tools.js نفسه. */
  function flyRow(node) {
    var on = isOn();
    if (node && node.dataset && node.dataset.on === String(on)) return node;
    var d = node || document.createElement('div');
    if (!node) {
      d.className = 'it'; d.setAttribute('data-ell', '1');
      d.title = 'نماذج التصحيحات التسعة (الفصل الرابع) على الشارت';
      d.style.cssText = 'border-top:1px solid #2a2e39;margin-top:4px;padding-top:8px';
    }
    d.dataset.on = String(on);
    d.innerHTML = '<span style="width:22px;text-align:center;font-size:15px;flex:none">🌊</span>' +
      '<div class="nm">نماذج التصحيحات (إليوت)<small>' + (on ? 'مفتوح — النماذج على الشارت' : 'مقفول') + '</small></div>' +
      '<span class="st' + (on ? ' f' : '') + '" style="font-size:13px">' + (on ? '✓' : '○') + '</span>';
    return d;
  }
  (function hookToolbar() {
    /* السطر بيتحقن في قائمة أيقونة Elliott wave وقت ما تكون مفتوحة.
       فحص خفيف كل نص ثانية بدل ما نعتمد على مراقب DOM (كان بيلف على نفسه). */
    function sync() {
      var fly = document.getElementById('flyout');
      if (!fly || fly.style.display !== 'block' || fly.dataset.g !== 'ell') return;
      var old = fly.querySelector('[data-ell]');
      if (old) flyRow(old); else fly.appendChild(flyRow(null));
    }
    setInterval(sync, 350);
    /* النقرة على السطر بتقلّب الحالة وما تقفلش القائمة وما تختارش أداة رسم */
    document.addEventListener('click', function (e) {
      var it = e.target && e.target.closest ? e.target.closest('#flyout [data-ell]') : null;
      if (!it) return;
      e.preventDefault(); e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      setOn(!isOn());
      flyRow(it);
    }, true);
  })();

  var baseRender = render;
  render = function () { baseRender(); try { draw(ctx) } catch (e) {} };
  addToggle();
  try {
    window.__ell = {
      detect: detect, recent: recent, select: select, cfg: cfg,
      set: setOn, isOn: isOn,
      panel: function () { box.style.display = 'block'; renderPanel(); }
    };
  } catch (e) {}
})();
