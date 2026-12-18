import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.task': 'application/octet-stream',
  '.gz': 'application/gzip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

const BASE_CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: mediastream:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

// Vosk's Emscripten embind glue compiles bindings via new Function(), so only
// its dedicated worker script allows 'unsafe-eval', while the main page does not.
const VOSK_WORKER_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'",
  "connect-src 'self'",
].join('; ');

const PERMISSIONS_POLICY = [
  'accelerometer=(self)',
  'camera=(*)',
  'geolocation=(self)',
  'gyroscope=(self)',
  'magnetometer=(self)',
  'microphone=(*)',
  'payment=()',
  'display-capture=(*)',
  'usb=()',
].join(', ');

function securityHeadersFor(relPath) {
  const isVoskWorker = relPath === '/vendor/vosk-browser-0.0.8/vosk-worker.js';
  return {
    'Content-Security-Policy': isVoskWorker ? VOSK_WORKER_CSP : BASE_CSP,
    'Permissions-Policy': PERMISSIONS_POLICY,
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

export function createAppServer({ rootDir = PUBLIC_DIR } = {}) {
  const resolvedRoot = path.resolve(rootDir);

  return http.createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { ...securityHeadersFor('/'), Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }
      if (!req.url) {
        res.writeHead(400, { ...securityHeadersFor('/'), 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      let pathname;
      try {
        const url = new URL(req.url, 'http://localhost');
        pathname = decodeURIComponent(url.pathname);
      } catch {
        res.writeHead(400, { ...securityHeadersFor('/'), 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }
      if (pathname.includes('\0')) {
        res.writeHead(400, { ...securityHeadersFor('/'), 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }
      if (pathname === '/') pathname = '/index.html';
      if (pathname === '/favicon.ico') pathname = '/favicon.svg';

      const targetPath = path.resolve(resolvedRoot, '.' + pathname);
      if (targetPath !== resolvedRoot && !targetPath.startsWith(resolvedRoot + path.sep)) {
        res.writeHead(403, { ...securityHeadersFor(pathname), 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const stat = await fs.stat(targetPath).catch(() => null);
      if (!stat || !stat.isFile()) {
        res.writeHead(404, { ...securityHeadersFor(pathname), 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(targetPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const headers = {
        ...securityHeadersFor(pathname),
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'Cache-Control': pathname.startsWith('/vendor/') || pathname.startsWith('/models/')
          ? 'public, max-age=86400'
          : 'no-cache',
      };

      res.writeHead(200, headers);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const handle = await fs.open(targetPath, 'r');
      const stream = handle.createReadStream();
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Gesture Cloud listening on http://${host}:${port}`);
  });
}
