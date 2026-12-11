// 60 Hz fixed-timestep loop (PRD §7.1) + 16:9 letterboxed stage that follows every resize source.
import { FIXED_DT, MAX_FRAME_DT } from '../game/types';

/** Pure accumulator, shared by the browser loop and the node determinism test. */
export class FixedStepper {
  acc = 0;
  ticks = 0;
  /** Feed one render frame's delta (seconds). Calls tick() 0..n times; returns the interpolation alpha. */
  advance(dt: number, tick: () => void): number {
    this.acc += Math.min(Math.max(dt, 0), MAX_FRAME_DT);
    // guard against float drift (1/60 accumulations): treat a hair under one tick as one tick
    while (this.acc >= FIXED_DT - 1e-9) { this.acc -= FIXED_DT; this.ticks++; tick(); }
    return Math.max(0, Math.min(1, this.acc / FIXED_DT));
  }
  reset() { this.acc = 0; }
}

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;

export class Engine {
  stepper = new FixedStepper();
  scale = 1;
  dpr = 1;
  private last = 0;
  running = false;
  constructor(private stage: HTMLElement, private canvas: HTMLCanvasElement, private tick: () => void, private render: (alpha: number, dt: number) => void) { }

  start() {
    this.running = true;
    this.resize();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(document.body);
    addEventListener('resize', () => this.resize());
    addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
    window.visualViewport?.addEventListener('resize', () => this.resize());
    this.last = performance.now();
    if (new URLSearchParams(location.search).has('manual')) return; // tests drive frames themselves
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      const dt = (now - this.last) / 1000; this.last = now;
      if (innerWidth !== this.lw || innerHeight !== this.lh || devicePixelRatio !== this.ldpr) this.resize();
      const alpha = this.stepper.advance(dt, this.tick);
      this.render(alpha, Math.min(dt, 0.1));
    };
    requestAnimationFrame(loop);
  }
  private lw = 0; private lh = 0; private ldpr = 0;
  resize() {
    const vv = window.visualViewport;
    const W = Math.floor(vv?.width || innerWidth), H = Math.floor(vv?.height || innerHeight);
    this.lw = innerWidth; this.lh = innerHeight; this.ldpr = devicePixelRatio;
    const s = Math.min(W / LOGICAL_W, H / LOGICAL_H);
    this.scale = s;
    this.dpr = Math.min(devicePixelRatio || 1, 2.5);
    const w = LOGICAL_W * s, h = LOGICAL_H * s;
    Object.assign(this.stage.style, { width: LOGICAL_W + 'px', height: LOGICAL_H + 'px', transform: `translate(${(W - w) / 2}px, ${(H - h) / 2}px) scale(${s})` });
    // canvas backing store at device resolution for crisp lines at any size
    const bw = Math.round(LOGICAL_W * s * this.dpr), bh = Math.round(LOGICAL_H * s * this.dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) { this.canvas.width = bw; this.canvas.height = bh; }
  }
  /** client (CSS px) -> logical stage coords */
  toLogical(cx: number, cy: number): [number, number] {
    const r = this.stage.getBoundingClientRect();
    return [(cx - r.left) / this.scale, (cy - r.top) / this.scale];
  }
}
