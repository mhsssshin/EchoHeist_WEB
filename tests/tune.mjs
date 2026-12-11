// node tests/tune.mjs <file.mjs exporting default (m) => {src, build, grid}>
import { build } from 'esbuild';
await build({ entryPoints: ['tests/sim_entry.ts'], bundle: true, format: 'esm', platform: 'node', outfile: 'tests/.cache/sim.mjs', logLevel: 'error' });
const m = await import('./.cache/sim.mjs?' + Date.now());
const spec = (await import(process.cwd() + '/' + process.argv[2] + '?' + Date.now())).default(m);
const t0 = Date.now();
const r = m.tune(spec.src, spec.build, spec.grid, spec.max || 5);
console.log(JSON.stringify(r), (Date.now() - t0) + 'ms');
