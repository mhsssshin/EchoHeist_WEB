// Gadget stats and the upgrade table (PRD §3.2). Every stat is in ticks / px so the
// simulation stays integer-timed and deterministic.
import type { GadgetId, GadgetLevels } from '../types';

export const MAX_LV = 4;
const f = (lv: number) => (Math.max(1, Math.min(MAX_LV, lv)) - 1) / (MAX_LV - 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface GadgetStats {
  cooldown: number; // ticks from trigger until usable again
  duration: number; // active ticks (dash travel, shield up, stun, lure)
  dist: number; // dash distance (px)
  halfWidth: number; // shield half width (px)
  radius: number; // emp / lure radius (px)
}

export function gadgetStats(id: GadgetId, lv: number): GadgetStats {
  const t = f(lv);
  switch (id) {
    case 'dash': return { cooldown: Math.round(lerp(180, 108, t)), duration: 9, dist: lerp(150, 195, t), halfWidth: 0, radius: 0 };
    case 'shield': { const d = Math.round(lerp(150, 270, t)); return { cooldown: d + 90, duration: d, dist: 0, halfWidth: lerp(30, 42, t), radius: 0 }; }
    case 'emp': return { cooldown: 600, duration: Math.round(lerp(210, 300, t)), dist: 0, halfWidth: 0, radius: lerp(140, 210, t) };
    case 'lure': return { cooldown: Math.round(lerp(420, 240, t)), duration: 240, dist: 0, halfWidth: 0, radius: lerp(220, 330, t) };
  }
}

export interface GadgetMeta { id: GadgetId; color: string; unlockCost: number; unlock: 'base' | 'sector1' | 'shards'; upgradeCost: number[] }
export const GADGETS: GadgetMeta[] = [
  { id: 'dash', color: '#00F5FF', unlockCost: 0, unlock: 'base', upgradeCost: [150, 300, 500] },
  { id: 'shield', color: '#A78BFA', unlockCost: 0, unlock: 'sector1', upgradeCost: [150, 300, 500] },
  { id: 'emp', color: '#FACC15', unlockCost: 250, unlock: 'shards', upgradeCost: [200, 350, 550] },
  { id: 'lure', color: '#34D399', unlockCost: 600, unlock: 'shards', upgradeCost: [200, 350, 550] },
];
export const gadgetMeta = (id: GadgetId) => GADGETS.find(g => g.id === id)!;

export const BASE_LEVELS: GadgetLevels = { dash: 1, shield: 1, emp: 1, lure: 1 };
