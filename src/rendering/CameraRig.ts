/**
 * Camera maths with no Three.js or DOM, so it can be unit-tested: is the line from the team to the
 * camera blocked, and if so, what is the gentlest move that clears it?
 */
export interface P3 { x: number; y: number; z: number }
export interface Blocker {
  /** centre and half extents (axis aligned) */
  c: P3;
  h: P3;
}

/** Fraction (0..1) along a→b where the segment enters the box; 1 if it misses. */
export function segmentHit(a: P3, b: P3, k: Blocker): number {
  let t0 = 0;
  let t1 = 1;
  for (const ax of ['x', 'y', 'z'] as const) {
    const d = b[ax] - a[ax];
    const lo = k.c[ax] - k.h[ax] - a[ax];
    const hi = k.c[ax] + k.h[ax] - a[ax];
    if (Math.abs(d) < 1e-9) {
      if (lo > 0 || hi < 0) return 1;
      continue;
    }
    const u = lo / d;
    const v = hi / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return 1;
  }
  return t0;
}

export function firstHit(a: P3, b: P3, blockers: Blocker[]): number {
  let t = 1;
  for (const k of blockers) t = Math.min(t, segmentHit(a, b, k));
  return t;
}

export interface CameraFix {
  /** extra pitch (rad) */
  lift: number;
  /** distance multiplier */
  zoom: number;
}

const LIFTS = [0, 0.16, 0.32, 0.48, 0.64];

/**
 * Look over the obstacle if a small rise is enough; otherwise come in front of it.
 * `eyes` are the things that must stay visible (player, Grandma); `at(lift)` is the camera position.
 */
export function clearView(eyes: P3[], at: (lift: number) => P3, blockers: Blocker[], minZoom = 0.42): CameraFix {
  let best: CameraFix = { lift: 0, zoom: 0 };
  for (const lift of LIFTS) {
    const cam = at(lift);
    const t = Math.min(...eyes.map((e) => firstHit(e, cam, blockers)));
    if (t >= 1) return { lift, zoom: 1 };
    if (t > best.zoom + 0.02) best = { lift, zoom: t };
  }
  return { lift: best.lift, zoom: Math.max(minZoom, best.zoom * 0.92) };
}

/** Vertical field of view, distance and pitch offset for a screen shape: tall phones need a wider, further view. */
export function framing(aspect: number): { fov: number; dist: number; pitch: number } {
  const k = Math.max(0, Math.min(1, (1.25 - aspect) / 0.75)); // 0 at landscape, 1 at a tall phone
  return { fov: 60 + 14 * k, dist: 6.6 + 1.6 * k, pitch: 0.08 * k };
}
