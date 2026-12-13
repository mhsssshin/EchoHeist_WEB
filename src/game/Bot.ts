// AutoPilot: a deterministic "decent player" used to prove every vault is clearable within its
// loop budget (npm test), to tune core HP, to play the title-screen demo and the store videos.
// It only reads the Sim, so its runs are reproducible tick for tick.
import { castRay, type Sim } from './Simulation';
import { EchoRecorder } from './EchoRecorder';
import type { Level } from './level';
import { BODY_R, COLS, ROWS, TILE, type InputFrame, type Pt, type UpgradeLevels } from './types';

const TAU = Math.PI * 2;

/** BFS distance field (tiles) toward a goal tile; walls and the core's tiles are blocked */
function flowField(sim: Sim, gx: number, gy: number): Int16Array {
  const N = COLS * ROWS, dist = new Int16Array(N).fill(-1), q: number[] = [];
  const blocked = (x: number, y: number) => sim.isSolidTile(x, y) || Math.hypot((x + 0.5) * TILE - sim.lv.core.x, (y + 0.5) * TILE - sim.lv.core.y) < 60;
  if (gx < 0 || gy < 0 || gx >= COLS || gy >= ROWS) return dist;
  dist[gy * COLS + gx] = 0; q.push(gy * COLS + gx);
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % COLS, y = (i / COLS) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || blocked(nx, ny)) continue;
      const j = ny * COLS + nx; if (dist[j] >= 0) continue;
      dist[j] = dist[i] + 1; q.push(j);
    }
  }
  return dist;
}

export class AutoPilot {
  private post: Pt | null = null;
  private postFor = -2;
  private field: Int16Array | null = null;
  private fieldKey = -1;
  /** next point to walk toward on the way to `goal` (straight line when clear) */
  private waypoint(sim: Sim, me: { x: number; y: number }, goal: Pt): Pt {
    const gx = Math.floor(goal.x / TILE), gy = Math.floor(goal.y / TILE), key = gy * COLS + gx;
    if (sim.los(me.x, me.y, goal.x, goal.y) && !this.cornerBlocked(sim, me, goal)) return goal;
    if (key !== this.fieldKey) { this.field = flowField(sim, gx, gy); this.fieldKey = key; }
    const f = this.field!, mx = Math.floor(me.x / TILE), my = Math.floor(me.y / TILE);
    let best = -1, bd = f[my * COLS + mx] >= 0 ? f[my * COLS + mx] : 9999;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = mx + dx, ny = my + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      if (dx && dy && (sim.isSolidTile(mx + dx, my) || sim.isSolidTile(mx, my + dy))) continue;
      const v = f[ny * COLS + nx];
      if (v >= 0 && v < bd) { bd = v; best = ny * COLS + nx; }
    }
    if (best < 0) return goal;
    return { x: (best % COLS + 0.5) * TILE, y: ((best / COLS | 0) + 0.5) * TILE };
  }
  private cornerBlocked(sim: Sim, a: Pt, b: Pt) { // a body-wide corridor must be clear, not just the centre ray
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d * (BODY_R + 2), ny = dx / d * (BODY_R + 2);
    return !sim.los(a.x + nx, a.y + ny, b.x + nx, b.y + ny) || !sim.los(a.x - nx, a.y - ny, b.x - nx, b.y - ny);
  }
  constructor(readonly loop: number, readonly maxLoops: number) { }

  /** stand-off spot around a target: open tile, line of sight, spread by loop index */
  private pickPost(sim: Sim, tx: number, ty: number, dist: number): Pt {
    const lv = sim.lv;
    const base = Math.atan2(lv.spawn.y - ty, lv.spawn.x - tx);
    const want = base + ((this.loop % 2 ? 1 : -1) * Math.ceil(this.loop / 2)) * (TAU / Math.max(4, this.maxLoops + 1));
    let best: Pt = { x: lv.spawn.x, y: lv.spawn.y }, bs = 1e9;
    for (let cy = 0; cy < ROWS; cy++) for (let cx = 0; cx < COLS; cx++) {
      if (sim.isSolidTile(cx, cy)) continue;
      const x = (cx + 0.5) * TILE, y = (cy + 0.5) * TILE;
      if (sim.hitsWall(x, y, BODY_R + 4)) continue;
      const d = Math.hypot(x - tx, y - ty);
      if (d < dist * 0.75 || d > dist * 1.35) continue;
      if (!sim.los(x, y, tx, ty)) continue;
      let da = Math.abs(((Math.atan2(y - ty, x - tx) - want) % TAU + TAU * 1.5) % TAU - Math.PI);
      da += Math.abs(d - dist) / 300;
      if (da < bs) { bs = da; best = { x, y }; }
    }
    return best;
  }

  next(sim: Sim): InputFrame {
    const me = sim.player;
    if (!me.alive) return { mx: 0, my: 0, dash: false };
    // objective: a pylon (spread across loops) while the core is shielded, else the core
    const pylons = sim.enemies.filter(e => e.alive && e.kind === 'pylon');
    let obj: { x: number; y: number; id: number } = { x: sim.lv.core.x, y: sim.lv.core.y, id: -1 };
    if (pylons.length) { const p = pylons[this.loop % pylons.length]; obj = { x: p.x, y: p.y, id: p.id }; }
    // flank guards: stand behind their shield
    const guard = sim.enemies.find(e => e.alive && e.kind === 'guard' && sim.t - e.born > 45 && Math.hypot(e.x - me.x, e.y - me.y) < 420);
    let post: Pt;
    if (guard) {
      post = { x: guard.x - Math.cos(guard.angle) * 150, y: guard.y - Math.sin(guard.angle) * 150 };
      if (sim.hitsWall(post.x, post.y, BODY_R + 2)) post = { x: guard.x - Math.cos(guard.angle) * 90, y: guard.y - Math.sin(guard.angle) * 90 };
    }
    else {
      if (this.postFor !== obj.id || !this.post) { this.post = this.pickPost(sim, obj.x, obj.y, obj.id === -1 ? 230 : 170); this.postFor = obj.id; }
      post = this.post;
    }
    let vx = 0, vy = 0;
    const d = Math.hypot(post.x - me.x, post.y - me.y);
    if (d > 18) { const w = this.waypoint(sim, me, post); const dx = w.x - me.x, dy = w.y - me.y, dl = Math.hypot(dx, dy) || 1; vx += dx / dl * 1.3; vy += dy / dl * 1.3; }
    else { const a = sim.t * 0.05 + this.loop; vx += Math.cos(a) * 0.5; vy += Math.sin(a) * 0.5; }
    let dash = false;
    // dodge enemy bullets
    for (const b of sim.bullets) {
      if (!b.foe) continue;
      const rx = me.x - b.x, ry = me.y - b.y;
      if (rx * rx + ry * ry > 260 * 260) continue;
      const v2 = b.vx * b.vx + b.vy * b.vy;
      const tca = (rx * b.vx + ry * b.vy) / v2;
      if (tca < 0 || tca > 34) continue;
      const cx = b.x + b.vx * tca - me.x, cy = b.y + b.vy * tca - me.y, miss = Math.hypot(cx, cy);
      if (miss > 40) continue;
      const vl = Math.sqrt(v2);
      let px = -b.vy / vl, py = b.vx / vl;
      if (px * cx + py * cy > 0) { px = -px; py = -py; } // away from the closest-approach point
      const w = (40 - miss) / 40 * 3.2;
      vx += px * w; vy += py * w;
      if (tca < 7 && miss < 20 && me.dashCd === 0) dash = true;
    }
    // keep away from drones / bombers, run from lit fuses
    for (const e of sim.enemies) {
      if (!e.alive || sim.t - e.born < 30) continue;
      const ex = me.x - e.x, ey = me.y - e.y, ed = Math.hypot(ex, ey) || 1;
      if (e.kind === 'drone' && ed < 150) { const w = (150 - ed) / 150 * 2.4; vx += ex / ed * w; vy += ey / ed * w; if (ed < 40 && me.dashCd === 0) dash = true; }
      if (e.kind === 'bomber') {
        const R = e.fuse > 0 ? 150 : 170;
        if (ed < R) { const w = (R - ed) / R * (e.fuse > 0 ? 5 : 2.6); vx += ex / ed * w; vy += ey / ed * w; }
        if (e.fuse > 0 && e.fuse < 14 && ed < 110 && me.dashCd === 0) dash = true;
      }
      if (e.kind === 'sentry') {
        for (const look of [0, 12, 24]) {
          const a = e.angle + e.spin * look, len = castRay(e.x, e.y, Math.cos(a), Math.sin(a), 1400, sim.solidFn);
          const bx = e.x + Math.cos(a) * len, by = e.y + Math.sin(a) * len;
          const vx2 = bx - e.x, vy2 = by - e.y, l2 = vx2 * vx2 + vy2 * vy2;
          let u = ((me.x - e.x) * vx2 + (me.y - e.y) * vy2) / l2; u = Math.max(0, Math.min(1, u));
          const qx = me.x - (e.x + vx2 * u), qy = me.y - (e.y + vy2 * u), q = Math.hypot(qx, qy) || 1;
          if (q < 60 && u > 0.02) {
            const w = (60 - q) / 60 * (look === 0 ? 4 : 2);
            // step across the beam in the direction it is not sweeping toward
            const sweep = Math.sign(e.spin) || 1, tx = -Math.sin(a) * sweep, ty = Math.cos(a) * sweep;
            vx -= tx * w; vy -= ty * w;
            if (look === 0 && q < 26 && me.dashCd === 0) dash = true;
          }
        }
      }
    }
    // stay off the core
    const cdx = me.x - sim.lv.core.x, cdy = me.y - sim.lv.core.y, cd = Math.hypot(cdx, cdy) || 1;
    if (cd < 110) { vx += cdx / cd; vy += cdy / cd; }
    const l = Math.hypot(vx, vy);
    if (l < 0.05) return { mx: 0, my: 0, dash: false };
    return { mx: vx / l, my: vy / l, dash };
  }
}

export interface BotRun { ok: boolean; loops: number; ticks: number; rec: EchoRecorder; damage: number[]; log: string[] }

/** Play a whole vault with the AutoPilot: each loop runs to its end, then rewinds. */
export function runBot(lv: Level, levels: UpgradeLevels, loopsCap = lv.maxLoops, onTick?: (rec: EchoRecorder, li: number) => void): BotRun {
  const rec = new EchoRecorder(lv, levels);
  rec.bonusLoops = Math.max(0, loopsCap - lv.maxLoops);
  const log: string[] = [];
  for (let li = 0; li < rec.maxLoops; li++) {
    const bot = new AutoPilot(li, rec.maxLoops);
    rec.start();
    for (let g = 0; g < 2000; g++) {
      const ph = rec.tick(bot.next(rec.sim));
      onTick?.(rec, li);
      if (ph === 'clear') return { ok: true, loops: li + 1, ticks: rec.sim.t, rec, damage: [...rec.loopDamage, rec.sim.coreDmgThisLoop], log };
      if (ph === 'down') { log.push(`L${li + 1} down@${rec.sim.t}`); rec.endLoop('down'); break; }
      if (ph === 'out') break;
      if (rec.sim !== undefined && rec.loopIndex !== li + 1) break; // timed rewind -> next loop
    }
    if (rec.phase === 'out') break;
  }
  return { ok: false, loops: rec.maxLoops, ticks: 0, rec, damage: rec.loopDamage.slice(), log };
}

/** Same, but with the core made indestructible: how much damage does the full crew deal by loop k? */
export function crewDamage(lv: Level, levels: UpgradeLevels, loops: number): number[] {
  const big: Level = { ...lv, coreHp: 1e9, maxLoops: loops };
  const rec = new EchoRecorder(big, levels);
  const out: number[] = [];
  for (let li = 0; li < loops; li++) {
    const bot = new AutoPilot(li, loops);
    rec.start();
    for (let g = 0; g < 2000; g++) {
      const ph = rec.tick(bot.next(rec.sim));
      if (ph === 'down') { out.push(rec.sim.coreDmgThisLoop); rec.endLoop('down'); break; }
      if (rec.loopIndex !== li + 1 || ph === 'out') { out.push(rec.lastLoopDamage); break; }
    }
  }
  return out;
}
