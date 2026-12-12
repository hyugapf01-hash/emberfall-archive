// Takes Emberfall Archive's screenshots: serves game/ on localhost, opens
// each ?shot= URL from shots.json at 1280x720, waits for window.__shotReady,
// writes JPEGs into screenshots/. Usage: node take-shots.mjs [port]
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(join(here, 'game'));
const port = Number(process.argv[2] || 8094);
const shots = JSON.parse(readFileSync(join(here, 'shots.json'), 'utf8'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname); }
  catch { res.writeHead(400).end(); return; }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(root, normalize(pathname)));
  if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  let size;
  try {
    const st = statSync(file);
    if (!st.isFile()) throw new Error('not a file');
    size = st.size;
  } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
                       'content-length': size, 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(port, '127.0.0.1', r));

const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`,
  args: ['--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', err => errors.push(String(err)));

for (const shot of shots) {
  await page.goto(`http://127.0.0.1:${port}/${shot.query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 30000 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(here, 'screenshots', shot.name), type: 'jpeg', quality: 82 });
  console.log('shot', shot.name, 'done');
}
await browser.close();
server.close();
console.log('console errors:', errors.length ? errors : 'none');
if (errors.length) process.exitCode = 1;
