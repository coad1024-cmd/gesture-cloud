import test from 'node:test';
import assert from 'node:assert/strict';
import { handFrames } from '../../public/src/cloud.js';
import { DIM, VIEW, mp } from '../../public/src/state.js';

test('handFrames preserves 1:1 landmark proportions on tall portrait viewports', () => {
  const prevW = DIM.W;
  const prevH = DIM.H;
  const prevHands = mp.hands;
  try {
    DIM.W = 390;
    DIM.H = 844;
    VIEW.z = 1;
    VIEW.x = 0;
    VIEW.y = 0;

    // In a 16:9 camera (camAspect = 16/9), a physical square of 0.1 height has dx = 0.1 / (16/9), dy = 0.1
    const camAr = 16 / 9;
    const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    lm[0] = { x: 0.5, y: 0.6, z: 0 };
    lm[9] = { x: 0.5, y: 0.5, z: 0 }; // vertical 0.1
    lm[5] = { x: 0.5 - 0.1 / camAr, y: 0.5, z: 0 };
    lm[17] = { x: 0.5 + 0.1 / camAr, y: 0.5, z: 0 }; // horizontal span = 0.2 / camAr (2x vertical!)

    mp.hands = [{ lm, sx: 195, sy: 422 }];
    const frames = handFrames(camAr);
    assert.equal(frames.length, 1);
    const f = frames[0];
    const vertLen = Math.hypot(f.X[9] - f.X[0], f.Y[9] - f.Y[0]);
    const horizLen = Math.hypot(f.X[17] - f.X[5], f.Y[17] - f.Y[5]);
    const ratio = horizLen / vertLen;
    assert.ok(Math.abs(ratio - 2.0) < 1e-4, `Expected isotropic 2.0 ratio, got ${ratio}`);
  } finally {
    DIM.W = prevW;
    DIM.H = prevH;
    mp.hands = prevHands;
  }
});
