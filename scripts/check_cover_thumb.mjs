// Square cover at thumbnail size (IMPROVEMENTS P1 "250px contrast"): downsizes store_assets/cover_square_800x800.png to
// 250×250 in Chromium and measures (relative luminance, WCAG contrast ratio of the 95th vs 5th percentile in a box):
//   title box ≥ 7:1, each crew figure box ≥ 7:1, the core burst is the brightest region, the whole thumbnail is at
//   least one exposure step (×1.4 mean luminance) brighter than the v2.0 cover (git show d832e8a:...).
// node scripts/check_cover_thumb.mjs [png]  → prints the numbers, writes tests/.cache/cover_thumb_250.png, exit 1 on fail.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { execFileSync } from 'child_process';

const file = process.argv[2] || 'store_assets/cover_square_800x800.png';
const NEW = readFileSync(file).toString('base64');
let OLD = null; try { OLD = execFileSync('git', ['show', 'd832e8a:store_assets/cover_square_800x800.png'], { maxBuffer: 1 << 26 }).toString('base64'); } catch { /* no history */ }
// boxes in thumbnail fractions (layout of scripts/cover_entry.ts squarePoster)
const BOXES = { title: [0.06, 0.08, 0.94, 0.22], you: [0.15, 0.71, 0.35, 0.91], echoBlue: [0.12, 0.37, 0.30, 0.55], echoRed: [0.70, 0.40, 0.88, 0.58], burst: [0.42, 0.52, 0.58, 0.68] };
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const p = await b.newPage();
const measure = (png, boxes) => p.evaluate(async ([png, boxes]) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
  const c = document.createElement('canvas'); c.width = c.height = 250; const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, 250, 250);
  const d = g.getImageData(0, 0, 250, 250).data;
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = (i) => 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += L(i);
  const out = { mean: sum / (250 * 250), boxes: {}, png: c.toDataURL('image/png') };
  for (const [k, [x0, y0, x1, y1]] of Object.entries(boxes || {})) {
    const v = [];
    for (let y = Math.round(y0 * 250); y < Math.round(y1 * 250); y++) for (let x = Math.round(x0 * 250); x < Math.round(x1 * 250); x++) v.push(L((y * 250 + x) * 4));
    v.sort((a, b) => a - b); const lo = v[Math.floor(v.length * 0.05)], hi = v[Math.floor(v.length * 0.95)];
    out.boxes[k] = { ratio: (hi + 0.05) / (lo + 0.05), mean: v.reduce((a, b) => a + b, 0) / v.length };
  }
  return out;
}, [png, boxes]);
const n = await measure(NEW, BOXES), o = OLD ? await measure(OLD, null) : null;
await b.close();
mkdirSync('tests/.cache', { recursive: true });
writeFileSync('tests/.cache/cover_thumb_250.png', Buffer.from(n.png.split(',')[1], 'base64'));
const fails = [];
const lines = [`mean luminance ${n.mean.toFixed(3)}${o ? ` (v2.0 cover ${o.mean.toFixed(3)}, ×${(n.mean / o.mean).toFixed(2)})` : ''}`];
for (const [k, r] of Object.entries(n.boxes)) {
  lines.push(`${k.padEnd(8)} contrast ${r.ratio.toFixed(1)}:1, mean ${r.mean.toFixed(3)}`);
  if (k !== 'burst' && r.ratio < 7) fails.push(`${k} contrast ${r.ratio.toFixed(1)} < 7`);
}
const brightest = Object.entries(n.boxes).sort((a, b) => b[1].mean - a[1].mean)[0][0];
if (brightest !== 'burst') fails.push(`brightest box is ${brightest}, not the core burst`);
if (o && n.mean < o.mean * 1.4) fails.push(`thumbnail not one step brighter (×${(n.mean / o.mean).toFixed(2)} < ×1.4)`);
console.log(lines.join('\n'));
if (fails.length) { console.error('FAILED: ' + fails.join('; ')); process.exit(1); }
console.log('ALL PASSED (250 px thumbnail → tests/.cache/cover_thumb_250.png)');
