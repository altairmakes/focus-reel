/* Focus Reel: the sample screen in the header. A made-up app is drawn on a canvas, then shown
   through the same camera and frame code the studio uses. window.FRDemo */
(function () {
  'use strict';
  var W = 1600, H = 1000, LOOP = 10;
  var scr = document.createElement('canvas'); scr.width = W; scr.height = H;
  var g = scr.getContext('2d');
  var FONT = '"Figtree", system-ui, sans-serif';
  // the moments of the sample: open dialog, type a name, create
  var SEGS = [
    { start: 1.6, end: 3.6, x: 0.83, y: 0.12, scale: 2.0 },
    { start: 3.9, end: 6.4, x: 0.5, y: 0.47, scale: 1.8 },
    { start: 6.7, end: 8.6, x: 0.6, y: 0.62, scale: 2.1 }
  ];
  var path = FR.cameraPath(SEGS, LOOP);
  function ease(t) { return t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t); }
  function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function text(t, x, y, size, weight, color, align) { g.font = (weight || 500) + ' ' + size + 'px ' + FONT; g.fillStyle = color; g.textAlign = align || 'left'; g.fillText(t, x, y); g.textAlign = 'left'; }
  var cursor = [[0, 700, 620], [1.2, 700, 620], [2.2, 1330, 120], [3.3, 1330, 120], [4.1, 800, 470], [6.0, 820, 470], [6.9, 960, 620], [8.8, 960, 620], [10, 700, 620]];
  function cursorAt(t) {
    for (var i = 0; i < cursor.length - 1; i++) {
      var a = cursor[i], b = cursor[i + 1];
      if (t >= a[0] && t <= b[0]) { var k = ease((t - a[0]) / (b[0] - a[0])); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
    }
    return [700, 620];
  }
  function screen(t) {
    g.fillStyle = '#f6f7f9'; g.fillRect(0, 0, W, H);
    // sidebar
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 260, H); g.fillStyle = '#e6e8ec'; g.fillRect(260, 0, 1, H);
    g.fillStyle = '#2f6bff'; rr(32, 34, 40, 40, 10); g.fill();
    text('Orbit', 86, 63, 26, 680, '#16181d');
    ['Overview', 'Projects', 'Team', 'Billing', 'Settings'].forEach(function (s, i) {
      if (i === 1) { g.fillStyle = '#eef3ff'; rr(20, 116 + i * 52, 220, 42, 10); g.fill(); }
      text(s, 44, 144 + i * 52, 19, i === 1 ? 640 : 500, i === 1 ? '#2f6bff' : '#5b616e');
    });
    // header
    text('Projects', 310, 124, 40, 680, '#16181d');
    text('4 active · updated just now', 310, 160, 18, 500, '#7a808c');
    var pressA = t > 2.3 && t < 2.55;
    g.fillStyle = pressA ? '#1f55e0' : '#2f6bff'; rr(1240, 90, 200, 56, 12); g.fill();
    text('+ New project', 1340, 125, 20, 640, '#fff', 'center');
    // cards
    var names = ['Landing page', 'Mobile app', 'Pricing test', 'Onboarding'];
    var made = t > 7.4;
    var list = made ? ['Launch video'].concat(names) : names;
    list.slice(0, 4).forEach(function (n, i) {
      var x = 310 + (i % 2) * 610, y = 210 + Math.floor(i / 2) * 330;
      var isNew = made && i === 0, a = isNew ? ease((t - 7.4) / 0.4) : 1;
      g.globalAlpha = a;
      g.fillStyle = '#fff'; rr(x, y, 580, 300, 18); g.fill();
      g.strokeStyle = isNew ? '#2f6bff' : '#e6e8ec'; g.lineWidth = isNew ? 3 : 1.5; rr(x, y, 580, 300, 18); g.stroke();
      text(n, x + 32, y + 58, 26, 650, '#16181d');
      text(isNew ? 'Created just now' : ['12 tasks', '8 tasks', '5 tasks', '9 tasks'][names.indexOf(n)], x + 32, y + 92, 18, 500, '#7a808c');
      var pct = isNew ? 0.08 : [0.72, 0.4, 0.9, 0.55][names.indexOf(n)];
      g.fillStyle = '#eef0f3'; rr(x + 32, y + 236, 516, 12, 6); g.fill();
      g.fillStyle = isNew ? '#2f6bff' : '#9aa7ff'; rr(x + 32, y + 236, 516 * pct, 12, 6); g.fill();
      g.globalAlpha = 1;
    });
    // dialog
    var open = t > 2.5 && t < 7.2;
    if (open) {
      var k = ease(Math.min((t - 2.5) / 0.3, (7.2 - t) / 0.25));
      g.fillStyle = 'rgba(16,18,24,' + 0.35 * k + ')'; g.fillRect(0, 0, W, H);
      g.save(); g.globalAlpha = k; g.translate(800, 500); g.scale(0.96 + 0.04 * k, 0.96 + 0.04 * k); g.translate(-800, -500);
      g.fillStyle = '#fff'; rr(500, 300, 600, 380, 22); g.fill();
      text('New project', 540, 360, 30, 680, '#16181d');
      text('Name', 540, 420, 18, 600, '#5b616e');
      g.strokeStyle = t > 4 ? '#2f6bff' : '#d9dce2'; g.lineWidth = 2; rr(540, 438, 520, 62, 12); g.stroke();
      var full = 'Launch video', n = t < 4.2 ? 0 : Math.min(full.length, Math.floor((t - 4.2) / 0.13));
      text(full.slice(0, n), 560, 479, 22, 520, '#16181d');
      if (t > 4 && Math.floor(t * 2.5) % 2 === 0) { g.font = '520 22px ' + FONT; g.fillStyle = '#2f6bff'; g.fillRect(562 + g.measureText(full.slice(0, n)).width, 456, 2, 28); }
      var pressB = t > 6.95 && t < 7.2;
      g.fillStyle = pressB ? '#1f55e0' : '#2f6bff'; rr(880, 590, 180, 56, 12); g.fill();
      text('Create', 970, 625, 20, 640, '#fff', 'center');
      text('Cancel', 820, 625, 20, 560, '#5b616e', 'center');
      g.restore();
    }
    // toast
    if (t > 7.4 && t < 9.6) {
      var a2 = ease(Math.min((t - 7.4) / 0.3, (9.6 - t) / 0.3));
      g.globalAlpha = a2; g.fillStyle = '#16181d'; rr(620, 900 - 20 * a2, 360, 60, 14); g.fill();
      text('Project created', 800, 938 - 20 * a2, 20, 600, '#fff', 'center'); g.globalAlpha = 1;
    }
    // cursor
    var c = cursorAt(t), click = (t > 2.3 && t < 2.6) || (t > 6.95 && t < 7.25);
    if (click) { g.fillStyle = 'rgba(47,107,255,0.25)'; g.beginPath(); g.arc(c[0], c[1], 30, 0, 7); g.fill(); }
    g.save(); g.translate(c[0], c[1]);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 34); g.lineTo(9, 26); g.lineTo(16, 41); g.lineTo(22, 38); g.lineTo(15, 24); g.lineTo(27, 24); g.closePath();
    g.fillStyle = '#111'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); g.restore();
  }
  var STYLE = { back: 'dusk', pad: 0.07, radius: 1, shadow: true };
  function mount(canvas, opts) {
    opts = opts || {};
    var c = canvas.getContext('2d'), mode = 'after', t0 = performance.now(), raf = 0, on = false;
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    canvas.width = 1600; canvas.height = 900;
    function frame(now) {
      var t = reduce ? 5 : ((now - t0) / 1000) % LOOP;
      screen(t);
      if (mode === 'after') FR.drawFrame(c, scr, W, H, FR.cameraAt(path, t), STYLE, canvas.width, canvas.height);
      else { c.fillStyle = '#0e0f12'; c.fillRect(0, 0, canvas.width, canvas.height); var L = FR.layout(canvas.width, canvas.height, W, H, 0); c.drawImage(scr, L.x, L.y, L.w, L.h); }
      if (opts.onTime) opts.onTime(t, LOOP);
      if (on && !reduce) raf = requestAnimationFrame(frame);
    }
    var io = new IntersectionObserver(function (es) {
      var vis = es[0].isIntersecting;
      if (vis && !on) { on = true; raf = requestAnimationFrame(frame); } else if (!vis) { on = false; cancelAnimationFrame(raf); }
    });
    io.observe(canvas);
    frame(performance.now());
    return { set: function (m) { mode = m; frame(performance.now()); }, segments: SEGS, loop: LOOP };
  }
  window.FRDemo = { mount: mount, screenAt: function (t) { screen(t); return scr; }, W: W, H: H };
})();
