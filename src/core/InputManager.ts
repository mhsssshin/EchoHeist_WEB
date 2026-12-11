// Keyboard + floating touch joystick + latched one-shot actions. The simulation samples this
// once per fixed tick (sample()), never per render frame, so input timing is tick-indexed.
import type { GadgetId, InputFrame } from '../game/types';

export type Action = 'gadget' | 'rewind' | 'undo' | 'pause' | 'swap' | 'start' | 'mute' | 'confirm' | 'hint';

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const ACTION_KEYS: Record<string, Action> = {
  Space: 'gadget', KeyR: 'rewind', KeyE: 'rewind', KeyZ: 'undo', Backspace: 'undo', KeyP: 'pause', Escape: 'pause',
  KeyQ: 'swap', Tab: 'swap', Enter: 'confirm', KeyM: 'mute', KeyH: 'hint',
};
const SELECT_KEYS: Record<string, GadgetId> = { Digit1: 'dash', Digit2: 'shield', Digit3: 'emp', Digit4: 'lure' };
const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Backspace']);

export class InputManager {
  private held = new Set<string>();
  private latched = new Set<Action>();
  private selectLatch: GadgetId | null = null;
  /** analog joystick vector (-1..1), set by touch */
  joy = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0, vx: 0, vy: 0 };
  onAction: ((a: Action) => void) | null = null;
  onAny: (() => void) | null = null;
  usedTouch = false;
  usedKeyboard = false;

  attach(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (PREVENT.has(e.code)) e.preventDefault();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.usedKeyboard = true;
      this.onAny?.();
      if (MOVE_KEYS[e.code]) this.held.add(e.code);
      if (e.repeat) return;
      const a = ACTION_KEYS[e.code];
      if (a) this.press(a);
      const s = SELECT_KEYS[e.code];
      if (s) this.selectLatch = s;
    }, { passive: false });
    target.addEventListener('keyup', (e) => { if (PREVENT.has(e.code)) e.preventDefault(); this.held.delete(e.code); });
    target.addEventListener('blur', () => { this.held.clear(); this.joyEnd(); });
  }

  press(a: Action) {
    this.latched.add(a);
    this.onAction?.(a);
  }
  /** Take a latched one-shot (UI-level actions such as rewind/undo/pause). */
  take(a: Action): boolean { if (this.latched.has(a)) { this.latched.delete(a); return true; } return false; }
  clearLatches() { this.latched.clear(); this.selectLatch = null; }

  joyStart(id: number, x: number, y: number) { this.usedTouch = true; this.joy = { active: true, id, ox: x, oy: y, x, y, vx: 0, vy: 0 }; this.onAny?.(); }
  joyMove(id: number, x: number, y: number) {
    const j = this.joy; if (!j.active || j.id !== id) return;
    const R = 62;
    let dx = x - j.ox, dy = y - j.oy;
    const d = Math.hypot(dx, dy);
    if (d > R) { j.ox += dx * (1 - R / d); j.oy += dy * (1 - R / d); dx = x - j.ox; dy = y - j.oy; } // floating base follows the thumb
    j.x = x; j.y = y;
    const m = Math.min(1, Math.hypot(dx, dy) / R);
    if (m < 0.18) { j.vx = 0; j.vy = 0; } else { const a = Math.atan2(dy, dx); const k = Math.min(1, (m - 0.18) / 0.62); j.vx = Math.cos(a) * k; j.vy = Math.sin(a) * k; }
  }
  joyEnd(id?: number) { if (id === undefined || id === this.joy.id) this.joy = { ...this.joy, active: false, id: -1, vx: 0, vy: 0 }; }

  moveVector(): [number, number] {
    let x = 0, y = 0;
    for (const k of this.held) { const v = MOVE_KEYS[k]; if (v) { x += v[0]; y += v[1]; } }
    if (x || y) { const l = Math.hypot(x, y); return [x / l, y / l]; }
    if (this.joy.active) return [this.joy.vx, this.joy.vy];
    return [0, 0];
  }

  /** One tick of input for the simulation (consumes the gadget/select latches). */
  sample(): InputFrame {
    const [mx, my] = this.moveVector();
    const gadget = this.take('gadget');
    const select = this.selectLatch; this.selectLatch = null;
    return { mx, my, gadget, select };
  }
  select(g: GadgetId) { this.selectLatch = g; }
  hasMove() { const [x, y] = this.moveVector(); return Math.abs(x) + Math.abs(y) > 1e-4; }
  peekGadget() { return this.latched.has('gadget'); }
  takeSelect(): GadgetId | null { const s = this.selectLatch; this.selectLatch = null; return s; }
}

export const Input = new InputManager();
