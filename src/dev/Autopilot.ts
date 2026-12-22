import { emptyInput, type PlayerInput } from '../core/types';
import { moverPose } from '../maps/Movers';
import type { Simulation } from '../sim/Simulation';

interface Waypoint {
  x: number;
  z: number;
  /** wait here until this returns true, then sprint for `sprint` seconds */
  waitFor?: (sim: Simulation) => boolean;
  sprint?: number;
}

const phaseOf = (sim: Simulation, name: string) => {
  const m = sim.mover(name);
  if (!m) return { x: 0, vx: 0 };
  const pose = moverPose(m.def, sim.moverTime);
  return { x: pose.p.x, vx: pose.v.x };
};

/**
 * Scripted "human" used by automated tests and the ?autopilot demo.
 * Steers the chair centre through waypoints, times the hazards, jumps the hurdle.
 * Proves the level is completable with AI teammates.
 */
export class Autopilot {
  private wp = 0;
  private seq = 0;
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
  ];

  constructor(private sim: Simulation) {}

  input(): PlayerInput {
    const sim = this.sim;
    const me = sim.human;
    const inp = emptyInput();
    inp.sequence = ++this.seq;
    inp.tick = sim.tick;
    if (sim.phase !== 'playing') return inp;
    if (!me.handle) {
      inp.grip = me.regrabLock <= 0 && this.seq % 10 === 0; // tap E
      return inp;
    }
    // when restarted at a checkpoint, skip waypoints behind us
    const c = sim.chair.translation();
    while (this.wp > 0 && this.waypoints[this.wp - 1]!.z < c.z - 1.5) this.wp--;
    while (this.wp < this.waypoints.length - 1 && this.waypoints[this.wp]!.z > c.z + 2.5) this.wp++;

    let w = this.waypoints[this.wp]!;
    let dx = w.x - c.x;
    let dz = w.z - c.z;
    let d = Math.hypot(dx, dz);
    if (d < 0.5 && this.wp < this.waypoints.length - 1) {
      if (w.waitFor && !w.waitFor(sim)) {
        inp.stabilise = true;
        return inp;
      }
      if (w.sprint) this.sprintUntil = sim.realTime + w.sprint;
      this.wp++;
      w = this.waypoints[this.wp]!;
      dx = w.x - c.x;
      dz = w.z - c.z;
      d = Math.hypot(dx, dz);
    }
    const s = Math.min(1, d / 1.2);
    inp.moveX = (dx / (d || 1)) * s;
    inp.moveZ = (dz / (d || 1)) * s;
    inp.sprint = sim.realTime < this.sprintUntil;
    // jump hurdles just before my feet reach them
    const p = me.body.translation();
    for (const hz of sim.level.hurdles) if (p.z > hz && p.z - (hz + 0.25) < 0.75 && me.onGround) inp.jump = true;
    if (sim.tiltDeg > 9 || sim.grandma.emergency || sim.surprises.current) inp.stabilise = true;
    return inp;
  }
}
