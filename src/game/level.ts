// ASCII chamber source -> ChamberDef (PRD §7.2 schema) -> runtime Level with lookup grids.
//
// Legend (20 x 11):
//   #  wall            .  floor          S spawn   V vault   X extraction gate
//   a-h pressure pad (opens door of the same upper-case letter)   A-H blast door
//   L  laser emitter (direction/cycle from `lasers`, in reading order)
//   _  pit (fall)      =  phase bridge (pit unless the bridge is on)   s bridge switch
//   1 2 sync terminal pair (group 0)   3 4 second pair (group 1)
//   +  chrono relay (+3 s)
import { COLS, ROWS, TILE, type ChamberDef, type GadgetId, type Pt } from './types';

export type Step =
  | [number, number] // walk to tile centre (fractions allowed)
  | { w: number } // idle n ticks
  | { until: number } // idle until loop tick n
  | { g: GadgetId } // trigger gadget (selects it first)
  | { face: [number, number] } // turn without moving
  | { sel: GadgetId }; // just equip

export interface ChamberSrc {
  id: number;
  sector: 1 | 2 | 3 | 4 | 0;
  name: string;
  maxLoops: number;
  par: number;
  map: string[];
  lasers?: { dir: 'R' | 'L' | 'U' | 'D' | number; cycle?: number; phase?: number }[];
  drones?: { wp: [number, number][]; speed?: number; fov?: number; range?: number; face?: number; sweep?: number }[];
  modes?: Record<string, 'all' | 'any'>;
  invert?: string[];
  padTargets?: Record<string, string[]>;
  termTargets?: string[][]; // per group: door ids or 'bridge'
  gadgets: GadgetId[];
  solution: Step[][];
  labels?: { x: number; y: number; key: string; loop: number }[];
}

export interface Level extends ChamberDef {
  solid: Uint8Array; // static walls + emitters
  doorIdx: Int16Array; // tile -> door index or -1
  padIdx: Int16Array;
  pit: Uint8Array; // 1 pit, 2 bridge
  switchAt: Uint8Array;
  termIdx: Int16Array;
  padTargetsIdx: number[][]; // pad -> door indices
  termGroups: { members: number[]; targets: string[] }[];
  solution?: Step[][];
}

const DIRS: Record<string, number> = { R: 0, D: 90, L: 180, U: 270 };

export function parseChamber(src: ChamberSrc): Level {
  const m = src.map;
  if (m.length !== ROWS) throw new Error(`chamber ${src.id}: ${m.length} rows`);
  m.forEach((r, i) => { if (r.length !== COLS) throw new Error(`chamber ${src.id} row ${i}: ${r.length} cols`); });
  const N = COLS * ROWS;
  const solid = new Uint8Array(N), doorIdx = new Int16Array(N).fill(-1), padIdx = new Int16Array(N).fill(-1);
  const pit = new Uint8Array(N), switchAt = new Uint8Array(N), termIdx = new Int16Array(N).fill(-1);
  const def: ChamberDef = {
    id: src.id, sector: src.sector, name: src.name, maxLoops: src.maxLoops, parLoops: src.par,
    gridSize: { cols: 20, rows: 11 }, walls: [], spawn: { x: 0, y: 0 }, vault: { x: 0, y: 0 }, exit: { x: 0, y: 0 },
    pads: [], doors: [], lasers: [], drones: [], terminals: [], pits: [], bridges: [], switches: [], relays: [], emitters: [],
    gadgets: src.gadgets, hintPath: [], labels: src.labels,
  };
  let li = 0;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const c = m[y][x], i = y * COLS + x;
    if (c === '#') solid[i] = 1;
    else if (c === 'S') def.spawn = { x, y };
    else if (c === 'V') def.vault = { x, y };
    else if (c === 'X') def.exit = { x, y };
    else if (c >= 'a' && c <= 'h') { padIdx[i] = def.pads.length; def.pads.push({ id: c, x, y, targets: src.padTargets?.[c] || [c.toUpperCase()] }); }
    else if (c >= 'A' && c <= 'H') {
      doorIdx[i] = def.doors.length;
      const vert = (y > 0 && m[y - 1][x] === '#') || (y < ROWS - 1 && m[y + 1][x] === '#');
      def.doors.push({ id: c, x, y, orientation: vert ? 'V' : 'H', mode: src.modes?.[c] || 'any', invert: !!src.invert?.includes(c) });
    } else if (c === 'L') {
      solid[i] = 1; def.emitters.push({ x, y });
      const L = src.lasers?.[li++]; if (!L) throw new Error(`chamber ${src.id}: missing laser ${li}`);
      def.lasers.push({ x, y, angleDeg: typeof L.dir === 'number' ? L.dir : DIRS[L.dir], cycleSec: L.cycle, phase: L.phase });
    } else if (c === '_') { pit[i] = 1; def.pits.push({ x, y }); }
    else if (c === '=') { pit[i] = 2; def.bridges.push({ x, y }); }
    else if (c === 's') { switchAt[i] = 1; def.switches.push({ x, y }); }
    else if (c >= '1' && c <= '4') {
      termIdx[i] = def.terminals.length;
      const g = c <= '2' ? 0 : 1;
      def.terminals.push({ x, y, group: String(g), targets: src.termTargets?.[g] || [] });
    } else if (c === '+') def.relays.push({ x, y });
    else if (c !== '.') throw new Error(`chamber ${src.id}: bad char '${c}' at ${x},${y}`);
  }
  // merge wall runs into [x,y,w,h] rects (schema field)
  for (let y = 0; y < ROWS; y++) {
    let x = 0;
    while (x < COLS) {
      if (m[y][x] === '#') { let e = x; while (e < COLS && m[y][e] === '#') e++; def.walls.push([x, y, e - x, 1]); x = e; } else x++;
    }
  }
  for (const d of src.drones || []) def.drones.push({ waypoints: d.wp.map(([x, y]) => ({ x, y })), speed: d.speed ?? 120, fovDeg: d.fov ?? 60, range: d.range ?? 4, faceDeg: d.face, sweepDeg: d.sweep });
  const padTargetsIdx = def.pads.map(p => p.targets.map(t => def.doors.findIndex(d => d.id === t)).filter(i => i >= 0));
  const termGroups: Level['termGroups'] = [];
  def.terminals.forEach((t, i) => { const g = Number(t.group); (termGroups[g] ||= { members: [], targets: t.targets }).members.push(i); });
  // hint path (PRD field) = the first loop of the verified scripted solution
  def.hintPath = (src.solution[0] || []).filter((s): s is [number, number] => Array.isArray(s)).map(([x, y]) => ({ x, y }));
  return { ...def, solid, doorIdx, padIdx, pit, switchAt, termIdx, padTargetsIdx, termGroups: termGroups.filter(Boolean), solution: src.solution };
}

export const tileCenter = (p: Pt) => ({ x: (p.x + 0.5) * TILE, y: (p.y + 0.5) * TILE });
