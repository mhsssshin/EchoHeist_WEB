// Suggests core HP per vault: between the crew damage of (par-1) loops and par loops (AutoPilot).
// node scripts/tune_vaults.mjs [ids] [--write]   (--write stores the suggested core HP in chambers.ts)
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
const WRITE = process.argv.includes('--write');
let src = readFileSync('src/game/data/chambers.ts', 'utf8');
mkdirSync('tests/.cache', { recursive: true });
await build({ entryPoints: ['scripts/tune_entry.ts'], bundle: true, format: 'esm', platform: 'node', outfile: 'tests/.cache/tune.mjs', logLevel: 'error' });
const m = await import('./../tests/.cache/tune.mjs?' + Date.now());
const ids = process.argv[2] && process.argv[2] !== '--write' ? process.argv[2].split(',').map(Number) : m.CHAMBERS.map(c => c.id);
for (const id of ids) {
  const lv = m.CHAMBERS.find(c => c.id === id);
  const t0 = Date.now();
  const D = m.crewDamage(lv, m.BASE_LEVELS, lv.parLoops + 1).map(v => Math.round(v));
  const lo = D[lv.parLoops - 2] ?? 0, hi = D[lv.parLoops - 1];
  const sug = Math.round(lo + (hi - lo) * 0.55);
  if (WRITE) src = src.replace(new RegExp(`(id: ${id}, sector: \\d, name: '[^']+', par: \\d, coreHp: )\\d+`), `$1${sug}`);
  const r = m.runBot({ ...lv, coreHp: WRITE ? sug : lv.coreHp }, m.BASE_LEVELS);
  console.log(`${String(id).padStart(2)} ${lv.name.padEnd(14)} par ${lv.parLoops} dmg/loop ${D.join(',').padEnd(26)} hp ${lv.coreHp} -> suggest ${sug}  bot: ${r.ok ? 'clear in ' + r.loops : 'FAIL'} ${r.log.join(' ')} (${Date.now() - t0}ms)`);
}
if (WRITE) { writeFileSync('src/game/data/chambers.ts', src); console.log('written'); }
