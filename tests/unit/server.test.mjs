import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createAppServer } from '../../server.mjs';

function rawRequest(port, target, method = 'GET') {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1', () => {
      sock.write(`${method} ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
    });
    let raw = '';
    sock.setEncoding('utf8');
    sock.on('data', (chunk) => { raw += chunk; });
    sock.on('end', () => resolve(raw));
    sock.on('error', reject);
  });
}

test('server serves index, favicon, strict CSP headers, and blocks path traversal and malformed URLs', async () => {
  const server = createAppServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const idx = await fetch(`${base}/`);
    assert.equal(idx.status, 200);
    await idx.text();
    const csp = idx.headers.get('content-security-policy');
    assert.ok(csp.includes("connect-src 'self'"));
    assert.ok(!csp.includes("'unsafe-eval'"));
    assert.ok(!csp.includes("'unsafe-inline'"));
    assert.equal(idx.headers.get('x-frame-options'), 'DENY');
    assert.equal(idx.headers.get('x-content-type-options'), 'nosniff');

    const fav = await fetch(`${base}/favicon.ico`);
    assert.equal(fav.status, 200);
    await fav.text();
    assert.ok(fav.headers.get('content-type').includes('svg'));

    const voskWorker = await fetch(`${base}/vendor/vosk-browser-0.0.8/vosk-worker.js`);
    assert.equal(voskWorker.status, 200);
    await voskWorker.text();
    assert.ok(voskWorker.headers.get('content-security-policy').includes("'unsafe-eval'"));

    const wasm = await fetch(`${base}/vendor/mediapipe-1.2.3/wasm/vision_wasm_internal.wasm`, { method: 'HEAD' });
    assert.equal(wasm.status, 200);
    await wasm.arrayBuffer();
    assert.equal(wasm.headers.get('content-type'), 'application/wasm');

    const trav = await fetch(`${base}/..%2Fpackage.json`);
    assert.equal(trav.status, 403);
    await trav.text();

    const badUri = await fetch(`${base}/%ZZ`);
    assert.equal(badUri.status, 400);
    await badUri.text();

    const nulUri = await fetch(`${base}/foo%00bar`);
    assert.equal(nulUri.status, 400);
    await nulUri.text();

    for (const target of ['//', '//bad:port/', 'http://[::1/']) {
      const resp = await rawRequest(port, target);
      assert.ok(resp.startsWith('HTTP/1.1 400 '), `Expected 400 for ${target}, got: ${resp.split('\r\n')[0]}`);
      assert.ok(resp.toLowerCase().includes('x-content-type-options: nosniff'));
    }

    const postResp = await fetch(`${base}/`, { method: 'POST' });
    assert.equal(postResp.status, 405);
    await postResp.text();
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});
