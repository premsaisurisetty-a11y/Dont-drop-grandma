import RAPIER from '@dimforge/rapier3d-compat';

let ready: Promise<void> | null = null;

/** Rapier's WASM must be initialised once before any world is created. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

/** Collision layers (bit masks). */
export const LAYER = {
  ENV: 0x0001, // floor, walls, furniture
  PLAYER: 0x0002,
  CHAIR: 0x0004,
  GRANDMA: 0x0008, // only used once Grandma has left the chair
  OBSTACLE: 0x0010, // moving hazards
} as const;

/** Rapier packs membership in the high 16 bits and the filter in the low 16 bits. */
export const groups = (membership: number, filter: number): number => ((membership & 0xffff) << 16) | (filter & 0xffff);

export const GROUPS = {
  env: groups(LAYER.ENV, 0xffff),
  obstacle: groups(LAYER.OBSTACLE, 0xffff),
  // Chair and carriers ignore each other: carriers stand inside the handle area.
  /** stops the chair and nobody else: the air above the rails of a moving bridge */
  chairOnly: groups(LAYER.ENV, LAYER.CHAIR),
  player: groups(LAYER.PLAYER, LAYER.ENV | LAYER.OBSTACLE | LAYER.PLAYER),
  chair: groups(LAYER.CHAIR, LAYER.ENV | LAYER.OBSTACLE),
  grandma: groups(LAYER.GRANDMA, LAYER.ENV | LAYER.OBSTACLE),
  groundQuery: groups(0xffff & ~LAYER.CHAIR, LAYER.ENV | LAYER.OBSTACLE | LAYER.PLAYER),
  envQuery: groups(0xffff & ~LAYER.CHAIR, LAYER.ENV | LAYER.OBSTACLE),
} as const;

export { RAPIER };
