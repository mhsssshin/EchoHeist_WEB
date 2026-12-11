// npm test — node-side proof that the game is solvable and deterministic.
//  1. every campaign chamber is cleared by its scripted solution within maxLoops (gadgets Lv.1 and Lv.4)
//  2. sample Daily Seeded Vaults: generated twice identically, every stage cleared by its bot solution
//  3. determinism: the same tick-indexed inputs give identical per-tick state at 30/60/144/165/240 Hz + jitter
//  4. an echo recorded at 144 Hz replays identically at 60/144/165 Hz
//  5. mechanics checks (pads, lasers/shield, EMP, FOV, sync terminals, bridge, relay, undo, overclock, door safety)
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'fs';
mkdirSync('tests/.cache', { recursive: true });
await build({ entryPoints: ['tests/sim_entry.ts'], bundle: true, format: 'esm', platform: 'node', outfile: 'tests/.cache/sim.mjs', logLevel: 'error' });
const m = await import('./.cache/sim.mjs?' + Date.now());
const report = { date: new Date().toISOString(), solver: [], daily: [], determinism: [], echoReplay: [], mechanics: [] };
let fail = 0;
const t0 = Date.now();

console.log('── 1. chamber solver (scripted solutions through the real simulation)');
console.log('id  name                 sector loops/max par  Lv1 ticks   Lv4');
for (const c of m.CHAMBERS) {
  const a = m.solveChamber(c.id, false), b = m.solveChamber(c.id, true);
  const pass = a.ok && b.ok && a.loops <= c.maxLoops && a.loops === c.parLoops;
  if (!pass) fail++;
  report.solver.push({ id: c.id, name: c.name, sector: c.sector, maxLoops: c.maxLoops, par: c.parLoops, loopsLv1: a.loops, ticksLv1: a.ticks, okLv1: a.ok, okLv4: b.ok, loopsLv4: b.loops, log: [...a.log, ...b.log] });
  console.log(`${String(c.id).padStart(2)}  ${c.name.padEnd(20)} S${c.sector}     ${a.loops}/${c.maxLoops}       ${c.parLoops}    ${a.ok ? 'OK' : 'FAIL'} ${String(a.ticks).padStart(4)}   ${b.ok ? 'OK' : 'FAIL'} ${pass ? '' : ' <-- ' + [...a.log, ...b.log].join(' | ')}`);
}

console.log('── 2. daily seeded vaults');
const N = Number(process.env.DAILY_DAYS || 21);
let dOk = 0;
for (let d = 0; d < N; d++) {
  const date = new Date(2026, 11, 12 + d);
  const seed = m.dateSeed(date);
  const st = m.generateDaily(seed);
  const again = m.generateDaily(seed);
  const same = st.every((s, i) => s.src.map.join('') === again[i].src.map.join(''));
  const runs = st.map(s => m.runSolution(s.level, s.src.solution, { dash: 1, shield: 1, emp: 1, lure: 1 }, s.level.gadgets));
  const pass = same && runs.every(r => r.ok);
  if (pass) dOk++; else fail++;
  const mods = st.map(s => (s.level.lasers.length ? 'L' : '') + (s.level.drones.length ? 'D' : '') + (s.level.bridges.length ? 'B' : '') + (s.level.terminals.length ? 'T' : '') || 'core');
  report.daily.push({ seed, stages: mods, loops: runs.map(r => r.loops), ticks: runs.map(r => r.ticks), ok: pass });
}
console.log(`${dOk}/${N} days OK (3 stages each, deterministic generation, bot-cleared)`);

console.log('── 3. determinism across render frame rates');
const rates = { '30Hz': () => 1 / 30, '60Hz': () => 1 / 60, '144Hz': () => 1 / 144, '165Hz': () => 1 / 165, '240Hz': () => 1 / 240 };
for (const id of [1, 6, 9, 12, 16, 18, 20, 23, 24]) {
  const logs = m.inputLog(id);
  const base = m.playAtFrameRate(id, logs, rates['60Hz']);
  const row = { id, ticks: base.hashes.length, phase60: base.phase, rates: {} };
  let all = base.phase === 'clear';
  const variants = { ...rates, 'jitter 50-200Hz': m.jitter(id, 1 / 100, 1 / 60) };
  for (const [name, fn] of Object.entries(variants)) {
    const r = m.playAtFrameRate(id, logs, fn);
    const same = r.hashes.length === base.hashes.length && r.hashes.every((h, i) => h === base.hashes[i]) && r.echoSig.join('#') === base.echoSig.join('#');
    row.rates[name] = { frames: r.frames, identical: same, phase: r.phase };
    if (!same) all = false;
  }
  if (!all) fail++;
  report.determinism.push(row);
  console.log(`chamber ${String(id).padStart(2)}: ${base.hashes.length} ticks, ${Object.entries(row.rates).map(([k, v]) => `${k}:${v.identical ? '=' : 'DIFF'}(${v.frames}f)`).join(' ')} ${all ? 'OK' : 'FAIL'}`);
}

console.log('── 4. echo recorded at 144 Hz replays identically at 60/144/165 Hz');
for (const id of [1, 7, 13]) {
  const script = id === 7
    ? [{ key: [-1, 0], sec: 0.5 }, { key: [0, 1], sec: 0.55 }, { key: [-1, 0], sec: 0.02 }, { key: [0, 0], sec: 0.05, gadget: true }, { key: [0, 1], sec: 0.6 }]
    : [{ key: [1, 0], sec: 1.1 }, { key: [0, 1], sec: 0.9 }, { key: [1, 1], sec: 0.4, gadget: true }, { key: [0, 0], sec: 0.3 }];
  const recd = m.recordWithKeys(id, 144, script);
  const res = [60, 144, 165].map(hz => m.replayEchoes(id, [recd], hz));
  const exact = res[0].bodies.every((b, i) => { const s = recd.samples[Math.min(i, recd.samples.length - 1)]; return b === `${s.x},${s.y}`; });
  const same = res.every(r => r.hashes.length === res[0].hashes.length && r.hashes.every((h, i) => h === res[0].hashes[i]));
  if (!(same && exact)) fail++;
  report.echoReplay.push({ id, samples: recd.samples.length, ticksCompared: res[0].hashes.length, identicalAcrossRates: same, matchesRecording: exact });
  console.log(`chamber ${id}: echo of ${recd.samples.length} samples, ${res[0].hashes.length} ticks compared, 60=144=165Hz: ${same}, positions == recording: ${exact}`);
}

console.log('── 5. mechanics checks');
for (const [name, pass, detail] of m.mechanicsChecks()) { if (!pass) fail++; report.mechanics.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (${detail})`); }

report.failures = fail; report.ms = Date.now() - t0;
writeFileSync('tests/sim-report.json', JSON.stringify(report, null, 1));
console.log(`\n${fail === 0 ? 'ALL PASSED' : fail + ' FAILURES'} in ${report.ms} ms -> tests/sim-report.json`);
process.exit(fail ? 1 : 0);
