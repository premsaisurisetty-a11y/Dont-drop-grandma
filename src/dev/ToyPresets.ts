import { SHIPPED_TOYS, type Toys } from '../config/toys';

/**
 * Development only: the toy truck and the beach balls as they were, and in two steps to what the game ships with.
 * Public builds do not contain this file (tests/e2e/machines.py checks).
 *
 *   original   moving walls: unlimited force, the same speed on every difficulty, no marks on the ground
 *   limited    the new collisions only, everything else as it was
 *   final      what the game ships with (TUNING.toys): also the paces, the marks on the ground and bots that step back
 */
const same = { easy: 1, normal: 1, hard: 1 };
const limited: Toys = { ...SHIPPED_TOYS, pace: { truck: same, ball: same }, cues: false, helpfulBots: false };

export const TOY_PRESETS = { original: { ...limited, bounded: false }, limited, final: SHIPPED_TOYS } as const satisfies Record<string, Toys>;
export type ToyPreset = keyof typeof TOY_PRESETS;
export const TOY_NAMES: Record<ToyPreset, string> = { original: 'Toys A  Original', limited: 'Toys B  Limited push', final: 'Toys C  Final' };
