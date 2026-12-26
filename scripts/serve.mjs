// Local dashboard: http://localhost:4173
// Serves site/ and lets the dashboard save brands.json and watchlist.json to disk
// and start a check. Listens on this computer only.

import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { extname, join, normalize, resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const site = join(root, 'site');
const port = Number(process.env.PORT) || 4173;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const editable = new Set(['brands.json', 'watchlist.json']);
let checking = false;

function body(req, limit = 1_000_000) {
  return new Promise((ok, fail) => {
    let text = '';
    req.on('data', (c) => { text += c; if (text.length > limit) { fail(new Error('too large')); req.destroy(); } });
    req.on('end', () => ok(text));
    req.on('error', fail);
  });
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const send = (status, text, type = 'text/plain; charset=utf-8') => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(text); };
  try {
    // Only this page may change files: refuse requests that come from another website.
    const origin = req.headers.origin;
    if (req.method !== 'GET' && origin && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return send(403, 'forbidden');

    if (req.method === 'PUT' && url.pathname.startsWith('/api/local/')) {
      const name = url.pathname.slice('/api/local/'.length);
      if (!editable.has(name)) return send(404, 'not found');
      const value = JSON.parse(await body(req));
      await writeFile(join(site, 'data', name), JSON.stringify(value, null, 2) + '\n');
      return send(200, '{"ok":true}', types['.json']);
    }
    if (req.method === 'POST' && url.pathname === '/api/local/check') {
      if (checking) return send(202, '{"ok":true,"already":true}', types['.json']);
      checking = true;
      const args = [join(root, 'checker', 'check.mjs'), ...(url.searchParams.has('only-new') ? ['--only-new'] : [])];
      const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit' });
      child.on('exit', () => { checking = false; });
      return send(202, '{"ok":true}', types['.json']);
    }
    if (req.method !== 'GET') return send(405, 'method not allowed');

    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, '') || 'index.html';
    const file = resolve(site, rel);
    if (file !== site && !file.startsWith(site + sep)) return send(403, 'forbidden');
    const data = await readFile(file).catch(() => null);
    if (!data) return send(404, 'not found');
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch (err) {
    send(400, String(err.message || err));
  }
}).listen(port, '127.0.0.1', () => console.log(`Sale Watch dashboard: http://localhost:${port}`));
