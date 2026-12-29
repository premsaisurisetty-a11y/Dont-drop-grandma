import type { MoverDef } from './GrandmaHouse';
import type { Quat, Vec3 } from '../core/types';
import { CROSSWALK_HALF_WIDTH, type Road } from './Neighborhood';

/** Pure: pose and velocity of a kinematic hazard at time t. */
export function moverPose(def: MoverDef, t: number, trafficScale = 1): { p: Vec3; q: Quat; v: Vec3 } {
  const m = def.motion;
  const id: Quat = { x: 0, y: 0, z: 0, w: 1 };
  switch (m.type) {
    case 'traffic': {
      const speed = m.speed * trafficScale;
      const travelled = (t * speed + m.phase) % m.length;
      return {
        p: { x: m.direction * (travelled - m.length / 2), y: m.y, z: m.z },
        q: m.direction > 0 ? id : { x: 0, y: 1, z: 0, w: 0 },
        v: { x: m.direction * speed, y: 0, z: 0 },
      };
    }
    case 'sweepX': {
      const pace = def.toy ? trafficScale : 1; // Story's truck and balls keep one speed
      const a = t * pace * m.omega + (m.phase ?? 0);
      return { p: { x: m.amp * Math.sin(a), y: m.y, z: m.z }, q: id, v: { x: m.amp * m.omega * pace * Math.cos(a), y: 0, z: 0 } };
    }
    case 'door': {
      // open → hold → close → hold, smooth-stepped. Doors are closed ~35% of the cycle.
      const u = (((t + (m.phase ?? 0)) % m.period) + m.period) % m.period / m.period;
      let open: number;
      if (u < 0.15) open = smooth(u / 0.15);
      else if (u < 0.6) open = 1;
      else if (u < 0.72) open = 1 - smooth((u - 0.6) / 0.12);
      else open = 0;
      const x = m.closedX + (m.openX - m.closedX) * open;
      return { p: { x, y: m.y, z: m.z }, q: id, v: { x: 0, y: 0, z: 0 } };
    }
    case 'pendulum': {
      const th = m.amp * Math.sin(t * m.omega);
      const dth = m.amp * m.omega * Math.cos(t * m.omega);
      const [px, py, pz] = m.pivot;
      return {
        p: { x: px + Math.sin(th) * m.length, y: py - Math.cos(th) * m.length, z: pz },
        q: { x: 0, y: 0, z: Math.sin(th / 2), w: Math.cos(th / 2) },
        v: { x: Math.cos(th) * m.length * dth, y: Math.sin(th) * m.length * dth, z: 0 },
      };
    }
  }
}

/** Time before any car reaches either lane of the marked crossing. */
export function crossingGap(road: Road, time: number, scale: number): number {
  return Math.min(...road.cars.map((car) => {
    const motion = car.motion;
    if (motion.type !== 'traffic' || !('box' in car.shape)) return 0;
    const speed = motion.speed * scale;
    const travel = (time * speed + motion.phase) % motion.length;
    const reach = CROSSWALK_HALF_WIDTH + car.shape.box[0];
    const enter = motion.length / 2 - reach;
    const exit = motion.length / 2 + reach;
    if (travel >= enter && travel <= exit) return 0;
    return ((travel < enter ? enter : enter + motion.length) - travel) / speed;
  }));
}

/** 0..1 how open a door is right now (for the autopilot and HUD). */
export function doorOpenness(def: MoverDef, t: number): number {
  const m = def.motion;
  if (m.type !== 'door') return 1;
  const x = moverPose(def, t).p.x;
  return (x - m.closedX) / (m.openX - m.closedX);
}

const smooth = (x: number) => x * x * (3 - 2 * x);
