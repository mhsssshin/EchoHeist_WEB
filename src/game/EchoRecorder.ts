// Loop state machine: record -> rewind -> replay as Echo, undo, quick restart after a hit,
// out-of-loops handling (PRD §2.1-2.2). Pure logic, no rendering, no clock.
import { Sim } from './Simulation';
import type { Level } from './level';
import type { GadgetId, GadgetLevels, InputFrame, Recording } from './types';

export type LoopPhase = 'ready' | 'running' | 'dead' | 'clear' | 'out';

export interface ClearInfo { loopsUsed: number; ticks: number; echoes: Recording[]; inputs: InputFrame[] }

export class EchoRecorder {
  readonly lv: Level;
  levels: GadgetLevels;
  available: GadgetId[];
  echoes: Recording[] = [];
  bonusLoops = 0; // +1 OVERCLOCK LOOP
  sim!: Sim;
  phase: LoopPhase = 'ready';
  /** the loop that was just finished while out of loops (kept so Overclock can turn it into an echo) */
  pendingRec: Recording | null = null;
  clearInfo: ClearInfo | null = null;
  deaths = 0;
  rewinds = 0;

  constructor(lv: Level, levels: GadgetLevels, available: GadgetId[]) {
    this.lv = lv; this.levels = levels; this.available = available;
    this.newLoop();
  }

  get maxLoops() { return this.lv.maxLoops + this.bonusLoops; }
  /** 1-based index of the loop being played */
  get loopIndex() { return this.echoes.length + 1; }
  get isLastLoop() { return this.loopIndex >= this.maxLoops; }

  newLoop() {
    const keepGadget = this.sim?.equipped;
    this.sim = new Sim(this.lv, this.echoes, this.levels, this.available);
    if (keepGadget && this.available.includes(keepGadget)) this.sim.equipped = keepGadget;
    this.phase = 'ready';
  }

  /** Any key / touch arms the loop: the 8 s timer starts with the first input. */
  start() { if (this.phase === 'ready') this.phase = 'running'; }

  /** Advance one fixed tick. Returns the phase after the tick. */
  tick(inp: InputFrame): LoopPhase {
    if (this.phase === 'ready') {
      if (Math.abs(inp.mx) + Math.abs(inp.my) > 1e-4 || inp.gadget) this.phase = 'running';
      else { if (inp.select && this.available.includes(inp.select)) this.sim.equipped = inp.select; return this.phase; }
    }
    if (this.phase !== 'running') return this.phase;
    this.sim.step(inp);
    if (this.sim.result === 'dead') { this.phase = 'dead'; this.deaths++; }
    else if (this.sim.result === 'clear') {
      this.phase = 'clear';
      this.clearInfo = { loopsUsed: this.loopIndex, ticks: this.sim.t, echoes: this.echoes.slice(), inputs: this.sim.inputs.slice() };
    } else if (this.sim.t >= this.sim.loopLen) this.rewind();
    return this.phase;
  }

  /** Manual (R) or timed rewind. Returns false when nothing was recorded yet. */
  rewind(): boolean {
    if (this.phase !== 'running' || this.sim.t === 0) return false;
    const rec = this.sim.toRecording();
    this.rewinds++;
    if (this.isLastLoop) { this.pendingRec = rec; this.phase = 'out'; return true; }
    this.echoes.push(rec);
    this.newLoop();
    return true;
  }

  /** After a hit: restart only the current loop, echoes stay. */
  restartLoop() { this.pendingRec = null; this.newLoop(); }

  /** Z / Backspace: delete the last echo and re-record that loop. */
  undo(): boolean {
    if (!this.echoes.length) { this.newLoop(); return false; }
    this.echoes.pop(); this.pendingRec = null; this.newLoop();
    return true;
  }

  /** +1 OVERCLOCK LOOP: keep the loop just played as an echo and grant one more loop. */
  overclock() {
    this.bonusLoops++;
    if (this.pendingRec) { this.echoes.push(this.pendingRec); this.pendingRec = null; }
    this.newLoop();
  }

  restartChamber() { this.echoes = []; this.bonusLoops = 0; this.pendingRec = null; this.clearInfo = null; this.newLoop(); }
}
