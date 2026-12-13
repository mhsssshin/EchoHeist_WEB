// Deterministic 60 Hz tick simulation of one loop of one vault (v2 "Crew of One").
// The Sim never reads a clock: it only advances through step(input), one fixed tick at a time,
// so echoes replay identically at any render frame rate.
//
// Per-tick order:
//  1. echoes take their recorded position/dash for tick t (or leave, once their recording ends)
//  2. live player input (move / dash) + wall and core collision
//  3. every standing agent auto-fires at the nearest hostile in range with line of sight
//  4. enemies act (chase, shoot, shield, spawn, fuse, sweep), timed waves, core volleys
//  5. bullets fly: agent shots hit enemies / pylons / the core, enemy shots hit agents
//  6. contact + beam damage, deaths, core shield state, clear / down
import { ARENA_H, ARENA_W, BODY_R, COLS, LOOP_TICKS, ROWS, SPEED, TILE, type EnemyKind, type InputFrame, type Recording, type SimEvent, type TickSample, type UpgradeLevels } from './types';
import type { Level } from './level';
import { agentStats } from './data/upgrades';

export interface Agent {
  idx: number; // -1 player, 0.. echo index
  player: boolean;
  x: number; y: number; px: number; py: number; angle: number;
  hp: number; maxHp: number; inv: number; alive: boolean; gone: boolean;
  fireCd: number; interval: number; dmg: number;
  dashT: number; dashCd: number; dashCdMax: number; dashX: number; dashY: number;
  rec: Recording | null;
  aim: number;
  downT: number; // tick it went down (-1 standing) // last firing angle (render)
}
export interface Enemy {
  id: number; kind: EnemyKind;
  x: number; y: number; px: number; py: number; r: number;
  hp: number; maxHp: number; alive: boolean;
  angle: number; cd: number; fuse: number; stun: number; vx: number; vy: number;
  born: number; // tick it appeared (spawn-in telegraph)
  owner: number; spin: number; beam: number; // sentry beam length
  flash: number;
}
export interface Bullet { x: number; y: number; vx: number; vy: number; dmg: number; life: number; foe: boolean; r: number; who: number }

const TAU = Math.PI * 2;
const RANGE = 400;
const SHOT_SPEED = 13;
const SPAWN_IN = 45; // ticks a spawned enemy telegraphs before it acts / can be hit
export const CORE_R = 44;
const DASH_TICKS = 10, DASH_SPEED = 10.5;
const INV_TICKS = 50;

export const ENEMY_SPEC: Record<EnemyKind, { r: number; hp: number }> = {
  drone: { r: 13, hp: 3 }, bomber: { r: 13, hp: 3 }, turret: { r: 20, hp: 10 }, guard: { r: 19, hp: 14 },
  factory: { r: 26, hp: 22 }, sentry: { r: 18, hp: 16 }, pylon: { r: 18, hp: 10 },
};

/** Distance along the ray to the first solid cell (grid traversal). */
export function castRay(ox: number, oy: number, dx: number, dy: number, maxD: number, solidAt: (cx: number, cy: number) => boolean): number {
  let cx = Math.floor(ox / TILE), cy = Math.floor(oy / TILE);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDX = dx !== 0 ? Math.abs(TILE / dx) : Infinity, tDY = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
  let tMX = dx !== 0 ? ((dx > 0 ? (cx + 1) * TILE - ox : ox - cx * TILE) / Math.abs(dx)) : Infinity;
  let tMY = dy !== 0 ? ((dy > 0 ? (cy + 1) * TILE - oy : oy - cy * TILE) / Math.abs(dy)) : Infinity;
  for (let guard = 0; guard < 64; guard++) {
    let t: number;
    if (tMX < tMY) { t = tMX; tMX += tDX; cx += stepX; } else { t = tMY; tMY += tDY; cy += stepY; }
    if (t >= maxD) return maxD;
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS || solidAt(cx, cy)) return t;
  }
  return maxD;
}

function distPointSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  let u = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const qx = ax + vx * u - px, qy = ay + vy * u - py;
  return Math.sqrt(qx * qx + qy * qy);
}
const angDiff = (a: number, b: number) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export function echoSampleAt(r: Recording, t: number): TickSample {
  const n = r.samples.length;
  return r.samples[Math.max(0, Math.min(n - 1, t))];
}

export class Sim {
  readonly lv: Level;
  t = 0;
  loopLen = LOOP_TICKS;
  agents: Agent[] = [];
  player: Agent;
  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  coreHp: number;
  coreMax: number;
  coreShielded = false;
  coreFireAngle = 0;
  coreFlash = 0;
  coreDmgThisLoop = 0;
  result: null | 'clear' | 'down' = null;
  rec: TickSample[] = [];
  inputs: InputFrame[] = [];
  events: SimEvent[] = [];
  kills = 0;
  private nextId = 1;
  private waveIdx = 0;
  readonly solidFn = (cx: number, cy: number) => this.isSolidTile(cx, cy);

  constructor(lv: Level, echoes: Recording[], levels: UpgradeLevels) {
    this.lv = lv;
    this.coreHp = this.coreMax = lv.coreHp;
    echoes.forEach((r, i) => this.agents.push(this.makeAgent(i, false, r.levels, r)));
    this.player = this.makeAgent(-1, true, levels, null);
    this.agents.push(this.player);
    for (const p of lv.placements) this.addEnemy(p.kind, p.x, p.y, 0, -1, p.spin || 0);
    this.updateShield();
  }

  private makeAgent(idx: number, player: boolean, levels: UpgradeLevels, rec: Recording | null): Agent {
    const st = agentStats(levels);
    const s0 = rec ? echoSampleAt(rec, 0) : null;
    const x = s0 ? s0.x : this.lv.spawn.x, y = s0 ? s0.y : this.lv.spawn.y;
    return {
      idx, player, x, y, px: x, py: y, angle: 0, hp: st.maxHp, maxHp: st.maxHp, inv: 0, alive: true, gone: false,
      fireCd: 6 + (idx + 1) % 4, interval: st.interval, dmg: st.dmg, dashT: 0, dashCd: 0, dashCdMax: st.dashCd, dashX: 1, dashY: 0, rec, aim: 0, downT: -1,
    };
  }

  addEnemy(kind: EnemyKind, x: number, y: number, born: number, owner = -1, spin = 0): Enemy {
    const sp = ENEMY_SPEC[kind];
    const e: Enemy = {
      id: this.nextId++, kind, x, y, px: x, py: y, r: sp.r, hp: sp.hp, maxHp: sp.hp, alive: true, angle: Math.PI, cd: 0, fuse: 0, stun: 0, vx: 0, vy: 0,
      born, owner, spin, beam: 0, flash: 0,
    };
    // stagger first shots so turrets in a row do not fire in unison
    e.cd = kind === 'turret' ? 50 + (e.id * 23) % 40 : kind === 'guard' ? 70 + (e.id * 17) % 30 : kind === 'factory' ? 80 : 0;
    if (kind === 'sentry') e.angle = (e.id * 1.3) % TAU;
    this.enemies.push(e);
    return e;
  }

  isSolidTile(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return true;
    return this.lv.solid[cy * COLS + cx] === 1;
  }
  hitsWall(x: number, y: number, r: number): boolean {
    const x0 = Math.floor((x - r) / TILE), x1 = Math.floor((x + r) / TILE), y0 = Math.floor((y - r) / TILE), y1 = Math.floor((y + r) / TILE);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      if (!this.isSolidTile(cx, cy)) continue;
      const nx = Math.max(cx * TILE, Math.min(x, cx * TILE + TILE)), ny = Math.max(cy * TILE, Math.min(y, cy * TILE + TILE));
      if ((nx - x) * (nx - x) + (ny - y) * (ny - y) < r * r) return true;
    }
    return false;
  }
  /** axis-separated move with wall sliding; the core is a round obstacle */
  move(o: { x: number; y: number }, dx: number, dy: number, r: number) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 6));
    const sx = dx / steps, sy = dy / steps;
    let blocked = false;
    for (let i = 0; i < steps; i++) {
      o.x += sx; if (this.hitsWall(o.x, o.y, r)) { o.x -= sx; blocked = true; }
      o.y += sy; if (this.hitsWall(o.x, o.y, r)) { o.y -= sy; blocked = true; }
    }
    const cx = this.lv.core.x, cy = this.lv.core.y, d = Math.hypot(o.x - cx, o.y - cy), min = CORE_R + r;
    if (d < min && d > 1e-6) { o.x = cx + (o.x - cx) / d * min; o.y = cy + (o.y - cy) / d * min; if (this.hitsWall(o.x, o.y, r)) { o.x -= sx; o.y -= sy; } }
    o.x = Math.max(r, Math.min(ARENA_W - r, o.x)); o.y = Math.max(r, Math.min(ARENA_H - r, o.y));
    return blocked;
  }
  los(ax: number, ay: number, bx: number, by: number): boolean {
    const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
    if (d < 1) return true;
    return castRay(ax, ay, dx / d, dy / d, d, this.solidFn) >= d - 1;
  }

  standing(a: Agent) { return a.alive && !a.gone; }
  nearestAgent(x: number, y: number, maxD = 1e9, needLos = false): Agent | null {
    let best: Agent | null = null, bd = maxD;
    for (const a of this.agents) {
      if (!this.standing(a)) continue;
      const d = Math.hypot(a.x - x, a.y - y);
      if (d < bd && (!needLos || this.los(x, y, a.x, a.y))) { bd = d; best = a; }
    }
    return best;
  }
  private updateShield() {
    const was = this.coreShielded;
    this.coreShielded = this.enemies.some(e => e.alive && e.kind === 'pylon');
    if (was && !this.coreShielded) this.events.push({ k: 'unshield', x: this.lv.core.x, y: this.lv.core.y });
  }

  // ───────── damage
  hurt(a: Agent) {
    if (!this.standing(a) || a.inv > 0 || a.dashT > 0 || this.result) return;
    a.hp--; a.inv = INV_TICKS;
    this.events.push({ k: 'hurt', x: a.x, y: a.y, who: a.idx });
    if (a.hp <= 0) { a.alive = false; a.downT = this.t; this.events.push({ k: 'down', x: a.x, y: a.y, who: a.idx }); }
  }
  private damageEnemy(e: Enemy, dmg: number, fromX: number, fromY: number): boolean {
    if (e.kind === 'guard') { // frontal shield: +-65 degrees around its facing
      const a = Math.atan2(fromY - e.y, fromX - e.x);
      if (Math.abs(angDiff(a, e.angle)) < 1.13) { this.events.push({ k: 'block', x: e.x + Math.cos(a) * e.r, y: e.y + Math.sin(a) * e.r }); return true; }
    }
    e.hp -= dmg; e.flash = 4;
    this.events.push({ k: 'hit', x: e.x, y: e.y, dmg, core: false });
    if (e.hp <= 0 && e.alive) { e.alive = false; this.kills++; this.events.push({ k: 'kill', x: e.x, y: e.y, kind: e.kind }); if (e.kind === 'pylon') this.updateShield(); }
    return true;
  }

  // ───────── main tick
  step(inp: InputFrame) {
    this.events = [];
    if (this.result) return;
    const t = this.t;
    // 1. echoes
    for (const a of this.agents) {
      a.px = a.x; a.py = a.y;
      if (a.player || !a.rec) continue;
      if (!a.alive || a.gone) continue;
      const n = a.rec.samples.length;
      if (t >= n) { // its recorded loop ended here
        if (a.rec.end === 'down') { a.alive = false; a.downT = t; this.events.push({ k: 'down', x: a.x, y: a.y, who: a.idx }); }
        else a.gone = true;
        continue;
      }
      const s = a.rec.samples[t];
      if (s.dash && a.dashT === 0) this.events.push({ k: 'dash', x: a.x, y: a.y, who: a.idx });
      a.x = s.x; a.y = s.y; a.angle = s.angle; a.dashT = s.dash ? 1 : 0;
    }
    // 2. live player
    const p = this.player;
    if (this.standing(p)) {
      let mx = inp.mx, my = inp.my;
      const ml = Math.hypot(mx, my); if (ml > 1) { mx /= ml; my /= ml; }
      if (p.dashCd > 0) p.dashCd--;
      if (inp.dash && p.dashCd === 0 && p.dashT === 0) {
        const dl = Math.hypot(mx, my);
        if (dl > 0.1) { p.dashX = mx / dl; p.dashY = my / dl; } else { p.dashX = Math.cos(p.angle); p.dashY = Math.sin(p.angle); }
        p.dashT = DASH_TICKS; p.dashCd = p.dashCdMax;
        this.events.push({ k: 'dash', x: p.x, y: p.y, who: -1 });
      }
      if (p.dashT > 0) { p.dashT--; this.move(p, p.dashX * DASH_SPEED, p.dashY * DASH_SPEED, BODY_R); p.angle = Math.atan2(p.dashY, p.dashX); }
      else if (Math.abs(mx) + Math.abs(my) > 1e-4) { this.move(p, mx * SPEED, my * SPEED, BODY_R); p.angle = Math.atan2(my, mx); }
    }
    this.inputs.push({ mx: inp.mx, my: inp.my, dash: inp.dash });
    this.rec.push({ x: p.x, y: p.y, angle: p.angle, dash: p.dashT > 0 });
    for (const a of this.agents) if (a.inv > 0) a.inv--;
    // 3. auto-fire
    for (const a of this.agents) {
      if (!this.standing(a)) continue;
      if (a.fireCd > 0) { a.fireCd--; continue; }
      const tg = this.pickTarget(a.x, a.y);
      if (!tg) continue;
      const ang = Math.atan2(tg.y - a.y, tg.x - a.x);
      a.aim = ang; a.fireCd = a.interval;
      this.bullets.push({ x: a.x + Math.cos(ang) * 16, y: a.y + Math.sin(ang) * 16, vx: Math.cos(ang) * SHOT_SPEED, vy: Math.sin(ang) * SHOT_SPEED, dmg: a.dmg, life: Math.ceil(RANGE / SHOT_SPEED) + 2, foe: false, r: 4, who: a.idx });
      this.events.push({ k: 'shot', x: a.x, y: a.y, a: ang, who: a.idx });
    }
    // 4. enemies, waves, core
    while (this.waveIdx < this.lv.waves.length && Math.round(this.lv.waves[this.waveIdx].t * 60) <= t) {
      const w = this.lv.waves[this.waveIdx++];
      const n = w.n ?? 1;
      for (let i = 0; i < n; i++) {
        const g = this.lv.gates[((w.gate ?? i) % Math.max(1, this.lv.gates.length))] || this.lv.core;
        const off = n > 1 && w.gate !== undefined ? (i - (n - 1) / 2) * 30 : 0;
        const e = this.addEnemy(w.kind, g.x + off, g.y, t);
        this.events.push({ k: 'spawn', x: e.x, y: e.y, kind: w.kind });
      }
    }
    for (const e of this.enemies) { e.px = e.x; e.py = e.y; if (e.alive) this.enemyAct(e); }
    this.separate();
    this.coreAct();
    // 5. bullets
    this.moveBullets();
    // 6. contact, sentry beams
    for (const e of this.enemies) {
      if (!e.alive || t - e.born < SPAWN_IN) continue;
      if (e.kind === 'drone' && e.stun === 0) {
        for (const a of this.agents) {
          if (!this.standing(a)) continue;
          const d = Math.hypot(a.x - e.x, a.y - e.y);
          if (d < e.r + BODY_R) {
            this.hurt(a);
            const ux = (e.x - a.x) / (d || 1), uy = (e.y - a.y) / (d || 1);
            e.vx = ux * 7; e.vy = uy * 7; e.stun = 24;
            break;
          }
        }
      }
      if (e.kind === 'sentry') {
        const ex = e.x + Math.cos(e.angle) * e.beam, ey = e.y + Math.sin(e.angle) * e.beam;
        for (const a of this.agents) if (this.standing(a) && distPointSeg(a.x, a.y, e.x, e.y, ex, ey) < BODY_R - 3) this.hurt(a);
      }
    }
    for (const e of this.enemies) if (e.flash > 0) e.flash--;
    if (this.coreFlash > 0) this.coreFlash--;
    if (this.t % 120 === 0) this.enemies = this.enemies.filter(e => e.alive || this.t - e.born < 2);
    this.t++;
    if (this.coreHp <= 0 && !this.result) { this.result = 'clear'; this.events.push({ k: 'clear', x: this.lv.core.x, y: this.lv.core.y }); }
    else if (!this.player.alive && !this.result) this.result = 'down';
  }

  /** nearest hostile in range with line of sight: enemies, pylons, and the core once its shield is down */
  pickTarget(x: number, y: number): { x: number; y: number } | null {
    const cand: [number, number, number][] = [];
    for (const e of this.enemies) {
      if (!e.alive || this.t - e.born < SPAWN_IN) continue;
      const d = Math.hypot(e.x - x, e.y - y) - e.r;
      if (d < RANGE) cand.push([d, e.x, e.y]);
    }
    if (!this.coreShielded && this.coreHp > 0) {
      const d = Math.hypot(this.lv.core.x - x, this.lv.core.y - y) - CORE_R;
      if (d < RANGE) cand.push([d + 40, this.lv.core.x, this.lv.core.y]); // threats nearby come first
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const [, cx, cy] of cand) if (this.los(x, y, cx, cy)) return { x: cx, y: cy };
    return null;
  }

  private enemyAct(e: Enemy) {
    const t = this.t;
    if (t - e.born < SPAWN_IN) return;
    if (e.stun > 0) { e.stun--; this.move(e, e.vx, e.vy, e.r); e.vx *= 0.85; e.vy *= 0.85; return; }
    switch (e.kind) {
      case 'drone': {
        const a = this.nearestAgent(e.x, e.y);
        if (!a) break;
        const dx = a.x - e.x, dy = a.y - e.y, d = Math.hypot(dx, dy) || 1;
        e.angle = Math.atan2(dy, dx);
        if (this.move(e, dx / d * 2.1, dy / d * 2.1, e.r)) this.move(e, -dy / d * 1.4, dx / d * 1.4, e.r);
        break;
      }
      case 'bomber': {
        if (e.fuse > 0) {
          e.fuse--;
          if (e.fuse === 0) {
            e.alive = false;
            this.events.push({ k: 'boom', x: e.x, y: e.y, r: 95 });
            for (const a of this.agents) if (this.standing(a) && Math.hypot(a.x - e.x, a.y - e.y) < 95 + BODY_R * 0.5) this.hurt(a);
          }
          break;
        }
        const a = this.nearestAgent(e.x, e.y);
        if (!a) break;
        const dx = a.x - e.x, dy = a.y - e.y, d = Math.hypot(dx, dy) || 1;
        e.angle = Math.atan2(dy, dx);
        if (d < 70) { e.fuse = 40; break; }
        if (this.move(e, dx / d * 2.7, dy / d * 2.7, e.r)) this.move(e, -dy / d * 1.8, dx / d * 1.8, e.r);
        break;
      }
      case 'turret': {
        const a = this.nearestAgent(e.x, e.y, 640, true);
        if (a) e.angle = Math.atan2(a.y - e.y, a.x - e.x);
        if (e.cd > 0) { e.cd--; break; }
        if (!a) break;
        this.enemyShot(e.x, e.y, e.angle, 4.2);
        e.cd = 80;
        break;
      }
      case 'guard': {
        const a = this.nearestAgent(e.x, e.y);
        if (!a) break;
        const want = Math.atan2(a.y - e.y, a.x - e.x);
        const dA = angDiff(want, e.angle);
        e.angle += Math.max(-0.035, Math.min(0.035, dA));
        const d = Math.hypot(a.x - e.x, a.y - e.y);
        if (d > 190) this.move(e, Math.cos(e.angle) * 1.1, Math.sin(e.angle) * 1.1, e.r);
        if (e.cd > 0) e.cd--;
        else if (d < 520 && this.los(e.x, e.y, a.x, a.y)) { for (const s of [-0.24, 0, 0.24]) this.enemyShot(e.x, e.y, e.angle + s, 4); e.cd = 110; }
        break;
      }
      case 'factory': {
        if (e.cd > 0) { e.cd--; break; }
        const kids = this.enemies.filter(k => k.alive && k.owner === e.id).length;
        if (kids < 3) { const k = this.addEnemy('drone', e.x, e.y + e.r + 6, t, e.id); this.events.push({ k: 'spawn', x: k.x, y: k.y, kind: 'drone' }); }
        e.cd = 150;
        break;
      }
      case 'sentry': {
        e.angle = (e.angle + e.spin + TAU) % TAU;
        e.beam = castRay(e.x, e.y, Math.cos(e.angle), Math.sin(e.angle), 1400, this.solidFn);
        break;
      }
      case 'pylon': break;
    }
  }
  private enemyShot(x: number, y: number, a: number, sp: number) {
    this.bullets.push({ x: x + Math.cos(a) * 22, y: y + Math.sin(a) * 22, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, dmg: 1, life: 400, foe: true, r: 7, who: -9 });
    this.events.push({ k: 'eshot', x, y });
  }
  private separate() {
    const mob = this.enemies.filter(e => e.alive && (e.kind === 'drone' || e.kind === 'bomber' || e.kind === 'guard') && this.t - e.born >= SPAWN_IN);
    for (let i = 0; i < mob.length; i++) for (let j = i + 1; j < mob.length; j++) {
      const a = mob[i], b = mob[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.r + b.r;
      if (d < min && d > 1e-6) { const push = (min - d) / 2, ux = dx / d, uy = dy / d; this.move(a, -ux * push, -uy * push, a.r); this.move(b, ux * push, uy * push, b.r); }
    }
  }
  private coreAct() {
    const f = this.lv.coreFire;
    if (!f || this.coreHp <= 0) return;
    const t = this.t - (f.start ?? 60);
    if (t < 0 || t % f.every) return;
    const { x, y } = this.lv.core;
    if (f.kind !== 'spiral') this.events.push({ k: 'coreFire', x, y });
    if (f.kind === 'ring') { for (let i = 0; i < f.n; i++) this.enemyShot(x, y, this.coreFireAngle + i * TAU / f.n, f.speed); this.coreFireAngle += 0.31; }
    else if (f.kind === 'spiral') { for (let i = 0; i < f.n; i++) this.enemyShot(x, y, this.coreFireAngle + i * TAU / f.n, f.speed); this.coreFireAngle += 0.42; }
    else { const a = this.nearestAgent(x, y); if (a) { const base = Math.atan2(a.y - y, a.x - x); for (let i = 0; i < f.n; i++) this.enemyShot(x, y, base + (i - (f.n - 1) / 2) * 0.2, f.speed); } }
    for (const b of this.bullets) if (b.foe && Math.hypot(b.x - x, b.y - y) < 30) { b.x = x + b.vx / Math.hypot(b.vx, b.vy) * (CORE_R + 6); b.y = y + b.vy / Math.hypot(b.vx, b.vy) * (CORE_R + 6); }
  }
  private moveBullets() {
    const core = this.lv.core;
    for (const b of this.bullets) {
      if (b.life <= 0) continue;
      const sub = b.foe ? 1 : 2;
      for (let s = 0; s < sub && b.life > 0; s++) {
        b.x += b.vx / sub; b.y += b.vy / sub;
        if (this.isSolidTile(Math.floor(b.x / TILE), Math.floor(b.y / TILE))) { b.life = 0; if (!b.foe) this.events.push({ k: 'block', x: b.x, y: b.y }); break; }
        if (b.foe) {
          for (const a of this.agents) {
            if (!this.standing(a)) continue;
            if (Math.hypot(a.x - b.x, a.y - b.y) < BODY_R - 2 + b.r) { if (a.dashT > 0) continue; this.hurt(a); b.life = 0; break; }
          }
        } else {
          for (const e of this.enemies) {
            if (!e.alive || this.t - e.born < SPAWN_IN) continue;
            if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + b.r) { this.damageEnemy(e, b.dmg, b.x - b.vx, b.y - b.vy); b.life = 0; break; }
          }
          if (b.life > 0 && this.coreHp > 0 && Math.hypot(core.x - b.x, core.y - b.y) < CORE_R + b.r) {
            b.life = 0;
            if (this.coreShielded) this.events.push({ k: 'block', x: b.x, y: b.y });
            else { this.coreHp -= b.dmg; this.coreDmgThisLoop += b.dmg; this.coreFlash = 3; this.events.push({ k: 'hit', x: b.x, y: b.y, dmg: b.dmg, core: true }); }
          }
        }
      }
      b.life--;
    }
    this.bullets = this.bullets.filter(b => b.life > 0);
  }

  toRecording(end: Recording['end'], levels: UpgradeLevels): Recording {
    return { samples: this.rec.slice(), end, levels };
  }

  /** compact state signature for determinism tests */
  hash(): string {
    const r = (v: number) => Math.round(v * 1000);
    return [this.t, r(this.player.x), r(this.player.y), this.coreHp.toFixed(2), this.agents.map(a => `${r(a.x)},${r(a.y)},${a.hp},${+a.alive}`).join(';'),
      this.enemies.filter(e => e.alive).map(e => `${e.kind[0]}${r(e.x)},${r(e.y)},${e.hp}`).join(';'), this.bullets.length].join('|');
  }
}
