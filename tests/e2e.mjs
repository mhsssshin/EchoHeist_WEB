// npm run test:e2e — headless Chromium against the production build (dist/).
// Uses ?manual=1 (the test drives frames through the game's own FixedStepper) and real
// keyboard/mouse/touch events. Run a subset with ONLY=E2,E5. Results -> tests/e2e-report.json,
// screenshots -> docs/screens/.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'fs';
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
  if (opts.save) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('eh_init')) { localStorage.setItem('echo_heist_save_v1', s); sessionStorage.setItem('eh_init', '1'); } }, JSON.stringify(opts.save));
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
const saveOf = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('echo_heist_save_v1') || 'null'));
async function holdFor(p, key, frames) { await p.keyboard.down(key); await F(p, frames); await p.keyboard.up(key); }
async function framesUntil(p, pred, max = 3000, step = 15) { for (let i = 0; i < max; i += step) { await F(p, step); if (await p.evaluate(pred)) return true; } return false; }
async function autoClear(p, id) { await p.evaluate((id) => { window.__eh.autopilot(true, 3); window.__eh.start(id); }, id); const ok = await framesUntil(p, () => window.__eh.state().modal === 'result', 6000, 30); await p.evaluate(() => window.__eh.autopilot(false)); return ok; }
async function click(p, sel) { await p.click(sel); await F(p, 2); }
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
  async E2() { // chamber 01 by keyboard, no text needed: pad → rewind → echo holds door → vault → exit
    const p = await open();
    await click(p, '#bPlay');
    await holdFor(p, 'KeyD', 80); // (3,5) -> ~(8,5)
    await holdFor(p, 'KeyS', 48); // down to the pad (8,8)
    const onPad = await p.evaluate(() => window.__eh.game.ctx.rec.sim.padOcc[0]);
    const doorWhileOnPad = await p.evaluate(() => window.__eh.game.ctx.rec.sim.doorOpen[0]);
    await p.screenshot({ path: `${SHOTS}/c01_loop1_on_pad.png` });
    await p.keyboard.press('KeyR'); await F(p, 40);
    const s2 = await S(p);
    // loop 2: walk right through the door the echo now holds, grab the vault, reach the gate
    await holdFor(p, 'KeyD', 30);
    await p.screenshot({ path: `${SHOTS}/c01_loop2_echo_holds_door.png` });
    await holdFor(p, 'KeyD', 170);
    await p.keyboard.down('KeyW'); await p.keyboard.down('KeyD'); await F(p, 40); await p.keyboard.up('KeyD'); await F(p, 40); await p.keyboard.up('KeyW');
    const done = await framesUntil(p, () => window.__eh.state().modal === 'result', 200);
    await F(p, 60);
    const sv = await saveOf(p);
    await p.waitForTimeout(900);
    await p.screenshot({ path: `${SHOTS}/c01_result.png` });
    const ok = onPad && doorWhileOnPad && s2.loop === 2 && s2.echoes === 1 && done && sv?.cleared?.['1']?.stars === 3 && sv.shards === 50;
    await p.ctx.close();
    return [ok, `onPad=${onPad} door=${doorWhileOnPad} loop2=${s2.loop}/echoes=${s2.echoes} result=${done} save=${JSON.stringify(sv?.cleared)} shards=${sv?.shards}`];
  },
  async E3() { // Space/arrows/Tab/Backspace never scroll the page
    const p = await open();
    await click(p, '#bPlay');
    const prevented = await p.evaluate(() => ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Backspace'].map(code => { const e = new KeyboardEvent('keydown', { code, key: code, cancelable: true, bubbles: true }); window.dispatchEvent(e); return e.defaultPrevented; }));
    const scroll = await p.evaluate(() => [scrollX, scrollY, document.documentElement.scrollHeight <= innerHeight]);
    await p.ctx.close();
    return [prevented.every(Boolean) && scroll[0] === 0 && scroll[1] === 0, `preventDefault=${prevented} scroll=${scroll}`];
  },
  async E4() { // hit -> only this loop restarts in 0.3 s, echoes stay
    const p = await open();
    await p.evaluate(() => window.__eh.start(4));
    await holdFor(p, 'KeyW', 20); await p.keyboard.press('KeyR'); await F(p, 40); // echo 1 (not on the pad)
    await holdFor(p, 'KeyD', 112); // to the shaft at col 16
    await p.keyboard.down('KeyS'); // down into the always-on beam (row 5)
    const died = await framesUntil(p, () => window.__eh.game.fxDeath !== null, 200, 1);
    await p.keyboard.up('KeyS');
    const sA = await S(p);
    await p.screenshot({ path: `${SHOTS}/c03_hit.png` });
    await F(p, 20);
    const sB = await S(p);
    await p.ctx.close();
    return [died && sB.phase === 'ready' && sB.echoes === 1 && sB.loop === 2, `died=${died} phase ${sA.phase}->${sB.phase} echoes=${sB.echoes} loop=${sB.loop}`];
  },
  async E5() { // ECHO HINT: rewarded ad (modal pauses play, spinner blocks input) and the Shards alternative
    const p = await open('', { save: { v: 1, shards: 200 } });
    await p.evaluate(() => window.__eh.start(2));
    await F(p, 5);
    const hintBtn = await rect(p, '#bHint');
    await p.keyboard.press('KeyH'); await F(p, 2);
    const m = (await S(p)).modal;
    const ra = await rect(p, '#hAd'), rs = await rect(p, '#hShards');
    const adLabel = await p.evaluate(() => !!document.querySelector('#hAd .vid'));
    await p.screenshot({ path: `${SHOTS}/hint_offer.png` });
    await p.click('#hAd');
    const spin = await p.evaluate(() => !document.getElementById('adBlocker').classList.contains('hidden'));
    const playingDuringAd = (await S(p)).playing;
    await p.waitForTimeout(800); await F(p, 3);
    const s = await S(p);
    const hintOn = await p.evaluate(() => !!window.__eh.game.hint);
    await p.screenshot({ path: `${SHOTS}/hint_path.png` });
    // second chamber: shards path
    await p.evaluate(() => window.__eh.start(3)); await F(p, 3);
    await p.keyboard.press('KeyH'); await F(p, 2); await p.click('#hShards'); await F(p, 2);
    const sv = await saveOf(p);
    const c = await calls(p);
    await p.ctx.close();
    const same = Math.abs(ra.w - rs.w) < 1 && Math.abs(ra.h - rs.h) < 1;
    return [hintBtn.vis && m === 'hint' && same && adLabel && spin && !playingDuringAd && s.modal === '' && hintOn && sv.shards === 120 && sv.hints['2'] && sv.hints['3'] && c.includes('requestAd:rewarded') && c.includes('adFinished'),
      `modal=${m} equal size ${ra.w}x${ra.h} vs ${rs.w}x${rs.h} adLabel=${adLabel} spinner=${spin} playingDuringAd=${playingDuringAd} hintShown=${hintOn} shards=${sv.shards}`];
  },
  async E6() { // out of loops -> equal-size choices; Overclock (rewarded) -> next NEXT CHAMBER has no midgame
    const p = await open('', { save: { v: 1, shards: 0, clearsSinceAd: 5 } });
    await p.evaluate(() => window.__eh.start(1)); await F(p, 3);
    for (let i = 0; i < 3; i++) { await holdFor(p, i % 2 ? 'KeyW' : 'KeyS', 12); await p.keyboard.press('KeyR'); await F(p, 35); }
    const s = await S(p);
    const ids = ['#oRetry', '#oUndo', '#oRestart', '#oAd', '#oShards'];
    const rs = []; for (const id of ids) rs.push(await rect(p, id));
    await p.screenshot({ path: `${SHOTS}/out_of_loops.png` });
    await p.click('#oAd'); await p.waitForTimeout(700); await F(p, 3);
    const s2 = await S(p);
    const max = await p.evaluate(() => window.__eh.game.ctx.rec.maxLoops);
    // finish chamber with the remaining loop: undo all, autopilot solution
    await p.evaluate(() => { const g = window.__eh.game; g.ctx.rec.restartChamber(); window.__eh.autopilot(true, 2); });
    await framesUntil(p, () => window.__eh.state().modal === 'result', 2000, 30);
    await p.evaluate(() => window.__eh.autopilot(false));
    const before = (await calls(p)).filter(c => c === 'requestAd:midgame').length;
    await p.click('#rNext'); await p.waitForTimeout(300); await F(p, 3);
    const after = (await calls(p)).filter(c => c === 'requestAd:midgame').length;
    const s3 = await S(p);
    await p.ctx.close();
    const equal = rs.every(r => r && Math.abs(r.h - rs[0].h) < 1) && Math.abs(rs[3].w - rs[4].w) < 1;
    return [s.modal === 'out' && equal && s2.modal === '' && max === 4 && after === before && s3.chamber === 2, `modal=${s.modal} sizes=${rs.map(r => r && `${r.w|0}x${r.h|0}`).join(' ')} overclock max=${max} midgame before/after NEXT=${before}/${after} now chamber ${s3.chamber}`];
  },
  async E7() { // midgame cadence: only on NEXT CHAMBER, every 2–3 clears; never on retry / pause / settings / lab
    const p = await open('', { save: { v: 1, shards: 1000 } });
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
    const p = await open('&adfail=1', { save: { v: 1, shards: 0 } });
    await p.evaluate(() => window.__eh.start(2)); await F(p, 3);
    await p.keyboard.press('KeyH'); await F(p, 2); await p.click('#hAd'); await p.waitForTimeout(500); await F(p, 3);
    const s = await S(p);
    const note = await p.evaluate(() => document.getElementById('hNote')?.textContent);
    const blocker = await p.evaluate(() => document.getElementById('adBlocker').classList.contains('hidden'));
    await p.click('#hClose'); await F(p, 2);
    await holdFor(p, 'KeyD', 20);
    const s2 = await S(p);
    const sv = await saveOf(p);
    await p.ctx.close();
    return [s.modal === 'hint' && /unavailable/i.test(note) && blocker && !s.adBusy && s2.phase === 'running' && !(sv?.hints?.['2']), `after adError modal=${s.modal} note="${note}" spinner hidden=${blocker}, game resumes phase=${s2.phase}`];
  },
  async E9() { // AdBlock: ad buttons disabled with notice, Shards alternative still works; midgame skipped silently
    const p = await open('&adblock=1', { save: { v: 1, shards: 150, clearsSinceAd: 9 } });
    await p.evaluate(() => window.__eh.start(2)); await F(p, 3);
    await p.keyboard.press('KeyH'); await F(p, 2);
    const dis = await p.evaluate(() => document.getElementById('hAd').disabled);
    const note = await p.evaluate(() => document.getElementById('hNote')?.textContent);
    await p.click('#hShards'); await F(p, 2);
    await autoClear(p, 2);
    await p.click('#rNext'); await p.waitForTimeout(300); await F(p, 3);
    const s = await S(p); const c = await calls(p);
    await p.ctx.close();
    return [dis && /unavailable/i.test(note) && s.chamber === 3 && !c.includes('requestAd:midgame'), `ad button disabled=${dis} note="${note}" next chamber ${s.chamber} without midgame call`];
  },
  async E10() { // Basic Launch / ads disabled: requestAd errors -> flow continues
    const p = await open('&noads=1', { save: { v: 1, shards: 0, clearsSinceAd: 9 } });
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
  async E13() { // mobile: floating joystick + GADGET button (touch events)
    const p = await open('', { viewport: { width: 800, height: 450 }, touch: true, mobile: true });
    await p.tap('#bPlay'); await F(p, 3);
    const vis = { gadget: await rect(p, '#bGadget'), swap: await rect(p, '#bSwap'), zone: await rect(p, '#touchZone'), rewind: await rect(p, '#bRewind'), undo: await rect(p, '#bUndo'), pause: await rect(p, '#bPause') };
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
    const trig = await p.evaluate(() => window.__eh.game.ctx.rec.sim.triggers.length);
    await p.ctx.close();
    const W = 800, H = 450;
    const allIn = Object.entries(vis).every(([k, r]) => r && (k === 'swap' || r.vis !== false) && inside(r, W, H));
    return [allIn && s1.x > s0.x + 50 && trig === 1, `controls inside 800x450=${allIn} joystick moved x ${s0.x}->${s1.x} gadget triggers=${trig} gadget btn ${vis.gadget.w|0}px`];
  },
  async E14() { // responsive 16:9 sizes: no overlap / cut-off of HUD buttons, timeline, gadget panel, modals
    const sizes = [[821, 462], [907, 510], [1920, 1080], [800, 450]];
    const out = [];
    let ok = true;
    for (const [W, H] of sizes) {
      const p = await open('', { viewport: { width: W, height: H }, save: { v: 1, shards: 320, cleared: { 1: { stars: 3, bestLoops: 2, bestTicks: 300 }, 2: { stars: 2, bestLoops: 4, bestTicks: 300 } }, gadgets: { dash: { owned: true, lv: 2 }, shield: { owned: true, lv: 1 }, emp: { owned: false, lv: 1 }, lure: { owned: false, lv: 1 } } } });
      await p.screenshot({ path: `${SHOTS}/title_${W}x${H}.png` });
      const t = { play: await rect(p, '#bPlay'), ch: await rect(p, '#bChambers'), lab: await rect(p, '#bLab'), daily: await rect(p, '#bDaily') };
      await p.evaluate(() => { window.__eh.autopilot(true, 3); window.__eh.start(24); });
      await F(p, 900);
      await p.screenshot({ path: `${SHOTS}/gameplay_c24_${W}x${H}.png` });
      const h = {}; for (const id of ['bHint', 'bUndo', 'bRewind', 'bMute', 'bPause', 'gadgetPanel']) h[id] = await rect(p, '#' + id);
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
    await p.click('#rClaim1'); await F(p, 2);
    await p.click('#rReplay'); await F(p, 2);
    const s0 = await S(p);
    await F(p, 150);
    await p.screenshot({ path: `${SHOTS}/master_replay_c06.png` });
    const sim = await p.evaluate(() => { const r = window.__eh.game.replay; return r ? { i: r.i, n: r.inputs.length, res: r.sim.result } : null; });
    await framesUntil(p, () => window.__eh.state().modal === 'result', 900, 30);
    const s1 = await S(p);
    const replayClear = await p.evaluate(() => window.__eh.game.ctx.rec.clearInfo.ticks);
    await p.ctx.close();
    return [s0.screen === 'replay' && s1.modal === 'result' && sim && sim.i >= 150 && sim.i < 160, `screen=${s0.screen} replay tick ${sim?.i}/${sim?.n} -> back to result (${s1.modal}), final loop ${replayClear} ticks`];
  },
  async E16() { // Daily Seeded Vault: 3 stages, claim reward once, streak
    const p = await open('', { save: { v: 1, shards: 0 } });
    await click(p, '#bDaily');
    await p.screenshot({ path: `${SHOTS}/daily_vault.png` });
    await p.click('#dStart'); await p.waitForTimeout(100); await F(p, 3);
    const s0 = await S(p);
    const stages = [];
    for (let st = 1; st <= 3; st++) {
      await p.evaluate(() => window.__eh.autopilot(true, 3));
      const ok = await framesUntil(p, () => ['dstage', 'dresult'].includes(window.__eh.state().modal), 4000, 30);
      await p.evaluate(() => window.__eh.autopilot(false));
      stages.push(ok);
      if (st < 3) { await p.click('#dsNext'); await F(p, 3); }
    }
    await p.screenshot({ path: `${SHOTS}/daily_result.png` });
    await p.click('#drClaim1'); await F(p, 2);
    const sv = await saveOf(p);
    await p.ctx.close();
    return [s0.kind === 'daily' && stages.every(Boolean) && sv.daily.cleared && sv.daily.claimed && sv.shards === 60 && sv.daily.streak === 1, `stages=${stages} shards=${sv.shards} streak=${sv.daily.streak} date=${sv.daily.date}`];
  },
  async E17() { // gadget lab: unlock with Shards, upgrade, persists across reload; sector-1 clear unlocks the shield
    const p = await open('', { save: { v: 1, shards: 1000 } });
    await click(p, '#bLab');
    await p.click('#lu_emp'); await F(p, 2);
    await p.click('#lu_dash'); await F(p, 2);
    await p.screenshot({ path: `${SHOTS}/gadget_lab.png` });
    await p.reload(); await p.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine);
    const sv = await saveOf(p);
    // chamber 6 clear grants Prism Shield
    await autoClear(p, 6);
    const sv2 = await saveOf(p);
    await p.ctx.close();
    return [sv.shards === 600 && sv.gadgets.emp.owned && sv.gadgets.dash.lv === 2 && sv2.gadgets.shield.owned, `after unlock EMP(250)+dash Lv2(150): shards=${sv.shards} emp=${sv.gadgets.emp.owned} dash lv=${sv.gadgets.dash.lv}; shield after S1 clear=${sv2.gadgets.shield.owned}`];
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
  async E21() { // v1.2 onboarding: objective pill walks chamber 01 step by step, intro card fades, tips on new mechanics
    const p = await open();
    await click(p, '#bPlay');
    const O = () => p.evaluate(() => window.__eh.game.objective()?.text || '');
    const I = () => p.evaluate(() => window.__eh.game.intro());
    const steps = [];
    const intro0 = await I();
    steps.push(await O());
    await holdFor(p, 'KeyD', 20); steps.push(await O());
    await holdFor(p, 'KeyD', 60); await holdFor(p, 'KeyS', 48); steps.push(await O());
    const introGone = (await I()) === null;
    await p.keyboard.press('KeyR'); await F(p, 40); steps.push(await O());
    await p.screenshot({ path: `${SHOTS}/v12_c01_objective.png` });
    // tips: chamber 03 introduces lasers, chamber 06 has no new mechanic
    await p.evaluate(() => window.__eh.start(3)); await F(p, 2);
    const tip3 = (await I())?.tipHead || '';
    await p.screenshot({ path: `${SHOTS}/v12_c03_intro.png` });
    await p.evaluate(() => window.__eh.start(6)); await F(p, 2);
    const tip6 = (await I())?.tipHead;
    await p.ctx.close();
    const want = ['MOVE TO START — THE 8 s LOOP BEGINS', 'STEP ON THE PAD — IT OPENS THE DOOR', 'NOW PRESS REWIND [R]', 'YOUR ECHO HOLDS THE DOOR — GRAB THE VAULT'];
    const ok = JSON.stringify(steps) === JSON.stringify(want) && intro0?.a === 1 && /FIRST ECHO/.test(intro0.name) && introGone && /LASERS/.test(tip3) && tip6 === undefined;
    return [ok, `steps=${steps.join(' | ')} intro=${intro0?.name}/${intro0?.tipHead} gone=${introGone} tip3=${tip3} tip6=${tip6}`];
  },
  async E20() { // real CrazyGames SDK v3 script in 'local' environment (localhost), if reachable
    let p;
    try { p = await open('', { realSdk: true }); } catch (e) { return [true, 'skipped: ' + e.message]; }
    await F(p, 10);
    const env = await p.evaluate(() => window.__eh.sdk.env);
    // a rewarded ad through the real SDK (local environment shows its own demo ad or errors) must never hang
    await p.evaluate(() => window.__eh.start(2)); await F(p, 3);
    await p.keyboard.press('KeyH'); await F(p, 2);
    const canAd = await p.evaluate(() => !document.getElementById('hAd').disabled);
    if (canAd) { await p.click('#hAd'); await p.waitForFunction(() => !window.__eh.state().adBusy, null, { timeout: 30000 }).catch(() => { }); }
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
