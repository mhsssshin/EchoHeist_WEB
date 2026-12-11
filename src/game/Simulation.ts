// Deterministic 60 Hz tick simulator (PRD §7.1). One Sim = one loop of one chamber.
// The Sim never reads a clock: it only advances through step(input), one fixed tick at a time,
// so Echo replays are identical at any render frame rate.
//
// Per-tick order (strict, PRD §7.1):
//  1. apply every Echo's samples[t] (position, shield, one-shot gadget triggers)
//  2. live player input + wall/door collision
//  3. pads / sync terminals / bridge switches -> doors & bridge
//  4. laser raycasts (walls, closed doors, Prism Shield segments)
//  5. drones: patrol, EMP stun, lure, FOV raycast
//  6. hit (restart this loop) / relay / vault / extraction
import {
  ARENA_H, ARENA_W, BODY_HALF, BODY_R, COLS, LOOP_TICKS, RELAY_TICKS, ROWS, SPEED, TILE,
  type GadgetId, type GadgetLevels, type InputFrame, type Recording, type SimEvent, type TickSample,
} from './types';
import type { Level } from './level';
import { gadgetStats } from './data/gadgets';

export interface BodyNow { x: number; y: number; px: number; py: number; angle: number; shield: boolean; halfW: number; trigger: boolean; g: GadgetId; player: boolean; idx: number }
export interface DroneState { x: number; y: number; px: number; py: number; angle: number; wp: number; stun: number; lureT: number; lx: number; ly: number; alert: number; seeing: boolean }
export interface Beam { x0: number; y0: number; x1: number; y1: number; on: boolean; blockedByShield: boolean }

const TAU = Math.PI * 2;
const angDiff = (a: number, b: number) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

/** Distance along the ray to the first solid cell (Amanatides & Woo grid traversal). */
export function castRay(ox: number, oy: number, dx: number, dy: number, maxD: number, solidAt: (cx: number, cy: number) => boolean, skipStart = true): number {
  let cx = Math.floor(ox / TILE), cy = Math.floor(oy / TILE);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDX = dx !== 0 ? Math.abs(TILE / dx) : Infinity, tDY = dy !== 0 ? Math.abs(TILE / dy) : Infinity;
  let tMX = dx !== 0 ? ((dx > 0 ? (cx + 1) * TILE - ox : ox - cx * TILE) / Math.abs(dx)) : Infinity;
  let tMY = dy !== 0 ? ((dy > 0 ? (cy + 1) * TILE - oy : oy - cy * TILE) / Math.abs(dy)) : Infinity;
  if (!skipStart && solidAt(cx, cy)) return 0;
  for (let guard = 0; guard < 64; guard++) {
    let t: number;
    if (tMX < tMY) { t = tMX; tMX += tDX; cx += stepX; } else { t = tMY; tMY += tDY; cy += stepY; }
    if (t >= maxD) return maxD;
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS || solidAt(cx, cy)) return t;
  }
  return maxD;
}

/** Ray (o + d*t) vs segment ab -> t or Infinity. */
function raySeg(ox: number, oy: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number): number {
  const ex = bx - ax, ey = by - ay;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return Infinity;
  const t = ((ax - ox) * ey - (ay - oy) * ex) / den;
  const u = ((ax - ox) * dy - (ay - oy) * dx) / den;
  return t > 0 && u >= 0 && u <= 1 ? t : Infinity;
}

function distPointSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  let u = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const qx = ax + vx * u - px, qy = ay + vy * u - py;
  return Math.sqrt(qx * qx + qy * qy);
}

export function echoSampleAt(r: Recording, t: number): TickSample & { shieldTail: boolean } {
  const n = r.samples.length;
  if (t < n) return { ...r.samples[t], shieldTail: false };
  const last = r.samples[n - 1];
  const on = last.gadgetActive && last.gadgetType === 'shield' && t - n < r.tailShield;
  return { ...last, gadgetTrigger: false, gadgetActive: on, shieldTail: on };
}

export class Sim {
  readonly lv: Level;
  readonly echoes: Recording[];
  readonly levels: GadgetLevels;
  readonly available: GadgetId[];
  t = 0;
  loopLen = LOOP_TICKS;
  // live player
  x: number; y: number; px: number; py: number; angle = 0;
  equipped: GadgetId;
  cd: Record<GadgetId, number> = { dash: 0, shield: 0, emp: 0, lure: 0 };
  dashT = 0; dashA = 0; shieldT = 0;
  carrying = false;
  relayTaken: boolean[];
  result: null | 'clear' | 'dead' = null;
  cause: '' | 'laser' | 'drone' | 'fall' = '';
  // world
  doorOpen: boolean[]; padOcc: boolean[]; termOcc: boolean[];
  termHold: number[]; termDone: boolean[];
  bridgeT = 0;
  drones: DroneState[];
  lures: { x: number; y: number; t: number; r: number }[] = [];
  beams: Beam[] = [];
  bodies: BodyNow[] = [];
  /** recording of this loop (samples[t] = state at the end of tick t) */
  rec: TickSample[] = [];
  inputs: InputFrame[] = [];
  events: SimEvent[] = [];
  /** set when the player triggered a gadget on this tick (timeline pins) */
  triggers: { t: number; g: GadgetId }[] = [];

  constructor(lv: Level, echoes: Recording[], levels: GadgetLevels, available: GadgetId[]) {
    this.lv = lv; this.echoes = echoes; this.levels = { ...levels };
    this.available = available.length ? available : ['dash'];
    this.equipped = this.available[0];
    this.x = this.px = (lv.spawn.x + 0.5) * TILE; this.y = this.py = (lv.spawn.y + 0.5) * TILE;
    this.doorOpen = lv.doors.map(d => d.invert);
    this.padOcc = lv.pads.map(() => false);
    this.termOcc = lv.terminals.map(() => false);
    this.termHold = lv.termGroups.map(() => 0);
    this.termDone = lv.termGroups.map(() => false);
    this.relayTaken = lv.relays.map(() => false);
    this.drones = lv.drones.map(d => {
      const x = (d.waypoints[0].x + 0.5) * TILE, y = (d.waypoints[0].y + 0.5) * TILE;
      const n = d.waypoints[1 % d.waypoints.length];
      const angle = d.waypoints.length === 1 ? (d.faceDeg || 0) * Math.PI / 180 : Math.atan2((n.y + 0.5) * TILE - y, (n.x + 0.5) * TILE - x);
      return { x, y, px: x, py: y, angle, wp: 1 % d.waypoints.length, stun: 0, lureT: 0, lx: 0, ly: 0, alert: 0, seeing: false };
    });
    this.computeBeams();
  }

  get shieldActive() { return this.shieldT > 0; }
  get dashing() { return this.dashT > 0; }
  get done() { return this.result !== null || this.t >= this.loopLen; }

  isSolidTile(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return true;
    const i = cy * COLS + cx;
    if (this.lv.solid[i]) return true;
    const d = this.lv.doorIdx[i];
    return d >= 0 && !this.doorOpen[d];
  }
  private solidFn = (cx: number, cy: number) => this.isSolidTile(cx, cy);

  bridgeOn() { return this.bridgeT > 0; }
  pitAt(x: number, y: number) {
    const cx = Math.floor(x / TILE), cy = Math.floor(y / TILE);
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return false;
    const p = this.lv.pit[cy * COLS + cx];
    return p === 1 || (p === 2 && !this.bridgeOn());
  }

  /** Axis-separated box move against walls and closed doors. */
  private move(dx: number, dy: number) {
    const h = BODY_HALF;
    if (dx !== 0) {
      let nx = this.x + dx;
      const y0 = Math.floor((this.y - h) / TILE), y1 = Math.floor((this.y + h - 1e-6) / TILE);
      if (dx > 0) {
        const cx = Math.floor((nx + h - 1e-6) / TILE);
        for (let cy = y0; cy <= y1; cy++) if (this.isSolidTile(cx, cy)) { nx = Math.min(nx, cx * TILE - h); }
      } else {
        const cx = Math.floor((nx - h) / TILE);
        for (let cy = y0; cy <= y1; cy++) if (this.isSolidTile(cx, cy)) { nx = Math.max(nx, (cx + 1) * TILE + h); }
      }
      this.x = nx;
    }
    if (dy !== 0) {
      let ny = this.y + dy;
      const x0 = Math.floor((this.x - h) / TILE), x1 = Math.floor((this.x + h - 1e-6) / TILE);
      if (dy > 0) {
        const cy = Math.floor((ny + h - 1e-6) / TILE);
        for (let cx = x0; cx <= x1; cx++) if (this.isSolidTile(cx, cy)) { ny = Math.min(ny, cy * TILE - h); }
      } else {
        const cy = Math.floor((ny - h) / TILE);
        for (let cx = x0; cx <= x1; cx++) if (this.isSolidTile(cx, cy)) { ny = Math.max(ny, (cy + 1) * TILE + h); }
      }
      this.y = ny;
    }
    this.x = Math.max(h, Math.min(ARENA_W - h, this.x));
    this.y = Math.max(h, Math.min(ARENA_H - h, this.y));
  }

  private playerOverlapsTile(tx: number, ty: number) {
    const h = BODY_HALF;
    return this.x + h > tx * TILE && this.x - h < (tx + 1) * TILE && this.y + h > ty * TILE && this.y - h < (ty + 1) * TILE;
  }

  private trigger(g: GadgetId, x: number, y: number, angle: number, lvl: GadgetLevels, who: number) {
    const st = gadgetStats(g, lvl[g]);
    if (g === 'emp') {
      for (const d of this.drones) if (Math.hypot(d.x - x, d.y - y) <= st.radius + 12) { d.stun = Math.max(d.stun, st.duration); d.alert = 0; d.lureT = 0; }
      this.events.push({ k: 'gadget', g, x, y, who, r: st.radius });
    } else if (g === 'lure') {
      let lx = x + Math.cos(angle) * 64, ly = y + Math.sin(angle) * 64;
      const cx = Math.floor(lx / TILE), cy = Math.floor(ly / TILE);
      if (this.isSolidTile(cx, cy)) { lx = x; ly = y; }
      this.lures.push({ x: lx, y: ly, t: st.duration, r: st.radius });
      for (const d of this.drones) if (d.stun <= 0 && Math.hypot(d.x - lx, d.y - ly) <= st.radius) { d.lureT = st.duration; d.lx = lx; d.ly = ly; d.alert = 0; }
      this.events.push({ k: 'gadget', g, x: lx, y: ly, who, r: st.radius });
    } else this.events.push({ k: 'gadget', g, x, y, who });
  }

  step(inp: InputFrame) {
    if (this.done) return;
    const t = this.t;
    this.events = [];
    this.inputs.push({ mx: inp.mx, my: inp.my, gadget: inp.gadget, select: inp.select ?? null });
    // ---- 1. echoes
    const bodies: BodyNow[] = [];
    for (let i = 0; i < this.echoes.length; i++) {
      const r = this.echoes[i];
      const s = echoSampleAt(r, t);
      const prev = t > 0 ? echoSampleAt(r, t - 1) : s;
      const halfW = gadgetStats('shield', r.levels.shield).halfWidth;
      bodies.push({ x: s.x, y: s.y, px: prev.x, py: prev.y, angle: s.angle, shield: s.gadgetActive && s.gadgetType === 'shield', halfW, trigger: s.gadgetTrigger, g: s.gadgetType, player: false, idx: i });
      if (s.gadgetTrigger && (s.gadgetType === 'emp' || s.gadgetType === 'lure')) this.trigger(s.gadgetType, s.x, s.y, s.angle, r.levels, i);
      else if (s.gadgetTrigger) this.events.push({ k: 'gadget', g: s.gadgetType, x: s.x, y: s.y, who: i });
    }
    // ---- 2. live player
    this.px = this.x; this.py = this.y;
    if (inp.select && this.available.includes(inp.select)) this.equipped = inp.select;
    let trig = false;
    let mx = inp.mx, my = inp.my;
    const ml = Math.sqrt(mx * mx + my * my);
    if (ml > 1) { mx /= ml; my /= ml; }
    if (this.dashT > 0) {
      const st = gadgetStats('dash', this.levels.dash);
      const v = st.dist / st.duration;
      this.move(Math.cos(this.dashA) * v, Math.sin(this.dashA) * v);
      this.dashT--;
    } else {
      const sp = SPEED * (this.shieldT > 0 ? 0.45 : 1);
      if (ml > 1e-4) { if (this.shieldT <= 0) this.angle = Math.atan2(my, mx); this.move(mx * sp, my * sp); }
    }
    if (inp.gadget && this.equipped === 'shield' && this.shieldT > 0) {
      this.shieldT = 0; // pressing again lowers the shield early (cooldown keeps running)
      this.events.push({ k: 'gadget', g: 'shield', x: this.x, y: this.y, who: -2 });
    } else if (inp.gadget) {
      const g = this.equipped;
      if (this.cd[g] <= 0) {
        const st = gadgetStats(g, this.levels[g]);
        this.cd[g] = st.cooldown; trig = true;
        this.triggers.push({ t, g });
        if (g === 'dash') { this.dashT = st.duration; this.dashA = this.angle; this.events.push({ k: 'gadget', g, x: this.x, y: this.y, who: -1 }); }
        else if (g === 'shield') { this.shieldT = st.duration; this.events.push({ k: 'gadget', g, x: this.x, y: this.y, who: -1 }); }
        else this.trigger(g, this.x, this.y, this.angle, this.levels, -1);
      }
    }
    const pHalfW = gadgetStats('shield', this.levels.shield).halfWidth;
    bodies.push({ x: this.x, y: this.y, px: this.px, py: this.py, angle: this.angle, shield: this.shieldT > 0, halfW: pHalfW, trigger: trig, g: this.equipped, player: true, idx: -1 });
    this.bodies = bodies;
    // ---- 3. pads, terminals, switches -> doors, bridge
    const inTile = (b: BodyNow, tx: number, ty: number) => b.x >= tx * TILE && b.x < (tx + 1) * TILE && b.y >= ty * TILE && b.y < (ty + 1) * TILE;
    this.lv.pads.forEach((p, i) => {
      const occ = bodies.some(b => inTile(b, p.x, p.y));
      if (occ !== this.padOcc[i]) this.events.push({ k: 'pad', on: occ, x: p.x, y: p.y });
      this.padOcc[i] = occ;
    });
    this.lv.terminals.forEach((p, i) => { this.termOcc[i] = bodies.some(b => inTile(b, p.x, p.y)); });
    this.lv.termGroups.forEach((g, gi) => {
      if (this.termDone[gi]) return;
      if (g.members.every(m => this.termOcc[m])) { this.termHold[gi]++; if (this.termHold[gi] >= 60) { this.termDone[gi] = true; const tm = this.lv.terminals[g.members[0]]; this.events.push({ k: 'term', x: tm.x, y: tm.y }); } }
      else this.termHold[gi] = 0;
    });
    let bridgeHeld = false;
    for (const s of this.lv.switches) if (bodies.some(b => inTile(b, s.x, s.y))) bridgeHeld = true;
    this.lv.termGroups.forEach((g, gi) => { if (this.termDone[gi] && g.targets.includes('bridge')) bridgeHeld = true; });
    const wasOn = this.bridgeT > 0;
    if (bridgeHeld) this.bridgeT = 240; else if (this.bridgeT > 0) this.bridgeT--;
    if (wasOn !== this.bridgeT > 0) this.events.push({ k: 'bridge', on: this.bridgeT > 0 });
    this.lv.doors.forEach((d, i) => {
      const ps = this.lv.pads.map((_, pi) => pi).filter(pi => this.lv.padTargetsIdx[pi].includes(i));
      let active = ps.length > 0 && (d.mode === 'all' ? ps.every(pi => this.padOcc[pi]) : ps.some(pi => this.padOcc[pi]));
      this.lv.termGroups.forEach((g, gi) => { if (this.termDone[gi] && g.targets.includes(d.id)) active = true; });
      let open = d.invert ? !active : active;
      if (!open && this.playerOverlapsTile(d.x, d.y)) open = true; // a door never closes on the live player
      if (open !== this.doorOpen[i]) this.events.push({ k: 'door', open, x: d.x, y: d.y });
      this.doorOpen[i] = open;
    });
    // ---- 4. lasers
    this.computeBeams();
    if (this.result === null) for (const b of this.beams) {
      if (b.on && distPointSeg(this.x, this.y, b.x0, b.y0, b.x1, b.y1) < BODY_R - 2) { this.die('laser'); break; }
    }
    // ---- 5. drones
    for (let i = 0; i < this.drones.length; i++) {
      const d = this.drones[i], def = this.lv.drones[i];
      d.px = d.x; d.py = d.y;
      if (d.stun > 0) { d.stun--; d.alert = 0; d.seeing = false; continue; }
      if (d.lureT > 0) { d.lureT--; d.angle = Math.atan2(d.ly - d.y, d.lx - d.x); }
      else if (d.alert > 0 && d.seeing) {
        // spotted: turn to the player and close in (PRD: chase on detection)
        const dx = this.x - d.x, dy = this.y - d.y, dist = Math.sqrt(dx * dx + dy * dy), sp = def.speed / 60 * 1.25;
        d.angle = Math.atan2(dy, dx);
        if (dist > BODY_R + 20) {
          const nx = d.x + dx / dist * sp, ny = d.y + dy / dist * sp;
          if (!this.isSolidTile(Math.floor(nx / TILE), Math.floor(ny / TILE))) { d.x = nx; d.y = ny; }
        }
      }
      else if (def.waypoints.length === 1) {
        // sentry: holds its post (returns to it after a chase) and sweeps its gaze
        const tx = (def.waypoints[0].x + 0.5) * TILE, ty = (def.waypoints[0].y + 0.5) * TILE;
        const dx = tx - d.x, dy = ty - d.y, dist = Math.sqrt(dx * dx + dy * dy), sp = def.speed / 60;
        if (dist > sp) { d.x += dx / dist * sp; d.y += dy / dist * sp; d.angle = Math.atan2(dy, dx); }
        else { d.x = tx; d.y = ty; d.angle = ((def.faceDeg || 0) + (def.sweepDeg || 0) * Math.sin(this.t * Math.PI * 2 / 240)) * Math.PI / 180; }
      } else {
        const wp = def.waypoints[d.wp];
        const tx = (wp.x + 0.5) * TILE, ty = (wp.y + 0.5) * TILE;
        const dx = tx - d.x, dy = ty - d.y, dist = Math.sqrt(dx * dx + dy * dy), sp = def.speed / 60;
        if (dist <= sp) { d.x = tx; d.y = ty; d.wp = (d.wp + 1) % def.waypoints.length; }
        else { d.x += dx / dist * sp; d.y += dy / dist * sp; d.angle = Math.atan2(dy, dx); }
      }
      // vision (live player only; echoes are holograms)
      const range = (def.range ?? 4) * TILE;
      const vx = this.x - d.x, vy = this.y - d.y, vd = Math.sqrt(vx * vx + vy * vy);
      let sees = false;
      if (this.dashT <= 0 && vd < range && Math.abs(angDiff(Math.atan2(vy, vx), d.angle)) <= (def.fovDeg * Math.PI / 360)) {
        sees = castRay(d.x, d.y, vx / vd, vy / vd, vd, this.solidFn) >= vd - 1e-6;
      }
      if (vd < BODY_R + 14 && this.dashT <= 0) sees = true;
      if (sees && !d.seeing) this.events.push({ k: 'spot', x: d.x, y: d.y });
      d.seeing = sees;
      d.alert = sees ? d.alert + 1 / 36 : Math.max(0, d.alert - 1 / 36);
      if (d.alert >= 1 && this.result === null) this.die('drone');
    }
    for (const l of this.lures) l.t--;
    this.lures = this.lures.filter(l => l.t > 0);
    // ---- 6. pits, pickups, extraction
    if (this.result === null && this.pitAt(this.x, this.y)) this.die('fall');
    if (this.result === null) {
      this.lv.relays.forEach((r, i) => {
        if (!this.relayTaken[i] && Math.hypot((r.x + 0.5) * TILE - this.x, (r.y + 0.5) * TILE - this.y) < 30) {
          this.relayTaken[i] = true; this.loopLen = RELAY_TICKS; this.events.push({ k: 'relay', x: r.x, y: r.y });
        }
      });
      const vx = (this.lv.vault.x + 0.5) * TILE, vy = (this.lv.vault.y + 0.5) * TILE;
      if (!this.carrying && Math.hypot(vx - this.x, vy - this.y) < 30) { this.carrying = true; this.events.push({ k: 'vault', x: vx, y: vy }); }
      const ex = (this.lv.exit.x + 0.5) * TILE, ey = (this.lv.exit.y + 0.5) * TILE;
      if (this.carrying && Math.hypot(ex - this.x, ey - this.y) < 30) { this.result = 'clear'; this.events.push({ k: 'clear', x: ex, y: ey }); }
    }
    // ---- record
    this.rec.push({ x: this.x, y: this.y, angle: this.angle, gadgetActive: this.shieldT > 0 || this.dashT > 0, gadgetTrigger: trig, gadgetType: this.shieldT > 0 ? 'shield' : (this.dashT > 0 ? 'dash' : this.equipped) });
    if (trig) this.rec[this.rec.length - 1].gadgetType = this.equipped;
    for (const g of Object.keys(this.cd) as GadgetId[]) if (this.cd[g] > 0) this.cd[g]--;
    if (this.shieldT > 0) this.shieldT--;
    this.t++;
  }

  private die(cause: 'laser' | 'drone' | 'fall') {
    this.result = 'dead'; this.cause = cause;
    this.events.push({ k: 'dead', cause, x: this.x, y: this.y });
  }

  computeBeams() {
    const shields: { ax: number; ay: number; bx: number; by: number }[] = [];
    const bs = this.bodies.length ? this.bodies : [];
    for (const b of bs) if (b.shield) {
      const cx = b.x + Math.cos(b.angle) * 20, cy = b.y + Math.sin(b.angle) * 20;
      const nx = -Math.sin(b.angle) * b.halfW, ny = Math.cos(b.angle) * b.halfW;
      shields.push({ ax: cx - nx, ay: cy - ny, bx: cx + nx, by: cy + ny });
    }
    this.beams = this.lv.lasers.map(L => {
      const a = L.angleDeg * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
      const ox = (L.x + 0.5) * TILE, oy = (L.y + 0.5) * TILE;
      let on = true;
      if (L.cycleSec) { const c = Math.round(L.cycleSec * 60); on = ((this.t + Math.round((L.phase || 0) * 60)) % c) < c / 2; }
      let d = castRay(ox, oy, dx, dy, 3000, this.solidFn);
      let blocked = false;
      for (const s of shields) { const ts = raySeg(ox, oy, dx, dy, s.ax, s.ay, s.bx, s.by); if (ts < d) { d = ts; blocked = true; } }
      return { x0: ox + dx * TILE * 0.5, y0: oy + dy * TILE * 0.5, x1: ox + dx * d, y1: oy + dy * d, on, blockedByShield: blocked && on };
    });
  }

  /** The finished loop as an Echo recording (the echo keeps a running shield up after an early rewind). */
  toRecording(): Recording {
    const samples = this.rec.length ? this.rec.slice() : [{ x: this.x, y: this.y, angle: this.angle, gadgetActive: false, gadgetTrigger: false, gadgetType: this.equipped }];
    return { samples, tailShield: this.shieldT, levels: { ...this.levels } };
  }

  /** Compact hash of the full state (determinism tests). */
  hash(): string {
    const r = (v: number) => Math.round(v * 1000);
    const parts = [this.t, r(this.x), r(this.y), r(this.angle), this.doorOpen.map(Number).join(''), this.bridgeT, this.termHold.join(','), this.result || '-',
      this.drones.map(d => [r(d.x), r(d.y), r(d.angle), d.stun, d.lureT, r(d.alert)].join(':')).join('|'),
      this.beams.map(b => [r(b.x1), r(b.y1), +b.on].join(':')).join('|'),
      this.bodies.map(b => [r(b.x), r(b.y), +b.shield].join(':')).join('|')];
    return parts.join(';');
  }
}
