// CrazyGames HTML5 SDK v3 wrapper (PRD §5, §8).
// Modes:
//  - 'crazygames' / 'local': the real SDK (script tag at the top of index.html).
//  - 'disabled' (foreign domain, Basic Launch) or SDK blocked/missing -> local stub that never shows ads
//    but always answers adError, so no button or flow can hang.
//  - ?nosdk=1 forces the stub (dev / headless tests). Stub QA flags: ?adfail=1 (every ad errors),
//    ?adblock=1 (hasAdblock -> true), ?adfast=1 (short fake ads), ?sdklog=1 (console log).
export type AdType = 'midgame' | 'rewarded';
export interface AdCallbacks { adStarted?: () => void; adFinished?: () => void; adError?: (e: { code: string; message?: string }) => void }

const qs = new URLSearchParams(location.search);
const FORCE_STUB = qs.has('nosdk');

interface SdkLike {
  environment: string;
  init(): Promise<void>;
  game: {
    settings?: { muteAudio?: boolean };
    addSettingsChangeListener?(fn: (s: { muteAudio?: boolean }) => void): void;
    gameplayStart(): void; gameplayStop(): void; loadingStart(): void; loadingStop(): void; happytime(): void;
  };
  ad: { requestAd(type: AdType, cb: AdCallbacks): void; hasAdblock(): Promise<boolean> };
  data?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  user?: { systemInfo?: { locale?: string; device?: { type?: string } } };
}

function makeStub(env: string): SdkLike {
  const log = (...a: unknown[]) => { if (qs.has('sdklog')) console.log('[sdk-stub]', ...a); };
  const adsWork = env === 'stub' && !qs.has('noads');
  return {
    environment: env,
    async init() { },
    game: {
      settings: { muteAudio: qs.get('muteAudio') === 'true' },
      gameplayStart() { log('gameplayStart'); }, gameplayStop() { log('gameplayStop'); },
      loadingStart() { log('loadingStart'); }, loadingStop() { log('loadingStop'); },
      happytime() { log('happytime'); },
    },
    ad: {
      requestAd(type: AdType, cb: AdCallbacks) {
        log('requestAd', type);
        if (!adsWork) { setTimeout(() => cb.adError?.({ code: 'other', message: 'Ads disabled' }), 120); return; }
        if (qs.has('adfail')) { setTimeout(() => cb.adError?.({ code: 'unfilled', message: 'No ad available' }), 250); return; }
        if (qs.has('adblock')) { setTimeout(() => cb.adError?.({ code: 'adblock', message: 'Adblock' }), 150); return; }
        const el = document.createElement('div');
        el.id = 'stub-ad';
        el.textContent = `AD (${type}) — local stub`;
        el.style.cssText = 'position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;background:#000c;color:#fff;font:24px sans-serif';
        setTimeout(() => { document.body.appendChild(el); cb.adStarted?.(); }, 200);
        setTimeout(() => { el.remove(); cb.adFinished?.(); }, qs.has('adfast') ? 400 : 1400);
      },
      async hasAdblock() { return qs.has('adblock'); },
    },
    user: { systemInfo: { locale: navigator.language, device: { type: matchMedia('(pointer:coarse)').matches ? 'mobile' : 'desktop' } } },
  };
}

class CrazyGamesAdapter {
  private sdk: SdkLike = makeStub('stub');
  real = false;
  adblock = false;
  private playing = false;
  private adBusy = false;
  muteListeners: ((m: boolean) => void)[] = [];
  /** call log, read by the QA tests (window.__eh.sdk.calls) */
  calls: string[] = [];

  async init() {
    const w = window as unknown as { CrazyGames?: { SDK?: SdkLike } };
    const real = w.CrazyGames?.SDK;
    if (!FORCE_STUB && real) {
      try {
        // On foreign domains init() resolves to 'disabled' after a few seconds; never wait forever.
        await Promise.race([real.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('sdk timeout')), 9000))]);
        if (real.environment === 'crazygames' || real.environment === 'local') { this.sdk = real; this.real = true; }
        else this.sdk = makeStub('disabled');
      } catch (e) { console.warn('CrazyGames SDK unavailable, local mode', e); }
    }
    this.calls.push('init:' + this.sdk.environment);
    try { this.sdk.game.addSettingsChangeListener?.((s) => this.muteListeners.forEach(f => f(!!s.muteAudio))); } catch { /* */ }
    try { this.adblock = await this.sdk.ad.hasAdblock(); } catch { this.adblock = false; }
  }
  get env() { return this.sdk.environment; }
  /** Rewarded/midgame ads can be offered at all (not Basic Launch, no adblock). */
  get adsAvailable() { return this.env !== 'disabled' && !this.adblock; }
  get adBusyNow() { return this.adBusy; }
  get muteAudio(): boolean { try { return !!this.sdk.game.settings?.muteAudio; } catch { return false; } }
  get locale(): string { try { return this.sdk.user?.systemInfo?.locale || navigator.language || 'en'; } catch { return 'en'; } }
  get isMobile(): boolean { try { return (this.sdk.user?.systemInfo?.device?.type || '') === 'mobile' || matchMedia('(pointer:coarse)').matches; } catch { return false; } }

  loadingStart() { this.calls.push('loadingStart'); try { this.sdk.game.loadingStart(); } catch { /* */ } }
  loadingStop() { this.calls.push('loadingStop'); try { this.sdk.game.loadingStop(); } catch { /* */ } }
  happytime() { this.calls.push('happytime'); try { this.sdk.game.happytime(); } catch { /* */ } }
  /** Idempotent: only notifies the SDK on change. */
  setPlaying(on: boolean) {
    if (on === this.playing) return;
    this.playing = on;
    this.calls.push(on ? 'gameplayStart' : 'gameplayStop');
    try { on ? this.sdk.game.gameplayStart() : this.sdk.game.gameplayStop(); } catch { /* */ }
  }
  get isPlaying() { return this.playing; }

  /**
   * Requests an ad. `done(ok)` is called exactly once: ok=true only when a rewarded ad finished.
   * The caller shows the input-blocking spinner from the moment of the request (PRD §8.3).
   */
  requestAd(type: AdType, hooks: { onStart?: () => void; done: (ok: boolean, code?: string) => void }) {
    if (this.adBusy) { hooks.done(false, 'busy'); return; }
    this.adBusy = true;
    this.calls.push('requestAd:' + type);
    let finished = false;
    const end = (ok: boolean, code?: string) => { if (finished) return; finished = true; this.adBusy = false; hooks.done(ok, code); };
    // hard timeout so a silent SDK can never lock the game
    const guard = setTimeout(() => { this.calls.push('adTimeout'); end(false, 'timeout'); }, 60000);
    const cb: AdCallbacks = {
      adStarted: () => { this.calls.push('adStarted'); hooks.onStart?.(); },
      adFinished: () => { this.calls.push('adFinished'); clearTimeout(guard); end(true); },
      adError: (e) => { this.calls.push('adError:' + (e?.code || '?')); clearTimeout(guard); end(false, e?.code || 'other'); },
    };
    try { this.sdk.ad.requestAd(type, cb); }
    catch (e) { setTimeout(() => cb.adError?.({ code: 'other', message: String(e) }), 0); }
  }

  // --- SDK.data (cloud save for CrazyGames accounts), localStorage fallback
  getItem(k: string): string | null {
    try { if (this.real && this.sdk.data) { this.calls.push('data.getItem'); return this.sdk.data.getItem(k); } } catch (e) { console.warn('data.getItem', e); }
    try { return localStorage.getItem(k); } catch { return null; }
  }
  setItem(k: string, v: string) {
    try { if (this.real && this.sdk.data) { this.sdk.data.setItem(k, v); return; } } catch (e) { console.warn('data.setItem', e); }
    try { localStorage.setItem(k, v); } catch { /* private mode */ }
  }
}

export const SDK = new CrazyGamesAdapter();
