/* Focus Reel: page motion. Reduced motion shows finished states. */
(function () {
  'use strict';
  var G = window.gsap, ST = window.ScrollTrigger;
  var $ = function (id) { return document.getElementById(id); };
  var reduce = !G || !ST || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- hero demo ---------- */
  var segsEl = $('demoSegs'), head = $('demoHead');
  var demo = FRDemo.mount($('demo'), { onTime: function (t, L) { head.style.left = (t / L * 100) + '%'; } });
  demo.segments.forEach(function (s) {
    var b = document.createElement('i');
    b.style.left = (s.start / demo.loop * 100) + '%'; b.style.width = ((s.end - s.start) / demo.loop * 100) + '%';
    segsEl.appendChild(b);
  });
  document.querySelectorAll('.ab button').forEach(function (b) {
    b.addEventListener('click', function () {
      demo.set(b.dataset.mode);
      document.querySelectorAll('.ab button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      $('stage3d').classList.toggle('plain', b.dataset.mode === 'before');
    });
  });

  /* ---------- change grid, computed from two frames of the sample screen ---------- */
  var gc = $('gridCanvas'), gx = gc.getContext('2d');
  gc.width = 800; gc.height = 500;
  var tiny = document.createElement('canvas'); tiny.width = 96; tiny.height = 54;
  var tc = tiny.getContext('2d', { willReadFrequently: true });
  function grayAt(t) {
    tc.drawImage(FRDemo.screenAt(t), 0, 0, 96, 54);
    var d = tc.getImageData(0, 0, 96, 54).data, g = new Uint8Array(96 * 54);
    for (var i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    return g;
  }
  function drawGrid(t) {
    var a = grayAt(Math.max(0, t - 0.1)), b = grayAt(t), GW = FR.GW, GH = FR.GH, cells = new Uint16Array(GW * GH), lit = 0;
    for (var y = 0; y < 54; y++) for (var x = 0; x < 96; x++) {
      var k = y * 96 + x;
      if (Math.abs(a[k] - b[k]) > 22) cells[Math.floor(y * GH / 54) * GW + Math.floor(x * GW / 96)]++;
    }
    gx.drawImage(FRDemo.screenAt(t), 0, 0, gc.width, gc.height);
    gx.fillStyle = 'rgba(12,13,16,0.35)'; gx.fillRect(0, 0, gc.width, gc.height);
    var cw = gc.width / GW, ch = gc.height / GH;
    gx.strokeStyle = 'rgba(255,255,255,0.08)'; gx.lineWidth = 1;
    for (var i = 1; i < GW; i++) { gx.beginPath(); gx.moveTo(i * cw, 0); gx.lineTo(i * cw, gc.height); gx.stroke(); }
    for (var j = 1; j < GH; j++) { gx.beginPath(); gx.moveTo(0, j * ch); gx.lineTo(gc.width, j * ch); gx.stroke(); }
    for (var c = 0; c < cells.length; c++) {
      if (cells[c] < 2) continue;
      lit++;
      gx.fillStyle = 'rgba(255,122,69,' + Math.min(0.85, 0.3 + cells[c] / 12) + ')';
      gx.fillRect((c % GW) * cw + 1, Math.floor(c / GW) * ch + 1, cw - 2, ch - 2);
    }
    $('gridCap').textContent = lit ? lit + (lit === 1 ? ' cell' : ' cells') + ' changed in the last tenth of a second' : 'Nothing changed in the last tenth of a second';
  }
  drawGrid(2.6);

  /* ---------- shapes switcher: measured wipe + layer parallax ---------- */
  var fsSlides = [].slice.call(document.querySelectorAll('.fs-slide')), fsTabs = [].slice.call(document.querySelectorAll('.fs-tabs button'));
  var fsCur = 0, fsBusy = false, fsTouched = 0, fsSeen = false;
  fsSlides.forEach(function (sl) {
    var stops = FR.BACKS[sl.dataset.back].stops;
    sl.style.background = 'linear-gradient(135deg,' + stops[0] + ',' + stops[1] + ' 55%,' + stops[2] + ')';
    var cv = sl.querySelector('canvas'), S = FR.SIZES[cv.dataset.size];
    cv.width = Math.round(S.w / 2.4); cv.height = Math.round(S.h / 2.4);
    FR.drawFrame(cv.getContext('2d'), FRDemo.screenAt(5.2), FRDemo.W, FRDemo.H, { x: 0.5, y: 0.47, s: cv.dataset.size === 'wide' ? 1.4 : 1.9 }, { back: 'graphite', pad: 0, radius: 0, shadow: false }, cv.width, cv.height);
  });
  // the giant word fills 92% of the stage width, measured, not guessed
  var mctx = document.createElement('canvas').getContext('2d');
  function fitWords() {
    var W = $('fsStage').clientWidth;
    fsSlides.forEach(function (sl) {
      var sp = sl.querySelector('.fs-word span'), ff = getComputedStyle(sp).fontFamily;
      mctx.font = '800 100px ' + ff;
      var m = mctx.measureText(sp.textContent), ink = (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) || m.width;
      sp.style.fontSize = Math.min(W * 0.36, W * 0.92 / ink * 100 / 1.04) + 'px';
    });
  }
  function moveLine() { var t = fsTabs[fsCur], l = $('fsLine'); l.style.width = t.offsetWidth + 'px'; l.style.transform = 'translateX(' + t.offsetLeft + 'px)'; }
  fitWords(); moveLine();
  window.addEventListener('resize', function () { fitWords(); moveLine(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitWords);
  // coverage over time, slow start, rush, long soft settle; smoothstep between the points
  var CT = [0, .031, .134, .206, .278, .34, .412, .485, .546, .583, .62, .69, .79, .85, .93, 1];
  var CC = [0, .006, .012, .023, .047, .07, .105, .158, .246, .55, .825, .9, .94, .956, .975, 1];
  function cover(t) {
    if (t >= 1) return 1;
    for (var i = 1; i < CT.length; i++) if (t <= CT[i]) { var k = (t - CT[i - 1]) / (CT[i] - CT[i - 1]); k = k * k * (3 - 2 * k); return CC[i - 1] + (CC[i] - CC[i - 1]) * k; }
    return 1;
  }
  var FACT = { 'fs-word': 0.4, 'fs-shot': 0.18, 'fs-cap': 0.6 };
  function layers(sl) { return [].slice.call(sl.querySelectorAll('.fs-l')); }
  function goFs(n, dir) {
    if (n === fsCur || fsBusy) return;
    var A = fsSlides[fsCur], B = fsSlides[n], W = $('fsStage').clientWidth;
    fsCur = n;
    fsTabs.forEach(function (t, i) { t.setAttribute('aria-selected', String(i === n)); t.tabIndex = i === n ? 0 : -1; });
    moveLine();
    if (reduce) { A.hidden = true; B.hidden = false; return; }
    fsBusy = true; B.hidden = false; B.style.zIndex = 1; A.style.zIndex = 2;
    var la = layers(A), lb = layers(B), t0 = performance.now();
    (function step(now) {
      var t = (now - t0) / 970, c = cover(Math.min(1, t)), k = Math.max(0, Math.min(1, (t - 0.5) / 0.42)); k = 1 - (1 - k) * (1 - k);
      A.style.clipPath = dir > 0 ? 'inset(0 ' + c * 100 + '% 0 0)' : 'inset(0 0 0 ' + c * 100 + '%)';
      la.forEach(function (el) { el.style.transform = 'translateX(' + (-dir * c * 0.14 * W) + 'px)'; });
      lb.forEach(function (el) { el.style.transform = 'translateX(' + (dir * (1 - k) * FACT[el.classList[1]] * W) + 'px)'; });
      if (t < 1 || k < 1) return requestAnimationFrame(step);
      A.hidden = true; A.style.clipPath = ''; B.style.zIndex = '';
      la.concat(lb).forEach(function (el) { el.style.transform = ''; });
      fsBusy = false;
    })(t0);
  }
  fsTabs.forEach(function (t, i) {
    t.addEventListener('click', function () { fsTouched = Date.now(); goFs(i, i > fsCur ? 1 : -1); });
    t.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
      e.preventDefault(); fsTouched = Date.now(); var n = (fsCur + d + 3) % 3; goFs(n, d); fsTabs[n].focus();
    });
  });
  var sx = null, sy = 0;
  $('fsStage').addEventListener('pointerdown', function (e) { sx = e.clientX; sy = e.clientY; });
  window.addEventListener('pointerup', function (e) {
    if (sx === null) return; var dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) { fsTouched = Date.now(); var d = dx < 0 ? 1 : -1; goFs((fsCur + d + 3) % 3, d); }
  });
  // plays by itself only while on screen and untouched for 6 s
  if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { fsSeen = en[0].isIntersecting; }, { threshold: 0.5 }).observe($('fsStage'));
  setInterval(function () { if (fsSeen && !document.hidden && Date.now() - fsTouched > 6000) goFs((fsCur + 1) % 3, 1); }, 2600);

  /* ---------- hero light: soft colour that drifts and leans toward the pointer ---------- */
  var au = $('aurora') || document.createElement('canvas'), ax = au.getContext('2d'), mouse = { x: 0.5, y: 0.3, tx: 0.5, ty: 0.3 }, heroOn = au.isConnected;   // the 3D studio replaced this glow
  var blobs = [
    { c: '255,122,69', r: 0.42, x: 0.22, y: 0.32, sx: 0.07, sy: 0.05, p: 0 },
    { c: '139,123,255', r: 0.48, x: 0.78, y: 0.22, sx: 0.06, sy: 0.07, p: 2 },
    { c: '255,209,102', r: 0.28, x: 0.55, y: 0.55, sx: 0.09, sy: 0.04, p: 4 },
    { c: '217,79,138', r: 0.34, x: 0.4, y: 0.12, sx: 0.05, sy: 0.06, p: 1 }
  ];
  function sizeAu() { au.width = Math.max(160, Math.round(au.clientWidth / 6)); au.height = Math.max(90, Math.round(au.clientHeight / 6)); }
  function paintAu(time) {
    var W = au.width, H = au.height, k = time / 1000;
    mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04;
    ax.clearRect(0, 0, W, H); ax.globalCompositeOperation = 'lighter';
    blobs.forEach(function (b, i) {
      var x = (b.x + Math.sin(k * 0.23 + b.p) * b.sx + (mouse.x - 0.5) * 0.08 * (i % 2 ? -1 : 1)) * W;
      var y = (b.y + Math.cos(k * 0.19 + b.p) * b.sy + (mouse.y - 0.3) * 0.06) * H, r = b.r * W;
      var g = ax.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + b.c + ',0.34)'); g.addColorStop(1, 'rgba(' + b.c + ',0)');
      ax.fillStyle = g; ax.fillRect(0, 0, W, H);
    });
    ax.globalCompositeOperation = 'source-over';
  }
  sizeAu(); paintAu(0);
  window.addEventListener('resize', sizeAu);
  if (!reduce) {
    (function frame(time) { if (heroOn) paintAu(time); requestAnimationFrame(frame); })(0);
    window.addEventListener('pointermove', function (e) { mouse.tx = e.clientX / innerWidth; mouse.ty = e.clientY / innerHeight; }, { passive: true });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { heroOn = en[0].isIntersecting; }).observe(au);
  }

  /* ---------- 3D studio backdrop: glass panels, a spotlight that follows the pointer, camera walks in as you scroll ---------- */
  if (window.ReelField) {
    var backs = ['dusk', 'ocean', 'mint', 'graphite', 'paper'], spots = [[0.5, 0.5, 1], [0.78, 0.2, 2], [0.5, 0.52, 1.8], [0.62, 0.72, 2.1], [0.3, 0.4, 1.4]];
    var texs = [];
    for (var ti = 0; ti < 8; ti++) {
      var tcv = document.createElement('canvas'); tcv.width = 640; tcv.height = 360;
      var sp = spots[ti % spots.length];
      FR.drawFrame(tcv.getContext('2d'), FRDemo.screenAt(1 + ti * 1.1), FRDemo.W, FRDemo.H, { x: sp[0], y: sp[1], s: sp[2] }, { back: backs[ti % backs.length], pad: 0.07, radius: 1, shadow: true }, 640, 360);
      texs.push(tcv);
    }
    var fieldApi = window.ReelField.mount($('field'), { textures: texs, still: reduce, bg: '#0c0d10' });
    if (fieldApi) {
      var heroEl = $('top');
      document.documentElement.classList.add('has-studio');
      var onScroll = function () { fieldApi.setProgress(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)); };
      window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
      // the studio needs the computer more than the backdrop does: hold the 3D still while the tool is in use or on screen
      var studioOn = false;
      if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { studioOn = en[0].intersectionRatio > 0.25; }, { threshold: [0, 0.25, 0.5] }).observe($('studio'));
      setInterval(function () { fieldApi.setVisible(!studioOn && !$('start').hidden === true); }, 400);
    } else $('field').remove();
  }

  /* ---------- spotlight on cards ---------- */
  document.querySelectorAll('.start-card, .two > div, .ed-side .panel, .skip-strip').forEach(function (el) {
    el.classList.add('spot');
    el.addEventListener('pointermove', function (e) { var r = el.getBoundingClientRect(); el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px'); });
  });

  if (reduce) { document.documentElement.classList.add('still'); return; }

  var mm = G.matchMedia();
  mm.add('(prefers-reduced-motion: no-preference)', function () {
    document.documentElement.classList.add('anim');
    var split = window.SplitText.create('#h1', { type: 'words', mask: 'words', wordsClass: 'w' });
    G.from(split.words, { yPercent: 115, duration: 1.1, ease: 'expo.out', stagger: 0.05, delay: 0.1 });
    G.from('.hero-sub, .hero-act', { y: 24, autoAlpha: 0, duration: 0.9, ease: 'power3.out', stagger: 0.1, delay: 0.5 });
    G.from('.stage3d', { y: 80, autoAlpha: 0, duration: 1.3, ease: 'expo.out', delay: 0.35 });
    // the screen starts tilted back in 3D and stands up as you scroll
    G.fromTo('.demo-frame', { rotateX: 24, scale: 0.9, y: 0 }, { rotateX: 0, scale: 1, ease: 'none',
      scrollTrigger: { trigger: '.stage3d', start: 'top 92%', end: 'top 18%', scrub: 0.6 } });

    var mq = G.to('.marquee-track', { xPercent: -50, duration: 30, ease: 'none', repeat: -1 });
    ST.create({ trigger: '.marquee', start: 'top bottom', end: 'bottom top', onUpdate: function (self) {
      var v = Math.min(4, 1 + Math.abs(self.getVelocity()) / 600);
      G.to(mq, { timeScale: self.direction < 0 ? -v : v, duration: 0.3, overwrite: true });
      G.to(mq, { timeScale: self.direction < 0 ? -1 : 1, duration: 1.2, delay: 0.3 });
    } });

    // pinned explainer: scroll moves the sample's clock, the grid lights up from real frame differences
    var steps = document.querySelectorAll('.step'), clock = { t: 1.2 }, lastDrawn = -1;
    G.timeline({ scrollTrigger: { trigger: '.how-pin', start: 'top top', end: '+=300%', pin: true, scrub: 0.6, anticipatePin: 1,
      onUpdate: function (self) { var p = self.progress; steps.forEach(function (el, i) { el.classList.toggle('is-on', i === (p < 0.25 ? 0 : p < 0.5 ? 1 : p < 0.75 ? 2 : 3)); }); } } })
      .to(clock, { t: 8.0, ease: 'none', duration: 1, onUpdate: function () {
        var t = Math.round(clock.t * 20) / 20;
        if (t !== lastDrawn) { lastDrawn = t; drawGrid(t); }
      } });

    // the hero screen leans toward the pointer
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
      var rx = G.quickTo('#stage3d', 'rotationX', { duration: 0.9, ease: 'power3.out' }), ry = G.quickTo('#stage3d', 'rotationY', { duration: 0.9, ease: 'power3.out' });
      G.set('#stage3d', { transformPerspective: 1400 });
      $('top').addEventListener('pointermove', function (e) { ry((e.clientX / innerWidth - 0.5) * 7); rx((e.clientY / innerHeight - 0.5) * -5); });
      $('top').addEventListener('pointerleave', function () { rx(0); ry(0); });
    }

    // skip the waiting: the striped quiet parts shrink to a quarter, the length counts down
    var qs = document.querySelectorAll('#skipStrip i.q'), total = 0, quietSum = 0;
    document.querySelectorAll('#skipStrip i').forEach(function (el) { total += +el.dataset.s; if (el.classList.contains('q')) quietSum += +el.dataset.s; });
    var len = { v: total }, shown = -1;
    function mmss(v) { v = Math.round(v); return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0'); }
    var skipTl = G.timeline({ scrollTrigger: { trigger: '.skip-demo', start: 'top 78%', end: 'top 30%', scrub: 0.8,
      onUpdate: function (self) { $('skipL').textContent = self.progress > 0.98 ? 'after skipping the waiting, ' + mmss(quietSum * 0.75) + ' shorter' : self.progress > 0.02 ? 'speeding up the quiet parts…' : 'sample recording'; } } });
    qs.forEach(function (el) { skipTl.to(el, { flexGrow: +el.dataset.s / 4, ease: 'power2.inOut', duration: 1 }, 0); });
    skipTl.to(len, { v: total - quietSum * 0.75, ease: 'power2.inOut', duration: 1, onUpdate: function () { var t = mmss(len.v); if (t !== shown) { shown = t; $('skipT').textContent = t; } } }, 0);

    ['#skipH', '#studioH', '#honestH', '#fmtH', '#faqH'].forEach(function (sel) {
      var el = document.querySelector(sel);
      var sp = window.SplitText.create(el, { type: 'words', mask: 'words', wordsClass: 'w' });
      G.from(sp.words, { yPercent: 110, duration: 0.9, ease: 'expo.out', stagger: 0.05, scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
    });
    ['.skip-copy p', '.start-card', '.two > div', '.fs', '.faq-list'].forEach(function (sel) {
      G.from(sel, { y: 36, autoAlpha: 0, duration: 0.9, ease: 'power3.out', stagger: 0.1, scrollTrigger: { trigger: sel, start: 'top 90%', once: true } });
    });
    G.from('.sheet', { borderTopLeftRadius: 90, borderTopRightRadius: 90, scrollTrigger: { trigger: '.sheet', start: 'top bottom', end: 'top 30%', scrub: true } });
  });

  ST.create({ start: 10, end: 'max', onToggle: function (self) { $('topbar').classList.toggle('scrolled', self.isActive); } });
  ST.create({ trigger: '#studio', start: 'top 70px', end: 'max', onToggle: function (self) { $('topbar').classList.toggle('light', self.isActive); } });
  window.addEventListener('load', function () { ST.refresh(); });
})();
