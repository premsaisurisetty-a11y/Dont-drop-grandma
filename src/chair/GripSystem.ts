import { TUNING } from '../config/tuning';

export interface GripFactors {
  stretch: number; // metres between hand and handle
  sprint: boolean;
  spin: number; // chair angular speed rad/s
  stabilise: boolean;
  /** difficulty multiplier on the drain (default 1) */
  drain?: number;
}

/** Pure: returns the new grip (0..1). Grip drains under strain and recovers when calm. */
export function updateGrip(grip: number, f: GripFactors, dt: number): number {
  const g = TUNING.grip;
  let drain = 0;
  if (f.stretch > g.drainStretchStart) drain += (f.stretch - g.drainStretchStart) * g.drainPerMeter;
  if (f.sprint) drain += g.sprintDrain;
  if (f.spin > 2) drain += g.spinDrain * (f.spin - 2);
  drain *= f.drain ?? 1;
  let next = grip - drain * dt;
  if (drain < 0.05) next += (g.recover + (f.stabilise ? g.stabiliseRecover : 0)) * dt;
  return Math.max(0, Math.min(1, next));
}
