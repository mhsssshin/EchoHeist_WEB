// Arena renderer (v2): themed vault rooms, the vault core, security bots, bullets, the echo crew,
// a crew timeline with per-loop damage, CRT/chromatic rewind transition.
import { ARENA_H, ARENA_W, BODY_R, COLS, ECHO_COLORS, PLAYER_COLOR, ROWS, TILE, type Recording, type SimEvent } from '../game/types';
import type { Level } from '../game/level';
import { CORE_R, type Agent, type Enemy, type Sim } from '../game/Simulation';
import { t } from '../game/data/locales';
import { agent, blit, droneBody, emitter, glow, vaultCore } from './Sprites';

const crewColor = (who: number) => who < 0 ? PLAYER_COLOR : ECHO_COLORS[who % ECHO_COLORS.length];
const TAU = Math.PI * 2;
export const HUD_TOP = 56;
export const TL_Y = 642; // timeline top
export const AS = (TL_Y - 6 - HUD_TOP) / ARENA_H; // arena scale
export const AX = (1280 - ARENA_W * AS) / 2;
export const AY = HUD_TOP;
export const FONT = '"Chakra Petch", "Segoe UI", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", Roboto, Arial, sans-serif';

const LASER = '#FF2D55';

/** v1.2: every sector gets its own palette so the campaign visibly progresses. */
export interface Theme { bg0: string; bg1: string; floor: [number, number, number]; floorEnd: string; detail: string; wallA: string; wallB: string; faceA: string; faceB: string; edge: string; edgeRGB: string; light1: string; light2: string; accent: string }
export const THEMES: Record<number, Theme> = {
  1: { bg0: '#06213a', bg1: '#020a16', floor: [24, 44, 66], floorEnd: '#0e1b2e', detail: '150,215,255', wallA: '#3a6a96', wallB: '#244a72', faceA: '#18355a', faceB: '#081426', edge: '#5FE8FF', edgeRGB: '45,220,255', light1: '0,200,255', light2: '80,255,220', accent: '#00F5FF' },
  2: { bg0: '#1f0f42', bg1: '#07041a', floor: [34, 30, 70], floorEnd: '#130f2c', detail: '200,170,255', wallA: '#5a4596', wallB: '#3a2a70', faceA: '#271a52', faceB: '#0c0724', edge: '#C9A6FF', edgeRGB: '180,130,255', light1: '170,100,255', light2: '255,90,200', accent: '#C4B5FD' },
  3: { bg0: '#2e1a06', bg1: '#0d0703', floor: [46, 38, 30], floorEnd: '#1a130c', detail: '255,200,130', wallA: '#76563a', wallB: '#4f3720', faceA: '#352414', faceB: '#120a04', edge: '#FFB547', edgeRGB: '255,170,60', light1: '255,150,40', light2: '255,210,90', accent: '#FFB020' },
  4: { bg0: '#33060f', bg1: '#0d0206', floor: [44, 24, 34], floorEnd: '#190a10', detail: '255,160,180', wallA: '#7a3346', wallB: '#4e1d2c', faceA: '#36121e', faceB: '#120408', edge: '#FF5C7A', edgeRGB: '255,70,110', light1: '255,50,90', light2: '255,140,60', accent: '#FF4D6D' },
  0: { bg0: '#2a2306', bg1: '#0b0902', floor: [40, 40, 30], floorEnd: '#16150c', detail: '255,230,150', wallA: '#6c6236', wallB: '#47401f', faceA: '#2f2a12', faceB: '#100e04', edge: '#FFE066', edgeRGB: '255,215,80', light1: '255,210,60', light2: '120,255,200', accent: '#FFD166' },
};
export const themeOf = (lv: { sector: number }) => THEMES[lv.sector] || THEMES[1];

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number; kind: 'spark' | 'ring' | 'text' | 'dot' | 'conf'; r?: number; r1?: number; text?: string }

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
  rewind?: { k: number; fromT: number; dmg: number } | null;
  down?: { k: number } | null;
  clear?: { k: number } | null;
  labels: boolean;
  touch: boolean;
  chamberLabel: string;
  shards: number;
  readyPulse: number;
  paused: boolean;
  /** objective / tutorial pill shown in the bottom wall row */
  objective?: { text: string; icon: ObjIcon; col: string } | null;
  /** vault intro card (+ new-threat tip) */
  intro?: { a: number; head: string; name: string; par: string; tipHead?: string; tipBody?: string } | null;
  /** core damage dealt by each finished loop */
  loopDamage?: number[];
}
export type ObjIcon = 'core' | 'pylon' | 'rewind' | 'move' | 'echo' | 'shield';

export class CanvasRenderer {
  ctx: CanvasRenderingContext2D;
  private staticCv = document.createElement('canvas');
  private staticKey = '';
  private bgCv = document.createElement('canvas');
  private tintCv = [document.createElement('canvas'), document.createElement('canvas')];
  private tintKey = '';
  private bgKey = '';
  private stepAcc = 0;
  private lastPX = 0; private lastPY = 0;
  private loopShown = { lv: null as Level | null, loop: 0, k: 9 };
  private parts: Particle[] = [];
  private shake = 0;
  private time = 0;
  scale = 1; dpr = 1;
  constructor(public canvas: HTMLCanvasElement) { this.ctx = canvas.getContext('2d')!; }

  // ───────── events -> juice
  onEvents(evs: SimEvent[], sim: Sim) {
    for (const e of evs) {
      switch (e.k) {
        case 'hit': if (e.core) { if (Math.random() < 0.35) this.burst(e.x, e.y, '#FFD166', 2, 3); } else this.burst(e.x, e.y, '#FFFFFF', 2, 2.5); break;
        case 'block': this.burst(e.x, e.y, '#9AD7FF', 2, 2); break;
        case 'kill': {
          const col = e.kind === 'pylon' ? '#C4B5FD' : e.kind === 'factory' ? '#FFB020' : '#FF6B5A';
          this.ring(e.x, e.y, col, 8, e.kind === 'factory' || e.kind === 'pylon' ? 90 : 55, 0.4); this.burst(e.x, e.y, col, e.kind === 'drone' || e.kind === 'bomber' ? 14 : 24, 5);
          this.shake = Math.max(this.shake, e.kind === 'drone' ? 2 : 5); break;
        }
        // hits on the crew flash in that member's own colour (+ a ring), so it is clear WHO took the hit
        case 'hurt': { const c = crewColor(e.who); this.ring(e.x, e.y, c, 14, 46, 0.3); this.burst(e.x, e.y, c, 8, 4); this.burst(e.x, e.y, '#FF4D6D', 5, 3); if (e.who === -1) this.shake = Math.max(this.shake, 8); break; }
        case 'down': { const c = crewColor(e.who); this.ring(e.x, e.y, c, 10, 80, 0.5); this.burst(e.x, e.y, '#FF4D6D', 16, 6); this.burst(e.x, e.y, c, 10, 5); this.floatText(e.x, e.y - 34, e.who < 0 ? t('down') : `${e.who + 1} ${t('down')}`, c); break; }
        case 'dash': this.burst(e.x, e.y, crewColor(e.who), 8, 3); break;
        case 'boom': this.ring(e.x, e.y, '#FFB020', 10, e.r, 0.35); this.ring(e.x, e.y, '#FF4D6D', 6, e.r * 0.7, 0.3); this.burst(e.x, e.y, '#FFB020', 30, 7); this.shake = Math.max(this.shake, 9); break;
        case 'spawn': this.ring(e.x, e.y, '#FF4D6D', 34, 6, 0.5); break;
        case 'unshield': this.ring(e.x, e.y, '#C4B5FD', 40, 160, 0.6); this.burst(e.x, e.y, '#C4B5FD', 30, 6); this.floatText(e.x, e.y - 70, t('shieldDown'), '#C4B5FD'); this.shake = Math.max(this.shake, 6); break;
        case 'coreFire': this.ring(e.x, e.y, '#FF5A3C', 30, 70, 0.25); break;
        case 'clear': {
          this.ring(e.x, e.y, '#FFD166', 10, 900, 0.9); this.ring(e.x, e.y, '#FFFFFF', 10, 500, 0.6); this.burst(e.x, e.y, '#FFD166', 60, 9);
          const cols = ['#FFD166', '#00F5FF', '#F43F5E', '#A855F7', '#7CFFB2', '#FFFFFF'];
          for (let i = 0; i < 80; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, v = 300 + Math.random() * 520; this.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1 + Math.random() * 0.8, max: 1.8, color: cols[i % cols.length], size: 4 + Math.random() * 4, kind: 'conf', r: Math.random() * 6 }); }
          this.floatText(e.x, e.y - 70, t('cracked'), '#FFD166');
          this.shake = Math.max(this.shake, 12);
          break;
        }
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
    const pitSet = new Set<number>();
    const th = themeOf(lv), [fr, fgc, fb] = th.floor, D = th.detail;
    // floor: beveled deck plates, two-tone checker so distances read at a glance
    g.fillStyle = th.floorEnd; g.fillRect(0, 0, ARENA_W, ARENA_H);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (solid(x, y) || pitSet.has(y * COLS + x)) continue;
      const px = x * TILE, py = y * TILE;
      const v = rnd() * 6 + ((x + y) % 2 ? 0 : 7);
      const fg = g.createLinearGradient(px, py, px + TILE, py + TILE);
      fg.addColorStop(0, `rgb(${fr + v | 0},${fgc + v | 0},${fb + v | 0})`); fg.addColorStop(1, th.floorEnd);
      g.fillStyle = fg; g.fillRect(px + 1, py + 1, TILE - 2, TILE - 2);
      g.fillStyle = `rgba(${D},0.10)`; g.fillRect(px + 1, py + 1, TILE - 2, 1.5); g.fillRect(px + 1, py + 1, 1.5, TILE - 2);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px + 1, py + TILE - 2.5, TILE - 2, 1.5); g.fillRect(px + TILE - 2.5, py + 1, 1.5, TILE - 2);
      const r = rnd();
      if (r < 0.12) { // vent grille
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(px + 16, py + 20, 32, 24);
        g.fillStyle = `rgba(${D},0.13)`; for (let i = 0; i < 5; i++) g.fillRect(px + 18, py + 22 + i * 4.5, 28, 1.5);
      } else if (r < 0.2) { // floor hatch
        g.strokeStyle = `rgba(${D},0.16)`; g.lineWidth = 1.5; g.strokeRect(px + 10, py + 10, TILE - 20, TILE - 20);
        g.fillStyle = 'rgba(255,176,32,0.22)'; g.fillRect(px + 10, py + 10, 6, 6); g.fillRect(px + TILE - 16, py + TILE - 16, 6, 6);
      } else if (r < 0.3) { // cable run
        g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 3; g.beginPath(); g.moveTo(px, py + 40); g.bezierCurveTo(px + 20, py + 34, px + 40, py + 48, px + TILE, py + 42); g.stroke();
      } else if (r < 0.36) { // inset floor light
        g.fillStyle = `rgba(${th.light1},0.28)`; g.fillRect(px + 24, py + 30, 16, 4);
        const lg = g.createRadialGradient(px + 32, py + 32, 0, px + 32, py + 32, 26); lg.addColorStop(0, `rgba(${th.light1},0.10)`); lg.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = lg; g.fillRect(px, py, TILE, TILE);
      }
      // bolts
      g.fillStyle = `rgba(${D},0.2)`;
      for (const [bx, by] of [[5, 5], [TILE - 6, 5], [5, TILE - 6], [TILE - 6, TILE - 6]]) { g.beginPath(); g.arc(px + bx, py + by, 1.4, 0, Math.PI * 2); g.fill(); }
    }
    // painted guide lines around key spots (spawn / vault / exit) so the goal reads instantly
    const mark = (p: { x: number; y: number }, col: string) => {
      const px = p.x * TILE, py = p.y * TILE;
      g.strokeStyle = col; g.globalAlpha = 0.35; g.lineWidth = 3; g.setLineDash([10, 8]); g.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6); g.setLineDash([]);
      g.globalAlpha = 0.12; g.fillStyle = col; g.fillRect(px + 3, py + 3, TILE - 6, TILE - 6); g.globalAlpha = 1;
    };
    mark({ x: Math.floor(lv.spawn.x / TILE), y: Math.floor(lv.spawn.y / TILE) }, th.accent);
    // faint blueprint grid on top of the plates
    g.strokeStyle = `rgba(${th.edgeRGB},0.04)`; g.lineWidth = 1;
    for (let x = 0; x <= ARENA_W; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, ARENA_H); g.stroke(); }
    for (let y = 0; y <= ARENA_H; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(ARENA_W, y); g.stroke(); }
    // ambient light pools
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const lx = rnd() * ARENA_W, ly = rnd() * ARENA_H, lr = 140 + rnd() * 160;
      const lg = g.createRadialGradient(lx, ly, 0, lx, ly, lr);
      lg.addColorStop(0, `rgba(${i % 3 === 0 ? th.light2 : th.light1},0.08)`); lg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = lg; g.fillRect(lx - lr, ly - lr, lr * 2, lr * 2);
    }
    g.globalCompositeOperation = 'source-over';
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
      wg.addColorStop(0, th.wallA); wg.addColorStop(1, th.wallB);
      g.fillStyle = wg; g.fillRect(px, py, TILE, topH);
      const inner = !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || front ? 0 : 1;
      if (inner) { // deep wall mass: machinery panel
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(px + 6, py + 6, TILE - 12, TILE - 12);
        g.fillStyle = `rgba(${D},0.10)`; for (let i = 12; i < TILE - 8; i += 8) g.fillRect(px + 10, py + i, TILE - 20, 2);
        if (rnd() < 0.18) { g.fillStyle = `rgba(${th.light1},0.55)`; g.fillRect(px + 14, py + 14, 4, 4); g.fillStyle = 'rgba(124,255,178,0.5)'; g.fillRect(px + 22, py + 14, 4, 4); }
      } else {
        g.fillStyle = 'rgba(200,230,255,0.16)'; g.fillRect(px + 3, py + 3, TILE - 6, 2); g.fillRect(px + 3, py + 3, 2, topH - 6);
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(px + 3, py + topH - 5, TILE - 6, 2); g.fillRect(px + TILE - 5, py + 3, 2, topH - 6);
        g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(px + 10, py + topH - 10); g.lineTo(px + 22, py + 10); g.moveTo(px + 30, py + topH - 10); g.lineTo(px + 42, py + 10); g.stroke();
      }
      if (front) {
        const fg = g.createLinearGradient(0, py + topH, 0, py + TILE);
        fg.addColorStop(0, th.faceA); fg.addColorStop(1, th.faceB);
        g.fillStyle = fg; g.fillRect(px, py + topH, TILE, FACE);
        g.fillStyle = `rgba(${th.edgeRGB},0.4)`; for (let i = 6; i < TILE - 4; i += 14) g.fillRect(px + i, py + topH + 5, 6, 2);
      }
    }
    g.lineCap = 'round';
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (lv.solid[y * COLS + x]) {
      const px = x * TILE, py = y * TILE;
      const front = !solid(x, y + 1);
      const topB = front ? py + TILE - FACE : py + TILE;
      const edge = (x0: number, y0: number, x1: number, y1: number, bright = 1) => {
        g.strokeStyle = `rgba(${th.edgeRGB},${0.24 * bright})`; g.lineWidth = 7; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
        g.strokeStyle = bright >= 1 ? th.edge : `rgba(${th.edgeRGB},0.6)`; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      };
      if (!solid(x, y - 1)) edge(px, py, px + TILE, py);
      if (front) edge(px, topB, px + TILE, topB);
      if (!solid(x - 1, y)) edge(px, py, px, topB, 0.7);
      if (!solid(x + 1, y)) edge(px + TILE, py, px + TILE, topB, 0.7);
    }
  }

  // ───────── themed backdrop behind the arena (letterbox margins, HUD strip)
  private buildBg(lv: Level) {
    const th = themeOf(lv), cv = this.canvas;
    const key = `${lv.sector}:${cv.width}x${cv.height}`;
    if (key === this.bgKey) return;
    this.bgKey = key;
    const b = this.bgCv; b.width = cv.width; b.height = cv.height;
    const g = b.getContext('2d')!, k = this.scale * this.dpr;
    g.setTransform(k, 0, 0, k, 0, 0);
    const rg = g.createRadialGradient(640, 380, 60, 640, 380, 900);
    rg.addColorStop(0, th.bg0); rg.addColorStop(1, th.bg1);
    g.fillStyle = rg; g.fillRect(0, 0, 1280, 720);
    // perspective floor grid in the margins
    g.strokeStyle = `rgba(${th.edgeRGB},0.07)`; g.lineWidth = 1;
    for (let x = -40; x <= 1320; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 720); g.stroke(); }
    for (let y = 0; y <= 720; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(1280, y); g.stroke(); }
    // circuit traces running into the arena from both sides
    let seed = lv.sector * 7919 + 13;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    g.lineWidth = 2; g.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const left = i % 2 === 0, y = 80 + rnd() * 540, x0 = left ? 0 : 1280, x1 = left ? AX - 4 : AX + ARENA_W * AS + 4;
      const xm = x0 + (x1 - x0) * (0.3 + rnd() * 0.4), y1 = y + (rnd() - 0.5) * 80;
      g.strokeStyle = `rgba(${th.edgeRGB},${0.18 + rnd() * 0.2})`;
      g.beginPath(); g.moveTo(x0, y); g.lineTo(xm, y); g.lineTo(xm + (x1 > x0 ? 1 : -1) * Math.abs(y1 - y), y1); g.lineTo(x1, y1); g.stroke();
      g.fillStyle = th.edge; g.globalAlpha = 0.6; g.beginPath(); g.arc(xm, y, 3, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    }
    // arena glow halo
    g.shadowColor = th.edge; g.shadowBlur = 40; g.fillStyle = th.bg1;
    g.fillRect(AX, AY, ARENA_W * AS, ARENA_H * AS); g.shadowBlur = 0;
    // vignette
    const vg = g.createRadialGradient(640, 360, 300, 640, 360, 820);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = vg; g.fillRect(0, 0, 1280, 720);
  }

  // ───────── main draw
  draw(v: ViewState, dt: number, alpha: number) {
    this.time += dt; this.lastDt = dt;
    const ctx = this.ctx, k = this.scale * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.buildBg(v.lv);
    ctx.drawImage(this.bgCv, 0, 0);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    this.buildStatic(v.lv);
    const th = themeOf(v.lv);
    // particles update
    for (const p of this.parts) { const dr = p.kind === 'conf' ? 0.985 : 0.9; p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= dr; p.vy *= dr; }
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
    ctx.strokeStyle = th.edge; ctx.globalAlpha = 0.55; ctx.lineWidth = 2; ctx.strokeRect(AX - 1, AY - 1, ARENA_W * AS + 2, ARENA_H * AS + 2); ctx.globalAlpha = 1;
    // last two seconds: pulsing red edge so the loop end never surprises
    if (v.hud && v.phase === 'running' && !v.replay) {
      const left = v.sim.loopLen - v.sim.t;
      if (left < 120) {
        const a = (1 - left / 120) * (0.45 + 0.35 * Math.sin(this.time * 12));
        const w = ARENA_W * AS, h = ARENA_H * AS;
        for (const [x, y, ww, hh, gx0, gy0, gx1, gy1] of [[AX, AY, w, 40, 0, AY, 0, AY + 40], [AX, AY + h - 40, w, 40, 0, AY + h, 0, AY + h - 40], [AX, AY, 40, h, AX, 0, AX + 40, 0], [AX + w - 40, AY, 40, h, AX + w, 0, AX + w - 40, 0]] as number[][]) {
          const eg = ctx.createLinearGradient(gx0, gy0, gx1, gy1); eg.addColorStop(0, `rgba(255,40,80,${a})`); eg.addColorStop(1, 'rgba(255,40,80,0)');
          ctx.fillStyle = eg; ctx.fillRect(x, y, ww, hh);
        }
      }
    }
    if (v.hud && !v.replay) this.drawObjective(v, th);
    if (v.hud && !v.replay && !v.title) this.drawLoopBanner(v, dt);
    if (v.intro && !v.title) this.drawIntro(v, th);

    if (v.rewind) this.drawRewindFx(v.rewind.k, v.rewind.dmg);
    if (v.down) { ctx.fillStyle = `rgba(255,40,80,${0.3 * (1 - v.down.k)})`; ctx.fillRect(AX, AY, ARENA_W * AS, ARENA_H * AS); this.bigText(t('downTitle'), 640, 330, '#FF4D6D', 60, Math.min(1, (1 - v.down.k) * 2)); this.bigText(t('downSub'), 640, 385, '#FFD0D8', 26, Math.min(1, (1 - v.down.k) * 2)); }
    if (v.clear && v.clear.k < 1) { ctx.fillStyle = `rgba(200,255,230,${0.25 * (1 - v.clear.k)})`; ctx.fillRect(AX, AY, ARENA_W * AS, ARENA_H * AS); }
    if (v.hud) { this.drawTopHud(v); this.drawTimeline(v); }
    if (v.replay) this.drawReplayFrame(v);
  }

  /** Draw only the arena at an arbitrary transform (store covers). */
  renderArena(v: ViewState, k: number, ox: number, oy: number, dt = 1 / 60) {
    this.time += dt;
    for (const p of this.parts) { const dr = p.kind === 'conf' ? 0.985 : 0.9; p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= dr; p.vy *= dr; }
    this.parts = this.parts.filter(p => p.life > 0);
    this.scale = k / AS; this.dpr = 1; this.buildStatic(v.lv);
    const ctx = this.ctx;
    ctx.setTransform(k, 0, 0, k, ox, oy);
    ctx.drawImage(this.staticCv, 0, 0, ARENA_W, ARENA_H);
    this.drawWorld(v, 1);
  }

  private lastDt = 1 / 60;
  private drawWorld(v: ViewState, alpha: number) {
    const ctx = this.ctx, sim = v.sim, lv = v.lv, T = this.time, th = themeOf(lv);
    // spawn gates
    for (const g of lv.gates) {
      ctx.save(); ctx.translate(g.x, g.y);
      ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.arc(0, 0, 24, 0, TAU); ctx.fill();
      ctx.strokeStyle = th.edge; ctx.globalAlpha = 0.6; ctx.lineWidth = 3; ctx.setLineDash([7, 6]); ctx.lineDashOffset = T * 20;
      ctx.beginPath(); ctx.arc(0, 0, 24, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 0.9; ctx.fillStyle = '#FF4D6D'; for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 2); ctx.fillRect(14, -2, 8, 4); }
      ctx.restore();
    }
    if (!v.rewind && v.hud && !v.replay) this.drawEchoPaths(v.echoes, sim.t);
    // pylon links to the core
    if (sim.coreShielded) for (const e of sim.enemies) if (e.alive && e.kind === 'pylon') {
      ctx.save(); ctx.strokeStyle = '#C4B5FD'; ctx.globalAlpha = 0.45 + 0.2 * Math.sin(T * 6 + e.id); ctx.lineWidth = 3; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -T * 60;
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(lv.core.x, lv.core.y); ctx.stroke(); ctx.restore();
    }
    this.drawCore(sim, lv);
    // sentry beams under everything that moves
    for (const e of sim.enemies) if (e.alive && e.kind === 'sentry' && sim.t - e.born >= 45) {
      const ex = e.x + Math.cos(e.angle) * e.beam, ey = e.y + Math.sin(e.angle) * e.beam;
      // ghost of where the beam is heading
      const ga = e.angle + e.spin * 20, gl = e.beam;
      ctx.save(); ctx.strokeStyle = 'rgba(255,45,85,0.18)'; ctx.lineWidth = 2; ctx.setLineDash([4, 8]);
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.x + Math.cos(ga) * gl, e.y + Math.sin(ga) * gl); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,45,85,0.25)'; ctx.lineWidth = 16; ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,45,85,0.75)'; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = '#FFE4EA'; ctx.lineWidth = 2; ctx.stroke();
      blit(ctx, glow(LASER), ex, ey, 0, 0.5 + Math.random() * 0.15);
      ctx.restore();
    }
    for (const e of sim.enemies) if (e.alive) this.drawEnemy(e, sim, alpha);
    // agents
    for (const a of sim.agents) if (!a.player) this.drawAgent(a, sim, alpha, ECHO_COLORS[a.idx % ECHO_COLORS.length], String(a.idx + 1), v);
    const p = sim.player;
    const px = p.px + (p.x - p.px) * alpha, py = p.py + (p.y - p.py) * alpha;
    const md = Math.hypot(px - this.lastPX, py - this.lastPY);
    if (md > 0.3 && md < 40 && p.alive) { this.stepAcc += md; if (this.stepAcc > 20) { this.stepAcc = 0; this.parts.push({ x: px - Math.cos(p.angle) * 12, y: py - Math.sin(p.angle) * 12 + 6, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, life: 0.45, max: 0.45, color: `rgb(${th.detail})`, size: 3.5, kind: 'dot' }); } }
    this.lastPX = px; this.lastPY = py;
    if (p.alive && !v.replay) { // "this one is you": solid white selection ring (echoes never get one)
      ctx.save(); ctx.strokeStyle = 'rgba(2,6,16,0.7)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(px, py, 27, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#FFFFFF'; ctx.globalAlpha = 0.95; ctx.lineWidth = 2.5; ctx.setLineDash([9, 7]); ctx.lineDashOffset = -T * 18;
      ctx.beginPath(); ctx.arc(px, py, 27, 0, TAU); ctx.stroke(); ctx.restore();
    }
    this.drawAgent(p, sim, alpha, v.replay ? '#FFFFFF' : PLAYER_COLOR, '', v);
    // once echoes share the room, a bobbing YOU marker sits over the live player
    if (p.alive && !v.replay && v.hud && !v.rewind && v.echoes.length > 0) this.youMarker(px, py - BODY_R - 40 + Math.sin(T * 5) * 3);
    if (v.phase === 'ready' && !v.title && !v.replay && !v.paused && !v.labels) {
      const a = 0.55 + 0.45 * Math.sin(v.readyPulse * 5);
      ctx.strokeStyle = `rgba(0,245,255,${a})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py, 36 + Math.sin(v.readyPulse * 5) * 4, 0, TAU); ctx.stroke();
      this.labelPlate(t('ready'), px, py - 62, '#00F5FF', 24);
    }
    // bullets
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (const b of sim.bullets) {
      if (b.foe) {
        blit(ctx, glow('#FF5A3C'), b.x, b.y, 0, 0.55);
        ctx.fillStyle = '#FFB199'; ctx.beginPath(); ctx.arc(b.x, b.y, 6, 0, TAU); ctx.fill();
        ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, TAU); ctx.fill();
      } else {
        const col = b.who < 0 ? PLAYER_COLOR : ECHO_COLORS[b.who % ECHO_COLORS.length];
        ctx.strokeStyle = col; ctx.lineWidth = 7; ctx.globalAlpha = 0.55;
        ctx.beginPath(); ctx.moveTo(b.x - b.vx * 1.8, b.y - b.vy * 1.8); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3; ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.8, b.y - b.vy * 0.8); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    ctx.restore();
    // particles
    for (const pt of this.parts) {
      const a = Math.max(0, pt.life / pt.max);
      if (pt.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
        ctx.strokeStyle = pt.color; ctx.lineWidth = pt.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(pt.x - pt.vx * 0.035, pt.y - pt.vy * 0.035); ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
      }
      else if (pt.kind === 'conf') { pt.vy += 900 * this.lastDt; pt.r! += this.lastDt * 9; ctx.globalAlpha = Math.min(1, a * 2); ctx.fillStyle = pt.color; ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(pt.r!); ctx.fillRect(-pt.size / 2, -pt.size / 4, pt.size, pt.size / 2 * (0.4 + Math.abs(Math.sin(pt.r! * 2)))); ctx.restore(); }
      else if (pt.kind === 'dot') { ctx.globalAlpha = a * 0.5; ctx.fillStyle = pt.color; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size * (1.6 - a * 0.6), 0, TAU); ctx.fill(); }
      else if (pt.kind === 'ring') { const r = pt.r! + (pt.r1! - pt.r!) * (1 - a); ctx.strokeStyle = pt.color; ctx.globalAlpha = a * 0.9; ctx.lineWidth = 2 + 4 * a; ctx.beginPath(); ctx.arc(pt.x, pt.y, r, 0, TAU); ctx.stroke(); }
      else if (pt.kind === 'text') {
        const age = pt.max - pt.life, pop = age < 0.1 ? 0.6 + age * 6 : age < 0.18 ? 1.2 - (age - 0.1) * 2.5 : 1;
        ctx.globalAlpha = Math.min(1, a * 1.6); ctx.font = `700 ${Math.round(pt.size * pop)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tx = Math.max(120, Math.min(ARENA_W - 120, pt.x));
        ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(2,6,16,0.9)'; ctx.strokeText(pt.text!, tx, pt.y);
        ctx.fillStyle = pt.color; ctx.shadowColor = pt.color; ctx.shadowBlur = 12; ctx.fillText(pt.text!, tx, pt.y); ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawCore(sim: Sim, lv: Level) {
    const ctx = this.ctx, T = this.time, { x, y } = lv.core;
    const frac = Math.max(0, sim.coreHp / sim.coreMax);
    if (sim.coreHp <= 0 && sim.result !== 'clear') return;
    ctx.save(); ctx.translate(x, y);
    // floor plate
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.arc(4, 8, CORE_R + 10, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55 + Math.sin(T * 3) * 0.1;
    blit(ctx, glow('#FFB020'), 0, 0, 0, 2.6);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    // armoured octagon
    const og = ctx.createLinearGradient(-CORE_R, -CORE_R, CORE_R, CORE_R); og.addColorStop(0, '#5b4a2a'); og.addColorStop(1, '#241a0b');
    ctx.fillStyle = og; ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; ctx.lineTo(Math.cos(a) * CORE_R, Math.sin(a) * CORE_R); } ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#FFD166'; ctx.lineWidth = 3; ctx.stroke();
    // rotating vault dial
    ctx.save(); ctx.rotate(T * 0.8);
    ctx.strokeStyle = 'rgba(255,209,102,0.75)'; ctx.lineWidth = 4;
    for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(0, 0, 30, i * TAU / 6 + 0.12, (i + 1) * TAU / 6 - 0.12); ctx.stroke(); }
    ctx.restore();
    blit(ctx, vaultCore(), 0, Math.sin(T * 2.5) * 2, Math.sin(T * 1.3) * 0.25, 1.15);
    if (sim.coreFlash > 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6; blit(ctx, glow('#FFFFFF'), 0, 0, 0, 1.6); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; }
    // HP ring
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(0, 0, CORE_R + 9, 0, TAU); ctx.stroke();
    ctx.strokeStyle = frac > 0.5 ? '#FFD166' : frac > 0.25 ? '#FF9F43' : '#FF4D6D'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, CORE_R + 9, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
    // shield bubble
    if (sim.coreShielded) {
      const r = CORE_R + 22 + Math.sin(T * 4) * 2;
      ctx.fillStyle = 'rgba(167,139,250,0.16)'; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(196,181,253,0.85)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip(); ctx.strokeStyle = 'rgba(196,181,253,0.35)'; ctx.lineWidth = 1.5;
      for (let i = -4; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(-r, i * 18 + (T * 12 % 18)); ctx.lineTo(r, i * 18 + (T * 12 % 18) - 30); ctx.stroke(); }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawEnemy(e: Enemy, sim: Sim, alpha: number) {
    const ctx = this.ctx, T = this.time;
    const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha;
    const age = sim.t - e.born;
    if (age < 45) { // spawn-in telegraph
      const k = age / 45;
      ctx.save(); ctx.strokeStyle = '#FF4D6D'; ctx.globalAlpha = 0.9; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, e.r + 30 * (1 - k), 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.25 + 0.5 * k;
    } else ctx.save();
    ctx.translate(x, y);
    switch (e.kind) {
      case 'drone': {
        ctx.rotate(e.angle);
        const db = droneBody(); ctx.drawImage(db.cv, -db.w / 2 * 0.8, -db.h / 2 * 0.8, db.w * 0.8, db.h * 0.8);
        for (let r = 0; r < 4; r++) { const a = Math.PI / 4 + r * Math.PI / 2; ctx.fillStyle = 'rgba(200,215,240,0.22)'; ctx.beginPath(); ctx.arc(Math.cos(a) * 17, Math.sin(a) * 17, 7, 0, TAU); ctx.fill(); }
        ctx.fillStyle = '#FF4D6D'; ctx.shadowColor = '#FF4D6D'; ctx.shadowBlur = 10; ctx.beginPath(); ctx.arc(7, 0, 4, 0, TAU); ctx.fill();
        break;
      }
      case 'bomber': {
        const lit = e.fuse > 0, blink = lit && Math.sin(T * 40) > 0;
        if (lit) { ctx.strokeStyle = 'rgba(255,77,109,0.8)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.arc(0, 0, 95 * (1 - e.fuse / 40 * 0.3), 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = 'rgba(255,77,109,0.10)'; ctx.fill(); }
        ctx.fillStyle = blink ? '#FFFFFF' : '#7a1d2c'; ctx.beginPath(); ctx.arc(0, 0, 13, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#FF4D6D'; ctx.lineWidth = 3; ctx.stroke();
        ctx.fillStyle = '#FFB020'; for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + T * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * 15, Math.sin(a) * 15, 3, 0, TAU); ctx.fill(); }
        ctx.fillStyle = '#FFE066'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill();
        break;
      }
      case 'turret': {
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.arc(3, 5, 22, 0, TAU); ctx.fill();
        ctx.fillStyle = '#3a4258'; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * TAU / 6; ctx.lineTo(Math.cos(a) * 21, Math.sin(a) * 21); } ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#8b96b5'; ctx.lineWidth = 2; ctx.stroke();
        ctx.rotate(e.angle);
        const charge = e.cd < 20 ? 1 - e.cd / 20 : 0;
        ctx.fillStyle = charge ? `rgb(255,${120 - charge * 80 | 0},90)` : '#c9d2e8'; ctx.fillRect(4, -5, 24, 10);
        ctx.fillStyle = '#1b2233'; ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill();
        ctx.fillStyle = '#FF4D6D'; ctx.beginPath(); ctx.arc(4, 0, 3.5, 0, TAU); ctx.fill();
        break;
      }
      case 'guard': {
        ctx.rotate(e.angle);
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.arc(3, 4, 20, 0, TAU); ctx.fill();
        ctx.fillStyle = '#4b3f7a'; this.roundRect(-18, -16, 32, 32, 6); ctx.fill();
        ctx.strokeStyle = '#a99cf0'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#FF4D6D'; ctx.fillRect(6, -4, 6, 8);
        // frontal shield
        ctx.shadowColor = '#7DD3FC'; ctx.shadowBlur = 16;
        ctx.strokeStyle = 'rgba(125,211,252,0.95)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 30, -1.13, 1.13); ctx.stroke();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.stroke(); ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(125,211,252,0.12)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 30, -1.13, 1.13); ctx.closePath(); ctx.fill();
        break;
      }
      case 'factory': {
        ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(-26, -22, 56, 52);
        const fg = ctx.createLinearGradient(0, -28, 0, 28); fg.addColorStop(0, '#6b5a3c'); fg.addColorStop(1, '#2f2516');
        ctx.fillStyle = fg; ctx.fillRect(-28, -26, 56, 52);
        ctx.strokeStyle = '#FFB020'; ctx.lineWidth = 3; ctx.strokeRect(-28, -26, 56, 52);
        ctx.fillStyle = '#1a1208'; ctx.fillRect(-14, 6, 28, 20);
        ctx.fillStyle = '#FFB020'; for (let i = -12; i < 14; i += 8) ctx.fillRect(i, 8, 4, 16);
        const k = 1 - Math.max(0, e.cd) / 150;
        ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(-22, -20, 44, 6); ctx.fillStyle = '#FF4D6D'; ctx.fillRect(-22, -20, 44 * k, 6);
        ctx.save(); ctx.rotate(T * 2); ctx.strokeStyle = '#c9a96e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -4, 7, 0, TAU * 0.8); ctx.stroke(); ctx.restore();
        break;
      }
      case 'sentry': {
        ctx.rotate(e.angle);
        const es = emitter(); ctx.drawImage(es.cv, -es.w / 2, -es.h / 2, es.w, es.h);
        ctx.fillStyle = LASER; ctx.beginPath(); ctx.arc(20, 0, 6, 0, TAU); ctx.fill();
        break;
      }
      case 'pylon': {
        const bob = Math.sin(T * 3 + e.id) * 3;
        ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(2, 16, 16, 6, 0, 0, TAU); ctx.fill();
        ctx.globalCompositeOperation = 'lighter'; blit(ctx, glow('#A78BFA'), 0, bob, 0, 1.4); ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#7c5cf0'; ctx.beginPath(); ctx.moveTo(0, -24 + bob); ctx.lineTo(14, bob); ctx.lineTo(0, 22 + bob); ctx.lineTo(-14, bob); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d8ccff'; ctx.beginPath(); ctx.moveTo(0, -24 + bob); ctx.lineTo(14, bob); ctx.lineTo(0, bob); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -24 + bob); ctx.lineTo(14, bob); ctx.lineTo(0, 22 + bob); ctx.lineTo(-14, bob); ctx.closePath(); ctx.stroke();
        break;
      }
    }
    ctx.restore();
    if (e.flash > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.7; blit(ctx, glow('#FFFFFF'), x, y, 0, e.r / 22); ctx.restore(); }
    if (e.hp < e.maxHp && age >= 45) {
      const w = Math.max(28, e.r * 2), k = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(x - w / 2 - 1, y - e.r - 14, w + 2, 6);
      ctx.fillStyle = e.kind === 'pylon' ? '#C4B5FD' : '#FF4D6D'; ctx.fillRect(x - w / 2, y - e.r - 13, w * k, 4);
    }
  }

  private drawAgent(a: Agent, sim: Sim, alpha: number, color: string, label: string, v: ViewState) {
    const ctx = this.ctx;
    if (a.gone) return;
    const x = a.px + (a.x - a.px) * alpha, y = a.py + (a.y - a.py) * alpha;
    if (!a.alive) { // downed: a fading wreck marker
      ctx.save(); ctx.globalAlpha = 0.55; ctx.strokeStyle = color; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x - 10, y - 10); ctx.lineTo(x + 10, y + 10); ctx.moveTo(x + 10, y - 10); ctx.lineTo(x - 10, y + 10); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 16, 0, TAU); ctx.stroke(); ctx.restore();
      return;
    }
    const isPlayer = a.player;
    // echoes are replays: a fading tape trail of where this recording just was
    if (!isPlayer && a.rec && !v.rewind) {
      const sm = a.rec.samples, tt = Math.min(sim.t, sm.length - 1);
      ctx.save(); ctx.fillStyle = color;
      for (let k = 3; k >= 1; k--) { const s = sm[tt - k * 5]; if (!s) continue; ctx.globalAlpha = 0.09 * (4 - k); ctx.beginPath(); ctx.arc(s.x, s.y, BODY_R - 2 * k, 0, TAU); ctx.fill(); }
      ctx.restore();
    }
    // dash afterimages
    if (a.dashT > 0) for (let k = 1; k <= 3; k++) { ctx.globalAlpha = 0.12 * (4 - k); blit(ctx, agent(color, true), x - Math.cos(a.angle) * k * 10, y - Math.sin(a.angle) * k * 10, a.angle, 1.2); }
    ctx.globalAlpha = 1;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = isPlayer ? 0.55 : 0.35; blit(ctx, glow(color), x, y, 0, isPlayer ? 1.25 : 0.95); ctx.restore();
    const blinkOff = a.inv > 0 && Math.floor(a.inv / 4) % 2 === 0;
    ctx.save(); ctx.translate(x, y);
    // gun toward the last target
    ctx.save(); ctx.rotate(a.aim); ctx.fillStyle = '#d7e3f7'; ctx.fillRect(10, -3, 16, 6); ctx.fillStyle = color; ctx.fillRect(22, -3, 4, 6); ctx.restore();
    ctx.rotate(a.angle);
    if (!isPlayer) ctx.globalAlpha = 0.85;
    if (blinkOff) ctx.globalAlpha = 0.3;
    const spr = agent(color, !isPlayer);
    ctx.scale(isPlayer ? 1.5 : 1.35, isPlayer ? 1.5 : 1.35);
    ctx.drawImage(spr.cv, -spr.w / 2, -spr.h / 2, spr.w, spr.h);
    ctx.restore();
    ctx.globalAlpha = 1;
    // hp pips
    const n = a.maxHp, pw = 7, gap = 3, w0 = n * pw + (n - 1) * gap;
    for (let i = 0; i < n; i++) { ctx.fillStyle = i < a.hp ? (isPlayer ? '#7CFFB2' : color) : 'rgba(255,255,255,0.18)'; ctx.fillRect(x - w0 / 2 + i * (pw + gap), y + 24, pw, 4); }
    if (label) {
      const bx = x, by = y - BODY_R - 18;
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(bx, by, 9, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; ctx.font = `700 13px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, bx, by + 1);
      ctx.fillStyle = 'rgba(255,255,255,0.22)'; const sy = ((this.time * 60 + sim.t) % 36) - 18; ctx.fillRect(x - BODY_R, y + sy, BODY_R * 2, 1.5);
    }
    void v;
  }

  /** down-pointing tag above the live player: reads "this one is you" when echoes look alike */
  private youMarker(x: number, y: number) {
    const ctx = this.ctx, txt = t('you');
    ctx.save(); ctx.font = `700 15px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = Math.max(40, ctx.measureText(txt).width + 18), h = 22;
    ctx.fillStyle = PLAYER_COLOR; ctx.strokeStyle = 'rgba(2,6,16,0.85)'; ctx.lineWidth = 3;
    this.roundRect(x - w / 2, y - h, w, h, 6); ctx.stroke(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(x - 7, y - 1); ctx.lineTo(x + 7, y - 1); ctx.lineTo(x, y + 8); ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.fillStyle = '#021018'; ctx.fillText(txt, x, y - h / 2 + 1);
    ctx.restore();
  }
  /** dotted route each echo will still walk this loop + where it ends up: makes planning readable */
  private pathCache = new WeakMap<Recording, Float32Array>();
  private drawEchoPaths(echoes: Recording[], tt: number) {
    const ctx = this.ctx;
    echoes.forEach((r, i) => {
      const n = r.samples.length; if (n < 2 || tt >= n - 1) return;
      let pts = this.pathCache.get(r);
      if (!pts) { const a: number[] = []; for (let k = 0; k < n; k += 3) a.push(r.samples[k].x, r.samples[k].y); a.push(r.samples[n - 1].x, r.samples[n - 1].y); pts = new Float32Array(a); this.pathCache.set(r, pts); }
      const col = ECHO_COLORS[i % ECHO_COLORS.length];
      ctx.save(); ctx.strokeStyle = col; ctx.globalAlpha = 0.35; ctx.lineWidth = 3; ctx.setLineDash([3, 9]); ctx.lineCap = 'round';
      ctx.beginPath();
      const s0 = Math.floor(tt / 3);
      ctx.moveTo(pts[s0 * 2], pts[s0 * 2 + 1]);
      for (let k = s0 + 1; k * 2 < pts.length; k++) ctx.lineTo(pts[k * 2], pts[k * 2 + 1]);
      ctx.stroke(); ctx.setLineDash([]);
      const ex = pts[pts.length - 2], ey = pts[pts.length - 1];
      ctx.globalAlpha = 0.6; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(ex, ey, 11, 0, TAU); ctx.stroke();
      ctx.restore();
    });
  }
  private objLast = ''; private objT = 0;
  private drawObjective(v: ViewState, th: Theme) {
    const o = v.objective; if (!o) return;
    const ctx = this.ctx;
    if (o.text !== this.objLast) { this.objLast = o.text; this.objT = 0; }
    this.objT += this.lastDt;
    const pop = this.objT < 0.25 ? 1 + 0.25 * Math.sin(this.objT / 0.25 * Math.PI) : 1;
    ctx.save();
    ctx.font = `700 21px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(o.text).width, w = tw + 66, h = 38, cx = 640, cy = AY + ARENA_H * AS - 27;
    ctx.translate(cx, cy); ctx.scale(pop, pop);
    ctx.fillStyle = 'rgba(2,8,20,0.88)'; this.roundRect(-w / 2, -h / 2, w, h, 19); ctx.fill();
    ctx.strokeStyle = o.col; ctx.lineWidth = 2.5; ctx.shadowColor = o.col; ctx.shadowBlur = 12; this.roundRect(-w / 2, -h / 2, w, h, 19); ctx.stroke(); ctx.shadowBlur = 0;
    this.objIcon(o.icon, -w / 2 + 24, 0, o.col);
    ctx.fillStyle = '#F2FBFF'; ctx.fillText(o.text, -w / 2 + 46, 1);
    ctx.restore();
    void th;
  }
  private objIcon(k: ObjIcon, x: number, y: number, col: string) {
    const ctx = this.ctx; ctx.save(); ctx.translate(x, y); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 2.5;
    if (k === 'core') { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; ctx.lineTo(Math.cos(a) * 10, Math.sin(a) * 10); } ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 4, 0, TAU); ctx.fill(); }
    else if (k === 'pylon') { ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(7, 0); ctx.lineTo(0, 11); ctx.lineTo(-7, 0); ctx.closePath(); ctx.fill(); }
    else if (k === 'shield') { ctx.beginPath(); ctx.arc(0, 0, 9, -1.1, 1.1); ctx.stroke(); ctx.fillRect(-7, -4, 6, 8); }
    else if (k === 'rewind') { for (const ox of [-9, 1]) { ctx.beginPath(); ctx.moveTo(ox + 9, -8); ctx.lineTo(ox, 0); ctx.lineTo(ox + 9, 8); ctx.closePath(); ctx.fill(); } }
    else if (k === 'echo') { ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(-4, 0, 7, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(4, 0, 7, 0, TAU); ctx.fill(); }
    else { for (let i = 0; i < 4; i++) { ctx.save(); ctx.rotate(i * Math.PI / 2); ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(5, -5); ctx.lineTo(-5, -5); ctx.closePath(); ctx.fill(); ctx.restore(); } }
    ctx.restore();
  }

  /** "LOOP 2/3" stinger whenever a new loop begins */
  private drawLoopBanner(v: ViewState, dt: number) {
    const L = this.loopShown;
    if (L.lv !== v.lv || L.loop !== v.loopIndex) { const fresh = L.lv === v.lv && v.loopIndex > L.loop; L.lv = v.lv; L.loop = v.loopIndex; L.k = fresh ? 0 : 9; }
    if (L.k > 1.3 || v.rewind) return;
    L.k += dt;
    const k = L.k, a = Math.min(1, k * 6, (1.3 - k) * 3);
    const ctx = this.ctx; ctx.save(); ctx.globalAlpha = a;
    const py = AY + v.sim.player.y * AS, y = py > AY + ARENA_H * AS * 0.5 ? AY + ARENA_H * AS * 0.27 : AY + ARENA_H * AS * 0.73, slide = (1 - Math.min(1, k * 5)) * 60;
    ctx.fillStyle = 'rgba(2,8,20,0.7)'; ctx.fillRect(AX, y - 46, ARENA_W * AS, 92);
    const col = ECHO_COLORS[(v.loopIndex - 2) % ECHO_COLORS.length] || PLAYER_COLOR;
    ctx.fillStyle = col; ctx.fillRect(AX, y - 46, ARENA_W * AS, 3); ctx.fillRect(AX, y + 43, ARENA_W * AS, 3);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 46px ${FONT}`; ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = PLAYER_COLOR; ctx.shadowBlur = 18;
    ctx.fillText(`${t('loop')} ${Math.min(v.loopIndex, v.maxLoops)}/${v.maxLoops}`, 640 - slide, y - 8);
    ctx.shadowBlur = 0; ctx.font = `700 20px ${FONT}`; ctx.fillStyle = col;
    ctx.fillText(t('echoesActive').replace('{n}', String(v.echoes.length)), 640 + slide, y + 28);
    ctx.restore();
  }

  /** chamber title card + new-mechanic tip; sits away from the spawn so it never hides the player */
  private drawIntro(v: ViewState, th: Theme) {
    const I = v.intro!; if (I.a <= 0) return;
    const ctx = this.ctx;
    const hasTip = !!I.tipHead;
    const w = 680, h = hasTip ? 182 : 96, x = 640 - w / 2;
    // pick the band (top / bottom) that hides the fewest key objects
    const lv = v.lv, keys = [lv.spawn, lv.core, lv.core, ...lv.placements];
    const cover = (y0: number) => keys.reduce((n, p) => { const sx = AX + p.x * AS, sy = AY + p.y * AS; return n + (sx > x - 20 && sx < x + w + 20 && sy > y0 - 20 && sy < y0 + h + 20 ? (p === lv.spawn ? 3 : 1) : 0); }, 0);
    const cands = [AY + ARENA_H * AS - h - 58, AY + 60, AY + (ARENA_H * AS - h) / 2]; // clear of the core bar (top) and objective pill (bottom)
    let y = cands[0], best = 99;
    for (const c of cands) { const n = cover(c); if (n < best) { best = n; y = c; } }
    ctx.save(); ctx.globalAlpha = I.a;
    ctx.fillStyle = 'rgba(2,8,20,0.9)'; this.roundRect(x, y, w, h, 14); ctx.fill();
    ctx.strokeStyle = th.edge; ctx.lineWidth = 2; this.roundRect(x, y, w, h, 14); ctx.stroke();
    ctx.fillStyle = th.accent; ctx.fillRect(x + 18, y + 14, 5, 66);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = `700 18px ${FONT}`; ctx.fillStyle = th.accent; ctx.fillText(I.head, x + 38, y + 34);
    ctx.font = `700 40px ${FONT}`; ctx.fillStyle = '#FFFFFF'; ctx.fillText(I.name, x + 38, y + 76);
    ctx.textAlign = 'right'; ctx.font = `700 18px ${FONT}`; ctx.fillStyle = '#FFD166'; ctx.fillText(I.par, x + w - 22, y + 34);
    if (hasTip) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x + 18, y + 94, w - 36, 1.5);
      ctx.textAlign = 'left'; ctx.font = `700 19px ${FONT}`; ctx.fillStyle = '#FFB020';
      ctx.fillText(I.tipHead!, x + 38, y + 122);
      const hw = ctx.measureText(I.tipHead!).width;
      ctx.font = `600 18px ${FONT}`; ctx.fillStyle = '#D6ECFA';
      if (hw > 200) this.wrap(I.tipBody || '', x + 38, y + 148, w - 70, 24, 2);
      else this.wrap(I.tipBody || '', x + 38 + hw + 14, y + 122, w - 80 - hw, 24, 3);
    }
    ctx.restore();
  }
  private wrap(text: string, x: number, y: number, maxW: number, lh: number, maxLines: number) {
    const ctx = this.ctx; const words = text.split(' '); let line = '', n = 0;
    for (const wd of words) {
      const test = line ? line + ' ' + wd : wd;
      if (ctx.measureText(test).width > maxW && line) { ctx.fillText(line, x, y + n * lh); n++; line = wd; if (n >= maxLines) return; }
      else line = test;
    }
    if (line) ctx.fillText(line, x, y + n * lh);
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
    // crew pips (one per loop)
    const x0 = 18 + Math.min(300, ctx.measureText(v.chamberLabel).width) + 22;
    ctx.font = `700 20px ${FONT}`; ctx.fillStyle = '#E6F7FF';
    const lt = `${t('crew')} ${Math.min(v.loopIndex, v.maxLoops)}/${v.maxLoops}`;
    ctx.fillText(lt, x0, 27);
    const px0 = x0 + ctx.measureText(lt).width + 14, step = v.maxLoops > 6 ? 17 : 22;
    for (let i = 0; i < v.maxLoops; i++) {
      const used = i < v.echoes.length, cur = i === v.echoes.length;
      const col = used ? ECHO_COLORS[i % ECHO_COLORS.length] : cur ? PLAYER_COLOR : 'rgba(255,255,255,0.18)';
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(px0 + i * step, 27, cur ? 8 : 6.5, 0, TAU); ctx.fill();
      if (cur) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke(); }
    }
    // big timer (center)
    const sim = v.sim;
    const remain = Math.max(0, (sim.loopLen - sim.t) / 60);
    const urgent = v.phase === 'running' && remain <= 2;
    ctx.textAlign = 'center'; ctx.font = `700 36px ${FONT}`;
    ctx.fillStyle = urgent ? (Math.sin(this.time * 14) > 0 ? '#FF4D6D' : '#FFD0D8') : v.phase === 'ready' ? '#7FA8C9' : '#FFFFFF';
    ctx.shadowColor = urgent ? '#FF4D6D' : '#00F5FF'; ctx.shadowBlur = 12;
    ctx.fillText(remain.toFixed(1) + 's', 700, 28);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'right'; ctx.font = `700 20px ${FONT}`; ctx.fillStyle = '#C4B5FD';
    ctx.fillText(`◆ ${v.shards}`, 850, 28);
    this.drawCoreBar(v);
  }

  /** vault core HP bar in the arena's top wall row */
  private coreShown = 1;
  private drawCoreBar(v: ViewState) {
    const ctx = this.ctx, sim = v.sim;
    const frac = Math.max(0, sim.coreHp / sim.coreMax);
    this.coreShown += (frac - this.coreShown) * Math.min(1, this.lastDt * 4);
    if (this.coreShown < frac) this.coreShown = frac;
    const w = 500, h = 20, x = 640 - w / 2, y = AY + 17;
    ctx.save();
    ctx.fillStyle = 'rgba(2,8,20,0.9)'; this.roundRect(x - 120, y - 8, w + 136, h + 16, 12); ctx.fill();
    ctx.strokeStyle = sim.coreShielded ? '#C4B5FD' : '#FFD166'; ctx.lineWidth = 2; this.roundRect(x - 120, y - 8, w + 136, h + 16, 12); ctx.stroke();
    ctx.font = `700 17px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = sim.coreShielded ? '#C4B5FD' : '#FFD166';
    ctx.fillText(sim.coreShielded ? t('coreShielded') : t('core'), x - 108, y + h / 2 + 1);
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(x, y, w * this.coreShown, h);
    const gr = ctx.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#FFE08A'); gr.addColorStop(1, '#E0901C');
    ctx.fillStyle = sim.coreShielded ? '#8B7BD8' : gr; ctx.fillRect(x, y, w * frac, h);
    // what each finished loop took off (stacked ticks from the right edge)
    let acc = 0;
    (v.loopDamage || []).forEach((d, i) => { acc += d; const fx = x + w * Math.max(0, 1 - acc / sim.coreMax); ctx.fillStyle = ECHO_COLORS[i % ECHO_COLORS.length]; ctx.fillRect(fx - 1, y - 3, 3, h + 6); });
    ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.font = `700 15px ${FONT}`;
    ctx.fillText(`${Math.ceil(frac * 100)}%`, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  }

  private drawTimeline(v: ViewState) {
    const ctx = this.ctx, sim = v.sim;
    const X0 = 150, X1 = 990, Y0 = TL_Y, H = 720 - TL_Y - 6;
    ctx.fillStyle = 'rgba(6,16,40,0.95)'; this.roundRect(X0 - 70, Y0, X1 - X0 + 130, H, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(79,216,255,0.35)'; ctx.lineWidth = 1.5; this.roundRect(X0 - 70, Y0, X1 - X0 + 130, H, 10); ctx.stroke();
    const maxT = sim.loopLen;
    const xOf = (tk: number) => X0 + (X1 - X0) * Math.min(1, tk / maxT);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.font = `700 15px ${FONT}`;
    for (let s = 0; s <= maxT / 60; s++) {
      const x = xOf(s * 60);
      ctx.fillStyle = 'rgba(159,223,255,0.22)'; ctx.fillRect(x, Y0 + 6, 1, H - 24);
      ctx.fillStyle = '#8FB8D6'; ctx.fillText(s + 's', x, Y0 + H - 18);
    }
    const lanes = v.echoes.length + 1;
    const laneH = Math.min(11, (H - 28) / lanes);
    const ly = (i: number) => Y0 + 6 + i * laneH;
    v.echoes.forEach((r, i) => {
      const col = ECHO_COLORS[i % ECHO_COLORS.length], y = ly(i);
      const ag = sim.agents.find(a => a.idx === i);
      const endT = ag && !ag.alive && ag.downT >= 0 ? ag.downT : r.samples.length;
      ctx.fillStyle = col; ctx.globalAlpha = 0.6; ctx.fillRect(X0, y + laneH / 2 - 1.5, xOf(endT) - X0, 3);
      ctx.globalAlpha = 1;
      if (r.end === 'down' || (ag && !ag.alive)) { // where this echo goes down
        const xx = xOf(endT); ctx.strokeStyle = '#FF4D6D'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(xx - 4, y + laneH / 2 - 4); ctx.lineTo(xx + 4, y + laneH / 2 + 4); ctx.moveTo(xx + 4, y + laneH / 2 - 4); ctx.lineTo(xx - 4, y + laneH / 2 + 4); ctx.stroke();
      }
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X0 - 14, y + laneH / 2, Math.min(5, laneH / 2), 0, TAU); ctx.fill();
      const d = v.loopDamage?.[i];
      if (d !== undefined && laneH >= 8) { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `700 ${Math.min(12, laneH + 1)}px ${FONT}`; ctx.fillStyle = col; ctx.fillText(`${Math.round(d / sim.coreMax * 100)}%`, X1 + 8, y + laneH / 2); }
    });
    const y = ly(v.echoes.length);
    ctx.fillStyle = PLAYER_COLOR; ctx.fillRect(X0, y + laneH / 2 - 2, xOf(sim.t) - X0, 4);
    ctx.fillStyle = PLAYER_COLOR; ctx.beginPath(); ctx.arc(X0 - 14, y + laneH / 2, Math.min(6, laneH / 2 + 1), 0, TAU); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    const cx = xOf(v.rewind ? v.rewind.fromT * (1 - v.rewind.k) : sim.t);
    ctx.fillStyle = '#FFFFFF'; ctx.shadowColor = '#00F5FF'; ctx.shadowBlur = 10; ctx.fillRect(cx - 1.5, Y0 + 3, 3, H - 20); ctx.shadowBlur = 0;
    ctx.beginPath(); ctx.moveTo(cx - 7, Y0 + 2); ctx.lineTo(cx + 7, Y0 + 2); ctx.lineTo(cx, Y0 + 10); ctx.closePath(); ctx.fill();
  }
  private drawRewindFx(k: number, dmg = -1) {
    const ctx = this.ctx, cv = this.canvas;
    // chromatic aberration: the arena layer shifted with additive red/cyan tints. v1.2: the tinted copies are
    // built once per chamber from our own offscreen layer, so the effect never reads back the live canvas
    // (that readback cost ~90-125 ms per frame at 1080p with software canvas).
    const amp = 10 * Math.sin(Math.PI * k) + 2;
    if (this.tintKey !== this.staticKey) {
      this.tintKey = this.staticKey;
      for (const [i, col] of [[0, '#ff0040'], [1, '#00e5ff']] as [number, string][]) {
        const c = this.tintCv[i]; c.width = this.staticCv.width; c.height = this.staticCv.height;
        const f = c.getContext('2d')!;
        f.drawImage(this.staticCv, 0, 0);
        f.globalCompositeOperation = 'multiply'; f.fillStyle = col; f.fillRect(0, 0, c.width, c.height);
        f.globalCompositeOperation = 'destination-in'; f.drawImage(this.staticCv, 0, 0);
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.45;
    ctx.drawImage(this.tintCv[0], AX + amp, AY, ARENA_W * AS, ARENA_H * AS);
    ctx.drawImage(this.tintCv[1], AX - amp, AY, ARENA_W * AS, ARENA_H * AS);
    ctx.restore();
    void cv;
    // CRT horizontal scanlines + rolling bar + tint
    ctx.fillStyle = 'rgba(0,10,30,0.25)';
    ctx.beginPath(); for (let y = 0; y < 720; y += 4) ctx.rect(0, y, 1280, 2); ctx.fill();
    const by = (k * 2.5 % 1) * 720;
    ctx.fillStyle = 'rgba(180,240,255,0.12)'; ctx.fillRect(0, by, 1280, 40);
    ctx.fillStyle = `rgba(0,245,255,${0.10 * Math.sin(Math.PI * k)})`; ctx.fillRect(0, 0, 1280, 720);
    for (let i = 0; i < 6; i++) { const y = Math.random() * 720; ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(0, y, 1280, 1 + Math.random() * 3); }
    const a = 0.95 * Math.min(1, k * 6, (1 - k) * 5);
    this.bigText('◀◀ ' + t('rewind'), 640, 330, '#E0FBFF', 56, a);
    if (dmg >= 0) this.bigText(t('loopDmg').replace('{n}', String(Math.round(dmg * 100))), 640, 392, '#FFD166', 28, a);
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
