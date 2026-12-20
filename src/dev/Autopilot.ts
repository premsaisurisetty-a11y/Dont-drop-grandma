import { emptyInput, type PlayerInput } from '../core/types';
import type { Simulation } from '../sim/Simulation';

/**
 * Scripted "human" used by automated tests and the ?autopilot demo.
 * It steers the chair centre through waypoints, waits for the toy truck,
 * and jumps the basket hurdle. Proves the level is completable with an AI teammate.
 */
export class Autopilot {
  private wp = 0;
  private seq = 0;
  private grabbed = false;
  readonly waypoints = [
    { x: 0, z: -4 },
    { x: 3.4, z: -6.2 },
    { x: 3.4, z: -10 },
    { x: -3.4, z: -11.5 },
    { x: -3.4, z: -15.2 },
    { x: 0, z: -15.6, waitTruck: true },
    { x: 0, z: -23 },
    { x: 0, z: -28 },
    { x: 0, z: -42 },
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
      if (!this.grabbed || me.regrabLock <= 0) {
        inp.grip = this.seq % 10 === 0; // tap E
        this.grabbed = true;
      }
      return inp;
    }
    const c = sim.chair.translation();
    let w = this.waypoints[Math.min(this.wp, this.waypoints.length - 1)]!;
    let dx = w.x - c.x;
    let dz = w.z - c.z;
    let d = Math.hypot(dx, dz);
    if (d < 0.5 && this.wp < this.waypoints.length - 1) {
      if ('waitTruck' in w && w.waitTruck) {
        const tx = sim.truck.translation().x;
        const go = tx > 1.6 && sim.truckVelocityX() > 0;
        if (!go) {
          inp.stabilise = true;
          return inp;
        }
        this.wp++;
        this.sprintUntil = sim.realTime + 2.2;
      } else this.wp++;
      w = this.waypoints[this.wp]!;
      dx = w.x - c.x;
      dz = w.z - c.z;
      d = Math.hypot(dx, dz);
    }
    const s = Math.min(1, d / 1.2);
    inp.moveX = (dx / (d || 1)) * s;
    inp.moveZ = (dz / (d || 1)) * s;
    inp.sprint = sim.realTime < this.sprintUntil;
    // jump the baskets: my feet are about to reach them
    const p = me.body.translation();
    const hz = sim.level.hurdleZ;
    if (p.z > hz && p.z - (hz + 0.25) < 0.75 && me.onGround) inp.jump = true;
    if (sim.tiltDeg > 9 || sim.grandma.emergency) inp.stabilise = true;
    return inp;
  }
  private sprintUntil = 0;
}
