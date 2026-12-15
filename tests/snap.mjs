// node tests/snap.mjs <chamberId> <frames> [w] [h] [name]  — autopilot a chamber for N frames, screenshot
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
import { serve } from './serve.mjs';
const [id, frames, W = 1280, H = 720, name] = process.argv.slice(2);
const OUT = process.env.SNAP_OUT || 'tests/.cache/snaps'; mkdirSync(OUT, { recursive: true });
const port = 4600 + Math.floor(Math.random() * 300);
const srv = await serve('dist', port);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +W, height: +H } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.route('https://sdk.crazygames.com/**', r => r.abort());
await p.goto(`http://localhost:${port}/index.html?nosdk=1&test=1&manual=1&adfast=1${process.env.Q || ''}`);
await p.waitForFunction(() => window.__eh, null, { timeout: 15000 });
await p.evaluate(async ([id, f]) => { const eh = window.__eh; eh.autopilot(true, 5); eh.start(+id); let n = +f; while (n > 0) { const k = Math.min(60, n); eh.frames(k, 1 / 60, k); n -= k; } }, [id, frames]);
const out = `${OUT}/${name || 'c' + id + '_' + frames}_${W}x${H}.png`;
await p.screenshot({ path: out });
console.log(out, JSON.stringify(await p.evaluate(() => window.__eh.state())), errs);
await b.close(); srv.close();
