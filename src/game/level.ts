// ASCII vault source -> runtime Level with a solid grid, the core, enemy placements and spawn gates.
//
// Legend (20 x 11):
//   #  wall          .  floor        S  spawn (all agents start here)
//   C  vault core (centre of the core)                      p  shield pylon (core is immune while any stands)
//   t  turret        d  drone        b  bomber             g  guard (frontal shield, flank it)
//   f  drone factory l  laser sentry (rotating beam)      o  spawn gate for timed waves
import { COLS, ROWS, TILE, type EnemyKind, type Pt } from './types';

export interface CoreFire { kind: 'ring' | 'spiral' | 'aim'; every: number; n: number; speed: number; start?: number }
export interface Wave { t: number; kind: EnemyKind; n?: number; gate?: number }

export interface LevelSrc {
  id: number;
  sector: 0 | 1 | 2 | 3 | 4; // 0 = daily vault
  name: string;
  maxLoops: number;
  par: number;
  coreHp: number;
  map: string[];
  coreFire?: CoreFire;
  waves?: Wave[];
  /** rotation speed (rad/tick) per laser sentry in reading order; sign = direction */
  sentry?: number[];
}

export interface Placement { kind: EnemyKind; x: number; y: number; spin?: number }

export interface Level {
  id: number;
  sector: 0 | 1 | 2 | 3 | 4;
  name: string;
  maxLoops: number;
  parLoops: number;
  coreHp: number;
  coreFire?: CoreFire;
  waves: Wave[];
  spawn: Pt; // px
  core: Pt; // px
  gates: Pt[]; // px
  placements: Placement[];
  solid: Uint8Array;
  src: LevelSrc;
}

const KIND: Record<string, EnemyKind> = { t: 'turret', d: 'drone', b: 'bomber', g: 'guard', f: 'factory', l: 'sentry', p: 'pylon' };
const c = (v: number) => (v + 0.5) * TILE;

export function parseLevel(src: LevelSrc): Level {
  const m = src.map;
  if (m.length !== ROWS) throw new Error(`vault ${src.id}: ${m.length} rows`);
  m.forEach((r, i) => { if (r.length !== COLS) throw new Error(`vault ${src.id} row ${i}: ${r.length} cols`); });
  const solid = new Uint8Array(COLS * ROWS);
  let spawn: Pt | null = null, core: Pt | null = null;
  const gates: Pt[] = [], placements: Placement[] = [];
  let si = 0;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const ch = m[y][x];
    if (ch === '#') solid[y * COLS + x] = 1;
    else if (ch === 'S') spawn = { x: c(x), y: c(y) };
    else if (ch === 'C') core = { x: c(x), y: c(y) };
    else if (ch === 'o') gates.push({ x: c(x), y: c(y) });
    else if (KIND[ch]) {
      const p: Placement = { kind: KIND[ch], x: c(x), y: c(y) };
      if (ch === 'l') p.spin = src.sentry?.[si++] ?? 0.012;
      placements.push(p);
    } else if (ch !== '.') throw new Error(`vault ${src.id}: bad char '${ch}' at ${x},${y}`);
  }
  if (!spawn || !core) throw new Error(`vault ${src.id}: needs S and C`);
  return {
    id: src.id, sector: src.sector, name: src.name, maxLoops: src.maxLoops, parLoops: src.par, coreHp: src.coreHp,
    coreFire: src.coreFire, waves: (src.waves || []).slice().sort((a, b) => a.t - b.t), spawn, core, gates, placements, solid, src,
  };
}
