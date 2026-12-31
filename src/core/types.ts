import type { HandleId } from '../config/tuning';
import type { Disturbance, DropInfo } from '../sim/DropCause';
import type { TutorialStep } from '../sim/Tutorial';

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
  /** `why` = what slid her there (a hint for the players while they save her) */
  emergency: { window: number; why?: Disturbance };
  caught: { timeLeft: number; lastSecond: boolean; practice?: boolean };
  fall: DropInfo;
  failed: { message: string; drop: DropInfo };
  /** a foam hammer touched somebody without knocking them over; `hard` = shoved, not just brushed */
  bonk: { playerId: number; hard?: boolean };
  /** a foam hammer ran into Grandma's chair */
  walloped: Record<string, never>;
  /** an Endless toy (its name) hit somebody or the chair and leaps over them; `power` 0.2 a brush … 1 full on */
  toy: { name: string; power: number };
  /** seesaws, trampolines, moving bridges and the pond: what just happened to one */
  platform: { what: 'tip' | 'charge' | 'launch' | 'land' | 'bell' | 'depart' | 'arrive' | 'splash' | 'back'; name: string; playerId?: number; up?: number };
  /** a water jet has just caught somebody (-1 = Grandma) */
  soaked: { playerId: number };
  /** a vehicle or a foam hammer just missed the team */
  nearMiss: { what: string };
  /** Endless: a round distance was passed */
  milestone: { distance: number };
  tutorial: { step: TutorialStep | 'skipped' };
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
