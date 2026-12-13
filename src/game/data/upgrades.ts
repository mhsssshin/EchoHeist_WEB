// Upgrade Lab (Cipher Shards). Every stat is in ticks / integer-friendly units so the
// simulation stays deterministic. Vaults are balanced at Lv.0; upgrades make them easier.
import type { UpgradeId, UpgradeLevels } from '../types';

export const MAX_LV = 4;

export interface AgentStats { dmg: number; interval: number; maxHp: number; dashCd: number }

export function agentStats(l: UpgradeLevels): AgentStats {
  const lv = (k: UpgradeId) => Math.max(0, Math.min(MAX_LV, l[k] | 0));
  return {
    dmg: 1 + 0.1 * lv('power'), // up to +40%
    interval: 9 - Math.floor(lv('rate') / 2), // ticks between shots: 6.7/s -> 8.6/s
    maxHp: 3 + Math.floor((lv('armor') + 1) / 2), // 3,4,4,5,5
    dashCd: 110 - 15 * lv('dash'), // 1.8 s -> 0.8 s
  };
}

export interface UpgradeMeta { id: UpgradeId; color: string; cost: number[] }
export const UPGRADES: UpgradeMeta[] = [
  { id: 'power', color: '#FF4D6D', cost: [60, 120, 200, 300] },
  { id: 'rate', color: '#FFD166', cost: [60, 120, 200, 300] },
  { id: 'armor', color: '#7CFFB2', cost: [70, 140, 220, 320] },
  { id: 'dash', color: '#00F5FF', cost: [50, 100, 160, 240] },
];

export const BASE_LEVELS: UpgradeLevels = { power: 0, rate: 0, armor: 0, dash: 0 };
export const MAXED_LEVELS: UpgradeLevels = { power: 4, rate: 4, armor: 4, dash: 4 };
