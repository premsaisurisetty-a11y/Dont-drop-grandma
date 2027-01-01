import { TUNING as T, type HandleId } from '../config/tuning';
import { emptyInput, type PlayerInput } from '../core/types';
import { ENDLESS_HALF } from '../maps/Endless';
import { GROUPS, RAPIER } from '../physics/PhysicsWorld';
import type { Simulation, SimPlayer } from '../sim/Simulation';

const DIAGONAL: Record<HandleId, HandleId> = { FL: 'RR', RR: 'FL', FR: 'RL', RL: 'FR' };
const ALL: HandleId[] = ['FR', 'FL', 'RR', 'RL'];

/**
 * A helpful-but-human AI carrier. It copies the leader's movement with a reaction delay (so it's
 * sometimes a beat late — that's the comedy) and produces a normal PlayerInput, exactly like a
 * remote player would. What keeps it from fighting the player:
 *   - it notices stops and reversals faster than starts (you feel those through the poles);
 *   - it drifts back into place around the chair instead of letting its lag add up;
 *   - it stops pushing when the leader is stuck, and waits when the leader is knocked off;
 *   - it steadies when you steady, and always (a beat late) in an emergency.
 * What keeps it funny: the delay, the odd daydream, and steadying only some of the time.
 */
export class AIPlayerController {
  private leaderAttachedFor = 0;
  private aloneFor = 0;
  private stabiliseRoll = 1;
  private rollTimer = 0;
  private seq = 0;
  private stuckFor = 0;
  private dreamIn: number;
  private dreaming = 0;
  private emergencyFor = 0;
  private emergencyDelay = 0;
  private beltFelt = { x: 0, z: 0 };
  private lopsidedFor = 0;
  private blockedFor = 0;
  /** empty-handed and something high in the way: first to `x`, then straight on until `z` */
  private detour: { x: number; z: number; for: number } | null = null;

  constructor(
    private sim: Simulation,
    readonly player: SimPlayer,
  ) {
    this.dreamIn = T.ai.dreamEvery * (0.6 + 0.4 * player.id);
  }

  private targetHandle(): HandleId {
    const leader = this.sim.leader;
    const taken = new Set(this.sim.players.filter((p) => p !== this.player && p.handle).map((p) => p.handle!));
    let pref: HandleId;
    if (leader.handle) pref = DIAGONAL[leader.handle];
    else {
      // diagonal of the handle nearest the leader
      const lp = leader.body.translation();
      let best: HandleId = 'RL';
      let bd = Infinity;
      for (const h of ALL) {
        const w = this.sim.handleWorld(h);
        const d = Math.hypot(w.x - lp.x, w.z - lp.z);
        if (d < bd) {
          bd = d;
          best = h;
        }
      }
      pref = DIAGONAL[best];
    }
    if (!taken.has(pref)) return pref;
    return ALL.find((h) => !taken.has(h)) ?? pref;
  }

  /** The leader's intended velocity as this bot perceives it: late, but quick to notice braking. */
  private perceived(dt: number): { x: number; z: number; steady: boolean } | null {
    const A = T.ai;
    const hist = this.sim.leader.velHistory;
    const latest = hist[hist.length - 1];
    if (!latest) return null;
    this.dreamIn -= dt;
    if (this.dreamIn <= 0) {
      this.dreaming = A.dreamFor;
      this.dreamIn = A.dreamEvery * (0.7 + 0.6 * this.sim.rng());
    }
    this.dreaming -= dt;
    const extra = this.dreaming > 0 ? A.dreamDelay : 0;
    const now = this.sim.realTime;
    const at = (delay: number) => hist.find((v) => v.t >= now - delay) ?? latest;
    const late = at(A.reactionDelay + extra);
    const soon = at(A.brakeDelay + extra);
    // slowing down, stopping or turning back?
    const sp = Math.hypot(late.x, late.z);
    const along = sp > 0.1 ? (soon.x * late.x + soon.z * late.z) / sp : sp;
    const pick = along < sp - 0.6 ? soon : late;
    return { x: pick.x, z: pick.z, steady: soon.steady };
  }

  think(dt: number): PlayerInput {
    const sim = this.sim;
    const A = T.ai;
    const me = this.player;
    const leader = sim.leader;
    const inp = emptyInput();
    inp.sequence = ++this.seq;
    inp.tick = sim.tick;
    if (me.stun > 0 || sim.grandma.fallen) return inp;

    this.leaderAttachedFor = leader.handle ? this.leaderAttachedFor + dt : 0;
    this.aloneFor = me.handle && !leader.handle ? this.aloneFor + dt : 0;
    this.rollTimer -= dt;
    if (this.rollTimer <= 0) {
      this.rollTimer = 1;
      this.stabiliseRoll = sim.rng();
    }

    if (!me.handle) {
      const h = this.targetHandle();
      const spot = sim.standSpot(h);
      const pos = me.body.translation();
      const way = sim.course === 'endless' ? this.wayRound(pos, spot, dt) : null; // (Story stays as it was)
      const dx = (way ?? spot).x - pos.x;
      const dz = (way ?? spot).z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3) {
        const k = d < 1 ? 1 : 1 / d;
        inp.moveX = dx * k;
        inp.moveZ = dz * k;
        inp.sprint = d > 2 && sim.carriers().length > 0; // hurry back to help
      }
      // join the leader, or grab back on after being knocked off while others still hold her
      const wanted = this.leaderAttachedFor > A.grabDelay || (me.lastRelease !== null && me.lastRelease !== 'manual' && sim.carriers().length > 0);
      if (wanted && !way && d < 0.9 && me.regrabLock <= 0) inp.grip = true;
      // the baskets are between me and the chair: hop back over them, or I'd stand against the far side for ever
      if (sim.course === 'endless' && (way || d > 0.9) && me.onGround && this.lowAhead(pos, { x: dx / d, y: 0, z: dz / d }, T.player.radius + 0.35)) inp.jump = true;
      if (sim.platforms.leftBehind(me) && this.seq % 40 === 0) inp.jump = true; // the chair is across the water: jump in, the ducks bring us over
      return inp;
    }

    // The two of us at the same end or on the same side: she leans over and nobody can hold that level, however hard they try.
    // Put her down for a moment and run round to the opposite corner. Only around the Endless machines: elsewhere the game
    // is as hard as it was (tests/integration/difficulty.test.ts guards that).
    const lopsided = sim.players.length === 2 && !!leader.handle && leader.handle !== DIAGONAL[me.handle];
    this.lopsidedFor = lopsided ? this.lopsidedFor + dt : 0;
    if (this.lopsidedFor > A.regroup && ((sim.impact.regroup && sim.machineForces.near(sim.chair.translation().z)) || sim.toyForces.near(sim.chair.translation().z))) {
      inp.grip = true;
      return inp;
    }

    // the leader is off the chair
    if (!leader.handle) {
      const knockedOff = leader.lastRelease === 'grip' || leader.lastRelease === 'stretch';
      if (this.aloneFor > (knockedOff ? A.holdForLeader : A.releaseAfterAlone)) inp.grip = true; // put her down
      else inp.stabilise = knockedOff; // hold her steady while they scramble back
      return inp;
    }

    // in the air, or on something that carries us: stand still and help to keep her level
    if (sim.platforms.flight) {
      inp.stabilise = this.stabiliseRoll < A.braceChance;
      return inp;
    }

    const seen = this.perceived(dt);
    let vx = seen?.x ?? 0;
    let vz = seen?.z ?? 0;
    const [goX, goZ] = [vx, vz]; // where the leader is taking us

    // the leader is pushing but going nowhere (furniture, a closed door): don't wrench the chair round them
    const lv = leader.body.linvel();
    const want = Math.hypot(vx, vz);
    const under = sim.machineForces.beltAt(leader.body.translation()) ?? { x: 0, z: 0 }; // being held back by a belt is not being stuck
    const got = want > 0.1 ? ((lv.x - under.x) * vx + (lv.z - under.z) * vz) / want : 0;
    this.stuckFor = want > 1 && got < want * 0.25 ? this.stuckFor + dt : 0;
    if (this.stuckFor > A.leaderStuck) {
      vx = lv.x;
      vz = lv.z;
    }

    // drift back into place around the chair, squared up to the route
    const [ex, ez] = this.formationError();
    let cx = ex * A.formationGain;
    let cz = ez * A.formationGain;
    const c = Math.hypot(cx, cz);
    if (c > A.formationMax) {
      cx *= A.formationMax / c;
      cz *= A.formationMax / c;
    }
    vx += cx;
    vz += cz;
    if (want < 0.5) vz += this.dodgeTraffic() + (this.dodgeHammer() || this.dodgeToy());
    // on a different belt from the leader: walk against the difference, so the chair isn't pulled in two
    const belt = sim.machineForces.beltDifference(me, leader);
    const feel = Math.min(1, dt / A.beltLag);
    this.beltFelt.x += (belt.x - this.beltFelt.x) * feel;
    this.beltFelt.z += (belt.z - this.beltFelt.z) * feel;
    vx += this.beltFelt.x;
    vz += this.beltFelt.z;
    // the bridge is not there yet: slow down in front of the gate, and hold back a leader who does not
    const gate = sim.platforms.gateAhead(me.body.translation()) ?? sim.platforms.gateAhead(sim.chair.translation());
    if (gate !== null) vz = Math.max(vz, -Math.max(0, gate - A.gateGap) * 2);

    const sp = Math.hypot(vx, vz);
    const leaderSprints = want > T.player.walkSpeed + 0.3;
    // only as much hurry as needed: a bot catching up jogs, it doesn't burn its grip
    inp.sprint = leaderSprints || sp > T.player.walkSpeed + 0.5;
    const top = inp.sprint ? T.player.sprintSpeed : T.player.walkSpeed;
    const k = sp > top ? 1 / sp : 1 / top;
    inp.moveX = vx * k;
    inp.moveZ = vz * k;

    // mimic a team jump (slightly late)
    const target = sim.realTime;
    if (leader.velHistory.some((v) => v.jumped && v.t >= target - A.mimicJumpLag - dt * 1.5 && v.t <= target - A.mimicJumpLag + dt * 0.5)) inp.jump = true;

    // look ahead for low obstacles and hop them, but only on the way over: a bot rocked about by a tilting chair is
    // not on its way, and hopping on the spot in front of a hurdle is what tips Grandma out
    const v = me.body.linvel();
    const speed = Math.hypot(v.x, v.z);
    const goingOver = want > 0.6 && v.x * goX + v.z * goZ > 0 && !sim.grandma.emergency;
    if (goingOver && speed > 0.6 && me.onGround && !sim.platforms.near(sim.chair.translation().z)) {
      const pos = me.body.translation();
      if (this.lowAhead(pos, { x: v.x / speed, y: 0, z: v.z / speed }, A.jumpProbe + T.player.radius)) inp.jump = true;
    }

    // steady with the leader, sometimes on its own when it gets wobbly, and always (a beat late) in an emergency
    if (sim.grandma.emergency) {
      if (this.emergencyFor === 0) this.emergencyDelay = A.emergencyReact[0] + sim.rng() * (A.emergencyReact[1] - A.emergencyReact[0]);
      this.emergencyFor += dt;
    } else this.emergencyFor = 0;
    inp.stabilise = !!seen?.steady || this.emergencyFor > this.emergencyDelay && this.emergencyFor > 0 || (sim.tiltDeg > 10 && this.stabiliseRoll < A.stabiliseChance)
      || (this.stabiliseRoll < A.braceChance && (sim.machineForces.waterThreat(me.body.translation().z) || sim.platforms.brace())); // brace before the water hits
    return inp;
  }

  /**
   * Straight to the chair is the way back, unless a stall or a wall stands in it: whoever pushes and gets nowhere looks for the nearest
   * place to pass. Null = straight on.
   */
  private wayRound(pos: { x: number; z: number }, spot: { x: number; z: number }, dt: number): { x: number; z: number } | null {
    const { sim, player: me } = this;
    if (this.detour) {
      const { x, z } = this.detour;
      const past = Math.abs(pos.z - z) < 0.3 || (spot.z - pos.z) * (z - pos.z) < 0;
      if ((this.detour.for -= dt) > 0 && !past) return Math.abs(pos.x - x) > 0.25 ? { x, z: pos.z } : { x, z };
      this.detour = null;
      this.blockedFor = 0;
    }
    const v = me.body.linvel();
    const far = Math.hypot(spot.x - pos.x, spot.z - pos.z) > 0.9;
    this.blockedFor = far && me.onGround && Math.hypot(v.x, v.z) < 0.5 && !sim.platforms.near(pos.z) ? this.blockedFor + dt : 0;
    if (this.blockedFor < T.ai.lookForWay) return null;
    this.blockedFor = 0;
    const ahead = Math.sign(spot.z - pos.z) || 1;
    const free = (x: number, z: number, dir: { x: number; y: number; z: number }, reach: number) => !sim.world.castRay(new RAPIER.Ray({ x, y: 0.9, z }, dir), reach, true, undefined, GROUPS.envQuery);
    const LONG = 2.5; // m: past a stall, with room for the body
    for (let k = 0.5; k < 2 * ENDLESS_HALF; k += 0.25)
      for (const side of [Math.sign(spot.x - pos.x) || 1, -(Math.sign(spot.x - pos.x) || 1)]) {
        const x = pos.x + side * k;
        if (Math.abs(x) > ENDLESS_HALF - 0.5 || !free(pos.x, pos.z, { x: side, y: 0, z: 0 }, k + 0.35)) continue;
        if ([-0.4, 0, 0.4].every((w) => free(x + w, pos.z, { x: 0, y: 0, z: ahead }, LONG))) {
          this.detour = { x, z: pos.z + ahead * LONG, for: 8 };
          return { x, z: pos.z };
        }
      }
    return null;
  }

  /** Something to hop over right ahead: it is there at shin height, and not at chest height. */
  private lowAhead(at: { x: number; z: number }, dir: { x: number; y: number; z: number }, reach: number): boolean {
    const hit = (y: number, far: number) => this.sim.world.castRay(new RAPIER.Ray({ x: at.x, y, z: at.z }, dir), far, true, undefined, GROUPS.envQuery);
    return !!hit(0.2, reach) && !hit(0.9, reach + 0.4);
  }

  /** Where this bot should stand relative to the leader (chair square to the route), minus where it is. */
  private formationError(): [number, number] {
    const sim = this.sim;
    const leader = sim.leader;
    const place = (id: HandleId) => {
      const h = sim.handleLocal(id);
      return { x: h.x, z: h.z + Math.sign(h.z) * T.player.standOffset };
    };
    const a = place(this.player.handle!);
    const b = place(leader.handle!);
    // the route runs along Z; a chair that ended up back to front is squared up that way round
    const q = sim.chair.rotation();
    const s = 1 - 2 * (q.x * q.x + q.y * q.y) >= 0 ? 1 : -1;
    const lp = leader.body.translation();
    const mp = this.player.body.translation();
    return [lp.x + (a.x - b.x) * s - mp.x, lp.z + (a.z - b.z) * s - mp.z];
  }

  /** The leader is waiting but this bot is standing where a hammer is about to come round: ease back out. */
  private dodgeHammer(): number {
    const sim = this.sim;
    const p = this.player.body.translation();
    if (!sim.machineForces.hammerThreat(p, T.ai.hammerDodge)) return 0;
    return Math.sign(sim.leader.body.translation().z - p.z) * T.player.walkSpeed * 0.8;
  }

  /** The leader is waiting but this bot is standing where a toy is about to roll: ease back out. */
  private dodgeToy(): number {
    const sim = this.sim;
    const p = this.player.body.translation();
    if (!sim.toyForces.threat(p, T.ai.toyDodge)) return 0;
    return Math.sign(sim.leader.body.translation().z - p.z) * T.player.walkSpeed * 0.8;
  }

  /** The leader is waiting but this bot is standing in a lane with something coming: ease back out. */
  private dodgeTraffic(): number {
    const sim = this.sim;
    const p = this.player.body.translation();
    for (const road of sim.level.roads) {
      if (Math.abs(p.z - road.z) > 4) continue;
      for (const m of sim.movers) {
        if (!road.cars.includes(m.def) || !('box' in m.def.shape)) continue;
        const mp = m.body.translation();
        if (Math.abs(mp.z - p.z) > m.def.shape.box[2] + T.player.radius + 0.25) continue;
        const eta = ((p.x - mp.x) * Math.sign(m.v.x) - m.def.shape.box[0]) / Math.abs(m.v.x || 1);
        const passing = (2 * m.def.shape.box[0] + 1.2) / Math.abs(m.v.x || 1); // stay back until its tail has gone by
        if (eta > -passing && eta < T.ai.laneDodge) return Math.sign(sim.leader.body.translation().z - p.z) * T.player.walkSpeed * 0.8;
      }
    }
    return 0;
  }
}
