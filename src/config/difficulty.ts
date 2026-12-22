export const DIFFICULTIES = {
  easy: { label: 'Easy', traffic: 0.72, recovery: 1.35 },
  normal: { label: 'Normal', traffic: 1, recovery: 1 },
  hard: { label: 'Hard', traffic: 1.3, recovery: 0.72 },
} as const;

export type Difficulty = keyof typeof DIFFICULTIES;

export function isDifficulty(value: unknown): value is Difficulty {
  return value === 'easy' || value === 'normal' || value === 'hard';
}
