// Node-side test entry (bundled by esbuild in run_sim_tests.mjs).
export { CHAMBERS, getLevel } from '../src/game/data/chambers';
export { generateDaily, dateSeed } from '../src/game/DailyGenerator';
export { runBot, crewDamage } from '../src/game/Bot';
export { BASE_LEVELS, MAXED_LEVELS } from '../src/game/data/upgrades';
export { ECHO_COLORS, PLAYER_COLOR } from '../src/game/types';
import { getLevel } from '../src/game/data/chambers';
import { AutoPilot, runBot } from '../src/game/Bot';
import { BASE_LEVELS } from '../src/game/data/upgrades';
import { FixedStepper } from '../src/core/Engine';
import { EchoRecorder } from '../src/game/EchoRecorder';
import { Sim, CORE_R } from '../src/game/Simulation';
import { parseLevel, type LevelSrc } from '../src/game/level';
import type { InputFrame, Recording } from '../src/game/types';

/** Campaign check: clears in exactly par loops at Lv.0; cannot with par-1 loops; still clears maxed. */
export function solveVault(id: number) {
  const lv = getLevel(id);
  const a = runBot(lv, BASE_LEVELS);
  const short = lv.parLoops > 1 ? runBot({ ...lv, maxLoops: lv.parLoops - 1 }, BASE_LEVELS) : { ok: false, loops: 0 };
  const b = runBot(lv, { power: 4, rate: 4, armor: 4, dash: 4 });
  return { ok: a.ok, loops: a.loops, ticks: a.ticks, log: a.log, shortOk: short.ok, maxedOk: b.ok, maxedLoops: b.loops, damage: a.damage.map(Math.round) };
}

// ───────────── determinism across render frame rates ─────────────
/** Run the AutoPilot once to get the exact per-tick input log of every loop. */
export function inputLog(id: number) {
  const lv = getLevel(id);
  const r = runBot(lv, BASE_LEVELS);
  const loops: InputFrame[][] = [];
  const rec = new EchoRecorder(lv, BASE_LEVELS);
  for (let li = 0; li < r.loops; li++) {
    const bot = new AutoPilot(li, rec.maxLoops); rec.start();
    const log: InputFrame[] = [];
    for (let g = 0; g < 2000; g++) {
      const inp = bot.next(rec.sim); log.push(inp);
      const ph = rec.tick(inp);
      if (ph === 'clear') break;
      if (ph === 'down') { rec.endLoop('down'); break; }
      if (rec.loopIndex !== li + 1 || ph === 'out') break;
    }
    loops.push(log);
  }
  return loops;
}

export function playAtFrameRate(id: number, logs: InputFrame[][], frameDt: () => number) {
  const lv = getLevel(id);
  const rec = new EchoRecorder(lv, BASE_LEVELS);
  const stepper = new FixedStepper();
  const hashes: string[] = [];
  let li = 0, ti = 0, frames = 0, done = false;
  rec.start();
  while (!done && frames < 400000) {
    frames++;
    stepper.advance(frameDt(), () => {
      if (done) return;
      const log = logs[li];
      if (ti >= log.length) { done = true; return; }
      const loopBefore = rec.loopIndex;
      const ph = rec.tick(log[ti++]);
      hashes.push(rec.sim.hash());
      if (ph === 'clear') { done = true; return; }
      if (ph === 'down') rec.endLoop('down');
      if (rec.loopIndex !== loopBefore) { li++; ti = 0; if (li >= logs.length) done = true; else rec.start(); }
    });
  }
  return { hashes, frames, phase: rec.phase, echoSig: rec.echoes.map(e => e.samples.map(s => `${s.x.toFixed(4)},${s.y.toFixed(4)},${+s.dash}`).join(';')) };
}

export function jitter(seed: number, base: number, amp: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; const r = ((t ^ t >>> 14) >>> 0) / 4294967296; return base + (r - 0.5) * amp; };
}

/** Hold keys for wall-clock durations while rendering at `hz`, sampling input once per tick. */
export function recordWithKeys(id: number, hz: number, script: { key: [number, number]; sec: number; dash?: boolean }[]) {
  const lv = getLevel(id);
  const rec = new EchoRecorder(lv, BASE_LEVELS);
  const stepper = new FixedStepper();
  let wall = 0, pending = false;
  const ends: number[] = []; let acc = 0; for (const s of script) { acc += s.sec; ends.push(acc); }
  rec.start();
  const dt = 1 / hz;
  while (wall < acc && rec.phase === 'running') {
    wall += dt;
    const idx = ends.findIndex(e => wall <= e);
    const s = script[idx < 0 ? script.length - 1 : idx];
    if (s.dash) pending = true;
    stepper.advance(dt, () => { if (rec.phase !== 'running') return; const d = pending; pending = false; rec.tick({ mx: s.key[0], my: s.key[1], dash: d }); });
  }
  return rec.sim.toRecording('rewind', BASE_LEVELS);
}

export function replayEchoes(id: number, echoes: Recording[], hz: number) {
  const lv = getLevel(id);
  const rec = new EchoRecorder(lv, BASE_LEVELS);
  rec.echoes = echoes.slice(); rec.newLoop(); rec.start();
  const stepper = new FixedStepper();
  const out: string[] = [], bodies: string[] = [];
  let frames = 0;
  const N = echoes[0].samples.length;
  while (rec.sim.t < N && frames < 100000 && rec.phase === 'running') {
    frames++;
    stepper.advance(1 / hz, () => {
      if (rec.phase !== 'running' || rec.sim.t >= N) return;
      rec.tick({ mx: 0, my: 0, dash: false }); out.push(rec.sim.hash());
      bodies.push(rec.sim.agents.filter(a => !a.player).map(a => `${a.x},${a.y}`).join('|'));
    });
  }
  return { hashes: out, bodies };
}

// ───────────── mechanics ─────────────
const ROOM = (inner: string[]): string[] => ['####################', ...inner.map(r => '#' + r + '#'), '####################'];
function lvOf(rows: string[], extra: Partial<LevelSrc> = {}) {
  return parseLevel({ id: 900, sector: 1, name: 'Test', par: 2, maxLoops: 4, coreHp: 50, map: ROOM(rows), ...extra });
}
const idle: InputFrame = { mx: 0, my: 0, dash: false };
const OPEN = ['..................', '..................', '..................', '..................', '..S..........C....', '..................', '..................', '..................', '..................'];

export function mechanicsChecks(): [string, boolean, string][] {
  const out: [string, boolean, string][] = [];
  // 1. auto-fire: an idle agent in range damages the core
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? '.........S...C....' : r));
    const s = new Sim(lv, [], BASE_LEVELS);
    for (let i = 0; i < 120; i++) s.step(idle);
    out.push(['auto-fire hits the core in range', s.coreHp < lv.coreHp, `core ${s.coreHp.toFixed(1)}/${lv.coreHp}`]);
  }
  // 2. out of range: no damage
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? 'S............C....' : r));
    const s = new Sim(lv, [], BASE_LEVELS);
    for (let i = 0; i < 120; i++) s.step(idle);
    out.push(['no fire beyond range 400', s.coreHp === lv.coreHp, `dist ${Math.round(Math.hypot(lv.core.x - lv.spawn.x, lv.core.y - lv.spawn.y))}px`]);
  }
  // 3. walls block line of sight
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? '.........S#..C....' : i === 3 || i === 5 ? '..........#.......' : r));
    const s = new Sim(lv, [], BASE_LEVELS);
    for (let i = 0; i < 120; i++) s.step(idle);
    out.push(['walls block shots', s.coreHp === lv.coreHp, `core ${s.coreHp}`]);
  }
  // 4. pylons shield the core until destroyed
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? '.........S...C....' : i === 0 ? '.................p' : r));
    const s = new Sim(lv, [], BASE_LEVELS);
    for (let i = 0; i < 100; i++) s.step(idle);
    const shielded = s.coreShielded && s.coreHp === lv.coreHp;
    for (const e of s.enemies) if (e.kind === 'pylon') { e.hp = 0; e.alive = false; }
    (s as unknown as { updateShield: () => void }).updateShield();
    for (let i = 0; i < 100; i++) s.step(idle);
    out.push(['pylon makes the core immune, then drops', shielded && !s.coreShielded && s.coreHp < lv.coreHp, `shielded=${shielded} after=${s.coreHp.toFixed(1)}`]);
  }
  // 5. guard blocks frontal shots, takes damage from behind
  {
    const mk = (row: string) => lvOf(['..................', '..................', '..................', '..................', row, '..................', '..................', '..................', '................C.'], { coreHp: 9999 });
    const front = new Sim(mk('....S..g..........'), [], BASE_LEVELS);
    const g1 = front.enemies[0]; g1.angle = Math.PI; // facing the shooter
    let blocked = 0;
    for (let i = 0; i < 60; i++) { g1.angle = Math.atan2(front.player.y - g1.y, front.player.x - g1.x); g1.x = g1.px = 8.5 * 64; front.step(idle); blocked += front.events.filter(e => e.k === 'block').length; }
    const back = new Sim(mk('....S..g..........'), [], BASE_LEVELS);
    const g2 = back.enemies[0];
    for (let i = 0; i < 60; i++) { g2.angle = 0; g2.x = g2.px = 8.5 * 64; back.step(idle); }
    out.push(['guard shield blocks the front, not the back', g1.hp === g1.maxHp && blocked > 0 && g2.hp < g2.maxHp, `front hp ${g1.hp}/${g1.maxHp} (${blocked} blocks), back hp ${g2.hp.toFixed(1)}`]);
  }
  // 6. enemy bullets hurt, dash makes you invulnerable
  {
    const lv = lvOf(OPEN);
    const s = new Sim(lv, [], BASE_LEVELS);
    s.bullets.push({ x: s.player.x + 40, y: s.player.y, vx: -6, vy: 0, dmg: 1, life: 30, foe: true, r: 6, who: -9 });
    for (let i = 0; i < 12; i++) s.step(idle);
    const hurt = s.player.hp === s.player.maxHp - 1;
    const s2 = new Sim(lv, [], BASE_LEVELS);
    s2.bullets.push({ x: s2.player.x + 60, y: s2.player.y, vx: -6, vy: 0, dmg: 1, life: 30, foe: true, r: 6, who: -9 });
    s2.step({ mx: 0, my: -1, dash: true });
    for (let i = 0; i < 9; i++) s2.step(idle);
    out.push(['bolts hurt; dashing is invulnerable', hurt && s2.player.hp === s2.player.maxHp, `hit hp=${s.player.hp}, dash hp=${s2.player.hp}`]);
  }
  // 7. echoes replay their recorded path exactly and keep fighting
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? '.........S...C....' : r), { coreHp: 9999 });
    const s = new Sim(lv, [], BASE_LEVELS);
    for (let i = 0; i < 200; i++) s.step({ mx: i < 60 ? 1 : 0, my: i < 60 ? 0.3 : 0, dash: i === 70 });
    const r = s.toRecording('rewind', BASE_LEVELS);
    const s2 = new Sim(lv, [r], BASE_LEVELS);
    let exact = true;
    for (let i = 0; i < 200; i++) { s2.step(idle); const e = s2.agents[0]; if (e.x !== r.samples[i].x || e.y !== r.samples[i].y) exact = false; }
    const crew = s2.coreDmgThisLoop, solo = s.coreDmgThisLoop;
    out.push(['echo replays its path and fires alongside you', exact && crew > solo * 1.5, `exact=${exact} solo=${solo.toFixed(0)} crew=${crew.toFixed(0)}`]);
  }
  // 8. an echo can be shot down (enemies target echoes too)
  {
    const lv = lvOf(OPEN, { coreHp: 9999 });
    const s = new Sim(lv, [], BASE_LEVELS);
    for (let i = 0; i < 120; i++) s.step(idle);
    const r = s.toRecording('rewind', BASE_LEVELS);
    const s2 = new Sim(lv, [r], BASE_LEVELS);
    const e = s2.agents[0];
    for (let k = 0; k < 4; k++) { e.inv = 0; s2.hurt(e); }
    out.push(['echoes can go down', !e.alive && e.downT === 0, `alive=${e.alive}`]);
  }
  // 9. bomber explodes near agents
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? '..S.....b....C....' : r), { coreHp: 9999 });
    const s = new Sim(lv, [], BASE_LEVELS);
    s.agents.forEach(a => { a.interval = 9999; a.fireCd = 9999; });
    let boom = false;
    for (let i = 0; i < 240 && !boom; i++) { s.step(idle); boom = s.events.some(e => e.k === 'boom'); }
    out.push(['bomber closes in and explodes', boom && s.player.hp < s.player.maxHp, `boom=${boom} hp=${s.player.hp}`]);
  }
  // 10. factory produces drones over time
  {
    const lv = lvOf(OPEN.map((r, i) => i === 1 ? '..........f.......' : r), { coreHp: 9999 });
    const s = new Sim(lv, [], BASE_LEVELS);
    s.agents.forEach(a => { a.interval = 9999; a.fireCd = 9999; });
    for (let i = 0; i < 400; i++) s.step(idle);
    const drones = s.enemies.filter(e => e.kind === 'drone').length;
    out.push(['factory spawns drones', drones >= 2, `${drones} drones in 400 ticks`]);
  }
  // 11. sentry beam sweeps and hurts
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? '..S.l........C....' : r), { coreHp: 9999, sentry: [0.03] });
    const s = new Sim(lv, [], BASE_LEVELS);
    s.agents.forEach(a => { a.interval = 9999; a.fireCd = 9999; });
    for (let i = 0; i < 300; i++) s.step(idle);
    out.push(['laser sentry beam sweeps into the player', s.player.hp < s.player.maxHp, `hp=${s.player.hp}`]);
  }
  // 12. a loop that went down still becomes an echo (with its down time)
  {
    const lv = lvOf(OPEN);
    const rec = new EchoRecorder(lv, BASE_LEVELS);
    rec.start(); for (let i = 0; i < 50; i++) rec.tick(idle);
    for (let k = 0; k < 5; k++) { rec.sim.player.inv = 0; rec.sim.hurt(rec.sim.player); }
    const ph = rec.tick(idle);
    rec.endLoop('down');
    out.push(['downed loop joins the crew', ph === 'down' && rec.echoes.length === 1 && rec.echoes[0].end === 'down', `phase=${ph} echoes=${rec.echoes.length}`]);
  }
  // 13. timer: loop ends at 600 ticks and becomes an echo
  {
    const lv = lvOf(OPEN, { coreHp: 9999 });
    const rec = new EchoRecorder(lv, BASE_LEVELS);
    rec.start(); let n = 0;
    while (rec.loopIndex === 1 && n < 700) { rec.tick({ mx: 0.1, my: 0, dash: false }); n++; }
    out.push(['10 s loop auto-rewinds into an echo', n === 600 && rec.echoes.length === 1 && rec.echoes[0].samples.length === 600, `ticks=${n}`]);
  }
  // 14. undo + overclock
  {
    const lv = lvOf(OPEN, { coreHp: 9999, maxLoops: 2 });
    const rec = new EchoRecorder(lv, BASE_LEVELS);
    rec.start(); for (let i = 0; i < 30; i++) rec.tick({ mx: 1, my: 0, dash: false }); rec.rewind();
    rec.start(); for (let i = 0; i < 30; i++) rec.tick({ mx: 1, my: 0, dash: false }); rec.rewind();
    const out1 = rec.phase === 'out' && !!rec.pendingRec;
    rec.overclock();
    const oc = rec.maxLoops === 3 && rec.echoes.length === 2 && rec.phase === 'ready';
    rec.undo();
    out.push(['out of loops -> overclock keeps the echo; undo removes one', out1 && oc && rec.echoes.length === 1, `out=${out1} oc=${oc} echoes=${rec.echoes.length}`]);
  }
  // 15. player cannot walk into the core or through walls
  {
    const lv = lvOf(OPEN.map((r, i) => i === 4 ? '.........S...C....' : r), { coreHp: 9999 });
    const s = new Sim(lv, [], BASE_LEVELS);
    let minD = 1e9;
    for (let i = 0; i < 300; i++) { s.step({ mx: 1, my: 0, dash: i % 120 === 0 }); minD = Math.min(minD, Math.hypot(s.player.x - lv.core.x, s.player.y - lv.core.y)); }
    out.push(['core is solid', minD >= CORE_R, `closest ${minD.toFixed(1)}px (core r ${CORE_R})`]);
  }
  return out;
}
