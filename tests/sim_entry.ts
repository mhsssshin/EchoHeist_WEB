// Node-side entry for the simulation tests (bundled with esbuild, no DOM).
import { CHAMBERS, getLevel } from '../src/game/data/chambers';
import { runSolution } from '../src/game/Bot';
import { BASE_LEVELS } from '../src/game/data/gadgets';
import type { GadgetLevels } from '../src/game/types';
export { CHAMBERS };
export * from '../src/game/Simulation';
export * from '../src/game/EchoRecorder';
export * from '../src/game/Bot';
export * from '../src/game/DailyGenerator';
export { getLevel };
const MAXED: GadgetLevels = { dash: 4, shield: 4, emp: 4, lure: 4 };
export function solveChamber(id: number, maxed = false) {
  const lv = getLevel(id);
  const r = runSolution(lv, lv.solution!, maxed ? MAXED : BASE_LEVELS, lv.gadgets);
  const s = r.rec.sim;
  return { name: lv.name, ok: r.ok, loops: r.loops, maxLoops: lv.maxLoops, par: lv.parLoops, ticks: r.ticks, log: r.log, trace: `player ${s.x.toFixed(1)},${s.y.toFixed(1)} t=${s.t} doors=${s.doorOpen} echoes=${r.rec.echoes.length}` };
}

export function traceChamber(id: number, every = 10) {
  const lv = getLevel(id); const out: string[] = [];
  runSolution(lv, lv.solution!, BASE_LEVELS, lv.gadgets, (rec, li) => {
    const s = rec.sim; if (s.t % every && !s.result) return;
    const f = (v: number) => (v / 64 - 0.5).toFixed(2);
    out.push(`L${li + 1} t=${s.t} p=(${f(s.x)},${f(s.y)}) ${s.drones.map(d => `d(${f(d.x)},${f(d.y)} a${Math.round(d.angle * 57.3)} st${d.stun} lu${d.lureT} al${d.alert.toFixed(2)})`).join(' ')} doors=${s.doorOpen.map(Number).join('')} br=${s.bridgeT} th=${s.termHold} ${s.result || ''}`);
  });
  return out.join('\n');
}

import { parseChamber, type ChamberSrc, type Step } from '../src/game/level';
import { CHAMBER_SRC } from '../src/game/data/chambers';
export { CHAMBER_SRC, parseChamber };
/** Tuning helper: try a solution builder over a parameter grid, return the first that clears. */
export function tune(src: ChamberSrc, build: (p: number[]) => Step[][], grid: number[][], maxHits = 3) {
  const hits: number[][] = [];
  const idx = grid.map(() => 0);
  let tries = 0;
  for (;;) {
    const p = idx.map((i, k) => grid[k][i]);
    const sol = build(p);
    const lv = parseChamber({ ...src, solution: sol });
    const r = runSolution(lv, sol, BASE_LEVELS, lv.gadgets);
    tries++;
    if (r.ok && r.loops <= src.maxLoops) { hits.push([...p, r.ticks]); if (hits.length >= maxHits) break; }
    let k = 0;
    while (k < idx.length) { idx[k]++; if (idx[k] < grid[k].length) break; idx[k] = 0; k++; }
    if (k === idx.length) break;
  }
  return { tries, hits };
}
export const range = (a: number, b: number, s = 1) => { const o: number[] = []; for (let v = a; v <= b; v += s) o.push(v); return o; };
export function traceSrc(src: ChamberSrc, sol: Step[][], every = 10) {
  const lv = parseChamber({ ...src, solution: sol }); const out: string[] = [];
  const r = runSolution(lv, sol, BASE_LEVELS, lv.gadgets, (rec, li) => {
    const s = rec.sim; if (s.t % every && !s.result) return;
    const f = (v: number) => (v / 64 - 0.5).toFixed(2);
    out.push(`L${li + 1} t=${s.t} p=(${f(s.x)},${f(s.y)}) ${s.drones.map(d => `d(${f(d.x)},${f(d.y)} a${Math.round(d.angle * 57.3)} st${d.stun} lu${d.lureT} al${d.alert.toFixed(2)})`).join(' ')} doors=${s.doorOpen.map(Number).join('')} br=${s.bridgeT} th=${s.termHold} ${s.result || ''}`);
  });
  return out.join('\n') + '\n' + r.log.join(' | ');
}

// ───────────── determinism across render frame rates ─────────────
import { FixedStepper } from '../src/core/Engine';
import { EchoRecorder } from '../src/game/EchoRecorder';
import { ScriptDriver } from '../src/game/Bot';
import type { InputFrame, Recording } from '../src/game/types';

/** Run a chamber's solution once to get the exact per-tick input log of every loop. */
export function inputLog(id: number) {
  const lv = getLevel(id);
  const loops: InputFrame[][] = [];
  const rec = new EchoRecorder(lv, BASE_LEVELS, lv.gadgets);
  for (let li = 0; li < lv.solution!.length; li++) {
    const drv = new ScriptDriver(lv.solution![li]);
    const log: InputFrame[] = [];
    rec.start();
    for (let g = 0; g < 2000; g++) {
      if (drv.finished && li < lv.solution!.length - 1) { rec.rewind(); break; }
      const inp = drv.next(rec); log.push(inp);
      const ph = rec.tick(inp);
      if (ph === 'clear' || ph === 'dead') break;
    }
    loops.push(log);
  }
  return loops;
}

/**
 * Drive the whole chamber through FixedStepper with a given sequence of render deltas.
 * Input is looked up by tick index (exactly what InputManager.sample() does once per tick).
 * Returns the per-tick state hashes of every loop + the final echo recordings.
 */
export function playAtFrameRate(id: number, logs: InputFrame[][], frameDt: () => number) {
  const lv = getLevel(id);
  const rec = new EchoRecorder(lv, BASE_LEVELS, lv.gadgets);
  const stepper = new FixedStepper();
  const hashes: string[] = [];
  let li = 0, ti = 0, frames = 0, done = false;
  rec.start();
  while (!done && frames < 200000) {
    frames++;
    stepper.advance(frameDt(), () => {
      if (done) return;
      const log = logs[li];
      if (ti >= log.length) {
        if (li < logs.length - 1) { rec.rewind(); li++; ti = 0; rec.start(); return; }
        done = true; return;
      }
      const ph = rec.tick(log[ti++]);
      hashes.push(rec.sim.hash());
      if (ph === 'clear') done = true;
    });
  }
  const echoes: Recording[] = rec.echoes;
  return { hashes, frames, ticks: stepper.ticks, phase: rec.phase, echoSig: echoes.map(e => e.samples.map(s => `${s.x.toFixed(4)},${s.y.toFixed(4)},${+s.gadgetActive}`).join(';')) };
}

/** mulberry32 for jittery frame times */
export function jitter(seed: number, base: number, amp: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; const r = ((t ^ t >>> 14) >>> 0) / 4294967296; return base + (r - 0.5) * amp; };
}

/**
 * Time-based recording: hold "keys" for wall-clock durations while rendering at `hz`, sampling input
 * once per tick like the real InputManager. Returns the recording made at that frame rate.
 */
export function recordWithKeys(id: number, hz: number, script: { key: [number, number]; sec: number; gadget?: boolean }[]) {
  const lv = getLevel(id);
  const rec = new EchoRecorder(lv, BASE_LEVELS, lv.gadgets);
  const stepper = new FixedStepper();
  let wall = 0, held: [number, number] = [0, 0], pendingGadget = false;
  const ends: number[] = []; let acc = 0; for (const s of script) { acc += s.sec; ends.push(acc); }
  rec.start();
  const dt = 1 / hz;
  while (wall < acc && rec.phase === 'running') {
    wall += dt;
    const idx = ends.findIndex(e => wall <= e);
    const s = script[idx < 0 ? script.length - 1 : idx];
    held = s.key; if (s.gadget) pendingGadget = true;
    stepper.advance(dt, () => { if (rec.phase !== 'running') return; const g = pendingGadget; pendingGadget = false; rec.tick({ mx: held[0], my: held[1], gadget: g }); });
  }
  return rec.sim.toRecording();
}

/** Replay a list of recordings as echoes at a frame rate with an idle player; per-tick hashes. */
export function replayEchoes(id: number, echoes: Recording[], hz: number) {
  const lv = getLevel(id);
  const rec = new EchoRecorder(lv, BASE_LEVELS, lv.gadgets);
  rec.echoes = echoes.slice(); rec.newLoop(); rec.start();
  const stepper = new FixedStepper();
  const out: string[] = [];
  const bodies: string[] = [];
  let frames = 0;
  while (rec.sim.t < 470 && frames < 100000 && rec.phase === 'running') {
    frames++;
    stepper.advance(1 / hz, () => { if (rec.phase !== 'running' || rec.sim.t >= 470) return; rec.tick({ mx: 0, my: 0, gadget: false }); out.push(rec.sim.hash()); bodies.push(rec.sim.bodies.filter(b => !b.player).map(b => `${b.x},${b.y}`).join('|')); });
  }
  return { hashes: out, bodies };
}

// ───────────── mechanics checks ─────────────
import { Sim } from '../src/game/Simulation';
export function mechanicsChecks() {
  const out: [string, boolean, string][] = [];
  const ok = (name: string, pass: boolean, detail = '') => out.push([name, pass, detail]);
  const T = 64, C = (v: number) => (v + 0.5) * T;
  // pad/door: chamber 1, player alone on the pad opens door A, leaving closes it
  { const lv = getLevel(1); const s = new Sim(lv, [], BASE_LEVELS, ['dash']);
    for (let i = 0; i < 200 && !(Math.abs(s.x - C(8)) < 1 && Math.abs(s.y - C(8)) < 1); i++) { const dx = C(8) - s.x, dy = C(8) - s.y, d = Math.hypot(dx, dy); s.step({ mx: d > 4 ? dx / d : dx / 4, my: d > 4 ? dy / d : dy / 4, gadget: false }); }
    const open = s.doorOpen[0]; for (let i = 0; i < 20; i++) s.step({ mx: -1, my: 0, gadget: false });
    ok('pad holds door only while occupied', open && !s.doorOpen[0], `open on pad=${open}, after leaving=${s.doorOpen[0]}`); }
  // echo replays its recording exactly and freezes on its last sample
  { const lv = getLevel(1); const r = runSolution(lv, [lv.solution![0], []], BASE_LEVELS, ['dash']); const e = r.rec.echoes[0];
    const s = new Sim(lv, [e], BASE_LEVELS, ['dash']); let same = true;
    for (let t = 0; t < 400; t++) { s.step({ mx: 0, my: 0, gadget: false }); const b = s.bodies[0], ref = e.samples[Math.min(t, e.samples.length - 1)]; if (b.x !== ref.x || b.y !== ref.y) same = false; }
    ok('echo replays tick-exact and holds its final position', same && s.doorOpen[0], `samples=${e.samples.length}, door open at t=400: ${s.doorOpen[0]}`); }
  // laser kills, prism shield blocks (chamber 7 echo)
  { const lv = getLevel(7); const r = runSolution(lv, [lv.solution![0], []], BASE_LEVELS, lv.gadgets); const e = r.rec.echoes[0];
    const s = new Sim(lv, [e], BASE_LEVELS, lv.gadgets); for (let t = 0; t < 120; t++) s.step({ mx: 0, my: 0, gadget: false });
    const blocked = s.beams[0].blockedByShield && s.beams[0].x1 < C(3);
    const s2 = new Sim(lv, [], BASE_LEVELS, lv.gadgets); for (let t = 0; t < 30; t++) s2.step({ mx: 0, my: 0, gadget: false });
    ok('prism shield (echo, tail after early rewind) blocks laser', blocked, `beam end x=${s.beams[0].x1.toFixed(1)} blocked=${s.beams[0].blockedByShield} tail=${e.tailShield}`);
    ok('laser unblocked without echo', !s2.beams[0].blockedByShield && s2.beams[0].x1 > C(17), `beam end x=${s2.beams[0].x1.toFixed(1)}`); }
  // EMP stuns drones within radius for 3.5 s (210 ticks)
  { const lv = getLevel(14); const s = new Sim(lv, [], BASE_LEVELS, lv.gadgets); s.equipped = 'emp';
    s.x = s.drones[0].x - 100; s.y = s.drones[0].y; s.step({ mx: 0, my: 0, gadget: true });
    ok('EMP stuns drone in radius for 210 ticks', s.drones[0].stun === 209 && s.drones[1].stun === 0, `stun=${s.drones[0].stun}, far drone stun=${s.drones[1].stun}`); }
  // drone detection restarts the loop (only the live player is seen)
  { const lv = getLevel(13); const s = new Sim(lv, [], BASE_LEVELS, lv.gadgets);
    s.x = s.drones[0].x + 90; s.y = s.drones[0].y; let t = 0; while (!s.result && t++ < 200) s.step({ mx: 0, my: 0, gadget: false });
    ok('drone FOV detection ends the loop', s.result === 'dead' && s.cause === 'drone', `result=${s.result} cause=${s.cause} after ${t} ticks`); }
  // sync terminals need both held for 60 ticks
  { const lv = getLevel(15); const s = new Sim(lv, [], BASE_LEVELS, lv.gadgets);
    const t1 = lv.terminals[0], t2 = lv.terminals[1];
    const fake = { samples: Array.from({ length: 480 }, () => ({ x: C(t1.x), y: C(t1.y), angle: 0, gadgetActive: false, gadgetTrigger: false, gadgetType: 'dash' as const })), tailShield: 0, levels: BASE_LEVELS };
    const s3 = new Sim(lv, [fake], BASE_LEVELS, lv.gadgets); s3.x = C(t2.x); s3.y = C(t2.y);
    let at = -1; for (let t = 0; t < 100; t++) { s3.step({ mx: 0, my: 0, gadget: false }); if (s3.termDone[0] && at < 0) at = t; }
    ok('sync terminals unlock after 1.0 s of simultaneous hold', at === 59 && s3.doorOpen[0], `unlocked at tick ${at}`); void s; }
  // phase bridge: on while the switch is held, then 4 s (240 ticks)
  { const lv = getLevel(19); const sw = lv.switches[0];
    const fake = { samples: Array.from({ length: 10 }, () => ({ x: C(sw.x), y: C(sw.y), angle: 0, gadgetActive: false, gadgetTrigger: false, gadgetType: 'dash' as const })), tailShield: 0, levels: BASE_LEVELS };
    fake.samples.push({ x: C(sw.x + 2), y: C(sw.y), angle: 0, gadgetActive: false, gadgetTrigger: false, gadgetType: 'dash' });
    const s = new Sim(lv, [fake], BASE_LEVELS, lv.gadgets); let offAt = -1;
    for (let t = 0; t < 300; t++) { s.step({ mx: 0, my: 0, gadget: false }); if (t > 10 && !s.bridgeOn() && offAt < 0) offAt = t; }
    ok('phase bridge stays on for 4 s (240 ticks) after the switch is released', offAt === 9 + 240, `bridge off at tick ${offAt}`); }
  // chrono relay: 8 s -> 11 s
  { const lv = getLevel(20); const s = new Sim(lv, [], BASE_LEVELS, lv.gadgets); const r = lv.relays[0]; s.x = C(r.x) - 20; s.y = C(r.y);
    s.step({ mx: 1, my: 0, gadget: false }); ok('chrono relay extends loop to 660 ticks', s.loopLen === 660, `loopLen=${s.loopLen}`); }
  // zero-frustration: death restarts only the current loop, echoes stay; undo; out of loops + overclock
  { const lv = getLevel(2); const rec = new EchoRecorder(lv, BASE_LEVELS, lv.gadgets);
    rec.start(); for (let i = 0; i < 30; i++) rec.tick({ mx: 0, my: 1, gadget: false }); rec.rewind();
    rec.start(); for (let i = 0; i < 30; i++) rec.tick({ mx: 1, my: 0, gadget: false }); rec.rewind();
    const e2 = rec.echoes.length; rec.undo(); const e1 = rec.echoes.length;
    rec.start(); for (let i = 0; i < 10; i++) rec.tick({ mx: 1, my: 0, gadget: false }); rec.rewind(); // echo 2 again
    rec.start(); for (let i = 0; i < 10; i++) rec.tick({ mx: 1, my: 0, gadget: false }); rec.rewind(); // echo 3
    rec.start(); for (let i = 0; i < 10; i++) rec.tick({ mx: 1, my: 0, gadget: false }); rec.rewind(); // loop 4 = last -> out
    const out = rec.phase; rec.overclock(); const after = [rec.echoes.length, rec.maxLoops, rec.phase].join('/');
    ok('undo removes exactly the last echo', e2 === 2 && e1 === 1, `${e2} -> ${e1}`);
    ok('last loop rewind -> out of loops; overclock keeps it as an echo (+1 loop)', out === 'out' && after === '4/5/ready', `phase=${out}, after overclock echoes/max/phase=${after}`); }
  { const lv = getLevel(3); const rec = new EchoRecorder(lv, BASE_LEVELS, lv.gadgets);
    rec.start(); for (let i = 0; i < 20; i++) rec.tick({ mx: 0, my: -1, gadget: false }); rec.rewind();
    rec.start(); let ph = ''; for (let i = 0; i < 400 && ph !== 'dead'; i++) ph = rec.tick({ mx: 1, my: 0.0, gadget: false });
    // walk straight into the wall/door area: no laser there, so force a laser death instead
    const s = rec.sim; s.x = C(13); s.y = C(5); s.t = 0; const before = rec.echoes.length; rec.phase = 'running'; ph = rec.tick({ mx: 0, my: 0, gadget: false });
    rec.restartLoop();
    ok('hit restarts only the current loop (echoes kept)', ph === 'dead' && rec.echoes.length === before && rec.phase === 'ready', `phase=${ph} echoes ${before}->${rec.echoes.length}`); }
  // door never closes on the live player
  { const lv = getLevel(1); const fake = { samples: Array.from({ length: 5 }, () => ({ x: C(8), y: C(8), angle: 0, gadgetActive: false, gadgetTrigger: false, gadgetType: 'dash' as const })), tailShield: 0, levels: BASE_LEVELS };
    fake.samples.push({ x: C(5), y: C(8), angle: 0, gadgetActive: false, gadgetTrigger: false, gadgetType: 'dash' });
    const s = new Sim(lv, [fake], BASE_LEVELS, ['dash']); s.x = C(11.6); s.y = C(5);
    for (let t = 0; t < 5; t++) s.step({ mx: 0, my: 0, gadget: false });
    for (let t = 0; t < 4; t++) s.step({ mx: 1, my: 0, gadget: false }); // now overlapping the door tile
    for (let t = 0; t < 3; t++) s.step({ mx: 0, my: 0, gadget: false });
    ok('a closing door never traps the live player', s.doorOpen[0] === true, `echo left the pad, player in doorway, door open=${s.doorOpen[0]}`); }
  return out;
}
