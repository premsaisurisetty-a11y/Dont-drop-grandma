import { TUNING as T } from '../config/tuning';
import type { Vec3 } from '../core/types';
import {
  HEAD_CORE, SWEEP_RADIUS, beltVelocity, cannonState, hammerHeads, jetLine, jetOffset, onBelt, wetness,
  type HammerDef, type HammerHead, type MachineFamily, type MachineSet, type MachineZone,
} from '../maps/Machines';
import { rotate, type SimPlayer, type Simulation } from './Simulation';

const M = T.machines;

/** Closest points of two straight segments. */
function closest(a: Vec3, b: Vec3, c: Vec3, d: Vec3): { p: Vec3; q: Vec3; dist: number } {
  const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const v = { x: d.x - c.x, y: d.y - c.y, z: d.z - c.z };
  const w = { x: a.x - c.x, y: a.y - c.y, z: a.z - c.z };
  const uu = u.x * u.x + u.y * u.y + u.z * u.z;
  const vv = v.x * v.x + v.y * v.y + v.z * v.z;
  const uv = u.x * v.x + u.y * v.y + u.z * v.z;
  const uw = u.x * w.x + u.y * w.y + u.z * w.z;
  const vw = v.x * w.x + v.y * w.y + v.z * w.z;
  const clamp = (k: number) => Math.max(0, Math.min(1, k));
  const den = uu * vv - uv * uv;
  let s = den > 1e-9 ? clamp((uv * vw - vv * uw) / den) : 0;
  const r = vv > 1e-9 ? clamp((uv * s + vw) / vv) : 0;
  s = uu > 1e-9 ? clamp((uv * r - uw) / uu) : 0;
  const p = { x: a.x + u.x * s, y: a.y + u.y * s, z: a.z + u.z * s };
  const q = { x: c.x + v.x * r, y: c.y + v.y * r, z: c.z + v.z * r };
  return { p, q, dist: Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) };
}

interface Touch {
  /** from the hammer towards whoever it touches, flat on the ground */
  n: { x: number; z: number };
  at: Vec3;
  gap: number; // m between the surfaces, negative when pressed in
  head: boolean;
  /** how fast the foam moves at that point */
  v: Vec3;
}

/** The part of a hammer nearest to an upright or lying bar of the given radius. */
function touchOf(h: HammerHead, a: Vec3, b: Vec3, radius: number): Touch {
  const H = M.hammer;
  const e = { x: h.dir.x * HEAD_CORE, y: h.dir.y * HEAD_CORE, z: h.dir.z * HEAD_CORE };
  const head = closest({ x: h.c.x - e.x, y: h.c.y - e.y, z: h.c.z - e.z }, { x: h.c.x + e.x, y: h.c.y + e.y, z: h.c.z + e.z }, a, b);
  const handle = closest(h.hub, h.c, a, b);
  const gapHead = head.dist - H.headRadius - radius;
  const gapHandle = handle.dist - H.handleRadius - radius;
  const isHead = gapHead <= gapHandle;
  const c = isHead ? head : handle;
  let nx = c.q.x - c.p.x;
  let nz = c.q.z - c.p.z;
  const l = Math.hypot(nx, nz);
  if (l < 1e-4) [nx, nz] = [h.dir.x, h.dir.z];
  else [nx, nz] = [nx / l, nz / l];
  // the further out along the handle, the faster
  const arm = Math.hypot(h.c.x - h.hub.x, h.c.y - h.hub.y, h.c.z - h.hub.z);
  const k = isHead ? 1 : Math.hypot(c.p.x - h.hub.x, c.p.y - h.hub.y, c.p.z - h.hub.z) / arm;
  const s = h.speed * k;
  return { n: { x: nx, z: nz }, at: c.p, gap: Math.min(gapHead, gapHandle), head: isHead, v: { x: h.dir.x * s, y: h.dir.y * s, z: h.dir.z * s } };
}

/**
 * What the Endless machines do to people and to the chair. Runs inside the fixed 60 Hz step on the host only:
 * clients see the results in the snapshots, and see the machines themselves because those follow the shared clock.
 */
export class MachineForces {
  /** each carrier's share of the belt under their feet (m/s), picked up and lost smoothly */
  private carried = new Map<SimPlayer, { x: number; z: number }>();
  private hitAt = new Map<string, number>();
  private closestPass = new Map<HammerDef, number>();
  private lastTouch = -Infinity;
  private lastSoak = -Infinity;
  /** when water last ran over each carrier (or 'chair'): a new soaking starts after a dry second */
  private wetSince = new Map<SimPlayer | 'chair', number>();
  private mercyUntil = -Infinity;
  private greeted = new Map<MachineZone, number>();

  constructor(private sim: Simulation) {
    sim.events.on('caught', () => this.spare());
  }

  /** One mishap must not become three: for a moment machines push much less. */
  spare(): void {
    this.mercyUntil = this.sim.realTime + this.sim.impact.mercy.seconds;
  }

  /** How hard anything here may push right now. */
  private get power(): number {
    const { sim } = this;
    const spared = sim.grandma.emergency || sim.realTime < this.mercyUntil;
    return sim.impactScale * (spared ? sim.impact.mercy.share : 1);
  }

  /** What reaches the chair in spite of all the hands on it. */
  private get crew(): number {
    return (1 + this.sim.impact.crew * Math.max(0, this.sim.carriers().length - 2)) * this.edge;
  }
  /**
   * Fades from 1 to 0 as the chair tips: a machine can bring her to the edge, where there is a moment to save her, but it
   * never throws her straight out.
   */
  private get edge(): number {
    const { full, none } = this.sim.impact.edge;
    return Math.max(0, Math.min(1, (none - this.sim.tiltDeg) / (none - full)));
  }

  /** A machine has just knocked this one over. */
  private felled = new Map<SimPlayer, number>();
  /** …or a toy truck has. */
  knockedDown(p: SimPlayer): void {
    this.felled.set(p, this.sim.realTime);
  }
  /** Nobody can catch Grandma who isn't holding on: the window all but waits while every human is getting up again. */
  catchClock(): number {
    const { sim } = this;
    const people = sim.players.filter((p) => !p.isAI);
    return people.length && people.every((p) => !p.handle && sim.realTime - (this.felled.get(p) ?? -Infinity) < 4) ? sim.impact.mercy.clock : 1;
  }

  reset(): void {
    this.felled.clear();
    this.wetSince.clear();
    this.mercyUntil = -Infinity;
    this.carried.clear();
    this.hitAt.clear();
    this.closestPass.clear();
    this.greeted.clear();
  }

  /** Belt speed under a point, or null when it isn't on one. */
  beltAt(p: Vec3): { x: number; z: number } | null {
    const sim = this.sim;
    for (const b of sim.machines.belts) if (onBelt(b, p.x, p.z)) return beltVelocity(b, sim.moverTime, sim.beltScale);
    return null;
  }

  /**
   * The belt's share of a carrier's speed. It is part of where their feet want to go, never a push that adds up,
   * so walking against it works and stepping off ends it. In the air there is no belt.
   */
  beltShare(p: SimPlayer, dt: number): { x: number; z: number } {
    let c = this.carried.get(p);
    if (!c) this.carried.set(p, (c = { x: 0, z: 0 }));
    const under = p.onGround ? this.beltAt(p.body.translation()) : null;
    const { digIn } = this.sim.impact.belt;
    const g = digIn < 1 && p.handle && p.input.stabilise && this.sim.grandma.emergency ? digIn : 1;
    const k = Math.min(1, M.belt.blend * dt);
    c.x += ((under?.x ?? 0) * g - c.x) * k;
    c.z += ((under?.z ?? 0) * g - c.z) * k;
    return p.onGround ? c : { x: 0, z: 0 };
  }

  /** The largest difference (m/s) between the belts under any two carriers: above T.machines.belt.shear they are pulled apart. */
  shear(): number {
    const v = this.sim.carriers().filter((p) => p.onGround).map((p) => this.beltAt(p.body.translation()) ?? { x: 0, z: 0 });
    let most = 0;
    for (const a of v) for (const b of v) most = Math.max(most, Math.hypot(a.x - b.x, a.z - b.z));
    return most;
  }

  /** Are two carriers on belts that run against each other? (stepping onto a belt one after the other is not that) */
  opposed(): boolean {
    const v = this.sim.carriers().filter((p) => p.onGround).map((p) => this.beltAt(p.body.translation())).filter((b) => b !== null);
    return v.some((a) => v.some((b) => a.x * b.x + a.z * b.z < -0.5));
  }

  /** Where this carrier has to walk to keep up with `other`, who may be standing on a different belt (m/s to add). */
  beltDifference(me: SimPlayer, other: SimPlayer): { x: number; z: number } {
    const a = (other.onGround && this.beltAt(other.body.translation())) || { x: 0, z: 0 };
    const b = (me.onGround && this.beltAt(me.body.translation())) || { x: 0, z: 0 };
    return { x: a.x - b.x, z: a.z - b.z };
  }

  /** 0..1 how wet the ground is under a point. */
  wetAt(p: Vec3): number {
    const sim = this.sim;
    let w = 0;
    for (const c of sim.machines.cannons) w = Math.max(w, wetness(c, sim.moverTime, sim.machineScale, p.x, p.z));
    return w;
  }

  /** The machine the chair is in or right in front of. */
  zoneAt(z: number, ahead = 0): MachineZone | undefined {
    return this.sim.machines.zones.find((m) => z < m.z0 + ahead && z > m.z1);
  }

  /** In a machine, just before it or still sorting yourselves out behind it? */
  near(z: number): boolean {
    return this.sim.machines.zones.some((m) => z < m.z0 + 4 && z > m.z1 - 9);
  }

  /** After the carriers have moved and before the physics step. */
  apply(dt: number): void {
    const { machines } = this.sim;
    if (!machines.zones.length) return;
    this.hammers(machines);
    this.belts();
    this.water(machines, dt);
    this.remarks();
  }

  // ── hammers ──
  private hammers({ hammers }: MachineSet): void {
    const sim = this.sim;
    const c = sim.chair.translation();
    const q = sim.chair.rotation();
    const world = (x: number, y: number, z: number): Vec3 => {
      const r = rotate(q, { x, y, z });
      return { x: c.x + r.x, y: c.y + r.y, z: c.z + r.z };
    };
    for (const d of hammers) {
      if (Math.abs(d.z - c.z) > SWEEP_RADIUS + 4) {
        this.closestPass.delete(d);
        continue;
      }
      let nearest = Infinity;
      for (const h of hammerHeads(d, sim.moverTime, sim.machineScale)) {
        for (const p of sim.players) {
          const pos = p.body.translation();
          const half = T.player.halfHeight;
          const t = touchOf(h, { x: pos.x, y: pos.y - half, z: pos.z }, { x: pos.x, y: pos.y + half, z: pos.z }, T.player.radius);
          nearest = Math.min(nearest, t.gap);
          if (t.gap < 0) this.hitCarrier(d, p, t);
        }
        // Grandma in her chair, and the two poles: foam gives way, so this is a push with a ceiling, not a wall
        if (sim.grandma.fallen) continue;
        const parts: [Vec3, Vec3, number][] = [[world(0, 0.1, 0.1), world(0, 1.05, 0.05), 0.4], [world(-0.55, 0, -1.2), world(-0.55, 0, 1.2), 0.05], [world(0.55, 0, -1.2), world(0.55, 0, 1.2), 0.05]];
        let deepest: Touch | null = null;
        for (const [a, b, r] of parts) {
          const t = touchOf(h, a, b, r);
          nearest = Math.min(nearest, t.gap);
          if (t.gap < 0 && (!deepest || t.gap < deepest.gap)) deepest = t;
        }
        if (deepest) this.pushChair(d, deepest);
      }
      this.watchPass(d, nearest);
    }
  }

  private hitCarrier(d: HammerDef, p: SimPlayer, t: Touch): void {
    const sim = this.sim;
    const H = sim.impact.hammer;
    const v = p.body.linvel();
    // never through the foam: at least as fast as it is moving, away from it
    const push = Math.max(0, t.v.x * t.n.x + t.v.z * t.n.z);
    const away = v.x * t.n.x + v.z * t.n.z;
    const least = push + Math.min(2, -t.gap * 8);
    if (away < least) p.body.setLinvel({ x: v.x + t.n.x * (least - away), y: v.y, z: v.z + t.n.z * (least - away) }, true);
    this.lastTouch = sim.realTime;
    const key = `${d.name}/${p.id}`;
    if (p.stun > 0 || sim.realTime - (this.hitAt.get(key) ?? -Infinity) < H.again) return;
    this.hitAt.set(key, sim.realTime);
    const speed = Math.hypot(t.v.x, t.v.z);
    const square = speed > 0.1 ? push / speed : 0;
    // square on, and coming at you: walking away from it takes the sting out
    const strength = square * (1 - H.closing + H.closing * Math.min(1, Math.max(0, push - away) / 2.4));
    const k = this.power;
    sim.noteHazard('hammer', p.id);
    if (t.head && strength > H.direct.from && speed > 1) {
      const D = H.direct;
      const felt = Math.max(0.75, k); // a knock is a knock, however merciful
      sim.knockPlayer(p, t.v.x + t.n.x * speed * 0.6, t.v.z + t.n.z * speed * 0.6, { speed: D.speed * felt, up: D.up * felt, stun: D.stun * Math.min(1, felt), gripLoss: D.gripLoss * felt, stumble: D.stumble, say: 'hammerHit' });
      if (p.handle) this.jolt(t.n, D.jolt * k, D.slide * k);
      this.knockedDown(p);
      this.spare();
    } else {
      const shove = strength > H.medium.from ? H.medium : H.light;
      const w = p.body.linvel();
      p.body.setLinvel({ x: w.x + t.n.x * shove.speed * k, y: w.y, z: w.z + t.n.z * shove.speed * k }, true);
      p.grip = Math.max(0, p.grip - shove.gripLoss * k);
      p.stumble = Math.max(p.stumble, shove.stumble);
      if (p.handle) this.jolt(t.n, shove.jolt * k, shove.slide * k);
      sim.events.emit('bonk', { playerId: p.id, hard: shove === H.medium });
      sim.say('hammerHit');
    }
  }

  /** What a hit on a carrier does to the chair through their arms: it rocks away from the blow. */
  private jolt(n: { x: number; z: number }, amount: number, slide: number): void {
    if (slide > 0) this.sim.slideGrandma(slide);
    if (amount > 0) this.sim.chair.applyTorqueImpulse({ x: n.z * amount * this.crew, y: 0, z: -n.x * amount * this.crew }, true);
  }

  private pushChair(d: HammerDef, t: Touch): void {
    const sim = this.sim;
    const H = sim.impact.hammer;
    const k = this.power;
    const v = sim.chair.velocityAtPoint(t.at);
    const closing = (t.v.x - v.x) * t.n.x + (t.v.z - v.z) * t.n.z;
    const f = k * this.crew * Math.min(H.foam.maxForce, -t.gap * H.foam.stiffness + Math.max(0, closing) * 60);
    sim.chair.addForceAtPoint({ x: t.n.x * f, y: 0, z: t.n.z * f }, { ...t.at, y: Math.max(t.at.y, sim.chair.translation().y + H.chest) }, true);
    this.lastTouch = sim.realTime;
    sim.noteHazard('hammer');
    const key = `${d.name}/chair`;
    if (sim.realTime - (this.hitAt.get(key) ?? -Infinity) < H.again) return;
    this.hitAt.set(key, sim.realTime);
    sim.bumpChair(H.chairSlip * k, 'hammerHit');
    if (sim.impact.flair > 0) sim.events.emit('walloped', {});
  }

  /** A hammer that came very close and is moving away again without having touched anyone. */
  private watchPass(d: HammerDef, gap: number): void {
    const best = this.closestPass.get(d) ?? Infinity;
    if (gap < best) return void this.closestPass.set(d, gap);
    if (gap < best + 0.9) return;
    this.closestPass.delete(d);
    if (best > 0 && best < M.hammer.nearMiss && this.sim.realTime - this.lastTouch > 1.5) this.sim.nearMiss('hammer', 'hammerMiss');
  }

  /** Is a hammer about to sweep over this spot within `seconds`? (bots step back out of it) */
  hammerThreat(p: Vec3, seconds: number): boolean {
    const sim = this.sim;
    for (const d of sim.machines.hammers) {
      if (Math.hypot(d.x - p.x, d.z - p.z) > SWEEP_RADIUS + 1) continue;
      for (let t = 0; t <= seconds; t += 0.15)
        for (const h of hammerHeads(d, sim.moverTime + t, sim.machineScale)) {
          const foot = { x: p.x, y: 0.4, z: p.z };
          if (touchOf(h, foot, { ...foot, y: 1.4 }, T.player.radius).gap < 0.15) return true;
        }
    }
    return false;
  }

  // ── belts ──
  private belts(): void {
    const sim = this.sim;
    if (!sim.machines.belts.length) return;
    // a chair standing on the belt rides along with it
    const c = sim.chair.translation();
    if (c.y < T.chair.restHeight + 0.12) {
      const b = this.beltAt(c);
      if (b) {
        const v = sim.chair.linvel();
        const m = sim.chair.mass();
        const B = M.belt;
        const cap = (a: number) => Math.max(-B.chairDragMax, Math.min(B.chairDragMax, a * B.chairDrag));
        sim.chair.addForce({ x: cap(b.x - v.x) * m, y: 0, z: cap(b.z - v.z) * m }, true);
      }
    }
    // whoever has to fight the belt lets their end sag; whoever is carried along holds it high. On the same belt it evens out
    const team = sim.carriers();
    if (team.length > 1 && !sim.grandma.fallen) {
      const pull = team.map((p) => {
        const s = this.carried.get(p);
        return s && p.onGround ? s.z + 0.5 * Math.abs(s.x) : 0;
      });
      const mean = pull.reduce((a, b) => a + b, 0) / pull.length;
      const dip = sim.impact.belt.dip * this.power * this.edge;
      team.forEach((p, i) => sim.chair.addForceAtPoint({ x: 0, y: (mean - pull[i]!) * dip, z: 0 }, sim.handleWorld(p.handle!), true));
    }
    const B = sim.impact.belt;
    const under = team.length > 1 && !sim.grandma.fallen && B.lurch > 0 ? this.beltAt(c) : null;
    if (under) {
      // rocking with the clock, never against it: the same for everybody who meets this belt at this moment
      const k = B.lurch * this.power * this.edge * (0.55 + 0.45 * Math.sin(sim.moverTime * 4.2)) * (team.some((p) => p.input.stabilise) ? B.lurchSteady : 1);
      sim.chair.addTorque({ x: under.z * k, y: 0, z: -under.x * k }, true);
    }
    const over = this.shear() - M.belt.shear;
    if (over > 0) {
      sim.noteBelt();
      // stepping onto a belt one after the other only wobbles; two belts running against each other are the dangerous part
      if (B.tear > 0 && this.opposed()) sim.slideGrandma(B.tear * over * (team.some((p) => p.input.stabilise) ? B.tearSteady : 1) * this.power * T.fixedDt);
    }
  }

  // ── water ──
  private water({ cannons }: MachineSet, dt: number): void {
    const sim = this.sim;
    const W = M.water;
    const I = sim.impact.water;
    const power = this.power;
    const c = sim.chair.translation();
    let soaked = false;
    for (const d of cannons) {
      if (Math.abs(d.z - c.z) > 9) continue;
      const s = cannonState(d, sim.moverTime, sim.machineScale);
      if (s.power <= 0) continue;
      const { dir } = jetLine(d, s.angle);
      const strength = (p: Vec3, r: number) => {
        const o = jetOffset(d, s.angle, p.x, p.z);
        if (o.along < 0 || o.along > W.reach) return 0;
        return s.power * Math.max(0, Math.min(1, (W.radius + r - o.aside) / 0.25)) * (1 - 0.35 * (o.along / W.reach));
      };
      for (const p of sim.players) {
        const pos = p.body.translation();
        if (pos.y > 2.2) continue; // jumped clean over it
        const f = strength(pos, T.player.radius);
        if (f <= 0) continue;
        const steady = p.input.stabilise && !!p.handle;
        const k = f * power * (steady ? I.brace : 1);
        const v = p.body.linvel();
        const already = v.x * dir.x + v.z * dir.z;
        const add = Math.max(0, Math.min(I.push * k * dt, I.pushMax * k - already));
        p.body.setLinvel({ x: v.x + dir.x * add, y: v.y, z: v.z + dir.z * add }, true);
        if (p.handle) p.grip = Math.max(0, p.grip - I.gripDrain * k * sim.rules.grip * dt);
        sim.noteHazard('water', p.id);
        soaked = true;
        if (this.freshlyWet(p) && !steady) p.stumble = Math.max(p.stumble, I.stumble);
      }
      if (sim.grandma.fallen) continue;
      const f = strength(c, 0.4);
      if (f <= 0) continue;
      sim.noteHazard('water'); // before the slide, so the slide is put down to it
      const team = sim.carriers();
      const steady = team.filter((p) => p.input.stabilise).length;
      // everybody who steadies takes their share, so your Q matters even when a bot is already bracing
      const share = !steady ? 0 : I.braceTogether ? steady / team.length : 1;
      const braced = share === 1 ? I.braceChair : 1 - (1 - I.braceChair) * share;
      const F = I.chairForce * power * this.crew * f * braced;
      sim.slideGrandma(I.slip * power * f * braced * braced * dt);
      this.freshlyWet('chair');
      sim.chair.addForceAtPoint({ x: dir.x * F, y: 0, z: dir.z * F }, { x: c.x, y: c.y + I.chairHeight, z: c.z }, true);
      soaked = true;
    }
    if (soaked) {
      if (sim.realTime - this.lastSoak > 1.2) {
        sim.say('soaked');
        sim.scareGrandma(1);
      }
      this.lastSoak = sim.realTime;
    }
  }

  /** Notes that water runs over them, and says so to everybody when it has only just begun. */
  private freshlyWet(who: SimPlayer | 'chair'): boolean {
    const { sim } = this;
    const fresh = sim.realTime - (this.wetSince.get(who) ?? -Infinity) > 1;
    this.wetSince.set(who, sim.realTime);
    if (fresh) sim.events.emit('soaked', { playerId: who === 'chair' ? -1 : who.id });
    return fresh;
  }

  /** Grandma has something to say about where you are taking her: once per machine. */
  private remarks(): void {
    const sim = this.sim;
    const z = this.zoneAt(sim.chairTrack.p.z);
    if (!z || this.greeted.has(z) || !sim.carriers().length) return;
    const b = this.beltAt(sim.chairTrack.p);
    if (!b) return;
    this.greeted.set(z, sim.realTime);
    if (z.kind === 'beltSplit') sim.say('beltSplit');
    else if (z.kind === 'beltForward') sim.say('beltForward');
    else if (b.z > 0.5) sim.say('beltBack');
  }

  /** Water about to hit, or hitting, the ground close to the chair (bots brace, and so should you). */
  waterThreat(z: number, within = 2.6, seconds = 0.7): boolean {
    const sim = this.sim;
    return sim.machines.cannons.some((d) => {
      if (Math.abs(d.z - z) > within + (d.sweep ? 1.5 : 0)) return false;
      const s = cannonState(d, sim.moverTime, sim.machineScale);
      return s.power > 0 || (s.phase === 'pressure' && s.wait < seconds);
    });
  }
}

export type { MachineFamily };
