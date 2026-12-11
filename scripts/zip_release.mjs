// Zips dist/ (index.html at the zip root, relative paths) into release/ for the CrazyGames HTML5 upload
// and checks the CrazyGames limits: initial download <= 20 MB, total <= 250 MB, <= 1,500 files.
import { execSync } from 'child_process';
import { mkdirSync, rmSync, statSync, readdirSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
if (!existsSync('dist/index.html')) { console.error('dist/index.html missing: run the build first'); process.exit(1); }
const html = readFileSync('dist/index.html', 'utf8');
const abs = [...html.matchAll(/(?:src|href)="(\/[^/][^"]*)"/g)].map(m => m[1]);
if (abs.length) { console.error('absolute asset paths in dist/index.html:', abs); process.exit(1); }
mkdirSync('release', { recursive: true });
const out = join('release', `echo-heist-web-v${pkg.version}.zip`);
rmSync(out, { force: true });
execSync(`cd dist && zip -X -r -9 -q ../${out} . -x '.*'`, { stdio: 'inherit' });
let total = 0, files = 0;
const walk = d => readdirSync(d, { withFileTypes: true }).forEach(e => { const p = join(d, e.name); if (e.isDirectory()) walk(p); else { total += statSync(p).size; files++; } });
walk('dist');
const zipKB = statSync(out).size / 1024;
const root = execSync(`unzip -Z1 ${out}`).toString().split('\n').filter(Boolean);
const ok = root.includes('index.html') && files <= 1500 && total <= 20 * 1024 * 1024;
console.log(`dist: ${files} files, ${(total / 1024).toFixed(1)} KB; zip: ${zipKB.toFixed(1)} KB -> ${out}`);
console.log(`index.html at zip root: ${root.includes('index.html')}; limits (<=20 MB initial, <=250 MB total, <=1500 files): ${ok ? 'OK' : 'FAIL'}`);
if (!ok) process.exit(1);
