import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAL_PTS, clusterAt, createEyeState, gazePredict, isValidGazeModel,
  ridgeFit, stepCalibration,
} from '../../public/src/gaze.js';

test('isValidGazeModel rejects NaN and zero-sd corrupted models', () => {
  assert.equal(isValidGazeModel(null), false);
  assert.equal(isValidGazeModel({ v: 1, mu: [0], sd: [0], w: [[0, 1], [0, 1]] }), false);
  assert.equal(isValidGazeModel({ v: 1, mu: [NaN], sd: [1], w: [[0, 1], [0, 1]] }), false);
  assert.equal(isValidGazeModel({ v: 1, mu: [0, 1], sd: [1, 2], w: [[0, 1, 2], [0, 1, 2]], err: 12 }), true);
});

test('ridgeFit and gazePredict fit synthetic eye-to-screen mapping accurately', () => {
  const samples = [];
  for (let i = 0; i < 30; i++) {
    const gx = (i % 6) / 5;
    const gy = Math.floor(i / 6) / 4;
    const f = [0.5 + 0.3 * gx, 0.5 + 0.3 * gy, 0.5 + 0.3 * gx, 0.5 + 0.3 * gy, 0, 0, 0.5, 0.5];
    samples.push({ f, x: gx, y: gy });
  }
  const model = ridgeFit(samples, 1e-4, 1280, 800);
  assert.ok(model.err < 5);
  const [px, py] = gazePredict(model, samples[7].f);
  assert.ok(Math.abs(px - samples[7].x) < 0.02);
  assert.ok(Math.abs(py - samples[7].y) < 0.02);
});

test('stepCalibration completes cleanly at low frame rates (4.5 fps) without deadlocking', () => {
  const EYE = createEyeState();
  EYE.cal = { i: 0, t0: -1, got: [], all: [] };
  let t = 0;
  let completed = false;
  for (let dot = 0; dot < CAL_PTS.length; dot++) {
    const [tx, ty] = CAL_PTS[dot];
    const f = [0.4 + 0.2 * tx, 0.4 + 0.2 * ty, 0.4 + 0.2 * tx, 0.4 + 0.2 * ty, 0, 0, 0.5, 0.5];
    // Simulate ~4.5 fps (dt = 0.22s): previously <6 samples at 1.8s deadlocked dot 0 forever!
    for (let k = 0; k < 15; k++) {
      const r = stepCalibration(EYE, f, t, 1280, 800);
      t += 0.22;
      if (r.completed) {
        completed = true;
        break;
      }
      if (EYE.cal && EYE.cal.i > dot) break;
    }
  }
  assert.equal(completed, true);
  assert.ok(EYE.model && isValidGazeModel({ v: 1, ...EYE.model }));
});

test('clusterAt finds clusters even on sparse CSV datasets (< 18 points)', () => {
  const EYE = createEyeState();
  const n = 20;
  const pos = new Float32Array(2 * n);
  for (let i = 0; i < 10; i++) {
    pos[2 * i] = 300 + (i % 3) * 4;
    pos[2 * i + 1] = 250 + Math.floor(i / 3) * 4;
  }
  for (let i = 10; i < 20; i++) {
    pos[2 * i] = 900 + (i % 3) * 4;
    pos[2 * i + 1] = 600 + Math.floor(i / 3) * 4;
  }
  const P = { n, pos };
  const VIEW = { z: 1, x: 0, y: 0 };
  const SEL = { m: new Uint8Array(n), count: 0 };
  const cl = clusterAt(EYE, P, VIEW, SEL, 1280, 800, 305, 255);
  assert.ok(cl && cl.idx.length >= 8 && cl.idx.length <= 12);
});
