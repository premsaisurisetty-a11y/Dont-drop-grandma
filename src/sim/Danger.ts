import { TUNING as T } from '../config/tuning';
import { CROSSWALK_HALF_WIDTH, ROAD_HALF_WIDTH, type Road } from '../maps/Neighborhood';
import type { Simulation } from './Simulation';

/** Read-only questions about what threatens the team right now. Used by the HUD, audio and tests. */

/** The crossing the team is at or about to reach. */
export function roadAhead(sim: Simulation): Road | undefined {
  const z = sim.chairTrack.p.z;
  return sim.level.roads.find((r) => z <= r.z + T.traffic.previewDistance && z > r.z - ROAD_HALF_WIDTH - 1);
}

export interface TrafficThreat {
  what: string;
  /** which side it comes from: -1 = world -X (left when facing along the route), 1 = +X */
  side: -1 | 1;
  /** seconds until it reaches the crossing (0 = on it now) */
  eta: number;
}

/** Vehicles about to reach the crossing in front of the team, soonest first. */
export function trafficThreats(sim: Simulation): TrafficThreat[] {
  const road = roadAhead(sim);
  if (!road) return [];
  const out: TrafficThreat[] = [];
  for (const m of sim.movers) {
    if (!road.cars.includes(m.def) || !('box' in m.def.shape)) continue;
    const dir = Math.sign(m.v.x) || 1;
    const reach = CROSSWALK_HALF_WIDTH + m.def.shape.box[0];
    const x = m.track.p.x * dir; // position along its own direction
    if (x > reach) continue; // already past
    const eta = Math.max(0, (-reach - x) / Math.max(0.1, Math.abs(m.v.x)));
    if (eta <= T.feedback.trafficWarn) out.push({ what: m.def.model, side: dir > 0 ? -1 : 1, eta });
  }
  return out.sort((a, b) => a.eta - b.eta);
}

/** The carrier in most trouble, if anyone's grip is low. */
export function weakestGrip(sim: Simulation): { id: number; grip: number } | null {
  let w: { id: number; grip: number } | null = null;
  for (const p of sim.players) if (p.handle && p.grip < T.feedback.lowGrip && (!w || p.grip < w.grip)) w = { id: p.id, grip: p.grip };
  return w;
}
