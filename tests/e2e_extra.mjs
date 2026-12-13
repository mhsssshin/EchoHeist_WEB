// Extra browser E2E cases (v1.1): every chamber + daily vault solved end-to-end, render cost,
// input spam / pause-during-rewind, viewport resizes, corrupted save, language, mobile touch.
// CHROME=<path to chrome.exe> node tests/e2e_extra.mjs   (ONLY=X1,X3 to run a subset)
import { chromium } from 'playwright';
import { serve } from './serve.mjs';

const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const PORT = 4900 + Math.floor(Math.random() * 90);
const srv = await serve('dist', PORT);
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const KEY = 'echo_heist_save_v2';

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 720 }, hasTouch: !!opts.touch, isMobile: !!opts.mobile, locale: opts.locale || 'en-US', deviceScaleFactor: opts.dpr || 1 });
  await ctx.route('https://sdk.crazygames.com/**', r => r.abort());
  if (opts.rawSave !== undefined) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('x')) { localStorage.setItem(k, s); sessionStorage.setItem('x', '1'); } }, [KEY, opts.rawSave]);
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errs.push(m.text()); });
  await p.goto(`http://localhost:${PORT}/index.html?test=1&manual=1&nosdk=1&adfast=1`);
  await p.waitForFunction(() => window.__eh && window.__eh.game && window.__eh.game.engine, null, { timeout: 20000 });
  p.ctx = ctx;
  return p;
}
const F = (p, n, every = n) => p.evaluate(([n, e]) => window.__eh.frames(n, 1 / 60, e), [n, every]);
const S = (p) => p.evaluate(() => window.__eh.state());
async function until(p, pred, max = 6000, step = 30) { for (let i = 0; i < max; i += step) { await F(p, step); if (await p.evaluate(pred)) return true; } return false; }

const tests = {
  async X1() { // all 24 campaign vaults clear through the real game loop + renderer, no errors
    const p = await open();
    const bad = [];
    for (let id = 1; id <= 24; id++) {
      await p.evaluate((id) => { window.__eh.game.closeModal?.(); window.__eh.autopilot(true, 2); window.__eh.start(id); }, id);
      const ok = await until(p, () => window.__eh.state().modal === 'result', 8000, 40);
      if (!ok) bad.push(id + ':' + JSON.stringify(await S(p)));
      await p.evaluate(() => window.__eh.autopilot(false));
    }
    await p.ctx.close();
    return [bad.length === 0 && p.errs.length === 0, `failed=${bad.join(' | ') || 'none'} errors=${p.errs.slice(0, 3).join(' / ')}`];
  },
  async X2() { // daily vault 3 stages
    const p = await open();
    const bad = [];
    for (let st = 1; st <= 3; st++) {
      await p.evaluate((st) => { window.__eh.autopilot(true, 2); window.__eh.daily(st); }, st);
      const ok = await until(p, () => ['dstage', 'dresult'].includes(window.__eh.state().modal), 8000, 40);
      if (!ok) bad.push(st + ':' + JSON.stringify(await S(p)));
    }
    await p.ctx.close();
    return [bad.length === 0 && p.errs.length === 0, `failed=${bad.join(' | ') || 'none'} errors=${p.errs.slice(0, 3).join(' / ')}`];
  },
  async X3() { // render cost at 1920x1080 (dpr 1) for the heaviest chambers
    const p = await open({ viewport: { width: 1920, height: 1080 } });
    const out = [];
    for (const id of [12, 18, 24]) {
      await p.evaluate((id) => { window.__eh.autopilot(true, 2); window.__eh.start(id); }, id);
      await F(p, 200, 200);
      const ms = await p.evaluate(() => { const t0 = performance.now(); window.__eh.frames(60, 1 / 60, 1); return (performance.now() - t0) / 60; });
      out.push(`c${id}=${ms.toFixed(2)}ms`);
      await p.evaluate(() => window.__eh.autopilot(false));
    }
    await p.ctx.close();
    const worst = Math.max(...out.map(s => parseFloat(s.split('=')[1])));
    return [worst < 12 && p.errs.length === 0, out.join(' ') + ` errors=${p.errs.length}`];
  },
  async X4() { // input spam: R/Z/P/M/Space/Q mashed in every phase must not break state
    const p = await open();
    await p.click('#bPlay'); await F(p, 3);
    const keys = ['KeyR', 'KeyZ', 'Space', 'KeyQ', 'KeyD', 'KeyW', 'KeyR', 'KeyP', 'Escape', 'KeyM', 'KeyM', 'KeyE', 'Backspace', 'KeyH', 'Escape'];
    for (let round = 0; round < 12; round++) {
      for (const k of keys) { await p.keyboard.press(k); await F(p, 1 + (round % 3)); }
      const s = await S(p);
      if (s.modal) { await p.keyboard.press('Escape'); await F(p, 3); }
      const s2 = await S(p);
      if (s2.modal === 'pause') { await p.evaluate(() => window.__eh.game.closeModal?.()); }
    }
    await p.evaluate(() => window.__eh.game.closeModal?.()); await F(p, 3);
    const s = await S(p);
    // after the mash the chamber must still be playable: move and see x change
    const x0 = s.x; await p.keyboard.down('KeyD'); await F(p, 30); await p.keyboard.up('KeyD');
    const s3 = await S(p);
    await p.ctx.close();
    return [p.errs.length === 0 && s3.screen === 'play' && s3.loop >= 1 && (s3.phase === 'running' || s3.phase === 'ready' || s3.phase === 'down') && (s3.x !== x0 || s3.phase !== 'running'), `state=${JSON.stringify(s3)} errors=${p.errs.slice(0, 3)}`];
  },
  async X5() { // pause / title during rewind animation and during down fx
    const p = await open();
    await p.click('#bPlay'); await F(p, 3);
    await p.keyboard.down('KeyD'); await F(p, 30); await p.keyboard.up('KeyD');
    await p.keyboard.press('KeyR'); await F(p, 4);
    await p.keyboard.press('KeyP'); await F(p, 30);
    const sp = await S(p);
    await p.evaluate(() => window.__eh.game.toTitle()); await F(p, 30);
    const st = await S(p);
    await p.click('#bPlay'); await F(p, 60);
    const s2 = await S(p);
    await p.ctx.close();
    return [p.errs.length === 0 && st.screen === 'title' && s2.screen === 'play' && s2.echoes === 0, `paused=${sp.modal} title=${st.screen} replay=${JSON.stringify(s2)} errors=${p.errs.slice(0, 3)}`];
  },
  async X6() { // viewport resizes mid-play: no errors, canvas tracks the stage
    const p = await open();
    await p.click('#bPlay'); await F(p, 10);
    const sizes = [[800, 450], [1920, 1080], [600, 900], [1366, 768], [821, 462]];
    const out = [];
    for (const [w, h] of sizes) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(150); await F(p, 5);
      const r = await p.evaluate(() => { const c = document.getElementById('cv'); const b = c.getBoundingClientRect(); return { cw: c.width, bw: Math.round(b.width), bh: Math.round(b.height) }; });
      out.push(`${w}x${h}:${r.bw}x${r.bh}/${r.cw}`);
      if (r.bw > w + 1 || r.bh > h + 1 || r.cw < 100) out.push('BAD');
    }
    await p.ctx.close();
    return [!out.includes('BAD') && p.errs.length === 0, out.join(' ') + ` errors=${p.errs.length}`];
  },
  async X7() { // corrupted / foreign save data must not brick the game
    const cases = ['{not json', '"string"', '{"v":2,"cleared":null,"upgrades":5,"shards":"x"}', '{"v":2,"upgrades":{"power":99,"rate":-3}}', '[]', '{"v":99}'];
    const out = [];
    for (const raw of cases) {
      const p = await open({ rawSave: raw });
      await F(p, 10);
      let ok = (await S(p)).screen === 'title';
      try { await p.click('#bPlay', { timeout: 2000 }); await F(p, 10); ok = ok && (await S(p)).screen === 'play'; } catch { ok = false; }
      try { await p.evaluate(() => window.__eh.game.toTitle()); await F(p, 3); await p.click('#bChambers', { timeout: 2000 }); await F(p, 3); await p.click('#bLab', { timeout: 2000 }).catch(() => { }); } catch { /* */ }
      out.push(`${raw.slice(0, 14)}=>${ok && p.errs.length === 0 ? 'ok' : 'FAIL ' + p.errs.slice(0, 2).join('/')}`);
      await p.ctx.close();
    }
    return [out.every(s => s.endsWith('ok')), out.join(' | ')];
  },
  async X8() { // korean locale: modals have no horizontal overflow, new labels translated
    const p = await open({ locale: 'ko-KR' });
    const out = [];
    for (const btn of ['#bChambers', '#bLab', '#bDaily']) {
      await p.click(btn); await F(p, 3);
      const ov = await p.evaluate(() => { const s = document.querySelector('.sheet'); if (!s) return 'nosheet'; const bad = [...s.querySelectorAll('button,div,span')].filter(e => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible').length; return s.scrollWidth > s.clientWidth + 2 ? 'sheet-overflow' : bad ? `clipped:${bad}` : 'ok'; });
      out.push(btn + '=' + ov);
      await p.evaluate(() => window.__eh.game.closeModal?.() ?? window.__eh.game.toTitle()); await F(p, 3);
    }
    await p.ctx.close();
    return [out.every(s => s.endsWith('ok')) && p.errs.length === 0, out.join(' ')];
  },
  async X9() { // mobile touch flow: joystick + dash + rewind + pause buttons
    const p = await open({ viewport: { width: 844, height: 390 }, touch: true, mobile: true });
    await p.tap('#bPlay'); await F(p, 5);
    const s0 = await S(p);
    const tz = await p.evaluate(() => { const r = document.getElementById('touchZone').getBoundingClientRect(); return { x: r.x + r.width * 0.3, y: r.y + r.height * 0.5 }; });
    const cdp = await p.ctx.newCDPSession(p);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tz.x, y: tz.y }] });
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: tz.x + i * 10, y: tz.y }] }); await F(p, 4); }
    await F(p, 20);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const s1 = await S(p);
    const rwVis = await p.evaluate(() => { const r = document.getElementById('bRewind').getBoundingClientRect(); return r.width > 0 && getComputedStyle(document.getElementById('hudBtns')).display !== 'none'; });
    await p.tap('#bRewind'); await F(p, 120);
    const s2 = await S(p);
    await p.ctx.close();
    return [p.errs.length === 0 && s1.x > s0.x + 20 && rwVis && s2.echoes === 1, `x ${s0.x}->${s1.x} rewindVisible=${rwVis} after rewind echoes=${s2.echoes} loop=${s2.loop} errors=${p.errs.slice(0, 2)}`];
  },
  async X10() { // touch: joystick drag, then pause button, then a modal button — every tap must land once
    const p = await open({ viewport: { width: 844, height: 390 }, touch: true, mobile: true });
    await p.tap('#bPlay'); await F(p, 5);
    const tz = await p.evaluate(() => { const r = document.getElementById('touchZone').getBoundingClientRect(); return { x: r.x + r.width * 0.3, y: r.y + r.height * 0.5 }; });
    const cdp = await p.ctx.newCDPSession(p);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tz.x, y: tz.y }] });
    for (let i = 1; i <= 4; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: tz.x + i * 10, y: tz.y }] }); await F(p, 3); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await F(p, 3);
    await p.tap('#bPause'); await F(p, 3);
    const m1 = (await S(p)).modal;
    const firstBtn = await p.evaluate(() => document.querySelector('#sheet button.primary, #sheet button')?.id);
    await p.tap('#' + firstBtn); await F(p, 3);
    const m2 = await S(p);
    await p.ctx.close();
    return [p.errs.length === 0 && m1 === 'pause' && m2.modal === '' && m2.screen === 'play', `afterPauseTap=${m1} tapped #${firstBtn} -> modal='${m2.modal}' screen=${m2.screen}`];
  },
  async X11() { // keyboard only: clear chamber 1, Enter on the focused result button advances
    const p = await open();
    await p.evaluate(() => { window.__eh.autopilot(true, 2); window.__eh.start(1); });
    await until(p, () => window.__eh.state().modal === 'result', 6000, 30);
    await p.evaluate(() => window.__eh.autopilot(false));
    await F(p, 120);
    const focused = await p.evaluate(() => document.activeElement?.id);
    await p.keyboard.press('Enter'); await F(p, 20);
    const s = await S(p);
    await p.ctx.close();
    return [p.errs.length === 0 && s.modal !== 'result', `focused=#${focused} -> modal='${s.modal}' screen=${s.screen} chamber=${s.chamber}`];
  },
};

let fails = 0;
for (const [name, fn] of Object.entries(tests)) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  const t0 = Date.now();
  let r;
  try { r = await fn(); } catch (e) { r = [false, 'EXCEPTION ' + (e.stack || e.message).split('\n').slice(0, 3).join(' ')]; }
  if (!r[0]) fails++;
  console.log(`${r[0] ? 'PASS' : 'FAIL'} ${name} (${Date.now() - t0}ms) ${r[1]}`);
}
await browser.close(); srv.close();
process.exit(fails ? 1 : 0);
