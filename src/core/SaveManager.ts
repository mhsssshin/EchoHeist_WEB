// Single source of truth for progress: SDK.data key `echo_heist_save_v2`, localStorage fallback
// when the data module is unavailable. v2 (Crew of One) is a new campaign: from a v1 save only the
// shards (plus a goodwill bonus per old clear), language and mute carry over.
import { SDK } from '../sdk/CrazyGamesAdapter';
import { UPGRADE_IDS, type UpgradeId } from '../game/types';
import { MAX_LV } from '../game/data/upgrades';

export const SAVE_KEY = 'echo_heist_save_v2';
export const OLD_SAVE_KEY = 'echo_heist_save_v1';

export interface ChamberRecord { stars: number; bestLoops: number; bestTicks: number }
export interface SaveData {
  v: 2;
  cleared: Record<string, ChamberRecord>;
  shards: number;
  upgrades: Record<UpgradeId, number>;
  daily: { date: string; stage: number; cleared: boolean; bestLoops: number; streak: number; lastCleared: string; claimed: boolean };
  muted: boolean;
  lang: '' | 'en' | 'ko';
  hints: Record<string, boolean>;
  sectorClaimed: Record<string, boolean>;
  clearsSinceAd: number;
  totalLoops: number;
  /** v1 clears converted on migration (shown once) */
  migrated?: number;
}

export function defaultSave(): SaveData {
  return {
    v: 2, cleared: {}, shards: 0,
    upgrades: { power: 0, rate: 0, armor: 0, dash: 0 },
    daily: { date: '', stage: 0, cleared: false, bestLoops: 0, streak: 0, lastCleared: '', claimed: false },
    muted: false, lang: '', hints: {}, sectorClaimed: {}, clearsSinceAd: 0, totalLoops: 0,
  };
}

const num = (x: unknown, d = 0) => (typeof x === 'number' && isFinite(x) && x >= 0 ? x : d);
/** daily date keys are 'YYYYMMDD' strings (DailyGenerator.dateKey); anything else reads as never played */
const str = (x: unknown) => (typeof x === 'string' && /^\d{8}$/.test(x) ? x : '');

/** Accepts partial or corrupt data and returns a valid save without throwing. */
export function sanitize(d: unknown): SaveData {
  const b = defaultSave();
  if (!d || typeof d !== 'object') return b;
  const o = d as Record<string, any>;
  const out: SaveData = { ...b, shards: num(o.shards), muted: !!o.muted, lang: o.lang === 'en' || o.lang === 'ko' ? o.lang : '', clearsSinceAd: num(o.clearsSinceAd), totalLoops: num(o.totalLoops) };
  if (o.cleared && typeof o.cleared === 'object') for (const [k, v] of Object.entries(o.cleared as Record<string, any>)) {
    if (v && typeof v === 'object') out.cleared[k] = { stars: Math.min(3, num(v.stars)), bestLoops: num(v.bestLoops, 99), bestTicks: num(v.bestTicks, 99999) };
  }
  if (o.upgrades && typeof o.upgrades === 'object') for (const g of UPGRADE_IDS) out.upgrades[g] = Math.min(MAX_LV, Math.floor(num(o.upgrades[g])));
  // field by field: a non-string date/lastCleared would make every openDaily() reset the run and the streak
  if (o.daily && typeof o.daily === 'object') out.daily = {
    date: str(o.daily.date), stage: num(o.daily.stage), cleared: o.daily.cleared === true, bestLoops: num(o.daily.bestLoops),
    streak: num(o.daily.streak), lastCleared: str(o.daily.lastCleared), claimed: o.daily.claimed === true,
  };
  if (o.hints && typeof o.hints === 'object') out.hints = { ...o.hints };
  if (o.sectorClaimed && typeof o.sectorClaimed === 'object') out.sectorClaimed = { ...o.sectorClaimed };
  return out;
}

export let save: SaveData = defaultSave();

export function loadSave(): SaveData {
  const raw = SDK.getItem(SAVE_KEY);
  if (raw) { try { save = sanitize(JSON.parse(raw)); } catch (e) { console.warn('bad save, reset', e); save = defaultSave(); } }
  else { save = defaultSave(); migrateV1(); }
  return save;
}

/** Writes immediately: SDK.data.setItem / localStorage are cheap and the save is tiny (< 2 KB). */
export function writeSave(_now = false) {
  try { SDK.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { console.warn('save failed', e); }
}

/** First launch of v2 on a device that played v1: keep shards (+10 per old clear), lang, mute. */
function migrateV1() {
  const raw = SDK.getItem(OLD_SAVE_KEY);
  if (!raw) return;
  try {
    const o = JSON.parse(raw) as Record<string, any>;
    const clears = o.cleared && typeof o.cleared === 'object' ? Object.keys(o.cleared).length : 0;
    save.shards = num(o.shards) + clears * 10;
    save.muted = !!o.muted;
    if (o.lang === 'en' || o.lang === 'ko') save.lang = o.lang;
    save.migrated = clears;
    writeSave();
  } catch { /* ignore a corrupt v1 save */ }
}
