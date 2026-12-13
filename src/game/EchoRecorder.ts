// Loop state machine: record -> rewind -> replay as Echo, undo, out-of-loops, overclock.
// v2: every loop that ends (time up, going down, or an early rewind) becomes an echo, so even a
// failed run adds firepower to the crew. Pure logic, no rendering, no clock.
import { Sim } from './Simulation';
import type { Level } from './level';
import type { InputFrame, Recording, UpgradeLevels } from './types';

export type LoopPhase = 'ready' | 'running' | 'down' | 'clear' | 'out';

export interface ClearInfo { loopsUsed: number; ticks: number; echoes: Recording[]; inputs: InputFrame[] }

export class EchoRecorder {
  readonly lv: Level;
  levels: UpgradeLevels;
  echoes: Recording[] = [];
  bonusLoops = 0; // +1 OVERCLOCK LOOP
  sim!: Sim;
  phase: LoopPhase = 'ready';
  /** the loop just finished while out of loops (Overclock turns it into an echo) */
  pendingRec: Recording | null = null;
  clearInfo: ClearInfo | null = null;
  /** core damage dealt by each finished loop (for the "crew damage" read-out) */
  loopDamage: number[] = [];
  lastLoopDamage = 0;
  rewinds = 0;

  constructor(lv: Level, levels: UpgradeLevels) {
    this.lv = lv; this.levels = levels;
    this.newLoop();
  }

  get maxLoops() { return this.lv.maxLoops + this.bonusLoops; }
  /** 1-based index of the loop being played */
  get loopIndex() { return this.echoes.length + 1; }
  get isLastLoop() { return this.loopIndex >= this.maxLoops; }

  newLoop() {
    this.sim = new Sim(this.lv, this.echoes, this.levels);
    this.phase = 'ready';
  }

  /** Any move / dash arms the loop: the 10 s timer starts with the first input. */
  start() { if (this.phase === 'ready') this.phase = 'running'; }

  /** Advance one fixed tick. Returns the phase after the tick. */
  tick(inp: InputFrame): LoopPhase {
    if (this.phase === 'ready') {
      if (Math.abs(inp.mx) + Math.abs(inp.my) > 1e-4 || inp.dash) this.phase = 'running';
      else return this.phase;
    }
    if (this.phase !== 'running') return this.phase;
    this.sim.step(inp);
    if (this.sim.result === 'clear') {
      this.phase = 'clear';
      this.clearInfo = { loopsUsed: this.loopIndex, ticks: this.sim.t, echoes: this.echoes.slice(), inputs: this.sim.inputs.slice() };
    } else if (this.sim.result === 'down') this.phase = 'down';
    else if (this.sim.t >= this.sim.loopLen) this.endLoop('time');
    return this.phase;
  }

  /** Close the current loop: it becomes an echo (or waits for Overclock on the last loop). */
  endLoop(end: Recording['end']): boolean {
    if ((this.phase !== 'running' && this.phase !== 'down') || this.sim.t === 0) return false;
    const rec = this.sim.toRecording(end, this.levels);
    this.lastLoopDamage = this.sim.coreDmgThisLoop;
    this.rewinds++;
    if (this.isLastLoop) { this.pendingRec = rec; this.phase = 'out'; return true; }
    this.loopDamage.push(this.lastLoopDamage);
    this.echoes.push(rec);
    this.newLoop();
    return true;
  }
  /** R: end this loop early */
  rewind(): boolean { return this.endLoop('rewind'); }

  /** Z: delete the last echo and re-record that loop. */
  undo(): boolean {
    this.pendingRec = null;
    if (!this.echoes.length) { this.newLoop(); return false; }
    this.echoes.pop(); this.loopDamage.pop(); this.newLoop();
    return true;
  }

  /** retry the current loop without adding an echo (out-of-loops menu) */
  restartLoop() { this.pendingRec = null; this.newLoop(); }

  /** +1 OVERCLOCK LOOP: keep the loop just played as an echo and grant one more loop. */
  overclock() {
    this.bonusLoops++;
    if (this.pendingRec) { this.echoes.push(this.pendingRec); this.loopDamage.push(this.lastLoopDamage); this.pendingRec = null; }
    this.newLoop();
  }

  restartChamber() { this.echoes = []; this.loopDamage = []; this.bonusLoops = 0; this.pendingRec = null; this.clearInfo = null; this.newLoop(); }
}
