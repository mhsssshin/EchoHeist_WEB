// npm run test:e2e — headless Chromium against the production build (dist/).
// Uses ?manual=1 (the test drives frames through the game's own FixedStepper) and real
// keyboard/mouse/touch events. Run a subset with ONLY=E2,E5. Results -> tests/e2e-report.json,
// screenshots -> docs/screens/.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, copyFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { serve } from './serve.mjs';

const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const SHOTS = 'docs/screens'; mkdirSync(SHOTS, { recursive: true });
const PORT = 4700 + Math.floor(Math.random() * 200);
const srv = await serve('dist', PORT);
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const results = existsSync('tests/e2e-report.json') ? JSON.parse(readFileSync('tests/e2e-report.json', 'utf8')) : {};
const T0 = Date.now();

async function open(q = '', opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 720 }, hasTouch: !!opts.touch, isMobile: !!opts.mobile, locale: opts.locale || 'en-US', deviceScaleFactor: 1 });
  if (!opts.realSdk) await ctx.route('https://sdk.crazygames.com/**', r => r.abort());
  else await ctx.route('https://sdk.crazygames.com/crazygames-sdk-v3.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: readFileSync('tests/.cache/crazygames-sdk-v3.js', 'utf8') }));
  if (opts.save || opts.saveV1) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('eh_init')) { localStorage.setItem(k, s); sessionStorage.setItem('eh_init', '1'); } }, [opts.saveV1 ? 'echo_heist_save_v1' : 'echo_heist_save_v2', JSON.stringify(opts.saveV1 || opts.save)]);
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
  await p.goto(`http://localhost:${PORT}/index.html?test=1&manual=1${opts.realSdk ? '' : '&nosdk=1'}&adfast=1${q}`);
  await p.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine, null, { timeout: 20000 });
  p.ctx = ctx;
  return p;
}
const F = (p, n, dt = 1 / 60) => p.evaluate(([n, dt]) => window.__eh.frames(n, dt, Math.max(1, n)), [n, dt]);
const S = (p) => p.evaluate(() => window.__eh.state());
const calls = (p) => p.evaluate(() => window.__eh.sdk.calls.slice());
const saveOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('echo_heist_save_v2') || 'null'));
async function holdFor(p, key, frames) { await p.keyboard.down(key); await F(p, frames); await p.keyboard.up(key); }
async function framesUntil(p, pred, max = 3000, step = 15) { for (let i = 0; i < max; i += step) { await F(p, step); if (await p.evaluate(pred)) return true; } return false; }
async function autoClear(p, id) { await p.evaluate((id) => { window.__eh.autopilot(true, 3); window.__eh.start(id); }, id); const ok = await framesUntil(p, () => window.__eh.state().modal === 'result', 6000, 30); await p.evaluate(() => window.__eh.autopilot(false)); return ok; }
async function click(p, sel) { await p.click(sel); await F(p, 2); }
/** play `n` short loops (move a bit, REWIND) — the quickest way to run out of loops */
async function burnLoops(p, n) { for (let i = 0; i < n; i++) { await holdFor(p, i % 2 ? 'KeyW' : 'KeyS', 10); await p.keyboard.press('KeyR'); await F(p, 55); } }
// waits for running CSS animations (v1.2 sheet pop-in) so sizes are the settled, on-screen ones
const rect = (p, sel) => p.evaluate(async (sel) => { await Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0))); const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, vis: getComputedStyle(e).display !== 'none' && r.width > 0 }; }, sel);
const inside = (r, W, H) => r && r.x >= -1 && r.y >= -1 && r.x + r.w <= W + 1 && r.y + r.h <= H + 1;
const overlap = (a, b) => a && b && a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

const tests = {
  async E1() { // boot + SDK lifecycle
    const p = await open();
    await F(p, 30);
    const c0 = await calls(p);
    const s0 = await S(p);
    await click(p, '#bPlay');
    await holdFor(p, 'KeyD', 10);
    const s1 = await S(p);
    const c1 = await calls(p);
    const ok = c0.includes('loadingStart') && c0.includes('loadingStop') && c0.indexOf('loadingStart') < c0.indexOf('loadingStop') && s0.screen === 'title' && !s0.playing && s1.screen === 'play' && s1.playing && c1.includes('gameplayStart') && s1.chamber === 1 && p.errs.length === 0;
    await p.screenshot({ path: `${SHOTS}/desktop_title_1280x720.png` });
    await p.ctx.close();
    return [ok, `calls=${c1.join(',')} title→play chamber ${s1.chamber}, errors=${p.errs.length}`];
  },
  async E2() { // vault 01 by keyboard: walk into range (auto-fire), loop ends -> echo; loop 2 with the echo breaks the core
    const p = await open();
    await click(p, '#bPlay');
    await holdFor(p, 'KeyD', 100); // into gun range of the core
    await F(p, 120);
    const s1 = await S(p);
    await p.screenshot({ path: `${SHOTS}/v01_loop1_solo.png` });
    const looped = await framesUntil(p, () => window.__eh.state().loop === 2, 700, 10);
    await F(p, 50);
    const s2 = await S(p);
    await holdFor(p, 'KeyD', 100);
    await F(p, 60);
    await p.screenshot({ path: `${SHOTS}/v01_loop2_with_echo.png` });
    const done = await framesUntil(p, () => window.__eh.state().modal === 'result', 700);
    await F(p, 60);
    const sv = await saveOf(p);
    await p.waitForTimeout(900);
    await p.screenshot({ path: `${SHOTS}/v01_result.png` });
    const ok = s1.core < 1 && looped && s2.echoes === 1 && done && sv?.cleared?.['1']?.stars === 3 && sv.shards === 50;
    await p.ctx.close();
    return [ok, `solo core=${s1.core.toFixed(2)} loop2=${s2.loop}/echoes=${s2.echoes} result=${done} save=${JSON.stringify(sv?.cleared)} shards=${sv?.shards}`];
  },
  async E3() { // Space/arrows/Backspace never scroll the page
    const p = await open();
    await click(p, '#bPlay');
    const prevented = await p.evaluate(() => ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].map(code => { const e = new KeyboardEvent('keydown', { code, key: code, cancelable: true, bubbles: true }); window.dispatchEvent(e); return e.defaultPrevented; }));
    const scroll = await p.evaluate(() => [scrollX, scrollY, document.documentElement.scrollHeight <= innerHeight]);
    await p.ctx.close();
    return [prevented.every(Boolean) && scroll[0] === 0 && scroll[1] === 0, `preventDefault=${prevented} scroll=${scroll}`];
  },
  async E4() { // going down: red flash, the downed run still becomes an echo, the next loop starts
    const p = await open();
    await p.evaluate(() => window.__eh.start(2));
    await holdFor(p, 'KeyD', 60);
    await p.evaluate(() => { const pl = window.__eh.game.ctx.rec.sim.player; pl.hp = 1; });
    await p.keyboard.down('KeyD');
    const down = await framesUntil(p, () => window.__eh.game.fxDown !== null, 500, 1);
    await p.keyboard.up('KeyD');
    await F(p, 10);
    await p.screenshot({ path: `${SHOTS}/v02_down.png` });
    await F(p, 100);
    const s = await S(p);
    const end = await p.evaluate(() => window.__eh.game.ctx.rec.echoes[0]?.end);
    await p.ctx.close();
    return [down && s.loop === 2 && s.echoes === 1 && end === 'down' && s.phase === 'ready', `down=${down} loop=${s.loop} echoes=${s.echoes} echo end=${end} phase=${s.phase}`];
  },
  async E5() { // upgrades from the pause menu apply to the next loop; v1 saves migrate (shards + 10 per old clear)
    const p = await open('', { saveV1: { v: 1, shards: 100, cleared: { 1: { stars: 3 }, 2: { stars: 2 }, 3: { stars: 1 } }, lang: 'en', muted: false } });
    await F(p, 3);
    const mig = await saveOf(p);
    await p.evaluate(() => window.__eh.start(1)); await holdFor(p, 'KeyD', 10);
    await p.keyboard.press('KeyP'); await F(p, 2);
    await p.click('#pLab'); await F(p, 2);
    await p.screenshot({ path: `${SHOTS}/upgrades_from_pause.png` });
    await p.click('#lu_power'); await F(p, 2);
    const lvl = await p.evaluate(() => window.__eh.game.ctx.rec.levels.power);
    await p.click('#lClose'); await F(p, 2);
    const modal = (await S(p)).modal;
    await p.click('#pResume'); await F(p, 2);
    await p.keyboard.press('KeyR'); await F(p, 60);
    const dmg = await p.evaluate(() => window.__eh.game.ctx.rec.sim.player.dmg);
    const sv = await saveOf(p);
    await p.ctx.close();
    return [mig.v === 2 && mig.shards === 130 && mig.cleared && Object.keys(mig.cleared).length === 0 && lvl === 1 && modal === 'pause' && Math.abs(dmg - 1.1) < 1e-9 && sv.shards === 70 && sv.upgrades.power === 1,
      `migrated shards=${mig.shards} clears=${Object.keys(mig.cleared || {}).length}; power lv=${lvl}, back to ${modal}, next-loop dmg=${dmg}, shards=${sv.shards}`];
  },
  async E6() { // out of loops -> equal-size choices; Overclock (rewarded) -> next NEXT VAULT has no midgame
    const p = await open('', { save: { v: 2, shards: 0, clearsSinceAd: 5 } });
    await p.evaluate(() => window.__eh.start(1)); await F(p, 3);
    await burnLoops(p, 4);
    const s = await S(p);
    const ids = ['#oRetry', '#oUndo', '#oRestart', '#oAd', '#oShards'];
    const rs = []; for (const id of ids) rs.push(await rect(p, id));
    await p.screenshot({ path: `${SHOTS}/out_of_loops.png` });
    await p.click('#oAd'); await p.waitForTimeout(700); await F(p, 3);
    const s2 = await S(p);
    const max = await p.evaluate(() => window.__eh.game.ctx.rec.maxLoops);
    await p.evaluate(() => { const g = window.__eh.game; g.ctx.rec.restartChamber(); window.__eh.autopilot(true, 2); });
    await framesUntil(p, () => window.__eh.state().modal === 'result', 3000, 30);
    await p.evaluate(() => window.__eh.autopilot(false));
    const before = (await calls(p)).filter(c => c === 'requestAd:midgame').length;
    await p.click('#rNext'); await p.waitForTimeout(300); await F(p, 3);
    const after = (await calls(p)).filter(c => c === 'requestAd:midgame').length;
    const s3 = await S(p);
    await p.ctx.close();
    const equal = rs.every(r => r && Math.abs(r.h - rs[0].h) < 1) && Math.abs(rs[3].w - rs[4].w) < 1;
    return [s.modal === 'out' && equal && s2.modal === '' && max === 5 && after === before && s3.chamber === 2, `modal=${s.modal} sizes=${rs.map(r => r && `${r.w|0}x${r.h|0}`).join(' ')} overclock max=${max} midgame before/after NEXT=${before}/${after} now vault ${s3.chamber}`];
  },
  async E7() { // midgame cadence: only on NEXT CHAMBER, every 2–3 clears; never on retry / pause / settings / lab
    const p = await open('', { save: { v: 2, shards: 1000 } });
    const mid = async () => (await calls(p)).filter(c => c === 'requestAd:midgame').length;
    const log = [];
    for (let id = 1; id <= 6; id++) {
      await autoClear(p, id);
      if (id === 2) { await p.click('#rRetry'); await F(p, 3); await autoClear(p, 2); }
      await p.keyboard.press('Escape'); await F(p, 2); // closes nothing on result; harmless
      const m0 = await mid();
      await p.click('#rNext').catch(() => { });
      if (id === 6) { await p.click('#rClaim1'); await F(p, 2); await p.click('#rNext'); }
      await p.waitForTimeout(500); await F(p, 3);
      log.push(`${id}:${(await mid()) - m0}`);
    }
    // pause / settings / lab never request ads
    const m1 = await mid();
    await p.keyboard.press('KeyP'); await F(p, 2); await p.click('#pMute'); await F(p, 2); await p.click('#pMute'); await F(p, 2); await p.click('#pResume'); await F(p, 2);
    await p.evaluate(() => window.__eh.game.toTitle()); await F(p, 2); await p.click('#bLab'); await F(p, 2); await p.click('#lClose');
    const m2 = await mid();
    const c = await calls(p);
    await p.ctx.close();
    const ads = log.map(x => +x.split(':')[1]);
    const total = ads.reduce((a, b) => a + b, 0);
    const gaps = []; let last = 0; ads.forEach((a, i) => { if (a) { gaps.push(i + 1 - last); last = i + 1; } });
    return [total >= 2 && gaps.every(g => g >= 2 && g <= 3) && m2 === m1 && !c.some(x => x === 'requestAd:rewarded'), `midgame per NEXT (chamber:count) ${log.join(' ')}; gaps=${gaps}; pause/settings/lab ads=${m2 - m1}`];
  },
  async E8() { // adError / unfilled: no freeze, no reward, notice shown
    const p = await open('&adfail=1', { save: { v: 2, shards: 0 } });
    await p.evaluate(() => window.__eh.start(1)); await F(p, 3);
    await burnLoops(p, 4);
    await p.click('#oAd'); await p.waitForTimeout(500); await F(p, 3);
    const s = await S(p);
    const note = await p.evaluate(() => document.getElementById('oNote')?.textContent);
    const blocker = await p.evaluate(() => document.getElementById('adBlocker').classList.contains('hidden'));
    const max = await p.evaluate(() => window.__eh.game.ctx.rec.maxLoops);
    await p.click('#oRetry'); await F(p, 2);
    await holdFor(p, 'KeyD', 20);
    const s2 = await S(p);
    await p.ctx.close();
    return [s.modal === 'out' && /unavailable/i.test(note) && blocker && !s.adBusy && max === 4 && s2.phase === 'running', `after adError modal=${s.modal} note="${note}" spinner hidden=${blocker} loops=${max}, game resumes phase=${s2.phase}`];
  },
  async E9() { // AdBlock: ad buttons disabled with notice, Shards alternative still works; midgame skipped silently
    const p = await open('&adblock=1', { save: { v: 2, shards: 150, clearsSinceAd: 9 } });
    await p.evaluate(() => window.__eh.start(1)); await F(p, 3);
    await burnLoops(p, 4);
    const dis = await p.evaluate(() => document.getElementById('oAd').disabled);
    const note = await p.evaluate(() => document.getElementById('oNote')?.textContent);
    await p.click('#oShards'); await F(p, 2);
    const max = await p.evaluate(() => window.__eh.game.ctx.rec.maxLoops);
    await autoClear(p, 2);
    await p.click('#rNext'); await p.waitForTimeout(300); await F(p, 3);
    const s = await S(p); const c = await calls(p); const sv = await saveOf(p);
    await p.ctx.close();
    return [dis && /unavailable/i.test(note) && max === 5 && s.chamber === 3 && !c.includes('requestAd:midgame'), `ad button disabled=${dis} note="${note}" shards overclock -> ${max} loops, next vault ${s.chamber} without midgame call (shards ${sv.shards})`];
  },
  async E10() { // Basic Launch / ads disabled: requestAd errors -> flow continues
    const p = await open('&noads=1', { save: { v: 2, shards: 0, clearsSinceAd: 9 } });
    await autoClear(p, 1);
    await p.click('#rNext'); await p.waitForTimeout(400); await F(p, 3);
    const s = await S(p); const c = await calls(p);
    await p.ctx.close();
    return [s.chamber === 2 && s.screen === 'play' && !s.adBusy, `calls=${c.filter(x => /Ad|ad/.test(x)).join(',')} -> chamber ${s.chamber}`];
  },
  async E11() { // locale: ko via SDK/system locale, English fallback for others
    const p = await open('', { locale: 'ko-KR' });
    const ko = await p.evaluate(() => [document.getElementById('bPlay').textContent, window.__eh.state().lang]);
    await p.ctx.close();
    const q = await open('', { locale: 'fr-FR' });
    const fr = await q.evaluate(() => [document.getElementById('bPlay').textContent, window.__eh.state().lang]);
    await q.ctx.close();
    return [ko[1] === 'ko' && ko[0] === '플레이' && fr[1] === 'en' && fr[0] === 'PLAY', `ko-KR -> ${ko} ; fr-FR -> ${fr}`];
  },
  async E12() { // mute in HUD + pause, persisted; SDK muteAudio respected
    const p = await open();
    await click(p, '#bPlay');
    await click(p, '#bMute');
    const m1 = (await S(p)).muted;
    await p.keyboard.press('KeyP'); await F(p, 2);
    const hasPauseMute = !!(await rect(p, '#pMute'));
    await p.screenshot({ path: `${SHOTS}/pause_menu.png` });
    await p.click('#pMute'); await F(p, 2);
    const m2 = (await S(p)).muted;
    const sv = await saveOf(p);
    await p.ctx.close();
    const q = await open('&muteAudio=true');
    const m3 = (await S(q)).muted;
    await q.ctx.close();
    return [m1 && hasPauseMute && !m2 && sv.muted === false && m3, `HUD mute=${m1}, pause toggle -> ${m2}, saved=${sv.muted}, SDK muteAudio -> ${m3}`];
  },
  async E13() { // mobile: floating joystick + DASH button (touch events)
    const p = await open('', { viewport: { width: 800, height: 450 }, touch: true, mobile: true });
    await p.tap('#bPlay'); await F(p, 3);
    const vis = { dash: await rect(p, '#bGadget'), zone: await rect(p, '#touchZone'), rewind: await rect(p, '#bRewind'), undo: await rect(p, '#bUndo'), pause: await rect(p, '#bPause') };
    const s0 = await S(p);
    const cdp = await p.ctx.newCDPSession(p);
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await touch('touchStart', 150, 250); await F(p, 2);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', 150 + i * 8, 250); await F(p, 2); }
    await F(p, 40);
    await p.screenshot({ path: `${SHOTS}/mobile_800x450_joystick.png` });
    await touch('touchEnd', 0, 0); await F(p, 2);
    const s1 = await S(p);
    await p.tap('#bGadget'); await F(p, 2);
    const cd = await p.evaluate(() => window.__eh.game.ctx.rec.sim.player.dashCd);
    await p.ctx.close();
    const W = 800, H = 450;
    const allIn = Object.values(vis).every(r => r && r.vis !== false && inside(r, W, H));
    return [allIn && s1.x > s0.x + 50 && cd > 0, `controls inside 800x450=${allIn} joystick moved x ${s0.x}->${s1.x} dash cooldown=${cd} dash btn ${vis.dash.w|0}px`];
  },
  async E14() { // responsive 16:9 sizes: no overlap / cut-off of HUD buttons, timeline, gadget panel, modals
    const sizes = [[821, 462], [907, 510], [1920, 1080], [800, 450]];
    const out = [];
    let ok = true;
    for (const [W, H] of sizes) {
      const p = await open('', { viewport: { width: W, height: H }, save: { v: 2, shards: 320, cleared: { 1: { stars: 3, bestLoops: 2, bestTicks: 300 }, 2: { stars: 2, bestLoops: 4, bestTicks: 300 } }, upgrades: { power: 1, rate: 2, armor: 0, dash: 4 } } });
      await p.screenshot({ path: `${SHOTS}/title_${W}x${H}.png` });
      const t = { play: await rect(p, '#bPlay'), ch: await rect(p, '#bChambers'), lab: await rect(p, '#bLab'), daily: await rect(p, '#bDaily') };
      await p.evaluate(() => { window.__eh.autopilot(true, 3); window.__eh.start(24); });
      await F(p, 900);
      await p.screenshot({ path: `${SHOTS}/gameplay_c24_${W}x${H}.png` });
      const h = {}; for (const id of ['bUndo', 'bRewind', 'bMute', 'bPause', 'gadgetPanel']) h[id] = await rect(p, '#' + id);
      const stage = await rect(p, '#stage');
      // the canvas timeline ends at logical x=1070, the gadget panel starts at 1080: map to px
      const k = stage.w / 1280;
      const tlRight = stage.x + 1070 * k, panelLeft = h.gadgetPanel.x;
      const hudBtns = ['bUndo', 'bRewind', 'bMute', 'bPause'].map(i => h[i]);
      const noHudOverlap = hudBtns.every((a, i) => hudBtns.every((b, j) => i === j || !overlap(a, b)));
      // shards text ends at logical x=800, buttons start after it
      const firstBtn = Math.min(...hudBtns.map(r => r.x));
      await p.evaluate(() => window.__eh.autopilot(false));
      await p.keyboard.press('KeyP'); await F(p, 2);
      const sheet = await rect(p, '#sheet');
      await p.screenshot({ path: `${SHOTS}/pause_${W}x${H}.png` });
      await p.click('#pMap'); await F(p, 2);
      const mapSheet = await rect(p, '#sheet');
      await p.screenshot({ path: `${SHOTS}/chambers_${W}x${H}.png` });
      await p.evaluate(() => window.__eh.game.toTitle()); await F(p, 2); await p.click('#bLab'); await F(p, 2);
      const labSheet = await rect(p, '#sheet');
      await p.screenshot({ path: `${SHOTS}/lab_${W}x${H}.png` });
      const scrollable = await p.evaluate(() => { const s = document.getElementById('sheet'); return s.scrollHeight > s.clientHeight + 2; });
      const fine = Object.values(t).every(r => inside(r, W, H)) && hudBtns.every(r => inside(r, W, H)) && inside(h.gadgetPanel, W, H) && tlRight <= panelLeft + 0.5 && noHudOverlap && firstBtn >= stage.x + 805 * k && inside(sheet, W, H) && inside(mapSheet, W, H) && inside(labSheet, W, H) && !scrollable && p.errs.length === 0;
      if (!fine) ok = false;
      out.push(`${W}x${H}:${fine ? 'ok' : 'FAIL'}(scale ${k.toFixed(3)}, timeline end ${tlRight | 0} <= panel ${panelLeft | 0}, lab scroll=${scrollable})`);
      await p.ctx.close();
    }
    return [ok, out.join(' ')];
  },
  async E15() { // master replay of the final loop (deterministic re-simulation)
    const p = await open();
    await autoClear(p, 6);
    const rw0 = await p.evaluate(() => [...document.querySelectorAll('#sheet .reward')].map(e => e.id || 'other'));
    await p.click('#rClaim1'); await F(p, 2);
    // only the claim row goes (by id): any unlock / all-clear reward rows stay
    const rw1 = await p.evaluate(() => [...document.querySelectorAll('#sheet .reward')].map(e => e.id || 'other'));
    const claimGone = rw0.includes('rClaimRow') && !rw1.includes('rClaimRow') && rw1.length === rw0.length - 1;
    await p.click('#rReplay'); await F(p, 2);
    const s0 = await S(p);
    await F(p, 150);
    await p.screenshot({ path: `${SHOTS}/master_replay_c06.png` });
    const sim = await p.evaluate(() => { const r = window.__eh.game.replay; return r ? { i: r.i, n: r.inputs.length, res: r.sim.result } : null; });
    await framesUntil(p, () => window.__eh.state().modal === 'result', 900, 30);
    const s1 = await S(p);
    const replayClear = await p.evaluate(() => window.__eh.game.ctx.rec.clearInfo.ticks);
    await p.ctx.close();
    return [claimGone && s0.screen === 'replay' && s1.modal === 'result' && sim && sim.i >= 150 && sim.i < 160, `rewards ${rw0} -> ${rw1} screen=${s0.screen} replay tick ${sim?.i}/${sim?.n} -> back to result (${s1.modal}), final loop ${replayClear} ticks`];
  },
  async E16() { // Daily Seeded Vault: 3 stages, claim reward once, streak
    const p = await open('', { save: { v: 2, shards: 0 } });
    await click(p, '#bDaily');
    await p.screenshot({ path: `${SHOTS}/daily_vault.png` });
    await p.click('#dStart'); await p.waitForTimeout(100); await F(p, 3);
    const s0 = await S(p);
    const stages = [];
    for (let st = 1; st <= 3; st++) {
      await p.evaluate(() => window.__eh.autopilot(true, 3));
      const ok = await framesUntil(p, () => ['dstage', 'dresult'].includes(window.__eh.state().modal), 6000, 30);
      await p.evaluate(() => window.__eh.autopilot(false));
      stages.push(ok);
      if (st < 3) { await p.click('#dsNext'); await F(p, 3); }
    }
    await p.screenshot({ path: `${SHOTS}/daily_result.png` });
    await p.click('#drClaim1'); await F(p, 2);
    const after = await p.evaluate(() => ({ row: !!document.getElementById('drClaimRow'), title: !!document.querySelector('#sheet h1'), btns: getComputedStyle(document.getElementById('drRow')).display !== 'none' }));
    const sv = await saveOf(p);
    await p.ctx.close();
    return [s0.kind === 'daily' && stages.every(Boolean) && sv.daily.cleared && sv.daily.claimed && sv.shards === 60 && sv.daily.streak === 1 && !after.row && after.title && after.btns, `stages=${stages} shards=${sv.shards} streak=${sv.daily.streak} date=${sv.daily.date} claimRowGone=${!after.row} sheetKept=${after.title && after.btns}`];
  },
  async E17() { // upgrade lab: buy with Shards, persists across reload, a maxed stat shows MAX
    const p = await open('', { save: { v: 2, shards: 1000, upgrades: { power: 0, rate: 0, armor: 0, dash: 3 } } });
    await click(p, '#bLab');
    await p.click('#lu_power'); await F(p, 2);
    await p.click('#lu_armor'); await F(p, 2);
    await p.click('#lu_dash'); await F(p, 2);
    const maxBtn = await p.evaluate(() => document.getElementById('lu_dash').disabled);
    await p.screenshot({ path: `${SHOTS}/upgrade_lab.png` });
    await p.reload(); await p.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine);
    const sv = await saveOf(p);
    await p.evaluate(() => window.__eh.start(1)); await F(p, 2);
    const hp = await p.evaluate(() => window.__eh.game.ctx.rec.sim.player.maxHp);
    await p.ctx.close();
    return [sv.shards === 1000 - 60 - 70 - 240 && sv.upgrades.power === 1 && sv.upgrades.armor === 1 && sv.upgrades.dash === 4 && maxBtn && hp === 4, `shards=${sv.shards} upgrades=${JSON.stringify(sv.upgrades)} dash maxed=${maxBtn} hp=${hp}`];
  },
  async E18() { // focus loss pauses the game (gameplayStop), resume works
    const p = await open();
    await click(p, '#bPlay'); await holdFor(p, 'KeyD', 10);
    await p.evaluate(() => window.dispatchEvent(new Event('blur'))); await F(p, 2);
    const s = await S(p); const c = await calls(p);
    const t0 = s.t; await F(p, 30); const t1 = (await S(p)).t;
    await p.click('#pResume'); await F(p, 2);
    const s2 = await S(p);
    await p.ctx.close();
    return [s.modal === 'pause' && !s.playing && t1 === t0 && s2.playing && c.lastIndexOf('gameplayStop') > c.lastIndexOf('gameplayStart'), `blur -> modal=${s.modal} playing=${s.playing} t frozen ${t0}==${t1}; resume playing=${s2.playing}`];
  },
  async E19() { // QA hygiene: relative paths, no external links/fullscreen button, size & file count
    const files = []; const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach(e => { const f = d + '/' + e.name; if (e.isDirectory()) walk(f); else files.push(f); });
    walk('dist');
    const html = readFileSync('dist/index.html', 'utf8');
    const js = files.filter(f => f.endsWith('.js')).map(f => readFileSync(f, 'utf8')).join('\n');
    const css = files.filter(f => f.endsWith('.css')).map(f => readFileSync(f, 'utf8')).join('\n');
    const absAssets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(u => !u.startsWith('./') && !u.startsWith('data:') && !u.startsWith('https://sdk.crazygames.com/'));
    const urls = [...js.matchAll(/https?:\/\/[a-z0-9.\-/]+/gi)].map(m => m[0]).filter(u => !/w3\.org|sdk\.crazygames\.com/.test(u));
    const fsBtn = /requestFullscreen|webkitRequestFullscreen/.test(js);
    const anchors = /<a\s/i.test(html) || /createElement\(["']a["']\)/.test(js);
    const size = files.reduce((a, f) => a + readFileSync(f).length, 0);
    const cssUrls = [...css.matchAll(/url\(([^)]+)\)/g)].map(m => m[1]).filter(u => !u.startsWith('./') && !u.startsWith('data:'));
    return [absAssets.length === 0 && urls.length === 0 && !fsBtn && !anchors && size < 4 * 1024 * 1024 && files.length < 1500 && cssUrls.length === 0, `files=${files.length} size=${(size / 1024).toFixed(1)}KB nonRelative=${absAssets} externalUrls=${urls} fullscreen=${fsBtn} anchors=${anchors} cssUrls=${cssUrls}`];
  },
  async E21() { // onboarding: objective pill walks vault 01 step by step, intro card fades, tips on new threats
    const p = await open();
    await click(p, '#bPlay');
    const O = () => p.evaluate(() => window.__eh.game.objective()?.text || '');
    const I = () => p.evaluate(() => window.__eh.game.intro());
    const steps = [];
    const intro0 = await I();
    steps.push(await O());
    await holdFor(p, 'KeyD', 20); steps.push(await O());
    await holdFor(p, 'KeyD', 80); await F(p, 160); steps.push(await O()); // still "stay near the core" at 4.3 s
    await F(p, 190); const hint = await O(); // REWIND hint from 7 s (REWIND_NUDGE_T)
    const introGone = (await I()) === null;
    await p.keyboard.press('KeyR'); await F(p, 60); steps.push(await O());
    await p.screenshot({ path: `${SHOTS}/v01_objective.png` });
    await p.evaluate(() => window.__eh.start(3)); await F(p, 2);
    const tip3 = (await I())?.tipHead || '';
    await p.screenshot({ path: `${SHOTS}/v03_intro.png` });
    await p.evaluate(() => window.__eh.start(4)); await F(p, 2);
    const tip4 = (await I())?.tipHead;
    await p.ctx.close();
    const want = ['MOVE WITH WASD / ARROWS — YOU SHOOT AUTOMATICALLY', 'STAY NEAR THE CORE — YOUR GUN DOES THE REST', 'STAY NEAR THE CORE — YOUR GUN DOES THE REST', 'YOUR ECHO REPEATS THE LAST RUN — NOW YOU ARE TWO'];
    const ok = JSON.stringify(steps) === JSON.stringify(want) && hint === 'NOT ENOUGH ALONE? PRESS REWIND [R]' && intro0?.a === 1 && /FIRST CREW/.test(intro0.name) && introGone && /DRONE SWARM/.test(tip3) && tip4 === undefined;
    return [ok, `steps=${steps.join(' | ')} hint@7.5s=${hint} intro=${intro0?.name}/${intro0?.tipHead} gone=${introGone} tip3=${tip3} tip4=${tip4}`];
  },
  async E22() { // first minute as a newcomer (fresh save, no tutorial screen), following only what the screen shows
    // Reaction delays are human-sized (0.6 s to start moving, 0.5 s to answer the REWIND pulse, 1.5 s on the result
    // sheet). Path A presses REWIND when it pulses, path B ignores it and lets the 10 s loop run out, path C is a slow
    // newcomer (1.5 s before moving, 1 s to answer the pulse). Obeying the REWIND hint must give the same 2-loop,
    // 3-star clear as waiting (+50 shards), and the first echo must join within 10 s (IMPROVEMENTS P2).
    // Budgets: moving < 2 s, own shots hit the core < 5 s, echo has joined < 15 s, vault 01 cleared with the reward
    // shown and vault 02 being played < 60 s; no modal, ad or blocker before the result sheet.
    const run = async (pressRewind, startDelay = 36, answerDelay = 30) => {
      const p = await open();
      await F(p, 30);
      let f = 0; const T = () => f / 60; const step = async (n = 1) => { await F(p, n); f += n; };
      const ev = {}; const mark = (k) => { if (ev[k] === undefined) ev[k] = +T().toFixed(2); };
      const blockers = [];
      await click(p, '#bPlay'); f += 2;
      const core = await p.evaluate(() => ({ ...window.__eh.game.ctx.lv.core }));
      await step(startDelay); // reads the intro card / objective
      const keys = new Set();
      const steer = async () => { // walk toward the core until about two body lengths from its rim, like the pill says
        const s = await S(p); const dx = core.x - s.x, dy = core.y - s.y, d = Math.hypot(dx, dy);
        const want = new Set(d > 150 ? [Math.abs(dx) > 30 ? (dx > 0 ? 'KeyD' : 'KeyA') : null, Math.abs(dy) > 30 ? (dy > 0 ? 'KeyS' : 'KeyW') : null].filter(Boolean) : []);
        for (const k of keys) if (!want.has(k)) { await p.keyboard.up(k); keys.delete(k); }
        for (const k of want) if (!keys.has(k)) { await p.keyboard.down(k); keys.add(k); }
      };
      let pulseAt = -1, lastCore = 1, pressed = false;
      for (let i = 0; i < 60 * 40 && T() < 45; i += 3) {
        const s = await S(p);
        if (s.modal && s.modal !== 'result') blockers.push(`${s.modal}@${T().toFixed(1)}`);
        if (s.modal === 'result') { mark('result'); break; }
        if (s.phase === 'running') mark('moving');
        if (s.core < lastCore - 1e-6 && s.loop === 1) mark('soloHits');
        if (s.loop === 2 && s.echoes === 1) mark('echoJoined');
        if (s.loop === 2 && s.core < lastCore - 1e-6) mark('crewHits');
        lastCore = s.core;
        const pulse = await p.evaluate(() => document.getElementById('bRewind').classList.contains('pulse'));
        if (pulse) { mark('rewindPulse'); if (pulseAt < 0) pulseAt = f; }
        if (pressRewind && !pressed && pulseAt >= 0 && f - pulseAt >= answerDelay) { for (const k of keys) await p.keyboard.up(k); keys.clear(); await p.keyboard.press('KeyR'); pressed = true; mark('pressedR'); }
        await steer();
        await step(3);
      }
      for (const k of keys) await p.keyboard.up(k);
      await step(90); await p.waitForTimeout(1800); // looks at the result sheet: stars + shard count-up (wall-clock)
      const sv = await saveOf(p);
      const reward = await p.evaluate(() => ({ shards: document.getElementById('rShards')?.textContent || '', next: !!document.getElementById('rNext') }));
      if (reward.next) { await p.click('#rNext'); f += 2; await step(10); }
      const s2 = await S(p);
      if (s2.screen === 'play' && s2.chamber === 2) mark('vault2');
      const midgame = (await calls(p)).filter(c => /requestAd|midgame/i.test(c));
      if (s2.screen === 'play' && s2.chamber === 2) await p.screenshot({ path: `${SHOTS}/first_minute_${pressRewind ? 'a' : 'b'}_vault02.png` });
      await p.ctx.close();
      const ok = ev.moving < 2.5 && ev.soloHits < 5 && ev.echoJoined < 15 && (!pressRewind || ev.echoJoined < 10) && sv?.shards === 50 && ev.crewHits !== undefined && ev.result < 60 && /\+\d+/.test(reward.shards) && reward.shards !== '+0' && sv?.shards > 0 && ev.vault2 < 60 && blockers.length === 0 && midgame.length === 0 && p.errs.length === 0;
      return [ok, `${!pressRewind ? 'B(no R)' : startDelay > 36 ? 'C(slow)' : 'A(R on pulse)'} ${JSON.stringify(ev)} reward=${reward.shards} saved=${sv?.shards} blockers=${blockers.join(',') || 'none'} ads=${midgame.length} errors=${p.errs.length}`];
    };
    const a = await run(true), b = await run(false), c = await run(true, 90, 60);
    return [a[0] && b[0] && c[0], `${a[1]} || ${b[1]} || ${c[1]}`];
  },
  async E24() { // save sanitize: daily date/lastCleared must be 'YYYYMMDD' strings, flags booleans; a valid daily is kept as is
    const bad = await open('', { save: { v: 2, shards: 5, daily: { date: 20261215, stage: 2, cleared: 'yes', bestLoops: 3, streak: 4, lastCleared: { x: 1 }, claimed: 1 } } });
    const d1 = await bad.evaluate(() => window.__eh.save().daily);
    await bad.ctx.close();
    const good = await open('', { save: { v: 2, daily: { date: '20261215', stage: 2, cleared: false, bestLoops: 3, streak: 4, lastCleared: '20261214', claimed: false } } });
    const d2 = await good.evaluate(() => window.__eh.save().daily);
    await good.ctx.close();
    const okBad = d1.date === '' && d1.lastCleared === '' && d1.cleared === false && d1.claimed === false && d1.stage === 2 && d1.streak === 4;
    const okGood = d2.date === '20261215' && d2.lastCleared === '20261214' && d2.stage === 2 && d2.streak === 4;
    return [okBad && okGood, `corrupt -> ${JSON.stringify(d1)} | valid -> ${JSON.stringify(d2)}`];
  },
  async E23() { // single-file portal bundle: release/single_ready/index.html boots and plays on its own (no dist/ beside it)
    execFileSync(process.execPath, ['scripts/single_html.mjs'], { stdio: 'pipe' });
    const dir = 'tests/.cache/single'; rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    copyFileSync('release/single_ready/index.html', dir + '/index.html');
    const port = PORT + 300, s2 = await serve(dir, port);
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-US', deviceScaleFactor: 1 });
    await ctx.route('https://sdk.crazygames.com/**', r => r.abort());
    const p = await ctx.newPage(), errs = [], reqs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    p.on('request', r => reqs.push(r.url()));
    try {
      await p.goto(`http://localhost:${port}/index.html?test=1&manual=1&nosdk=1&adfast=1`);
      await p.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine, null, { timeout: 20000 });
      const font = await p.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 20px "Chakra Petch"'); });
      const ok1 = await autoClear(p, 1);
      const st = await S(p);
      const local = reqs.filter(u => !u.startsWith('data:') && !u.startsWith('https://sdk.crazygames.com/')).map(u => new URL(u).pathname);
      const onlyHtml = local.every(u => u === '/index.html');
      const kb = readFileSync(dir + '/index.html').length / 1024;
      return [ok1 && st.modal === 'result' && font && onlyHtml && errs.length === 0, `size=${kb.toFixed(1)}KB font=${font} vault01Cleared=${ok1} modal=${st.modal} requests=${local.join(',')} errors=${errs.join('|')}`];
    } finally { await ctx.close(); s2.close(); }
  },
  async E20() { // real CrazyGames SDK v3 script in 'local' environment (localhost), if reachable
    let p;
    try { p = await open('', { realSdk: true }); } catch (e) { return [true, 'skipped: ' + e.message]; }
    await F(p, 10);
    const env = await p.evaluate(() => window.__eh.sdk.env);
    // a rewarded ad through the real SDK (local environment shows its own demo ad or errors) must never hang
    await p.evaluate(() => window.__eh.start(1)); await F(p, 3);
    await burnLoops(p, 4);
    const canAd = await p.evaluate(() => !!document.getElementById('oAd') && !document.getElementById('oAd').disabled);
    if (canAd) { await p.click('#oAd'); await p.waitForFunction(() => !window.__eh.state().adBusy, null, { timeout: 30000 }).catch(() => { }); }
    await F(p, 3);
    const busy = (await S(p)).adBusy;
    await p.evaluate(() => window.__eh.game.toTitle()); await F(p, 2);
    await click(p, '#bPlay'); await holdFor(p, 'KeyD', 10);
    await p.keyboard.press('KeyP'); await F(p, 2);
    const c = await calls(p);
    await p.ctx.close();
    return [env === 'local' && !busy && c.includes('loadingStop') && c.includes('gameplayStart') && c.includes('gameplayStop'), `env=${env} adBusy after rewarded=${busy} calls=${c.join(',')}`];
  },
};

for (const [name, fn] of Object.entries(tests)) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  const t0 = Date.now();
  let r;
  try { r = await fn(); } catch (e) { r = [false, 'EXCEPTION ' + (e.stack || e.message).split('\n').slice(0, 3).join(' ')]; }
  results[name] = { pass: !!r[0], detail: r[1], ms: Date.now() - t0, at: new Date().toISOString() };
  console.log(`${r[0] ? 'PASS' : 'FAIL'} ${name} (${Date.now() - t0}ms) ${r[1]}`);
}
writeFileSync('tests/e2e-report.json', JSON.stringify(results, null, 1));
await browser.close(); srv.close();
console.log(`done in ${Date.now() - T0}ms`);
