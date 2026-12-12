// Echo Heist — boot: SDK.init() -> SaveManager.load() -> Engine.start() (PRD §7.3).
import './style.css';
import { SDK } from './sdk/CrazyGamesAdapter';
import { loadSave, save, writeSave } from './core/SaveManager';
import { Engine } from './core/Engine';
import { Input } from './core/InputManager';
import { Audio } from './core/AudioManager';
import { CanvasRenderer, type ViewState, type ObjIcon } from './ui/CanvasRenderer';
import { Modals, bindPress, gadgetIcon } from './ui/ModalManager';
import { CHAMBERS, getLevel, SECTOR_NAMES } from './game/data/chambers';
import { EchoRecorder } from './game/EchoRecorder';
import { Sim } from './game/Simulation';
import { ScriptDriver } from './game/Bot';
import { generateDaily, dateKey, dateSeed } from './game/DailyGenerator';
import { GADGETS, gadgetStats, gadgetMeta, MAX_LV } from './game/data/gadgets';
import { setLang, getLang, t, type LocKey } from './game/data/locales';
import { GADGET_IDS, TILE, type GadgetId, type GadgetLevels, type InputFrame, type Recording } from './game/types';
import type { Level, Step } from './game/level';

const $ = (id: string) => document.getElementById(id)!;
const qs = new URLSearchParams(location.search);
const TEST = qs.has('test');

type Screen = 'title' | 'play' | 'replay';
interface PlayCtx {
  kind: 'campaign' | 'daily';
  id: number; // chamber id, or daily stage (1..3)
  lv: Level;
  rec: EchoRecorder;
  overclockUsed: boolean;
  hintUnlocked: boolean;
  dailyLoops: number;
}

class Game {
  engine!: Engine;
  renderer!: CanvasRenderer;
  screen: Screen = 'title';
  ctx: PlayCtx | null = null;
  paused = false;
  blurPaused = false;
  adBusy = false;
  // transitions (wall-clock)
  fxRewind: { k: number; recs: Recording[]; fromT: number; fresh: Recording | null; then: () => void } | null = null;
  fxDeath: { k: number; cause: string } | null = null;
  fxClear: { k: number; hitstop: number } | null = null;
  hint: { pts: { x: number; y: number; g?: string }[]; time: number } | null = null;
  readyPulse = 0;
  // title attract loop
  attract: { rec: EchoRecorder; drv: ScriptDriver; li: number; wait: number } | null = null;
  // master replay
  replay: { sim: Sim; echoes: Recording[]; inputs: InputFrame[]; i: number; lv: Level; end: number } | null = null;
  skipMidgameOnce = false;
  autopilot: { loop: number; sim: Sim | null; drv: ScriptDriver | null; delay: number; pause: number } | null = null;
  adEvery = 2;
  lastSecond = -1;
  introT = 0; // seconds of play since the chamber opened (drives the intro card fade)

  async boot() {
    SDK.loadingStart();
    setLoad(25);
    await SDK.init();
    setLoad(60);
    loadSave();
    setLang(save.lang || SDK.locale || 'en');
    Audio.setUserMuted(save.muted);
    Audio.setSdkMuted(SDK.muteAudio);
    SDK.muteListeners.push(m => Audio.setSdkMuted(m));
    try { await (document as unknown as { fonts: { load: (f: string) => Promise<unknown> } }).fonts.load('700 20px "Chakra Petch"'); } catch { /* */ }
    setLoad(100);
    const canvas = $('cv') as HTMLCanvasElement;
    this.renderer = new CanvasRenderer(canvas);
    this.engine = new Engine($('stage'), canvas, () => this.tick(), (a, dt) => this.render(a, dt));
    this.bindUi();
    this.applyTexts();
    this.toTitle();
    this.engine.start();
    $('loading').classList.add('hidden');
    SDK.loadingStop();
    (window as unknown as { __eh: unknown }).__eh = this.testApi();
  }

  // ───────────────────────── levels
  levels(): GadgetLevels { const o = {} as GadgetLevels; for (const g of GADGET_IDS) o[g] = save.gadgets[g].owned ? save.gadgets[g].lv : 1; return o; }
  available(lv: Level): GadgetId[] {
    const set = new Set<GadgetId>(lv.gadgets);
    for (const g of GADGET_IDS) if (save.gadgets[g].owned) set.add(g);
    return GADGET_IDS.filter(g => set.has(g));
  }
  nextChamberId(): number { for (const c of CHAMBERS) if (!save.cleared[c.id]) return c.id; return 24; }
  unlocked(id: number) { return id === 1 || !!save.cleared[id - 1] || !!save.cleared[id] || TEST; }

  // ───────────────────────── screens
  toTitle() {
    this.closeModal();
    this.screen = 'title';
    this.ctx = null; this.replay = null; this.fxRewind = this.fxDeath = this.fxClear = null; this.hint = null;
    const lv = getLevel(1);
    this.attract = { rec: new EchoRecorder(lv, { dash: 1, shield: 1, emp: 1, lure: 1 }, ['dash']), drv: new ScriptDriver(lv.solution![0]), li: 0, wait: 40 };
    $('title').classList.remove('hidden');
    $('titleShards').textContent = `◆ ${save.shards}`;
    $('bPlay').textContent = Object.keys(save.cleared).length ? t('continue') : t('play');
    this.refreshHudVisibility();
    Audio.setMusicMode('menu');
    Audio.music(true);
  }

  startChamber(id: number) {
    this.closeModal();
    const lv = getLevel(id);
    this.ctx = { kind: 'campaign', id, lv, rec: new EchoRecorder(lv, this.levels(), this.available(lv)), overclockUsed: false, hintUnlocked: !!save.hints[id], dailyLoops: 0 };
    this.enterPlay();
  }
  startDaily(stage: number, loopsSoFar = 0) {
    this.closeModal();
    const stages = generateDaily(dateSeed(new Date()));
    const lv = stages[stage - 1].level;
    this.ctx = { kind: 'daily', id: stage, lv, rec: new EchoRecorder(lv, this.levels(), this.available(lv)), overclockUsed: false, hintUnlocked: false, dailyLoops: loopsSoFar };
    this.enterPlay();
  }
  private enterPlay() {
    this.screen = 'play';
    this.attract = null; this.replay = null; this.paused = false;
    this.fxRewind = this.fxDeath = this.fxClear = null; this.hint = null;
    $('title').classList.add('hidden');
    Input.clearLatches();
    this.refreshHudVisibility();
    this.lastSecond = -1;
    this.introT = 0;
    Audio.setMusicMode('play');
  }

  // ───────────────────────── fixed tick (60 Hz)
  tick() {
    if (this.adBusy || this.blurPaused) return;
    if (this.screen === 'title') return this.tickAttract();
    if (this.screen === 'replay') return this.tickReplay();
    const c = this.ctx;
    if (!c || this.paused || Modals.open || this.fxRewind || this.fxDeath || this.fxClear) return;
    // one-shot UI actions
    if (Input.take('rewind')) { this.doRewind(); return; }
    if (Input.take('undo')) { this.doUndo(); return; }
    if (Input.take('swap')) this.cycleGadget();
    if (Input.take('hint') && c.rec.phase === 'ready') { this.openHint(); return; }
    const rec = c.rec;
    const before = rec.sim;
    let inp = Input.sample();
    if (this.autopilot) {
      // test / preview hook: drive the real game loop with the chamber's verified solution
      const ap = this.autopilot;
      if (ap.loop !== rec.loopIndex || ap.sim !== rec.sim) { ap.loop = rec.loopIndex; ap.sim = rec.sim; const sol = c.lv.solution || []; ap.drv = new ScriptDriver(sol[Math.min(rec.loopIndex - 1, sol.length - 1)] || []); ap.delay = ap.pause; }
      if (ap.delay > 0) { ap.delay--; return; }
      if (rec.phase === 'ready') rec.start();
      if (ap.drv!.finished && rec.loopIndex < (c.lv.solution || []).length) { this.doRewind(); return; }
      inp = ap.drv!.next(rec);
    }
    const ph = rec.tick(inp);
    this.handleEvents(before);
    if (rec.sim !== before) { // timer ran out -> automatic rewind (or out of loops)
      this.startRewindFx(before, rec.echoes.slice(0, rec.echoes.length - 1), rec.echoes[rec.echoes.length - 1] || null, () => { });
      return;
    }
    if (ph === 'out') { this.startRewindFx(before, rec.echoes.slice(), rec.pendingRec, () => this.openOutOfLoops()); return; }
    if (ph === 'dead') { Audio.death(); this.fxDeath = { k: 0, cause: before.cause }; return; }
    if (ph === 'clear') { Audio.clear(); this.fxClear = { k: 0, hitstop: 0.05 }; return; }
    if (ph === 'running') {
      let tension = 0;
      for (const d of before.drones) tension = Math.max(tension, d.seeing ? 1 : Math.min(1, d.alert));
      const left = before.loopLen - before.t;
      if (left < 150) tension = Math.max(tension, 0.6 * (1 - left / 150));
      Audio.setTension(tension);
      const sec = Math.floor(before.t / 60);
      if (sec !== this.lastSecond) { this.lastSecond = sec; if (before.t > 0) Audio.tick(before.loopLen - before.t <= 180); }
    }
  }

  private handleEvents(sim: Sim) {
    this.renderer.onEvents(sim.events, sim);
    for (const e of sim.events) {
      switch (e.k) {
        case 'pad': Audio.pad(e.on); break;
        case 'door': Audio.door(e.open); break;
        case 'gadget':
          if (e.who === -1) { if (e.g === 'dash') Audio.dash(); else if (e.g === 'shield') Audio.shieldUp(); else if (e.g === 'emp') Audio.emp(); else Audio.lure(); }
          else if (e.g === 'emp') Audio.emp(); else if (e.g === 'lure') Audio.lure();
          break;
        case 'vault': Audio.vault(); break;
        case 'relay': Audio.relay(); break;
        case 'term': Audio.termDone(); break;
        case 'bridge': Audio.bridge(e.on); break;
        case 'spot': Audio.spot(); break;
        default: break;
      }
    }
    Audio.setHum(sim.beams.some(b => b.blockedByShield) ? 1 : 0);
  }

  private tickAttract() {
    const a = this.attract; if (!a) return;
    if (a.wait > 0) { a.wait--; return; }
    const rec = a.rec;
    if (rec.phase === 'ready') rec.start();
    const sol = rec.lv.solution!;
    if (a.drv.finished && a.li < sol.length - 1) {
      const before = rec.sim;
      rec.rewind();
      a.li++; a.drv = new ScriptDriver(sol[a.li]);
      this.startRewindFx(before, rec.echoes.slice(0, -1), rec.echoes[rec.echoes.length - 1], () => { }, true);
      a.wait = 30;
      return;
    }
    const before = rec.sim;
    const ph = rec.tick(a.drv.next(rec));
    this.renderer.onEvents(before.events, before);
    if (ph === 'clear' || ph === 'dead' || rec.phase === 'out' || (ph === 'ready' && rec.sim !== before)) {
      const lv = rec.lv;
      this.attract = { rec: new EchoRecorder(lv, { dash: 1, shield: 1, emp: 1, lure: 1 }, ['dash']), drv: new ScriptDriver(lv.solution![0]), li: 0, wait: 70 };
    }
  }

  private tickReplay() {
    const r = this.replay; if (!r) return;
    if (r.i < r.inputs.length && !r.sim.result) { const before = r.sim; r.sim.step(r.inputs[r.i++]); this.renderer.onEvents(before.events, before); }
    else if (r.end-- <= 0) this.endReplay();
  }

  // ───────────────────────── actions
  doRewind() {
    const c = this.ctx; if (!c) return;
    if (c.rec.phase !== 'running') { if (c.rec.phase === 'ready') this.toastOnce(t('ready')); return; }
    const before = c.rec.sim;
    c.rec.rewind();
    if ((c.rec.phase as string) === 'out') this.startRewindFx(before, c.rec.echoes.slice(), c.rec.pendingRec, () => this.openOutOfLoops());
    else this.startRewindFx(before, c.rec.echoes.slice(0, -1), c.rec.echoes[c.rec.echoes.length - 1], () => { });
  }
  doUndo() {
    const c = this.ctx; if (!c) return;
    const before = c.rec.sim;
    const had = c.rec.echoes.length > 0;
    const removed = c.rec.echoes[c.rec.echoes.length - 1] || null;
    c.rec.undo();
    Audio.undo();
    if (had) this.startRewindFx(before, c.rec.echoes.slice(), removed, () => { });
  }
  cycleGadget() {
    const c = this.ctx; if (!c) return;
    const av = c.rec.available, cur = c.rec.sim.equipped;
    const next = av[(av.indexOf(cur) + 1) % av.length];
    // equip through the input stream so it is recorded on the right tick
    Input.select(next);
    if (c.rec.phase === 'ready') { c.rec.sim.equipped = next; }
    Audio.click();
  }
  startRewindFx(from: Sim, recs: Recording[], fresh: Recording | null, then: () => void, quiet = false) {
    if (!quiet) Audio.rewind();
    this.fxRewind = { k: 0, recs, fromT: from.t, fresh, then };
    this.hint = null;
  }

  // ───────────────────────── render (per frame)
  render(alpha: number, dt: number) {
    this.renderer.scale = this.engine.scale; this.renderer.dpr = this.engine.dpr;
    this.readyPulse += dt;
    if (this.screen === 'play' && this.ctx && this.ctx.rec.phase === 'running' && !this.paused && !Modals.open) this.introT += dt;
    // transitions advance on wall-clock time, the simulation is frozen meanwhile
    if (!this.blurPaused && !this.adBusy) {
      if (this.fxRewind) { this.fxRewind.k += dt / 0.45; if (this.fxRewind.k >= 1) { const fn = this.fxRewind.then; this.fxRewind = null; fn(); } }
      if (this.fxDeath) { this.fxDeath.k += dt / 0.3; if (this.fxDeath.k >= 1) { this.fxDeath = null; this.ctx?.rec.restartLoop(); Input.clearLatches(); } }
      if (this.fxClear) {
        if (this.fxClear.hitstop > 0) this.fxClear.hitstop -= dt;
        else { this.fxClear.k += dt / 0.9; if (this.fxClear.k >= 1) { this.fxClear = null; this.onClear(); } }
      }
      if (this.hint) { this.hint.time -= dt; if (this.hint.time <= 0) this.hint = null; }
    }
    const view = this.view();
    if (view) this.renderer.draw(view, dt, this.fxClear && this.fxClear.hitstop > 0 ? 1 : alpha);
    this.updateHud();
    SDK.setPlaying(this.screen === 'play' && !this.paused && !Modals.open && !this.adBusy && !this.blurPaused);
  }

  /** fx timers without drawing (fast tests) */
  renderNoDraw(dt: number) { const r = this.renderer; const d = r.draw; r.draw = () => { }; this.render(0, dt); r.draw = d; }

  private view(): ViewState | null {
    const common = { touch: Input.usedTouch, shards: save.shards, readyPulse: this.readyPulse, paused: this.paused || !!Modals.open };
    if (this.screen === 'title' && this.attract) {
      const r = this.attract.rec;
      return { ...common, lv: r.lv, sim: r.sim, echoes: r.echoes, phase: r.phase, loopIndex: r.loopIndex, maxLoops: r.maxLoops, hud: false, title: true, labels: true, chamberLabel: '', rewind: this.fxRewind, hint: null, death: null, clear: null };
    }
    if (this.screen === 'replay' && this.replay) {
      const r = this.replay;
      return { ...common, lv: r.lv, sim: r.sim, echoes: r.echoes, phase: 'running', loopIndex: r.echoes.length + 1, maxLoops: r.echoes.length + 1, hud: true, replay: true, labels: false, chamberLabel: this.label(), rewind: null, hint: null, death: null, clear: null };
    }
    const c = this.ctx; if (!c) return null;
    const rec = c.rec;
    return {
      ...common, lv: c.lv, sim: rec.sim, echoes: rec.echoes, phase: rec.phase, loopIndex: rec.loopIndex, maxLoops: rec.maxLoops, hud: true,
      labels: c.kind === 'campaign' && c.lv.id === 1, chamberLabel: this.label(),
      rewind: this.fxRewind, death: this.fxDeath, clear: this.fxClear && this.fxClear.hitstop <= 0 ? { k: this.fxClear.k } : null,
      hint: this.hint ? { pts: this.hint.pts, k: Math.min(1, this.hint.time) } : null,
      objective: this.objective(), intro: this.intro(),
    };
  }
  /** v1.2: one short instruction at a time (tutorial steps in chambers 1-2, then the heist goal) */
  objective(): { text: string; icon: ObjIcon; col: string } | null {
    const c = this.ctx; if (!c) return null;
    const rec = c.rec, sim = rec.sim, camp = c.kind === 'campaign';
    if (rec.phase === 'clear') return null;
    if (camp && c.lv.id === 1) {
      if (rec.loopIndex === 1) {
        if (rec.phase === 'ready') return { text: t('tut1a'), icon: 'move', col: '#00F5FF' };
        if (sim.padOcc.some(Boolean)) return { text: t(Input.usedTouch ? 'tut1cT' : 'tut1c'), icon: 'rewind', col: '#00F5FF' };
        return { text: t('tut1b'), icon: 'pad', col: '#FFB020' };
      }
      if (!sim.carrying) return { text: t('tut1d'), icon: 'vault', col: '#FFD166' };
    }
    if (camp && c.lv.id === 2 && rec.loopIndex <= 2 && !sim.carrying) return { text: t('tut2'), icon: 'echo', col: '#3B82F6' };
    if (sim.carrying) return { text: t('objExit'), icon: 'exit', col: '#7CFFB2' };
    if (rec.isLastLoop && rec.echoes.length) return { text: t('tutLast'), icon: 'echo', col: '#FF8FA3' };
    return { text: t('objVault'), icon: 'vault', col: '#FFD166' };
  }
  intro(): ViewState['intro'] {
    const c = this.ctx; if (!c || this.screen !== 'play') return null;
    const a = c.rec.loopIndex > 1 ? 0 : Math.max(0, Math.min(1, 1 - (this.introT - 1.2) / 0.4));
    if (a <= 0) return null;
    const camp = c.kind === 'campaign';
    const head = camp ? `${t('sector')} ${c.lv.sector} · ${t(('s' + c.lv.sector) as LocKey)}` : `${t('daily')} · ${t('stage')} ${c.id}/3`;
    const name = camp ? `${String(c.lv.id).padStart(2, '0')}  ${c.lv.name.toUpperCase()}` : c.lv.name.toUpperCase();
    const tipK = ('tip' + c.lv.id + 'h') as LocKey;
    const hasTip = camp && TIP_IDS.includes(c.lv.id);
    return { a, head, name, par: t('parN').replace('{n}', String(c.lv.parLoops)), tipHead: hasTip ? `${t('newTag')} · ${t(tipK)}` : undefined, tipBody: hasTip ? t(('tip' + c.lv.id + 'b') as LocKey) : undefined };
  }
  label() {
    const c = this.ctx; if (!c) return '';
    if (c.kind === 'daily') return `${t('daily')} · ${t('stage')} ${c.id}/3`;
    return `S${c.lv.sector} · ${String(c.lv.id).padStart(2, '0')} ${c.lv.name.toUpperCase()}`;
  }

  // ───────────────────────── HUD (DOM part)
  refreshHudVisibility() {
    const play = this.screen === 'play';
    $('hudBtns').classList.toggle('hidden', !play && this.screen !== 'replay');
    const touch = Input.usedTouch || SDK.isMobile;
    $('gadgetPanel').classList.toggle('hidden', !play || touch);
    for (const id of ['bGadget', 'bSwap', 'touchZone']) $(id).classList.toggle('hidden', !play || !touch);
    if (!play) $('joy').classList.add('hidden');
    $('bSwap').classList.toggle('hidden', !play || !touch || (this.ctx?.rec.available.length || 0) < 2);
  }
  private hudCache = '';
  updateHud() {
    const c = this.ctx;
    const muted = Audio.userMuted;
    const snd = `<span class="i-snd ${muted ? 'off' : ''}"><i></i><b></b></span>`;
    if ($('bMute').dataset.m !== String(muted)) { $('bMute').innerHTML = snd; $('bMute').dataset.m = String(muted); $('bTitleMute').innerHTML = snd; }
    if (this.screen !== 'play' || !c) return;
    const sim = c.rec.sim;
    const g = sim.equipped;
    const cd = sim.cd[g], st = gadgetStats(g, c.rec.levels[g]);
    const key = `${g}|${c.rec.phase}|${c.rec.available.length}|${getLang()}`;
    if (key !== this.hudCache) {
      this.hudCache = key;
      $('gIcon').innerHTML = gadgetIcon(g, 36); $('bgIcon').innerHTML = gadgetIcon(g, 54);
      $('gName').textContent = t(('g_' + g) as LocKey);
      $('gKeys').textContent = `SPACE${c.rec.available.length > 1 ? ' · Q ' + t('swap') : ''}`;
      $('bgTxt').textContent = t('gadget');
      $('bHint').classList.toggle('hidden', c.rec.phase !== 'ready');
    }
    $('gCd').style.width = `${cd > 0 ? (1 - cd / st.cooldown) * 100 : 100}%`;
    $('bGadget').classList.toggle('cd', cd > 0);
    // chamber 01: nudge toward REWIND once the echo-to-be stands on the pad
    const nudge = c.kind === 'campaign' && c.lv.id === 1 && c.rec.loopIndex === 1 && c.rec.phase === 'running' && sim.padOcc.some(Boolean);
    $('bRewind').classList.toggle('pulse', nudge);
  }
  applyTexts() {
    $('tSub').textContent = t('subtitle');
    $('bChambers').textContent = t('chambers'); $('bDaily').textContent = t('daily'); $('bLab').textContent = t('lab');
    $('tUndo').textContent = t('undo'); $('tRewind').textContent = t('rewind');
    $('resumeTxt').textContent = t('tapResume');
    $('hw1').textContent = t('howTo1'); $('hw2').textContent = t('howTo2'); $('hw3').textContent = t('howTo3');
    this.hudCache = '';
  }

  // ───────────────────────── UI binding
  bindUi() {
    Input.attach(window);
    Input.onAny = () => { Audio.unlock(); };
    Input.onAction = (a) => {
      if (a === 'pause') { Input.take('pause'); if (Modals.open === 'pause') this.resume(); else if (this.screen === 'play' && !Modals.open) this.openPause(); else if (this.screen === 'replay') this.endReplay(); return; }
      if (a === 'mute') { Input.take('mute'); this.toggleMute(); return; }
      if (this.screen === 'replay' && (a === 'confirm' || a === 'gadget')) { Input.clearLatches(); this.endReplay(); return; }
      if (this.screen === 'title' && a === 'confirm' && !Modals.open) { Input.take('confirm'); this.playFromTitle(); return; }
      if (this.blurPaused) { this.unblur(); }
    };
    const tap = (id: string, fn: () => void) => bindPress($(id), () => { Audio.unlock(); Audio.click(); fn(); });
    tap('bPlay', () => this.playFromTitle());
    tap('bChambers', () => this.openMap());
    tap('bDaily', () => this.openDaily());
    tap('bLab', () => this.openLab());
    tap('bTitleMute', () => this.toggleMute());
    // in-play HUD buttons: see bindPress (reliable after joystick drags, no ghost clicks)
    const press = (id: string, fn: () => void) => bindPress($(id), () => { Audio.unlock(); Audio.click(); fn(); });
    press('bMute', () => this.toggleMute());
    press('bPause', () => { if (this.screen === 'replay') this.endReplay(); else this.openPause(); });
    press('bRewind', () => Input.press('rewind'));
    press('bUndo', () => Input.press('undo'));
    press('bHint', () => this.openHint());
    // gadget button: fire on press, not release
    const gb = $('bGadget');
    gb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); Audio.unlock(); Input.usedTouch = true; Input.press('gadget'); });
    $('bSwap').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); Input.press('swap'); });
    // floating joystick on the left of the arena
    const tz = $('touchZone'), joy = $('joy'), knob = $('joyKnob');
    tz.addEventListener('pointerdown', (e) => {
      e.preventDefault(); Audio.unlock();
      const [x, y] = this.engine.toLogical(e.clientX, e.clientY);
      Input.joyStart(e.pointerId, x, y); tz.setPointerCapture(e.pointerId);
      joy.classList.remove('hidden'); joy.style.left = x + 'px'; joy.style.top = y + 'px'; knob.style.transform = '';
    });
    tz.addEventListener('pointermove', (e) => {
      const [x, y] = this.engine.toLogical(e.clientX, e.clientY);
      Input.joyMove(e.pointerId, x, y);
      const j = Input.joy;
      if (j.active) { joy.style.left = j.ox + 'px'; joy.style.top = j.oy + 'px'; knob.style.transform = `translate(${Math.max(-62, Math.min(62, j.x - j.ox))}px, ${Math.max(-62, Math.min(62, j.y - j.oy))}px)`; }
    });
    const end = (e: PointerEvent) => { Input.joyEnd(e.pointerId); joy.classList.add('hidden'); };
    tz.addEventListener('pointerup', end); tz.addEventListener('pointercancel', end);
    // touch anywhere switches to the touch layout
    window.addEventListener('pointerdown', (e) => {
      Audio.unlock();
      if (e.pointerType === 'touch' && !Input.usedTouch) { Input.usedTouch = true; this.refreshHudVisibility(); }
      if (this.blurPaused) this.unblur();
    }, { capture: true });
    // desktop: left click on the arena fires the gadget (PRD §2.4)
    $('cv').addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if (this.screen === 'play' && !Modals.open && !this.paused) Input.press('gadget');
      else if (this.screen === 'replay') this.endReplay();
    });
    $('modal').addEventListener('pointerdown', (e) => e.stopPropagation());
    $('resume').addEventListener('click', () => this.unblur());
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.blur(); });
    window.addEventListener('blur', () => this.blur());
    Modals.onOpenChange = () => { Input.clearLatches(); };
  }
  blur() {
    if (this.blurPaused) return;
    if (this.screen === 'play' && !Modals.open && !this.adBusy) { this.openPause(); return; }
    if (this.screen === 'replay' || (this.screen === 'play' && this.adBusy)) return;
  }
  unblur() { this.blurPaused = false; $('resume').classList.add('hidden'); Audio.suspendForBlur(false); }
  toggleMute() { save.muted = !save.muted; Audio.unlock(); Audio.setUserMuted(save.muted); writeSave(); this.updateHud(); if (Modals.open === 'pause') this.openPause(); }
  private lastToast = '';
  toastOnce(m: string) { if (m !== this.lastToast) { this.lastToast = m; Modals.toast(m); setTimeout(() => (this.lastToast = ''), 1500); } }
  closeModal() { if (Modals.open) Modals.close(); this.paused = false; }
  resume() { this.closeModal(); this.paused = false; }

  playFromTitle() {
    Audio.unlock();
    this.startChamber(this.nextChamberId());
  }

  // ───────────────────────── modals
  openPause() {
    if (this.screen !== 'play') return;
    this.paused = true;
    const sndLbl = `${t('sound')}: ${save.muted ? t('off') : t('on')}`;
    const c = this.ctx!;
    Modals.show('pause', `<h1>${t('pause')}</h1><h2>${this.label()}</h2>
      <div class="grid2">
        ${Modals.btn({ id: 'pResume', label: t('resume'), cls: 'primary', onClick: () => { } })}
        ${Modals.btn({ id: 'pHint', label: t('hint'), onClick: () => { } })}
        ${Modals.btn({ id: 'pUndo', label: t('undoEcho'), onClick: () => { }, disabled: !c.rec.echoes.length })}
        ${Modals.btn({ id: 'pRestart', label: t('restart'), onClick: () => { } })}
        ${Modals.btn({ id: 'pMute', label: sndLbl, onClick: () => { } })}
        ${Modals.btn({ id: 'pLang', label: `${t('language')}: ${getLang() === 'ko' ? '한국어' : 'English'}`, onClick: () => { } })}
        ${c.kind === 'campaign' ? Modals.btn({ id: 'pMap', label: t('chambers'), onClick: () => { } }) : ''}
        ${Modals.btn({ id: 'pMenu', label: t('menu'), onClick: () => { } })}
      </div><p class="note" style="color:#8FB8D6">${Input.usedTouch ? '' : t('keysHelp')}</p>`, {
      pResume: () => this.resume(),
      pHint: () => this.openHint(),
      pUndo: () => { this.resume(); this.doUndo(); },
      pRestart: () => { this.resume(); c.rec.restartChamber(); },
      pMute: () => this.toggleMute(),
      pLang: () => { save.lang = getLang() === 'ko' ? 'en' : 'ko'; setLang(save.lang); writeSave(); this.applyTexts(); this.openPause(); },
      pMap: () => this.openMap(),
      pMenu: () => this.toTitle(),
    });
  }

  hintPoints(): { x: number; y: number; g?: string }[] {
    const c = this.ctx!; const lv = c.lv;
    const sol = lv.solution || [];
    const steps: Step[] = sol[Math.min(c.rec.loopIndex - 1, sol.length - 1)] || [];
    const pts: { x: number; y: number; g?: string }[] = [{ x: lv.spawn.x, y: lv.spawn.y }];
    for (const s of steps) {
      if (Array.isArray(s)) pts.push({ x: s[0], y: s[1] });
      else if ('g' in s) { const p = pts[pts.length - 1]; pts.push({ x: p.x, y: p.y, g: s.g }); }
      else if ('until' in s || 'w' in s) { const p = pts[pts.length - 1]; if (!p.g) pts.push({ x: p.x, y: p.y, g: 'wait' }); }
    }
    return pts;
  }
  showHint() { this.hint = { pts: this.hintPoints(), time: 5 }; this.resume(); }
  openHint() {
    const c = this.ctx; if (!c || this.screen !== 'play') return;
    this.paused = true;
    if (c.hintUnlocked) {
      Modals.show('hint', `<h1>${t('hint')}</h1><p>${t('hintBody')}</p><div class="grid2">${Modals.btn({ id: 'hShow', label: t('hintFree'), cls: 'primary', onClick: () => { } })}${Modals.btn({ id: 'hClose', label: t('close'), onClick: () => { } })}</div>`,
        { hShow: () => this.showHint(), hClose: () => this.resume() });
      return;
    }
    const canAd = SDK.adsAvailable;
    Modals.show('hint', `<h1>${t('hint')}</h1><p>${t('hintBody')}</p>
      <div class="grid2">
        ${Modals.btn({ id: 'hAd', label: t('hintAd'), ad: true, onClick: () => { }, disabled: !canAd })}
        ${Modals.btn({ id: 'hShards', label: t('hintShards'), cost: 80, onClick: () => { }, disabled: save.shards < 80 })}
      </div>
      <div class="note" id="hNote">${canAd ? (save.shards < 80 ? t('needShards') : '') : t('adUnavailable')}</div>
      <div class="row2">${Modals.btn({ id: 'hClose', label: t('close'), onClick: () => { } })}</div>`, {
      hAd: () => this.rewarded((ok) => { if (ok) { this.unlockHint(); this.showHint(); } else this.openHintFail(); }),
      hShards: () => { if (save.shards >= 80) { save.shards -= 80; writeSave(); this.unlockHint(); this.showHint(); } },
      hClose: () => this.resume(),
    });
  }
  openHintFail() { this.openHint(); const n = document.getElementById('hNote'); if (n) n.textContent = t('adUnavailable'); }
  unlockHint() { const c = this.ctx!; c.hintUnlocked = true; if (c.kind === 'campaign') { save.hints[c.id] = true; writeSave(); } }

  openOutOfLoops() {
    const c = this.ctx; if (!c) return;
    this.paused = true;
    const canAd = SDK.adsAvailable && !c.overclockUsed;
    const canShards = !c.overclockUsed && save.shards >= 100;
    Modals.show('out', `<h1>${t('outTitle')}</h1><p>${t('outBody')}</p>
      <div class="grid3">
        ${Modals.btn({ id: 'oRetry', label: t('retryLoop'), cls: 'primary', onClick: () => { } })}
        ${Modals.btn({ id: 'oUndo', label: t('undoEcho'), onClick: () => { }, disabled: !c.rec.echoes.length })}
        ${Modals.btn({ id: 'oRestart', label: t('restart'), onClick: () => { } })}
      </div>
      ${c.overclockUsed ? '' : `<div class="grid2">
        ${Modals.btn({ id: 'oAd', label: t('overclock'), ad: true, onClick: () => { }, disabled: !canAd })}
        ${Modals.btn({ id: 'oShards', label: t('overclockShards'), cost: 100, onClick: () => { }, disabled: !canShards })}
      </div>`}
      <div class="note" id="oNote">${!c.overclockUsed && !SDK.adsAvailable ? t('adUnavailable') : ''}</div>`, {
      oRetry: () => { this.resume(); c.rec.restartLoop(); },
      oUndo: () => { this.resume(); this.doUndo(); },
      oRestart: () => { this.resume(); c.rec.restartChamber(); },
      oAd: () => this.rewarded((ok) => { if (ok) { c.overclockUsed = true; this.skipMidgameOnce = true; this.resume(); c.rec.overclock(); } else { this.openOutOfLoops(); const n = document.getElementById('oNote'); if (n) n.textContent = t('adUnavailable'); } }),
      oShards: () => { if (save.shards >= 100) { save.shards -= 100; writeSave(); c.overclockUsed = true; this.resume(); c.rec.overclock(); } },
    });
  }

  // ───────────────────────── clear & rewards
  onClear() {
    const c = this.ctx; if (!c) return;
    const info = c.rec.clearInfo!;
    const loops = info.loopsUsed;
    const par = c.lv.parLoops;
    const stars = loops <= par ? 3 : loops <= par + 1 ? 2 : 1;
    save.totalLoops += loops;
    if (c.kind === 'daily') return this.onDailyStageClear(loops);
    const prev = save.cleared[c.id];
    const prevStars = prev?.stars || 0;
    let earned = 0;
    if (!prev) earned = 20 + stars * 10;
    else if (stars > prevStars) earned = (stars - prevStars) * 10;
    else earned = 2;
    save.cleared[c.id] = { stars: Math.max(prevStars, stars), bestLoops: Math.min(prev?.bestLoops ?? 99, loops), bestTicks: Math.min(prev?.bestTicks ?? 99999, info.ticks) };
    save.shards += earned;
    let unlockMsg = '';
    if (c.id === 6 && !save.gadgets.shield.owned) { save.gadgets.shield.owned = true; unlockMsg = `${t('newGadget')}: ${t('g_shield')}`; }
    writeSave(true);
    const sectorEnd = c.id % 6 === 0 && !save.sectorClaimed[c.lv.sector];
    if (stars === 3 || sectorEnd || c.id === 24) SDK.happytime();
    this.showResult(stars, loops, info.ticks, earned, unlockMsg, sectorEnd, !prev ? t('firstClear') : stars > prevStars ? t('newBest') : '');
  }

  showResult(stars: number, loops: number, ticks: number, earned: number, unlockMsg: string, sectorEnd: boolean, badge = '') {
    const c = this.ctx!;
    this.paused = true;
    const last = c.id === 24;
    const claimRow = sectorEnd ? `<div class="reward">${t('sectorClear')} · ${t(('s' + c.lv.sector) as LocKey)} · +100 ◆
        <div class="grid2">${Modals.btn({ id: 'rClaim1', label: t('claim1'), onClick: () => { } })}${Modals.btn({ id: 'rClaim2', label: t('claim2'), ad: true, onClick: () => { }, disabled: !SDK.adsAvailable })}</div>
        <div class="note" id="rNote">${SDK.adsAvailable ? '' : t('adUnavailable')}</div></div>` : '';
    Modals.show('result', `<h1 class="clear">${t('clear')}</h1>
      <div class="stars">${[0, 1, 2].map(i => `<span id="st${i}">★</span>`).join('')}</div>
      ${badge ? `<div class="newbest">${badge}</div>` : ''}
      <div class="stats"><div><b>${loops}</b>${t('loopsUsed')}</div><div><b>${c.lv.parLoops}</b>${t('par')}</div><div><b>${(ticks / 60).toFixed(2)}s</b>${t('time')}</div><div><b class="count" id="rShards">+0</b>${t('shards')} ◆</div></div>
      ${unlockMsg ? `<div class="reward" style="color:#7CFFB2;border-color:#7CFFB2">${unlockMsg}</div>` : ''}
      ${last ? `<div class="reward" style="color:#FFD166;border-color:#FFD166">${t('allClear')}<br><span style="font-size:18px;color:#BFD9EC">${t('thanks')}</span></div>` : ''}
      ${claimRow}
      <div class="grid3" id="rRow" ${sectorEnd ? 'style="display:none"' : ''}>
        ${Modals.btn({ id: 'rReplay', label: t('replay'), onClick: () => { } })}
        ${Modals.btn({ id: 'rRetry', label: t('retry'), onClick: () => { } })}
        ${Modals.btn({ id: 'rNext', label: last ? t('daily') : t('next'), cls: 'primary', onClick: () => { } })}
      </div>`, {
      rReplay: () => this.startReplay(),
      rRetry: () => this.startChamber(c.id),
      rNext: () => last ? this.openDaily() : this.nextChamber(),
      rClaim1: () => this.claimSector(1),
      rClaim2: () => this.rewarded((ok) => { if (ok) this.claimSector(2); else { const n = document.getElementById('rNote'); if (n) n.textContent = t('adUnavailable'); const b = document.getElementById('rClaim2') as HTMLButtonElement; if (b) b.disabled = true; } }),
    });
    for (let i = 0; i < 3; i++) setTimeout(() => { const el = document.getElementById('st' + i); if (el && i < stars) { el.classList.add('on'); Audio.star(i); } }, 250 + i * 260);
    countUp('rShards', earned, 1000);
  }
  claimSector(mult: number) {
    const c = this.ctx!;
    if (save.sectorClaimed[c.lv.sector]) return;
    save.sectorClaimed[c.lv.sector] = true;
    save.shards += 100 * mult; writeSave(true);
    Modals.toast(`+${100 * mult} ◆`);
    const row = document.getElementById('rRow'); if (row) row.style.display = '';
    document.querySelector('.reward:last-of-type')?.remove();
    (document.getElementById('rNext') as HTMLButtonElement | null)?.focus();
  }

  nextChamber() {
    const c = this.ctx!;
    const nextId = Math.min(24, c.id + 1);
    save.clearsSinceAd++;
    writeSave();
    // midgame only at this natural break, every 2–3 cleared chambers, never right after Overclock
    const want = save.clearsSinceAd >= this.adEvery && !this.skipMidgameOnce;
    this.skipMidgameOnce = false;
    if (want) {
      this.midgame(() => { save.clearsSinceAd = 0; this.adEvery = this.adEvery === 2 ? 3 : 2; writeSave(); this.startChamber(nextId); });
    } else this.startChamber(nextId);
  }

  // ───────────────────────── ads
  private adHooks(done: (ok: boolean) => void) {
    this.adBusy = true; Modals.spinner(true); SDK.setPlaying(false);
    return {
      onStart: () => Audio.setAdMuted(true),
      done: (ok: boolean) => { this.adBusy = false; Modals.spinner(false); Audio.setAdMuted(false); Input.clearLatches(); done(ok); },
    };
  }
  rewarded(done: (ok: boolean) => void) {
    if (!SDK.adsAvailable) { Modals.toast(t('adUnavailable')); done(false); return; }
    SDK.requestAd('rewarded', this.adHooks((ok) => { if (!ok) Modals.toast(t('adUnavailable')); done(ok); }));
  }
  midgame(then: () => void) {
    if (!SDK.adsAvailable) { then(); return; }
    SDK.requestAd('midgame', this.adHooks(() => then()));
  }

  // ───────────────────────── master replay
  startReplay() {
    const c = this.ctx!; const info = c.rec.clearInfo!;
    this.closeModal();
    this.screen = 'replay';
    this.replay = { sim: new Sim(c.lv, info.echoes, c.rec.levels, c.rec.available), echoes: info.echoes, inputs: info.inputs, i: 0, lv: c.lv, end: 70 };
    this.refreshHudVisibility();
  }
  endReplay() {
    if (this.screen !== 'replay') return;
    this.replay = null; this.screen = 'play';
    this.refreshHudVisibility();
    const c = this.ctx!;
    const r = save.cleared[c.id];
    if (c.kind === 'daily') { this.showDailyResult(); return; }
    const info = c.rec.clearInfo!;
    const stars = info.loopsUsed <= c.lv.parLoops ? 3 : info.loopsUsed <= c.lv.parLoops + 1 ? 2 : 1;
    this.showResult(stars, info.loopsUsed, info.ticks, 0, '', c.id % 6 === 0 && !save.sectorClaimed[c.lv.sector]);
    void r;
  }

  // ───────────────────────── chamber map
  openMap() {
    const was = this.screen;
    this.paused = this.screen === 'play';
    const next = this.nextChamberId();
    let html = `<h1>${t('chambers')}</h1><div class="sectors">`;
    for (let s = 1; s <= 4; s++) {
      html += `<div class="sector s${s}"><div class="sname"><b>${t('sector')} ${s}</b>${t(('s' + s) as LocKey)}</div>`;
      for (const c of CHAMBERS.filter(c => c.sector === s)) {
        const r = save.cleared[c.id], un = this.unlocked(c.id);
        html += `<button class="ch ${un ? '' : 'locked'} ${c.id === next && un ? 'next' : ''}" id="ch${c.id}" ${un ? '' : 'disabled'} title="${c.name}">${String(c.id).padStart(2, '0')}<small>${r ? '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars) : un ? '☆☆☆' : '🔒'}</small></button>`;
      }
      html += `</div>`;
    }
    const total = Object.values(save.cleared).reduce((a, r) => a + r.stars, 0);
    html += `</div><div class="row2"><div style="flex:1;font-size:22px;align-self:center;color:#FFD166">★ ${total}/72 &nbsp; <span style="color:#C4B5FD">◆ ${save.shards}</span></div>${Modals.btn({ id: 'mClose', label: t('close'), onClick: () => { } })}</div>`;
    const btns: Record<string, () => void> = { mClose: () => { if (was === 'play') this.resume(); else this.closeModal(); } };
    for (const c of CHAMBERS) btns['ch' + c.id] = () => this.startChamber(c.id);
    Modals.show('map', html, btns, true);
  }

  // ───────────────────────── gadget lab
  openLab() {
    let html = `<h1>${t('lab')}</h1><p style="font-size:18px">${t('fieldIssue')} &nbsp; <b style="color:#C4B5FD">◆ ${save.shards}</b></p><div class="cards">`;
    const btns: Record<string, () => void> = { lClose: () => this.closeModal() };
    for (const gm of GADGETS) {
      const s = save.gadgets[gm.id], lv = s.lv, st = gadgetStats(gm.id, lv), nx = gadgetStats(gm.id, Math.min(MAX_LV, lv + 1));
      const stat = (k: LocKey, a: string, b: string) => `<div class="st">${t(k)}: <b>${a}</b>${s.owned && lv < MAX_LV && a !== b ? ` → <span style="color:#7CFFB2">${b}</span>` : ''}</div>`;
      const stats = gm.id === 'dash' ? stat('st_cd', (st.cooldown / 60).toFixed(1) + 's', (nx.cooldown / 60).toFixed(1) + 's') + stat('st_dist', Math.round(st.dist) + 'px', Math.round(nx.dist) + 'px')
        : gm.id === 'shield' ? stat('st_dur', (st.duration / 60).toFixed(1) + 's', (nx.duration / 60).toFixed(1) + 's') + stat('st_width', Math.round(st.halfWidth * 2) + 'px', Math.round(nx.halfWidth * 2) + 'px')
          : gm.id === 'emp' ? stat('st_radius', Math.round(st.radius) + 'px', Math.round(nx.radius) + 'px') + stat('st_dur', (st.duration / 60).toFixed(1) + 's', (nx.duration / 60).toFixed(1) + 's')
            : stat('st_radius', Math.round(st.radius) + 'px', Math.round(nx.radius) + 'px') + stat('st_cd', (st.cooldown / 60).toFixed(1) + 's', (nx.cooldown / 60).toFixed(1) + 's');
      let action = '';
      if (!s.owned) {
        if (gm.unlock === 'sector1') action = Modals.btn({ id: 'lu_' + gm.id, label: `${t('locked')} · ${t('unlockSector1')}`, disabled: true, onClick: () => { } });
        else { action = Modals.btn({ id: 'lu_' + gm.id, label: t('unlock'), cost: gm.unlockCost, disabled: save.shards < gm.unlockCost, cls: 'primary', onClick: () => { } }); btns['lu_' + gm.id] = () => { if (save.shards >= gm.unlockCost) { save.shards -= gm.unlockCost; s.owned = true; writeSave(true); Audio.vault(); this.openLab(); } }; }
      } else if (lv >= MAX_LV) action = Modals.btn({ id: 'lu_' + gm.id, label: t('maxed'), disabled: true, onClick: () => { } });
      else { const cost = gm.upgradeCost[lv - 1]; action = Modals.btn({ id: 'lu_' + gm.id, label: t('upgrade'), cost, disabled: save.shards < cost, onClick: () => { } }); btns['lu_' + gm.id] = () => { if (save.shards >= cost) { save.shards -= cost; s.lv++; writeSave(true); Audio.vault(); this.openLab(); } }; }
      html += `<div class="card"><div class="gi">${gadgetIcon(gm.id, 64)}</div><div class="nm">${t(('g_' + gm.id) as LocKey)}</div><div class="lv">${s.owned ? `${t('level')} ${lv}/${MAX_LV}` : t('locked')}</div><div class="ds">${t(('gd_' + gm.id) as LocKey)}</div>${stats}${action}</div>`;
    }
    html += `</div><div class="row2">${Modals.btn({ id: 'lClose', label: t('close'), onClick: () => { } })}</div>`;
    Modals.show('lab', html, btns, true);
    $('titleShards').textContent = `◆ ${save.shards}`;
    void gadgetMeta;
  }

  // ───────────────────────── daily vault
  openDaily() {
    const today = dateKey(new Date());
    if (save.daily.date !== today) { save.daily = { ...save.daily, date: today, stage: 0, cleared: false, bestLoops: 0, claimed: false }; writeSave(); }
    const d = save.daily;
    const done = d.cleared;
    Modals.show('daily', `<h1>${t('dailyTitle')}</h1><h2>${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6)}</h2><p>${t('dailyBody')}</p>
      <div class="stats"><div><b>${done ? '✔' : `${d.stage}/3`}</b>${t('stage')}</div><div><b>${d.streak}</b>${t('streak')}</div><div><b>${done ? d.bestLoops : '—'}</b>${t('loopsUsed')}</div><div><b>+60 ◆</b>${t('dailyReward')}</div></div>
      <div class="note" id="dNote" style="color:#8FB8D6">${done ? t('dailyDone') : ''}</div>
      <div class="grid2">${Modals.btn({ id: 'dStart', label: done ? t('replay') : t('start'), cls: 'primary', onClick: () => { } })}${Modals.btn({ id: 'dClose', label: t('close'), onClick: () => { } })}</div>`, {
      dStart: () => {
        const n = document.getElementById('dNote'); if (n) n.textContent = t('generating');
        setTimeout(() => this.startDaily(done ? 1 : Math.min(3, d.stage + 1), 0), 30);
      },
      dClose: () => { if (this.screen === 'play') this.toTitle(); else this.closeModal(); },
    });
  }
  onDailyStageClear(loops: number) {
    const c = this.ctx!;
    c.dailyLoops += loops;
    const d = save.daily;
    if (!d.cleared) { d.stage = Math.max(d.stage, c.id); }
    writeSave(true);
    if (c.id < 3) {
      this.paused = true;
      Modals.show('dstage', `<h1>${t('stage')} ${c.id}/3 ✔</h1><div class="stats"><div><b>${loops}</b>${t('loopsUsed')}</div></div>
        <div class="grid2">${Modals.btn({ id: 'dsReplay', label: t('replay'), onClick: () => { } })}${Modals.btn({ id: 'dsNext', label: `${t('stage')} ${c.id + 1}`, cls: 'primary', onClick: () => { } })}</div>`, {
        dsReplay: () => this.startReplay(),
        dsNext: () => this.startDaily(c.id + 1, c.dailyLoops),
      });
      return;
    }
    const first = !d.cleared;
    if (first) {
      const y = new Date(); y.setDate(y.getDate() - 1);
      d.streak = d.lastCleared === dateKey(y) ? d.streak + 1 : 1;
      d.lastCleared = d.date; d.cleared = true; d.bestLoops = c.dailyLoops;
    } else d.bestLoops = Math.min(d.bestLoops || 99, c.dailyLoops);
    writeSave(true);
    SDK.happytime();
    this.showDailyResult();
  }
  showDailyResult() {
    const c = this.ctx!; const d = save.daily;
    this.paused = true;
    const claim = d.cleared && !d.claimed;
    Modals.show('dresult', `<h1>${t('dailyTitle')} ✔</h1><div class="stats"><div><b>${c.dailyLoops}</b>${t('loopsUsed')}</div><div><b>${d.streak}</b>${t('streak')}</div></div>
      ${claim ? `<div class="reward">+60 ◆<div class="grid2">${Modals.btn({ id: 'drClaim1', label: t('claim1'), onClick: () => { } })}${Modals.btn({ id: 'drClaim2', label: t('claim2'), ad: true, onClick: () => { }, disabled: !SDK.adsAvailable })}</div><div class="note" id="drNote">${SDK.adsAvailable ? '' : t('adUnavailable')}</div></div>` : ''}
      <div class="grid2" id="drRow" ${claim ? 'style="display:none"' : ''}>${Modals.btn({ id: 'drReplay', label: t('replay'), onClick: () => { } })}${Modals.btn({ id: 'drMenu', label: t('menu'), cls: 'primary', onClick: () => { } })}</div>`, {
      drClaim1: () => this.claimDaily(1),
      drClaim2: () => this.rewarded((ok) => { if (ok) this.claimDaily(2); else { const b = document.getElementById('drClaim2') as HTMLButtonElement; if (b) b.disabled = true; const n = document.getElementById('drNote'); if (n) n.textContent = t('adUnavailable'); } }),
      drReplay: () => this.startReplay(),
      drMenu: () => this.toTitle(),
    });
  }
  claimDaily(mult: number) {
    if (save.daily.claimed) return;
    save.daily.claimed = true; save.shards += 60 * mult; writeSave(true);
    Modals.toast(`+${60 * mult} ◆`);
    document.querySelector('.reward')?.remove();
    const row = document.getElementById('drRow'); if (row) row.style.display = '';
  }

  // ───────────────────────── test hooks (?test=1 only reads; the e2e tests drive real input)
  testApi() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    return {
      get game() { return g; }, sdk: SDK, save: () => save, input: Input,
      state: () => ({ screen: g.screen, modal: Modals.open, phase: g.ctx?.rec.phase, loop: g.ctx?.rec.loopIndex, echoes: g.ctx?.rec.echoes.length, t: g.ctx?.rec.sim.t, chamber: g.ctx?.id, kind: g.ctx?.kind, x: g.ctx?.rec.sim.x, y: g.ctx?.rec.sim.y, paused: g.paused, adBusy: g.adBusy, muted: Audio.muted, lang: getLang(), playing: SDK.isPlaying }),
      tile: TILE,
      autopilot: (on: boolean, pause = 20) => { g.autopilot = on ? { loop: -1, sim: null, drv: null, delay: 0, pause } : null; },
      start: (id: number) => g.startChamber(id),
      daily: (stage: number) => g.startDaily(stage),
      next: () => g.nextChamber(),
      /** advance n frames of `dt` seconds through the same stepper the rAF loop uses (manual-clock tests) */
      frames: (n: number, dt = 1 / 60, renderEvery = 1) => { for (let i = 0; i < n; i++) { const a = g.engine.stepper.advance(dt, () => g.tick()); if (i % renderEvery === renderEvery - 1 || i === n - 1) g.render(a, dt); else g.renderNoDraw(dt); } },
    };
  }
}

/** "+0" -> "+n" ticker on result sheets */
function countUp(id: string, n: number, delay: number) {
  const t0 = performance.now() + delay;
  const step = () => {
    const el = document.getElementById(id); if (!el) return;
    const k = Math.max(0, Math.min(1, (performance.now() - t0) / 600));
    el.textContent = '+' + Math.round(n * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function setLoad(p: number) { const el = document.getElementById('lbarFill'); if (el) el.style.width = p + '%'; }

// portrait phones: hint to rotate (the game still letterboxes and plays)
function rotateHint() { const r = document.getElementById('rotate')!; const portrait = innerHeight > innerWidth * 1.1 && matchMedia('(pointer:coarse)').matches; r.classList.toggle('hidden', !portrait); r.textContent = portrait ? t('rotate') : ''; }
addEventListener('resize', rotateHint);

const TIP_IDS = [1, 2, 3, 4, 5, 7, 10, 13, 14, 15, 16, 19, 20];
const game = new Game();
game.boot().then(rotateHint).catch((e) => { console.error(e); document.getElementById('loading')!.textContent = 'Error: ' + e; });
void SECTOR_NAMES;
