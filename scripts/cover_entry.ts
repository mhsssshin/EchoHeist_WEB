// Store cover renderer (bundled by scripts/make_covers.mjs). Draws a real in-game moment: the
// AutoPilot crew's final loop in vault 22 "Parallax" (five echoes + the live player fighting
// around the core) with the game's own renderer, then the title on top. Query: ?w=&h=
import { CanvasRenderer, type ViewState } from '../src/ui/CanvasRenderer';
import { getLevel } from '../src/game/data/chambers';
import { EchoRecorder } from '../src/game/EchoRecorder';
import { AutoPilot } from '../src/game/Bot';
import fontUrl from '../src/assets/chakra-bold.woff2';
import { agent, glow, type Spr } from '../src/ui/Sprites';
import { ECHO_COLORS, PLAYER_COLOR } from '../src/game/types';

const q = new URLSearchParams(location.search);
const W = Number(q.get('w') || 1920), H = Number(q.get('h') || 1080);
const cv = document.getElementById('c') as HTMLCanvasElement;
cv.width = W; cv.height = H; cv.style.width = W + 'px'; cv.style.height = H + 'px';
const r = new CanvasRenderer(cv);
const ctx = cv.getContext('2d')!;

async function main() {
  const ff = new FontFace('Chakra Petch', `url(${fontUrl})`, { weight: '700' });
  await ff.load(); (document as any).fonts.add(ff);
  const base = getLevel(Number(q.get('v') || 22));
  const LOOPS = base.parLoops, STOP = Number(q.get('t') || 250);
  const lv = { ...base, coreHp: 1e9, maxLoops: LOOPS };
  const rec = new EchoRecorder(lv, { power: 0, rate: 0, armor: 0, dash: 0 });
  for (let li = 0; li < LOOPS; li++) {
    const bot = new AutoPilot(li, LOOPS); rec.start();
    for (let g = 0; g < 700; g++) {
      const sim = rec.sim;
      if (li === LOOPS - 1 && sim.t >= STOP) break;
      const ph = rec.tick(bot.next(sim));
      if (li === LOOPS - 1 && sim.t > STOP - 40) r.onEvents(sim.events, sim);
      if (ph === 'down') { rec.endLoop('down'); break; }
      if (rec.loopIndex !== li + 1) break;
    }
  }
  const sim = rec.sim;
  sim.coreMax = 1e9; sim.coreHp = 0.38e9; // show a cracked core
  const v: ViewState = { lv: base, sim, echoes: rec.echoes, phase: 'running', loopIndex: LOOPS, maxLoops: LOOPS, hud: false, labels: false, touch: false, chamberLabel: '', shards: 0, readyPulse: 0, paused: false };
  for (let i = 0; i < 14; i++) { ctx.setTransform(1, 0, 0, 1, 0, 0); r.renderArena(v, 1, -5000, -5000, 1 / 60); }
  if (H > W * 0.9 && H <= W * 1.1 && !q.get('legacy')) { squarePoster(v, base.core); (window as any).done = true; return; }
  // frame the action: arena zoomed so it fills the cover, centred on the vault door
  const focusX = Number(q.get('fx') || (H > W * 1.1 ? 860 : H > W * 0.9 ? 820 : 760)), focusY = Number(q.get('fy') || 400);
  const portrait = H > W * 1.1, square = !portrait && H > W * 0.9;
  const zoom = Number(q.get('z') || 1.35);
  const k = portrait ? W / 640 : square ? W / 860 : Math.max(W / 1280, H / 704) * zoom;
  const ox = Math.min(0, Math.max(W - 1280 * k, W / 2 - focusX * k));
  const oy = portrait ? H - 704 * k : square ? H - 704 * k + 60 : Math.min(0, Math.max(H - 704 * k, H * 0.64 - focusY * k));
  ctx.fillStyle = '#050d22'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(90,190,255,0.08)'; ctx.lineWidth = 1;
  for (let x = ox % (64 * k); x < W; x += 64 * k) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = oy % (64 * k); y < H; y += 64 * k) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  r.renderArena(v, k, ox, oy, 0.2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (portrait || square) { // melt the arena's top edge into the background behind the title (no hard band)
    const tf = ctx.createLinearGradient(0, 0, 0, oy + 330 * k);
    tf.addColorStop(0, '#050d22'); tf.addColorStop(Math.min(0.9, (oy + 40) / (oy + 330 * k)), 'rgba(5,13,34,0.85)'); tf.addColorStop(1, 'rgba(5,13,34,0)');
    ctx.fillStyle = tf; ctx.fillRect(0, 0, W, oy + 330 * k);
  }
  // vignette + top fade for the title
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(3,8,22,0.92)'); g.addColorStop(portrait ? 0.32 : 0.42, 'rgba(3,8,22,0.35)'); g.addColorStop(0.75, 'rgba(3,8,22,0.05)'); g.addColorStop(1, 'rgba(3,8,22,0.55)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
  rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  // title
  const unit = Math.min(W / 1920, H / 1080) * (portrait ? 1.45 : square ? 1.25 : 1);
  const size = Math.round((portrait ? 150 : 176) * unit * (portrait ? 1.25 : 1));
  const cy = portrait ? H * 0.17 : H * 0.2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${size}px "Chakra Petch"`;
  const line = (txt: string, y: number, col: string, glow: string, dx = 0) => { ctx.shadowColor = glow; ctx.shadowBlur = size * 0.35; ctx.fillStyle = col; ctx.fillText(txt, W / 2 + dx, y); };
  if (portrait) {
    ctx.globalAlpha = 0.6; line('ECHO', cy, '#F43F5E', '#F43F5E', size * 0.04); line('HEIST', cy + size * 0.92, '#3B82F6', '#3B82F6', -size * 0.04); ctx.globalAlpha = 1;
    line('ECHO', cy, '#E9FEFF', '#00F5FF'); line('HEIST', cy + size * 0.92, '#00F5FF', '#00F5FF');
  } else {
    ctx.globalAlpha = 0.6; line('ECHO HEIST', cy, '#F43F5E', '#F43F5E', size * 0.035); line('ECHO HEIST', cy, '#3B82F6', '#3B82F6', -size * 0.035); ctx.globalAlpha = 1;
    line('ECHO HEIST', cy, '#E9FEFF', '#00F5FF');
  }
  ctx.shadowBlur = 0;
  const sub = Math.round(size * 0.27);
  ctx.font = `700 ${sub}px "Chakra Petch"`;
  const sy = portrait ? cy + size * 1.62 : cy + size * 0.78;
  ctx.shadowColor = '#FFB020'; ctx.shadowBlur = sub * 0.6; ctx.fillStyle = '#FFB020';
  (ctx as any).letterSpacing = `${Math.round(sub * 0.35)}px`;
  ctx.fillText('CREW OF ONE', W / 2 + sub * 0.17, sy);
  (ctx as any).letterSpacing = '0px';
  ctx.shadowBlur = 0;
  (window as any).done = true;
}

// ---- square cover (store thumbnail is shown at ~250 px): one big readable moment instead of a wide arena crop ----
// The core bursts in the centre while three large crew members (you + two echoes with their replay trails) fire into
// it; background one exposure step brighter than the arena, dark outlines + light rims on every figure, title only.
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function tint(s: Spr, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = s.cv.width; c.height = s.cv.height;
  const g = c.getContext('2d')!; g.drawImage(s.cv, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, c.width, c.height);
  return c;
}
function figure(x: number, y: number, ang: number, color: string, holo: boolean, size: number, alpha = 1) {
  const s = agent(color, holo), sc = size / s.w;
  const dark = tint(s, '#02050c'), rim = tint(s, holo ? color : '#FFFFFF');
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.globalAlpha = alpha;
  const draw = (c: CanvasImageSource, dx: number, dy: number, k = 1) => ctx.drawImage(c, -s.w * sc * k / 2 + dx, -s.h * sc * k / 2 + dy, s.w * sc * k, s.h * sc * k);
  const o = size * 0.075;
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; draw(dark, Math.cos(a) * o, Math.sin(a) * o); }
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; draw(rim, Math.cos(a) * o * 0.45, Math.sin(a) * o * 0.45); }
  // gun toward the core (+x), drawn like the in-game agent
  ctx.fillStyle = '#02050c'; ctx.fillRect(size * 0.18, -size * 0.1, size * 0.42, size * 0.2);
  ctx.fillStyle = '#e8f1ff'; ctx.fillRect(size * 0.2, -size * 0.065, size * 0.36, size * 0.13); ctx.fillStyle = color; ctx.fillRect(size * 0.5, -size * 0.065, size * 0.08, size * 0.13);
  draw(s.cv, 0, 0);
  ctx.restore();
}
function tracer(x0: number, y0: number, x1: number, y1: number, color: string) {
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  for (const [w, a, c] of [[18, 0.18, color], [8, 0.55, color], [3, 1, '#FFFFFF']] as const) { ctx.strokeStyle = c; ctx.globalAlpha = a; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  ctx.restore();
}
function squarePoster(v: ViewState, core: { x: number; y: number }) {
  const S = W; // 800
  // arena behind, zoomed on the core, crew of the sim hidden (the big figures replace them)
  const sim = v.sim; for (const a of sim.agents) { a.gone = true; a.alive = false; }
  sim.coreHp = 0.12e9;
  const k = 1.55 * S / 800, cx = S * 0.5, cy = S * 0.6;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#1a2440'; ctx.fillRect(0, 0, S, S);
  r.renderArena(v, k, cx - core.x * k, cy - core.y * k, 0.2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // one exposure step up + cool/warm split so figures separate from the floor
  ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = 'rgba(70,95,150,0.42)'; ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = 'source-over';
  // core explosion
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const R = S * 0.36;
  const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  bg.addColorStop(0, 'rgba(255,255,240,1)'); bg.addColorStop(0.16, 'rgba(255,236,160,0.95)'); bg.addColorStop(0.42, 'rgba(255,170,40,0.55)'); bg.addColorStop(1, 'rgba(255,90,40,0)');
  ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 14; i++) { // light rays
    const a = i / 14 * Math.PI * 2 + rnd() * 0.2, l = R * (1.05 + rnd() * 0.6), w = 0.05 + rnd() * 0.05;
    const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, l); rg.addColorStop(0, 'rgba(255,230,150,0.55)'); rg.addColorStop(1, 'rgba(255,160,40,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, l, a - w, a + w); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,220,140,0.9)'; ctx.lineWidth = S * 0.012; ctx.beginPath(); ctx.arc(cx, cy, R * 0.62, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,190,90,0.45)'; ctx.lineWidth = S * 0.006; ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2); ctx.stroke();
  for (let i = 0; i < 46; i++) { // debris sparks
    const a = rnd() * Math.PI * 2, d = R * (0.3 + rnd() * 0.85), l = S * (0.012 + rnd() * 0.03);
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    ctx.strokeStyle = rnd() < 0.7 ? '#FFD166' : '#FFFFFF'; ctx.globalAlpha = 0.5 + rnd() * 0.5; ctx.lineWidth = S * (0.003 + rnd() * 0.004);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  ctx.restore();
  // crew: you (front, solid) + two echoes (holo, with fading replay trails), all firing into the core
  const crew = [
    { x: S * 0.25, y: S * 0.81, col: PLAYER_COLOR, holo: false, size: S * 0.24, trail: [] as [number, number][] },
    { x: S * 0.21, y: S * 0.46, col: ECHO_COLORS[0]!, holo: true, size: S * 0.19, trail: [[-0.075, -0.05], [-0.14, -0.095]] },
    { x: S * 0.79, y: S * 0.49, col: ECHO_COLORS[1]!, holo: true, size: S * 0.19, trail: [[0.075, -0.05], [0.14, -0.095]] },
  ];
  for (const c of crew) {
    const ang = Math.atan2(cy - c.y, cx - c.x);
    c.trail.forEach(([dx, dy], i) => figure(c.x + dx * S, c.y + dy * S, ang, c.col, true, c.size * 0.92, 0.32 - i * 0.12));
  }
  for (const c of crew) { const ang = Math.atan2(cy - c.y, cx - c.x); const gx = c.x + Math.cos(ang) * c.size * 0.62, gy = c.y + Math.sin(ang) * c.size * 0.62; tracer(gx, gy, cx - Math.cos(ang) * R * 0.18, cy - Math.sin(ang) * R * 0.18, c.col); }
  for (const c of crew) {
    const ang = Math.atan2(cy - c.y, cx - c.x);
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.5; const gs = glow(c.col); ctx.drawImage(gs.cv, c.x - c.size, c.y - c.size, c.size * 2, c.size * 2); ctx.restore();
    if (!c.holo) { ctx.save(); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = S * 0.007; ctx.setLineDash([S * 0.024, S * 0.016]); ctx.beginPath(); ctx.arc(c.x, c.y, c.size * 0.66, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    figure(c.x, c.y, ang, c.col, c.holo, c.size);
  }
  // title plate: darker band only behind the letters, the rest of the cover stays bright
  const tg = ctx.createLinearGradient(0, 0, 0, S * 0.36);
  tg.addColorStop(0, 'rgba(3,8,22,0.92)'); tg.addColorStop(0.7, 'rgba(3,8,22,0.6)'); tg.addColorStop(1, 'rgba(3,8,22,0)');
  ctx.fillStyle = tg; ctx.fillRect(0, 0, S, S * 0.36);
  const size = Math.round(S * 0.145), ty = S * 0.15;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${size}px "Chakra Petch"`;
  (ctx as any).letterSpacing = `${Math.round(size * 0.02)}px`;
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#02050c'; ctx.lineWidth = size * 0.16; ctx.strokeText('ECHO HEIST', S / 2, ty);
  ctx.globalAlpha = 0.75; ctx.fillStyle = '#F43F5E'; ctx.fillText('ECHO HEIST', S / 2 + size * 0.035, ty); ctx.fillStyle = '#3B82F6'; ctx.fillText('ECHO HEIST', S / 2 - size * 0.035, ty); ctx.globalAlpha = 1;
  ctx.shadowColor = '#00F5FF'; ctx.shadowBlur = size * 0.3; ctx.fillStyle = '#F2FEFF'; ctx.fillText('ECHO HEIST', S / 2, ty); ctx.shadowBlur = 0;
  (ctx as any).letterSpacing = '0px';
  // light corner vignette only
  const rg = ctx.createRadialGradient(S / 2, S * 0.55, S * 0.45, S / 2, S * 0.55, S * 0.8);
  rg.addColorStop(0, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, S, S);
}
main();
