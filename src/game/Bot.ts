// Scripted-solution player. Turns a chamber's Step lists into per-tick InputFrames through the
// exact same EchoRecorder/Sim the game uses. Used by: the solver tests, the Daily Vault
// generator (self-verification), the hint path, the title attract loop and the preview videos.
import { EchoRecorder } from './EchoRecorder';
import type { Level, Step } from './level';
import { SPEED, TILE, type GadgetId, type GadgetLevels, type InputFrame } from './types';

export class ScriptDriver {
  private i = 0;
  private waitLeft = -1;
  private stuck = 0;
  private lastD = Infinity;
  failed = '';
  constructor(public steps: Step[]) { }
  get finished() { return this.i >= this.steps.length; }

  next(rec: EchoRecorder): InputFrame {
    const sim = rec.sim;
    while (this.i < this.steps.length) {
      const s = this.steps[this.i];
      if (Array.isArray(s)) {
        const tx = (s[0] + 0.5) * TILE, ty = (s[1] + 0.5) * TILE;
        const dx = tx - sim.x, dy = ty - sim.y, d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.01) { this.i++; this.stuck = 0; this.lastD = Infinity; continue; }
        if (sim.dashing) return { mx: 0, my: 0, gadget: false };
        if (d >= this.lastD - 1e-3) { if (++this.stuck > 90) { this.failed = `stuck going to ${s} at ${sim.x.toFixed(1)},${sim.y.toFixed(1)} t=${sim.t}`; this.i = this.steps.length; break; } }
        else this.stuck = 0;
        this.lastD = d;
        const sp = SPEED * (sim.shieldActive ? 0.45 : 1);
        const m = Math.min(1, d / sp);
        return { mx: dx / d * m, my: dy / d * m, gadget: false };
      }
      if ('w' in s) {
        if (this.waitLeft < 0) this.waitLeft = s.w;
        if (this.waitLeft-- > 0) return { mx: 0, my: 0, gadget: false };
        this.waitLeft = -1; this.i++; continue;
      }
      if ('until' in s) {
        if (sim.t < s.until) return { mx: 0, my: 0, gadget: false };
        this.i++; continue;
      }
      if ('face' in s) { this.i++; const [fx, fy] = s.face; const l = Math.hypot(fx, fy); return { mx: fx / l * 1e-3, my: fy / l * 1e-3, gadget: false }; }
      if ('sel' in s) { this.i++; return { mx: 0, my: 0, gadget: false, select: s.sel }; }
      if ('g' in s) {
        if (sim.equipped !== s.g) return { mx: 0, my: 0, gadget: false, select: s.g };
        if (s.g === 'shield' && sim.shieldActive) { this.i++; return { mx: 0, my: 0, gadget: true, select: s.g }; } // lower it
        if (sim.cd[s.g] > 0) return { mx: 0, my: 0, gadget: false };
        this.i++; return { mx: 0, my: 0, gadget: true, select: s.g };
      }
    }
    return { mx: 0, my: 0, gadget: false };
  }
}

export interface SolveResult { ok: boolean; loops: number; ticks: number; deaths: number; log: string[]; rec: EchoRecorder }

/** Plays a full scripted solution. Fails on any death, stuck step or running out of loops. */
export function runSolution(lv: Level, solution: Step[][], levels: GadgetLevels, available: GadgetId[], hook?: (rec: EchoRecorder, loop: number) => void): SolveResult {
  const rec = new EchoRecorder(lv, levels, available);
  const log: string[] = [];
  for (let li = 0; li < solution.length; li++) {
    const drv = new ScriptDriver(solution[li]);
    const isFinal = li === solution.length - 1;
    let guard = 0;
    while (guard++ < 2000) {
      if (rec.phase === 'ready') rec.start();
      if (drv.finished && !isFinal) {
        // script over: rewind so the echo freezes here (as a player pressing R would)
        if (!rec.rewind()) { log.push(`loop ${li + 1}: could not rewind`); return { ok: false, loops: li + 1, ticks: 0, deaths: rec.deaths, log, rec }; }
        if (rec.phase === 'out') { log.push(`loop ${li + 1}: out of loops`); return { ok: false, loops: li + 1, ticks: 0, deaths: rec.deaths, log, rec }; }
        break;
      }
      const inp = drv.next(rec);
      if (drv.failed) { log.push(`loop ${li + 1}: ${drv.failed}`); return { ok: false, loops: li + 1, ticks: rec.sim.t, deaths: rec.deaths, log, rec }; }
      const ph = rec.tick(inp);
      hook?.(rec, li);
      if (ph === 'dead') { log.push(`loop ${li + 1}: died (${rec.sim.cause}) at t=${rec.sim.t} ${rec.sim.x.toFixed(0)},${rec.sim.y.toFixed(0)}`); return { ok: false, loops: li + 1, ticks: rec.sim.t, deaths: rec.deaths, log, rec }; }
      if (ph === 'clear') return { ok: true, loops: li + 1, ticks: rec.sim.t, deaths: 0, log, rec };
      if (ph === 'out') { log.push(`loop ${li + 1}: timer ran out on the last loop`); return { ok: false, loops: li + 1, ticks: 0, deaths: rec.deaths, log, rec }; }
      if (ph === 'ready' && rec.sim.t === 0 && li !== rec.echoes.length) { log.push(`loop ${li + 1}: timed out (${rec.sim.loopLen} ticks)`); return { ok: false, loops: li + 1, ticks: 0, deaths: rec.deaths, log, rec }; }
      if (drv.finished && isFinal && rec.phase === 'running') { /* keep idling until clear or timeout */ }
    }
  }
  log.push('final loop did not reach the extraction gate');
  return { ok: false, loops: solution.length, ticks: rec.sim.t, deaths: rec.deaths, log, rec };
}
