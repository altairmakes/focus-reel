/* Focus Reel engine: finds where things change in a screen recording, plans smooth zooms,
   draws framed frames and exports a video. Everything runs in the browser. window.FR */
(function () {
  'use strict';
  var GW = 32, GH = 18;            // change grid
  var SW = 320, SH = 180;          // analysis frame size (smaller for long videos, see analyze)
  var STEP = 0.1;                  // seconds of video between samples

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- duration fix for MediaRecorder WebM (reports Infinity) ---------- */
  function ensureDuration(video) {
    return new Promise(function (res) {
      if (isFinite(video.duration) && video.duration > 0) return res(video.duration);
      var done = function () {
        video.removeEventListener('durationchange', on);
        video.currentTime = 0;
        res(video.duration);
      };
      var on = function () { if (isFinite(video.duration)) done(); };
      video.addEventListener('durationchange', on);
      video.currentTime = 1e101;
    });
  }
  function seek(video, t) {
    return new Promise(function (res) {
      if (Math.abs(video.currentTime - t) < 0.001) return res();
      var on = function () { video.removeEventListener('seeked', on); res(); };
      video.addEventListener('seeked', on);
      video.currentTime = t;
    });
  }

  /* ---------- 1. sample the video: which grid cells changed between samples ---------- */
  // Fast pass: play muted at 2x and grab a tiny copy of frames. Then fill any gaps the
  // browser skipped by seeking, so every tenth of a second has a sample.
  function analyze(video, onProgress) {
    var cv = document.createElement('canvas'); cv.width = SW; cv.height = SH;
    var cx = cv.getContext('2d', { willReadFrequently: true });
    var frames = [], lastT = -1, dur, sw = SW, sh = SH;
    var wasMuted = video.muted, wasRate = video.playbackRate;
    function grabGray() {
      cx.drawImage(video, 0, 0, sw, sh);
      var px = cx.getImageData(0, 0, sw, sh).data, gray = new Uint8Array(sw * sh);
      for (var i = 0, j = 0; i < gray.length; i++, j += 4) gray[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
      return gray;
    }
    return ensureDuration(video).then(function (d) {
      dur = d;
      // fine enough to see typing and the cursor; long videos use less memory
      if (dur > 100) { sw = 192; sh = 108; }
      cv.width = sw; cv.height = sh;
      return seek(video, 0);
    }).then(function () {
      return new Promise(function (resolve, reject) {
        var stopped = false;
        function grab(t) {
          if (t - lastT < STEP * 0.9) return;
          lastT = t;
          frames.push({ t: t, g: grabGray() });
          if (onProgress) onProgress(Math.min(1, t / dur) * 0.8);
        }
        function finish() {
          if (stopped) return; stopped = true;
          video.pause();
          resolve();
        }
        function onFrame(now, meta) {
          if (stopped) return;
          grab(meta.mediaTime);
          if (video.ended || meta.mediaTime >= dur - 0.02) return finish();
          video.requestVideoFrameCallback(onFrame);
        }
        function poll() { if (stopped) return; grab(video.currentTime); if (video.ended) return finish(); setTimeout(poll, 40); }
        video.muted = true;
        video.playbackRate = 2;
        video.addEventListener('ended', finish, { once: true });
        var p = video.play();
        if (p && p.catch) p.catch(function (e) { stopped = true; reject(e); });
        if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(onFrame); else poll();
      });
    }).then(function () {
      // fill gaps longer than ~2.5 steps by seeking
      var want = [], times = frames.map(function (f) { return f.t; }).concat([dur]);
      var prevT = 0;
      if (!frames.length || frames[0].t > STEP * 1.5) want.push(0);
      times.forEach(function (t) {
        for (var x = prevT + STEP; x < t - STEP * 0.6; x += STEP) want.push(Math.min(x, dur - 0.05));
        prevT = t;
      });
      var i = 0;
      function next() {
        if (i >= want.length) return Promise.resolve();
        var t = want[i++];
        return seek(video, t).then(function () {
          frames.push({ t: t, g: grabGray() });
          if (onProgress) onProgress(0.8 + 0.2 * i / want.length);
          return next();
        });
      }
      return next();
    }).then(function () {
      video.muted = wasMuted; video.playbackRate = wasRate;
      frames.sort(function (a, b) { return a.t - b.t; });
      var samples = [];
      for (var f = 1; f < frames.length; f++) {
        var a = frames[f - 1].g, b = frames[f].g, cells = new Uint16Array(GW * GH), total = 0;
        for (var y = 0; y < sh; y++) {
          var gy = Math.floor(y * GH / sh) * GW;
          for (var x = 0; x < sw; x++) {
            var k = y * sw + x;
            if (Math.abs(b[k] - a[k]) > 24) { cells[gy + Math.floor(x * GW / sw)]++; total++; }
          }
        }
        samples.push({ t: frames[f].t, cells: cells, total: total });
      }
      if (onProgress) onProgress(1);
      return { samples: samples, duration: dur, w: video.videoWidth, h: video.videoHeight, px: sw * sh };
    });
  }
  /* ---------- 2. turn samples into activity events ---------- */
  // Each sample gives a weighted centre and spread of the changed cells.
  // Cells that change in most seconds of the video (clocks, blinking lights, playing clips) are ignored.
  // big: a menu, dialog or button changed. small: the cursor moved or a few letters were typed.
  function events(an) {
    var n = an.samples.length, N = GW * GH, freq = new Float32Array(N), PX = an.px || SW * SH;
    if (!n) return [];
    var secs = Math.max(1, Math.ceil(an.duration)), seen = new Uint8Array(N * secs);
    an.samples.forEach(function (s) {
      var b = Math.min(secs - 1, Math.floor(s.t));
      for (var i = 0; i < N; i++) if (s.cells[i] >= 8 && !seen[i * secs + b]) { seen[i * secs + b] = 1; freq[i]++; }
    });
    var noisy = new Uint8Array(N);
    if (secs >= 4) for (var i = 0; i < N; i++) if (freq[i] / secs > 0.5) noisy[i] = 1;   // video noise around sharp edges stays under 8 changed pixels
    an.noisy = noisy;
    var out = [], tiny = PX * 0.00014, big = PX * 0.0025, maxFrac = 0.33;
    an.samples.forEach(function (s) {
      if (s.t < 0.35) return;                                  // first moments: the share prompt closing
      if (s.total / PX > maxFrac) return;                      // whole screen changed: scroll or page switch
      var peak = 0, c;
      for (c = 0; c < N; c++) if (!noisy[c] && s.cells[c] > peak) peak = s.cells[c];
      var floor = Math.max(2, peak * 0.15), sum = 0, mx = 0, my = 0, mxx = 0, myy = 0;
      for (c = 0; c < N; c++) {
        var v = s.cells[c];
        if (noisy[c] || v < floor) continue;
        var cxn = ((c % GW) + 0.5) / GW, cyn = (Math.floor(c / GW) + 0.5) / GH;
        sum += v; mx += cxn * v; my += cyn * v; mxx += cxn * cxn * v; myy += cyn * cyn * v;
      }
      if (sum < tiny) return;
      mx /= sum; my /= sum;
      var sx = Math.sqrt(Math.max(0, mxx / sum - mx * mx)), sy = Math.sqrt(Math.max(0, myy / sum - my * my));
      out.push({ t: s.t, x: mx, y: my, w: 4 * sx + 1 / GW, h: 4 * sy + 1 / GH, mag: sum, big: sum >= big });
    });
    return out;
  }

  /* ---------- 3. group events into zoom segments ---------- */
  // A zoom starts on a big change, or on typing: several small changes in one spot within 2.5 s.
  // A cursor that only moves around does not start a zoom, but the camera follows it while zoomed.
  // amount: 'calm' (default) keeps only the strongest moments, well apart; 'lively' keeps more; 'off' none
  function plan(evs, duration, amount) {
    amount = amount || 'calm';
    if (amount === 'off') return [];
    var trig = [];
    evs.forEach(function (e, i) {
      if (e.big) { trig.push(e); return; }
      // typing: at least 4 small changes in 1.5 s that stay in one spot. A moving cursor drifts, so it doesn't count.
      var pts = [e];
      for (var j = i - 1; j >= 0 && e.t - evs[j].t <= 1.5; j--) if (!evs[j].big) pts.push(evs[j]);
      if (pts.length < 4) return;
      var mx = 0, my = 0, v = 0;
      pts.forEach(function (p) { mx += p.x; my += p.y; }); mx /= pts.length; my /= pts.length;
      pts.forEach(function (p) { v += (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my); });
      if (Math.sqrt(v / pts.length) < 0.06) trig.push(e);
    });
    var clusters = [];
    trig.forEach(function (e) {
      var c = clusters[clusters.length - 1];
      if (c && e.t - c.t1 <= 1.8 && Math.hypot(e.x - c.x, e.y - c.y) <= 0.35) {
        var m = c.mag + e.mag;
        c.x = (c.x * c.mag + e.x * e.mag) / m; c.y = (c.y * c.mag + e.y * e.mag) / m; c.mag = m;
        c.t1 = e.t; c.x0 = Math.min(c.x0, e.x - e.w / 2); c.x1 = Math.max(c.x1, e.x + e.w / 2);
        c.y0 = Math.min(c.y0, e.y - e.h / 2); c.y1 = Math.max(c.y1, e.y + e.h / 2); c.n++; c.big = c.big || e.big;
      } else {
        clusters.push({ big: e.big, t0: e.t, t1: e.t, x: e.x, y: e.y, mag: e.mag, x0: e.x - e.w / 2, x1: e.x + e.w / 2, y0: e.y - e.h / 2, y1: e.y + e.h / 2, n: 1 });
      }
    });
    if (amount === 'calm') {
      // strongest first; a moment needs 3 s of quiet around any kept one, and about one zoom per 8 s at most
      var keep = [], max = Math.max(1, Math.round(duration / 8));
      clusters.filter(function (c) { return c.big || c.t1 - c.t0 >= 1.5; })
        .sort(function (a, b) { return b.mag - a.mag; })
        .forEach(function (c) {
          if (keep.length >= max) return;
          if (keep.some(function (k) { return c.t0 < k.t1 + 3 && c.t1 > k.t0 - 3; })) return;
          keep.push(c);
        });
      clusters = keep.sort(function (a, b) { return a.t0 - b.t0; });
    }
    var segs = [];
    clusters.forEach(function (c) {
      var span = Math.max(c.x1 - c.x0, c.y1 - c.y0, 0.14);
      var s = { big: !!c.big, start: Math.max(0, c.t0 - 0.5), end: Math.min(duration, Math.max(c.t1 + 1.6, c.t0 + (amount === 'calm' ? 2.8 : 1.8))),
        x: clamp(c.x, 0, 1), y: clamp(c.y, 0, 1), scale: Math.round(clamp(0.7 / span, 1.4, amount === 'calm' ? 1.7 : 2.0) * 10) / 10, follow: !c.big };   // real changes hold still, typing is followed
      var last = segs[segs.length - 1];
      if (last && s.start < last.end + 0.4) {
        if (Math.hypot(s.x - last.x, s.y - last.y) < 0.25) { last.end = Math.max(last.end, s.end); return; }
        if (!c.big && last.big) {                             // typing never cuts a zoom on a real change: it starts after it
          s.start = last.end; if (s.end - s.start < 0.6) return; segs.push(s); return;
        }
        last.end = s.start;                                   // a new spot wins: cut the last zoom here
        if (last.end - last.start < 0.6) segs.pop();          // too short to keep
      }
      segs.push(s);
    });
    return segs.filter(function (s) { return s.end - s.start >= 0.6; });
  }

  /* ---------- quiet stretches: nothing moves on screen and nobody talks ---------- */
  // audio: loudness (RMS) every 0.1 s, or null. Returns [{start, end}] that can be played faster.
  var FAST = 4;
  function quiet(an, audio, duration) {
    if (!an || !an.samples.length) return [];
    var PX = an.px || SW * SH, N = GW * GH, noisy = an.noisy || new Uint8Array(N), minPx = PX * 0.00015;
    var steps = Math.ceil(duration / STEP), busy = new Uint8Array(steps + 1);
    an.samples.forEach(function (s) {
      var sum = 0;
      for (var c = 0; c < N; c++) if (!noisy[c]) sum += s.cells[c];
      if (sum >= minPx) { var k = Math.round(s.t / STEP); busy[k] = 1; if (k > 0) busy[k - 1] = 1; }
    });
    if (audio) for (var k = 0; k <= steps && k < audio.length; k++) if (audio[k] > 0.015) busy[k] = 1;   // talking: about -36 dB and up
    var out = [], run = -1;
    for (var k = 0; k <= steps + 1; k++) {
      var b = k > steps ? 1 : busy[k];
      if (!b && run < 0) run = k;
      if (b && run >= 0) {
        var a = run * STEP + 0.3, z = Math.min(duration, k * STEP) - 0.3;   // keep a little of the pause on each side
        if (z - a >= 0.9) out.push({ start: a, end: z });
        run = -1;
      }
    }
    return out;
  }
  function fastAt(ranges, t) { for (var i = 0; i < ranges.length; i++) if (t >= ranges[i].start && t < ranges[i].end) return true; return false; }
  // length after the quiet parts play at FAST speed
  function paced(ranges, t0, t1) {
    var saved = 0;
    ranges.forEach(function (r) { var a = Math.max(t0, r.start), z = Math.min(t1, r.end); if (z > a) saved += (z - a) * (1 - 1 / FAST); });
    return t1 - t0 - saved;
  }

  // where the action is at time t: average of events around t (cursor, typing, changes)
  function focusAt(evs, t, fallback) {
    var sx = 0, sy = 0, sw = 0;
    for (var i = 0; i < evs.length; i++) {
      var d = evs[i].t - t;
      if (d < -0.6) continue;
      if (d > 0.3) break;
      if (evs[i].w > 0.5 || evs[i].h > 0.5) continue;            // spread over the screen: not one spot
      var w = 1 - Math.abs(d) / 0.7;
      sx += evs[i].x * w; sy += evs[i].y * w; sw += w;
    }
    return sw ? { x: sx / sw, y: sy / sw } : fallback;
  }
  /* ---------- 4. camera path: springs, so every move eases in and out ---------- */
  var FPS = 60;
  // evs (optional): activity events, so zooms marked follow can glide after the cursor and typing
  function cameraPath(segs, duration, evs) {
    var n = Math.max(2, Math.ceil(duration * FPS) + 1), path = new Float32Array(n * 3);
    var x = 0.5, y = 0.5, s = 1, vx = 0, vy = 0, vs = 0, dt = 1 / FPS, si = 0;
    segs.forEach(function (g) { g.lastF = null; });
    for (var i = 0; i < n; i++) {
      var t = i * dt;
      while (si < segs.length && segs[si].end <= t) si++;
      var seg = si < segs.length && segs[si].start <= t ? segs[si] : null;
      var tx = seg ? seg.x : 0.5, ty = seg ? seg.y : 0.5, ts = seg ? seg.scale : 1;
      if (seg && seg.follow && evs && evs.length) {
        var f = focusAt(evs, t, null);
        if (f) { seg.lastF = f; } else f = seg.lastF;
        if (f) { tx = f.x; ty = f.y; }
      }
      var w = seg ? 8 : 7.5;                                      // zoom in a bit faster than out; both settle in under a second
      var wp = seg && seg.follow ? 4.5 : w;                      // following the action: a calmer pan
      // critically damped springs, a few substeps for stability
      for (var k = 0; k < 4; k++) {
        var h = dt / 4;
        vx += (-2 * wp * vx - wp * wp * (x - tx)) * h; x += vx * h;
        vy += (-2 * wp * vy - wp * wp * (y - ty)) * h; y += vy * h;
        vs += (-2 * w * vs - w * w * (s - ts)) * h; s += vs * h;
      }
      var sc = Math.max(1, s);
      // keep the view inside the recording
      var hw = 0.5 / sc, hh = 0.5 / sc;
      path[i * 3] = clamp(x, hw, 1 - hw);
      path[i * 3 + 1] = clamp(y, hh, 1 - hh);
      path[i * 3 + 2] = sc;
    }
    return path;
  }
  function cameraAt(path, t) {
    var n = path.length / 3, f = clamp(t * FPS, 0, n - 1), i = Math.floor(f), k = f - i, j = Math.min(n - 1, i + 1);
    return {
      x: path[i * 3] + (path[j * 3] - path[i * 3]) * k,
      y: path[i * 3 + 1] + (path[j * 3 + 1] - path[i * 3 + 1]) * k,
      s: path[i * 3 + 2] + (path[j * 3 + 2] - path[i * 3 + 2]) * k
    };
  }

  /* ---------- 5. draw one framed frame ---------- */
  var BACKS = {
    dusk: { name: 'Dusk', stops: ['#ff8a5b', '#d94f8a', '#5b3fd6'] },
    ocean: { name: 'Ocean', stops: ['#22d3c5', '#2f7cf6', '#1c2a8f'] },
    mint: { name: 'Mint', stops: ['#d8f7b5', '#7fdcb0', '#2a9d8f'] },
    graphite: { name: 'Graphite', stops: ['#3a3d44', '#1d1f24', '#0e0f12'] },
    paper: { name: 'Paper', stops: ['#f3efe6', '#e9e3d6', '#dcd4c3'] }
  };
  var SIZES = {
    wide: { name: '16:9', w: 1920, h: 1080 },
    square: { name: '1:1', w: 1080, h: 1080 },
    tall: { name: '9:16', w: 1080, h: 1920 }
  };
  function layout(outW, outH, srcW, srcH, pad) {
    var p = Math.round(Math.min(outW, outH) * pad);
    var aw = outW - p * 2, ah = outH - p * 2, r = srcW / srcH;
    var w = aw, h = aw / r;
    if (h > ah) { h = ah; w = ah * r; }
    return { x: (outW - w) / 2, y: (outH - h) / 2, w: w, h: h };
  }
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  var bgCache = {};
  function background(c, W, H, key) {
    var id = key + W + 'x' + H;
    if (!bgCache[id]) {
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var g = cv.getContext('2d'), st = (BACKS[key] || BACKS.dusk).stops;
      var lg = g.createLinearGradient(0, 0, W, H);
      lg.addColorStop(0, st[0]); lg.addColorStop(0.55, st[1]); lg.addColorStop(1, st[2]);
      g.fillStyle = lg; g.fillRect(0, 0, W, H);
      var rg = g.createRadialGradient(W * 0.2, H * 0.1, 0, W * 0.2, H * 0.1, Math.max(W, H) * 0.7);
      rg.addColorStop(0, 'rgba(255,255,255,0.22)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
      bgCache[id] = cv;
    }
    c.drawImage(bgCache[id], 0, 0);
  }
  // style: { back, pad (0-0.15), radius (0-1), shadow (bool) }
  function drawFrame(c, src, srcW, srcH, cam, style, W, H) {
    background(c, W, H, style.back);
    var L = layout(W, H, srcW, srcH, style.pad);
    var rad = Math.min(L.w, L.h) * 0.04 * style.radius;
    if (style.shadow) {
      c.save();
      c.shadowColor = 'rgba(0,0,0,0.38)'; c.shadowBlur = Math.min(W, H) * 0.05; c.shadowOffsetY = Math.min(W, H) * 0.02;
      c.fillStyle = '#000'; rr(c, L.x, L.y, L.w, L.h, rad); c.fill();
      c.restore();
    }
    c.save();
    rr(c, L.x, L.y, L.w, L.h, rad); c.clip();
    var sw = srcW / cam.s, sh = srcH / cam.s;
    var sx = clamp(cam.x * srcW - sw / 2, 0, srcW - sw), sy = clamp(cam.y * srcH - sh / 2, 0, srcH - sh);
    c.imageSmoothingQuality = 'high';
    c.drawImage(src, sx, sy, sw, sh, L.x, L.y, L.w, L.h);
    c.restore();
    return L;
  }
  // which point of the recording sits under a point of the output (for "click to set focus")
  function sourcePoint(px, py, srcW, srcH, cam, style, W, H) {
    var L = layout(W, H, srcW, srcH, style.pad);
    var u = (px - L.x) / L.w, v = (py - L.y) / L.h;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    var sw = 1 / cam.s, sh = 1 / cam.s;
    var sx = clamp(cam.x - sw / 2, 0, 1 - sw), sy = clamp(cam.y - sh / 2, 0, 1 - sh);
    return { x: sx + u * sw, y: sy + v * sh };
  }

  /* ---------- 6. export ---------- */
  function pickMime() {
    if (!window.MediaRecorder) return null;
    var list = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4',
      'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return '';
  }
  // Plays the recording once at normal speed and records the framed canvas (with the sound).
  function exportVideo(url, path, style, size, trim, onProgress, signal, fast) {
    fast = fast || [];
    var S = SIZES[size] || SIZES.wide, mime = pickMime();
    if (mime == null) return Promise.reject(new Error('This browser cannot save video. Try Chrome, Edge or Safari.'));
    var v = document.createElement('video');
    v.src = url; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none';
    document.body.appendChild(v);
    var cv = document.createElement('canvas'); cv.width = S.w; cv.height = S.h;
    var c = cv.getContext('2d');
    var stream = cv.captureStream(0), track = stream.getVideoTracks()[0];
    var ac = null, gain = null;
    function cleanup() { try { v.pause(); } catch (e) {} v.remove(); if (ac) ac.close(); stream.getTracks().forEach(function (t) { t.stop(); }); }
    return new Promise(function (resolve, reject) {
      v.addEventListener('error', function () { cleanup(); reject(new Error('The video could not be read.')); }, { once: true });
      v.addEventListener('loadedmetadata', function () {
        ensureDuration(v).then(function (dur) {
          var t0 = trim ? trim[0] : 0, t1 = trim ? Math.min(trim[1], dur) : dur;
          // sound: route the element through Web Audio so it is recorded, not played aloud
          try {
            var AC = window.AudioContext || window.webkitAudioContext;
            ac = new AC();
            var srcNode = ac.createMediaElementSource(v), dest = ac.createMediaStreamDestination();
            gain = ac.createGain(); srcNode.connect(gain); gain.connect(dest);
            dest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
          } catch (e) { ac = null; }
          var rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 20e6, audioBitsPerSecond: 160e3 });
          var chunks = [], stopped = false;
          rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
          rec.onstop = function () {
            cleanup();
            if (signal && signal.aborted) return reject(new Error('Export stopped.'));
            resolve({ blob: new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] }), mime: mime || 'video/webm' });
          };
          function paint(t) {
            drawFrame(c, v, v.videoWidth, v.videoHeight, cameraAt(path, t), style, S.w, S.h);
            if (track.requestFrame) track.requestFrame();
          }
          function end() { if (stopped) return; stopped = true; v.pause(); setTimeout(function () { rec.stop(); }, 120); }
          function onFrame(now, meta) {
            if (stopped) return;
            if (signal && signal.aborted) return end();
            var t = meta.mediaTime;
            if (t >= t1 - 0.001) return end();
            // quiet parts: play faster and silent, so the saved video is shorter
            var f = fastAt(fast, t);
            if (v.playbackRate !== (f ? FAST : 1)) { v.playbackRate = f ? FAST : 1; if (gain) gain.gain.value = f ? 0 : 1; }
            paint(t);
            if (onProgress) onProgress(clamp((t - t0) / (t1 - t0), 0, 1));
            v.requestVideoFrameCallback(onFrame);
          }
          seek(v, t0).then(function () {
            paint(t0);
            rec.start(500);
            if (ac && ac.state === 'suspended') ac.resume();
            v.addEventListener('ended', end, { once: true });
            return v.play();
          }).then(function () {
            if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(onFrame);
            else (function loop() { if (stopped) return; if (v.currentTime >= t1) return end(); paint(v.currentTime); onProgress && onProgress((v.currentTime - t0) / (t1 - t0)); requestAnimationFrame(loop); })();
          }).catch(function (e) { cleanup(); reject(e); });
        });
      }, { once: true });
    });
  }

  window.FR = { quiet: quiet, fastAt: fastAt, paced: paced, FAST: FAST, analyze: analyze, events: events, plan: plan, focusAt: focusAt, cameraPath: cameraPath, cameraAt: cameraAt, drawFrame: drawFrame,
    sourcePoint: sourcePoint, layout: layout, exportVideo: exportVideo, pickMime: pickMime, ensureDuration: ensureDuration, seek: seek,
    BACKS: BACKS, SIZES: SIZES, GW: GW, GH: GH, FPS: FPS };
})();
