import { TUNING as T, type HandleId } from '../config/tuning';
import { emptyInput, type PlayerInput } from '../core/types';
import { GROUPS, RAPIER } from '../physics/PhysicsWorld';
import type { Simulation, SimPlayer } from '../sim/Simulation';

const DIAGONAL: Record<HandleId, HandleId> = { FL: 'RR', RR: 'FL', FR: 'RL', RL: 'FR' };
const ALL: HandleId[] = ['FR', 'FL', 'RR', 'RL'];

/**
 * A helpful-but-human AI carrier. It copies the leader's movement with a reaction
 * delay (so it's sometimes a beat late — that's the comedy), jumps over low obstacles
 * it sees ahead, and sometimes helps stabilise. It produces a normal PlayerInput,
 * exactly like a remote player would.
 */
export class AIPlayerController {
  private leaderAttachedFor = 0;
  private aloneFor = 0;
  private stabiliseRoll = 1;
  private rollTimer = 0;
  private seq = 0;

  constructor(
    private sim: Simulation,
    readonly player: SimPlayer,
  ) {}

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

  think(dt: number): PlayerInput {
    const sim = this.sim;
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
      const dx = spot.x - pos.x;
      const dz = spot.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.3) {
        inp.moveX = dx / d;
        inp.moveZ = dz / d;
        if (d < 1) {
          inp.moveX *= d;
          inp.moveZ *= d;
        }
      }
      if (this.leaderAttachedFor > T.ai.grabDelay && d < 0.9 && me.regrabLock <= 0) inp.grip = true;
      return inp;
    }

    // carrying
    if (this.aloneFor > T.ai.releaseAfterAlone) {
      inp.grip = true; // let go — the chair drops (and Grandma complains)
      return inp;
    }

    // delayed copy of the leader's velocity
    const target = sim.realTime;
    const past = leader.velHistory.find((v) => v.t >= target - T.ai.reactionDelay) ?? leader.velHistory[leader.velHistory.length - 1];
    if (past) {
      const sp = Math.hypot(past.x, past.z);
      const speed = T.player.walkSpeed;
      inp.moveX = past.x / speed;
      inp.moveZ = past.z / speed;
      inp.sprint = sp > T.player.walkSpeed + 0.3;
    }
    // mimic a team jump (slightly late)
    const jumpBack = leader.velHistory.find((v) => v.jumped && v.t >= target - T.ai.mimicJumpLag - dt * 1.5 && v.t <= target - T.ai.mimicJumpLag + dt * 0.5);
    if (jumpBack) inp.jump = true;

    // look ahead for low obstacles and hop them
    const v = me.body.linvel();
    const sp = Math.hypot(v.x, v.z);
    if (sp > 0.6 && me.onGround) {
      const pos = me.body.translation();
      const dir = { x: v.x / sp, y: 0, z: v.z / sp };
      const lowRay = new RAPIER.Ray({ x: pos.x, y: 0.2, z: pos.z }, dir);
      const highRay = new RAPIER.Ray({ x: pos.x, y: 0.9, z: pos.z }, dir);
      const probe = T.ai.jumpProbe + T.player.radius;
      const low = sim.world.castRay(lowRay, probe, true, undefined, GROUPS.envQuery);
      const high = sim.world.castRay(highRay, probe + 0.4, true, undefined, GROUPS.envQuery);
      if (low && !high) inp.jump = true;
    }

    // help stabilise when things get wobbly (not always — it's only a bot)
    if (sim.tiltDeg > 10 && this.stabiliseRoll < T.ai.stabiliseChance) inp.stabilise = true;
    return inp;
  }
}
