// Dev helper: node tests/dev.mjs <chamberId> [--trace] — runs the scripted solution and prints the outcome.
import { build } from 'esbuild';
await build({ entryPoints: ['tests/sim_entry.ts'], bundle: true, format: 'esm', platform: 'node', outfile: 'tests/.cache/sim.mjs', logLevel: 'error' });
const m = await import('./.cache/sim.mjs?' + Date.now());
const ids = process.argv.slice(2).filter(a => !a.startsWith('--')).map(Number);
for (const id of ids.length ? ids : m.CHAMBERS.map(c => c.id)) {
  const r = m.solveChamber(id, process.argv.includes('--max'));
  console.log(`#${id} ${r.name}: ${r.ok ? 'OK' : 'FAIL'} loops ${r.loops}/${r.maxLoops} (par ${r.par}) t=${r.ticks} ${r.log.join(' | ')}`);
  if (process.argv.includes('--trace')) console.log(m.traceChamber(id, Number(process.env.EVERY || 10)));
}
