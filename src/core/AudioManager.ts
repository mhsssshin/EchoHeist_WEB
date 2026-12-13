// Web Audio synth SFX (no audio files): blips, doors, EMP, the reverse-tape rewind sweep,
// the Prism Shield energy hum, an ambient pad and the loop's second ticks.
// Mute sources: the user's toggle, the CrazyGames muteAudio setting and ads (adStarted).
import { Music, makeImpulse, type SongSpec } from './Music';
type Wave = OscillatorType;

/** Stealth groove: D minor, 104 bpm, muted plucks over a dark pad. */
const SONG_HEIST: SongSpec = {
  bpm: 104,
  chords: [
    [50, 53, 57, 62],
    [46, 50, 53, 58],
    [43, 46, 50, 55],
    [45, 49, 52, 57],
  ],
  kick: 'x-----x---x-----',
  snare: '----x-------x---',
  hat: '--x---x---x---xx',
  bass: '0..0..0.0..0..2.',
  arp: '0.2.1.3.0.2.1.32',
  arpOctave: 12,
  padType: 'sawtooth',
  arpType: 'triangle',
  bassType: 'square',
  padCutoff: 1100,
};
const SONG_MENU: SongSpec = { ...SONG_HEIST, bpm: 84, arp: '0...2...1...3...' };

class AudioManager {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicBus!: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private rewindBuf: AudioBuffer | null = null;
  private hum: { o1: OscillatorNode; o2: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;
  private seq: Music | null = null;
  private mode: 'menu' | 'play' = 'menu';
  private musicOn = false;
  userMuted = false;
  sdkMuted = false;
  adMuted = false;

  /** Must be called from a user gesture (first tap/key). Safe to call repeatedly. */
  unlock() {
    if (!this.ctx) {
      const AC = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain(); this.sfx.gain.value = 0.55; this.sfx.connect(this.master);
      this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = 0.22; this.musicBus.connect(this.master);
      this.applyMute();
      this.buildBuffers();
      if (this.musicOn) this.music(true);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => { });
  }
  get muted() { return this.userMuted || this.sdkMuted || this.adMuted; }
  applyMute() {
    if (!this.ctx) return;
    const v = this.muted ? 0 : 1;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }
  setUserMuted(m: boolean) { this.userMuted = m; this.applyMute(); }
  setSdkMuted(m: boolean) { this.sdkMuted = m; this.applyMute(); }
  setAdMuted(m: boolean) { this.adMuted = m; this.applyMute(); }
  suspendForBlur(on: boolean) { if (!this.ctx) return; if (on) this.ctx.suspend().catch(() => { }); else this.ctx.resume().catch(() => { }); }

  private buildBuffers() {
    const c = this.ctx!;
    const n = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = n.getChannelData(0);
    let s = 12345;
    for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x7fffffff) * 2 - 1; }
    this.noiseBuf = n;
    // the rewind "tape": a short synth phrase rendered forward, then reversed sample by sample
    const len = Math.floor(c.sampleRate * 0.5);
    const r = c.createBuffer(1, len, c.sampleRate);
    const rd = r.getChannelData(0);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < len; i++) {
      const t = i / c.sampleRate;
      const k = Math.min(3, Math.floor(t / 0.11));
      const env = Math.exp(-((t % 0.11) * 18));
      rd[len - 1 - i] = 0.5 * Math.sin(2 * Math.PI * notes[k] * t) * env + 0.12 * d[i % d.length] * (1 - t * 2);
    }
    this.rewindBuf = r;
  }

  private tone(freq: number, dur: number, type: Wave = 'square', vol = 0.3, slideTo?: number, delay = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t0 = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.sfx);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  private noise(dur: number, vol = 0.3, ftype: BiquadFilterType = 'lowpass', f0 = 2000, f1?: number, delay = 0) {
    if (!this.ctx || !this.noiseBuf) return;
    const c = this.ctx, t0 = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(f0, t0);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.sfx);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.02);
  }

  click() { this.tone(880, 0.05, 'square', 0.12); }
  tick(urgent: boolean) { this.tone(urgent ? 1320 : 990, 0.035, 'sine', urgent ? 0.16 : 0.07); }
  dash() { this.noise(0.18, 0.28, 'highpass', 800, 5000); }
  private lastShot = 0; private lastHit = 0; private lastSpawn = 0; private lastBlock = 0;
  private gate(key: 'lastShot' | 'lastHit' | 'lastSpawn' | 'lastBlock', gap: number) {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime; if (now - this[key] < gap) return false; this[key] = now; return true;
  }
  /** crew gunfire: throttled, slightly louder with more shooters */
  shot(n: number) { if (this.gate('lastShot', 0.055)) this.tone(1500 + Math.random() * 300, 0.04, 'square', Math.min(0.07, 0.035 + n * 0.008), 600); }
  hit() { if (this.gate('lastHit', 0.07)) this.noise(0.04, 0.12, 'highpass', 2500); }
  block() { if (this.gate('lastBlock', 0.1)) this.tone(2200, 0.05, 'triangle', 0.08, 1800); }
  kill(big: boolean) { this.noise(big ? 0.4 : 0.18, big ? 0.35 : 0.22, 'lowpass', big ? 1600 : 3000, 100); this.tone(big ? 140 : 300, big ? 0.3 : 0.12, 'sawtooth', 0.12, 40); }
  hurt(player: boolean) { this.tone(player ? 220 : 330, 0.16, 'sawtooth', player ? 0.22 : 0.1, 90); if (player) this.noise(0.12, 0.2, 'bandpass', 1200); }
  echoDown() { this.tone(520, 0.3, 'triangle', 0.12, 130); }
  down() { this.tone(900, 0.45, 'sawtooth', 0.25, 60); this.noise(0.35, 0.25, 'bandpass', 3000, 300); }
  boom() { this.tone(120, 0.45, 'sine', 0.4, 30); this.noise(0.4, 0.32, 'lowpass', 2400, 80); }
  unshield() { this.tone(900, 0.5, 'sawtooth', 0.12, 120); [392, 523.25, 659.25].forEach((f, i) => this.tone(f, 0.14, 'triangle', 0.16, undefined, 0.1 + i * 0.05)); }
  spawn() { if (this.gate('lastSpawn', 0.25)) this.tone(600, 0.18, 'square', 0.06, 1200); }
  upgrade() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.22, undefined, i * 0.06)); }
  clear() {
    const chord = [261.63, 329.63, 392, 523.25, 659.25, 783.99, 1046.5];
    chord.forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.2, undefined, i * 0.07));
    this.noise(0.6, 0.15, 'highpass', 3000, 8000, 0.05);
  }
  star(i: number) { this.tone(880 * Math.pow(1.26, i), 0.18, 'triangle', 0.22); }
  undo() { this.tone(500, 0.12, 'square', 0.12, 200); }
  /** Reverse tape sweep (0.45 s). */
  rewind() {
    if (!this.ctx || !this.rewindBuf) return;
    const c = this.ctx, t0 = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.rewindBuf;
    src.playbackRate.setValueAtTime(2.2, t0); src.playbackRate.exponentialRampToValueAtTime(0.7, t0 + 0.45);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(6000, t0); f.frequency.exponentialRampToValueAtTime(700, t0 + 0.45);
    const g = c.createGain(); g.gain.setValueAtTime(0.5, t0); g.gain.setTargetAtTime(0.0001, t0 + 0.38, 0.04);
    src.connect(f); f.connect(g); g.connect(this.sfx); src.start(t0); src.stop(t0 + 0.5);
    this.noise(0.45, 0.12, 'bandpass', 4000, 600);
  }
  /** Shield-blocks-laser energy hum; level 0 = off. */
  setHum(level: number) {
    if (!this.ctx) return;
    const c = this.ctx;
    if (!this.hum && level > 0) {
      const o1 = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
      o1.type = 'sawtooth'; o1.frequency.value = 118; o2.type = 'square'; o2.frequency.value = 237;
      f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 4;
      g.gain.value = 0;
      o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.sfx);
      o1.start(); o2.start();
      this.hum = { o1, o2, g, f };
    }
    if (this.hum) {
      this.hum.g.gain.setTargetAtTime(level > 0 ? 0.09 : 0, c.currentTime, 0.05);
      this.hum.f.frequency.setTargetAtTime(800 + Math.random() * 600, c.currentTime, 0.03);
    }
  }
  /** Generative soundtrack (menu bed / in-heist groove). */
  music(on: boolean) {
    this.musicOn = on;
    if (!this.ctx) return;
    if (!this.seq) {
      const c = this.ctx;
      const verb = c.createConvolver(); verb.buffer = makeImpulse(c, 2.4, 2.6);
      const vin = c.createGain(); vin.connect(verb);
      const vout = c.createGain(); vout.gain.value = 0.5; verb.connect(vout); vout.connect(this.musicBus);
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
      comp.connect(this.musicBus);
      if (!this.noiseBuf) this.buildBuffers();
      this.seq = new Music(c, comp, vin, this.noiseBuf!);
      this.seq.setVolume(1.9);
    }
    if (on) this.applyMode(); else this.seq.stop();
  }
  setMusicMode(mode: 'menu' | 'play') {
    if (this.mode === mode) return;
    this.mode = mode;
    if (this.musicOn) this.applyMode();
  }
  private applyMode() {
    if (!this.seq) return;
    if (this.mode === 'play') { this.seq.play(SONG_HEIST); this.seq.setIntensity(0.8); }
    else { this.seq.play(SONG_MENU); this.seq.setIntensity(0.3); }
  }
  /** 0..1: drone alerts / last seconds of the loop */
  setTension(v: number) {
    if (!this.seq) return;
    this.seq.setDanger(v);
    if (this.mode === 'play') this.seq.setIntensity(v > 0.45 ? 1 : 0.8);
  }
}

export const Audio = new AudioManager();
