import { TUNING as T } from '../../src/config/tuning';
import { ENDLESS_HALF, type ChunkDef } from '../../src/maps/Endless';

/**
 * The space Grandma's team takes up: chair poles, carriers standing at their ends, and their shoulders (m).
 * Measured from tuning, so it grows with the game if the chair or the carriers ever do.
 */
export const TEAM = {
  halfWidth: Math.max(...T.chair.handles.map((h) => Math.abs(h.x))) + T.player.radius,
  halfLength: Math.max(...T.chair.handles.map((h) => Math.abs(h.z))) + T.player.standOffset + T.player.radius,
};

export interface Obstacle {
  x0: number;
  x1: number;
  z0: number; // near edge (larger z)
  z1: number; // far edge
}

/** Solid things you must walk round. Ramps are walked over and hurdles are jumped, so neither is a wall. */
export function walls(chunk: ChunkDef): Obstacle[] {
  const over = new Set(['ramp', 'hurdle', 'grass', 'paving', 'fence']);
  return chunk.boxes
    .filter((b) => b.collide !== false && !over.has(b.kind) && !b.floor) // ramps, mats and the bottom of the pond are walked on or below
    .map((b) => ({ x0: b.pos[0] - b.half[0], x1: b.pos[0] + b.half[0], z0: b.pos[2] + b.half[2], z1: b.pos[2] - b.half[2] }));
}

/**
 * Can the whole team, walking without turning, get from the chunk's checkpoint to its end?
 * A flood fill over positions of the chair's centre, 10 cm apart, where the team touches nothing.
 * `spare` widens the team on every side: the largest value that still gets through is the elbow room.
 */
export function canPass(chunk: ChunkDef, spare = 0): boolean {
  const step = 0.1;
  const hw = TEAM.halfWidth + spare;
  const hl = TEAM.halfLength + spare;
  const solid = walls(chunk);
  const cols = Math.floor((2 * ENDLESS_HALF) / step) + 1;
  const from = chunk.checkpoint?.spawn.z ?? 0;
  const rows = Math.floor((from - chunk.z1) / step) + 1;
  const free = (c: number, r: number) => {
    const x = -ENDLESS_HALF + c * step;
    const z = from - r * step;
    if (Math.abs(x) + hw > ENDLESS_HALF) return false;
    return !solid.some((o) => x + hw > o.x0 && x - hw < o.x1 && z + hl > o.z1 && z - hl < o.z0);
  };
  const start = Math.round((cols - 1) / 2);
  if (!free(start, 0)) return false;
  const seen = new Uint8Array(cols * rows);
  const queue = [start]; // last in, first out, so it heads forwards first
  seen[start] = 1;
  while (queue.length) {
    const at = queue.pop()!;
    const c = at % cols;
    const r = (at - c) / cols;
    if (r === rows - 1) return true;
    for (const [dc, dr] of [[0, -1], [-1, 0], [1, 0], [0, 1]] as const) {
      const c2 = c + dc;
      const r2 = r + dr;
      if (c2 < 0 || r2 < 0 || c2 >= cols || r2 >= rows) continue;
      const k = r2 * cols + c2;
      if (seen[k] || !free(c2, r2)) continue;
      seen[k] = 1;
      queue.push(k);
    }
  }
  return false;
}

/** True where a team that only ever walks straight ahead would hit something solid. */
export function centreBlocked(chunk: ChunkDef): boolean {
  return walls(chunk).some((o) => o.x0 < TEAM.halfWidth && o.x1 > -TEAM.halfWidth);
}
