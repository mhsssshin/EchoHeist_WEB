// Neon blueprint renderer (PRD §4): grid, laser glow, echo afterimages + footprint rings,
// drone FOV cones, timeline scrubber with per-echo tick pins, CRT/chromatic rewind transition.
import { ARENA_H, ARENA_W, BODY_R, COLS, ECHO_COLORS, PLAYER_COLOR, ROWS, TILE, type GadgetId, type Recording, type SimEvent, type TickSample } from '../game/types';
import type { Level } from '../game/level';
import { echoSampleAt, type Sim } from '../game/Simulation';
import { gadgetStats } from '../game/data/gadgets';
import { t, type LocKey } from '../game/data/locales';
import { agent, blit, droneBody, emitter, glow, vaultCore } from './Sprites';

export const HUD_TOP = 56;
export const TL_Y = 642; // timeline top
export const AS = (TL_Y - 6 - HUD_TOP) / ARENA_H; // arena scale (≈0.849)
export const AX = (1280 - ARENA_W * AS) / 2;
export const AY = HUD_TOP;
export const FONT = '"Chakra Petch", "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", Roboto, Arial, sans-serif';

const DOOR_COLORS: Record<string, string> = { A: '#FFB020', B: '#A78BFA', C: '#34D399', D: '#F472B6', E: '#60A5FA', F: '#FB923C', G: '#E879F9', H: '#A3E635' };
const LASER = '#FF2D55';
const G_COLORS: Record<GadgetId, string> = { dash: '#00F5FF', shield: '#C4B5FD', emp: '#FACC15', lure: '#34D399' };

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; kind: 'spark' | 'ring' | 'text' | 'dot'; r?: number; r1?: number; text?: string }

export interface ViewState {
  lv: Level;
  sim: Sim;
  echoes: Recording[];
  phase: string;
  loopIndex: number;
  maxLoops: number;
  hud: boolean; // top bar + timeline
  title?: boolean;
  replay?: boolean;
  rewind?: { k: number; recs: Recording[]; fromT: number; fresh: Recording | null } | null;
  death?: { k: number; cause: string } | null;
  clear?: { k: number } | null;
  hint?: { pts: { x: number; y: number; g?: string }[]; k: number } | null;
  labels: boolean;
  touch: boolean;
  chamberLabel: string;
  shards: number;
  readyPulse: number;
  paused: boolean;
}

export class CanvasRenderer {
  ctx: CanvasRenderingContext2D;
  private staticCv = document.createElement('canvas');
  private staticKey = '';
  private fxCv = document.createElement('canvas');
  private parts: Particle[] = [];
  private shake = 0;
  private time = 0;
  private echoCache = new WeakMap<Recording, { act: [number, number, GadgetId][]; trig: [number, GadgetId][] }>();
  scale = 1; dpr = 1;
  constructor(public canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d')!; }

  // ───────── events -> juice
  onEvents(evs: SimEvent[], sim: Sim) {
    for (const e of evs) {
      switch (e.k) {
        case 'gadget':
          if (e.g === 'emp') { this.ring(e.x, e.y, '#FACC15', 10, e.r || 140, 0.55); this.burst(e.x, e.y, '#FDE68A', 18, 5); this.shake = Math.max(this.shake, 6); }
          else if (e.g === 'lure') { for (let i = 0; i < 3; i++) this.ring(e.x, e.y, '#34D399', 6, (e.r || 220) * (0.4 + i * 0.3), 0.9 + i * 0.25); }
          else if (e.g === 'dash') this.burst(e.x, e.y, '#00F5FF', 10, 3);
          else if (e.g === 'shield' && e.who !== -2) this.ring(e.x, e.y, '#C4B5FD', 14, 46, 0.3);
          break;
        case 'vault': this.ring(e.x, e.y, '#FFD166', 8, 120, 0.5); this.ring(e.x, e.y, '#FFFFFF', 6, 70, 0.3); this.burst(e.x, e.y, '#FFD166', 32, 7); this.floatText(e.x, e.y - 40, t('secured'), '#FFD166'); this.shake = Math.max(this.shake, 4); break;
        case 'clear': this.ring(e.x, e.y, '#7CFFB2', 10, 900, 0.9); this.ring(e.x, e.y, '#FFFFFF', 10, 500, 0.6); this.burst(e.x, e.y, '#7CFFB2', 40, 8); break;
        case 'dead': this.burst(e.x, e.y, e.cause === 'laser' ? LASER : e.cause === 'drone' ? '#FFB020' : '#8899AA', 30, 6); this.shake = 10; break;
        case 'door': if (e.open) this.burst((e.x + 0.5) * TILE, (e.y + 0.5) * TILE, '#9AD7FF', 8, 2.5); break;
        case 'relay': this.floatText((e.x + 0.5) * TILE, (e.y + 0.2) * TILE, '+3s', '#FFD166'); this.ring((e.x + 0.5) * TILE, (e.y + 0.5) * TILE, '#FFD166', 8, 90, 0.5); break;
        case 'term': this.ring((e.x + 0.5) * TILE, (e.y + 0.5) * TILE, '#7CFFB2', 8, 160, 0.6); break;
        case 'spot': this.floatText(e.x, e.y - 34, '!', '#FF4D6D'); break;
        default: break;
      }
    }
    void sim;
  }
  private ring(x: number, y: number, color: string, r: number, r1: number, life: number) { this.parts.push({ x, y, vx: 0, vy: 0, life, max: life, color, size: 3, kind: 'ring', r, r1 }); }
  private burst(x: number, y: number, color: string, n: number, sp: number) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = sp * (0.4 + Math.random()); this.parts.push({ x, y, vx: Math.cos(a) * v * 60, vy: Math.sin(a) * v * 60, life: 0.4 + Math.random() * 0.4, max: 0.8, color, size: 2 + Math.random() * 2.5, kind: 'spark' }); }
  }
  private floatText(x: number, y: number, text: string, color: string) { this.parts.push({ x, y, vx: 0, vy: -40, life: 0.9, max: 0.9, color, size: 30, kind: 'text', text }); }
  sparkAt(x: number, y: number) {
    for (let i = 0; i < 2; i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 4; this.parts.push({ x, y, vx: Math.cos(a) * v * 60, vy: Math.sin(a) * v * 60, life: 0.18 + Math.random() * 0.2, max: 0.4, color: Math.random() < 0.5 ? '#FFFFFF' : '#FFB3C1', size: 1.5 + Math.random() * 2, kind: 'spark' }); }
  }

  // ───────── static layer (grid + walls), cached per level & resolution
  private buildStatic(lv: Level) {
    const key = `${lv.id}:${lv.name}:${this.scale}:${this.dpr}`;
    if (key === this.staticKey) return;
    this.staticKey = key;
    const k = this.scale * this.dpr * AS;
    const cv = this.staticCv; cv.width = Math.ceil(ARENA_W * k); cv.height = Math.ceil(ARENA_H * k);
    const g = cv.getContext('2d')!;
    g.setTransform(k, 0, 0, k, 0, 0);
    // seeded rng so the deck looks identical every visit
    let seed = (lv.id * 9301 + lv.name.length * 49297) % 233280 || 1;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const solid = (x: number, y: number) => x < 0 || y < 0 || x >= COLS || y >= ROWS || lv.solid[y * COLS + x] === 1;
    const pitSet = new Set([...lv.pits, ...lv.bridges].map(p => p.y * COLS + p.x));
    // floor: beveled deck plates
    g.fillStyle = '#060d1f'; g.fillRect(0, 0, ARENA_W, ARENA_H);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (solid(x, y) || pitSet.has(y * COLS + x)) continue;
      const px = x * TILE, py = y * TILE;
      const v = rnd() * 0.03;
      const fg = g.createLinearGradient(px, py, px + TILE, py + TILE);
      fg.addColorStop(0, `rgba(${14 + v * 200 | 0},${22 + v * 200 | 0},${38 + v * 200 | 0},1)`); fg.addColorStop(1, '#080d1a');
      g.fillStyle = fg; g.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      g.fillStyle = 'rgba(160,210,255,0.05)'; g.fillRect(px + 1, py + 1, TILE - 2, 1.5); g.fillRect(px + 1, py + 1, 1.5, TILE - 2);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px + 1, py + TILE - 2.5, TILE - 2, 1.5); g.fillRect(px + TILE - 2.5, py + 1, 1.5, TILE - 2);
      const r = rnd();
      if (r < 0.12) { // vent grille
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px + 16, py + 20, 32, 24);
        g.fillStyle = 'rgba(120,170,230,0.10)'; for (let i = 0; i < 5; i++) g.fillRect(px + 18, py + 22 + i * 4.5, 28, 1.5);
      } else if (r < 0.2) { // floor hatch
        g.strokeStyle = 'rgba(120,170,230,0.12)'; g.lineWidth = 1.5; g.strokeRect(px + 10, py + 10, TILE - 20, TILE - 20);
        g.fillStyle = 'rgba(255,176,32,0.18)'; g.fillRect(px + 10, py + 10, 6, 6); g.fillRect(px + TILE - 16, py + TILE - 16, 6, 6);
      } else if (r < 0.32) { // cable run
        g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 3; g.beginPath(); g.moveTo(px, py + 40); g.bezierCurveTo(px + 20, py + 34, px + 40, py + 48, px + TILE, py + 42); g.stroke();
      }
      // bolts
      g.fillStyle = 'rgba(150,190,240,0.16)';
      for (const [bx, by] of [[5, 5], [TILE - 6, 5], [5, TILE - 6], [TILE - 6, TILE - 6]]) { g.beginPath(); g.arc(px + bx, py + by, 1.4, 0, Math.PI * 2); g.fill(); }
    }
    // faint blueprint grid on top of the plates
    g.strokeStyle = 'rgba(80,170,255,0.035)'; g.lineWidth = 1;
    for (let x = 0; x <= ARENA_W; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, ARENA_H); g.stroke(); }
    for (let y = 0; y <= ARENA_H; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(ARENA_W, y); g.stroke(); }
    // ambient light pools
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const lx = rnd() * ARENA_W, ly = rnd() * ARENA_H, lr = 140 + rnd() * 160;
      const lg = g.createRadialGradient(lx, ly, 0, lx, ly, lr);
      lg.addColorStop(0, i % 3 === 0 ? 'rgba(120,80,255,0.07)' : 'rgba(0,180,255,0.07)'); lg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = lg; g.fillRect(lx - lr, ly - lr, lr * 2, lr * 2);
    }
    g.globalCompositeOperation = 'source-over';
    // pits: bottomless shafts with depth gradient + hazard lip
    for (const p of [...lv.pits, ...lv.bridges]) {
      const x = p.x * TILE, y = p.y * TILE;
      const pg = g.createRadialGradient(x + TILE / 2, y + TILE / 2, 2, x + TILE / 2, y + TILE / 2, TILE * 0.75);
      pg.addColorStop(0, '#000000'); pg.addColorStop(1, '#0b0f1c');
      g.fillStyle = pg; g.fillRect(x, y, TILE, TILE);
      g.save(); g.beginPath(); g.rect(x, y, TILE, TILE); g.clip();
      g.strokeStyle = 'rgba(255,80,110,0.07)'; g.lineWidth = 6;
      for (let d = -TILE; d < TILE * 2; d += 22) { g.beginPath(); g.moveTo(x + d, y); g.lineTo(x + d - TILE, y + TILE); g.stroke(); }
      g.restore();
      const isPit = (xx: number, yy: number) => pitSet.has(yy * COLS + xx);
      g.fillStyle = '#FFB020';
      const lip = (lx: number, ly: number, w: number, h: number) => { g.save(); g.beginPath(); g.rect(lx, ly, w, h); g.clip(); g.fillStyle = '#1a1406'; g.fillRect(lx, ly, w, h); g.fillStyle = '#E8A21C'; for (let q = -20; q < TILE + 20; q += 12) { g.beginPath(); g.moveTo(lx + q, ly); g.lineTo(lx + q + 6, ly); g.lineTo(lx + q + 6 - h, ly + h); g.lineTo(lx + q - h, ly + h); g.closePath(); g.fill(); } g.restore(); };
      if (!isPit(p.x, p.y - 1) && !solid(p.x, p.y - 1)) lip(x, y, TILE, 5);
      if (!isPit(p.x, p.y + 1) && !solid(p.x, p.y + 1)) lip(x, y + TILE - 5, TILE, 5);
      if (!isPit(p.x - 1, p.y) && !solid(p.x - 1, p.y)) lip(x, y, 5, TILE);
      if (!isPit(p.x + 1, p.y) && !solid(p.x + 1, p.y)) lip(x + TILE - 5, y, 5, TILE);
      // inner depth shadow on the top edge
      const sg = g.createLinearGradient(0, y, 0, y + 22); sg.addColorStop(0, 'rgba(0,0,0,0.8)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sg; g.fillRect(x, y, TILE, 22);
    }
    // wall shadows cast onto the floor (light from top-left)
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (solid(x, y)) continue;
      const px = x * TILE, py = y * TILE;
      if (solid(x, y - 1)) { const sg = g.createLinearGradient(0, py, 0, py + 20); sg.addColorStop(0, 'rgba(0,0,0,0.55)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.fillRect(px, py, TILE, 20); }
      if (solid(x - 1, y)) { const sg = g.createLinearGradient(px, 0, px + 16, 0); sg.addColorStop(0, 'rgba(0,0,0,0.45)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sg; g.fillRect(px, py, 16, TILE); }
    }
    // walls: raised armoured blocks — top face + south front face
    const FACE = 12;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (lv.solid[y * COLS + x]) {
      const px = x * TILE, py = y * TILE;
      const front = !solid(x, y + 1);
      const topH = front ? TILE - FACE : TILE;
      const wg = g.createLinearGradient(px, py, px + TILE * 0.6, py + TILE);
      wg.addColorStop(0, '#34507f'); wg.addColorStop(1, '#22385f');
      g.fillStyle = wg; g.fillRect(px, py, TILE, topH);
      const inner = !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || front ? 0 : 1;
      if (inner) { // deep wall mass: machinery panel
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(px + 6, py + 6, TILE - 12, TILE - 12);
        g.fillStyle = 'rgba(160,200,255,0.09)'; for (let i = 12; i < TILE - 8; i += 8) g.fillRect(px + 10, py + i, TILE - 20, 2);
      } else {
        g.fillStyle = 'rgba(200,230,255,0.16)'; g.fillRect(px + 3, py + 3, TILE - 6, 2); g.fillRect(px + 3, py + 3, 2, topH - 6);
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(px + 3, py + topH - 5, TILE - 6, 2); g.fillRect(px + TILE - 5, py + 3, 2, topH - 6);
        g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(px + 10, py + topH - 10); g.lineTo(px + 22, py + 10); g.moveTo(px + 30, py + topH - 10); g.lineTo(px + 42, py + 10); g.stroke();
      }
      if (front) {
        const fg = g.createLinearGradient(0, py + topH, 0, py + TILE);
        fg.addColorStop(0, '#16284a'); fg.addColorStop(1, '#070d1c');
        g.fillStyle = fg; g.fillRect(px, py + topH, TILE, FACE);
        g.fillStyle = 'rgba(79,216,255,0.35)'; for (let i = 6; i < TILE - 4; i += 14) g.fillRect(px + i, py + topH + 5, 6, 2);
      }
    }
    g.lineCap = 'round';
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (lv.solid[y * COLS + x]) {
      const px = x * TILE, py = y * TILE;
      const front = !solid(x, y + 1);
      const topB = front ? py + TILE - FACE : py + TILE;
      const edge = (x0: number, y0: number, x1: number, y1: number, bright = 1) => {
        g.strokeStyle = `rgba(45,212,255,${0.22 * bright})`; g.lineWidth = 7; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        g.strokeStyle = bright >= 1 ? '#5FE0FF' : 'rgba(95,224,255,0.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      };
      if (!solid(x, y - 1)) edge(px, py, px + TILE, py);
      if (front) edge(px, topB, px + TILE, topB);
      if (!solid(x - 1, y)) edge(px, py, px, topB, 0.7);
      if (!solid(x + 1, y)) edge(px + TILE, py, px + TILE, topB, 0.7);
    }
    // emitters
    for (const L of lv.lasers) {
      const cx = (L.x + 0.5) * TILE, cy = (L.y + 0.5) * TILE, a = L.angleDeg * Math.PI / 180;
      const es = emitter();
      g.save(); g.translate(cx, cy); g.rotate(a); g.drawImage(es.cv, -es.w / 2, -es.h / 2, es.w, es.h); g.restore();
      g.fillStyle = LASER; g.beginPath(); g.arc(cx + Math.cos(a) * 22, cy + Math.sin(a) * 22, 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + Math.cos(a) * 22, cy + Math.sin(a) * 22, 2.6, 0, Math.PI * 2); g.fill();
    }
  }

  // ───────── main draw
  draw(v: ViewState, dt: number, alpha: number) {
    this.time += dt;
    const ctx = this.ctx, k = this.scale * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#030816'; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    this.buildStatic(v.lv);
    // particles update
    for (const p of this.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.9; p.vy *= 0.9; }
    this.parts = this.parts.filter(p => p.life > 0);
    if (this.parts.length > 600) this.parts.splice(0, this.parts.length - 600);
    this.shake = Math.max(0, this.shake - dt * 40);
    const sx = (Math.random() - 0.5) * this.shake, sy = (Math.random() - 0.5) * this.shake;

    ctx.save();
    ctx.translate(AX + sx, AY + sy);
    ctx.drawImage(this.staticCv, 0, 0, ARENA_W * AS, ARENA_H * AS);
    ctx.scale(AS, AS);
    ctx.beginPath(); ctx.rect(0, 0, ARENA_W, ARENA_H); ctx.clip();
    this.drawWorld(v, alpha);
    ctx.restore();
    // arena frame
    ctx.strokeStyle = 'rgba(79,216,255,0.35)'; ctx.lineWidth = 2; ctx.strokeRect(AX - 1, AY - 1, ARENA_W * AS + 2, ARENA_H * AS + 2);

    if (v.rewind) this.drawRewindFx(v.rewind.k);
    if (v.death) { ctx.fillStyle = `rgba(255,40,80,${0.35 * (1 - v.death.k)})`; ctx.fillRect(AX, AY, ARENA_W * AS, ARENA_H * AS); this.bigText(t(v.death.cause === 'laser' ? 'zapped' : v.death.cause === 'drone' ? 'detected' : 'fell'), 640, 340, '#FF4D6D', 64, 1 - v.death.k * 0.6); }
    if (v.clear && v.clear.k < 1) { ctx.fillStyle = `rgba(200,255,230,${0.25 * (1 - v.clear.k)})`; ctx.fillRect(AX, AY, ARENA_W * AS, ARENA_H * AS); }
    if (v.hud) { this.drawTopHud(v); this.drawTimeline(v); }
    if (v.replay) this.drawReplayFrame(v);
  }

  /** Draw only the arena at an arbitrary transform (store covers). */
  renderArena(v: ViewState, k: number, ox: number, oy: number, dt = 1 / 60) {
    this.time += dt;
    for (const p of this.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.9; p.vy *= 0.9; }
    this.parts = this.parts.filter(p => p.life > 0);
    this.scale = k / AS; this.dpr = 1; this.buildStatic(v.lv);
    const ctx = this.ctx;
    ctx.setTransform(k, 0, 0, k, ox, oy);
    ctx.drawImage(this.staticCv, 0, 0, ARENA_W, ARENA_H);
    this.drawWorld(v, 1);
  }

  private drawWorld(v: ViewState, alpha: number) {
    const ctx = this.ctx, sim = v.sim, lv = v.lv, T = this.time;
    // wires pad -> door, terminal links
    ctx.lineWidth = 3; ctx.setLineDash([6, 10]);
    lv.pads.forEach((p, i) => {
      const on = sim.padOcc[i];
      for (const di of lv.padTargetsIdx[i]) {
        const d = lv.doors[di], col = DOOR_COLORS[d.id] || '#FFB020';
        ctx.strokeStyle = col; ctx.globalAlpha = on ? 0.85 : 0.3; ctx.lineDashOffset = on ? -T * 40 : 0;
        ctx.beginPath(); ctx.moveTo((p.x + 0.5) * TILE, (p.y + 0.5) * TILE); ctx.lineTo((d.x + 0.5) * TILE, (d.y + 0.5) * TILE); ctx.stroke();
      }
    });
    lv.termGroups.forEach((gr, gi) => {
      const done = sim.termDone[gi];
      ctx.strokeStyle = '#7CFFB2'; ctx.globalAlpha = done ? 0.8 : 0.3; ctx.lineDashOffset = -T * 30;
      for (let i = 0; i + 1 < gr.members.length; i++) { const a = lv.terminals[gr.members[i]], b = lv.terminals[gr.members[i + 1]]; ctx.beginPath(); ctx.moveTo((a.x + 0.5) * TILE, (a.y + 0.5) * TILE); ctx.lineTo((b.x + 0.5) * TILE, (b.y + 0.5) * TILE); ctx.stroke(); }
      for (const tg of gr.targets) { const d = lv.doors.find(dd => dd.id === tg); if (!d) continue; const a = lv.terminals[gr.members[0]]; ctx.beginPath(); ctx.moveTo((a.x + 0.5) * TILE, (a.y + 0.5) * TILE); ctx.lineTo((d.x + 0.5) * TILE, (d.y + 0.5) * TILE); ctx.stroke(); }
    });
    if (lv.switches.length && lv.bridges.length) {
      ctx.strokeStyle = '#38BDF8'; ctx.globalAlpha = sim.bridgeOn() ? 0.8 : 0.25; ctx.lineDashOffset = -T * 30;
      const b = lv.bridges[0];
      for (const s of lv.switches) { ctx.beginPath(); ctx.moveTo((s.x + 0.5) * TILE, (s.y + 0.5) * TILE); ctx.lineTo((b.x + 0.5) * TILE, (b.y + 0.5) * TILE); ctx.stroke(); }
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    // bridges
    const bOn = sim.bridgeOn();
    for (const b of lv.bridges) {
      const x = b.x * TILE, y = b.y * TILE;
      if (bOn) {
        const flick = sim.bridgeT < 60 ? (Math.sin(T * 30) > 0 ? 0.35 : 0.75) : 0.75;
        ctx.fillStyle = `rgba(56,189,248,${0.25 * flick + 0.15})`; ctx.fillRect(x + 2, y + 6, TILE - 4, TILE - 12);
        ctx.strokeStyle = `rgba(125,211,252,${flick})`; ctx.lineWidth = 2.5; ctx.strokeRect(x + 2, y + 6, TILE - 4, TILE - 12);
        ctx.fillStyle = `rgba(186,230,253,${0.4 * flick})`; for (let i = 10; i < TILE; i += 16) ctx.fillRect(x + i, y + 8, 3, TILE - 16);
      } else { ctx.strokeStyle = 'rgba(125,211,252,0.28)'; ctx.setLineDash([5, 6]); ctx.lineWidth = 2; ctx.strokeRect(x + 4, y + 8, TILE - 8, TILE - 16); ctx.setLineDash([]); }
    }
    // bridge timer bar
    if (bOn && sim.bridgeT < 240 && lv.bridges.length) {
      const b = lv.bridges[0];
      ctx.fillStyle = '#7DD3FC'; ctx.fillRect(b.x * TILE + 4, b.y * TILE - 8, (TILE * lv.bridges.length - 8) * (sim.bridgeT / 240), 5);
    }
    // pads
    lv.pads.forEach((p, i) => {
      const on = sim.padOcc[i], col = DOOR_COLORS[p.targets[0]] || '#FFB020';
      const cx = (p.x + 0.5) * TILE, cy = (p.y + 0.5) * TILE;
      ctx.save();
      ctx.shadowColor = col; ctx.shadowBlur = on ? 24 : 6;
      ctx.fillStyle = on ? col : 'rgba(10,20,40,0.9)'; ctx.globalAlpha = on ? 0.55 : 1;
      this.roundRect(cx - 24, cy - 24, 48, 48, 8); ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = col; ctx.lineWidth = 3; this.roundRect(cx - 24, cy - 24, 48, 48, 8); ctx.stroke();
      ctx.lineWidth = 2; this.roundRect(cx - 14, cy - 14, 28, 28, 5); ctx.stroke();
      ctx.restore();
      if (on) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6; blit(ctx, glow(col), cx, cy, 0, 1.8); ctx.restore(); }
      if (!on && v.labels && lv.id === 1 && v.loopIndex === 1) { // first chamber: bouncing "stand here" arrow
        const by = cy - 54 + Math.sin(T * 6) * 6; ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(cx - 14, by - 12); ctx.lineTo(cx + 14, by - 12); ctx.lineTo(cx, by + 6); ctx.closePath(); ctx.fill();
      }
    });
    // switches
    for (const s of lv.switches) {
      const cx = (s.x + 0.5) * TILE, cy = (s.y + 0.5) * TILE;
      const on = sim.bodies.some(b => Math.floor(b.x / TILE) === s.x && Math.floor(b.y / TILE) === s.y);
      ctx.save(); ctx.shadowColor = '#38BDF8'; ctx.shadowBlur = on ? 22 : 6;
      ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 3; ctx.fillStyle = on ? 'rgba(56,189,248,0.5)' : 'rgba(10,20,40,0.9)';
      ctx.beginPath(); ctx.arc(cx, cy, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#BAE6FD'; ctx.beginPath(); ctx.moveTo(cx + 3, cy - 14); ctx.lineTo(cx - 8, cy + 3); ctx.lineTo(cx, cy + 3); ctx.lineTo(cx - 3, cy + 14); ctx.lineTo(cx + 8, cy - 3); ctx.lineTo(cx, cy - 3); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    // terminals
    lv.terminals.forEach((tm, i) => {
      const gi = lv.termGroups.findIndex(g => g.members.includes(i));
      const cx = (tm.x + 0.5) * TILE, cy = (tm.y + 0.5) * TILE, on = sim.termOcc[i], done = sim.termDone[gi];
      ctx.save(); ctx.shadowColor = '#7CFFB2'; ctx.shadowBlur = on || done ? 20 : 5;
      ctx.fillStyle = done ? 'rgba(124,255,178,0.45)' : on ? 'rgba(124,255,178,0.22)' : 'rgba(10,20,40,0.9)';
      ctx.strokeStyle = '#7CFFB2'; ctx.lineWidth = 3;
      this.roundRect(cx - 22, cy - 22, 44, 44, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#7CFFB2'; ctx.font = `700 22px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(lv.terminals.filter((_, j) => j <= i && lv.termGroups[gi]?.members.includes(j)).length), cx, cy + 1);
      ctx.restore();
      const prog = done ? 1 : (sim.termHold[gi] || 0) / 60;
      if (prog > 0) { ctx.strokeStyle = '#EFFFF5'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog); ctx.stroke(); }
    });
    // relays
    lv.relays.forEach((r, i) => {
      if (sim.relayTaken[i]) return;
      const cx = (r.x + 0.5) * TILE, cy = (r.y + 0.5) * TILE, s = 1 + Math.sin(T * 4) * 0.08;
      ctx.save(); ctx.shadowColor = '#FFD166'; ctx.shadowBlur = 18; ctx.strokeStyle = '#FFD166'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, 18 * s, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - 11); ctx.moveTo(cx, cy); ctx.lineTo(cx + 8, cy + 4); ctx.stroke();
      ctx.fillStyle = '#FFD166'; ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('+3s', cx, cy + 36);
      ctx.restore();
    });
    // doors
    lv.doors.forEach((d, i) => {
      const open = sim.doorOpen[i], col = DOOR_COLORS[d.id] || '#FFB020';
      const x = d.x * TILE, y = d.y * TILE;
      ctx.save();
      if (!open) {
        ctx.shadowColor = col; ctx.shadowBlur = 14;
        ctx.fillStyle = 'rgba(25,12,8,0.95)'; ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
        ctx.beginPath(); ctx.rect(x + 2, y + 2, TILE - 4, TILE - 4); ctx.clip();
        ctx.strokeStyle = col; ctx.lineWidth = 7; ctx.globalAlpha = 0.85;
        for (let q = -TILE; q < TILE * 2; q += 18) { ctx.beginPath(); ctx.moveTo(x + q, y); ctx.lineTo(x + q + TILE, y + TILE); ctx.stroke(); }
        ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.strokeRect(x + 3, y + 3, TILE - 6, TILE - 6);
      } else {
        ctx.strokeStyle = col; ctx.globalAlpha = 0.45; ctx.lineWidth = 2; ctx.setLineDash([4, 6]); ctx.strokeRect(x + 4, y + 4, TILE - 8, TILE - 8); ctx.setLineDash([]);
        ctx.globalAlpha = 0.9; ctx.fillStyle = col;
        if (d.orientation === 'V') { ctx.fillRect(x + 4, y + 2, TILE - 8, 6); ctx.fillRect(x + 4, y + TILE - 8, TILE - 8, 6); }
        else { ctx.fillRect(x + 2, y + 4, 6, TILE - 8); ctx.fillRect(x + TILE - 8, y + 4, 6, TILE - 8); }
      }
      ctx.restore();
      if (d.mode === 'all') { const need = lv.pads.filter((_, pi) => lv.padTargetsIdx[pi].includes(i)); const have = need.filter(p => sim.padOcc[lv.pads.indexOf(p)]).length; this.smallText(`${have}/${need.length}`, x + TILE / 2, y - 10, col); }
    });
    // exit gate
    {
      const ex = (lv.exit.x + 0.5) * TILE, ey = (lv.exit.y + 0.5) * TILE, live = sim.carrying;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = live ? 0.8 : 0.3; blit(ctx, glow('#7CFFB2'), ex, ey, 0, live ? 2 : 1.2); ctx.restore();
      ctx.save(); ctx.shadowColor = '#7CFFB2'; ctx.shadowBlur = live ? 30 : 8;
      ctx.strokeStyle = live ? '#7CFFB2' : 'rgba(124,255,178,0.45)'; ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) { const r = 12 + i * 8 + (live ? Math.sin(T * 6 - i) * 2 : 0); ctx.globalAlpha = 1 - i * 0.25; ctx.beginPath(); ctx.arc(ex, ey, r, T * (i % 2 ? -2 : 2), T * (i % 2 ? -2 : 2) + Math.PI * 1.5); ctx.stroke(); }
      ctx.restore();
    }
    // vault
    if (!sim.carrying) this.drawVault((lv.vault.x + 0.5) * TILE, (lv.vault.y + 0.5) * TILE, 1);
    // hint path
    if (v.hint && v.hint.k > 0) this.drawHint(v.hint.pts, v.hint.k);
    // lasers
    let blocked = false;
    for (const b of sim.beams) {
      if (!b.on) {
        ctx.strokeStyle = 'rgba(255,45,85,0.18)'; ctx.setLineDash([3, 9]); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke(); ctx.setLineDash([]);
        continue;
      }
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,45,85,0.22)'; ctx.lineWidth = 16; ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,45,85,0.7)'; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = '#FFE4EA'; ctx.lineWidth = 2; ctx.stroke();
      ctx.globalAlpha = 0.8; blit(ctx, glow(LASER), b.x0, b.y0, 0, 0.6); blit(ctx, glow(LASER), b.x1, b.y1, 0, 0.5 + Math.random() * 0.15);
      ctx.restore();
      if (b.blockedByShield) { blocked = true; this.sparkAt(b.x1, b.y1); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(b.x1, b.y1, 6 + Math.random() * 3, 0, Math.PI * 2); ctx.fill(); }
    }
    this.lastBlocked = blocked;
    // lures
    for (const l of sim.lures) {
      ctx.strokeStyle = 'rgba(52,211,153,0.6)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { const r = ((T * 60 + i * 30) % 90) + 8; ctx.globalAlpha = 1 - r / 98; ctx.beginPath(); ctx.arc(l.x, l.y, r, 0, Math.PI * 2); ctx.stroke(); }
      ctx.globalAlpha = 1; ctx.fillStyle = '#34D399'; ctx.beginPath(); ctx.arc(l.x, l.y, 6, 0, Math.PI * 2); ctx.fill();
    }
    // drones
    sim.drones.forEach((d, i) => {
      const def = lv.drones[i];
      const x = d.px + (d.x - d.px) * alpha, y = d.py + (d.y - d.py) * alpha;
      const range = (def.range ?? 4) * TILE, half = def.fovDeg * Math.PI / 360;
      const stunned = d.stun > 0, lured = d.lureT > 0;
      if (!stunned) {
        const col = d.seeing ? 'rgba(255,60,90,' : lured ? 'rgba(52,211,153,' : 'rgba(255,214,102,';
        // occluded cone: march rays
        ctx.beginPath(); ctx.moveTo(x, y);
        const N = 28;
        for (let k = 0; k <= N; k++) {
          const a = d.angle - half + (2 * half * k) / N;
          const dist = this.coneRay(sim, x, y, Math.cos(a), Math.sin(a), range);
          ctx.lineTo(x + Math.cos(a) * dist, y + Math.sin(a) * dist);
        }
        ctx.closePath();
        const gr = ctx.createRadialGradient(x, y, 10, x, y, range);
        gr.addColorStop(0, col + (d.seeing ? '0.42)' : '0.26)')); gr.addColorStop(1, col + '0.04)');
        ctx.fillStyle = gr; ctx.fill();
        ctx.strokeStyle = col + '0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
        if (lured) { ctx.strokeStyle = 'rgba(52,211,153,0.5)'; ctx.setLineDash([4, 6]); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(d.lx, d.ly); ctx.stroke(); ctx.setLineDash([]); }
      }
      const eye = stunned ? '#6b7280' : d.seeing ? '#FF4D6D' : lured ? '#34D399' : '#FFD166';
      ctx.save(); ctx.translate(x, y + (stunned ? 0 : Math.sin(T * 3 + i) * 1.5));
      ctx.rotate(d.angle);
      const db = droneBody(); ctx.drawImage(db.cv, -db.w / 2, -db.h / 2, db.w, db.h);
      // rotors
      for (let r = 0; r < 4; r++) {
        const a = Math.PI / 4 + r * Math.PI / 2, rx = Math.cos(a) * 22, ry = Math.sin(a) * 22;
        ctx.fillStyle = stunned ? 'rgba(160,170,190,0.35)' : 'rgba(200,215,240,0.22)';
        ctx.beginPath(); ctx.arc(rx, ry, 9, 0, Math.PI * 2); ctx.fill();
        if (stunned) { ctx.strokeStyle = 'rgba(200,210,230,0.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(rx - 8, ry); ctx.lineTo(rx + 8, ry); ctx.stroke(); }
        else { ctx.strokeStyle = 'rgba(230,240,255,0.55)'; ctx.lineWidth = 1.5; const sp = T * 40 + r; ctx.beginPath(); ctx.moveTo(rx + Math.cos(sp) * 8, ry + Math.sin(sp) * 8); ctx.lineTo(rx - Math.cos(sp) * 8, ry - Math.sin(sp) * 8); ctx.stroke(); }
      }
      // sensor eye
      ctx.fillStyle = '#05070c'; ctx.beginPath(); ctx.arc(7, 0, 6.5, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = eye; ctx.shadowBlur = stunned ? 0 : 14;
      ctx.fillStyle = eye; ctx.beginPath(); ctx.arc(8, 0, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(9.2, -1.3, 1.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      if (!stunned) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = d.seeing ? 0.7 : 0.35; blit(ctx, glow(eye), x + Math.cos(d.angle) * 8, y + Math.sin(d.angle) * 8, 0, 0.7); ctx.restore(); }
      if (stunned) {
        ctx.strokeStyle = '#FACC15'; ctx.lineWidth = 2;
        for (let s = 0; s < 3; s++) { const a = T * 9 + s * 2.1; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12); ctx.lineTo(x + Math.cos(a + 0.4) * 26, y + Math.sin(a + 0.4) * 26); ctx.stroke(); }
        this.smallText((d.stun / 60).toFixed(1) + 's', x, y - 32, '#FACC15');
      } else if (d.alert > 0) {
        ctx.strokeStyle = '#FF4D6D'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, d.alert)); ctx.stroke();
      }
    });
    // bodies: echoes then player
    const t0 = sim.t;
    const rw = v.rewind;
    (rw ? rw.recs : v.echoes).forEach((r, i) => {
      let tt = t0;
      if (rw) tt = Math.round(rw.fromT * (1 - rw.k));
      const s = echoSampleAt(r, Math.max(0, tt));
      const sp = echoSampleAt(r, Math.max(0, tt - 1));
      const ia = rw ? 1 : alpha;
      this.drawBody(r, tt, sp.x + (s.x - sp.x) * ia, sp.y + (s.y - sp.y) * ia, s, ECHO_COLORS[i % ECHO_COLORS.length], String(i + 1), false);
    });
    if (rw && rw.fresh) {
      const tt = Math.round(rw.fromT * (1 - rw.k));
      const s = echoSampleAt(rw.fresh, Math.max(0, tt));
      this.drawBody(rw.fresh, tt, s.x, s.y, s, ECHO_COLORS[rw.recs.length % ECHO_COLORS.length], String(rw.recs.length + 1), false);
    } else if (!rw) {
      const px = sim.px + (sim.x - sim.px) * alpha, py = sim.py + (sim.y - sim.py) * alpha;
      const sample: TickSample = { x: px, y: py, angle: sim.angle, gadgetActive: sim.shieldActive || sim.dashing, gadgetTrigger: false, gadgetType: sim.shieldActive ? 'shield' : sim.dashing ? 'dash' : sim.equipped };
      const fake: Recording = { samples: sim.rec, tailShield: 0, levels: sim.levels };
      if (v.death) { /* player exploded */ } else this.drawBody(fake, sim.t, px, py, sample, v.replay ? '#FFFFFF' : PLAYER_COLOR, '', true);
      if (sim.carrying && !v.death && !v.replay) { // escape guide toward the exit
        const ex = (lv.exit.x + 0.5) * TILE, ey = (lv.exit.y + 0.5) * TILE, dx = ex - px, dy = ey - py, dd = Math.hypot(dx, dy);
        if (dd > 120) {
          const ang = Math.atan2(dy, dx), r0 = 46 + Math.sin(this.time * 8) * 5;
          ctx.save(); ctx.translate(px + Math.cos(ang) * r0, py + Math.sin(ang) * r0); ctx.rotate(ang);
          ctx.shadowColor = '#7CFFB2'; ctx.shadowBlur = 12; ctx.fillStyle = '#7CFFB2';
          ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -10); ctx.lineTo(-2, 0); ctx.lineTo(-6, 10); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      }
      if (sim.carrying && !v.death) this.drawVault(px + Math.cos(this.time * 3) * 30, py + Math.sin(this.time * 3) * 30, 0.55);
      if (v.phase === 'ready' && !v.title && !v.replay && !v.paused) {
        const a = 0.55 + 0.45 * Math.sin(v.readyPulse * 5);
        ctx.strokeStyle = `rgba(0,245,255,${a})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py, 34 + Math.sin(v.readyPulse * 5) * 4, 0, Math.PI * 2); ctx.stroke();
        this.labelPlate(t('ready'), px, py - 60, '#00F5FF', 24);
      }
    }
    // chamber 01 floor markers (≤4-word visual cues, PRD §2.3)
    if (v.labels && lv.labels) for (const L of lv.labels) {
      if (L.loop === 1 && v.loopIndex !== 1) continue;
      if (L.loop === 2 && v.loopIndex < 2) continue;
      this.labelPlate(t(L.key as LocKey), (L.x + 0.5) * TILE, (L.y + 0.5) * TILE, L.loop === 1 ? '#FFB020' : '#7CFFB2', 26);
    }
    // particles
    for (const p of this.parts) {
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
        ctx.strokeStyle = p.color; ctx.lineWidth = p.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }
      else if (p.kind === 'ring') { const r = p.r! + (p.r1! - p.r!) * (1 - a); ctx.strokeStyle = p.color; ctx.globalAlpha = a * 0.9; ctx.lineWidth = 2 + 4 * a; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke(); }
      else if (p.kind === 'text') {
        const age = p.max - p.life, pop = age < 0.1 ? 0.6 + age * 6 : age < 0.18 ? 1.2 - (age - 0.1) * 2.5 : 1;
        ctx.globalAlpha = Math.min(1, a * 1.6); ctx.font = `700 ${Math.round(p.size * pop)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tx = Math.max(120, Math.min(ARENA_W - 120, p.x));
        ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(2,6,16,0.9)'; ctx.strokeText(p.text!, tx, p.y);
        ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 12; ctx.fillText(p.text!, tx, p.y); ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
  }
  lastBlocked = false;

  private coneRay(sim: Sim, x: number, y: number, dx: number, dy: number, maxD: number) {
    // coarse march is plenty for drawing
    for (let d = 8; d < maxD; d += 8) { if (sim.isSolidTile(Math.floor((x + dx * d) / TILE), Math.floor((y + dy * d) / TILE))) return d; }
    return maxD;
  }

  private drawVault(x: number, y: number, s: number) {
    const ctx = this.ctx, T = this.time;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    if (s >= 1) { // pedestal + orbit ring
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(3, 26, 22, 7, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,209,102,0.45)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.lineDashOffset = -T * 20;
      ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6 + Math.sin(T * 4) * 0.15;
    blit(ctx, glow('#FFB020'), 0, 0, 0, 1.6);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const bob = Math.sin(T * 2.5) * 3;
    blit(ctx, vaultCore(), 0, bob, Math.sin(T * 1.3) * 0.25, 1);
    ctx.restore();
  }

  private drawBody(r: Recording, tt: number, x: number, y: number, s: TickSample, color: string, label: string, isPlayer: boolean) {
    const ctx = this.ctx;
    const n = r.samples.length;
    // footprint rings (every 20 ticks, fade over 80)
    for (let k = Math.floor(tt / 20) * 20; k > tt - 80 && k >= 0; k -= 20) {
      if (k >= n || k > tt) continue;
      const sm = r.samples[k], age = (tt - k) / 80;
      ctx.strokeStyle = color; ctx.globalAlpha = 0.35 * (1 - age); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sm.x, sm.y, 10 + age * 14, 0, Math.PI * 2); ctx.stroke();
    }
    // afterimages
    for (let k = 3; k >= 1; k--) {
      const idx = Math.min(n - 1, tt - k * 4);
      if (idx < 0 || n === 0) continue;
      const sm = r.samples[idx];
      if (Math.hypot(sm.x - x, sm.y - y) < 2) continue;
      ctx.globalAlpha = 0.07 * k;
      blit(ctx, agent(color, true), sm.x, sm.y, sm.angle, 0.95);
    }
    ctx.globalAlpha = 1;
    const isShield = s.gadgetActive && s.gadgetType === 'shield';
    const isDash = s.gadgetActive && s.gadgetType === 'dash';
    // ground glow
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = isPlayer ? 0.55 : 0.35;
    blit(ctx, glow(color), x, y, 0, isPlayer ? 1.25 : 0.95); ctx.restore();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(s.angle);
    if (!isPlayer) { ctx.globalAlpha = 0.78 + Math.sin(this.time * 20 + tt) * 0.08; }
    const spr = agent(color, !isPlayer);
    ctx.scale(1.18, 1.18);
    ctx.drawImage(spr.cv, -spr.w / 2, -spr.h / 2, spr.w, spr.h);
    ctx.globalAlpha = 1;
    if (isShield) {
      const hw = gadgetStats('shield', r.levels.shield).halfWidth;
      ctx.shadowColor = '#C4B5FD'; ctx.shadowBlur = 20;
      ctx.strokeStyle = 'rgba(196,181,253,0.95)'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(20, -hw); ctx.quadraticCurveTo(28, 0, 20, hw); ctx.stroke();
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.stroke();
    }
    if (isDash) { ctx.strokeStyle = color; ctx.globalAlpha = 0.6; ctx.lineWidth = 4; for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(-BODY_R - i * 10, -8 + i * 4); ctx.lineTo(-BODY_R - i * 10 - 18, -8 + i * 4); ctx.stroke(); } }
    ctx.restore();
    if (label) { // echo number badge above the head
      const bx = x, by = y - BODY_R - 13;
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(bx, by, 9, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx - 4, by + 7); ctx.lineTo(bx + 4, by + 7); ctx.lineTo(bx, by + 12); ctx.closePath(); ctx.fillStyle = color; ctx.fill();
      ctx.fillStyle = '#FFFFFF'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, bx, by + 1);
    }
    // scanline flicker on echoes
    if (!isPlayer) { ctx.fillStyle = 'rgba(255,255,255,0.22)'; const sy = ((this.time * 60 + tt) % 36) - 18; ctx.fillRect(x - BODY_R, y + sy, BODY_R * 2, 1.5); }
  }

  private drawHint(pts: { x: number; y: number; g?: string }[], k: number) {
    const ctx = this.ctx;
    ctx.save(); ctx.globalAlpha = Math.min(1, k * 2);
    ctx.strokeStyle = '#E0FBFF'; ctx.lineWidth = 5; ctx.setLineDash([2, 14]); ctx.lineCap = 'round'; ctx.lineDashOffset = -this.time * 40;
    ctx.shadowColor = '#00F5FF'; ctx.shadowBlur = 12;
    ctx.beginPath(); pts.forEach((p, i) => { const x = (p.x + 0.5) * TILE, y = (p.y + 0.5) * TILE; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
    ctx.setLineDash([]);
    let n = 0;
    for (const p of pts) if (p.g) { n++; const x = (p.x + 0.5) * TILE, y = (p.y + 0.5) * TILE; ctx.fillStyle = G_COLORS[p.g as GadgetId] || '#fff'; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#041021'; ctx.font = `700 16px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.g === 'wait' ? '…' : String(n), x, y + 1); }
    const last = pts[pts.length - 1];
    if (last) { ctx.strokeStyle = '#E0FBFF'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc((last.x + 0.5) * TILE, (last.y + 0.5) * TILE, 20, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }

  private labelPlate(text: string, x: number, y: number, color: string, size: number) {
    const ctx = this.ctx;
    ctx.font = `700 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 28;
    const cx = Math.max(w / 2 + 70, Math.min(ARENA_W - w / 2 - 70, x));
    ctx.fillStyle = 'rgba(3,10,28,0.85)'; this.roundRect(cx - w / 2, y - size * 0.75, w, size * 1.5, 10); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 2.5; this.roundRect(cx - w / 2, y - size * 0.75, w, size * 1.5, 10); ctx.stroke();
    ctx.fillStyle = color; ctx.fillText(text, cx, y + 1);
  }
  private smallText(text: string, x: number, y: number, color: string) {
    const ctx = this.ctx; ctx.font = `700 18px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y);
  }
  private bigText(text: string, x: number, y: number, color: string, size: number, a: number) {
    const ctx = this.ctx; ctx.save(); ctx.globalAlpha = a; ctx.font = `700 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = color; ctx.shadowBlur = 24; ctx.fillStyle = color; ctx.fillText(text, x, y); ctx.restore();
  }
  private roundRect(x: number, y: number, w: number, h: number, r: number) {
    const ctx = this.ctx; ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  // ───────── HUD (canvas part; buttons are DOM)
  private drawTopHud(v: ViewState) {
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(0, 0, 0, HUD_TOP); g.addColorStop(0, 'rgba(6,16,40,0.98)'); g.addColorStop(1, 'rgba(6,16,40,0.85)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1280, HUD_TOP - 4);
    ctx.fillStyle = 'rgba(79,216,255,0.35)'; ctx.fillRect(0, HUD_TOP - 5, 1280, 1.5);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = `700 22px ${FONT}`; ctx.fillStyle = '#9FDFFF';
    ctx.fillText(v.chamberLabel, 18, 27);
    // loop pips
    const x0 = 18 + Math.min(330, ctx.measureText(v.chamberLabel).width) + 22;
    ctx.font = `700 20px ${FONT}`; ctx.fillStyle = '#E6F7FF';
    const lt = `${t('loop')} ${Math.min(v.loopIndex, v.maxLoops)}/${v.maxLoops}`;
    ctx.fillText(lt, x0, 27);
    const px0 = x0 + ctx.measureText(lt).width + 14;
    for (let i = 0; i < v.maxLoops; i++) {
      const used = i < v.echoes.length, cur = i === v.echoes.length;
      const col = used ? ECHO_COLORS[i % ECHO_COLORS.length] : cur ? PLAYER_COLOR : 'rgba(255,255,255,0.18)';
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(px0 + i * 22, 27, cur ? 8 : 7, 0, Math.PI * 2); ctx.fill();
      if (cur) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    }
    // big timer (center)
    const sim = v.sim;
    const remain = Math.max(0, (sim.loopLen - sim.t) / 60);
    const urgent = v.phase === 'running' && remain <= 2;
    ctx.textAlign = 'center'; ctx.font = `700 36px ${FONT}`;
    ctx.fillStyle = urgent ? (Math.sin(this.time * 14) > 0 ? '#FF4D6D' : '#FFD0D8') : v.phase === 'ready' ? '#7FA8C9' : '#FFFFFF';
    ctx.shadowColor = urgent ? '#FF4D6D' : '#00F5FF'; ctx.shadowBlur = 12;
    ctx.fillText(remain.toFixed(1) + 's', 640, 28);
    ctx.shadowBlur = 0;
    // shards (left of DOM buttons)
    ctx.textAlign = 'right'; ctx.font = `700 20px ${FONT}`; ctx.fillStyle = '#C4B5FD';
    ctx.fillText(`◆ ${v.shards}`, 800, 28);
  }

  private echoInfo(r: Recording) {
    let c = this.echoCache.get(r);
    if (c) return c;
    const act: [number, number, GadgetId][] = [], trig: [number, GadgetId][] = [];
    let st = -1;
    r.samples.forEach((s, i) => {
      if (s.gadgetTrigger) trig.push([i, s.gadgetType]);
      if (s.gadgetActive && s.gadgetType === 'shield') { if (st < 0) st = i; }
      else if (st >= 0) { act.push([st, i, 'shield']); st = -1; }
    });
    if (st >= 0) act.push([st, r.samples.length + r.tailShield, 'shield']);
    c = { act, trig }; this.echoCache.set(r, c);
    return c;
  }

  private drawTimeline(v: ViewState) {
    const ctx = this.ctx, sim = v.sim;
    const X0 = 150, X1 = 990, Y0 = TL_Y, H = 720 - TL_Y - 6;
    ctx.fillStyle = 'rgba(6,16,40,0.95)'; this.roundRect(X0 - 70, Y0, X1 - X0 + 130, H, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(79,216,255,0.35)'; ctx.lineWidth = 1.5; this.roundRect(X0 - 70, Y0, X1 - X0 + 130, H, 10); ctx.stroke();
    const maxT = Math.max(sim.loopLen, 480);
    const xOf = (tk: number) => X0 + (X1 - X0) * Math.min(1, tk / maxT);
    // second ticks
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.font = `700 16px ${FONT}`;
    for (let s = 0; s <= maxT / 60; s++) {
      const x = xOf(s * 60);
      ctx.fillStyle = 'rgba(159,223,255,0.25)'; ctx.fillRect(x, Y0 + 6, 1, H - 25);
      ctx.fillStyle = s * 60 === 480 && maxT > 480 ? '#FFD166' : '#8FB8D6'; ctx.fillText(s + 's', x, Y0 + H - 19);
    }
    // lanes
    const lanes = v.echoes.length + 1;
    const laneH = Math.min(11, (H - 28) / lanes);
    const ly = (i: number) => Y0 + 6 + i * laneH;
    v.echoes.forEach((r, i) => {
      const col = ECHO_COLORS[i % ECHO_COLORS.length], info = this.echoInfo(r), y = ly(i);
      ctx.fillStyle = col; ctx.globalAlpha = 0.45; ctx.fillRect(X0, y + laneH / 2 - 1.5, xOf(r.samples.length) - X0, 3);
      ctx.globalAlpha = 0.25; ctx.setLineDash([3, 4]); ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(xOf(r.samples.length), y + laneH / 2); ctx.lineTo(X1, y + laneH / 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 0.95;
      for (const [a, b] of info.act) { ctx.fillStyle = '#C4B5FD'; ctx.fillRect(xOf(a), y + 1, Math.max(2, xOf(b) - xOf(a)), laneH - 2); }
      for (const [tk, g] of info.trig) this.pin(xOf(tk), y, laneH, g === 'shield' ? '#C4B5FD' : G_COLORS[g], col);
      ctx.globalAlpha = 1;
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X0 - 14, y + laneH / 2, Math.min(5, laneH / 2), 0, Math.PI * 2); ctx.fill();
    });
    // live lane
    const y = ly(v.echoes.length);
    ctx.fillStyle = PLAYER_COLOR; ctx.fillRect(X0, y + laneH / 2 - 2, xOf(sim.t) - X0, 4);
    for (const tr of sim.triggers) this.pin(xOf(tr.t), y, laneH, G_COLORS[tr.g], PLAYER_COLOR);
    ctx.fillStyle = PLAYER_COLOR; ctx.beginPath(); ctx.arc(X0 - 14, y + laneH / 2, Math.min(6, laneH / 2 + 1), 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    // cursor
    const cx = xOf(v.rewind ? v.rewind.fromT * (1 - v.rewind.k) : sim.t);
    ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = '#00F5FF'; ctx.shadowBlur = 10; ctx.fillRect(cx - 1.5, Y0 + 3, 3, H - 20); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(cx - 7, Y0 + 2); ctx.lineTo(cx + 7, Y0 + 2); ctx.lineTo(cx, Y0 + 10); ctx.closePath(); ctx.fill();
  }
  private pin(x: number, y: number, h: number, col: string, ring: string) {
    const ctx = this.ctx;
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x - 5, y - 2); ctx.lineTo(x + 5, y - 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ring; ctx.lineWidth = 1; ctx.stroke();
  }

  private drawRewindFx(k: number) {
    const ctx = this.ctx, cv = this.canvas;
    // chromatic aberration: re-draw the frame shifted with additive red/cyan tints
    const fx = this.fxCv;
    if (fx.width !== cv.width || fx.height !== cv.height) { fx.width = cv.width; fx.height = cv.height; }
    const f = fx.getContext('2d')!;
    const amp = 10 * Math.sin(Math.PI * k) + 2;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const [col, dx] of [['#ff0040', amp], ['#00e5ff', -amp]] as [string, number][]) {
      f.globalCompositeOperation = 'source-over'; f.clearRect(0, 0, fx.width, fx.height);
      f.drawImage(cv, 0, 0);
      f.globalCompositeOperation = 'multiply'; f.fillStyle = col; f.fillRect(0, 0, fx.width, fx.height);
      f.globalCompositeOperation = 'destination-in'; f.drawImage(cv, 0, 0);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.45; ctx.drawImage(fx, dx * this.dpr * this.scale, 0);
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.restore();
    // CRT horizontal scanlines + rolling bar + tint
    ctx.fillStyle = 'rgba(0,10,30,0.25)';
    for (let y = 0; y < 720; y += 4) ctx.fillRect(0, y, 1280, 2);
    const by = (k * 2.5 % 1) * 720;
    ctx.fillStyle = 'rgba(180,240,255,0.12)'; ctx.fillRect(0, by, 1280, 40);
    ctx.fillStyle = `rgba(0,245,255,${0.10 * Math.sin(Math.PI * k)})`; ctx.fillRect(0, 0, 1280, 720);
    for (let i = 0; i < 6; i++) { const y = Math.random() * 720; ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, y, 1280, 1 + Math.random() * 3); }
    this.bigText('◀◀ ' + t('rewind'), 640, 360, '#E0FBFF', 56, 0.95 * Math.min(1, k * 6, (1 - k) * 5));
  }

  private drawReplayFrame(v: ViewState) {
    const ctx = this.ctx;
    ctx.strokeStyle = '#FF4D6D'; ctx.lineWidth = 4;
    const m = 30, L = 46, x0 = AX + m, y0 = AY + m, x1 = AX + ARENA_W * AS - m, y1 = AY + ARENA_H * AS - m;
    for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]] as number[][]) { ctx.beginPath(); ctx.moveTo(x, y + sy * L); ctx.lineTo(x, y); ctx.lineTo(x + sx * L, y); ctx.stroke(); }
    if (Math.sin(this.time * 6) > 0) { ctx.fillStyle = '#FF4D6D'; ctx.beginPath(); ctx.arc(x0 + 24, y0 + 30, 9, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#FFFFFF'; ctx.font = `700 24px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t('masterReplay'), x0 + 42, y0 + 30);
    ctx.textAlign = 'right'; ctx.fillText(`${v.echoes.length + 1} × ECHO`, x1 - 10, y0 + 30);
  }
}
