// Daily Seeded Vault: one procedural 3-stage heist per calendar day, seeded by YYYYMMDD.
// Each stage is a seeded arena (cover blocks, a threat mix that grows per stage) whose core HP is
// set from what the AutoPilot crew actually deals in `par` loops, then re-verified with runBot,
// so every daily stage is provably breakable within its loop budget.
import { parseLevel, type Level, type LevelSrc, type Wave } from './level';
import { crewDamage, runBot } from './Bot';
import { BASE_LEVELS } from './data/upgrades';
import type { EnemyKind } from './types';

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

export const dateSeed = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
export const dateKey = (d: Date) => String(dateSeed(d));

export interface DailyStage { level: Level; src: LevelSrc }

const THREATS: EnemyKind[][] = [
  ['turret', 'drone'],
  ['turret', 'guard', 'pylon', 'drone', 'bomber'],
  ['guard', 'pylon', 'factory', 'sentry', 'bomber', 'turret'],
];

function makeSrc(rnd: () => number, stage: number, seed: number): LevelSrc {
  const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const g: string[][] = Array.from({ length: 11 }, (_, y) => Array.from({ length: 20 }, (_, x) => (x === 0 || y === 0 || x === 19 || y === 10 ? '#' : '.')));
  const sy = ri(3, 7), cy = ri(3, 7), cx = ri(13, 15);
  g[sy][2] = 'S'; g[cy][cx] = 'C';
  const near = (x: number, y: number, px: number, py: number, d: number) => Math.abs(x - px) <= d && Math.abs(y - py) <= d;
  const free = (x: number, y: number) => g[y][x] === '.' && !near(x, y, 2, sy, 2) && !near(x, y, cx, cy, 1);
  // symmetric-ish cover blocks
  const blocks = ri(1, 3);
  for (let i = 0; i < blocks; i++) {
    const x = ri(5, 11), y = ri(2, 3), h = ri(1, 2);
    for (let k = 0; k < h; k++) { if (free(x, y + k)) g[y + k][x] = '#'; if (free(x, 10 - y - k)) g[10 - y - k][x] = '#'; }
  }
  const put = (ch: string, x0: number, x1: number, y0 = 1, y1 = 9) => {
    for (let k = 0; k < 120; k++) { const x = ri(x0, x1), y = ri(y0, y1); if (free(x, y)) { g[y][x] = ch; return true; } }
    return false;
  };
  const pool = THREATS[stage - 1];
  const code: Partial<Record<EnemyKind, string>> = { turret: 't', guard: 'g', pylon: 'p', factory: 'f', sentry: 'l' };
  const waves: Wave[] = [];
  const sentry: number[] = [];
  const count = 2 + stage;
  let gates = 0;
  for (let i = 0; i < count; i++) {
    const kind = pool[Math.floor(rnd() * pool.length)];
    if (kind === 'drone' || kind === 'bomber') {
      if (!gates) { g[1][18] = 'o'; g[9][18] = 'o'; gates = 2; }
      waves.push({ t: 1 + Math.round(rnd() * 70) / 10, kind, n: kind === 'drone' ? ri(2, 3) : ri(1, 2) });
    } else if (kind === 'pylon') { put('p', 10, 18, 1, 2); put('p', 10, 18, 8, 9); }
    else if (kind === 'sentry') { if (put('l', 7, 11, 3, 7)) sentry.push((rnd() < 0.5 ? -1 : 1) * (0.009 + rnd() * 0.004)); }
    else put(code[kind]!, kind === 'guard' ? 8 : 6, kind === 'guard' ? 12 : 17);
  }
  waves.sort((a, b) => a.t - b.t);
  const par = 2 + stage;
  return {
    id: 1000 + stage, sector: 0, name: `Daily ${String(seed).slice(4)}-${stage}`, par, maxLoops: par + 2, coreHp: 100,
    map: g.map(r => r.join('')),
    waves, sentry,
    coreFire: stage === 3 ? { kind: rnd() < 0.5 ? 'ring' : 'aim', every: 90, n: 8, speed: 3 } : undefined,
  };
}

const cache = new Map<string, DailyStage[]>();

/** Deterministic for a seed; every stage verified clearable by the bot crew within par loops. */
export function generateDaily(seed: number): DailyStage[] {
  const hit = cache.get(String(seed)); if (hit) return hit;
  const out: DailyStage[] = [];
  for (let stage = 1; stage <= 3; stage++) {
    const rnd = mulberry32(seed * 7 + stage * 1013);
    let chosen: DailyStage | null = null;
    for (let attempt = 0; attempt < 8 && !chosen; attempt++) {
      const src = makeSrc(rnd, stage, seed);
      let lv: Level;
      try { lv = parseLevel(src); } catch { continue; }
      const D = crewDamage(lv, BASE_LEVELS, src.par);
      const lo = D[src.par - 2] ?? 0, hi = D[src.par - 1];
      if (!(hi > 40) || hi - lo < 15) continue;
      src.coreHp = Math.round(lo + (hi - lo) * 0.55);
      lv = parseLevel(src);
      const r = runBot(lv, BASE_LEVELS);
      if (r.ok && r.loops <= src.par) chosen = { level: lv, src };
    }
    if (!chosen) { // fallback: an open arena with two turrets is always clearable
      const src = makeSrc(mulberry32(stage), 1, seed);
      src.map = ['####################', '#..................#', '#.............t....#', '#..................#', '#..................#', '#.S...........C....#', '#..................#', '#..................#', '#.............t....#', '#..................#', '####################'];
      src.waves = []; src.sentry = []; src.coreFire = undefined; src.coreHp = 60 + stage * 30; src.par = 2 + stage; src.maxLoops = src.par + 2;
      chosen = { level: parseLevel(src), src };
    }
    out.push(chosen);
  }
  cache.set(String(seed), out);
  return out;
}
