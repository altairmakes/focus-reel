/* Focus Reel studio: record or load a video, edit zooms, export. Video never leaves the page. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var K = window.Kit || { success: function () {}, shake: function () {}, toast: function () {}, smooth: function () {}, magnet: function () {}, burst: function () {} };
  var PREF = 'focus-reel:prefs';
  var prefs = (function () { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch (e) { return {}; } })();
  var style = { back: prefs.back || 'dusk', pad: prefs.pad != null ? prefs.pad : 0.07, radius: prefs.radius != null ? prefs.radius : 1, shadow: prefs.shadow !== false };
  var size = prefs.size || 'wide';
  function savePrefs() { try { localStorage.setItem(PREF, JSON.stringify({ back: style.back, pad: style.pad, radius: style.radius, shadow: style.shadow, size: size, mic: $('mic').checked })); } catch (e) {} }

  var src = $('src'), out = $('out'), oc = out.getContext('2d');
  var st = { url: null, dur: 0, w: 0, h: 0, evs: [], segs: [], trim: [0, 0], path: null, sel: -1, picking: false, playing: false, an: null };

  function fmt(t) { t = Math.max(0, t); var m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + (s < 10 ? '0' : '') + s; }
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function show(which) {
    var from = null;
    ['start', 'recording', 'busy'].forEach(function (id) { if (!$(id).hidden) from = $(id).getBoundingClientRect(); });
    ['start', 'recording', 'busy', 'editor'].forEach(function (id) { $(id).hidden = id !== which; });
    $('nextSteps').hidden = which !== 'start';
    // the editor grows out of the card it replaces, then its panels rise in
    if (which === 'editor' && from && !still && $('editor').animate) {
      var ed = $('editor'), r = ed.getBoundingClientRect();
      var ins = 'inset(' + Math.max(0, from.top - r.top) + 'px ' + Math.max(0, r.right - from.right) + 'px ' + Math.max(0, r.bottom - from.bottom) + 'px ' + Math.max(0, from.left - r.left) + 'px round 22px)';
      ed.animate([{ clipPath: ins }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: 1050, easing: 'cubic-bezier(.76,0,.18,1)' });
      [].slice.call(ed.querySelectorAll('.ed-side .panel, .tl-row, .timeline')).forEach(function (el, i) {
        el.animate([{ transform: 'translateY(28px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 800, delay: 450 + i * 70, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      });
    }
  }
  var tEl = $('toast'), tT = 0;
  K.toast(tEl);
  function toast(m) { tEl.textContent = m; tEl.classList.add('show'); clearTimeout(tT); tT = setTimeout(function () { tEl.classList.remove('show'); }, 3600); }

  /* ---------- record ---------- */
  var canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) && !!window.MediaRecorder;
  if (!canRecord) {
    $('recBtn').disabled = true;
    $('recNote').textContent = 'This browser can\'t record the screen from a web page. On a phone, use its own screen recorder and drop the video here.';
  }
  $('mic').checked = !!prefs.mic;
  $('mic').addEventListener('change', savePrefs);
  var rec = null, recStreams = [], recAC = null, recTimer = 0;
  $('recBtn').addEventListener('click', function () {
    var display;
    navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60 }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: true }).then(function (s) {
      display = s; recStreams.push(s);
      return $('mic').checked ? navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (m) { recStreams.push(m); return m; }, function () { toast('Microphone was blocked, recording without it.'); return null; }) : null;
    }).then(function (mic) {
      var tracks = [display.getVideoTracks()[0]];
      var audios = display.getAudioTracks().concat(mic ? mic.getAudioTracks() : []);
      if (audios.length) {
        var AC = window.AudioContext || window.webkitAudioContext;
        recAC = new AC();
        var dest = recAC.createMediaStreamDestination();
        audios.forEach(function (t) { recAC.createMediaStreamSource(new MediaStream([t])).connect(dest); });
        tracks.push(dest.stream.getAudioTracks()[0]);
      }
      var stream = new MediaStream(tracks), chunks = [];
      var mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].filter(function (m) { return MediaRecorder.isTypeSupported(m); })[0] || '';
      rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 24e6 });
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        clearInterval(recTimer);
        recStreams.forEach(function (s) { s.getTracks().forEach(function (t) { t.stop(); }); }); recStreams = [];
        if (recAC) { recAC.close(); recAC = null; }
        var blob = new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] });
        if (!blob.size) { show('start'); toast('Nothing was recorded.'); return; }
        load(blob);
      };
      display.getVideoTracks()[0].addEventListener('ended', function () { if (rec && rec.state !== 'inactive') rec.stop(); });
      rec.start(1000);
      var t0 = Date.now();
      $('recTime').textContent = '0:00';
      recTimer = setInterval(function () { $('recTime').textContent = fmt((Date.now() - t0) / 1000); }, 500);
      show('recording');
    }).catch(function (e) {
      recStreams.forEach(function (s) { s.getTracks().forEach(function (t) { t.stop(); }); }); recStreams = [];
      if (e && e.name === 'NotAllowedError') toast('Recording was cancelled.');
      else toast('Could not start recording.');
    });
  });
  $('stopBtn').addEventListener('click', function () { if (rec && rec.state !== 'inactive') rec.stop(); });

  /* ---------- load a file ---------- */
  $('file').addEventListener('change', function () { if (this.files[0]) load(this.files[0]); this.value = ''; });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) {
    var f = e.dataTransfer && e.dataTransfer.files[0];
    if (f && /^video\//.test(f.type)) load(f); else if (f) { toast('That file is not a video.'); K.shake(drop); }
  });

  function load(blob) {
    st.blob = blob;
    if (st.url) URL.revokeObjectURL(st.url);
    st.url = URL.createObjectURL(blob);
    show('busy'); $('busyText').textContent = 'Opening the video…'; $('busyBar').style.transform = 'scaleX(0)';
    src.src = st.url;
    var failed = false;
    src.onerror = function () { failed = true; show('start'); toast('This video can\'t be played in this browser. Try an MP4.'); };
    src.onloadedmetadata = function () {
      src.onloadedmetadata = null;
      if (failed) return;
      FR.ensureDuration(src).then(function (d) {
        st.dur = d; st.w = src.videoWidth; st.h = src.videoHeight;
        if (!st.w || !st.h || !isFinite(d)) throw new Error('bad');
        return detect();
      }).then(function () {
        st.trim = [0, st.dur];
        show('editor');
        if (window.ScrollTrigger) window.ScrollTrigger.refresh();
        scrollTo$('#studio');
        renderSegs(); seekTo(0);
      }).catch(function () { show('start'); toast('This video can\'t be read. Try an MP4.'); });
    };
  }
  var amount = localStorage.getItem('focus-reel:amount') || 'calm';
  // loudness every 0.1 s, so pauses in speech are found; null when there is no sound track
  function levels(blob) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC || !blob || blob.size > 400e6) return Promise.resolve(null);
    return blob.arrayBuffer().then(function (buf) {
      return new OAC(1, 8000, 8000).decodeAudioData(buf);   // promise form: no stray console error when there is no sound
    }).then(function (ab) {
      var d = ab.getChannelData(0), win = Math.round(ab.sampleRate * 0.1), out = new Float32Array(Math.ceil(d.length / win));
      for (var k = 0; k < out.length; k++) { var sum = 0, a = k * win, z = Math.min(d.length, a + win); for (var i = a; i < z; i++) sum += d[i] * d[i]; out[k] = Math.sqrt(sum / Math.max(1, z - a)); }
      return out;
    }).catch(function () { return null; });
  }
  var fastOn = localStorage.getItem('focus-reel:fast') !== '0';
  function detect() {
    show('busy'); $('busyText').textContent = 'Finding the action… 0%';
    return FR.analyze(src, function (p) {
      $('busyText').textContent = 'Finding the action… ' + Math.round(p * 100) + '%';
      $('busyBar').style.transform = 'scaleX(' + p + ')';
    }).then(function (an) {
      st.an = an;
      $('busyText').textContent = 'Listening for quiet parts…';
      return levels(st.blob).then(function (au) { st.audio = au; return an; });
    }).then(function (an) {
      st.evs = FR.events(an);
      st.segs = FR.plan(st.evs, st.dur, amount);
      st.quiet = FR.quiet(an, st.audio, st.dur);
      st.sel = -1;
      replan();
    });
  }
  function scrollTo$(sel) { if (K.lenis) K.lenis.scrollTo(sel, { offset: -10 }); else document.querySelector(sel).scrollIntoView(); }

  /* ---------- preview ---------- */
  // preview as sharp as the screen shows it, never above the export size
  function outSize() {
    var S = FR.SIZES[size], shown = $('pv').clientWidth * Math.min(2, window.devicePixelRatio || 1);
    var k = Math.max(0.4, Math.min(1, (shown || S.w / 2) / S.w));
    return { w: Math.round(S.w * k), h: Math.round(S.h * k) };
  }
  function replan() { st.path = FR.cameraPath(st.segs, st.dur, st.evs); drawCam(); draw(); }
  // the light band on the timeline: how zoomed the camera really is, glide in and out included
  function drawCam() {
    var cv = $('camStrip'), r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!r.width || !st.path) return;
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    var c = cv.getContext('2d'), W = cv.width, H = cv.height, n = st.path.length / 3;
    c.clearRect(0, 0, W, H); c.beginPath(); c.moveTo(0, H);
    for (var x = 0; x <= W; x += 2) { var i = Math.min(n - 1, Math.round(x / W * (n - 1))), s = st.path[i * 3 + 2]; c.lineTo(x, H - Math.min(1, (s - 1) / 1.4) * H); }
    c.lineTo(W, H); c.closePath(); c.fillStyle = 'rgba(255,209,102,0.16)'; c.fill();
  }
  window.addEventListener('resize', function () { drawCam(); });
  function draw() {
    if (!st.path) return;
    var o = outSize();
    if (out.width !== o.w || out.height !== o.h) { out.width = o.w; out.height = o.h; $('pv').style.aspectRatio = o.w + ' / ' + o.h; }
    var t = src.currentTime;
    var cam = st.picking ? { x: 0.5, y: 0.5, s: 1 } : FR.cameraAt(st.path, t);
    FR.drawFrame(oc, src, st.w, st.h, cam, style, o.w, o.h);
    $('tNow').textContent = fmt(t - st.trim[0]);
    $('head').style.left = (t / st.dur * 100) + '%';
  }
  function loop() {
    if (!st.playing) return;
    if (src.currentTime >= st.trim[1] - 0.02 || src.ended) { pause(); seekTo(st.trim[0]); return; }
    var f = fastOn && FR.fastAt(st.quiet || [], src.currentTime);
    if (src.playbackRate !== (f ? FR.FAST : 1)) { src.playbackRate = f ? FR.FAST : 1; src.muted = f; }
    draw();
    requestAnimationFrame(loop);
  }
  function play() {
    if (st.picking) return;
    if (src.currentTime >= st.trim[1] - 0.05 || src.currentTime < st.trim[0]) src.currentTime = st.trim[0];
    src.muted = false; src.playbackRate = 1;
    var p = src.play();
    st.playing = true; $('play').classList.add('on'); $('play').setAttribute('aria-label', 'Pause');
    if (p && p.catch) p.catch(function () { pause(); });
    requestAnimationFrame(loop);
  }
  function pause() { st.playing = false; src.pause(); $('play').classList.remove('on'); $('play').setAttribute('aria-label', 'Play'); draw(); }
  function seekTo(t) { FR.seek(src, Math.max(0, Math.min(st.dur, t))).then(draw); }
  $('play').addEventListener('click', function () { st.playing ? pause() : play(); });

  /* ---------- timeline ---------- */
  var track = $('track'), segsEl = $('segs');
  function tAt(clientX) { var r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * st.dur; }
  function renderSegs() {
    segsEl.innerHTML = '';
    st.segs.forEach(function (s, i) {
      var b = document.createElement('div');
      b.className = 'tl-seg' + (i === st.sel ? ' sel' : '');
      b.style.left = (s.start / st.dur * 100) + '%'; b.style.width = ((s.end - s.start) / st.dur * 100) + '%';
      b.dataset.i = i; b.tabIndex = 0; b.setAttribute('role', 'button');
      b.setAttribute('aria-label', 'Zoom ' + (i + 1) + ', ' + fmt(s.start) + ' to ' + fmt(s.end) + ', ' + s.scale.toFixed(1) + ' times');
      b.innerHTML = '<i class="h l"></i><span>' + s.scale.toFixed(1) + '×</span><button class="seg-x" type="button" tabindex="-1" aria-label="Delete zoom ' + (i + 1) + '" title="Delete this zoom">×</button><i class="h r"></i>';
      var x = b.querySelector('.seg-x');
      x.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      x.addEventListener('click', function (e) { e.stopPropagation(); select(i); removeSel(); });
      segsEl.appendChild(b);
      if (b.offsetWidth < 64) x.hidden = true;               // too narrow: select it and use Delete zoom
    });
    var a = st.trim[0] / st.dur * 100, z = st.trim[1] / st.dur * 100;
    var tl = $('timeline').style; tl.setProperty('--a', a + '%'); tl.setProperty('--b', z + '%'); tl.setProperty('--af', a / 100); tl.setProperty('--bf', z / 100);
    var fr = fastOn ? (st.quiet || []) : [];
    $('tDur').textContent = fmt(FR.paced(fr, st.trim[0], st.trim[1]));
    var qEl = $('quiet'); qEl.innerHTML = '';
    (st.quiet || []).forEach(function (q) { var d = document.createElement('i'); d.style.left = (q.start / st.dur * 100) + '%'; d.style.width = ((q.end - q.start) / st.dur * 100) + '%'; qEl.appendChild(d); });
    qEl.classList.toggle('off', !fastOn);
    var nq = (st.quiet || []).length, sv = (st.trim[1] - st.trim[0]) - FR.paced(st.quiet || [], st.trim[0], st.trim[1]);
    $('paceInfo').textContent = nq ? nq + (nq === 1 ? ' quiet stretch' : ' quiet stretches') + ' found (striped on the timeline). Playing them ' + FR.FAST + '× faster saves ' + (sv < 60 ? Math.round(sv) + (Math.round(sv) === 1 ? ' second' : ' seconds') : fmt(sv)) + '.' : 'No long quiet parts in this video. Nothing to speed up.';
    $('fastOn').checked = fastOn; $('fastOn').disabled = !nq;
    var n = st.segs.length;
    $('segInfo').textContent = n ? n + (n === 1 ? ' zoom is' : ' zooms are') + ' on the timeline. Select one to change or delete it.' : (amount === 'off' ? 'No automatic zooms. Click the video wherever you want one.' : 'No clear moments were found. Click the video wherever you want a zoom.');
    var s = st.segs[st.sel];
    $('segEdit').hidden = !s;
    $('delZoom2').hidden = !s;
    $('segTitle').textContent = s ? 'Zoom ' + (st.sel + 1) + ' of ' + n : 'Zooms';
    if (s) { $('zoomLvl').value = s.scale; $('zoomVal').textContent = s.scale.toFixed(1) + '×'; $('follow').checked = !!s.follow; }
    drawCam();
  }
  function select(i) { st.sel = i; renderSegs(); }
  var drag = null;
  track.addEventListener('pointerdown', function (e) {
    if (!st.dur) return;
    var segEl = e.target.closest('.tl-seg');
    track.setPointerCapture(e.pointerId);
    if (segEl) {
      var i = +segEl.dataset.i, s = st.segs[i];
      select(i);
      drag = { kind: e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'move', i: i, t0: tAt(e.clientX), s0: s.start, e0: s.end };
      seekTo(Math.max(s.start, Math.min(s.end, tAt(e.clientX))));
    } else {
      if (st.playing) pause();
      var tt = tAt(e.clientX), cam = st.path ? FR.cameraAt(st.path, tt) : null;
      drag = { kind: 'seek' }; seekTo(tt);
      if (cam && cam.s > 1.05) {
        // still zoomed here: the camera is gliding out of (or into) the nearest zoom, so select that one
        var best = -1, bd = 1e9;
        st.segs.forEach(function (s, i) { var dd = tt < s.start ? s.start - tt : tt > s.end ? tt - s.end : 0; if (dd < bd) { bd = dd; best = i; } });
        select(best);
        if (best >= 0) toast('The camera is still gliding from zoom ' + (best + 1) + ' here. It is selected, delete it or make it shorter.');
      } else select(-1);
    }
  });
  track.addEventListener('pointermove', function (e) {
    if (!drag) return;
    var t = tAt(e.clientX);
    if (drag.kind === 'seek') { seekTo(t); return; }
    var s = st.segs[drag.i], prev = st.segs[drag.i - 1], next = st.segs[drag.i + 1];
    var lo = prev ? prev.end : 0, hi = next ? next.start : st.dur, d = t - drag.t0, MIN = 0.6;
    if (drag.kind === 'move') {
      var len = drag.e0 - drag.s0, ns = Math.max(lo, Math.min(hi - len, drag.s0 + d));
      s.start = ns; s.end = ns + len;
    } else if (drag.kind === 'l') s.start = Math.max(lo, Math.min(s.end - MIN, drag.s0 + d));
    else s.end = Math.min(hi, Math.max(s.start + MIN, drag.e0 + d));
    renderSegs(); replan();
  });
  ['pointerup', 'pointercancel'].forEach(function (ev) { track.addEventListener(ev, function () { drag = null; }); });
  segsEl.addEventListener('keydown', function (e) {
    var el = e.target.closest('.tl-seg'); if (!el) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(+el.dataset.i); seekTo(st.segs[st.sel].start); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); select(+el.dataset.i); removeSel(); }
  });

  // trim handles
  function trimDrag(el, idx) {
    var on = false;
    el.addEventListener('pointerdown', function (e) { on = true; el.setPointerCapture(e.pointerId); e.stopPropagation(); });
    el.addEventListener('pointermove', function (e) {
      if (!on) return;
      setTrim(idx, tAt(e.clientX));
    });
    ['pointerup', 'pointercancel'].forEach(function (ev) { el.addEventListener(ev, function () { on = false; }); });
    el.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0;
      if (d) { e.preventDefault(); setTrim(idx, st.trim[idx] + d); }
    });
  }
  function setTrim(idx, t) {
    if (idx === 0) st.trim[0] = Math.max(0, Math.min(st.trim[1] - 1, t));
    else st.trim[1] = Math.min(st.dur, Math.max(st.trim[0] + 1, t));
    $('trimL').setAttribute('aria-valuetext', fmt(st.trim[0])); $('trimR').setAttribute('aria-valuetext', fmt(st.trim[1]));
    renderSegs(); seekTo(st.trim[idx]);
  }
  trimDrag($('trimL'), 0); trimDrag($('trimR'), 1);

  /* ---------- zoom editing ---------- */
  $('zoomLvl').addEventListener('input', function () {
    var s = st.segs[st.sel]; if (!s) return;
    s.scale = +this.value; $('zoomVal').textContent = s.scale.toFixed(1) + '×';
    renderSegs(); replan();
  });
  function removeSel() {
    if (st.sel < 0) return;
    st.segs.splice(st.sel, 1); st.sel = -1; renderSegs(); replan();
    toast('Zoom deleted');
  }
  $('delZoom').addEventListener('click', removeSel);
  $('delZoom2').addEventListener('click', removeSel);
  $('fastOn').addEventListener('change', function () { fastOn = this.checked; try { localStorage.setItem('focus-reel:fast', fastOn ? '1' : '0'); } catch (x) {} renderSegs(); });
  $('follow').addEventListener('change', function () { var s = st.segs[st.sel]; if (s) { s.follow = this.checked; replan(); } });
  // mouse wheel over the video: zoom in or out right here
  $('pv').addEventListener('wheel', function (e) {
    if (!st.path || st.picking) return;
    e.preventDefault();
    var t = src.currentTime, i = st.segs.findIndex(function (s) { return t >= s.start && t < s.end; });
    if (i < 0) {
      if (e.deltaY > 0) return;
      var r = out.getBoundingClientRect(), o = outSize();
      var p = FR.sourcePoint((e.clientX - r.left) / r.width * o.w, (e.clientY - r.top) / r.height * o.h, st.w, st.h, FR.cameraAt(st.path, t), style, o.w, o.h);
      if (!p) return;
      var next = st.segs.find(function (s) { return s.start > t; }), end = Math.min(st.dur, t + 2.5, next ? next.start : 1e9);
      if (end - t < 0.6) { toast('Not enough room before the next zoom.'); return; }
      st.segs.push({ start: t, end: end, x: p.x, y: p.y, scale: 1.3, follow: false });
      st.segs.sort(function (a, b) { return a.start - b.start; });
      i = st.segs.findIndex(function (s) { return s.start === t; });
    }
    var s = st.segs[i];
    s.scale = Math.round(Math.max(1.2, Math.min(3, s.scale + (e.deltaY < 0 ? 0.1 : -0.1))) * 10) / 10;
    st.sel = i; renderSegs(); replan();
  }, { passive: false });
  function startPick() {
    if (st.playing) pause();
    st.picking = true; $('pickHint').hidden = false; $('pv').classList.add('picking'); draw();
  }
  function endPick() { st.picking = false; $('pickHint').hidden = true; $('pv').classList.remove('picking'); draw(); }
  $('refocus').addEventListener('click', startPick);
  $('addZoom').addEventListener('click', function () {
    var t = src.currentTime, end = Math.min(st.dur, t + 2.5);
    var hit = st.segs.findIndex(function (s) { return t >= s.start && t < s.end; });
    if (hit >= 0) { select(hit); toast('There is already a zoom here. It is selected.'); return; }
    var next = st.segs.find(function (s) { return s.start > t; });
    if (next) end = Math.min(end, next.start);
    if (end - t < 0.6) { toast('Not enough room before the next zoom.'); K.shake($('addZoom')); return; }
    st.segs.push({ start: t, end: end, x: 0.5, y: 0.5, scale: 1.8, follow: false });
    st.segs.sort(function (a, b) { return a.start - b.start; });
    st.sel = st.segs.findIndex(function (s) { return s.start === t; });
    renderSegs(); replan(); startPick();
  });
  out.addEventListener('click', function (e) {
    if (!st.picking) { clickZoom(e); return; }
    var r = out.getBoundingClientRect(), o = outSize();
    var p = FR.sourcePoint((e.clientX - r.left) / r.width * o.w, (e.clientY - r.top) / r.height * o.h, st.w, st.h, { x: 0.5, y: 0.5, s: 1 }, style, o.w, o.h);
    if (!p) { toast('Click inside the video.'); return; }
    var s = st.segs[st.sel];
    if (s) { s.x = p.x; s.y = p.y; s.follow = false; }
    endPick(); replan();
    if (s) seekTo(s.start + Math.min(1, (s.end - s.start) / 2));
  });
  document.addEventListener('keydown', function (e) {
    if ($('editor').hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.closest('.tl-seg, [role=slider]')) return;
    if (e.key === 'Escape' && st.picking) endPick();
    if (e.key === ' ' && e.target === document.body) { e.preventDefault(); st.playing ? pause() : play(); }
  });
  // click the video: zoom right there, from this moment, for 3 seconds (or move the zoom that is already on)
  function clickZoom(e) {
    if (!st.path) return;
    var t = src.currentTime, r = out.getBoundingClientRect(), o = outSize();
    var p = FR.sourcePoint((e.clientX - r.left) / r.width * o.w, (e.clientY - r.top) / r.height * o.h, st.w, st.h, FR.cameraAt(st.path, t), style, o.w, o.h);
    if (!p) return;
    var hit = st.segs.findIndex(function (s) { return t >= s.start && t < s.end; });
    if (hit >= 0) { var h = st.segs[hit]; h.x = p.x; h.y = p.y; h.follow = false; st.sel = hit; renderSegs(); replan(); return; }
    var next = st.segs.find(function (s) { return s.start > t; }), end = Math.min(st.dur, t + 3, next ? next.start : 1e9);
    if (end - t < 0.6) { toast('Not enough room before the next zoom.'); return; }
    st.segs.push({ start: t, end: end, x: p.x, y: p.y, scale: 1.8, follow: false });
    st.segs.sort(function (a, b) { return a.start - b.start; });
    st.sel = st.segs.findIndex(function (s) { return s.start === t; });
    renderSegs(); replan();
  }
  function setAmount(v) {
    amount = v; try { localStorage.setItem('focus-reel:amount', v); } catch (x) {}
    var r = document.querySelector('#amount input[value=' + v + ']'); if (r) r.checked = true;
  }
  setAmount(amount);
  document.querySelectorAll('#amount input').forEach(function (r) {
    r.addEventListener('change', function () {
      setAmount(r.value);
      if (!st.evs) return;
      st.segs = FR.plan(st.evs, st.dur, amount); st.sel = -1; renderSegs(); replan();
      toast(st.segs.length ? st.segs.length + (st.segs.length === 1 ? ' zoom' : ' zooms') + ' placed' : 'No automatic zooms');
    });
  });
  $('clearZooms').addEventListener('click', function () {
    st.segs = []; st.sel = -1; setAmount('off'); renderSegs(); replan();
    toast('All zooms removed. Click the video to add your own.');
  });

  /* ---------- look ---------- */
  var backs = $('backs');
  Object.keys(FR.BACKS).forEach(function (k) {
    var b = document.createElement('button'), st0 = FR.BACKS[k].stops;
    b.type = 'button'; b.className = 'back'; b.dataset.back = k; b.title = FR.BACKS[k].name;
    b.setAttribute('aria-label', FR.BACKS[k].name); b.setAttribute('aria-pressed', String(style.back === k));
    b.style.background = 'linear-gradient(135deg,' + st0[0] + ',' + st0[1] + ' 55%,' + st0[2] + ')';
    b.addEventListener('click', function () {
      style.back = k; backs.querySelectorAll('.back').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      savePrefs(); draw();
    });
    backs.appendChild(b);
  });
  $('pad').value = style.pad; $('radius').value = style.radius; $('shadow').checked = style.shadow;
  function padText() { $('padVal').textContent = Math.round(style.pad * 100) + '%'; }
  padText();
  $('pad').addEventListener('input', function () { style.pad = +this.value; padText(); savePrefs(); draw(); });
  $('radius').addEventListener('input', function () { style.radius = +this.value; savePrefs(); draw(); });
  $('shadow').addEventListener('change', function () { style.shadow = this.checked; savePrefs(); draw(); });
  document.querySelector('#sizes input[value=' + size + ']').checked = true;
  $('sizes').addEventListener('change', function (e) { size = e.target.value; savePrefs(); draw(); });

  /* ---------- export ---------- */
  var mime = FR.pickMime();
  $('fmtNote').textContent = mime == null ? 'This browser can\'t save video. Use Chrome, Edge or Safari.'
    : /mp4/.test(mime) ? 'Saves as MP4, ready for X.' : 'This browser saves WebM. X needs MP4, so export in Chrome, Edge or Safari for X.';
  var abort = null;
  $('exportBtn').addEventListener('click', function () {
    if (!st.url || abort) return;
    pause();
    abort = new AbortController();
    $('exportBtn').disabled = true; $('exporting').hidden = false; $('expBar').style.transform = 'scaleX(0)';
    FR.exportVideo(st.url, st.path, Object.assign({}, style), size, st.trim.slice(), function (p) {
      $('expBar').style.transform = 'scaleX(' + p + ')'; $('expText').textContent = 'Exporting… ' + Math.round(p * 100) + '%';
    }, abort.signal, fastOn ? (st.quiet || []) : []).then(function (r) {
      var a = document.createElement('a'), ext = /mp4/.test(r.mime) ? 'mp4' : 'webm';
      a.href = URL.createObjectURL(r.blob); a.download = 'focus-reel-' + size + '.' + ext;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
      K.success($('exportBtn'), 'Saved', 1800);
      K.burst($('exportBtn'), { colors: ['#ff7a45', '#ffd166', '#8b7bff'], round: false, count: 18 });
    }).catch(function (e) {
      toast(e && e.message ? e.message : 'Export failed.');
    }).then(function () {
      abort = null; $('exportBtn').disabled = false; $('exporting').hidden = true; $('expText').textContent = 'Exporting…';
    });
  });
  $('cancelExp').addEventListener('click', function () { if (abort) abort.abort(); });
  $('restart').addEventListener('click', function () {
    pause(); if (st.url) URL.revokeObjectURL(st.url);
    st = { url: null, dur: 0, w: 0, h: 0, evs: [], segs: [], trim: [0, 0], path: null, sel: -1, picking: false, playing: false, an: null };
    src.removeAttribute('src'); src.load(); show('start');
  });
  src.addEventListener('seeked', function () { if (!st.playing) draw(); });

  K.smooth();
  K.magnet('.magnet', 0.25);
  window.FRStudio = { load: load, state: function () { return st; } }; // used by the self-test
})();
