import { TUNING as T, type HandleId } from '../config/tuning';
import type { Vec3 } from '../core/types';
import {
  FERRY, TRAMP, ease, fallSpeed, ferryAt, flightTime, platformPose, platformTop, restState,
  type FerryDef, type PlatformDef, type PlatformState, type PlatformZone, type Pond, type SeesawDef, type TrampDef,
} from '../maps/Platforms';
import { GROUPS, RAPIER } from '../physics/PhysicsWorld';
import type { SimPlayer, Simulation, Tracked } from './Simulation';

const P = T.platforms;
const FEET = T.player.radius + T.player.halfHeight;
type Body = InstanceType<typeof RAPIER.RigidBody>;
type Collider = InstanceType<typeof RAPIER.Collider>;

export interface PlatformRuntime {
  chunk: number;
  /** same number on every computer: chunk * 4 + place in the chunk */
  id: number;
  def: PlatformDef;
  state: PlatformState;
  /** `a` one step (on guests: one snapshot) ago, for drawing in between */
  prevA: number;
  /** seesaw: rad/s */
  w: number;
  /** how fast the surface moves (m/s) in this step and the one before: whoever stands on it moves along */
  v: Vec3;
  prevV: Vec3;
  body: Body;
  track: Tracked;
  gates: { near: Collider[]; far: Collider[] } | null;
  /** holds the chair, and only the chair, above the padding of a trampoline while nobody is flying */
  sides: Collider[];
  /** s the team has been ready on it, waiting for somebody */
  late: number;
  /** seesaw: tipped over at least once with the team on it */
  tipped: boolean;
}

/** The whole team in the air together. */
export interface Flight {
  name: string;
  t: number;
  /** s until the feet are down */
  T: number;
  v: { x: number; z: number };
  to: { x: number; z: number; y: number; next: boolean };
  riders: Set<number>;
}

/**
 * What seesaws, trampolines and moving bridges do (Endless only, host only).
 *
 * Platforms are kinematic Rapier bodies: one angle or one place along a line, worked out here at 60 Hz from who stands where,
 * with a speed limit and a brake before each end. A hinge between dynamic bodies would have to argue with carriers whose legs
 * set their own speed, and that is where such things start to shake or explode.
 *
 * Moving along: carriers have no friction, so a deck cannot drag them. Their legs work in the deck's frame of reference
 * instead (`ride`), which is the only place its speed enters. Nothing is applied twice.
 */
export class PlatformForces {
  list: PlatformRuntime[] = [];
  ponds: Pond[] = [];
  zones: PlatformZone[] = [];
  flight: Flight | null = null;
  /** guests: s the team has been in the air, from the host (they have no `flight`) */
  flying: number | null = null;
  private riding = new Map<number, PlatformRuntime>();
  private wet = new Map<number, number>();
  /** s until she comments on the flight she has just had */
  private remark = 0;

  constructor(private sim: Simulation) {}

  /** Is the team in the air after a trampoline? On the host and on guests alike. */
  get airborne(): boolean {
    return !!this.flight || this.flying !== null;
  }
  get any(): boolean {
    return this.list.length > 0;
  }

  // ───────────────────────────── building ─────────────────────────────

  /** Create the bodies of a chunk's platforms. They are removed with the rest of the chunk. */
  add(chunk: number, defs: PlatformDef[]): Body[] {
    return defs.map((def, n) => {
      const w = this.sim.world;
      const state = restState(def);
      const pose = platformPose(def, state.a);
      const body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pose.p.x, pose.p.y, pose.p.z).setRotation(pose.q));
      const part = (hx: number, hy: number, hz: number, x: number, y: number, z: number, name: string, group: number = GROUPS.env) => {
        const c = w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.9).setCollisionGroups(group), body);
        this.sim.envColliders.set(c.handle, name);
        return c;
      };
      part(def.hx, P.thick / 2, def.hz, 0, 0, 0, 'floor');
      // a padded kerb along both sides: whoever steps off the side of a raised plank would have it between them and the chair
      if (def.type === 'seesaw') for (const s of [-1, 1]) part(0.1, P.seesaw.kerb / 2, def.hz, s * (def.hx - 0.02), P.thick / 2 + P.seesaw.kerb / 2, 0, 'floor');
      // A team that jumps lifts the chair higher than rails and padding. People may go over the side (the ducks bring them back), but
      // the chair would come down astride and hang there, so the air above rails, shut gates and padding holds the chair, and only the chair.
      const guard = (hx: number, hz: number, x: number, z: number, from: number, name: string) => {
        const half = (P.guard - from) / 2;
        return part(hx, half, hz, x, P.thick / 2 + from + half, z, name, GROUPS.chairOnly);
      };
      const sides = def.type === 'tramp' ? [-1, 1].map((s) => guard(0.06, def.hz, s * (def.hx + 0.02), 0, P.seesaw.kerb, 'floor')) : [];
      let gates: PlatformRuntime['gates'] = null;
      if (def.type === 'ferry') {
        const F = P.ferry;
        for (const s of [-1, 1]) part(0.06, F.rail, def.hz, s * (def.hx - 0.06), P.thick / 2 + F.rail, 0, `${def.name} rail`);
        const gate = (z: number) => part(def.hx, F.gate / 2, 0.05, 0, P.thick / 2 + F.gate / 2, z, 'floor');
        for (const s of [-1, 1]) guard(0.06, def.hz, s * (def.hx - 0.06), 0, 2 * F.rail, `${def.name} rail`);
        const over = (z: number) => guard(def.hx, 0.05, 0, z, F.gate, 'floor');
        gates = { near: [gate(def.hz - 0.05), over(def.hz - 0.05)], far: [gate(-def.hz + 0.05), over(-def.hz + 0.05)] };
      }
      const t = body.translation();
      const track: Tracked = { body, p: { ...t }, q: { ...body.rotation() }, prevP: { ...t }, prevQ: { ...body.rotation() } };
      const r: PlatformRuntime = { chunk, id: chunk * 4 + n, def, state, prevA: state.a, w: 0, v: { x: 0, y: 0, z: 0 }, prevV: { x: 0, y: 0, z: 0 }, body, track, gates, sides, late: 0, tipped: false };
      if (gates && def.type === 'ferry') {
        // and one on each bank, shut while there is no deck behind it
        const bank = (at: Vec3, z: number) => {
          const g = w.createCollider(RAPIER.ColliderDesc.cuboid(def.hx, P.ferry.gate / 2, 0.05).setTranslation(at.x, at.y + P.ferry.gate / 2, z).setCollisionGroups(GROUPS.env));
          this.sim.envColliders.set(g.handle, 'floor');
          return g;
        };
        const [a, b] = [def.stops[0]!, def.stops[def.stops.length - 1]!];
        gates.near.push(bank(a, a.z + def.hz + 0.15));
        gates.far.push(bank(b, b.z - def.hz - 0.15));
        this.setGates(r);
      }
      this.list.push(r);
      this.list.sort((a, b) => a.id - b.id);
      return body;
    });
  }

  remove(chunk: number): void {
    for (const r of this.list) {
      if (r.chunk !== chunk) continue;
      for (const c of [r.gates?.near.at(-1), r.gates?.far.at(-1)]) // the ones on the banks belong to no body
        if (c) {
          this.sim.envColliders.delete(c.handle);
          this.sim.world.removeCollider(c, false);
        }
      for (const [id, on] of this.riding) if (on === r) this.riding.delete(id);
    }
    this.list = this.list.filter((r) => r.chunk !== chunk);
  }

  /** Everything back to how it stands with nobody near (a restart from a checkpoint). */
  reset(): void {
    this.flight = null;
    this.flying = null;
    this.riding.clear();
    this.wet.clear();
    this.remark = 0;
    for (const r of this.list) {
      r.late = 0;
      r.state = restState(r.def);
      r.w = 0;
      r.tipped = false;
      r.prevA = r.state.a;
      r.v = { x: 0, y: 0, z: 0 };
      r.prevV = { x: 0, y: 0, z: 0 };
      this.place(r);
      this.setGates(r);
    }
  }

  /** Put the body where its state says, at once (restart; guests, for every snapshot). */
  place(r: PlatformRuntime): void {
    const pose = platformPose(r.def, r.state.a);
    r.body.setTranslation(pose.p, false);
    r.body.setRotation(pose.q, false);
    r.track.p = r.track.prevP = pose.p;
    r.track.q = r.track.prevQ = pose.q;
  }

  // ───────────────────────────── questions ─────────────────────────────

  zoneAt(z: number, margin = 0): PlatformZone | undefined {
    return this.zones.find((m) => z < m.z0 + margin && z > m.z1 - margin);
  }
  near(z: number, margin = 4): boolean {
    return this.zones.length > 0 && !!this.zoneAt(z, margin);
  }
  find(name: string): PlatformRuntime | undefined {
    return this.list.find((r) => r.def.name === name);
  }
  /** Over (or in) the water. */
  overPond(x: number, z: number): boolean {
    return Math.abs(x) < 9 && this.ponds.some((p) => z < p.z0 && z > p.z1);
  }
  /** Height of whatever one can stand on at (x, z): ground, ramp, plank, bed or deck. Null over open water. */
  groundAt(x: number, z: number, from: number): number | null {
    if (!this.ponds.length && !this.list.length) return 0;
    const hit = this.sim.world.castRay(new RAPIER.Ray({ x, y: from, z }, { x: 0, y: -1, z: 0 }), 8, true, undefined, GROUPS.envQuery);
    const y = hit ? from - hit.timeOfImpact : 0;
    return y < P.pond.bottom / 2 ? null : y;
  }
  /** Floor under the chair, for the one carrier who holds up an end while the other is missing. */
  floorUnderChair(): number {
    const c = this.sim.chair.translation();
    return this.near(c.z, 3) ? (this.groundAt(c.x, c.z, c.y) ?? 0) : 0;
  }
  /** Is the platform under this body, close enough to stand on it? */
  private on(r: PlatformRuntime, at: Vec3, feet: number, spare = 0.05): boolean {
    const top = platformTop(r.def, r.state.a, at.x, at.z, spare);
    return top !== null && at.y - feet > top - 0.35 && at.y - feet < top + 0.3;
  }
  /** Everybody who holds the chair, and the chair, well inside the edges. */
  private aboard(r: PlatformRuntime, inside: number): boolean {
    const { sim } = this;
    const c = sim.chair.translation();
    if (sim.carriers().length < Math.min(2, sim.players.length) || platformTop(r.def, r.state.a, c.x, c.z, -0.25) === null) return false;
    return sim.carriers().every((p) => {
      const b = p.body.translation();
      return platformTop(r.def, r.state.a, b.x, b.z, -inside) !== null && this.on(r, b, FEET);
    });
  }
  /** Teammates who are not aboard: worth waiting for, though not for ever. */
  private missing(r: PlatformRuntime): number {
    return this.sim.players.filter((p) => !p.handle && !this.on(r, p.body.translation(), FEET, 0.1)).length;
  }
  /** Standing on something that is moving, about to move, or in the air: stand still and keep her level. */
  hold(): boolean {
    if (this.airborne) return true;
    const c = this.sim.chair.translation();
    return this.list.some((r) => (r.def.type === 'ferry' && (r.state.phase === FERRY.leaving || r.state.phase === FERRY.riding) || r.def.type === 'tramp' && r.state.phase === TRAMP.charging) && platformTop(r.def, r.state.a, c.x, c.z) !== null);
  }
  /** The chair is unsettled by a platform now or in a moment: bots brace. */
  brace(): boolean {
    if (this.flight) return true;
    const c = this.sim.chair.translation();
    return this.list.some((r) => {
      if (platformTop(r.def, r.state.a, c.x, c.z) === null) return false;
      return r.def.type === 'seesaw' ? Math.abs(r.w) > 0.12 : r.def.type === 'tramp' ? r.state.phase === TRAMP.charging : r.state.phase === FERRY.leaving || r.state.phase === FERRY.riding;
    });
  }
  /** m from this body to a gate on the near bank that is shut, or null: somebody ought to stop. */
  gateAhead(at: Vec3): number | null {
    for (const r of this.list) {
      if (r.def.type !== 'ferry' || r.state.phase === FERRY.boarding) continue;
      const gate = r.def.stops[0]!.z + r.def.hz + 0.15;
      const d = at.z - T.player.radius - gate;
      if (d > -0.3 && d < 3) return d;
    }
    return null;
  }
  /** A carrier without a handle who has water between them and the chair and no way over. */
  leftBehind(p: SimPlayer): boolean {
    if (p.handle || !this.ponds.length) return false;
    const c = this.sim.chair.translation();
    const b = p.body.translation();
    return this.ponds.some((w) => b.z > w.z0 - 0.4 && b.z < w.z0 + 6 && c.z < w.z0 - 0.4 && Math.abs(b.z - c.z) > 2.4);
  }

  // ───────────────────────────── moving ─────────────────────────────

  /** First thing in a step: work out where every platform goes. */
  move(dt: number): void {
    if (!this.list.length) return;
    for (const r of this.list) {
      r.prevA = r.state.a;
      r.prevV = r.v;
      const before = r.def.type === 'ferry' ? ferryAt(r.def, r.state.a) : null;
      if (r.def.type === 'seesaw') this.tip(r, r.def, dt);
      else if (r.def.type === 'tramp') this.press(r, r.def, dt);
      else this.sail(r, r.def, dt);
      if (before) {
        const now = ferryAt(r.def as FerryDef, r.state.a);
        r.v = { x: (now.x - before.x) / dt, y: (now.y - before.y) / dt, z: (now.z - before.z) / dt };
      }
      const pose = platformPose(r.def, r.state.a);
      r.body.setNextKinematicTranslation(pose.p);
      r.body.setNextKinematicRotation(pose.q);
    }
  }

  /** Weight × distance from the hinge, a brake, a limit. */
  private tip(r: PlatformRuntime, d: SeesawDef, dt: number): void {
    const { sim } = this;
    const S = P.seesaw;
    const roll = d.axis === 'roll';
    const K = roll ? S.side : S;
    const carriers = sim.carriers().length;
    const chair = 45;
    let turn = 0;
    let load = 0;
    const add = (at: Vec3, kg: number) => {
      const s = Math.max(-1, Math.min(1, roll ? (at.x - d.x) / d.hx : (d.z - at.z) / d.hz));
      turn += kg * s;
      load += kg;
    };
    const c = sim.chair.translation();
    for (const p of sim.players) {
      const b = p.body.translation();
      if (!this.on(r, b, FEET)) continue;
      // who holds the chair leans on it: that part of their weight, and the chair's, acts where the chair is. Otherwise three
      // carriers (two behind, one in front) would have to stand far past the middle before it tips.
      const lean = p.handle ? S.share * T.player.mass : 0;
      add(b, T.player.mass - lean);
      if (p.handle) add(c, lean + chair / carriers);
    }
    if (!carriers && this.on(r, c, T.chair.restHeight)) add(c, chair);
    const team = sim.players.length * T.player.mass + chair;
    // nobody (or only one) is carrying: it comes back level, or the step at its low end would keep a loose teammate away for ever
    if (roll && carriers < Math.min(2, sim.players.length)) turn = 0;
    const full = load / team;
    // the emptier it is, the more it wants to go back; tipping sideways it always does
    const back = roll ? S.side.spring : S.spring * (1 - Math.min(1, full * 2));
    let w = r.w + (-K.push * (turn / team) - K.damp * r.w + back * (d.rest - r.state.a)) * dt;
    w = Math.max(-S.maxSpeed, Math.min(S.maxSpeed, w));
    // brake before the end of its travel, so it lands instead of slamming
    const room = w > 0 ? d.max - r.state.a : r.state.a + d.max;
    if (room < S.buffer * 4) w = Math.sign(w) * Math.min(Math.abs(w), S.maxSpeed * Math.max(0.08, room / (S.buffer * 4)));
    const a = Math.max(-d.max, Math.min(d.max, r.state.a + w * dt));
    r.w = (a - r.state.a) / dt;
    if (!r.tipped && !roll && full > 0.3 && r.state.a > 0 && a <= 0) {
      r.tipped = true;
      sim.say('seesaw');
      sim.events.emit('platform', { what: 'tip', name: d.name });
    }
    if (roll && full > 0.5 && Math.abs(a) > d.max * 0.55) sim.say('seesaw');
    r.state = { a, phase: full > 0.05 ? 1 : 0, t: 0 };
  }

  private press(r: PlatformRuntime, d: TrampDef, dt: number): void {
    const { sim } = this;
    const B = P.tramp;
    const s = { ...r.state };
    const team = this.aboard(r, 0.05);
    const anybody = sim.players.some((p) => this.on(r, p.body.translation(), FEET, 0.1)) || (this.on(r, sim.chair.translation(), T.chair.restHeight, 0.1));
    if (s.phase === TRAMP.idle) {
      s.a += (Math.min(1, sim.players.filter((p) => this.on(r, p.body.translation(), FEET)).length / sim.players.length) * B.settle - s.a) * Math.min(1, dt * 8);
      r.late = team ? r.late + dt : 0;
      if (team && !this.flight && (!this.missing(r) || r.late > B.wait)) {
        s.phase = TRAMP.charging;
        s.t = 0;
        r.late = 0;
        sim.events.emit('platform', { what: 'charge', name: d.name });
      }
    } else if (s.phase === TRAMP.charging) {
      s.t += dt;
      s.a = B.settle + (1 - B.settle) * ease(s.t, d.charge);
      if (!team && s.t < d.charge * 0.6) {
        s.phase = TRAMP.idle; // somebody stepped or fell off: nobody is thrown without the others
        s.t = 0;
      } else if (s.t >= d.charge) {
        if (team) this.launch(r, d);
        s.phase = team ? TRAMP.spent : TRAMP.idle;
        s.t = 0;
      }
    } else {
      s.a = Math.max(0, s.a - dt / B.release);
      s.t = anybody || this.flight ? 0 : s.t + dt; // one throw per visit
      if (s.t > B.again) s.phase = TRAMP.idle;
    }
    r.state = s;
  }

  /** Everybody holding the chair, everybody else on the bed, and the chair: one speed, at one moment. */
  private launch(r: PlatformRuntime, d: TrampDef): void {
    const { sim } = this;
    const B = P.tramp;
    const c = sim.chair.translation();
    const riders = sim.players.filter((p) => p.handle || this.on(r, p.body.translation(), FEET, 0.1));
    const feet = Math.min(...riders.map((p) => p.body.translation().y - FEET));
    const time = flightTime(d.up, feet, d.to.y);
    const v = { x: (d.to.x - c.x) / time, z: (d.to.z - c.z) / time };
    const l = Math.hypot(v.x, v.z);
    if (l > B.maxAcross) (v.x *= B.maxAcross / l), (v.z *= B.maxAcross / l);
    for (const p of riders) {
      p.body.setLinvel({ x: v.x, y: d.up, z: v.z }, true);
      p.onGround = false;
      p.jumpTimer = 0.4;
      p.stun = 0;
      p.stumble = 0;
    }
    sim.chair.setLinvel({ x: v.x, y: d.up, z: v.z }, true);
    // off the middle she turns with it; level and steady she hardly does
    const steady = sim.carriers().filter((p) => p.input.stabilise).length / Math.max(1, sim.carriers().length);
    const k = this.strength('tramp') * d.wild * (1 - (1 - B.steady) * steady);
    const w = sim.chair.angvel();
    const across = Math.hypot(v.x, v.z) || 1;
    sim.chair.setAngvel({
      x: w.x * 0.3 + (B.spin * (-v.z / across) * 0.8 + ((c.z - d.z) / d.hz) * B.spinOff) * k,
      y: w.y * 0.3,
      z: w.z * 0.3 + (B.spin * 0.6 * (d.to.x > d.x ? -1 : d.to.x < d.x ? 1 : Math.sign(c.x - d.x) || 1) - ((c.x - d.x) / d.hx) * B.spinOff) * k,
    }, true);
    this.flight = { name: d.name, t: 0, T: time, v, to: d.to, riders: new Set(riders.map((p) => p.id)) };
    sim.say('takeOff');
    sim.grandma.mood = 'SCARED';
    sim.grandma.moodTimer = time * 0.35;
    sim.events.emit('platform', { what: 'launch', name: d.name, up: d.up });
  }

  private sail(r: PlatformRuntime, d: FerryDef, dt: number): void {
    const { sim } = this;
    const F = P.ferry;
    const last = d.stops.length - 1;
    const s = { ...r.state, t: r.state.t + dt };
    const go = (phase: number) => ((s.phase = phase), (s.t = 0));
    const c = sim.chair.translation();
    const dock = d.stops[0]!.z + d.hz;
    const empty = () => !sim.players.some((p) => platformTop(d, r.state.a, p.body.translation().x, p.body.translation().z, 0.5) !== null) && platformTop(d, r.state.a, c.x, c.z, 0.5) === null;
    switch (s.phase) {
      case FERRY.away:
        if (c.z > dock && c.z < dock + F.call && empty() && !this.under(d)) go(FERRY.coming);
        break;
      case FERRY.coming: {
        s.a = this.back(d, s.t * F.hurry);
        if (s.a <= 0) (s.a = 0), go(FERRY.boarding);
        break;
      }
      case FERRY.boarding: {
        const all = this.aboard(r, F.inside);
        if (s.t > 0.5 && c.z - dock < 3) sim.say('board');
        r.late = all ? r.late + dt : 0;
        if (all && r.late > F.settle && (!this.missing(r) || r.late > F.wait)) {
          r.late = 0;
          go(FERRY.leaving);
          sim.events.emit('platform', { what: 'bell', name: d.name });
        }
        break;
      }
      case FERRY.leaving:
        if (!this.aboard(r, 0)) go(FERRY.boarding);
        else if (s.t >= F.bell) {
          go(FERRY.riding);
          sim.say('allAboard');
          sim.events.emit('platform', { what: 'depart', name: d.name });
        }
        break;
      case FERRY.riding: {
        s.a = this.out(d, s.t);
        if (s.a >= last) {
          go(FERRY.arrived);
          sim.events.emit('platform', { what: 'arrive', name: d.name });
        }
        break;
      }
      case FERRY.arrived:
        if (!empty()) s.t = 0;
        else if (s.t > 1.5) go(FERRY.away);
        break;
    }
    const was = r.state.phase;
    r.state = s;
    if (was !== s.phase) this.setGates(r);
  }

  /** Place along the stops after t seconds of the ride. */
  private out(d: FerryDef, t: number): number {
    const last = d.stops.length - 1;
    for (let i = 0; i < last; i++) {
      if (t < d.legs[i]!) return i + ease(t, d.legs[i]!);
      t -= d.legs[i]!;
      if (i < last - 1) {
        if (t < P.ferry.pause) return i + 1;
        t -= P.ferry.pause;
      }
    }
    return last;
  }

  /** …and of the way back, empty. Stops come in the other order. */
  private back(d: FerryDef, t: number): number {
    for (let i = d.legs.length - 1; i >= 0; i--) {
      if (t < d.legs[i]!) return i + 1 - ease(t, d.legs[i]!);
      t -= d.legs[i]!;
      if (i > 0) {
        if (t < P.ferry.pause) return i;
        t -= P.ferry.pause;
      }
    }
    return 0;
  }

  /** Somebody stands where a lift is about to come down. */
  private under(d: FerryDef): boolean {
    const low = d.stops[0]!;
    return d.stops.some((s) => s.y > low.y + 0.3) && this.sim.players.some((p) => {
      const b = p.body.translation();
      return Math.abs(b.x - low.x) < d.hx + 0.5 && Math.abs(b.z - low.z) < d.hz + 0.9 && b.y < 1.6;
    });
  }

  /** Open only where a deck lies against the bank and people may get on or off. */
  setGates(r: PlatformRuntime): void {
    if (!r.gates) return;
    for (const g of r.gates.near) g.setEnabled(r.state.phase !== FERRY.boarding);
    for (const g of r.gates.far) g.setEnabled(r.state.phase !== FERRY.arrived);
  }

  // ───────────────────────────── the people on it ─────────────────────────────

  /**
   * The frame of reference this carrier's legs work in: `was` is taken off their speed before the legs do their work and `now`
   * is put back after it. `slip` is a push downhill; `walk` scales how fast they can walk.
   */
  ride(p: SimPlayer): { was: Vec3; now: Vec3; slipX: number; slipZ: number; walk: number; air: boolean } | null {
    if (!this.list.length) return null;
    if (this.flight?.riders.has(p.id)) {
      const v = { x: this.flight.v.x, y: 0, z: this.flight.v.z };
      return { was: v, now: v, slipX: 0, slipZ: 0, walk: P.tramp.steer / T.player.walkSpeed, air: true };
    }
    const b = p.body.translation();
    let on = this.list.find((r) => this.on(r, b, FEET));
    const last = this.riding.get(p.id);
    // a hop on a moving deck lands on the same planks
    if (!on && last?.def.type === 'ferry' && !p.onGround && platformTop(last.def, last.state.a, b.x, b.z) !== null) on = last;
    const zero = { x: 0, y: 0, z: 0 };
    if (!on) {
      this.riding.delete(p.id);
      return null;
    }
    const fresh = last !== on;
    this.riding.set(p.id, on);
    let [slipX, slipZ, walk] = [0, 0, 1];
    if (on.def.type === 'seesaw' && on.def.axis === 'roll') slipX = -Math.sin(on.state.a) * P.seesaw.side.slide * Math.sign(1);
    if (on.def.type === 'tramp' && on.state.phase === TRAMP.charging) {
      const c = this.sim.chair.translation();
      const pull = (d: number) => Math.max(-P.tramp.centre, Math.min(P.tramp.centre, d * 2.2));
      slipX = pull(on.def.x - c.x);
      slipZ = pull(on.def.z - c.z);
      walk = P.tramp.walk;
    }
    return { was: fresh ? zero : on.prevV, now: on.v, slipX, slipZ, walk, air: false };
  }

  /** Speed of the moving bridge this carrier stands on, or null. */
  deckSpeed(p: SimPlayer): Vec3 | null {
    const b = p.track.p;
    return this.list.find((r) => r.def.type === 'ferry' && r.state.phase === FERRY.riding && this.on(r, b, FEET))?.v ?? null;
  }

  /** How much of its shaking a platform passes on to the chair: difficulty, team size, and less the further she leans already. */
  private strength(of: PlatformDef['type']): number {
    const { sim } = this;
    const { full, none } = P.edge;
    return P.scale[sim.difficulty] * (1 + P.crew[of] * Math.max(0, sim.carriers().length - 2)) * Math.max(0, Math.min(1, (none - sim.tiltDeg) / (none - full)));
  }

  /** After the carrying forces: what the movement does to the chair itself. */
  apply(dt: number): void {
    const { sim } = this;
    const { chair } = sim;
    if (this.flight) {
      this.flight.t += dt;
      if (this.flight.t > this.flight.T * 0.35 && sim.grandma.moodTimer <= dt && sim.tiltDeg < 20) {
        sim.grandma.mood = 'CELEBRATING'; // …and then she likes it
        sim.grandma.moodTimer = this.flight.T * 0.65 + 0.5;
      }
      this.cushion();
      return;
    }
    if (!this.list.length || !sim.carriers().length || sim.grandma.fallen) return;
    const c = chair.translation();
    const [onDeck, onPlank] = [this.strength('ferry'), this.strength('seesaw')];
    const steady = sim.carriers().filter((p) => p.input.stabilise).length / sim.carriers().length;
    for (const r of this.list) {
      if (platformTop(r.def, r.state.a, c.x, c.z, 0.2) === null) continue;
      if (r.def.type === 'ferry' && (r.state.phase === FERRY.riding)) {
        const ax = (r.v.x - r.prevV.x) / dt;
        const az = (r.v.z - r.prevV.z) / dt;
        const f = onDeck * r.def.wild * (1 - (1 - P.ferry.leanSteady) * steady);
        chair.addTorque({ x: -az * f * P.ferry.lean, y: 0, z: ax * f * P.ferry.leanSide }, true);
        if (Math.hypot(ax, az) > 0.5) sim.notePlatform('ride');
      } else if (r.def.type === 'seesaw' && Math.abs(r.w) > 0.02) {
        const f = (r.def.axis === 'pitch' ? P.seesaw.kick : P.seesaw.kickSide) * onPlank * r.def.wild * (1 - (1 - P.seesaw.kickSteady) * steady) * r.w;
        chair.addTorque(r.def.axis === 'pitch' ? { x: f, y: 0, z: 0 } : { x: 0, y: 0, z: f }, true);
        if (Math.abs(r.w) > 0.1) sim.notePlatform('seesaw');
      }
    }
  }

  /** The way down: everybody and the chair are braked together, so nobody arrives before the others. */
  private cushion(): void {
    const f = this.flight!;
    const riders = this.sim.players.filter((p) => f.riders.has(p.id));
    const v = this.sim.chair.linvel();
    if (!riders.length || v.y >= 0) return;
    const above = Math.min(...riders.map((p) => p.body.translation().y - FEET)) - f.to.y;
    const most = fallSpeed(-100, above);
    for (const b of [this.sim.chair, ...riders.map((p) => p.body)]) {
      const u = b.linvel();
      if (u.y < most) b.setLinvel({ x: u.x, y: most, z: u.z }, true);
    }
  }

  /** After the world has moved: landings and wet feet. */
  after(dt: number): void {
    const { sim } = this;
    const f = this.flight;
    if (f && (f.t > f.T + 0.8 || (f.t > 0.3 && sim.players.filter((p) => f.riders.has(p.id)).every((p) => p.onGround)))) {
      this.flight = null;
      sim.notePlatform('landing');
      sim.landed(f.to.next);
      if (!f.to.next) this.remark = 1.5; // let her finish the sentence from up there
      sim.events.emit('platform', { what: 'land', name: f.name });
    }
    for (const r of this.list) for (const c of r.sides) if (c.isEnabled() === !!this.flight) c.setEnabled(!this.flight); // out over the side is where an angled one throws
    if (this.remark > 0 && (this.remark -= dt) <= 0 && !sim.grandma.emergency) sim.say('touchDown');
    if (!this.ponds.length) return;
    for (const p of sim.players) {
      const b = p.body.translation();
      const since = this.wet.get(p.id);
      if (since === undefined) {
        if (!f && b.y - FEET < P.pond.splash && this.overPond(b.x, b.z)) {
          this.wet.set(p.id, 0);
          sim.notePlatform('pond', p.id);
          if (p.handle) sim.release(p, 'stretch');
          p.regrabLock = P.pond.back + P.pond.lock;
          p.stun = P.pond.back;
          sim.say('duckPond');
          sim.events.emit('platform', { what: 'splash', name: 'pond', playerId: p.id });
        }
      } else if (since + dt > P.pond.back) {
        this.wet.delete(p.id);
        this.fishOut(p);
      } else this.wet.set(p.id, since + dt);
    }
    const c = sim.chair.translation();
    if (c.y < 0 && this.overPond(c.x, c.z)) sim.chairInPond();
  }

  /** The ducks bring a wet carrier back beside the chair, or to the nearest bank when there is no room. */
  private fishOut(p: SimPlayer): void {
    const { sim } = this;
    const c = sim.chair.translation();
    const ids = (['RL', 'RR', 'FL', 'FR'] as HandleId[]).filter((h) => sim.isHandleFree(h)).sort((a, b) => dist(sim.standSpot(a), p) - dist(sim.standSpot(b), p));
    const spots: Vec3[] = [...ids.map((h) => sim.standSpot(h)), { x: c.x, y: 0, z: c.z + 1.9 }, { x: c.x, y: 0, z: c.z - 1.9 }];
    const pond = this.ponds.find((w) => c.z < w.z0 + 1 && c.z > w.z1 - 1) ?? this.ponds[0]!;
    spots.push({ x: c.x, y: 0, z: pond.z0 + 1.6 });
    for (const s of spots) {
      const y = this.groundAt(s.x, s.z, Math.max(c.y + 0.6, 1));
      if (y === null || sim.players.some((q) => q !== p && Math.hypot(q.body.translation().x - s.x, q.body.translation().z - s.z) < 0.6)) continue;
      const r = this.list.find((x) => platformTop(x.def, x.state.a, s.x, s.z) !== null);
      if (r) {
        // well inside, or the next step is back into the water
        const m = platformPose(r.def, r.state.a).p;
        s.x = Math.max(m.x - r.def.hx + 0.6, Math.min(m.x + r.def.hx - 0.6, s.x));
        s.z = Math.max(m.z - r.def.hz + 0.6, Math.min(m.z + r.def.hz - 0.6, s.z));
      }
      p.body.setTranslation({ x: s.x, y: y + FEET + 0.25, z: s.z }, true);
      p.body.setLinvel(r ? { x: r.v.x, y: 1.5, z: r.v.z } : { x: 0, y: 1.5, z: 0 }, true);
      p.track.prevP = p.track.p = { ...p.body.translation() };
      p.stun = 0;
      sim.events.emit('platform', { what: 'back', name: 'pond', playerId: p.id });
      return;
    }
    this.wet.set(p.id, P.pond.back - 0.3); // no room anywhere yet: a little longer with the ducks
  }
}

const dist = (a: Vec3, p: SimPlayer) => Math.hypot(a.x - p.body.translation().x, a.z - p.body.translation().z);
