// Store cover renderer (bundled by scripts/make_covers.mjs). Draws a real in-game moment
// (chamber 23 "Quorum", final loop: four echoes holding the pads while the live player
// breaks in) with the game's own renderer, then the title on top. Query: ?w=&h=
import { CanvasRenderer, type ViewState } from '../src/ui/CanvasRenderer';
import { parseChamber } from '../src/game/level';
import { Sim } from '../src/game/Simulation';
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
  // A composed "key art" moment built from real game objects: four echoes cooperating
  // (pad holder, shield blocking a laser, EMP on a drone, a dash) while the live player
  // runs out with the Data Vault. Everything is drawn by the game's own renderer.
  const lv = parseChamber({
    id: 99, sector: 4, name: 'Cover', maxLoops: 5, par: 5, gadgets: ['dash', 'shield', 'emp'], solution: [[]],
    map: [
      '####################',
      '####################',
      '####################',
      '#####L#######L######',
      '#...#..............#',
      '#...A..............#',
      '#.a.#..............#',
      '#...#..............#',
      '#...#.........X....#',
      '#...#...V..........#',
      '####################',
    ],
    lasers: [{ dir: 'D' }, { dir: 'D' }],
    drones: [{ wp: [[11, 8], [16, 8]], speed: 60, fov: 70 }, { wp: [[18, 5], [16, 5]], speed: 40, fov: 70, range: 4.5 }],
  });
  const T = 64, C = (v: number) => (v + 0.5) * T;
  type P = [number, number];
  const path = (pts: P[], endT: number, speed: number, extra: (i: number, s: any) => void = () => { }) => {
    // walk the polyline backwards from its end so the body arrives at pts[last] on tick endT
    const out: { x: number; y: number }[] = [];
    let x = C(pts[pts.length - 1][0]), y = C(pts[pts.length - 1][1]);
    out.push({ x, y });
    for (let k = pts.length - 2; k >= 0 && out.length <= endT; k--) {
      const tx = C(pts[k][0]), ty = C(pts[k][1]);
      while (out.length <= endT) { const dx = tx - x, dy = ty - y, d = Math.hypot(dx, dy); if (d < speed) { x = tx; y = ty; break; } x += dx / d * speed; y += dy / d * speed; out.push({ x, y }); }
    }
    while (out.length <= endT) out.push({ x, y });
    out.reverse();
    const samples = out.map((p, i) => { const n = out[Math.min(out.length - 1, i + 1)], pr = out[Math.max(0, i - 1)]; const s = { x: p.x, y: p.y, angle: Math.atan2(n.y - pr.y || 0.0001, n.x - pr.x), gadgetActive: false, gadgetTrigger: false, gadgetType: 'dash' as const }; extra(i, s); return s; });
    return { samples, tailShield: 0, levels: { dash: 1, shield: 3, emp: 1, lure: 1 } };
  };
  const END = 60;
  const e1 = path([[6, 9], [3, 9], [2, 6]], END, 3);
  const e2 = path([[7, 8], [6, 6], [5, 5]], END, 3, (i, s) => { if (i > 30) { s.gadgetActive = true; s.gadgetType = 'shield'; s.angle = -Math.PI / 2; } });
  const e3 = path([[9, 9], [11, 7], [12, 6.4]], END, 3, (i, s) => { if (i === END - 4) { s.gadgetTrigger = true; s.gadgetType = 'emp'; } });
  const e4 = path([[3.5, 8.6], [5.6, 8.6], [8.6, 8.6]], END, 4, (i, s) => { if (i > END - 9) { s.gadgetActive = true; s.gadgetType = 'dash'; s.angle = 0; } });
  // echo 4 moves at dash speed for its last 9 ticks
  for (let i = END - 9; i <= END; i++) { e4.samples[i].x = C(6.1) + (i - (END - 9)) * 16.7; e4.samples[i].y = C(8.6); }
  const sim = new Sim(lv, [e1, e2, e3, e4], { dash: 1, shield: 3, emp: 1, lure: 1 }, ['dash']);
  const pl = path([[6, 7.6], [7.6, 7.2], [10.2, 6.6]], END, 4);
  for (let t = 0; t <= END; t++) {
    const before = sim;
    sim.step({ mx: 0, my: 0, gadget: false });
    sim.x = pl.samples[t].x; sim.y = pl.samples[t].y; sim.px = pl.samples[Math.max(0, t - 1)].x; sim.py = pl.samples[Math.max(0, t - 1)].y; sim.angle = pl.samples[t].angle;
    sim.result = null;
    if (t > END - 30) r.onEvents(before.events, before);
  }
  sim.rec = pl.samples.slice(0, END + 1) as any; sim.carrying = true; sim.doorOpen[0] = true; sim.computeBeams();
  const v: ViewState = { lv, sim, echoes: sim.echoes, phase: 'running', loopIndex: 5, maxLoops: 5, hud: false, labels: false, touch: false, chamberLabel: '', shards: 0, readyPulse: 0, paused: false };
  for (let i = 0; i < 14; i++) { ctx.setTransform(1, 0, 0, 1, 0, 0); r.renderArena(v, 1, -5000, -5000, 1 / 60); }
  // frame the action: arena zoomed so it fills the cover, centred on the vault door
  const focusX = Number(q.get('fx') || (H > W * 1.1 ? 600 : H > W * 0.9 ? 560 : 600)), focusY = Number(q.get('fy') || 430);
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
  ctx.fillText('8-SECOND LOOP', W / 2 + sub * 0.17, sy);
  (ctx as any).letterSpacing = '0px';
  ctx.shadowBlur = 0;
  (window as any).done = true;
}
main();
