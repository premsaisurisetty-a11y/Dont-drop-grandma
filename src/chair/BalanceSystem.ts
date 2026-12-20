import type { Quat } from '../core/types';

export interface TiltInfo {
  /** angle between the chair's up axis and world up, radians */
  tilt: number;
  /** downhill direction in chair-local XZ (unit length, or zero when level) */
  downhillX: number;
  downhillZ: number;
}

/** Pure: world-up expressed in the chair frame tells us how far, and which way, it leans. */
export function tiltInfo(q: Quat): TiltInfo {
  // world up (0,1,0) rotated by conj(q)
  const { x, y, z, w } = q;
  const ux = 2 * (x * y + w * z);
  const uy = 1 - 2 * (x * x + z * z);
  const uz = 2 * (y * z - w * x);
  const tilt = Math.acos(Math.max(-1, Math.min(1, uy)));
  const h = Math.hypot(ux, uz);
  return h < 1e-6 ? { tilt, downhillX: 0, downhillZ: 0 } : { tilt, downhillX: -ux / h, downhillZ: -uz / h };
}

/** Axis (world space) and angle needed to rotate the chair's up vector back to world up. */
export function uprightCorrection(q: Quat): { ax: number; ay: number; az: number; angle: number } {
  const { x, y, z, w } = q;
  // chair up in world space
  const upx = 2 * (x * y - w * z);
  const upy = 1 - 2 * (x * x + z * z);
  const upz = 2 * (y * z + w * x);
  // axis = up × worldUp = (upx,upy,upz) × (0,1,0) = (-upz, 0, upx)
  const ax = -upz;
  const az = upx;
  const s = Math.hypot(ax, az);
  const angle = Math.atan2(s, upy);
  if (s < 1e-6) return { ax: 0, ay: 0, az: 0, angle: 0 };
  return { ax: ax / s, ay: 0, az: az / s, angle };
}

export const RAD = 180 / Math.PI;
