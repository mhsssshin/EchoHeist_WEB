// Records CrazyGames preview footage from the production build (dist/) using the game's own
// manual clock (?manual=1: frames are advanced through the real FixedStepper) and the verified
// chamber solutions (autopilot hook, ?test=1 only). Every captured frame is a real rendered frame.
// usage: node scripts/record_preview.mjs <segment> [outDir] [--probe]
//   segments: c01 (pad holds door), c07 (prism shield blocks a laser), rep12 (multi-echo master replay)
// env: SPEED = game ticks per captured 30 fps frame (2 = real time, 3 = 1.5x), MAXF = frame cap
import { chromium } from 'playwright';
import { mkdirSync, rmSync } from 'fs';
import { serve } from '../tests/serve.mjs';

const SEG = process.argv[2] || 'c01';
const OUT = process.argv[3] || `/tmp/eh_frames/${SEG}`;
const PROBE = process.argv.includes('--probe');
const PORT = 4500 + Math.floor(Math.random() * 300);
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
const srv = await serve('dist', PORT);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
await ctx.route('https://sdk.crazygames.com/**', r => r.abort());
await ctx.addInitScript(() => { localStorage.setItem('echo_heist_save_v1', JSON.stringify({ v: 1, tutorialDone: true, muted: true })); });
const page = await ctx.newPage();
page.on('pageerror', e => console.log('pageerror', e.message));
await page.goto(`http://localhost:${PORT}/index.html?test=1&manual=1&nosdk=1&adfast=1`);
await page.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine, null, { timeout: 20000 });
await page.addStyleTag({ content: '#toast{display:none!important} *{cursor:none!important}' });

const F = (n, every = n) => page.evaluate(([n, e]) => window.__eh.frames(n, 1 / 60, e), [n, every]);
const S = () => page.evaluate(() => window.__eh.state());
let fi = 0;
async function shot() { if (!PROBE || fi % 15 === 0) await page.screenshot({ path: `${OUT}/f_${String(fi).padStart(4, '0')}.png` }); fi++; }
async function capture(spd, until, max) { for (let i = 0; i < max; i++) { await F(spd); await shot(); if (until && await page.evaluate(until)) return i; } return max; }
const autoOn = (pause) => page.evaluate((p) => window.__eh.autopilot(true, p), pause);
const resultUp = () => window.__eh.state().modal === 'result';

if (SEG === 'c01') {
  // Chamber 01: loop 1 stands on the pad, rewind, loop 2 the echo holds the door open -> vault -> exit
  await page.evaluate(() => window.__eh.start(1)); await F(2);
  await autoOn(12);
  // loop 1 + rewind in real time, then loop 2 at 1.5x
  let n = await capture(2, resultUp, 66);
  n += await capture(3, resultUp, 400);
  await capture(2, null, 10); // hold on the result card briefly
  console.log('c01 frames', fi, 'until result', n);
} else if (SEG === 'c07') {
  // Chamber 07: loop 1 (fast-forwarded, not captured) records an echo raising a Prism Shield in the laser;
  // captured: loop 2, the live player runs through the corridor behind the shield echo
  await page.evaluate(() => window.__eh.start(7)); await F(2);
  await autoOn(0);
  for (let i = 0; i < 400; i++) { await F(1); const s = await S(); if (s.loop === 2 && s.phase === 'running') break; }
  const n = await capture(Number(process.env.SPEED || 3), resultUp, 400);
  console.log('c07 frames', fi, 'until result', n);
} else if (SEG === 'rep12') {
  // Chamber 12 cleared off-camera (4 loops), then the master replay: 3 echoes + live run, re-simulated
  await page.evaluate(() => window.__eh.start(12)); await F(2);
  await autoOn(0);
  for (let i = 0; i < 400 && !(await page.evaluate(resultUp)); i++) await F(10, 10);
  await page.evaluate(() => window.__eh.autopilot(false));
  await page.click('#rClaim1'); await F(2); await page.click('#rReplay'); await F(2);
  const n = await capture(Number(process.env.SPEED || 3), resultUp, Number(process.env.MAXF || 400));
  console.log('rep12 frames', fi, 'until result', n);
}
console.log(JSON.stringify(await S()));
await browser.close(); srv.close();
