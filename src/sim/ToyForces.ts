import type { ToyKind } from '../config/toys';
import { TUNING as T } from '../config/tuning';
import { isToy, toyArrives, toyHalf, toyPass, type ToyZone } from '../maps/Toys';
import { rotate, type MoverRuntime, type SimPlayer, type Simulation } from './Simulation';

interface Contact {
  who: SimPlayer | 'chair';
  /** 0..1 how squarely the toy meets them */
  square: number;
}

/** One toy on one run across the path. */
interface Run {
  pass: number;
  /** it has hit something properly and has bounced over everybody: nothing more until it comes back */
  over: boolean;
  brushed: Set<SimPlayer | 'chair'>;
  /** what this run has given the chair so far (N·s) */
  spent: number;
}

/**
 * What the toy truck and the beach balls of Endless do to people and to the chair. They used to be walls that moved at
 * 6–11 m/s; now a hit is a single thump of a limited size, and then the toy leaps over the team (src/rendering/ToyVisuals.ts).
 *
 * One run across the path is one hit. After a proper hit everything here goes easy on the team for a while, so one
 * mishap can't become three. Host only; Story's truck and balls are not toys and are not touched by any of this.
 */
export class ToyForces {
  private runs = new Map<MoverRuntime, Run>();
  private calmUntil = -Infinity;
  /** largest single thump given to the chair since the start (N·s), for tests and the comparison report */
  biggest = 0;

  constructor(private sim: Simulation) {
    sim.events.on('caught', () => (this.calmUntil = Math.max(this.calmUntil, sim.realTime + 1)));
  }

  reset(): void {
    this.runs.clear();
    this.calmUntil = -Infinity;
  }

  private get level(): 'easy' | 'normal' | 'hard' {
    return this.sim.tutorial ? 'easy' : this.sim.difficulty;
  }

  zoneAt(z: number, ahead = 0): ToyZone | undefined {
    return this.sim.toyZones.find((t) => z < t.wait + ahead && z > t.clear);
  }

  /** In front of a toy, among them, or still sorting yourselves out behind? (the only bot changes corners there, see AIPlayerController) */
  near(z: number): boolean {
    return this.sim.toys.bounded && this.sim.toys.helpfulBots && this.sim.toyZones.some((t) => z < t.wait + 4 && z > t.clear - 7);
  }

  /** Is a toy about to roll over this spot? (bots step back out of it) */
  threat(p: { x: number; z: number }, seconds: number): boolean {
    const { sim } = this;
    if (!sim.toys.bounded || !sim.toys.helpfulBots) return false;
    return sim.movers.some((m) => {
      if (!isToy(m.def) || m.def.motion.type !== 'sweepX' || Math.abs(m.def.motion.z - p.z) > toyHalf(m.def)[1] + T.player.radius + 0.25) return false;
      const s = toyArrives(m.def, sim.moverTime, sim.toyPace, p.x, T.player.radius + 0.1);
      return s !== null && s < seconds;
    });
  }

  /** After the carriers have moved and before the physics step. */
  apply(): void {
    const { sim } = this;
    if (!sim.toyZones.length || !sim.toys.bounded) return;
    const c = sim.chair.translation();
    for (const m of sim.movers) {
      if (!isToy(m.def) || m.def.motion.type !== 'sweepX') continue;
      if (Math.abs(m.def.motion.z - c.z) > 9) {
        this.runs.delete(m);
        continue;
      }
      const pass = toyPass(m.def, sim.moverTime, sim.toyPace);
      let run = this.runs.get(m);
      if (!run || run.pass !== pass) this.runs.set(m, (run = { pass, over: false, brushed: new Set(), spent: 0 }));
      if (run.over) continue;
      const hit = this.contact(m, run);
      if (hit) this.land(m, m.def.toy, run, hit);
    }
  }

  /** Whoever this toy meets most squarely right now, if it hasn't met them before on this run. */
  private contact(m: MoverRuntime, run: Run): Contact | null {
    const { sim } = this;
    const at = m.body.translation();
    const [hx, hz] = toyHalf(m.def);
    const top = at.y + ('box' in m.def.shape ? m.def.shape.box[1] : m.def.shape.ball);
    let best: Contact | null = null;
    const offer = (who: Contact['who'], square: number) => {
      if (square > 0 && !run.brushed.has(who) && (!best || square > best.square)) best = { who, square };
    };
    for (const p of sim.players) {
      const pos = p.body.translation();
      const r = T.player.radius;
      if (pos.y - T.player.halfHeight - r > top) continue; // jumped clean over it
      const dx = Math.max(0, Math.abs(pos.x - at.x) - hx + (m.def.toy === 'ball' ? hx : 0));
      const dz = Math.abs(pos.z - at.z);
      const touching = m.def.toy === 'ball' ? Math.hypot(dx, dz) < hx + r : dx < r && dz < hz + r;
      if (touching) offer(p, Math.min(1, (hz + r - dz) / (0.7 * (hz + r))));
    }
    if (!sim.grandma.fallen) {
      // the chair with its poles is 1.1 × 2.3 m; what counts is how close to Grandma's seat it lands
      const c = sim.chair.translation();
      if (c.y - T.chair.restHeight < top) {
        const local = rotate({ ...conj(sim.chair.rotation()) }, { x: at.x - c.x, y: 0, z: at.z - c.z });
        const dz = Math.abs(local.z);
        if (Math.abs(local.x) < 0.55 + hx && dz < 1.15 + hz) offer('chair', Math.min(1, (hz + 1.15 - dz) / (hz + 0.75)));
      }
    }
    return best;
  }

  private land(m: MoverRuntime, what: ToyKind, run: Run, { who, square }: Contact): void {
    const { sim } = this;
    const K = sim.toys[what];
    const target = who === 'chair' ? sim.chair : who.body;
    const dir = Math.sign(m.v.x) || 1;
    // walking away from it, or meeting it where it turns, takes the sting out
    const closing = Math.max(0, Math.min(1, ((m.v.x - target.linvel().x) * dir) / K.fullSpeed));
    const strength = square * (0.25 + 0.75 * closing);
    const calm = sim.realTime < this.calmUntil || sim.grandma.emergency;
    const level = calm || strength < K.medium.from ? K.light : strength < K.direct.from ? K.medium : K.direct;
    const solid = level !== K.light;
    run.brushed.add(who);
    run.over = solid || square > 0.5 || calm;
    const k = sim.toys.scale[this.level] * (calm ? sim.toys.calmShare : 1);
    sim.noteHazard(what, who === 'chair' ? undefined : who.id);

    if (who === 'chair') {
      if (solid) sim.bumpChair(level.slide * k, 'knockback');
      else sim.slideGrandma(level.slide * k);
      sim.events.emit('walloped', {});
    } else {
      sim.slideGrandma(who.handle ? level.slide * k : 0);
      if (level.up > 0) {
        sim.knockPlayer(who, dir, (who.body.translation().z - m.body.translation().z) * 0.4, { speed: level.speed * k, up: level.up * Math.min(1.15, k), stun: level.stun, gripLoss: level.gripLoss * k, stumble: level.stumble, say: 'knockback' });
        sim.machineForces.knockedDown(who);
      } else {
        const v = who.body.linvel();
        who.body.setLinvel({ x: v.x + dir * level.speed * k, y: v.y, z: v.z }, true);
        who.grip = Math.max(sim.toys.leastGrip, who.grip - level.gripLoss * k, 0);
        who.stumble = Math.max(who.stumble, level.stumble);
        sim.events.emit('bonk', { playerId: who.id, hard: solid });
      }
    }
    if (who === 'chair' || who.handle) this.thump(run, dir, level.impulse * (who === 'chair' ? 1 : sim.toys.throughArms) * k, K.maxImpulse);
    if (solid) {
      this.calmUntil = sim.realTime + sim.toys.calm[this.level];
      sim.machineForces.spare();
    }
    sim.events.emit('toy', { name: m.def.name, power: solid ? Math.max(0.5, strength) : 0.2 });
  }

  /**
   * The push itself: one impulse, at the height of her lap, never more than the toy has left to give on this run. Like the
   * machines' pushes it fades as the chair tips, so a toy can bring her to the edge but never throws her straight out.
   */
  private thump(run: Run, dir: number, wanted: number, most: number): void {
    const { sim } = this;
    const crew = 1 + sim.toys.crew * Math.max(0, sim.carriers().length - 2);
    const { full, none } = sim.toys.edge;
    const edge = Math.max(0, Math.min(1, (none - sim.tiltDeg) / (none - full)));
    const J = Math.min(wanted * crew * edge, most - run.spent);
    if (J <= 0 || sim.phase !== 'playing') return;
    run.spent += J;
    this.biggest = Math.max(this.biggest, J);
    const c = sim.chair.translation();
    sim.chair.applyImpulseAtPoint({ x: dir * J, y: 0, z: 0 }, { x: c.x, y: c.y + sim.toys.height, z: c.z }, true);
  }
}

const conj = (q: { x: number; y: number; z: number; w: number }) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
