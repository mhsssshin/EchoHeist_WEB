// Zips dist/ (index.html at the zip root, relative paths) into release/ for the CrazyGames HTML5 upload
// and checks the CrazyGames limits: initial download <= 20 MB, total <= 250 MB, <= 1,500 files.
// Pure Node (no zip CLI), so it runs the same on Windows, macOS and Linux.
import { mkdirSync, rmSync, statSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { join, relative, sep } from 'path';
import { deflateRawSync } from 'zlib';

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** deterministic zip of dir (entries sorted, fixed 1980-01-01 timestamp, dotfiles skipped); returns entry names */
function zipDir(dir, out) {
  const list = []; const walkF = d => readdirSync(d, { withFileTypes: true }).forEach(e => { if (e.name.startsWith('.')) return; const p = join(d, e.name); if (e.isDirectory()) walkF(p); else list.push(p); });
  walkF(dir); list.sort();
  const parts = [], cds = []; let off = 0;
  const names = list.map((f) => {
    const name = relative(dir, f).split(sep).join('/'), data = readFileSync(f), crc = crc32(data);
    const def = deflateRawSync(data, { level: 9 }), useDef = def.length < data.length, body = useDef ? def : data, nb = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(useDef ? 8 : 0, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(33, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(useDef ? 8 : 0, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(33, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nb, body); cds.push(c, nb); off += 30 + nb.length + body.length; return name;
  });
  const cd = Buffer.concat(cds), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(names.length, 8); e.writeUInt16LE(names.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  writeFileSync(out, Buffer.concat([...parts, cd, e]));
  return names;
}
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
if (!existsSync('dist/index.html')) { console.error('dist/index.html missing: run the build first'); process.exit(1); }
const html = readFileSync('dist/index.html', 'utf8');
const abs = [...html.matchAll(/(?:src|href)="(\/[^/][^"]*)"/g)].map(m => m[1]);
if (abs.length) { console.error('absolute asset paths in dist/index.html:', abs); process.exit(1); }
mkdirSync('release', { recursive: true });
const out = join('release', `echo-heist-web-v${pkg.version}.zip`);
rmSync(out, { force: true });
const root = zipDir('dist', out);
let total = 0, files = 0;
const walk = d => readdirSync(d, { withFileTypes: true }).forEach(e => { const p = join(d, e.name); if (e.isDirectory()) walk(p); else { total += statSync(p).size; files++; } });
walk('dist');
const zipKB = statSync(out).size / 1024;
const ok = root.includes('index.html') && files <= 1500 && total <= 20 * 1024 * 1024;
console.log(`dist: ${files} files, ${(total / 1024).toFixed(1)} KB; zip: ${zipKB.toFixed(1)} KB -> ${out}`);
console.log(`index.html at zip root: ${root.includes('index.html')}; limits (<=20 MB initial, <=250 MB total, <=1500 files): ${ok ? 'OK' : 'FAIL'}`);
if (!ok) process.exit(1);
