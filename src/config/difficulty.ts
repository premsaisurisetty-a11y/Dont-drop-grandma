/**
 * What each difficulty changes. Previous values and the measurements behind these are recorded in
 * docs/GAME_DESIGN.md ("Difficulty: values and evidence") — update that table when changing these.
 *
 *   traffic   speed of road vehicles
 *   machines  pace of foam hammers and water cannons
 *   belts     speed of conveyor belts
 *   recovery  length of the emergency-catch window
 *   grip      how fast strain drains grip
 *   slip      how fast Grandma slides when tilted or bumped
 *   surprise  strength of Grandma's sudden movements
 *   fallDeg   tilt at which she is thrown out at once (no catch window)
 */
export const DIFFICULTIES = {
  easy: { label: 'Easy', traffic: 0.72, machines: 0.75, belts: 0.75, recovery: 1.5, grip: 0.75, slip: 0.75, surprise: 0.7, fallDeg: 72 },
  normal: { label: 'Normal', traffic: 1, machines: 1, belts: 1, recovery: 1.1, grip: 1, slip: 1.35, surprise: 1.1, fallDeg: 60 },
  hard: { label: 'Hard', traffic: 1.3, machines: 1.22, belts: 1.2, recovery: 0.75, grip: 1.25, slip: 1.6, surprise: 1.25, fallDeg: 55 },
} as const;

export type Difficulty = keyof typeof DIFFICULTIES;

export function isDifficulty(value: unknown): value is Difficulty {
  return value === 'easy' || value === 'normal' || value === 'hard';
}
