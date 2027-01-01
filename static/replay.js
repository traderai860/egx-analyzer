/* ===== إعادة تشغيل الشموع (Bar Replay) — v149 =====
   وضع تدريب زي TradingView: تختار شمعة بداية، الشموع اللي بعدها تختفي،
   وبعدها تقدّم شمعة شمعة أو تشغيل تلقائي (1x/2x/4x)، والخروج يرجّع كل حاجة زي ما كانت.
   التحليل الزمني والموجات بيتحسبوا من جديد على الشموع الظاهرة بس
   (نفس مسارات التحليل /api/analyze و/api/time بمعامل to=تاريخ آخر شمعة ظاهرة). */
(function () {
  'use strict';
  if (window.__RP) return;

  var RP = {on: false, pick: false, playing: false, full: null, idx: 0, speed: 1, timer: 0,
            stash: null, inflight: false, pending: false, tok: 0, ms: 0, min: 40};
  window.__RP = RP;

  function el(id) { return document.getElementById(id); }
  var now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };

  /* ---------- زرار الشريط العلوي ---------- */
  var btn = document.createElement('button');
  btn.className = 'tbtn';
  btn.id = 'replaybtn';
  btn.type = 'button';
  btn.title = 'إعادة تشغيل الشموع: اختار شمعة بداية وكل اللي بعدها يختفي — للتدريب';
  btn.textContent = '⏪ إعادة التشغيل';
  (function () {
    /* في أول الشريط جنب أزرار الفريمات: الشريط بيتزحلق أفقياً على الشاشات الضيقة،
       وده المكان اللي بيفضل ظاهر على أي عرض */
    var top = el('top'), ind = el('indbtn');
    if (!top) return;
    if (ind && ind.parentNode === top) top.insertBefore(btn, ind); else top.appendChild(btn);
  })();
  btn.onclick = function () { (RP.on || RP.pick) ? rpExit() : rpEnter(); };

  /* ---------- شريط التحكم ---------- */
  var style = document.createElement('style');
  style.textContent =
    '#rpbar button{background:#2a2e39;border:0;color:#d1d4dc;border-radius:6px;cursor:pointer;font:inherit;font-size:12px;padding:4px 8px}' +
    '#rpbar button:hover{background:#363a45}' +
    '#rpbar button.on{background:#2962ff;color:#fff}' +
    '#rpbar button:disabled{opacity:.35;cursor:default}' +
    '#rpms .sp{display:inline-block;animation:rpsp .9s linear infinite}' +
    '@keyframes rpsp{to{transform:rotate(360deg)}}' +
    'body.rp-pick #chartwrap{cursor:crosshair}' +
    /* وضع الإعادة: قائمة المتابعة بالرموز بس — السعر والتغير% بيكشفوا اللي جاي */
    'body.rp-mode #wh span:nth-child(2),body.rp-mode #wh span:nth-child(3),' +
    'body.rp-mode .wl .p,body.rp-mode .wl .c{visibility:hidden}';
  document.head.appendChild(style);

  var bar = document.createElement('div');
  bar.id = 'rpbar';
  bar.style.cssText = 'position:absolute;left:50%;bottom:28px;transform:translateX(-50%);z-index:8;display:none;' +
    'align-items:center;gap:6px;background:#1e222d;border:1px solid #2a2e39;border-radius:10px;padding:5px 9px;' +
    'box-shadow:0 4px 16px #000a;direction:rtl;white-space:nowrap;font-size:12px;max-width:96vw;overflow-x:auto';
  bar.innerHTML =
    '<button id="rpback" title="شمعة ورا" type="button">⏪</button>' +
    '<button id="rpnext" title="شمعة قدام" type="button">▶</button>' +
    '<button id="rpplay" title="تشغيل تلقائي / وقف" type="button" style="color:#26a69a">▶ تشغيل</button>' +
    '<span id="rpspd" style="display:inline-flex;gap:2px">' +
    '<button class="rps on" data-sp="1" type="button">1x</button>' +
    '<button class="rps" data-sp="2" type="button">2x</button>' +
    '<button class="rps" data-sp="4" type="button">4x</button></span>' +
    '<span id="rpin" style="color:#d1d4dc;min-width:88px;text-align:center"></span>' +
    '<span id="rpms" style="color:#787b86;min-width:52px"></span>' +
    '<button id="rpx" title="خروج: رجّع كل الشموع" type="button" style="color:#ef5350">✕</button>';

  var hint = document.createElement('div');
  hint.id = 'rphint';
  hint.style.cssText = 'position:absolute;left:50%;top:8px;transform:translateX(-50%);z-index:8;display:none;' +
    'background:#2962ff;color:#fff;border-radius:8px;padding:6px 12px;font-size:12px;box-shadow:0 4px 16px #000a;' +
    'direction:rtl;white-space:nowrap;max-width:94vw';
  hint.textContent = '⏪ إعادة التشغيل: دوس على شمعة على الشارت تحدد البداية — Esc للإلغاء';

  var wrap = el('chartwrap');
  if (wrap) { wrap.appendChild(bar); wrap.appendChild(hint); }

  function toast(msg) { if (typeof window.toast === 'function') window.toast(msg); }

  /* تاريخ آخر شمعة ظاهرة — هو اللي بيتقص عليه التحليل.
     على الإطارات اللحظية بنستبعد شمعة اليوم نفسها من التحليل اليومي لأنها لسه مكتملتش. */
  function cutDate() {
    var b = S.bars[S.bars.length - 1];
    if (!b) return '';
    var t = b.time;
    try { if (typeof INTRA === 'function' && INTRA(S.tf)) t = b.time - 86400; } catch (e) {}
    try { return new Date(t * 1000).toLocaleDateString('en-CA', {timeZone: TZ}); }
    catch (e) { return new Date(t * 1000).toISOString().slice(0, 10); }
  }

  function meta() {
    var b = S.bars[S.bars.length - 1];
    var d = el('rpin');
    if (d) d.textContent = b ? fmtT(b.time, {day: '2-digit', month: 'short', year: 'numeric'}) : '';
    var m = el('rpms');
    if (m) m.innerHTML = RP.inflight ? '<span class="sp">⏳</span>' : (RP.ms ? '⏱ ' + RP.ms + 'ms' : '');
    var bk = el('rpback'), nx = el('rpnext');
    if (bk) bk.disabled = !RP.full || RP.idx <= RP.min;
    if (nx) nx.disabled = !RP.full || RP.idx >= RP.full.length - 1;
  }

  /* ---------- الدخول والخروج ---------- */
  function rpEnter() {
    if (RP.on || RP.pick) return;
    if (!S.bars || !S.bars.length) { toast('الشارت لسه بيحمّل — استنى الشموع تظهر'); return; }
    if (S.bars.length < RP.min + 10) { toast('الشموع اللي على الشارت قليلة للتدريب'); return; }
    RP.stash = {
      rec: S.rec, time: S.time,
      title: el('title').innerHTML, grid: el('grid').innerHTML, reasons: el('reasons').innerHTML,
      timebox: el('timebox').innerHTML, ai: el('ai').innerHTML, status: el('status').textContent,
      range: (function () { try { var r = chart.timeScale().getVisibleLogicalRange(); return r ? {from: r.from, to: r.to} : null; } catch (e) { return null; } })()
    };
    RP.full = S.bars.slice();
    RP.idx = 0; RP.ms = 0; RP.speed = 1;
    bar.querySelectorAll('.rps').forEach(function (x) { x.classList.toggle('on', x.dataset.sp === '1'); });
    RP.pick = true;
    document.body.classList.add('rp-pick');
    document.body.classList.add('rp-mode');
    btn.classList.add('on');
    hint.style.display = 'block';
    el('status').textContent = '⏪ إعادة التشغيل: اختار شمعة البداية';
  }

  function rpStart(i) {
    RP.pick = false;
    RP.on = true;
    document.body.classList.remove('rp-pick');
    hint.style.display = 'none';
    bar.style.display = 'flex';
    chart.applyOptions({timeScale: {rightOffset: 3}});
    S.rec = null; S.time = null; setPriceLines();
    el('ai').innerHTML = '<span style="color:#787b86">تحليل الـ AI مقفول في وضع إعادة التشغيل — بيتحسب من البيانات الكاملة.</span>';
    el('status').textContent = '⏪ وضع إعادة التشغيل — الشموع اللي بعد البداية مخفية';
    show(i);
  }

  function rpExit() {
    if (!RP.on && !RP.pick) return;
    stop();
    RP.pick = false; RP.on = false; RP.inflight = false; RP.pending = false; RP.tok++;
    var st = RP.stash || {};
    if (RP.full) { S.bars = RP.full; RP.full = null; applyBars(true); }
    chart.applyOptions({timeScale: {rightOffset: 14}});
    if (st.range) { try { chart.timeScale().setVisibleLogicalRange(st.range); } catch (e) {} }
    S.rec = st.rec || null; S.time = st.time || null; setPriceLines();
    if (st.title != null) el('title').innerHTML = st.title;
    if (st.grid != null) el('grid').innerHTML = st.grid;
    if (st.reasons != null) el('reasons').innerHTML = st.reasons;
    if (st.timebox != null) el('timebox').innerHTML = st.timebox;
    if (st.ai != null) el('ai').innerHTML = st.ai;
    el('status').textContent = st.status || '';
    bar.style.display = 'none';
    hint.style.display = 'none';
    document.body.classList.remove('rp-pick');
    document.body.classList.remove('rp-mode');
    btn.classList.remove('on');
    RP.stash = null;
    dirty = true;
  }

  /* ---------- التقديم شمعة شمعة ---------- */
  function show(n) {
    if (!RP.full) return;
    RP.idx = Math.max(0, Math.min(n, RP.full.length - 1));
    S.bars = RP.full.slice(0, RP.idx + 1);
    applyBars(true);
    meta();
    dirty = true;
    analyze();
  }

  function showAnalysis(a) {
    var c = a && a.recommendation;
    if (!c) { noAnalysis(); return; }
    S.rec = c; setPriceLines();
    el('title').innerHTML = (a.name || S.sym) + ' (' + (a.symbol || S.sym) + ') <span class="' + (c.direction || '') + '">' +
      (c.rec_emoji || '') + ' ' + (c.rec_type || '') + '</span>';
    el('grid').innerHTML = [['السعر', a.indicators && a.indicators.price], ['دخول', c.entry], ['وقف', c.stop_loss],
      ['هدف 1', c.target1], ['هدف 2', c.target2], ['RR', c.rr1], ['نقاط', c.score]]
      .map(function (kv) { return '<div><div class="k">' + kv[0] + '</div><div class="v">' + f(kv[1]) + '</div></div>'; }).join('');
    el('reasons').innerHTML = (c.reasons || []).map(function (x) { return '<li>' + x + '</li>'; }).join('');
  }

  function noAnalysis() {
    S.rec = null; setPriceLines();
    el('title').textContent = 'التحليل مش متاح للشمعة دي';
    el('grid').innerHTML = '';
    el('reasons').innerHTML = '';
    el('timebox').textContent = 'التحليل الزمني مش متاح للشمعة دي (محتاج شموع أكتر قبلها)';
  }

  /* التحليل الزمني والموجات على الشموع الظاهرة بس — طلب واحد في المرة، والأحدث هو اللي بيتعرض */
  function analyze() {
    if (!RP.on || !S.bars.length) return;
    if (RP.inflight) { RP.pending = true; return; }
    RP.inflight = true; RP.pending = false;
    var cut = cutDate(), sym = S.sym, tok = ++RP.tok, t0 = now();
    meta();
    var q = '?to=' + encodeURIComponent(cut);
    var ja = fetch('/api/analyze/' + encodeURIComponent(sym) + q).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    var jt = fetch('/api/time/' + encodeURIComponent(sym) + q).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    Promise.all([ja, jt]).then(function (res) {
      RP.inflight = false;
      if (RP.on && tok === RP.tok && cutDate() === cut) {
        RP.ms = Math.round(now() - t0);
        if (res[0]) showAnalysis(res[0]); else noAnalysis();
        if (res[1]) { S.time = res[1]; try { renderTime(res[1]); } catch (e) {} }
        dirty = true;
      }
      meta();
      if (RP.pending && RP.on) analyze();
    });
  }

  /* ---------- التشغيل التلقائي ---------- */
  function tick() {
    if (!RP.on || !RP.playing) return;
    if (RP.idx >= RP.full.length - 1) { stop(); toast('وصلت لآخر شمعة'); return; }
    show(RP.idx + 1);
  }
  function startTimer() { clearInterval(RP.timer); RP.timer = setInterval(tick, Math.round(1000 / RP.speed)); }
  function play() {
    if (RP.playing) { stop(); return; }
    if (!RP.full || RP.idx >= RP.full.length - 1) { toast('وصلت لآخر شمعة'); return; }
    RP.playing = true;
    var b = el('rpplay');
    if (b) { b.textContent = '⏸ وقف'; b.style.color = '#ef5350'; }
    startTimer();
  }
  function stop() {
    RP.playing = false;
    clearInterval(RP.timer); RP.timer = 0;
    var b = el('rpplay');
    if (b) { b.textContent = '▶ تشغيل'; b.style.color = '#26a69a'; }
  }

  /* ---------- أزرار الشريط ---------- */
  if (bar) {
    el('rpback').onclick = function () { stop(); if (RP.on && RP.idx > RP.min) show(RP.idx - 1); };
    el('rpnext').onclick = function () { stop(); if (RP.on && RP.idx < RP.full.length - 1) show(RP.idx + 1); };
    el('rpplay').onclick = play;
    el('rpx').onclick = rpExit;
    bar.querySelectorAll('.rps').forEach(function (b) {
      b.onclick = function () {
        RP.speed = +b.dataset.sp || 1;
        bar.querySelectorAll('.rps').forEach(function (x) { x.classList.toggle('on', x === b); });
        if (RP.playing) startTimer();
      };
    });
  }

  /* ---------- اختيار شمعة البداية ----------
     على مستوى document وفي مرحلة capture، فالنقرة بتوصل قبل رسمات الشارت وما بترسمش حاجة. */
  document.addEventListener('pointerdown', function (e) {
    if (!RP.pick && !RP.on) return;
    if (bar && bar.contains(e.target)) { e.stopPropagation(); return; }
    if (!RP.pick) return;
    var w = el('chartwrap');
    if (!w || !w.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    var p = rel(e);
    if (!p || p.x < 0 || p.x > paneW()) return;
    var lg = ts().coordinateToLogical(p.x);
    if (lg == null) return;
    var i = Math.round(lg);
    if (i > RP.full.length - 1) i = RP.full.length - 1;
    if (i < RP.min) { toast('اختار شمعة بعد أول ' + RP.min + ' شمعة'); return; }
    rpStart(i);
  }, true);

  /* Esc: إلغاء الاختيار أو الخروج من الوضع */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!RP.pick && !RP.on) return;
    e.preventDefault();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    rpExit();
  }, true);

  /* ---------- حماية الوضع من تحديث الشموع ----------
     التحديث الدوري كل دقيقة أو زرار ⟳ بيجيب كل الشموع من جديد ويمسح القص،
     فبنسدّه وهو شغال. وتبديل السهم/الفريم بيخرج من الوضع الأول. */
  var _loadBars = window.loadBars, _go = window.go, _setTF = window.setTF;
  if (typeof _loadBars === 'function') {
    window.loadBars = function () {
      if (RP.on || RP.pick) return Promise.resolve();
      return _loadBars.apply(this, arguments);
    };
  }
  if (typeof _go === 'function') {
    window.go = function () {
      if (RP.on || RP.pick) rpExit();
      return _go.apply(this, arguments);
    };
  }
  if (typeof _setTF === 'function') {
    window.setTF = function () {
      if (RP.on || RP.pick) rpExit();
      return _setTF.apply(this, arguments);
    };
  }

  window.addEventListener('beforeunload', function () { stop(); });
})();
