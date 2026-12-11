// node tests/trace.mjs <spec.mjs> p1,p2,...  — trace one parameter set of a tuning spec
import { build } from 'esbuild';
await build({ entryPoints: ['tests/sim_entry.ts'], bundle: true, format: 'esm', platform: 'node', outfile: 'tests/.cache/sim.mjs', logLevel: 'error' });
const m = await import('./.cache/sim.mjs?' + Date.now());
const spec = (await import(process.cwd() + '/' + process.argv[2] + '?' + Date.now())).default(m);
const p = process.argv[3].split(',').map(Number);
console.log(m.traceSrc(spec.src, spec.build(p), Number(process.env.EVERY || 10)));
