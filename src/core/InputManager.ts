// Keyboard + floating touch joystick + latched one-shot actions. The simulation samples this
// once per fixed tick (sample()), never per render frame, so input timing is tick-indexed.
import type { InputFrame } from '../game/types';

export type Action = 'dash' | 'rewind' | 'undo' | 'pause' | 'start' | 'mute' | 'confirm';

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};
const ACTION_KEYS: Record<string, Action> = {
  Space: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash', KeyJ: 'dash', KeyR: 'rewind', KeyE: 'rewind', KeyZ: 'undo', Backspace: 'undo', KeyP: 'pause', Escape: 'pause',
  Enter: 'confirm', KeyM: 'mute',
};
const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace']);

export class InputManager {
  private held = new Set<string>();
  private latched = new Set<Action>();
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
  clearLatches() { this.latched.clear(); }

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

  /** One tick of input for the simulation (consumes the dash latch). */
  sample(): InputFrame {
    const [mx, my] = this.moveVector();
    return { mx, my, dash: this.take('dash') };
  }
  hasMove() { const [x, y] = this.moveVector(); return Math.abs(x) + Math.abs(y) > 1e-4; }
  peekDash() { return this.latched.has('dash'); }
}

export const Input = new InputManager();
