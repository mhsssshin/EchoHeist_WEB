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
