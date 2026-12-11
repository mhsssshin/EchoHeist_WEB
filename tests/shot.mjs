// Quick visual check: node tests/shot.mjs <scenario> [w] [h]  -> /workspace/echoheist/screens/<scenario>_<w>x<h>.png
import { chromium } from 'playwright';
import { mkdirSync } from 'fs';
import { serve } from './serve.mjs';
const [sc = 'title', W = '1280', H = '720'] = process.argv.slice(2);
const OUT = '/workspace/echoheist/screens'; mkdirSync(OUT, { recursive: true });
const srv = await serve('dist', 4500);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +W, height: +H } });
const errs = [];
p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await p.route('https://sdk.crazygames.com/**', r => r.abort());
await p.goto(`http://localhost:4500/index.html?nosdk=1&test=1${process.env.Q || ''}`);
await p.waitForFunction(() => window.__eh, null, { timeout: 15000 });
await p.waitForTimeout(600);
const key = async (k, ms = 80) => { await p.keyboard.down(k); await p.waitForTimeout(ms); await p.keyboard.up(k); };
const hold = async (k, ms) => { await p.keyboard.down(k); await p.waitForTimeout(ms); await p.keyboard.up(k); };
if (sc !== 'title') {
  await p.click('#bPlay');
  await p.waitForTimeout(300);
  if (sc === 'play1') { await hold('KeyD', 900); }
  if (sc === 'pad') { await hold('KeyD', 1250); await hold('KeyS', 750); await p.waitForTimeout(300); }
  if (sc === 'rewind') { await hold('KeyD', 1250); await hold('KeyS', 750); await key('KeyR'); await p.waitForTimeout(200); }
  if (sc === 'loop2') { await hold('KeyD', 1250); await hold('KeyS', 750); await key('KeyR'); await p.waitForTimeout(700); await hold('KeyD', 1500); }
  if (sc === 'pause') { await key('KeyP'); await p.waitForTimeout(300); }
}
await p.screenshot({ path: `${OUT}/${sc}_${W}x${H}.png` });
console.log(JSON.stringify(await p.evaluate(() => window.__eh.state())), errs.slice(0, 5));
await b.close(); srv.close();
