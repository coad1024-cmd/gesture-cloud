import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POSE_TH_DEFAULT, classifyPose, confusion, fitThresholds, handPose, stickyTh,
} from '../../public/src/pose.js';

// Build synthetic 21-point 3D hand landmarks in metres (worldLandmarks scale)
function makeHand({
  indexExt = 1.8,
  middleExt = 1.8,
  ringExt = 1.8,
  littleExt = 1.8,
  spreadDeg = 18,
  thumbToIndex = 0.12,
  thumbToKnuckle = 0.09,
  indexAngleOffset = 0,
} = {}) {
  const L = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  // Wrist at origin, palm knuckles along y = -0.07 across x = [-0.045 .. +0.045]
  L[0] = { x: 0, y: 0, z: 0 };
  const knX = [-0.045, -0.015, 0.015, 0.045]; // index=5, middle=9, ring=13, little=17
  const mcps = [5, 9, 13, 17];
  const exts = [indexExt, middleExt, ringExt, littleExt];
  const degs = [-1.5, -0.5, 0.5, 1.5].map((k) => (k * spreadDeg * Math.PI) / 180);
  degs[0] += indexAngleOffset;

  mcps.forEach((m, i) => {
    const mx = knX[i];
    const my = -0.07;
    L[m] = { x: mx, y: my, z: 0 };
    const rM = Math.hypot(mx, my);
    const rT = rM * exts[i];
    // Extend from knuckle along spread angle
    const dx = Math.sin(degs[i]);
    const dy = -Math.cos(degs[i]);
    const len = Math.max(0.01, rT - rM * 0.4);
    const tx = mx + dx * len;
    const ty = my + dy * len;
    // Adjust tip distance from wrist to match target ext ratio closely
    const scale = rT / (Math.hypot(tx, ty) || 1);
    L[m + 3] = { x: tx * scale, y: ty * scale, z: exts[i] < 1.1 ? 0.025 : 0 };
    L[m + 1] = { x: (mx + L[m + 3].x) * 0.5, y: (my + L[m + 3].y) * 0.5, z: 0 };
    L[m + 2] = { x: (mx + L[m + 3].x) * 0.75, y: (my + L[m + 3].y) * 0.75, z: 0 };
  });

  // Thumb MCP/CMC + tip relative to index MCP/tip
  L[1] = { x: -0.03, y: -0.02, z: 0 };
  L[2] = { x: -0.05, y: -0.045, z: 0 };
  L[3] = { x: -0.06, y: -0.06, z: 0 };
  L[4] = {
    x: L[8].x - thumbToIndex,
    y: L[8].y + 0.005,
    z: 0,
  };
  if (thumbToKnuckle !== null) {
    // Allow explicit thumb-to-index-knuckle spacing when not pinching
    if (thumbToIndex > 0.04) {
      L[4] = { x: L[5].x - thumbToKnuckle, y: L[5].y - 0.01, z: 0 };
    }
  }
  return L;
}

test('classifyPose accurately separates all 7 hand poses including natural curled-index pinch', () => {
  const open = handPose(makeHand({ indexExt: 1.8, middleExt: 1.8, ringExt: 1.8, littleExt: 1.8, spreadDeg: 18, thumbToIndex: 0.12, thumbToKnuckle: 0.11 }));
  assert.equal(classifyPose(open), 'open');

  const flat = handPose(makeHand({ indexExt: 1.75, middleExt: 1.75, ringExt: 1.75, littleExt: 1.75, spreadDeg: 3, thumbToIndex: 0.09, thumbToKnuckle: 0.05 }));
  assert.equal(classifyPose(flat), 'flat');

  const fist = handPose(makeHand({ indexExt: 0.9, middleExt: 0.9, ringExt: 0.9, littleExt: 0.9, spreadDeg: 4, thumbToIndex: 0.05, thumbToKnuckle: 0.04 }));
  assert.equal(classifyPose(fist), 'fist');

  const point = handPose(makeHand({ indexExt: 1.75, middleExt: 0.95, ringExt: 0.95, littleExt: 0.95, spreadDeg: 6, thumbToIndex: 0.09, thumbToKnuckle: 0.05 }));
  assert.equal(classifyPose(point), 'point');

  // Curled-index pinch (ext[0] ~ 0.18..0.22, curled middle/ring/little) - previously broke in upstream!
  const naturalPinch = handPose(makeHand({ indexExt: 1.12, middleExt: 0.95, ringExt: 0.95, littleExt: 0.95, spreadDeg: 5, thumbToIndex: 0.015 }));
  assert.ok(naturalPinch.ext[0] > 0.10 && naturalPinch.ext[0] < 0.25, `ext[0]=${naturalPinch.ext[0]}`);
  assert.equal(classifyPose(naturalPinch), 'pinch');

  // Pinch with half-relaxed middle/ring/little (previously stolen by 'bunched'!)
  const relaxedPinch = handPose(makeHand({ indexExt: 1.22, middleExt: 1.20, ringExt: 1.18, littleExt: 1.15, spreadDeg: 5, thumbToIndex: 0.015 }));
  assert.equal(classifyPose(relaxedPinch), 'pinch');

  // OK-sign pinch (middle/ring/little extended away from thumb+index circle)
  const okPinch = handPose(makeHand({ indexExt: 1.25, middleExt: 1.75, ringExt: 1.75, littleExt: 1.75, spreadDeg: 14, thumbToIndex: 0.015 }));
  assert.equal(classifyPose(okPinch), 'pinch');

  // Bunched (all 5 fingertips brought together near centroid)
  const L_bunch = makeHand({ indexExt: 1.4, middleExt: 1.4, ringExt: 1.4, littleExt: 1.4, spreadDeg: 2, thumbToIndex: 0.01 });
  // Pull all 5 tips tightly into a small cone
  for (const idx of [4, 8, 12, 16, 20]) {
    L_bunch[idx] = { x: 0 + (idx - 12) * 0.001, y: -0.115, z: 0.01 };
  }
  const bunched = handPose(L_bunch);
  assert.equal(classifyPose(bunched), 'bunched');
});

test('stickyTh relaxes pinch and flat thresholds cleanly', () => {
  const sPinch = stickyTh('pinch', POSE_TH_DEFAULT);
  assert.ok(sPinch.pinch > POSE_TH_DEFAULT.pinch);
  assert.ok(sPinch.pinchExt < POSE_TH_DEFAULT.pinchExt);
  const sFlat = stickyTh('flat', POSE_TH_DEFAULT);
  assert.ok(sFlat.flatSpread > POSE_TH_DEFAULT.flatSpread);
});

test('confusion and fitThresholds maximize macro recall', () => {
  const samples = [
    { label: 'open', pose: handPose(makeHand({ indexExt: 1.8, middleExt: 1.8, ringExt: 1.8, littleExt: 1.8, spreadDeg: 20, thumbToIndex: 0.12, thumbToKnuckle: 0.11 })) },
    { label: 'fist', pose: handPose(makeHand({ indexExt: 0.9, middleExt: 0.9, ringExt: 0.9, littleExt: 0.9, spreadDeg: 4, thumbToIndex: 0.05, thumbToKnuckle: 0.04 })) },
    { label: 'pinch', pose: handPose(makeHand({ indexExt: 1.15, middleExt: 0.95, ringExt: 0.95, littleExt: 0.95, spreadDeg: 4, thumbToIndex: 0.015 })) },
  ];
  const cf = confusion(samples);
  assert.equal(cf.macro, 1);
  const fitted = fitThresholds(samples);
  assert.ok(fitted.open >= fitted.fist + 0.05);
});

test('real-world fist/flat/open/point boundary geometries classify accurately', () => {
  // Fist with slightly curved index (ext=0.18) and thumb resting near index tip (pinch=0.33)
  const fistThumbNear = handPose(makeHand({
    indexExt: 1.12, middleExt: 1.05, ringExt: 1.05, littleExt: 1.05, spreadDeg: 4, thumbToIndex: 0.030,
  }));
  assert.equal(classifyPose(fistThumbNear), 'fist');
  assert.notEqual(classifyPose(fistThumbNear, stickyTh('pinch')), 'pinch');

  // Realistic curled fist where index tip tucks behind PIP (idxFwd = false) even with tight thumb-to-index
  const curledFist = makeHand({ indexExt: 1.15, middleExt: 1.0, ringExt: 1.0, littleExt: 1.0, spreadDeg: 2, thumbToIndex: 0.022 });
  curledFist[6] = { x: curledFist[5].x, y: curledFist[5].y - 0.04, z: -0.02 }; // PIP sticks out farther from wrist than tip
  curledFist[4] = { x: curledFist[6].x, y: curledFist[6].y, z: curledFist[6].z - 0.01 }; // thumb rests over PIP
  const curledFistPose = handPose(curledFist);
  assert.equal(curledFistPose.idxFwd, false);
  assert.equal(classifyPose(curledFistPose), 'fist');

  // Flat palm with natural ~8.9 deg finger fan (spread ~0.35) must classify as flat, not relaxed/open
  const naturalFlat = handPose(makeHand({
    indexExt: 1.7, middleExt: 1.7, ringExt: 1.7, littleExt: 1.7, spreadDeg: 12.5, thumbToIndex: 0.09, thumbToKnuckle: 0.045,
  }));
  assert.ok(naturalFlat.feat[1] > 0.25 && naturalFlat.feat[1] < 0.42, `spread=${naturalFlat.feat[1]}`);
  assert.equal(classifyPose(naturalFlat), 'flat');

  // Open palm with relaxed thumb (feat[1] ~ 0.54, thumb relaxed) must classify as open, not relaxed
  const relaxedThumbOpen = handPose(makeHand({
    indexExt: 1.65, middleExt: 1.65, ringExt: 1.65, littleExt: 1.65, spreadDeg: 14, thumbToIndex: 0.10, thumbToKnuckle: 0.055,
  }));
  assert.equal(classifyPose(relaxedThumbOpen), 'open');

  // Natural point with middle/ring/little comfortably curled (~0.38) must classify as point
  const naturalPoint = handPose(makeHand({
    indexExt: 1.75, middleExt: 1.24, ringExt: 1.24, littleExt: 1.24, spreadDeg: 5, thumbToIndex: 0.09, thumbToKnuckle: 0.05,
  }));
  assert.equal(classifyPose(naturalPoint), 'point');
});
