// Pre-rendered procedural sprites (v1.1 art pass): agent / echo characters, drone chassis,
// vault core, glow puffs. Everything is painted once into offscreen canvases at SS× world
// resolution and blitted each frame, so the per-frame cost stays tiny.

const SS = 3; // supersample factor (world px -> sprite px)

export interface Spr { cv: HTMLCanvasElement; w: number; h: number } // w/h in world px

function make(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): Spr {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * SS); cv.height = Math.ceil(h * SS);
  const g = cv.getContext('2d')!;
  g.scale(SS, SS); g.translate(w / 2, h / 2);
  paint(g);
  return { cv, w, h };
}

export function blit(ctx: CanvasRenderingContext2D, s: Spr, x: number, y: number, rot = 0, scale = 1) {
  if (rot === 0 && scale === 1) { ctx.drawImage(s.cv, x - s.w / 2, y - s.h / 2, s.w, s.h); return; }
  ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); if (scale !== 1) ctx.scale(scale, scale);
  ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h); ctx.restore();
}

function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function shade(hex: string, k: number) { // k<0 darker, k>0 lighter
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (k < 0) { r *= 1 + k; g *= 1 + k; b *= 1 + k; } else { r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

const cache = new Map<string, Spr>();
function cached(key: string, f: () => Spr) { let s = cache.get(key); if (!s) { s = f(); cache.set(key, s); } return s; }

/** soft additive glow puff (draw with 'lighter') */
export function glow(color: string): Spr {
  return cached('glow' + color, () => make(64, 64, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 32);
    gr.addColorStop(0, hexA(color, 0.9)); gr.addColorStop(0.25, hexA(color, 0.4)); gr.addColorStop(1, hexA(color, 0));
    g.fillStyle = gr; g.fillRect(-32, -32, 64, 64);
  }));
}

/**
 * Top-down heist agent facing +x. `holo` paints the translucent hologram look used by echoes.
 * Sprite box 48x48 world px, body radius ≈ 16.
 */
export function agent(color: string, holo: boolean): Spr {
  return cached(`agent${color}${holo}`, () => make(48, 48, (g) => {
    const suitA = holo ? shade(color, -0.35) : '#2a3448';
    const suitB = holo ? shade(color, -0.65) : '#121826';
    const trim = holo ? '#FFFFFF' : color;
    if (!holo) { // drop shadow
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.ellipse(2, 3, 17, 17, 0, 0, Math.PI * 2); g.fill();
    }
    // backpack (rear, -x)
    g.fillStyle = suitB; rr(g, -17, -9, 11, 18, 3); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.15)'; g.lineWidth = 1; g.stroke();
    g.fillStyle = trim; g.fillRect(-15, -6, 2, 12);
    g.fillStyle = holo ? '#FFFFFF' : '#FFD166'; g.beginPath(); g.arc(-11, 0, 2, 0, Math.PI * 2); g.fill();
    // shoulders / torso
    const tg = g.createLinearGradient(-6, -16, 6, 16);
    tg.addColorStop(0, shade(suitA, 0.25)); tg.addColorStop(0.5, suitA); tg.addColorStop(1, suitB);
    g.fillStyle = tg; g.beginPath(); g.ellipse(-1, 0, 10, 15.5, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 1.2; g.stroke();
    // shoulder pads
    for (const sy of [-1, 1]) {
      const pg = g.createRadialGradient(0, sy * 10, 1, 0, sy * 10, 7);
      pg.addColorStop(0, shade(suitA, 0.45)); pg.addColorStop(1, suitB);
      g.fillStyle = pg; g.beginPath(); g.ellipse(0, sy * 11, 6, 5, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = trim; g.lineWidth = 1.1; g.beginPath(); g.ellipse(0, sy * 11, 6, 5, 0, sy > 0 ? 0.2 : Math.PI + 0.2, sy > 0 ? Math.PI - 0.2 : Math.PI * 2 - 0.2); g.stroke();
    }
    // hands (front corners)
    g.fillStyle = holo ? shade(color, 0.2) : '#3b4762';
    g.beginPath(); g.arc(9, -11, 3.2, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(9, 11, 3.2, 0, Math.PI * 2); g.fill();
    // chest trim stripe
    g.strokeStyle = trim; g.lineWidth = 1.4; g.globalAlpha = 0.9;
    g.beginPath(); g.moveTo(4, -9); g.quadraticCurveTo(8, 0, 4, 9); g.stroke(); g.globalAlpha = 1;
    // helmet
    const hg = g.createRadialGradient(-1, -3, 1, 2, 0, 9.5);
    hg.addColorStop(0, holo ? shade(color, 0.3) : '#56627e'); hg.addColorStop(0.6, holo ? shade(color, -0.3) : '#232c40'); hg.addColorStop(1, holo ? shade(color, -0.6) : '#0d121d');
    g.fillStyle = hg; g.beginPath(); g.arc(2, 0, 8.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 1; g.stroke();
    // visor (front arc, glowing)
    g.save(); g.shadowColor = holo ? '#FFFFFF' : color; g.shadowBlur = 6;
    const vg = g.createLinearGradient(4, -7, 10, 7);
    vg.addColorStop(0, '#FFFFFF'); vg.addColorStop(0.35, holo ? '#FFFFFF' : color); vg.addColorStop(1, holo ? shade(color, 0.4) : shade(color, -0.3));
    g.fillStyle = vg; g.beginPath(); g.arc(2, 0, 8.6, -1.05, 1.05); g.arc(2, 0, 4.2, 0.95, -0.95, true); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.beginPath(); g.ellipse(7.3, -3.4, 1.4, 0.8, 0.6, 0, Math.PI * 2); g.fill();
    // hologram scanlines
    if (holo) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(255,255,255,0.14)';
      for (let y = -24; y < 24; y += 3) g.fillRect(-24, y, 48, 1);
      g.globalCompositeOperation = 'source-over';
    }
  }));
}

/** drone chassis (no eye / rotors: those animate) — 52x52 world px */
export function droneBody(): Spr {
  return cached('drone', () => make(56, 56, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.4)'; g.beginPath(); g.arc(3, 5, 22, 0, Math.PI * 2); g.fill();
    // arms
    for (let i = 0; i < 4; i++) {
      g.save(); g.rotate(Math.PI / 4 + i * Math.PI / 2);
      const ag = g.createLinearGradient(0, -3, 0, 3); ag.addColorStop(0, '#5a6680'); ag.addColorStop(1, '#1b2232');
      g.fillStyle = ag; g.fillRect(8, -3, 15, 6);
      g.fillStyle = '#0c111b'; g.beginPath(); g.arc(22, 0, 5.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#6b7896'; g.lineWidth = 1.2; g.stroke();
      g.restore();
    }
    // hull
    const hg = g.createRadialGradient(-5, -6, 2, 0, 0, 15);
    hg.addColorStop(0, '#7b88a6'); hg.addColorStop(0.5, '#323c55'); hg.addColorStop(1, '#141a28');
    g.fillStyle = hg; g.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; g.lineTo(Math.cos(a) * 14, Math.sin(a) * 14); }
    g.closePath(); g.fill();
    g.strokeStyle = '#0a0e17'; g.lineWidth = 1.5; g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, 9.5, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
    // hazard ticks
    g.fillStyle = '#FFB020';
    for (let i = 0; i < 4; i++) { g.save(); g.rotate(i * Math.PI / 2); g.fillRect(-1.5, -13, 3, 3); g.restore(); }
  }));
}

/** gold data-core loot (the vault prize) — 56x56 */
export function vaultCore(): Spr {
  return cached('vault', () => make(56, 56, (g) => {
    const facets = 6;
    for (let i = 0; i < facets; i++) {
      const a0 = i * Math.PI * 2 / facets - Math.PI / 2, a1 = a0 + Math.PI * 2 / facets;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a0) * 20, Math.sin(a0) * 20); g.lineTo(Math.cos(a1) * 20, Math.sin(a1) * 20); g.closePath();
      const l = 0.5 + 0.5 * Math.cos(a0 + 0.5 + Math.PI * 0.75);
      g.fillStyle = `rgb(${200 + 55 * l | 0},${130 + 100 * l | 0},${20 + 90 * l | 0})`; g.fill();
    }
    g.strokeStyle = '#FFF4C8'; g.lineWidth = 1.6;
    g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 - Math.PI / 2; g.lineTo(Math.cos(a) * 20, Math.sin(a) * 20); } g.closePath(); g.stroke();
    g.fillStyle = '#FFF8DC'; g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 - Math.PI / 2; g.lineTo(Math.cos(a) * 8, Math.sin(a) * 8); } g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.ellipse(-7, -9, 4, 1.8, -0.6, 0, Math.PI * 2); g.fill();
  }));
}

/** laser emitter housing facing +x — 64x64 */
export function emitter(): Spr {
  return cached('emitter', () => make(64, 64, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.45)'; rr(g, -25, -23, 52, 52, 8); g.fill();
    const bg = g.createLinearGradient(-26, -26, 26, 26); bg.addColorStop(0, '#4a3048'); bg.addColorStop(1, '#170a16');
    g.fillStyle = bg; rr(g, -27, -27, 52, 52, 8); g.fill();
    g.strokeStyle = '#FF5A7A'; g.lineWidth = 2; rr(g, -22, -22, 42, 42, 6); g.stroke();
    g.fillStyle = 'rgba(255,90,122,0.25)'; for (let i = -16; i <= 12; i += 7) g.fillRect(-18, i, 10, 3);
    const lg = g.createLinearGradient(8, -8, 24, 8); lg.addColorStop(0, '#7a8296'); lg.addColorStop(1, '#262b38');
    g.fillStyle = lg; g.fillRect(6, -9, 20, 18);
    g.strokeStyle = '#0b0d14'; g.lineWidth = 1.5; g.strokeRect(6, -9, 20, 18);
  }));
}

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
