import { SHIPPED_IMPACT, type Impact } from '../config/impact';

/**
 * Development only: three strengths of the same course, to compare. They change how hard machines hit, never where they
 * stand or when they move. Public builds do not contain this file (tests/e2e/machines.py checks).
 *
 *   current    A: as it was on 28 December 2026 before the entertainment pass, to the last number
 *   enhanced   B: what the game ships with now (TUNING.impact)
 *   chaos      C: experimental. Not for players unless the project's owner says so
 */
const current: Impact = {
  flair: 0,
  scale: { easy: 1, normal: 1, hard: 1 },
  crew: 0,
  edge: { full: 998, none: 999 },
  regroup: false,
  mercy: { seconds: 0, share: 1, clock: 1 },
  hammer: {
    closing: 0,
    light: { speed: 2.8, gripLoss: 0.2, stumble: 0, jolt: 0, slide: 0 },
    medium: { from: 0, speed: 2.8, gripLoss: 0.2, stumble: 0, jolt: 0, slide: 0 },
    direct: { from: 0.55, speed: 5, up: 3, stun: 0.55, gripLoss: 0.5, stumble: 0, jolt: 0, slide: 0 },
    again: 0.8,
    foam: { stiffness: 6500, maxForce: 950 },
    chest: 0.6,
    chairSlip: 0.42,
  },
  belt: { dip: 210, lurch: 0, lurchSteady: 1, tear: 0, digIn: 1, tearSteady: 1 },
  water: { push: 16, pushMax: 3.4, gripDrain: 1.1, brace: 0.42, braceChair: (1 + 0.42) / 2, braceTogether: false, chairForce: 820, chairHeight: 0.75, slip: 1.1, stumble: 0 },
};

const chaos: Impact = {
  flair: 1.6,
  scale: { easy: 0.8, normal: 1, hard: 1.15 },
  crew: 1.1,
  edge: { full: 26, none: 50 },
  regroup: true,
  mercy: { seconds: 1.2, share: 0.5, clock: 0.35 },
  hammer: {
    closing: 0.5,
    light: { speed: 2.4, gripLoss: 0.12, stumble: 0.35, jolt: 4, slide: 0.15 },
    medium: { from: 0.2, speed: 5, gripLoss: 0.3, stumble: 0.8, jolt: 9, slide: 0.7 },
    direct: { from: 0.5, speed: 8.6, up: 5.4, stun: 0.85, gripLoss: 0.5, stumble: 0.9, jolt: 14, slide: 0.8 },
    again: 2.4,
    foam: { stiffness: 7500, maxForce: 2200 },
    chest: 0.7,
    chairSlip: 0.7,
  },
  belt: { dip: 520, lurch: 135, lurchSteady: 0.45, tear: 0.75, digIn: 0.35, tearSteady: 0.45 },
  water: { push: 30, pushMax: 5.4, gripDrain: 1.4, brace: 0.42, braceChair: 0.4, braceTogether: true, chairForce: 2100, chairHeight: 0.8, slip: 2.3, stumble: 0.8 },
};

export const PRESETS = { current, enhanced: SHIPPED_IMPACT, chaos } as const;
export type PresetName = keyof typeof PRESETS;
export const PRESET_NAMES: Record<PresetName, string> = { current: 'A  Current', enhanced: 'B  Enhanced', chaos: 'C  High chaos' };
