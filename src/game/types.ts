// Shared types for the deterministic time-loop arena simulation (v2 "Crew of One").
//
// Core idea kept from v1: every loop you play is recorded and replays beside you as an Echo.
// Everything else is new: each vault has a Vault Core that must be destroyed inside ONE loop,
// which no single run can do alone, so the crew is built loop by loop out of your own echoes.

export const TILE = 64;
export const COLS = 20;
export const ROWS = 11;
export const ARENA_W = COLS * TILE; // 1280
export const ARENA_H = ROWS * TILE; // 704
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
export const LOOP_TICKS = 600; // 10.0 s
export const BODY_R = 15; // agent radius (px)
export const SPEED = 3.7; // px per tick (222 px/s)

/** One recorded tick of a loop. Echoes replay position + dash; aiming and firing are re-simulated. */
export interface TickSample {
  x: number;
  y: number;
  angle: number; // facing (movement direction), render only
  dash: boolean; // dashing this tick (invulnerable)
}

/** A finished loop that now replays as an Echo. */
export interface Recording {
  samples: TickSample[];
  /** why the loop ended: time ran out, the agent went down, or the player rewound early */
  end: 'time' | 'down' | 'rewind';
  /** upgrade snapshot used by this echo (damage, fire rate, armor) */
  levels: UpgradeLevels;
}

/** What the live player does on one tick. Sampled once per fixed tick, never per frame. */
export interface InputFrame {
  mx: number;
  my: number;
  dash: boolean;
}

export type UpgradeId = 'power' | 'rate' | 'armor' | 'dash';
export const UPGRADE_IDS: UpgradeId[] = ['power', 'rate', 'armor', 'dash'];
export type UpgradeLevels = Record<UpgradeId, number>;

export interface Pt { x: number; y: number }

export type EnemyKind = 'drone' | 'turret' | 'guard' | 'factory' | 'bomber' | 'sentry' | 'pylon';

export type SimEvent =
  | { k: 'shot'; x: number; y: number; a: number; who: number }
  | { k: 'hit'; x: number; y: number; dmg: number; core: boolean }
  | { k: 'block'; x: number; y: number }
  | { k: 'kill'; x: number; y: number; kind: EnemyKind }
  | { k: 'hurt'; x: number; y: number; who: number }
  | { k: 'down'; x: number; y: number; who: number }
  | { k: 'dash'; x: number; y: number; who: number }
  | { k: 'eshot'; x: number; y: number }
  | { k: 'boom'; x: number; y: number; r: number }
  | { k: 'spawn'; x: number; y: number; kind: EnemyKind }
  | { k: 'unshield'; x: number; y: number }
  | { k: 'coreFire'; x: number; y: number }
  | { k: 'clear'; x: number; y: number };

/** Echo tints, in crew order. None may read as an enemy (within 35° of the red/orange foe hues) or as the player (within 30° of cyan):
 *  tests/run_sim_tests.mjs checks the hue gaps. */
export const ECHO_COLORS = ['#3B82F6', '#FACC15', '#22C55E', '#A855F7', '#E2E8F0', '#84CC16', '#F0ABFC', '#6366F1'];
export const PLAYER_COLOR = '#00F5FF';
