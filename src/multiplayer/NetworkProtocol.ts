import type { PlayerInput } from '../core/types';
import { isDifficulty, type Difficulty } from '../config/difficulty';
import type { DropInfo } from '../sim/DropCause';

/**
 * Wire protocol. JSON for now (easy to debug in DevTools); every message is small and
 * the snapshot rounds its numbers. Switch to binary only after measuring a need.
 *
 * Channels: 'reliable' for lobby/control/events, 'unreliable' for inputs and snapshots.
 */
export const PROTOCOL_VERSION = 8; // 8: more roads in Endless (every route is another one). 7: seesaws, trampolines and moving bridges in Endless (other route, their state in the snapshot, the `platform` event); 6: the toy truck and the balls of Endless run at another pace on Easy and Normal; 5: Endless machines (the same seed now builds a different route from chunk 5 on); 4: snapshots and inputs on their own unreliable channel over PeerJS; 3: drop causes, surprise phase/direction, near misses, milestones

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
/** Longest message worth reading (characters). A snapshot is under 1,500. */
const MAX_MESSAGE = 16_384;

/** Reads one message from the network. Anything that isn't exactly a message of this game is null, never an error. */
export function decode(data: unknown): NetMessage | null {
  if (typeof data !== 'string' || data.length > MAX_MESSAGE) return null;
  try {
    const m = JSON.parse(data) as unknown;
    return isMessage(m) ? m : null;
  } catch {
    return null;
  }
}

// ── what a well-formed message looks like ──
// The other end is another player's browser: it may be an old version, a half-broken connection or somebody
// having a go. Physics and rendering must only ever be handed finite numbers in lists of the right length.

type Bag = Record<string, unknown>;
const bag = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo = -1e7, hi = 1e7): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && num(v, lo, hi);
const text = (v: unknown, max = 200) => typeof v === 'string' && v.length <= max;
const list = (v: unknown, length: number) => Array.isArray(v) && v.length === length && v.every((x) => num(x));
const course = (v: unknown) => v === undefined || v === 'story' || v === 'endless';
const slots = (v: unknown) =>
  Array.isArray(v) && v.length >= 1 && v.length <= 4 &&
  v.every((s) => bag(s) && (s.kind === 'human' || s.kind === 'ai') && (s.peer === null || text(s.peer)) && text(s.name, 60) && typeof s.ready === 'boolean');
const PHASES = ['ready', 'playing', 'paused', 'falling', 'failed', 'won'];

function isSnapshot(s: unknown): boolean {
  return (
    bag(s) &&
    [s.tk, s.rt, s.tm, s.mt, s.r, s.ti, s.tt, s.cs].every((v) => num(v)) &&
    [s.sd, s.ds, s.cc, s.dr].every((v) => int(v, 0, 2 ** 31)) &&
    [s.w, s.co, s.ro].every((v) => v === 0 || v === 1) &&
    int(s.cp, -1, 1e6) && int(s.su, -1, 20) &&
    PHASES.includes(s.ph as string) &&
    list(s.c, 10) && list(s.g, 8) && list(s.dh, 2) &&
    Array.isArray(s.p) && s.p.length >= 1 && s.p.length <= 4 && s.p.every((p: unknown) => list(p, 11) && int((p as number[])[7], -1, 3)) &&
    Array.isArray(s.ck) && s.ck.length <= 400 && s.ck.every((k: unknown) => num(k)) &&
    (s.gb === undefined || list(s.gb, 7)) && (s.wb === undefined || list(s.wb, 7)) && (s.sx === undefined || list(s.sx, 3)) &&
    (s.pl === undefined || (Array.isArray(s.pl) && s.pl.length <= 48 && s.pl.length % 4 === 0 && s.pl.every((v: unknown) => num(v)))) && (s.fl === undefined || num(s.fl, 0, 10)) &&
    (s.ld === undefined || isDrop(s.ld))
  );
}
const isDrop = (d: unknown) => bag(d) && text(d.cause, 40) && typeof d.missedCatch === 'boolean' && num(d.tilt) && (d.what === undefined || text(d.what, 40)) && (d.playerId === undefined || int(d.playerId, 0, 3));

/** Events whose contents are saved, spoken or measured, not just reacted to. */
const isStats = (p: Bag) =>
  Object.values(p).every((v) => typeof v !== 'number' || num(v)) && num(p.time, 0) && int(p.drops, 0, 1e6) && num(p.distance ?? 0, 0) && num(p.cookies ?? 0, 0);
const EVENT_NEEDS: Record<string, (p: Bag) => boolean> = {
  won: isStats,
  runOver: isStats,
  fall: isDrop,
  failed: (p) => text(p.message, 300) && isDrop(p.drop),
  dialogue: (p) => text(p.text, 300) && text(p.key, 60),
  milestone: (p) => num(p.distance, 0),
  impact: (p) => num(p.speed, 0),
  emergency: (p) => num(p.window, 0),
  platform: (p) => text(p.what, 20) && text(p.name, 60) && (p.playerId === undefined || int(p.playerId, 0, 3)) && (p.up === undefined || num(p.up, 0, 50)),
  cookie: (p) => num(p.count, 0) && num(p.total, 0),
};

function isMessage(m: unknown): m is NetMessage {
  if (!bag(m)) return false;
  switch (m.t) {
    case 'HELLO': return num(m.v); // an older game may send more or less than this, and has to be told so
    case 'READY': return typeof m.ready === 'boolean';
    case 'INPUT': return int(m.seq, 0, 1e7) && num(m.mx, -1.5, 1.5) && num(m.mz, -1.5, 1.5) && int(m.b, 0, 255);
    case 'ACT': return m.act === 'grab';
    case 'REQ': return m.req === 'retry' || m.req === 'restart';
    case 'WELCOME': return num(m.v) && int(m.slot, 0, 3);
    case 'REJECT': return text(m.reason);
    case 'LOBBY': return slots(m.slots) && int(m.teamSize, 1, 4) && isDifficulty(m.difficulty) && course(m.course);
    case 'START': return slots(m.slots) && isDifficulty(m.difficulty) && course(m.course);
    case 'SNAP': return isSnapshot(m.s);
    case 'EVT': return text(m.name, 40) && (m.p === undefined || m.p === null || bag(m.p)) && (EVENT_NEEDS[m.name as string]?.(bag(m.p) ? m.p : {}) ?? true);
    case 'TOAST': return text(m.text);
    default: return false;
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
  p: number[][]; // players: px py pz vx vy vz facing handle(-1..3) grip legs(0 fine, 1 knocked over, 2 stumbling) ground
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
  pl?: number[]; // seesaws, trampolines and bridges near the chair, four numbers each: id, place or angle, phase, seconds in it
  fl?: number; // the team is in the air after a trampoline: s so far
}
