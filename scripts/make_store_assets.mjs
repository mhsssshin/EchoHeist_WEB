// Records the CrazyGames preview videos from the production build (dist/) into store_assets/:
//   preview_landscape_1920x1080.mp4, preview_portrait_1080x1620.mp4
// Covers come from scripts/make_covers.mjs (npm run covers); the videos open on those covers.
// Gameplay is the real game in real time, driven by the verified chamber solutions (?test=1 autopilot hook).
// Long setup parts (earlier loops of a chamber) are fast-forwarded while the recorder is paused.
// usage: npm run build && CHROME="<path to chrome>" node scripts/make_store_assets.mjs [landscape|portrait]
import { serveDist, launch, openGame, injectTool, useIntro, startVideo, stopVideo, probeVideo, sleep } from './store_lib.mjs';

const only = process.argv[2] || 'all';
const TOOL = {
  canvas: '#cv', font: '"Chakra Petch", sans-serif', fontLoad: '700 64px "Chakra Petch"',
  l1: 'ECHO HEIST', l2: '8-SECOND LOOP', c1: '#f2fbff', c2: '#3ee8ff', glow: '#22d3ee',
  tagline: 'RECORD · REWIND · TEAM UP WITH YOURSELF', tagColor: '#ffb13b',
};
const SAVE = `localStorage.setItem('echo_heist_save_v1', JSON.stringify({ v: 1, tutorialDone: true, muted: true }));`;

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
  const page = await openGame(browser, URL, { width: 1920, height: 1080 }, SAVE);
  await page.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine, null, { timeout: 20000 });
  await page.addStyleTag({ content: '#toast{display:none!important} *{cursor:none!important}' });
  await injectTool(page, TOOL);
  await useIntro(page, W, H, W > H ? 'cover_landscape_1920x1080.png' : 'cover_portrait_800x1200.png');

  // 1) Chamber 01: loop 1 stands on the pad, rewind, the echo holds the door for loop 2
  await page.evaluate(() => window.__eh.start(1));
  await sleep(page, 150);
  await startVideo(page, W, H);
  await page.evaluate(() => window.__eh.autopilot(true, 12));
  await sleep(page, 1300);
  await page.evaluate(() => window.__store.caption('RECORD 8 SECONDS · REWIND'));
  await until(page, async () => (await S(page)).loop >= 1, 9000);
  await page.evaluate(() => window.__store.caption('YOUR ECHO REPLAYS EVERY STEP'));
  await until(page, () => resultUp(page), 9000);
  await sleep(page, 700);

  // 2) Chamber 07: loop 1 (an echo raising a Prism Shield in the laser) fast-forwarded off camera
  await page.evaluate(() => window.__store.pause());
  await page.evaluate(() => { window.__eh.autopilot(false); window.__eh.start(7); window.__eh.autopilot(true, 0); });
  await ff(page, async () => { const s = await S(page); return s.loop === 2 && s.phase === 'running'; });
  await page.evaluate(() => window.__store.resume());
  await page.evaluate(() => window.__store.caption('SHIELD ECHOES BLOCK THE LASERS'));
  await until(page, () => resultUp(page), 5000);
  await sleep(page, 400);

  // 3) Chamber 12 cleared off camera, then the Master Replay with the whole crew
  await page.evaluate(() => window.__store.pause());
  await page.evaluate(() => { window.__eh.autopilot(false); window.__eh.start(12); window.__eh.autopilot(true, 0); });
  await ff(page, () => resultUp(page), 6000);
  await page.evaluate(() => window.__eh.autopilot(false));
  await page.click('#rClaim1');
  await sleep(page, 200);
  await page.click('#rReplay');
  await sleep(page, 120);
  await page.evaluate(() => window.__store.resume());
  await page.evaluate(() => window.__store.caption('PULL OFF THE PERFECT HEIST'));
  await sleep(page, 3400);
  await page.evaluate(() => window.__store.caption('24 CHAMBERS · DAILY VAULTS'));
  await sleep(page, 1900);

  const file = await stopVideo(page, name);
  console.log('  probe', JSON.stringify(await probeVideo(browser, file)));
  await page.context().close();
}

if (only === 'all' || only === 'landscape') await video(1920, 1080, 'preview_landscape_1920x1080.mp4');
if (only === 'all' || only === 'portrait') await video(1080, 1620, 'preview_portrait_1080x1620.mp4');
await browser.close();
srv.close();
