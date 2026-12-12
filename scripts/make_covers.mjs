// Renders the CrazyGames store covers into store_assets/ from a real in-game moment (node scripts/make_covers.mjs).
// Also: node scripts/make_covers.mjs <w> <h> <out.png>  (used for the preview videos' opening frame)
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync, copyFileSync } from 'fs';
import { serve } from '../tests/serve.mjs';
mkdirSync('store_assets', { recursive: true }); mkdirSync('tests/.cache/cover', { recursive: true });
await build({ entryPoints: ['scripts/cover_entry.ts'], bundle: true, format: 'iife', outdir: 'tests/.cache/cover', loader: { '.woff2': 'file' }, assetNames: '[name]', logLevel: 'error' });
writeFileSync('tests/.cache/cover/index.html', '<html><body style="margin:0;background:#000"><canvas id="c"></canvas><script src="cover_entry.js"></script></body></html>');
const srv = await serve('tests/.cache/cover', 4399);
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const args = process.argv.slice(2);
const sizes = args.length >= 3 ? [[args[2], +args[0], +args[1]]] : [
  ['store_assets/cover_landscape_1920x1080.png', 1920, 1080],
  ['store_assets/cover_portrait_800x1200.png', 800, 1200],
  ['store_assets/cover_square_800x800.png', 800, 800],
];
for (const [out, w, h] of sizes) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto(`http://localhost:4399/index.html?w=${w}&h=${h}${process.env.Q || ''}`);
  await p.waitForFunction(() => window.done === true, null, { timeout: 30000 });
  await p.locator('#c').screenshot({ path: out });
  console.log('cover', out);
  await p.close();
}
await b.close(); srv.close();
