import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptBackground, analyzeClassic, createVisionState, feedBackground,
  opennessClassic, sampleColour, startBackgroundCapture, visionResize,
} from '../../public/src/vision-classic.js';

function makeSolidRGBA(w, h, r, g, b) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px[4 * i] = r;
    px[4 * i + 1] = g;
    px[4 * i + 2] = b;
    px[4 * i + 3] = 255;
  }
  return px;
}

function drawCircleRGBA(px, w, h, cx, cy, rad, r, g, b) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) {
        const j = (y * w + x) * 4;
        px[j] = r;
        px[j + 1] = g;
        px[j + 2] = b;
      }
    }
  }
}

test('visionResize safely guards NaN and zero video dimensions and clears stale frame', () => {
  const V = createVisionState();
  V.frame = { data: new Uint8ClampedArray(4) };
  visionResize(V, 192, NaN);
  assert.equal(V.frame, null);
  assert.equal(V.w, 192);
  assert.equal(V.h, 144);
  assert.equal(V.mask.length, 192 * 144);

  visionResize(V, 0, -10);
  assert.ok(V.w >= 16 && V.h >= 12);
});

test('adaptBackground does not absorb skin during colour calibration or large foreground loss', () => {
  const w = 96;
  const h = 72;
  const V = createVisionState(w, h);
  visionResize(V, w, h);

  startBackgroundCapture(V, null, 2);
  const bgPx = makeSolidRGBA(w, h, 80, 90, 100);
  feedBackground(V, bgPx);
  feedBackground(V, bgPx);
  assert.ok(V.bg);

  // Hand placed in center during 'colour' phase must NOT be absorbed into V.bg
  const handPx = makeSolidRGBA(w, h, 80, 90, 100);
  drawCircleRGBA(handPx, w, h, w / 2, h / 2, 18, 200, 150, 120);
  const origR = V.bg[Math.floor((h / 2) * w + w / 2) * 3];
  for (let k = 0; k < 20; k++) {
    adaptBackground(V, handPx, { found: false }, 'colour');
  }
  assert.equal(V.bg[Math.floor((h / 2) * w + w / 2) * 3], origR);

  // Sample skin colour and analyze hand
  assert.equal(sampleColour(V, handPx), true);
  const res = analyzeClassic(V, handPx, 0.1, 40);
  assert.equal(res.found, true);
  assert.ok(Math.hypot(res.x - w / 2, res.y - h / 2) < 3);
  assert.ok(opennessClassic({ fist: null, open: null }, res) < 0.4);

  // During tracking, if hand briefly drops out while occupying >5% of mask, do not absorb it into V.bg
  V.mask.fill(0);
  for (let i = 0; i < Math.floor(w * h * 0.2); i++) V.mask[i] = 1;
  adaptBackground(V, handPx, { found: false }, 'tracking');
  assert.equal(V.bg[Math.floor((h / 2) * w + w / 2) * 3], origR);
});
