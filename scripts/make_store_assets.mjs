// Records the CrazyGames preview videos from the production build (dist/) into store_assets/:
//   preview_landscape_1920x1080.mp4, preview_portrait_1080x1620.mp4
// Covers come from scripts/make_covers.mjs (npm run covers); the videos open on those covers.
// Gameplay is the real game in real time, driven by the AutoPilot crew (?test=1 autopilot hook).
// Long setup parts (earlier loops of a chamber) are fast-forwarded while the recorder is paused.
// usage: npm run build && CHROME="<path to chrome>" node scripts/make_store_assets.mjs [landscape|portrait]
import { serveDist, launch, openGame, injectTool, useIntro, startVideo, stopVideo, probeVideo, sleep } from './store_lib.mjs';

const only = process.argv[2] || 'all';
// Portal cap is 20 s (longer videos are cut there, losing the closing card). Vault 24 joins its last loop at tick V24T
// of the loop (no speed-up: real-time play only); the probe below rejects anything outside 19.0–20.0 s.
const V24T = Number(process.env.V24T || 360);
const MIN_S = 19.0, MAX_S = 20.0;
let failed = false;
const TOOL = {
  canvas: '#cv', font: '"Chakra Petch", sans-serif', fontLoad: '700 64px "Chakra Petch"',
  l1: 'ECHO HEIST', l2: 'CREW OF ONE', c1: '#f2fbff', c2: '#3ee8ff', glow: '#22d3ee',
  tagline: 'FIGHT · REWIND · YOUR PAST SELVES FIGHT WITH YOU', tagColor: '#ffb13b',
};
const SAVE = `localStorage.setItem('echo_heist_save_v2', JSON.stringify({ v: 2, muted: true, cleared: { 1: { stars: 3, bestLoops: 2, bestTicks: 400 } } }));`;

const { srv, port } = await serveDist();
const browser = await launch();
const URL = `http://127.0.0.1:${port}/index.html?test=1&nosdk=1`;

const S = (page) => page.evaluate(() => window.__eh.state());
const resultUp = (page) => page.evaluate(() => window.__eh.state().modal === 'result');
async function until(page, fn, maxMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) { if (await fn()) return true; await sleep(page, 50); }
  return false;
}
/** fast-forward the simulation (recorder paused) */
async function ff(page, fn, maxFrames = 4000) {
  for (let i = 0; i < maxFrames; i += 10) {
    await page.evaluate(() => window.__eh.frames(10, 1 / 60, 10));
    if (await fn()) return true;
  }
  return false;
}

async function video(W, H, name) {
  // portrait shows the game 1080 px wide: render it at 1280×720 there (less work per frame = no duplicated frames)
  const page = await openGame(browser, URL, W > H ? { width: 1920, height: 1080 } : { width: 1280, height: 720 }, SAVE);
  await page.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine, null, { timeout: 20000 });
  await page.addStyleTag({ content: '#toast{display:none!important} *{cursor:none!important}' });
  await injectTool(page, TOOL);
  await useIntro(page, W, H, W > H ? 'cover_landscape_1920x1080.png' : 'cover_portrait_800x1200.png');

  const loopAt = (loop, t) => async () => { const s = await S(page); return s.loop === loop && s.phase === 'running' && s.t >= t; };
  // 1) Vault 01: alone for a moment, then loop 2 with the first echo breaks the core
  await page.evaluate(() => { window.__eh.start(1); window.__eh.game.introT = 9; });
  await sleep(page, 150);
  await startVideo(page, W, H);
  await page.evaluate(() => window.__eh.autopilot(true, 0));
  await page.evaluate(() => window.__store.caption('10 SECONDS TO CRACK THE VAULT'));
  await sleep(page, 2600);
  await page.evaluate(() => window.__store.pause());
  await ff(page, loopAt(2, 200));
  await page.evaluate(() => window.__store.resume());
  await page.evaluate(() => window.__store.caption('REWIND · YOUR LAST RUN FIGHTS BESIDE YOU'));
  await until(page, () => resultUp(page), 8000);
  await sleep(page, 150); // the recorder only sees the canvas (frozen behind the result sheet): cut right after the crack

  // 2) Vault 12: the crew splits up to break the shield pylons
  await page.evaluate(() => window.__store.pause());
  await page.evaluate(() => { window.__eh.autopilot(false); window.__eh.start(12); window.__eh.game.introT = 9; window.__eh.autopilot(true, 0); });
  await ff(page, loopAt(4, 40), 6000);
  await page.evaluate(() => window.__store.resume());
  await page.evaluate(() => window.__store.caption('SPLIT UP · BREAK THE SHIELD PYLONS'));
  await sleep(page, 3600);

  // 3) Vault 24: six loops, one crew, Omega Core goes down
  await page.evaluate(() => window.__store.pause());
  await page.evaluate(() => { window.__eh.autopilot(false); window.__eh.start(24); window.__eh.game.introT = 9; window.__eh.autopilot(true, 0); });
  await ff(page, loopAt(6, V24T), 9000);
  await page.evaluate(() => window.__store.resume());
  await page.evaluate(() => window.__store.caption('ONE PLAYER · A WHOLE CREW'));
  await until(page, () => resultUp(page), 9000);
  await sleep(page, 600);
  await page.evaluate(() => window.__store.caption('24 VAULTS · DAILY HEISTS'));
  await sleep(page, 1800);

  const file = await stopVideo(page, name);
  const pr = await probeVideo(browser, file);
  console.log('  probe', JSON.stringify(pr));
  if (!(pr.duration >= MIN_S && pr.duration <= MAX_S) || pr.w !== W || pr.h !== H) { failed = true; console.error(`  FAIL ${name}: ${pr.duration} s ${pr.w}x${pr.h} (want ${MIN_S}–${MAX_S} s, ${W}x${H}) — adjust V24T`); }
  await page.context().close();
}

if (only === 'all' || only === 'landscape') await video(1920, 1080, 'preview_landscape_1920x1080.mp4');
if (only === 'all' || only === 'portrait') await video(1080, 1620, 'preview_portrait_1080x1620.mp4');
await browser.close();
srv.close();
if (failed) process.exit(1);
