// Single source of truth for progress (PRD §8.4): SDK.data key `echo_heist_save_v1`,
// localStorage fallback when the data module is unavailable (local mode, Basic Launch).
import { SDK } from '../sdk/CrazyGamesAdapter';
import type { GadgetId } from '../game/types';

export const SAVE_KEY = 'echo_heist_save_v1';

export interface ChamberRecord { stars: number; bestLoops: number; bestTicks: number }
export interface SaveData {
  v: 1;
  cleared: Record<string, ChamberRecord>;
  shards: number;
  gadgets: Record<GadgetId, { owned: boolean; lv: number }>;
  daily: { date: string; stage: number; cleared: boolean; bestLoops: number; streak: number; lastCleared: string; claimed: boolean };
  muted: boolean;
  lang: '' | 'en' | 'ko';
  hints: Record<string, boolean>;
  sectorClaimed: Record<string, boolean>;
  clearsSinceAd: number;
  totalLoops: number;
}

export function defaultSave(): SaveData {
  return {
    v: 1, cleared: {}, shards: 0,
    gadgets: { dash: { owned: true, lv: 1 }, shield: { owned: false, lv: 1 }, emp: { owned: false, lv: 1 }, lure: { owned: false, lv: 1 } },
    daily: { date: '', stage: 0, cleared: false, bestLoops: 0, streak: 0, lastCleared: '', claimed: false },
    muted: false, lang: '', hints: {}, sectorClaimed: {}, clearsSinceAd: 0, totalLoops: 0,
  };
}

const num = (x: unknown, d = 0) => (typeof x === 'number' && isFinite(x) && x >= 0 ? x : d);

/** Accepts partial or corrupt data and returns a valid save without throwing. */
export function sanitize(d: unknown): SaveData {
  const b = defaultSave();
  if (!d || typeof d !== 'object') return b;
  const o = d as Record<string, any>;
  const out: SaveData = { ...b, shards: num(o.shards), muted: !!o.muted, lang: o.lang === 'en' || o.lang === 'ko' ? o.lang : '', clearsSinceAd: num(o.clearsSinceAd), totalLoops: num(o.totalLoops) };
  if (o.cleared && typeof o.cleared === 'object') for (const [k, v] of Object.entries(o.cleared as Record<string, any>)) {
    if (v && typeof v === 'object') out.cleared[k] = { stars: Math.min(3, num(v.stars)), bestLoops: num(v.bestLoops, 99), bestTicks: num(v.bestTicks, 99999) };
  }
  if (o.gadgets && typeof o.gadgets === 'object') for (const g of ['dash', 'shield', 'emp', 'lure'] as GadgetId[]) {
    const v = o.gadgets[g];
    if (v && typeof v === 'object') out.gadgets[g] = { owned: g === 'dash' ? true : !!v.owned, lv: Math.max(1, Math.min(4, num(v.lv, 1))) };
  }
  if (o.daily && typeof o.daily === 'object') out.daily = { ...b.daily, ...o.daily, stage: num(o.daily.stage), streak: num(o.daily.streak), bestLoops: num(o.daily.bestLoops) };
  if (o.hints && typeof o.hints === 'object') out.hints = { ...o.hints };
  if (o.sectorClaimed && typeof o.sectorClaimed === 'object') out.sectorClaimed = { ...o.sectorClaimed };
  return out;
}

export let save: SaveData = defaultSave();

export function loadSave(): SaveData {
  const raw = SDK.getItem(SAVE_KEY);
  if (raw) { try { save = sanitize(JSON.parse(raw)); } catch (e) { console.warn('bad save, reset', e); save = defaultSave(); } }
  else save = defaultSave();
  return save;
}

let pending = 0;
/** Debounced write (SDK.data writes are cheap, but bursts on result screens are pointless). */
export function writeSave(now = false) {
  const doWrite = () => { pending = 0; try { SDK.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { console.warn('save failed', e); } };
  if (now) { if (pending) clearTimeout(pending); doWrite(); return; }
  if (pending) return;
  pending = window.setTimeout(doWrite, 150);
}
