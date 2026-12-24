import type { PlayerInput } from '../core/types';
import type { Difficulty } from '../config/difficulty';
import type { DropInfo } from '../sim/DropCause';

/**
 * Wire protocol. JSON for now (easy to debug in DevTools); every message is small and
 * the snapshot rounds its numbers. Switch to binary only after measuring a need.
 *
 * Channels: 'reliable' for lobby/control/events, 'unreliable' for inputs and snapshots.
 */
export const PROTOCOL_VERSION = 3; // 3: drop causes, surprise phase/direction, near misses, milestones

export interface LobbySlot {
  kind: 'human' | 'ai';
  peer: string | null;
  name: string;
  ready: boolean;
}

export type NetMessage =
  // client → host
  | { t: 'HELLO'; v: number; name: string }
  | { t: 'READY'; ready: boolean }
  | { t: 'INPUT'; seq: number; mx: number; mz: number; b: number } // b = bit flags (see packButtons)
  | { t: 'ACT'; act: 'grab' }
  | { t: 'REQ'; req: 'retry' | 'restart' }
  // host → clients
  | { t: 'WELCOME'; v: number; slot: number }
  | { t: 'REJECT'; reason: string }
  | { t: 'LOBBY'; slots: LobbySlot[]; teamSize: number; started: boolean; difficulty: Difficulty; course?: 'story' | 'endless' }
  | { t: 'START'; slots: LobbySlot[]; difficulty: Difficulty; course?: 'story' | 'endless' }
  | { t: 'SNAP'; s: Snapshot }
  | { t: 'EVT'; name: string; p: unknown }
  | { t: 'TOAST'; text: string };

export const packButtons = (i: PlayerInput): number => (i.jump ? 1 : 0) | (i.sprint ? 2 : 0) | (i.stabilise ? 4 : 0);
export const unpackButtons = (b: number) => ({ jump: !!(b & 1), sprint: !!(b & 2), stabilise: !!(b & 4) });

export const encode = (m: NetMessage): string => JSON.stringify(m);
export function decode(data: unknown): NetMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const m = JSON.parse(data) as NetMessage;
    return m && typeof m === 'object' && 't' in m ? m : null;
  } catch {
    return null;
  }
}

/** Compact world state. Arrays keep JSON small; see multiplayer/Snapshot.ts for the layout. */
export interface Snapshot {
  tk: number; // host tick
  rt: number; // host clock (s) — interpolation timeline
  ph: string; // phase
  tm: number; // run timer
  mt: number; // hazard clock (hazards are a pure function of it)
  c: number[]; // chair: px py pz qx qy qz qw vx vy vz
  p: number[][]; // players: px py pz vx vy vz facing handle(-1..3) grip stun ground
  g: number[]; // grandma: slip slipX slipZ emergency emergencyTimer fallen mood lineTimer
  gb?: number[]; // fallen grandma pose (7)
  w: number; // wig on
  wb?: number[]; // flying wig pose (7)
  r: number; // rage
  ti: number; // tilt deg
  dh: number[]; // downhill x z
  ck: number[]; // ids of collected cookies still in the world
  cc: number; // cookies collected this run
  co: number; // course: 0 story, 1 endless
  sd: number; // endless seed (clients generate the same chunks)
  ds: number; // endless distance (m)
  ro: number; // endless run over
  cp: number; // checkpoint index
  dr: number; // drops
  tt: number; // tantrum timer
  su: number; // surprise kind index or -1
  sx?: number[]; // surprise: acting(0/1) direction(-1/1) seconds left
  ld?: DropInfo; // why Grandma was dropped (while she is down, so late joiners see it too)
  cs: number; // chair speed
}
