import test from 'node:test';
import assert from 'node:assert/strict';
import { OneEuro, clamp, clamp01, gauss, lin, mix, mulberry32 } from '../../public/src/math.js';

test('scalar math helpers clamp, lin, mix', () => {
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp01(-0.2), 0);
  assert.equal(clamp01(1.2), 1);
  assert.equal(lin(5, 0, 10), 0.5);
  assert.equal(lin(5, 5, 5), 0);
  assert.equal(mix(10, 20, 0.25), 12.5);
});

test('mulberry32 + gauss are deterministic', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 10; i++) {
    assert.equal(a(), b());
  }
  const g = gauss(mulberry32(7));
  assert.ok(Number.isFinite(g));
});

test('OneEuro filters smoothly and ignores non-finite inputs', () => {
  const f = new OneEuro(2, 0.02, 2.5);
  assert.equal(f.filter(100, 1.0), 100);
  const v1 = f.filter(110, 1.033);
  assert.ok(v1 > 100 && v1 < 110);
  // Non-finite input must not poison internal state
  const safe = f.filter(NaN, 1.066);
  assert.equal(safe, v1);
  const v2 = f.filter(110, 1.1);
  assert.ok(Number.isFinite(v2) && v2 > v1);
});
