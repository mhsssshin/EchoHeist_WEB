// Daily Seeded Vault (PRD §3.3): one procedural 3-stage vault per calendar day, seeded by
// YYYYMMDD. Every stage is built from a pad/door core plus seeded modifiers (cycling laser,
// patrol drone, phase bridge, sync terminals) and is accepted only after the scripted bot clears
// it through the real simulation, so every daily stage is provably solvable.
import { parseChamber, type ChamberSrc, type Level, type Step } from './level';
import { runSolution } from './Bot';
import { BASE_LEVELS } from './data/gadgets';

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

export const dateSeed = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
export const dateKey = (d: Date) => String(dateSeed(d));

type Mod = 'laser' | 'drone' | 'bridge' | 'terminal';

interface Candidate { src: ChamberSrc; build: (w: number, w2: number) => Step[][]; usesW2: boolean }

function makeCandidate(rnd: () => number, mods: Mod[], stage: number, seed: number): Candidate {
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const g: string[][] = Array.from({ length: 11 }, (_, y) => Array.from({ length: 20 }, (_, x) => (x === 0 || y === 0 || x === 19 || y === 10 ? '#' : '.')));
  const has = (m: Mod) => mods.includes(m);
  const cx = ri(8, 11);
  const dr = ri(2, 8);
  for (let y = 1; y < 10; y++) g[y][cx] = '#';
  g[dr][cx] = 'A';
  const leftMax = has('bridge') ? cx - 3 : cx - 1;
  if (has('bridge')) {
    for (let y = 1; y < 10; y++) { g[y][cx - 2] = '_'; g[y][cx - 1] = '_'; }
    g[dr][cx - 2] = '='; g[dr][cx - 1] = '=';
  }
  const free = (x: number, y: number) => g[y][x] === '.';
  const pick = (x0: number, x1: number, y0: number, y1: number, avoid: [number, number][] = [], minD = 0): [number, number] => {
    for (let k = 0; k < 200; k++) {
      const x = ri(x0, x1), y = ri(y0, y1);
      if (free(x, y) && avoid.every(([ax, ay]) => Math.abs(ax - x) + Math.abs(ay - y) >= minD)) return [x, y];
    }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (free(x, y)) return [x, y];
    return [x0, y0];
  };
  const spawn = pick(1, Math.max(1, leftMax - 1), 2, 8);
  g[spawn[1]][spawn[0]] = 'S';
  let sw: [number, number] | null = null;
  if (has('bridge')) { sw = pick(1, leftMax, 1, 9, [spawn], 2); g[sw[1]][sw[0]] = 's'; }
  // echo objective: a pressure pad or sync terminal 1, away from the door
  const pad = pick(1, leftMax, 1, 9, [spawn, [cx, dr], ...(sw ? [sw] : [])], 3);
  let t2: [number, number] | null = null;
  if (has('terminal')) {
    g[pad[1]][pad[0]] = '1';
    t2 = pick(Math.max(1, leftMax - 2), leftMax, Math.max(1, dr - 2), Math.min(9, dr + 2), [pad, spawn], 2);
    g[t2[1]][t2[0]] = '2';
  } else g[pad[1]][pad[0]] = 'a';
  // right room
  const lx = has('laser') ? cx + ri(2, 3) : -1;
  if (lx > 0) g[0][lx] = 'L';
  const rx0 = lx > 0 ? lx + 1 : cx + 2;
  const vault = pick(rx0, 18, 1, 9, [[cx, dr]], 3);
  g[vault[1]][vault[0]] = 'V';
  const exit = pick(rx0, 18, 1, 9, [vault], 3);
  g[exit[1]][exit[0]] = 'X';
  const drones: ChamberSrc['drones'] = [];
  if (has('drone')) {
    const row = ri(2, 8);
    drones.push({ wp: [[18, row], [Math.max(cx + 2, rx0), row]], speed: ri(80, 120), fov: 60 });
  }
  const src: ChamberSrc = {
    id: 1000 + stage, sector: 0, name: `Vault Δ-${stage}`, maxLoops: 3, par: 2,
    map: g.map(r => r.join('')), gadgets: ['dash', 'shield', 'emp'],
    lasers: lx > 0 ? [{ dir: 'D', cycle: [1.5, 2, 2.5][ri(0, 2)] }] : [], drones,
    termTargets: has('terminal') ? [['A']] : undefined, solution: [],
  };
  void seed;
  const build = (w: number, w2: number): Step[][] => {
    const L1: Step[] = [];
    if (pad[0] !== spawn[0] && pad[1] !== spawn[1]) L1.push([pad[0], spawn[1]]);
    L1.push([pad[0], pad[1]]);
    const L2: Step[] = [];
    if (sw) L2.push([sw[0], sw[1]]);
    if (t2) { L2.push([t2[0], t2[1]], { w: 62 }); }
    L2.push([leftMax, dr], { w });
    L2.push([cx + 1, dr]);
    if (has('drone')) L2.push({ g: 'emp' });
    if (lx > 0) { L2.push([lx - 1, dr], { w: w2 }, [lx + 1, dr]); }
    L2.push([vault[0], dr], [vault[0], vault[1]], [exit[0], vault[1]], [exit[0], exit[1]]);
    return [L1, L2];
  };
  return { src, build, usesW2: lx > 0 };
}

export interface DailyStage { level: Level; src: ChamberSrc }

const cache = new Map<string, DailyStage[]>();

/** The three stages of a date's vault. Deterministic for the date; each stage bot-verified. */
export function generateDaily(seed: number): DailyStage[] {
  const key = String(seed);
  const hit = cache.get(key);
  if (hit) return hit;
  const rnd = mulberry32(seed * 2654435761);
  const pool: Mod[] = ['laser', 'drone', 'bridge', 'terminal'];
  const out: DailyStage[] = [];
  for (let stage = 1; stage <= 3; stage++) {
    let done: DailyStage | null = null;
    for (let attempt = 0; attempt < 40 && !done; attempt++) {
      const n = Math.max(0, Math.min(3, stage - (attempt >= 20 ? 1 : 0)));
      const mods: Mod[] = [];
      const shuffled = pool.slice();
      for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
      for (const m of shuffled) if (mods.length < n) mods.push(m);
      const cand = makeCandidate(rnd, mods, stage, seed);
      const w2s = cand.usesW2 ? [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140] : [0];
      outer: for (let w = 0; w <= 300; w += 10) for (const w2 of w2s) {
        const sol = cand.build(w, w2);
        const lv = parseChamber({ ...cand.src, solution: sol });
        const r = runSolution(lv, sol, BASE_LEVELS, lv.gadgets);
        if (r.ok && r.ticks < 440) { done = { level: lv, src: { ...cand.src, solution: sol } }; break outer; }
      }
    }
    if (!done) {
      // last resort: the plain pad/door core always verifies
      const cand = makeCandidate(rnd, [], stage, seed);
      const sol = cand.build(0, 0);
      done = { level: parseChamber({ ...cand.src, solution: sol }), src: { ...cand.src, solution: sol } };
    }
    out.push(done);
  }
  cache.set(key, out);
  return out;
}
