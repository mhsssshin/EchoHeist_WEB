// Shared helpers for scripts/make_store_assets.mjs: static server for dist/, Chrome launch,
// store_tool.js injection, cover PNG + MP4 preview writers, video sanity check.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = join(ROOT, 'store_assets');
mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain' };

export function serveDist(port = 0) {
  const dist = join(ROOT, 'dist');
  const srv = createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = join(dist, p);
    if (!f.startsWith(dist) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(readFileSync(f));
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r({ srv, port: srv.address().port })));
}

export async function launch() {
  const executablePath = process.env.CHROME || undefined;
  return chromium.launch({ executablePath, args: ['--lang=en-US', '--autoplay-policy=no-user-gesture-required'] });
}

export async function openGame(browser, url, viewport, initSave) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'en-US' });
  await ctx.route('https://sdk.crazygames.com/**', (r) => r.abort());
  if (initSave) await ctx.addInitScript(initSave);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  pageerror', e.message));
  await page.goto(url);
  return page;
}

export async function injectTool(page, opt) {
  await page.addScriptTag({ path: join(ROOT, 'node_modules', 'mp4-muxer', 'build', 'mp4-muxer.js') });
  await page.addScriptTag({ path: join(ROOT, 'scripts', 'store_tool.js') });
  await page.evaluate((o) => window.__store.init(o), opt);
  if (opt.fontLoad) await page.evaluate(async (f) => { try { await document.fonts.load(f); } catch { /* */ } }, opt.fontLoad);
}

export async function saveCover(page, name, W, H, focus = {}) {
  const url = await page.evaluate(([W, H, f]) => window.__store.cover(W, H, f), [W, H, focus]);
  writeFileSync(join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
  console.log('  cover', name);
}

/** intro frame of the video = an already generated cover PNG from store_assets/ */
export async function useIntro(page, W, H, coverName) {
  const f = join(OUT, coverName);
  if (!existsSync(f)) return false;
  return page.evaluate(([W, H, u]) => window.__store.setIntro(W, H, u), [W, H, 'data:image/png;base64,' + readFileSync(f).toString('base64')]);
}

export async function startVideo(page, W, H) {
  const mime = await page.evaluate(([W, H]) => window.__store.start({ W, H }), [W, H]);
  console.log('  recording', W + 'x' + H, mime);
}

export async function stopVideo(page, name) {
  await page.evaluate(() => window.__store.outro());
  await page.waitForTimeout(900);
  const r = await page.evaluate(() => window.__store.stop());
  const file = join(OUT, name);
  writeFileSync(file, Buffer.from(r.b64, 'base64'));
  console.log('  video', name, (statSync(file).size / 1048576).toFixed(1) + ' MB', r.frames, 'frames,', r.dups, 'duplicated');
  return file;
}

/** Load the mp4 back into Chrome and report duration / size / playability. */
export async function probeVideo(browser, file) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const b64 = readFileSync(file).toString('base64');
  await page.setContent('<video id=v muted></video>');
  const info = await page.evaluate(async (b64) => {
    const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const v = document.getElementById('v');
    v.src = URL.createObjectURL(new Blob([u], { type: 'video/mp4' }));
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('cannot decode')); });
    if (!isFinite(v.duration)) { v.currentTime = 1e9; await new Promise((r) => { v.ontimeupdate = r; }); }
    return { duration: +v.duration.toFixed(2), w: v.videoWidth, h: v.videoHeight };
  }, b64);
  await ctx.close();
  return info;
}

export const sleep = (page, ms) => page.waitForTimeout(ms);
