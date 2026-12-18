import test from 'node:test';
import assert from 'node:assert/strict';
import { cloudClusters, cloudFromCSV, parseDelimited } from '../../public/src/parsers.js';

test('parseDelimited handles RFC-4180 quoted commas and escaped quotes', () => {
  const rows = parseDelimited('name,x,y,cat\n"Doe, ""Jane""",10,20,A\n"Smith, Bob",30,40,B\n', ',');
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'Doe, "Jane"');
  assert.equal(rows[1][1], '10');
});

test('cloudFromCSV loads quoted CSV, TSV, and rejects empty valid numeric rows', () => {
  const pts = cloudFromCSV('name,x,y,group\n"Doe, Jane",10,20,alpha\n"Smith, Bob",30,40,beta\n');
  assert.equal(pts.length, 2);
  assert.ok(Math.abs(pts[0].x - 0.1) < 1e-6);
  assert.ok(Math.abs(pts[1].x - 0.9) < 1e-6);
  assert.notDeepEqual(pts[0].c, pts[1].c);

  const tsv = cloudFromCSV('a\tb\n1\t2\n3\t4\n');
  assert.equal(tsv.length, 2);

  const inch = cloudFromCSV('item,x,y\n5" pipe,10,20\n6" pipe,30,40\n');
  assert.equal(inch.length, 2);

  assert.throws(() => cloudFromCSV('a,b\nfoo,bar\nbaz,qux\n'), /need two numeric columns/);
  assert.throws(() => cloudFromCSV('onlyone'), /no rows/);
});

test('cloudClusters produces deterministic point cloud', () => {
  const a = cloudClusters(20261130, 1280, 800);
  const b = cloudClusters(20261130, 1280, 800);
  assert.equal(a.length, b.length);
  assert.ok(a.length > 5000);
  assert.deepEqual(a[0], b[0]);
});
