// Shared types for the deterministic time-loop simulation (PRD §7).

export const TILE = 64;
export const COLS = 20;
export const ROWS = 11;
export const ARENA_W = COLS * TILE; // 1280
export const ARENA_H = ROWS * TILE; // 704
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
export const LOOP_TICKS = 480; // 8.0 s
export const RELAY_TICKS = 660; // 11.0 s with a Chrono Relay
export const BODY_R = 16; // hazard radius (px)
export const BODY_HALF = 15; // collision half-size (px)
export const SPEED = 4; // px per tick (240 px/s)

export type GadgetId = 'dash' | 'shield' | 'emp' | 'lure';
export const GADGET_IDS: GadgetId[] = ['dash', 'shield', 'emp', 'lure'];

/** One recorded tick of a loop (PRD §7.1). */
export interface TickSample {
  x: number;
  y: number;
  angle: number;
  gadgetActive: boolean;
  gadgetTrigger: boolean;
  gadgetType: GadgetId;
}

/** A finished loop that now replays as an Echo. */
export interface Recording {
  samples: TickSample[];
  /** shield ticks still running when the loop ended early: the echo keeps holding it */
  tailShield: number;
  /** gadget level snapshot (stats of the echo's shield width etc.) */
  levels: GadgetLevels;
}

/** What the live player does on one tick. Sampled once per fixed tick, never per frame. */
export interface InputFrame {
  mx: number;
  my: number;
  gadget: boolean;
  select?: GadgetId | null;
}

export type GadgetLevels = Record<GadgetId, number>;

export interface Pt { x: number; y: number }

/** PRD §7.2 schema (+ fields for the remaining mechanics). Tile units unless noted. */
export interface ChamberDef {
  id: number;
  sector: 1 | 2 | 3 | 4 | 0; // 0 = daily vault
  name: string;
  maxLoops: number;
  parLoops: number;
  gridSize: { cols: 20; rows: 11 };
  walls: [number, number, number, number][];
  spawn: Pt;
  vault: Pt;
  exit: Pt;
  pads: { id: string; x: number; y: number; targets: string[] }[];
  doors: { id: string; x: number; y: number; orientation: 'H' | 'V'; mode: 'any' | 'all'; invert: boolean }[];
  lasers: { x: number; y: number; angleDeg: number; cycleSec?: number; phase?: number }[];
  drones: { waypoints: Pt[]; speed: number; fovDeg: number; range?: number; faceDeg?: number; sweepDeg?: number }[];
  terminals: { x: number; y: number; group: string; targets: string[] }[];
  pits: Pt[];
  bridges: Pt[];
  switches: Pt[];
  relays: Pt[];
  emitters: Pt[];
  gadgets: GadgetId[]; // field-issued gadgets (the solution needs at most these)
  hintPath: Pt[];
  labels?: { x: number; y: number; key: string; loop: number }[];
}

export type SimEvent =
  | { k: 'pad'; on: boolean; x: number; y: number }
  | { k: 'door'; open: boolean; x: number; y: number }
  | { k: 'gadget'; g: GadgetId; x: number; y: number; who: number; r?: number }
  | { k: 'vault'; x: number; y: number }
  | { k: 'relay'; x: number; y: number }
  | { k: 'term'; x: number; y: number }
  | { k: 'bridge'; on: boolean }
  | { k: 'dead'; cause: 'laser' | 'drone' | 'fall'; x: number; y: number }
  | { k: 'clear'; x: number; y: number }
  | { k: 'spot'; x: number; y: number };

export const ECHO_COLORS = ['#3B82F6', '#F43F5E', '#F59E0B', '#10B981', '#A855F7', '#EC4899'];
export const PLAYER_COLOR = '#00F5FF';
