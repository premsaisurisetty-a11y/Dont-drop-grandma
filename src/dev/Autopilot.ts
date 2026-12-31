import { emptyInput, type PlayerInput } from '../core/types';
import { crossingGap, moverPose } from '../maps/Movers';
import { NEIGHBORHOOD_ROADS, type Road } from '../maps/Neighborhood';
import { TUNING as T } from '../config/tuning';
import type { Simulation } from '../sim/Simulation';
import type { PathPoint, WaitRule } from '../maps/Endless';
import { clearToCross } from '../maps/Machines';
import { toysClear } from '../maps/Toys';
import { FERRY, TRAMP } from '../maps/Platforms';

/** Turn an endless-mode wait rule into a check against the live hazard clock. */
function waitCheck(rule: WaitRule): (sim: Simulation) => boolean {
  switch (rule.kind) {
    case 'sweep':
    case 'band':
      return (sim) => {
        const m = sim.mover(rule.mover);
        if (!m) return true;
        const pose = moverPose(m.def, sim.moverTime, sim.paceOf(m.def));
        const ax = Math.abs(pose.p.x);
        const away = Math.sign(pose.p.x) === Math.sign(pose.v.x);
        return away && ax > rule.min && (rule.kind === 'sweep' || ax < rule.max);
      };
    case 'doors':
      return (sim) => {
        const u = (((sim.moverTime + rule.phase) % rule.period) + rule.period) % rule.period / rule.period;
        return u > 0.06 && u < 0.2;
      };
    case 'road':
      return (sim) => {
        const road = sim.level.roads.find((r) => r.name === rule.road);
        return !road || crossingGap(road, sim.moverTime, sim.trafficScale) >= T.traffic.crossingSeconds;
      };
    case 'toys':
      return (sim) => {
        const zone = sim.toyZones.find((z) => z.name === rule.zone);
        const z = sim.chair.translation().z;
        const clear = (speed?: number) => !zone || toysClear(sim.movers.map((m) => m.def), sim.moverTime, sim.toyPace, sim.chair.translation().x, z, zone.clear, speed);
        return clear() || clear(T.player.sprintSpeed * 0.9); // at a walk where there is time for it, otherwise at a run
      };
    case 'machine':
      return (sim) => {
        const zone = sim.machines.zones.find((z) => z.name === rule.zone);
        return !zone || clearToCross(sim.machines, sim.moverTime, sim.machineScale, zone.x, sim.chair.translation().z, zone.z1);
      };
    case 'platform':
      return (sim) => {
        const r = sim.platforms.find(rule.platform);
        const s = r?.state;
        // …or we have hopped off its side: then there is nothing to wait for
        if (rule.until === 'tip') return !s || r!.def.type !== 'seesaw' || s.a < -0.6 * r!.def.max || Math.abs(sim.chair.translation().x - r!.def.x) > r!.def.hx;
        return !s || s.phase === (rule.until === 'board' ? FERRY.boarding : rule.until === 'arrive' ? FERRY.arrived : TRAMP.spent);
      };
  }
}

const toWaypoint = (p: PathPoint): Waypoint => ({ x: p.x, z: p.z, waitFor: p.wait ? waitCheck(p.wait) : undefined, sprint: p.sprint, moving: p.wait?.kind === 'platform' && (p.wait.until === 'arrive' || p.wait.until === 'bounce'), past: p.past || (p.wait?.kind === 'platform' && p.wait.until === 'tip') });

interface Waypoint {
  x: number;
  z: number;
  /** wait here until this returns true, then sprint for `sprint` seconds */
  waitFor?: (sim: Simulation) => boolean;
  sprint?: number;
  /** a spot on something that moves: once the wait is over we are somewhere else, so go on from there */
  moving?: boolean;
  /** anywhere beyond it is as good: wait there instead of walking back */
  past?: boolean;
}

const phaseOf = (sim: Simulation, name: string) => {
  const m = sim.mover(name);
  if (!m) return { x: 0, vx: 0 };
  const pose = moverPose(m.def, sim.moverTime);
  return { x: pose.p.x, vx: pose.v.x };
};

const waitForCrossing = (road: Road): Waypoint => ({
  x: 0,
  z: road.z + 5.2,
  waitFor: (sim) => crossingGap(road, sim.moverTime, sim.trafficScale) >= T.traffic.crossingSeconds,
  sprint: 3,
});

/**
 * Scripted "human" used by automated tests and the ?autopilot demo.
 * Steers the chair centre through waypoints, times the hazards, jumps the hurdle.
 * Proves the level is completable with AI teammates.
 */
export class Autopilot {
  private current: Waypoint | null = null;
  private seq = 0;
  private chunkPaths = new Map<number, Waypoint[]>();
  private sprintUntil = 0;
  readonly waypoints: Waypoint[] = [
    // living room
    { x: 0, z: -4 },
    { x: 3.4, z: -6.2 },
    { x: 3.4, z: -10 },
    { x: -3.4, z: -11.5 },
    { x: -3.4, z: -15.2 },
    {
      x: 0,
      z: -15.6,
      waitFor: (s) => {
        const t = phaseOf(s, 'truck');
        return t.x > 1.6 && t.vx > 0;
      },
      sprint: 2.2,
    },
    { x: 0, z: -23 },
    // kitchen: wait for the sliding doors to start opening
    {
      x: 0,
      z: -24.6,
      waitFor: (s) => {
        const d = s.mover('doorR');
        if (!d || d.def.motion.type !== 'door') return true;
        const m = d.def.motion;
        const u = ((s.moverTime % m.period) + m.period) % m.period / m.period;
        return u > 0.06 && u < 0.2;
      },
      sprint: 1.5,
    },
    { x: 0, z: -36 },
    { x: 2.9, z: -38 },
    { x: 2.9, z: -43.2 },
    { x: 0, z: -45.6 },
    // hallway: over the doorstep landing, then time the rolling balls
    { x: 0, z: -50 },
    {
      x: 0,
      z: -59,
      waitFor: (s) => {
        const b = phaseOf(s, 'ballA');
        return Math.abs(b.x) > 1.4 && Math.abs(b.x) < 2.2 && Math.sign(b.x) === Math.sign(b.vx);
      },
      sprint: 1.6,
    },
    { x: 0, z: -66 },
    { x: 0, z: -72.5 },
    { x: 0, z: -81.6 },
    { x: 2.85, z: -85.3 },
    { x: 2.85, z: -89.8 },
    waitForCrossing(NEIGHBORHOOD_ROADS[0]!),
    { x: 0, z: -109.5 },
    { x: 0, z: -119.5 },
    { x: -2.7, z: -125.4 },
    { x: -2.7, z: -131 },
    { x: 2.7, z: -137 },
    { x: 2.7, z: -143.6 },
    waitForCrossing(NEIGHBORHOOD_ROADS[1]!),
    { x: 0, z: -169 },
    { x: 0, z: -178.5 },
    { x: 2.75, z: -182 },
    { x: 2.75, z: -188.5 },
    { x: -2.75, z: -192 },
    { x: -2.75, z: -198 },
    { x: 0, z: -204 },
    { x: 0, z: -224.5 },
  ];

  constructor(private sim: Simulation) {}

  /** Story: the fixed waypoint list. Endless: the suggested line through every loaded chunk. */
  private route(): Waypoint[] {
    const sim = this.sim;
    if (sim.course !== 'endless') return this.waypoints;
    const out: Waypoint[] = [];
    for (const idx of [...sim.chunks.keys()].sort((a, b) => a - b)) {
      let wps = this.chunkPaths.get(idx + sim.seed * 1e4);
      if (!wps) {
        wps = sim.chunks.get(idx)!.path.map(toWaypoint);
        this.chunkPaths.set(idx + sim.seed * 1e4, wps);
      }
      out.push(...wps);
    }
    return out;
  }

  input(): PlayerInput {
    const sim = this.sim;
    const me = sim.human;
    const inp = emptyInput();
    inp.sequence = ++this.seq;
    inp.tick = sim.tick;
    if (sim.phase !== 'playing') return inp;
    if (!me.handle) {
      // walk to the nearest free handle, then tap E
      const p = me.body.translation();
      const spots = T.chair.handles.filter((h) => sim.isHandleFree(h.id)).map((h) => sim.standSpot(h.id));
      const spot = spots.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      const d = spot ? Math.hypot(spot.x - p.x, spot.z - p.z) : 0;
      if (spot && d > 0.8) {
        inp.moveX = (spot.x - p.x) / d;
        inp.moveZ = (spot.z - p.z) / d;
      } else inp.grip = me.regrabLock <= 0 && this.seq % 10 === 0;
      if (sim.platforms.leftBehind(me)) inp.jump = this.seq % 30 === 0; // over the gate: the ducks do the rest
      return inp;
    }
    if (sim.platforms.hold()) {
      inp.stabilise = sim.tiltDeg > 4 || sim.platforms.brace();
      return inp;
    }
    // when restarted at a checkpoint, skip waypoints behind us
    const c = sim.chair.translation();
    const route = this.route();
    let wp = this.current ? route.indexOf(this.current) : -1;
    if (wp < 0) wp = Math.max(0, route.findIndex((p) => p.z < c.z + 0.5));
    while (wp > 0 && route[wp - 1]!.z < c.z - 1.5) wp--;
    while (wp < route.length - 1 && route[wp]!.z > c.z + 2.5) wp++;

    let w = route[wp]!;
    this.current = w;
    let dx = w.x - c.x;
    let dz = w.z - c.z;
    let d = Math.hypot(dx, dz);
    if ((d < 0.5 || (w.past && c.z < w.z + 0.3) || (w.moving && (w.waitFor?.(sim) ?? true))) && wp < route.length - 1) {
      if (w.waitFor && !w.waitFor(sim)) {
        inp.stabilise = true;
        return inp;
      }
      if (w.sprint) this.sprintUntil = sim.realTime + w.sprint;
      wp++;
      w = route[wp]!;
      this.current = w;
      dx = w.x - c.x;
      dz = w.z - c.z;
      d = Math.hypot(dx, dz);
    }
    const s = Math.min(1, d / 1.2);
    inp.moveX = (dx / (d || 1)) * s;
    inp.moveZ = (dz / (d || 1)) * s;
    // on a conveyor: walk against it, or it decides where we go
    const belt = sim.machineForces.beltAt(me.body.translation());
    if (belt) {
      inp.moveX -= belt.x / T.player.walkSpeed;
      inp.moveZ -= belt.z / T.player.walkSpeed;
    }
    inp.sprint = sim.realTime < this.sprintUntil;
    // jump hurdles just before my feet reach them
    const p = me.body.translation();
    for (const hz of sim.level.hurdles) if (p.z > hz && p.z - (hz + 0.25) < 0.75 && me.onGround) inp.jump = true;
    if (sim.tiltDeg > 9 || sim.grandma.emergency || sim.surprises.current || sim.platforms.brace() || sim.machineForces.waterThreat(c.z)) inp.stabilise = true;
    return inp;
  }
}
