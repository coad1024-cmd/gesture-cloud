import test from 'node:test';
import assert from 'node:assert/strict';
import {
  controlFromMP, controlFromMouse, createEyeGrabCallbacks, createGestureController, predictCtls,
} from '../../public/src/gestures.js';
import { setCloud } from '../../public/src/cloud.js';
import {
  Calib, DIM, EYE, G, P, SEL, VIEW, VOICE, app, ctls, ctl, lat, mouse, undoState,
} from '../../public/src/state.js';

function seedDenseCloud() {
  const pts = [];
  for (let i = 0; i < 40; i++) {
    pts.push({ x: 0.4 + (i % 5) * 0.01, y: 0.4 + Math.floor(i / 5) * 0.01, c: [1, 1, 1] });
  }
  setCloud(pts);
}

test('lasso draw finishes cleanly via actLeave when hand drops out > 0.3s', () => {
  seedDenseCloud();
  const gc = createGestureController({ startGrab: () => {}, dropGrab: () => {} });
  gc.gestureReset();

  const x0 = 0.35 * DIM.W;
  const x1 = 0.55 * DIM.W;
  const y0 = 0.35 * DIM.H;
  const y1 = 0.55 * DIM.H;

  gc.simHands([{ x: x0, y: y0, pose: 'point', tip: [x0, y0], o: 0.4 }], 1.0);
  gc.simHands([{ x: x0, y: y0, pose: 'point', tip: [x0, y0], o: 0.4 }], 1.15);
  gc.simHands([{ x: (x0 + x1) / 2, y: y0, pose: 'point', tip: [(x0 + x1) / 2, y0], o: 0.4 }], 1.18);
  gc.simHands([{ x: x1, y: y0, pose: 'point', tip: [x1, y0], o: 0.4 }], 1.20);
  gc.simHands([{ x: x1, y: (y0 + y1) / 2, pose: 'point', tip: [x1, (y0 + y1) / 2], o: 0.4 }], 1.23);
  gc.simHands([{ x: x1, y: y1, pose: 'point', tip: [x1, y1], o: 0.4 }], 1.25);
  gc.simHands([{ x: x0, y: y1, pose: 'point', tip: [x0, y1], o: 0.4 }], 1.30);
  assert.ok(G.lasso !== null && ctls[0].act === 'draw');

  // Hand leaves frame for > 0.3s -> loseCtl -> resetCtl must invoke actLeave -> finishLasso
  gc.simHands([], 1.75);
  assert.equal(G.lasso, null);
  assert.equal(ctls[0].act, 'none');
  assert.ok(SEL.count > 0);
});

test('eye grab drops cleanly when grabbing hand leaves frame while second hand remains', () => {
  seedDenseCloud();
  EYE.simUntil = performance.now() + 5000;
  EYE.hoverAt = performance.now();
  EYE.hover = { idx: Int32Array.from([0, 1, 2, 3]), sel: false };
  EYE.grab = null;

  const eyeCbs = createEyeGrabCallbacks();
  const gc = createGestureController(eyeCbs);
  gc.gestureReset();

  gc.simHands([
    { x: 300, y: 300, pose: 'fist', tip: [300, 300], o: 0.1 },
    { x: 900, y: 300, pose: 'relaxed', tip: [900, 300], o: 0.5 },
  ], 1.0);
  gc.simHands([
    { x: 300, y: 300, pose: 'fist', tip: [300, 300], o: 0.1 },
    { x: 900, y: 300, pose: 'relaxed', tip: [900, 300], o: 0.5 },
  ], 1.1);
  assert.ok(EYE.grab !== null && EYE.grab.ctl === ctls[0]);

  // Grabbing hand disappears while second hand remains active -> dropGrab must fire
  gc.simHands([{ x: 900, y: 300, pose: 'relaxed', tip: [900, 300], o: 0.5 }], 1.5);
  assert.equal(EYE.grab, null);
  EYE.simUntil = 0;
});

test('pendingClear produces exactly one undo entry and paint-then-zoom preserves undo without resetting zoom', () => {
  seedDenseCloud();
  const gc = createGestureController({ startGrab: () => {}, dropGrab: () => {} });
  gc.gestureReset();

  // Select 5 points first
  const m = new Uint8Array(P.n);
  for (let i = 0; i < 5; i++) m[i] = 1;
  SEL.m = m;
  SEL.count = 5;
  VOICE.undo.length = 0;

  // Pinch in empty space for > 0.25s to clear, then release
  gc.simHands([{ x: 1100, y: 700, pose: 'pinch', tip: [1100, 700], o: 0.3 }], 2.0);
  gc.simHands([{ x: 1100, y: 700, pose: 'pinch', tip: [1100, 700], o: 0.3 }], 2.1);
  gc.simHands([{ x: 1100, y: 700, pose: 'pinch', tip: [1100, 700], o: 0.3 }], 2.4);
  assert.equal(SEL.count, 0);
  gc.simHands([{ x: 1100, y: 700, pose: 'relaxed', tip: [1100, 700], o: 0.5 }], 2.5);
  gc.simHands([{ x: 1100, y: 700, pose: 'relaxed', tip: [1100, 700], o: 0.5 }], 2.65);
  assert.equal(VOICE.undo.length, 1);

  // Paint near dense cloud, then join second hand to zoom (> 0.25s)
  VOICE.undo.length = 0;
  const px = 0.42 * DIM.W;
  const py = 0.42 * DIM.H;
  gc.simHands([{ x: px, y: py, pose: 'pinch', tip: [px, py], o: 0.3 }], 4.0);
  gc.simHands([{ x: px, y: py, pose: 'pinch', tip: [px, py], o: 0.3 }], 4.1);
  gc.simHands([{ x: px + 25, y: py + 10, pose: 'pinch', tip: [px + 25, py + 10], o: 0.3 }], 4.4);
  assert.ok(SEL.count > 0);
  gc.simHands([
    { x: px + 25, y: py + 10, pose: 'pinch', tip: [px + 25, py + 10], o: 0.3 },
    { x: px + 180, y: py + 10, pose: 'pinch', tip: [px + 180, py + 10], o: 0.3 },
  ], 4.5);
  gc.simHands([
    { x: px + 25, y: py + 10, pose: 'pinch', tip: [px + 25, py + 10], o: 0.3 },
    { x: px + 180, y: py + 10, pose: 'pinch', tip: [px + 180, py + 10], o: 0.3 },
  ], 4.58);
  gc.simHands([
    { x: px + 25, y: py + 10, pose: 'pinch', tip: [px + 25, py + 10], o: 0.3 },
    { x: px + 360, y: py + 10, pose: 'pinch', tip: [px + 360, py + 10], o: 0.3 },
  ], 4.66);
  const zAfter = VIEW.z;
  assert.ok(zAfter > 1.2);
  assert.equal(VOICE.undo.length, 1);
  assert.equal(undoState(), true);
  assert.equal(SEL.count, 0);
  assert.equal(VIEW.z, zAfter);
});

test('two-hand pan divides delta by panCount and mouse entry zeroes velocity spike', () => {
  seedDenseCloud();
  const gc = createGestureController({ startGrab: () => {}, dropGrab: () => {} });
  gc.gestureReset();

  // Two flat palms move right by 100px -> net pan should match 100 * S.pan (not 200 * S.pan)
  gc.simHands([
    { x: 300, y: 300, pose: 'flat', tip: [300, 300], o: 0.7 },
    { x: 600, y: 300, pose: 'flat', tip: [600, 300], o: 0.7 },
  ], 1.0);
  gc.simHands([
    { x: 300, y: 300, pose: 'flat', tip: [300, 300], o: 0.7 },
    { x: 600, y: 300, pose: 'flat', tip: [600, 300], o: 0.7 },
  ], 1.15);
  const xStart = VIEW.x;
  gc.simHands([
    { x: 400, y: 300, pose: 'flat', tip: [400, 300], o: 0.7 },
    { x: 700, y: 300, pose: 'flat', tip: [700, 300], o: 0.7 },
  ], 1.25);
  const singleDelta = Math.abs(VIEW.x - xStart);
  assert.ok(singleDelta > 5 && singleDelta < 180, `unexpected pan delta ${singleDelta}`);

  // Mouse entry velocity check
  ctl.active = false;
  ctl.x = 100;
  ctl.y = 100;
  ctl.vx = 999;
  ctl.vy = -999;
  mouse.inside = true;
  mouse.x = 900;
  mouse.y = 600;
  controlFromMouse(0.016);
  assert.equal(ctl.vx, 0);
  assert.equal(ctl.vy, 0);
  mouse.inside = false;
});

test('gestureReset clears G.resetAt, G.handAt, G.t, and per-controller cooldown/calm state', () => {
  seedDenseCloud();
  const eyeCbs = createEyeGrabCallbacks();
  const gc = createGestureController(eyeCbs);
  gc.gestureReset();

  // Drive two-hand pan until resetAt triggers (-1), plus set handAt and controller cooldown/calm
  VIEW.z = 2;
  gc.simHands([
    { x: 300, y: 300, pose: 'flat', tip: [300, 300], o: 0.7 },
    { x: 600, y: 300, pose: 'flat', tip: [600, 300], o: 0.7 },
  ], 100.0);
  gc.simHands([
    { x: 300, y: 300, pose: 'flat', tip: [300, 300], o: 0.7 },
    { x: 600, y: 300, pose: 'flat', tip: [600, 300], o: 0.7 },
  ], 100.2);
  assert.ok(G.resetAt !== null && G.handAt !== null);
  gc.simHands([
    { x: 300, y: 300, pose: 'flat', tip: [300, 300], o: 0.7 },
    { x: 600, y: 300, pose: 'flat', tip: [600, 300], o: 0.7 },
  ], 100.9);
  assert.equal(G.resetAt, -1);

  ctls[0].coolUntil = 999;
  ctls[0].calm = true;
  ctls[0].candT = 100.9;
  ctls[0].selMoved = true;

  gc.gestureReset();

  assert.equal(G.zoom, null);
  assert.equal(G.lasso, null);
  assert.equal(G.snap, null);
  assert.equal(G.t, 0);
  assert.equal(G.resetAt, null);
  assert.equal(G.handAt, null);
  for (const c of ctls) {
    assert.equal(c.pose, 'none');
    assert.equal(c.cand, 'none');
    assert.equal(c.candT, 0);
    assert.equal(c.act, 'none');
    assert.equal(c.spent, false);
    assert.equal(c.selAdded, false);
    assert.equal(c.selMoved, false);
    assert.equal(c.pendingClear, false);
    assert.equal(c.coolUntil, 0);
    assert.equal(c.calm, false);
  }
});

test('fast single-hand move keeps ctls[0] without ghost hand and brief jitter preserves active lasso', () => {
  seedDenseCloud();
  const gc = createGestureController({ startGrab: () => {}, dropGrab: () => {} });
  gc.gestureReset();
  ctls.forEach((c) => { c.active = false; c.hand = null; c.lost = 0; });

  gc.simHands([{ x: 200, y: 300, pose: 'point', tip: [200, 300], o: 0.4 }], 1.0);
  gc.simHands([{ x: 200, y: 300, pose: 'point', tip: [200, 300], o: 0.4 }], 1.15);
  assert.equal(ctls[0].active, true);
  assert.equal(ctls[0].act, 'draw');
  assert.equal(ctls[1].active, false);

  // Jump > 0.25 * DIM.W (550px) in a single frame -> must rescue onto ctls[0], never spawn ghost ctls[1]
  gc.simHands([{ x: 750, y: 300, pose: 'point', tip: [750, 300], o: 0.4 }], 1.25);
  assert.equal(ctls[0].active, true);
  assert.equal(ctls[0].act, 'draw');
  assert.equal(ctls[1].active, false);

  // Brief 90ms relaxed jitter (< 0.14s) must NOT exit active 'point' draw
  gc.simHands([{ x: 780, y: 320, pose: 'relaxed', tip: [780, 320], o: 0.5 }], 1.33);
  gc.simHands([{ x: 800, y: 340, pose: 'relaxed', tip: [800, 340], o: 0.5 }], 1.41);
  assert.equal(ctls[0].act, 'draw');

  // Returning to point resets candidate and keeps lasso alive
  gc.simHands([{ x: 820, y: 360, pose: 'point', tip: [820, 360], o: 0.4 }], 1.48);
  assert.equal(ctls[0].act, 'draw');
  assert.ok(G.lasso !== null);
  gc.gestureReset();
});

test('predictCtls clamps large velocity spikes and Calib.fist/open calibrates MediaPipe poses', () => {
  seedDenseCloud();
  const gc = createGestureController({ startGrab: () => {}, dropGrab: () => {} });
  gc.gestureReset();
  const prevSrc = app.source;
  const prevSim = app.simUntil;
  const prevCap = lat.capAt;
  const prevFist = Calib.fist;
  const prevOpen = Calib.open;

  try {
    app.source = 'camera';
    app.simUntil = 0;
    lat.capAt = performance.now() - 80;
    ctls[0].active = true;
    ctls[0].fx = 500;
    ctls[0].fy = 400;
    ctls[0].R = 160;
    ctls[0].f.x.dx = 10000;
    ctls[0].f.y.dx = 0;
    predictCtls();
    assert.ok(ctls[0].x - ctls[0].fx <= 60.01, `Predicted jump too large: ${ctls[0].x - ctls[0].fx}`);

    // Without Calib, o = 0.45 reads 'relaxed'. With Calib.fist/open anchored, it reads 'fist'.
    Calib.fist = [0.40, 0.20, 0.30];
    Calib.open = [0.85, 0.80, 0.80];
    const makeFrameHand = () => ({
      sx: 500,
      sy: 400,
      palm: 0.1,
      feat: [0.42, 0.22, 0.32],
      pose: { ext: [0.42, 0.42, 0.42, 0.42], pinch: 0.8, bunch: 0.8, o: 0.45, feat: [0.42, 0.22, 0.32] },
      tipI: { x: 500, y: 380 },
      pinchPt: { x: 500, y: 380 },
      gesture: 'None',
      score: 1,
      poseName: 'relaxed',
      ctl: null,
    });
    controlFromMP([makeFrameHand()], 2.0);
    gc.gestureStep(2.0);
    controlFromMP([makeFrameHand()], 2.1);
    gc.gestureStep(2.1);
    assert.equal(ctls[0].pose, 'fist');
  } finally {
    app.source = prevSrc;
    app.simUntil = prevSim;
    lat.capAt = prevCap;
    Calib.fist = prevFist;
    Calib.open = prevOpen;
    gc.gestureReset();
    ctls.forEach((c) => { c.active = false; c.hand = null; });
  }
});
