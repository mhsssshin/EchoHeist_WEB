// Store cover renderer (bundled by scripts/make_covers.mjs). Draws a real in-game moment: the
// AutoPilot crew's final loop in vault 22 "Parallax" (five echoes + the live player fighting
// around the core) with the game's own renderer, then the title on top. Query: ?w=&h=
import { CanvasRenderer, type ViewState } from '../src/ui/CanvasRenderer';
import { getLevel } from '../src/game/data/chambers';
import { EchoRecorder } from '../src/game/EchoRecorder';
import { AutoPilot } from '../src/game/Bot';
import fontUrl from '../src/assets/chakra-bold.woff2';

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
main();
