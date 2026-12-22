import type { HandleId } from '../config/tuning';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Matches the network protocol's PlayerInput so the sim can later run as host authority. */
export interface PlayerInput {
  sequence: number;
  tick: number;
  moveX: number; // world space, -1..1
  moveZ: number;
  jump: boolean;
  sprint: boolean;
  grip: boolean; // grab/release toggle — true only on the tick the key went down
  stabilise: boolean;
}

export const emptyInput = (): PlayerInput => ({
  sequence: 0,
  tick: 0,
  moveX: 0,
  moveZ: 0,
  jump: false,
  sprint: false,
  grip: false,
  stabilise: false,
});

export type Phase = 'ready' | 'playing' | 'falling' | 'failed' | 'won' | 'paused';

export type GrandmaMood =
  | 'CALM'
  | 'HAPPY'
  | 'CONFUSED'
  | 'SCARED'
  | 'ANNOYED'
  | 'ANGRY'
  | 'PANICKING'
  | 'SLEEPING'
  | 'CELEBRATING';

export type ReleaseReason = 'manual' | 'grip' | 'stretch' | 'alone' | 'restart';

export interface RunStats {
  time: number;
  drops: number;
  checkpoints: number;
  teamwork: number;
  stars: number;
  cookies: number;
  cookiesTotal: number;
  maxRage: number;
  catches: number;
  wigRescues: number;
  teamSize: number;
  distance?: number;
  course?: 'story' | 'endless';
}

export type GameEvents = {
  grab: { playerId: number; handle: HandleId };
  release: { playerId: number; reason: ReleaseReason };
  checkpoint: { index: number };
  impact: { speed: number };
  emergency: { window: number };
  caught: Record<string, never>;
  fall: Record<string, never>;
  failed: { message: string };
  won: RunStats;
  restart: Record<string, never>;
  knockback: { playerId: number };
  dialogue: { text: string; key: string };
  team: { size: number };
  course: { mode: 'story' | 'endless'; seed: number };
  runOver: RunStats;
  wig: { state: 'off' | 'back' | 'rescued' | 'lost' };
  surprise: { kind: string };
  tantrum: Record<string, never>;
  slipperHit: { playerId: number };
  cookie: { count: number; total: number };
};
