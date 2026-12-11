// Offline renderer: drives index.html?render in Chromium and writes PNG frames.
//
//   node render.mjs --out frames [--workers 2] [--samples 6] [--from 0] [--to 1800] [--frames 0,90,300] [--resume]
//
// --resume skips frames whose PNG already exists, so an interrupted render picks up
// where it stopped (frames are written to a temp name and renamed when complete).
//
// GL backends (env GL):
//   llvmpipe     (default) headed Chromium on Mesa's llvmpipe; run it under xvfb-run.
//                About 3–4× faster than SwiftShader on a CPU-only machine.
//   swiftshader  headless, Chromium's built-in software GL. Works anywhere, slowest.
//   gpu          headless on the machine's GPU.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
let chromium;
try { ({ chromium } = await import('playwright')); }
catch { ({ chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs')); }

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const out = path.resolve(args.out || 'frames');
const workers = +(args.workers || 2);
const samples = +(args.samples || 6);
const total = 30 * 60;
const frames = args.frames
  ? String(args.frames).split(',').map(Number)
  : Array.from({ length: (+(args.to ?? total)) - (+(args.from ?? 0)) }, (_, i) => i + +(args.from ?? 0));
fs.mkdirSync(out, { recursive: true });
const framePath = f => path.join(out, `f${String(f).padStart(4, '0')}.png`);
if (args.resume) frames.splice(0, frames.length, ...frames.filter(f => !fs.existsSync(framePath(f))));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2', '.wav': 'audio/wav' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html?render`;

const GL = process.env.GL || 'llvmpipe';
const quiet = ['--disable-background-networking', '--disable-component-update', '--no-first-run', '--no-default-browser-check', '--disable-features=Translate,OptimizationHints,MediaRouter'];
const launch = {
  llvmpipe: { headless: false, args: [...quiet, '--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--window-size=1920,1080'] },
  swiftshader: { headless: true, args: [...quiet, '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
  gpu: { headless: true, args: [...quiet, '--ignore-gpu-blocklist', '--enable-gpu'] },
}[GL];

let next = 0, done = 0;
const t0 = Date.now();
async function worker(id) {
  const browser = await chromium.launch(launch);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', e => { console.error(`[w${id}] page error:`, e.message); process.exitCode = 1; });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error(`[w${id}]`, m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.REEL_READY === true, null, { timeout: 180000 });
  if (id === 0) console.log('GL:', await page.evaluate(() => {
    const gl = document.getElementById('c').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  }));
  while (next < frames.length) {
    const f = frames[next++];
    const data = await page.evaluate(([f, s]) => window.REEL_CAPTURE(f, s), [f, samples]);
    fs.writeFileSync(framePath(f) + '.tmp', Buffer.from(data.split(',')[1], 'base64'));
    fs.renameSync(framePath(f) + '.tmp', framePath(f));
    if (++done % 30 === 0 || done === frames.length) {
      const el = (Date.now() - t0) / 1000;
      process.stdout.write(`\r${done}/${frames.length} frames  ${el.toFixed(0)}s  eta ${(el / done * (frames.length - done)).toFixed(0)}s   `);
    }
  }
  await browser.close();
}
await Promise.all(Array.from({ length: Math.min(workers, frames.length) }, (_, i) => worker(i)));
process.stdout.write('\n');
server.close();
