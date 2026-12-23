/**
 * How each grip on the Blender chair looks, from gameplay state (visual only — nothing here feeds
 * back into the simulation). Shared by the renderer and unit tests.
 *
 *   free                  natural leather
 *   free + you can grab   soft white glow (with the existing ring marker)
 *   held                  tinted with the holder's team colour
 *   held + low grip       flashes red          (grip < T.feedback.lowGrip)
 *   emergency window      held grips pulse amber — "catch her now!"
 */
export interface GripInput {
  /** team colour of the player holding this handle, or null when it is free */
  holderColor: number | null;
  /** holder's grip 0..1 */
  grip: number;
  /** the local player is near, empty-handed and could grab this handle */
  grabbable: boolean;
  /** Grandma is in the emergency catch window */
  emergency: boolean;
  /** renderer time in seconds (for pulsing) */
  t: number;
  lowGrip: number;
}

export interface GripLook {
  /** colour multiplied over the leather texture (0xffffff = untinted) */
  color: number;
  emissive: number;
  emissiveIntensity: number;
  /** which rule won (debug/tests) */
  state: 'free' | 'grabbable' | 'held' | 'lowGrip' | 'emergency';
}

const WHITE = 0xffffff;

/** Mix two 0xRRGGBB colours. */
export function mixColor(a: number, b: number, k: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

export function gripLook(i: GripInput): GripLook {
  const pulse = 0.5 + 0.5 * Math.sin(i.t * 10);
  if (i.holderColor === null) {
    if (i.grabbable) return { color: WHITE, emissive: 0xffffff, emissiveIntensity: 0.15 + 0.25 * pulse, state: 'grabbable' };
    return { color: WHITE, emissive: 0x000000, emissiveIntensity: 0, state: 'free' };
  }
  const color = mixColor(WHITE, i.holderColor, 0.7);
  if (i.grip < i.lowGrip) return { color, emissive: 0xff2a2a, emissiveIntensity: 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(i.t * 18)), state: 'lowGrip' };
  if (i.emergency) return { color, emissive: 0xffb02e, emissiveIntensity: 0.2 + 0.5 * pulse, state: 'emergency' };
  return { color, emissive: i.holderColor, emissiveIntensity: 0.12, state: 'held' };
}
