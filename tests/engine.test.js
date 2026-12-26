// Tests for the Focus Reel engine: change detection, zoom planning, quiet stretches, the camera and the frame maths.
// Run: node --test tests/   (Node 18+, no packages needed)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// engine.js is a browser script that sets window.FR; run it in a small sandbox
const sandbox = { window: {}, Math, Float32Array, Uint8Array, Uint16Array, Promise, isFinite };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'engine.js'), 'utf8'), sandbox);
const FR = sandbox.window.FR;

const GW = FR.GW, GH = FR.GH, N = GW * GH, PX = 320 * 180, STEP = 0.1;

// a fake analysis: one sample every 0.1 s; paint(t, cells) fills in the changed pixels per grid cell
function analysis(duration, paint) {
  const samples = [];
  for (let k = 1; k * STEP <= duration + 1e-9; k++) {
    const t = +(k * STEP).toFixed(2), cells = new Uint16Array(N);
    paint(t, cells);
    let total = 0; for (let i = 0; i < N; i++) total += cells[i];
    samples.push({ t, cells, total });
  }
  return { samples, duration, w: 1920, h: 1080, px: PX };
}
// fill a block of grid cells (cx0..cx1, cy0..cy1 inclusive) with v changed pixels each
function block(cells, cx0, cy0, cx1, cy1, v) {
  for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) cells[y * GW + x] = v;
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;

/* ---------- events ---------- */
test('a dialog opening becomes one big event centred on it', () => {
  // cells 20..25 x 4..7 change at t = 3.0 s (about 0.72, 0.33 of the screen)
  const an = analysis(10, (t, c) => { if (t === 3) block(c, 20, 4, 25, 7, 80); });
  const evs = FR.events(an);
  assert.equal(evs.length, 1);
  assert.ok(evs[0].big);
  assert.ok(near(evs[0].x, 23 / GW, 0.01), 'x ' + evs[0].x);
  assert.ok(near(evs[0].y, 6 / GH, 0.01), 'y ' + evs[0].y);
});

test('a clock that changes all the time is ignored', () => {
  // cell (1,1) changes every sample; a real change happens once at t = 5
  const an = analysis(12, (t, c) => { c[1 * GW + 1] = 40; if (t === 5) block(c, 10, 8, 13, 10, 60); });
  const evs = FR.events(an);
  assert.ok(an.noisy[1 * GW + 1], 'clock cell marked noisy');
  assert.equal(evs.length, 1);
  assert.ok(near(evs[0].x, 12 / GW, 0.01));
});

test('a scroll that changes most of the screen is skipped', () => {
  const an = analysis(10, (t, c) => { if (t === 4) block(c, 0, 0, GW - 1, GH - 1, 100); });
  assert.equal(FR.events(an).length, 0);
});

test('the first 0.35 s (the share prompt closing) is skipped', () => {
  const an = analysis(10, (t, c) => { if (t <= 0.3) block(c, 5, 5, 8, 8, 80); });
  assert.equal(FR.events(an).length, 0);
});

/* ---------- plan ---------- */
const big = (t, x, y, mag) => ({ t, x, y, w: 0.12, h: 0.1, mag: mag || 900, big: true });
const small = (t, x, y) => ({ t, x, y, w: 0.04, h: 0.04, mag: 20, big: false });

test('Off places no zooms', () => {
  assert.equal(FR.plan([big(3, 0.5, 0.5)], 20, 'off').length, 0);
});

test('Calm: one real change gives one held zoom', () => {
  const segs = FR.plan([big(3, 0.7, 0.3)], 20, 'calm');
  assert.equal(segs.length, 1);
  const s = segs[0];
  assert.ok(near(s.start, 2.5, 1e-9) && s.end >= 5.8, JSON.stringify(s));
  assert.ok(s.scale >= 1.4 && s.scale <= 1.7);
  assert.equal(s.follow, false, 'a real change holds still');
});

test('Calm keeps zooms 3 s apart and at most one per 8 s', () => {
  const evs = [];
  for (let t = 1; t < 24; t += 1.2) evs.push(big(t, (t * 0.37) % 1, (t * 0.61) % 1, 500 + t * 10));
  const segs = FR.plan(evs, 24, 'calm');
  assert.ok(segs.length <= 3, 'count ' + segs.length);
  for (let i = 1; i < segs.length; i++) assert.ok(segs[i].start >= segs[i - 1].end - 1e-9, 'no overlap');
});

test('Lively keeps more zooms than Calm', () => {
  const evs = [1, 5, 9, 13, 17].map((t, i) => big(t, i % 2 ? 0.2 : 0.8, 0.5, 600));
  assert.ok(FR.plan(evs, 20, 'lively').length > FR.plan(evs, 20, 'calm').length);
});

test('Typing in one spot starts a zoom that follows; a cursor moving across the screen does not', () => {
  const typing = [], wander = [];
  for (let k = 0; k < 20; k++) {
    typing.push(small(4 + k * 0.1, 0.4 + k * 0.002, 0.6));
    wander.push(small(4 + k * 0.1, 0.1 + k * 0.08, 0.2 + k * 0.03));   // about one screen width per 1.2 s
  }
  const t = FR.plan(typing, 12, 'lively');
  assert.equal(t.length, 1);
  assert.equal(t[0].follow, true);
  assert.equal(FR.plan(wander, 12, 'lively').length, 0);
});

test('Every zoom lasts at least 0.6 s and stays inside the video', () => {
  const evs = [];
  for (let t = 0.5; t < 30; t += 0.7) evs.push(big(t, Math.abs(Math.sin(t)), Math.abs(Math.cos(t)), 300 + (t * 97) % 500));
  ['calm', 'lively'].forEach(a => FR.plan(evs, 30, a).forEach(s => {
    assert.ok(s.end - s.start >= 0.6 - 1e-9);
    assert.ok(s.start >= 0 && s.end <= 30);
    assert.ok(s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1);
  }));
});

/* ---------- quiet stretches ---------- */
test('A still, silent stretch is found, with 0.3 s kept at each side', () => {
  // busy until 2 s and after 8 s
  const an = analysis(10, (t, c) => { if (t <= 2 || t >= 8) block(c, 3, 3, 4, 4, 30); });
  FR.events(an);
  const q = FR.quiet(an, null, 10);
  assert.equal(q.length, 1);
  assert.ok(near(q[0].start, 2.4, 0.11) && near(q[0].end, 7.6, 0.11), JSON.stringify(q));
});

test('Talking keeps normal speed even when the screen is still', () => {
  const an = analysis(10, (t, c) => { if (t <= 2 || t >= 8) block(c, 3, 3, 4, 4, 30); });
  const loud = new Float32Array(101).fill(0.05);
  assert.equal(FR.quiet(an, loud, 10).length, 0);
});

test('paced: a quiet part plays 4x faster', () => {
  assert.equal(FR.FAST, 4);
  assert.ok(near(FR.paced([{ start: 2, end: 6 }], 0, 10), 7, 1e-9));       // 4 s become 1 s
  assert.ok(near(FR.paced([{ start: 2, end: 6 }], 4, 10), 4.5, 1e-9));     // trimmed start
  assert.ok(FR.fastAt([{ start: 2, end: 6 }], 3) && !FR.fastAt([{ start: 2, end: 6 }], 6));
});

/* ---------- camera ---------- */
test('The camera settles on each zoom and returns to the full view', () => {
  const segs = [{ start: 2, end: 6, x: 0.8, y: 0.25, scale: 1.6, follow: false }];
  const p = FR.cameraPath(segs, 10, []);
  const at = t => FR.cameraAt(p, t);
  assert.ok(near(at(1).s, 1, 1e-6));
  const mid = at(5);
  assert.ok(near(mid.s, 1.6, 0.01), 'scale ' + mid.s);
  // the view stays inside the recording, so x is clamped to 1 - 0.5 / scale
  assert.ok(near(mid.x, Math.min(0.8, 1 - 0.5 / mid.s), 0.01), 'x ' + mid.x);
  assert.ok(near(at(9.5).s, 1, 0.01));
});

test('The camera never jumps and never shows outside the video', () => {
  const segs = [{ start: 1, end: 3, x: 0.05, y: 0.95, scale: 2, follow: false }, { start: 3, end: 5, x: 0.95, y: 0.05, scale: 1.4, follow: false }];
  const p = FR.cameraPath(segs, 7, []);
  for (let i = 1; i < p.length / 3; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], s = p[i * 3 + 2], h = 0.5 / s;
    assert.ok(s >= 1 && x >= h - 1e-6 && x <= 1 - h + 1e-6 && y >= h - 1e-6 && y <= 1 - h + 1e-6, 'frame ' + i);
    assert.ok(Math.abs(x - p[i * 3 - 3]) < 0.06 && Math.abs(s - p[i * 3 - 1]) < 0.06, 'smooth at frame ' + i);
  }
});

test('A follow zoom pans after the action', () => {
  const evs = []; for (let t = 2; t < 6; t += 0.1) evs.push(small(t, 0.3 + (t - 2) * 0.1, 0.5));
  const p = FR.cameraPath([{ start: 2, end: 6, x: 0.3, y: 0.5, scale: 1.5, follow: true }], 8, evs);
  assert.ok(FR.cameraAt(p, 5.5).x > FR.cameraAt(p, 3).x + 0.15);
});

/* ---------- frame maths ---------- */
test('layout fits the video inside the padding, centred', () => {
  const L = FR.layout(1920, 1080, 1920, 1080, 0.07);
  const pad = Math.round(1080 * 0.07);
  assert.ok(near(L.h, 1080 - 2 * pad, 1e-9) && near(L.x + L.w / 2, 960, 1e-9));
  const T = FR.layout(1080, 1920, 1920, 1080, 0.07);          // tall output, wide video
  assert.ok(near(T.w, 1080 - 2 * Math.round(1080 * 0.07), 1e-9) && near(T.y + T.h / 2, 960, 1e-9));
});

test('sourcePoint maps a click on the output back to the recording', () => {
  const style = { pad: 0.07 }, L = FR.layout(1920, 1080, 1920, 1080, 0.07);
  const c = FR.sourcePoint(960, 540, 1920, 1080, { x: 0.5, y: 0.5, s: 1 }, style, 1920, 1080);
  assert.ok(near(c.x, 0.5, 1e-9) && near(c.y, 0.5, 1e-9));
  const z = FR.sourcePoint(L.x + L.w, L.y + L.h, 1920, 1080, { x: 0.75, y: 0.75, s: 2 }, style, 1920, 1080);
  assert.ok(near(z.x, 1, 1e-9) && near(z.y, 1, 1e-9));         // zoomed into the lower right quarter
  assert.equal(FR.sourcePoint(5, 5, 1920, 1080, { x: 0.5, y: 0.5, s: 1 }, style, 1920, 1080), null);
});
