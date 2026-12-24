import type { RunStats } from '../core/types';
import { TUNING as T } from '../config/tuning';
import { formatTime } from '../storage/ProgressManager';
import type { IconName } from './icons';

export interface Tile {
  icon: IconName;
  value: string;
  label: string;
}

/** The numbers shown after a run. Pure: straight from the simulation's own statistics, nothing invented. */
export function resultTiles(s: RunStats, checkpointsTotal: number | null): Tile[] {
  const endless = s.course === 'endless';
  const tiles: Tile[] = [{ icon: 'clock', value: formatTime(s.time), label: 'time' }];
  tiles.push({ icon: 'drop', value: String(s.drops), label: s.drops === 1 ? 'drop' : 'drops' });
  tiles.push({ icon: 'cookie', value: endless ? String(s.cookies) : `${s.cookies}/${s.cookiesTotal}`, label: 'cookies' });
  tiles.push({ icon: 'flag', value: endless || checkpointsTotal === null ? String(s.checkpoints) : `${s.checkpoints}/${checkpointsTotal}`, label: 'checkpoints' });
  tiles.push({ icon: 'friends', value: `${s.teamwork}%`, label: 'teamwork' });
  tiles.push({ icon: 'hands', value: String(s.catches), label: s.catches === 1 ? 'catch' : 'catches' });
  return tiles;
}

/** What the next star needs (the same rule as Simulation.runStats). */
export function starNote(s: RunStats): string {
  const limit = formatTime(T.stars.threeStarTime).replace(/\.0$/, '');
  if (s.stars >= 3) return `Three stars: no drops, under ${limit}`;
  if (s.stars === 2) return s.drops > 0 ? `Three stars: no drops, and finish under ${limit}` : `So close! Finish under ${limit} for three stars`;
  return 'Two stars: 2 drops or fewer';
}

/** Endless: how this run compares with the best before it. */
export function bestLine(distance: number, bestBefore: number): string {
  const d = Math.floor(distance);
  if (bestBefore <= 0) return d > 0 ? 'Your first record. Now beat it!' : '';
  if (d > bestBefore) return `${d - bestBefore} m further than your old best of ${bestBefore} m`;
  if (d === bestBefore) return `Exactly your best: ${bestBefore} m`;
  return `Your best is ${bestBefore} m. ${bestBefore - d} m to go!`;
}
