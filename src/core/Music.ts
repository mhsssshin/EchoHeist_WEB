/**
 * Music — a tiny generative sequencer (Web Audio, no audio assets).
 *
 * A song is a chord progression plus step patterns for pad / bass / arp /
 * drums. Layers fade in and out with `setIntensity(0..1)` so menus can play a
 * calm bed and gameplay the full groove. Everything goes through a shared
 * reverb bus for a produced, spacious sound.
 */

export interface SongSpec {
  bpm: number;
  /** each entry is one bar: MIDI notes of the chord, lowest first */
  chords: number[][];
  /** 16-step strings: x = hit, - = rest ("x---x---x---x---") */
  kick: string;
  snare: string;
  hat: string;
  /** 16 steps: digit = chord tone index (0..3) one octave below, '.' = rest */
  bass: string;
  /** 16 steps: digit = chord tone index, '+' suffix not supported, '.' = rest */
  arp: string;
  /** arp octave offset in semitones */
  arpOctave?: number;
  padType?: OscillatorType;
  arpType?: OscillatorType;
  bassType?: OscillatorType;
  /** low-pass cutoff of the pad at full intensity */
  padCutoff?: number;
  swing?: number;
}

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

export function makeImpulse(ctx: BaseAudioContext, seconds = 2.4, decay = 2.6): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export class Music {
  private ctx: AudioContext;
  private out: GainNode;
  private reverbSend: AudioNode;
  private noise: AudioBuffer;
  private song: SongSpec | null = null;
  private timer = 0;
  private nextTime = 0;
  private step = 0;
  private bar = 0;
  private layers = { pad: 0, bass: 0, arp: 0, drums: 0 };
  private target = { pad: 0, bass: 0, arp: 0, drums: 0 };
  private padFilter: BiquadFilterNode;
  private padBus: GainNode;
  private running = false;
  private danger = 0;

  constructor(ctx: AudioContext, destination: AudioNode, reverbSend: AudioNode, noise: AudioBuffer) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.55;
    this.out.connect(destination);
    this.reverbSend = reverbSend;
    this.noise = noise;
    this.padFilter = ctx.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 900;
    this.padFilter.Q.value = 0.7;
    this.padBus = ctx.createGain();
    this.padBus.gain.value = 0.0;
    this.padBus.connect(this.padFilter);
    this.padFilter.connect(this.out);
    const padVerb = ctx.createGain();
    padVerb.gain.value = 0.6;
    this.padFilter.connect(padVerb);
    padVerb.connect(reverbSend);
  }

  play(song: SongSpec): void {
    if (this.song === song && this.running) return;
    this.song = song;
    this.step = 0;
    this.bar = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    if (!this.running) {
      this.running = true;
      this.timer = window.setInterval(() => this.schedule(), 25);
    }
  }

  stop(): void {
    this.running = false;
    window.clearInterval(this.timer);
  }

  /** 0 = ambient pad only · 0.5 = pad + arp + bass · 1 = full groove */
  setIntensity(v: number): void {
    const k = Math.max(0, Math.min(1, v));
    this.target.pad = 1;
    this.target.arp = k > 0.15 ? 1 : 0.35;
    this.target.bass = k > 0.4 ? 1 : 0;
    this.target.drums = k > 0.7 ? 1 : 0;
  }

  /** 0..1 — opens the pad filter and adds tension. */
  setDanger(v: number): void {
    this.danger = Math.max(0, Math.min(1, v));
  }

  setVolume(v: number): void {
    this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2);
  }

  private schedule(): void {
    const song = this.song;
    if (!song || !this.running) return;
    const ctx = this.ctx;
    if (ctx.state !== 'running') {
      this.nextTime = ctx.currentTime + 0.05;
      return;
    }
    // smooth layer fades (once per scheduler tick)
    for (const k of ['pad', 'bass', 'arp', 'drums'] as const) {
      this.layers[k] += (this.target[k] - this.layers[k]) * 0.04;
    }
    this.padBus.gain.setTargetAtTime(0.11 * this.layers.pad, ctx.currentTime, 0.3);
    const cutoff = (song.padCutoff ?? 1400) * (0.55 + this.danger * 0.9);
    this.padFilter.frequency.setTargetAtTime(cutoff, ctx.currentTime, 0.4);

    const stepDur = 60 / song.bpm / 4;
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.02;
    while (this.nextTime < ctx.currentTime + 0.14) {
      const swing = this.step % 2 === 1 ? (song.swing ?? 0) * stepDur : 0;
      this.playStep(song, this.step, this.nextTime + swing, stepDur);
      this.nextTime += stepDur;
      this.step++;
      if (this.step >= 16) {
        this.step = 0;
        this.bar = (this.bar + 1) % song.chords.length;
      }
    }
  }

  private playStep(song: SongSpec, s: number, t: number, stepDur: number): void {
    const chord = song.chords[this.bar];
    if (s === 0 && this.layers.pad > 0.02) this.pad(chord, t, stepDur * 16, song.padType ?? 'sawtooth');
    const L = this.layers;
    if (L.drums > 0.05) {
      if (song.kick[s] === 'x') this.kick(t, L.drums);
      if (song.snare[s] === 'x') this.snare(t, L.drums);
      if (song.hat[s] === 'x') this.hat(t, L.drums * (s % 4 === 2 ? 1 : 0.6));
    }
    if (L.bass > 0.05) {
      const c = song.bass[s];
      if (c && c !== '.' && c !== '-') {
        const n = chord[Number(c) % chord.length] - 12;
        this.tone(n, t, stepDur * 1.8, song.bassType ?? 'triangle', 0.2 * L.bass, 600, false);
      }
    }
    if (L.arp > 0.05) {
      const c = song.arp[s];
      if (c && c !== '.' && c !== '-') {
        const n = chord[Number(c) % chord.length] + (song.arpOctave ?? 12);
        this.tone(n, t, stepDur * 1.4, song.arpType ?? 'square', 0.045 * L.arp, 2600, true);
      }
    }
  }

  private pad(chord: number[], t: number, dur: number, type: OscillatorType): void {
    const ctx = this.ctx;
    for (const n of chord) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = mtof(n);
        o.detune.value = det;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.18, t + dur * 0.3);
        g.gain.linearRampToValueAtTime(0.14, t + dur * 0.8);
        g.gain.linearRampToValueAtTime(0, t + dur * 1.05);
        o.connect(g);
        g.connect(this.padBus);
        o.start(t);
        o.stop(t + dur * 1.1);
      }
    }
  }

  private tone(
    n: number,
    t: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    cutoff: number,
    verb: boolean,
  ): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = mtof(n);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff * (1 + this.danger * 0.6), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff * 0.25), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.out);
    if (verb) {
      const s = ctx.createGain();
      s.gain.value = 0.5;
      g.connect(s);
      s.connect(this.reverbSend);
    }
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private kick(t: number, v: number): void {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    o.connect(g);
    g.connect(this.out);
    o.start(t);
    o.stop(t + 0.34);
  }

  private snare(t: number, v: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.28 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    src.connect(f);
    f.connect(g);
    g.connect(this.out);
    const s = ctx.createGain();
    s.gain.value = 0.35;
    g.connect(s);
    s.connect(this.reverbSend);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.2);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.18 * v, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og);
    og.connect(this.out);
    o.start(t);
    o.stop(t + 0.12);
  }

  private hat(t: number, v: number): void {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(f);
    f.connect(g);
    g.connect(this.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + 0.06);
  }
}
