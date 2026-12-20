import { RAPIER, GROUPS, initPhysics } from '../physics/PhysicsWorld';
import { TUNING as T, type HandleId } from '../config/tuning';
import { EventBus } from '../core/EventBus';
import {
  emptyInput,
  type GameEvents,
  type GrandmaMood,
  type Phase,
  type PlayerInput,
  type Quat,
  type ReleaseReason,
  type Vec3,
} from '../core/types';
import { GRANDMA_HOUSE, type LevelDef } from '../maps/GrandmaHouse';
import { tiltInfo, uprightCorrection, RAD } from '../chair/BalanceSystem';
import { updateGrip } from '../chair/GripSystem';
import { RageSystem } from '../grandma/RageSystem';
import { DialogueSystem, type DialogueKey } from '../grandma/DialogueSystem';
import { AIPlayerController } from '../player/AIPlayerController';

type Body = InstanceType<typeof RAPIER.RigidBody>;
type Collider = InstanceType<typeof RAPIER.Collider>;

/** Pose history for render interpolation. */
export interface Tracked {
  body: Body;
  prevP: Vec3;
  prevQ: Quat;
  p: Vec3;
  q: Quat;
}

export interface SimPlayer {
  id: number;
  name: string;
  color: number;
  isAI: boolean;
  body: Body;
  collider: Collider;
  track: Tracked;
  handle: HandleId | null;
  grip: number;
  onGround: boolean;
  jumpTimer: number;
  stun: number;
  regrabLock: number;
  stretch: number;
  input: PlayerInput;
  facing: number; // yaw for visuals
  velHistory: { t: number; x: number; z: number; jumped: boolean }[];
}

export interface GrandmaState {
  slip: number; // 0 seated … 1 about to fall
  slipX: number; // smoothed local slide direction
  slipZ: number;
  emergency: boolean;
  emergencyTimer: number;
  fallen: boolean;
  body: Body | null;
  track: Tracked | null;
  mood: GrandmaMood;
  moodTimer: number;
  line: string;
  lineTimer: number;
}

const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
const copyV = (a: Vec3): Vec3 => ({ x: a.x, y: a.y, z: a.z });
const copyQ = (a: Quat): Quat => ({ x: a.x, y: a.y, z: a.z, w: a.w });

/** Rotate v by quaternion q. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  const { x, y, z, w } = q;
  const ix = w * v.x + y * v.z - z * v.y;
  const iy = w * v.y + z * v.x - x * v.z;
  const iz = w * v.z + x * v.y - y * v.x;
  const iw = -x * v.x - y * v.y - z * v.z;
  return {
    x: ix * w + iw * -x + iy * -z - iz * -y,
    y: iy * w + iw * -y + iz * -x - ix * -z,
    z: iz * w + iw * -z + ix * -y - iy * -x,
  };
}

const FAIL_MESSAGES = [
  'GRANDMA HAS LEFT THE CHAT.',
  'THAT WAS NOT PART OF THE PLAN.',
  "SOMEONE'S NOT GETTING COOKIES.",
  'DELIVERY UNSUCCESSFUL!',
];

export interface SimOptions {
  aiTeammates?: number; // 0..3
  rng?: () => number;
  level?: LevelDef;
}

/**
 * Headless, deterministic-step game simulation. No DOM, no Three.js scene.
 * Renderer/UI read its state; input arrives as PlayerInput per player per tick.
 * In multiplayer this class is what the host runs.
 */
export class Simulation {
  readonly events = new EventBus<GameEvents>();
  readonly world: InstanceType<typeof RAPIER.World>;
  readonly level: LevelDef;
  readonly rng: () => number;

  tick = 0;
  time = 0; // run timer (only advances while playing)
  phase: Phase = 'ready';
  private phaseBeforePause: Phase = 'ready';
  failTimer = 0;
  failMessage = '';

  chair!: Body;
  chairColliders: Collider[] = [];
  chairTrack!: Tracked;
  players: SimPlayer[] = [];
  grandma: GrandmaState;
  rage = new RageSystem();
  dialogue: DialogueSystem;

  truck!: Body;
  truckTrack!: Tracked;
  truckTime = 0;
  envColliders = new Map<number, string>(); // collider handle -> name

  checkpointIndex = -1;
  drops = 0;
  tiltDeg = 0;
  downhill = { x: 0, z: 0 };
  chairSpeed = 0;
  private idleTimer = 0;
  private slowTimer = 0;
  private impactCooldown = 0;
  private touching = new Set<number>();
  private tiltSum = 0;
  private tiltSamples = 0;
  private ai: AIPlayerController[] = [];

  static async create(opts: SimOptions = {}): Promise<Simulation> {
    await initPhysics();
    return new Simulation(opts);
  }

  private constructor(opts: SimOptions) {
    this.rng = opts.rng ?? Math.random;
    this.level = opts.level ?? GRANDMA_HOUSE;
    this.dialogue = new DialogueSystem(this.rng);
    this.world = new RAPIER.World({ x: 0, y: T.gravity, z: 0 });
    this.world.timestep = T.fixedDt;
    this.grandma = {
      slip: 0,
      slipX: 0,
      slipZ: 0,
      emergency: false,
      emergencyTimer: 0,
      fallen: false,
      body: null,
      track: null,
      mood: 'CALM',
      moodTimer: 0,
      line: '',
      lineTimer: 0,
    };
    this.buildLevel();
    this.buildChair();
    const aiCount = Math.max(0, Math.min(3, opts.aiTeammates ?? 1));
    const colours = [0xe6463c, 0x3c7ee6, 0x3cbf5a, 0xf2c230];
    const names = ['You', 'Blue Bot', 'Green Bot', 'Yellow Bot'];
    for (let i = 0; i <= aiCount; i++) this.players.push(this.makePlayer(i, names[i]!, colours[i]!, i > 0));
    for (const p of this.players) if (p.isAI) this.ai.push(new AIPlayerController(this, p));
    this.placeAtStart(false);
  }

  // ───────────────────────────── construction ─────────────────────────────

  private track(body: Body): Tracked {
    const p = copyV(body.translation());
    const q = copyQ(body.rotation());
    return { body, p, q, prevP: copyV(p), prevQ: copyQ(q) };
  }

  private buildLevel(): void {
    const w = this.world;
    for (const b of this.level.boxes) {
      if (b.collide === false) continue;
      const body = w.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...b.pos));
      const c = w.createCollider(
        RAPIER.ColliderDesc.cuboid(...b.half).setCollisionGroups(GROUPS.env).setFriction(b.kind === 'floor' ? 0.9 : 0.4),
        body,
      );
      this.envColliders.set(c.handle, b.name);
    }
    const tr = this.level.truck;
    this.truck = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, tr.half[1], tr.z));
    const tc = w.createCollider(RAPIER.ColliderDesc.cuboid(...tr.half).setCollisionGroups(GROUPS.obstacle), this.truck);
    this.envColliders.set(tc.handle, 'truck');
    this.truckTrack = this.track(this.truck);
  }

  private buildChair(): void {
    const w = this.world;
    const s = this.level.start;
    this.chair = w.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(s.x, T.chair.restHeight, s.z)
        .setLinearDamping(0.3)
        .setAngularDamping(0.6)
        .setCcdEnabled(true)
        .setAdditionalMassProperties(
          T.chair.grandmaMass,
          T.chair.grandmaCom,
          T.chair.grandmaInertia,
          { x: 0, y: 0, z: 0, w: 1 },
        ),
    );
    const parts: [number, number, number, number, number, number][] = [
      // hx, hy, hz, x, y, z
      [0.04, 0.04, 1.25, -0.55, 0, 0], // poles
      [0.04, 0.04, 1.25, 0.55, 0, 0],
      [0.42, 0.06, 0.42, 0, 0.04, 0.1], // seat
      [0.42, 0.4, 0.05, 0, 0.5, 0.5], // backrest
      [0.04, 0.19, 0.04, -0.36, -0.2, -0.26], // legs
      [0.04, 0.19, 0.04, 0.36, -0.2, -0.26],
      [0.04, 0.19, 0.04, -0.36, -0.2, 0.46],
      [0.04, 0.19, 0.04, 0.36, -0.2, 0.46],
    ];
    const totalVol = parts.reduce((a, p) => a + 8 * p[0] * p[1] * p[2], 0);
    const density = T.chair.baseMass / totalVol;
    for (const [hx, hy, hz, x, y, z] of parts) {
      this.chairColliders.push(
        w.createCollider(
          RAPIER.ColliderDesc.cuboid(hx, hy, hz)
            .setTranslation(x, y, z)
            .setDensity(density)
            .setFriction(0.6)
            .setRestitution(0.15)
            .setCollisionGroups(GROUPS.chair),
          this.chair,
        ),
      );
    }
    this.chairTrack = this.track(this.chair);
  }

  private makePlayer(id: number, name: string, color: number, isAI: boolean): SimPlayer {
    const P = T.player;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .lockRotations()
        .setTranslation(0, P.radius + P.halfHeight, 0)
        .setCcdEnabled(true),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(P.halfHeight, P.radius).setMass(T.player.mass).setFriction(0).setCollisionGroups(GROUPS.player),
      body,
    );
    return {
      id,
      name,
      color,
      isAI,
      body,
      collider,
      track: this.track(body),
      handle: null,
      grip: 1,
      onGround: true,
      jumpTimer: 0,
      stun: 0,
      regrabLock: 0,
      stretch: 0,
      input: emptyInput(),
      facing: 0,
      velHistory: [],
    };
  }

  // ───────────────────────────── handles & helpers ─────────────────────────────

  handleLocal(id: HandleId): Vec3 {
    const h = T.chair.handles.find((x) => x.id === id)!;
    return v3(h.x, 0, h.z);
  }

  handleWorld(id: HandleId): Vec3 {
    const l = this.handleLocal(id);
    const r = rotate(this.chair.rotation(), l);
    const t = this.chair.translation();
    return v3(t.x + r.x, t.y + r.y, t.z + r.z);
  }

  /** Where a carrier of this handle should stand (world, on the floor plane). */
  standSpot(id: HandleId): Vec3 {
    const l = this.handleLocal(id);
    const off = v3(l.x, 0, l.z + Math.sign(l.z) * T.player.standOffset);
    const r = rotate(this.chair.rotation(), off);
    const t = this.chair.translation();
    return v3(t.x + r.x, T.player.radius + T.player.halfHeight, t.z + r.z);
  }

  handTarget(p: SimPlayer): Vec3 {
    const pos = p.body.translation();
    const c = this.chair.translation();
    let dx = c.x - pos.x;
    let dz = c.z - pos.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    return v3(pos.x + dx * T.player.reach, pos.y + T.player.handHeight, pos.z + dz * T.player.reach);
  }

  carriers(): SimPlayer[] {
    return this.players.filter((p) => p.handle !== null);
  }

  isHandleFree(id: HandleId): boolean {
    return !this.players.some((p) => p.handle === id);
  }

  get human(): SimPlayer {
    return this.players[0]!;
  }

  private attach(p: SimPlayer, id: HandleId): void {
    p.handle = id;
    p.grip = Math.max(p.grip, T.grip.regrab);
    this.events.emit('grab', { playerId: p.id, handle: id });
    if (!p.isAI) this.say('grabbed');
  }

  release(p: SimPlayer, reason: ReleaseReason): void {
    if (!p.handle) return;
    p.handle = null;
    p.regrabLock = reason === 'manual' ? 0.15 : T.player.regrabLockout;
    this.events.emit('release', { playerId: p.id, reason });
    if (reason === 'grip' || reason === 'stretch') this.say('gripLost');
  }

  say(key: DialogueKey): void {
    const line = this.dialogue.trigger(key, this.realTime);
    if (line) {
      this.grandma.line = line;
      this.grandma.lineTimer = 2.4;
      this.events.emit('dialogue', { text: line, key });
    }
  }
  realTime = 0;

  // ───────────────────────────── lifecycle ─────────────────────────────

  /** Start (from the title screen). Chair rests on the floor; players stand at their handles. */
  start(): void {
    this.phase = 'playing';
    this.say('start');
  }

  pause(on: boolean): void {
    if (on && this.phase !== 'paused') {
      this.phaseBeforePause = this.phase;
      this.phase = 'paused';
    } else if (!on && this.phase === 'paused') this.phase = this.phaseBeforePause;
  }

  private placeAtStart(carried: boolean): void {
    const cp = this.checkpointIndex >= 0 ? this.level.checkpoints[this.checkpointIndex]!.spawn : this.level.start;
    const y = carried ? T.player.radius + T.player.halfHeight + T.player.handHeight : T.chair.restHeight;
    this.chair.setTranslation({ x: cp.x, y, z: cp.z }, true);
    this.chair.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.chair.setLinvel(v3(), true);
    this.chair.setAngvel(v3(), true);
    const order: HandleId[] = ['RL', 'FR', 'RR', 'FL'];
    this.players.forEach((p, i) => {
      if (p.handle) this.release(p, 'restart');
      const spot = this.standSpot(order[i]!);
      p.body.setTranslation(spot, true);
      p.body.setLinvel(v3(), true);
      p.stun = 0;
      p.regrabLock = 0;
      p.grip = 1;
      p.velHistory.length = 0;
      p.facing = 0;
      if (carried) this.attach(p, order[i]!);
    });
    for (const t of [this.chairTrack, ...this.players.map((p) => p.track)]) {
      t.p = copyV(t.body.translation());
      t.q = copyQ(t.body.rotation());
      t.prevP = copyV(t.p);
      t.prevQ = copyQ(t.q);
    }
  }

  /** Instant retry from the last checkpoint, already carrying. */
  restartFromCheckpoint(): void {
    const g = this.grandma;
    if (g.body) {
      this.world.removeRigidBody(g.body);
      g.body = null;
      g.track = null;
    }
    if (g.fallen) {
      this.chair.setAdditionalMassProperties(T.chair.grandmaMass, T.chair.grandmaCom, T.chair.grandmaInertia, { x: 0, y: 0, z: 0, w: 1 }, true);
    }
    g.fallen = false;
    g.slip = 0;
    g.emergency = false;
    g.mood = 'CONFUSED';
    g.moodTimer = 1.5;
    this.rage.add(T.rage.restartRelief);
    this.placeAtStart(true);
    this.phase = 'playing';
    this.touching.clear();
    this.events.emit('restart', {});
    this.say('restart');
  }

  /** Full level restart (timer, drops and checkpoints reset). */
  restartLevel(): void {
    this.checkpointIndex = -1;
    this.drops = 0;
    this.time = 0;
    this.rage.value = 0;
    this.tiltSum = 0;
    this.tiltSamples = 0;
    this.restartFromCheckpoint();
  }

  // ───────────────────────────── step ─────────────────────────────

  /** Advance exactly one fixed tick. `inputs[i]` is the input for player i (AI inputs are generated). */
  step(inputs: PlayerInput[]): void {
    const dt = T.fixedDt;
    this.realTime += dt;
    for (const t of this.allTracks()) {
      t.prevP = t.p;
      t.prevQ = t.q;
    }
    if (this.phase === 'paused' || this.phase === 'ready') {
      this.syncTracks();
      return;
    }
    this.tick++;
    const active = this.phase === 'playing';
    if (active) this.time += dt;

    // inputs
    this.players.forEach((p, i) => {
      if (p.isAI) return;
      p.input = active ? (inputs[i] ?? emptyInput()) : emptyInput();
    });
    for (const ai of this.ai) ai.player.input = active ? ai.think(dt) : emptyInput();

    for (const p of this.players) this.controlPlayer(p, dt);
    this.applyCarrying(dt);
    this.moveTruck(dt);

    this.world.step();

    this.syncTracks();
    this.postStep(dt);
  }

  private allTracks(): Tracked[] {
    const list = [this.chairTrack, this.truckTrack, ...this.players.map((p) => p.track)];
    if (this.grandma.track) list.push(this.grandma.track);
    return list;
  }

  private syncTracks(): void {
    for (const t of this.allTracks()) {
      t.p = copyV(t.body.translation());
      t.q = copyQ(t.body.rotation());
    }
  }

  private controlPlayer(p: SimPlayer, dt: number): void {
    const P = T.player;
    const inp = p.input;
    p.jumpTimer -= dt;
    p.stun -= dt;
    p.regrabLock -= dt;

    // grab / release toggle
    if (inp.grip) {
      if (p.handle) this.release(p, 'manual');
      else if (p.regrabLock <= 0 && !this.grandma.fallen) {
        const hand = this.handTarget(p);
        let best: HandleId | null = null;
        let bestD: number = P.grabRange;
        for (const h of T.chair.handles) {
          if (!this.isHandleFree(h.id)) continue;
          const w = this.handleWorld(h.id);
          const d = Math.hypot(w.x - hand.x, w.y - hand.y, w.z - hand.z);
          if (d < bestD) {
            bestD = d;
            best = h.id;
          }
        }
        if (best) this.attach(p, best);
      }
    }

    const v = p.body.linvel();
    let mx = inp.moveX;
    let mz = inp.moveZ;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }
    const speed = inp.sprint ? P.sprintSpeed : P.walkSpeed;
    let tx = mx * speed;
    let tz = mz * speed;
    const intentX = tx;
    const intentZ = tz;
    let vx = v.x;
    let vz = v.z;
    let vy = v.y;
    if (p.stun <= 0) {
      const a = Math.min(1, (p.onGround ? P.accel : P.airAccel) * dt);
      // Carriers are dragged towards their handle: that's how the chair "pulls" people around.
      if (p.handle) {
        const h = this.handleWorld(p.handle);
        const hand = this.handTarget(p);
        const dx = h.x - hand.x;
        const dz = h.z - hand.z;
        const d = Math.hypot(dx, dz);
        if (d > P.tetherDeadzone) {
          const k = (P.tetherGain * (d - P.tetherDeadzone)) / d;
          tx += dx * k * 1.0;
          tz += dz * k * 1.0;
        }
      }
      vx += (tx - vx) * a;
      vz += (tz - vz) * a;
      if (inp.jump && p.onGround && p.jumpTimer <= 0) {
        vy = P.jumpVelocity;
        p.jumpTimer = P.jumpCooldown;
        p.onGround = false;
      }
    }
    p.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    if (Math.hypot(vx, vz) > 0.4) p.facing = Math.atan2(-vx, -vz);
    if (p.handle) {
      const c = this.chair.translation();
      const pos = p.body.translation();
      p.facing = Math.atan2(-(c.x - pos.x), -(c.z - pos.z));
    }
    p.velHistory.push({ t: this.realTime, x: intentX, z: intentZ, jumped: inp.jump && vy === P.jumpVelocity });
    if (p.velHistory.length > 60) p.velHistory.shift();
  }

  private applyCarrying(dt: number): void {
    const C = T.carry;
    const chair = this.chair;
    chair.resetForces(true);
    chair.resetTorques(true);
    const carriers = this.carriers();
    const n = carriers.length;
    if (n === 0 || this.grandma.fallen) return;
    const scale = Math.sqrt(2 / n);
    const mass = chair.mass();
    // One person can't lift a sedan chair while teammates exist: they just hold their end
    // low and wait (single-player-with-no-bots would skip this).
    const waiting = n === 1 && this.players.length > 1;
    const lift = waiting ? 0 : (-T.gravity * mass) / n;
    for (const p of carriers) {
      const h = this.handleWorld(p.handle!);
      const tgt = this.handTarget(p);
      if (waiting) tgt.y = Math.min(tgt.y, T.chair.restHeight + 0.06);
      const vh = chair.velocityAtPoint(h);
      const vp = p.body.linvel();
      const fx = (C.kH * (tgt.x - h.x) - C.cH * (vh.x - vp.x)) * scale;
      const fz = (C.kH * (tgt.z - h.z) - C.cH * (vh.z - vp.z)) * scale;
      const fy = (C.kV * (tgt.y - h.y) - C.cV * (vh.y - vp.y)) * scale + lift;
      chair.addForceAtPoint({ x: fx, y: fy, z: fz }, h, true);
      p.stretch = Math.hypot(tgt.x - h.x, tgt.y - h.y, tgt.z - h.z);
    }
    // self-levelling: carriers instinctively keep Grandma upright; Q makes them try harder
    const stabilisers = carriers.filter((p) => p.input.stabilise).length;
    const stab = stabilisers > 0 ? 1 + (C.stabiliseMul - 1) * Math.min(1, stabilisers / Math.max(1, n)) * 1.0 : 1;
    const stabD = stabilisers > 0 ? C.stabiliseDampMul : 1;
    const people = Math.min(1, n / 2) * (n === 1 ? 0.55 : 1);
    const k = C.uprightK * stab * people * this.rage.steadiness;
    const c = C.uprightC * stabD * people;
    const corr = uprightCorrection(chair.rotation());
    const w = chair.angvel();
    chair.addTorque(
      {
        x: corr.ax * corr.angle * k - w.x * c,
        y: -w.y * C.yawC,
        z: corr.az * corr.angle * k - w.z * c,
      },
      true,
    );
    void dt;
  }

  private moveTruck(dt: number): void {
    this.truckTime += dt;
    const tr = this.level.truck;
    const x = T.truck.amplitude * Math.sin(this.truckTime * T.truck.omega);
    this.truck.setNextKinematicTranslation({ x, y: tr.half[1], z: tr.z });
  }

  truckVelocityX(): number {
    return T.truck.amplitude * T.truck.omega * Math.cos(this.truckTime * T.truck.omega);
  }

  private postStep(dt: number): void {
    const P = T.player;
    const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    for (const p of this.players) {
      const pos = p.body.translation();
      ray.origin = { x: pos.x, y: pos.y, z: pos.z };
      const hit = this.world.castRay(ray, P.halfHeight + P.radius + 0.08, true, undefined, GROUPS.groundQuery, p.collider);
      p.onGround = !!hit && p.body.linvel().y < 1.5;
      // fell out of the world? put them back next to the chair
      if (pos.y < -5) {
        const spot = this.standSpot(p.handle ?? 'RL');
        p.body.setTranslation(spot, true);
        p.body.setLinvel(v3(), true);
      }
    }

    // truck knockback
    const tp = this.truck.translation();
    const th = this.level.truck.half;
    const tvx = this.truckVelocityX();
    for (const p of this.players) {
      const pos = p.body.translation();
      if (
        p.stun <= 0 &&
        Math.abs(pos.x - tp.x) < th[0] + P.radius + 0.05 &&
        Math.abs(pos.z - tp.z) < th[2] + P.radius + 0.05 &&
        pos.y < th[1] * 2 + P.halfHeight
      ) {
        const dir = Math.sign(pos.x - tp.x) || Math.sign(tvx) || 1;
        p.body.setLinvel({ x: dir * T.truck.knockSpeed, y: T.truck.knockUp, z: 0 }, true);
        p.stun = T.truck.stun;
        p.grip = Math.max(0, p.grip - T.truck.gripLoss);
        this.events.emit('knockback', { playerId: p.id });
        this.say('knockback');
        this.rage.add(4);
      }
    }

    if (this.phase === 'falling') {
      this.failTimer -= dt;
      if (this.failTimer <= 0) {
        this.phase = 'failed';
        this.events.emit('failed', { message: this.failMessage });
      }
      return;
    }
    if (this.phase !== 'playing') return;

    const g = this.grandma;
    const B = T.balance;
    const ti = tiltInfo(this.chair.rotation());
    this.tiltDeg = ti.tilt * RAD;
    this.downhill = { x: ti.downhillX, z: ti.downhillZ };
    const lv = this.chair.linvel();
    const av = this.chair.angvel();
    const spin = Math.hypot(av.x, av.y, av.z);
    this.chairSpeed = Math.hypot(lv.x, lv.z);
    const carriers = this.carriers();
    const carried = carriers.length > 0;
    const humanStab = this.players.some((p) => !p.isAI && p.handle && p.input.stabilise);
    const anyStab = carriers.some((p) => p.input.stabilise);
    this.tiltSum += this.tiltDeg;
    this.tiltSamples++;

    // grip + stretch
    for (const p of carriers) {
      p.grip = updateGrip(p.grip, { stretch: p.stretch, sprint: p.input.sprint, spin, stabilise: p.input.stabilise }, dt);
      if (p.stretch > P.breakDistance) this.release(p, 'stretch');
      else if (p.grip <= 0) this.release(p, 'grip');
    }
    for (const p of this.players) if (!p.handle) p.grip = Math.min(1, p.grip + 0.25 * dt);

    // impacts with furniture / walls / obstacles
    this.impactCooldown -= dt;
    const nowTouching = new Set<number>();
    for (const c of this.chairColliders) {
      this.world.contactPairsWith(c, (other) => {
        const name = this.envColliders.get(other.handle);
        if (name && name !== 'floor') nowTouching.add(other.handle);
      });
    }
    for (const h of nowTouching) {
      if (!this.touching.has(h) && this.impactCooldown <= 0 && carried) {
        const sp = Math.max(this.chairSpeed, 1);
        this.impactCooldown = B.impactCooldown;
        g.slip = Math.min(0.99, g.slip + 0.12 + 0.07 * sp);
        this.rage.add(T.rage.impactBase + T.rage.impactPerSpeed * sp);
        this.events.emit('impact', { speed: sp });
        this.say('hitWall');
      }
    }
    this.touching = nowTouching;

    // Grandma slipping
    if (!g.emergency) {
      if (this.tiltDeg > B.slipStartDeg) {
        g.slip += ((this.tiltDeg - B.slipStartDeg) / 20) * B.slipRate * dt;
        if (this.tiltDeg > 20) this.say('tilt');
      } else g.slip -= (anyStab ? B.stabiliseSlipDecay : B.slipDecay) * dt;
      g.slip = Math.max(0, g.slip);
      if (g.slip > 0.5) this.say('unstable');
      if (g.slip >= 1) {
        g.slip = 1;
        g.emergency = true;
        g.emergencyTimer = B.emergencyWindow;
        this.rage.add(T.rage.emergency);
        this.events.emit('emergency', { window: B.emergencyWindow });
        this.say('emergency');
      }
    } else {
      g.emergencyTimer -= dt;
      const needHuman = this.players.some((p) => !p.isAI);
      const caught = this.tiltDeg < B.recoverTiltDeg && carried && (needHuman ? humanStab : anyStab);
      if (caught) {
        g.emergency = false;
        g.slip = 0.55;
        this.rage.add(-5);
        this.events.emit('caught', {});
        this.say('caught');
      } else if (g.emergencyTimer <= 0) this.dropGrandma();
    }
    if (this.tiltDeg > B.instantFallDeg) this.dropGrandma();
    if (g.fallen) return;
    const k = Math.min(1, 6 * dt);
    if (Math.hypot(ti.downhillX, ti.downhillZ) > 0) {
      g.slipX += (ti.downhillX - g.slipX) * k;
      g.slipZ += (ti.downhillZ - g.slipZ) * k;
    }

    // rage + chatter
    this.rage.update({ tiltDeg: this.tiltDeg, carried, speed: this.chairSpeed }, dt);
    if (this.chairSpeed > 4.4) this.say('tooFast');
    if (lv.y > 3) this.say('jumpHigh');
    this.idleTimer = this.chairSpeed < 0.2 ? this.idleTimer + dt : 0;
    if (this.idleTimer > 8) {
      this.say('idle');
      this.idleTimer = 0;
    }
    this.slowTimer = carried && this.chairSpeed > 0.2 && this.chairSpeed < 1.2 ? this.slowTimer + dt : 0;
    if (this.slowTimer > 5) {
      this.say('tooSlow');
      this.slowTimer = 0;
    }

    // checkpoints & finish
    const c = this.chair.translation();
    const next = this.level.checkpoints[this.checkpointIndex + 1];
    if (next && c.z < next.z) {
      this.checkpointIndex++;
      this.rage.add(T.rage.checkpoint);
      g.mood = 'CELEBRATING';
      g.moodTimer = 2;
      this.events.emit('checkpoint', { index: this.checkpointIndex });
      this.say('checkpoint');
    }
    if (c.z < this.level.finishZ && carried && !g.emergency) this.win();

    this.updateMood(dt, carried);
  }

  private updateMood(dt: number, carried: boolean): void {
    const g = this.grandma;
    g.lineTimer -= dt;
    g.moodTimer -= dt;
    if (g.moodTimer > 0) return;
    let m: GrandmaMood = 'CALM';
    if (g.emergency || g.slip > 0.6) m = 'PANICKING';
    else if (this.tiltDeg > 14) m = 'SCARED';
    else if (this.rage.value > 50) m = 'ANGRY';
    else if (this.rage.value > 25) m = 'ANNOYED';
    else if (!carried && this.idleTimer > 5) m = 'SLEEPING';
    else if (carried && this.chairSpeed > 0.5 && this.tiltDeg < 6) m = 'HAPPY';
    g.mood = m;
  }

  private dropGrandma(): void {
    const g = this.grandma;
    if (g.fallen) return;
    g.fallen = true;
    g.emergency = false;
    g.mood = 'PANICKING';
    this.drops++;
    this.rage.add(T.rage.drop);
    // Grandma leaves the chair as her own body — launched downhill with a comedic hop.
    const q = this.chair.rotation();
    const seat = rotate(q, v3(g.slipX * 0.3, 0.55, 0.12 + g.slipZ * 0.3));
    const c = this.chair.translation();
    const lv = this.chair.linvel();
    const dir = rotate(q, v3(g.slipX || 1, 0, g.slipZ));
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(c.x + seat.x, c.y + seat.y, c.z + seat.z)
        .setRotation(q)
        .setLinvel(lv.x + dir.x * 3, 5, lv.z + dir.z * 3)
        .setAngvel({ x: dir.z * 6, y: 3, z: -dir.x * 6 }),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.3, 0.5, 0.25).setTranslation(0, 0, 0).setMass(T.chair.grandmaMass).setRestitution(0.35).setCollisionGroups(GROUPS.grandma),
      body,
    );
    g.body = body;
    g.track = this.track(body);
    this.chair.setAdditionalMassProperties(0.01, v3(), v3(0.01, 0.01, 0.01), { x: 0, y: 0, z: 0, w: 1 }, true);
    this.phase = 'falling';
    this.failTimer = 2.0;
    this.failMessage = FAIL_MESSAGES[Math.floor(this.rng() * FAIL_MESSAGES.length)]!;
    this.events.emit('fall', {});
    this.say('fail');
  }

  private win(): void {
    this.phase = 'won';
    const g = this.grandma;
    g.mood = 'CELEBRATING';
    g.moodTimer = 999;
    const avgTilt = this.tiltSamples ? this.tiltSum / this.tiltSamples : 0;
    const teamwork = Math.max(0, Math.round(100 - this.drops * 15 - avgTilt * 3 - this.rage.value * 0.2));
    const stars = this.drops === 0 && this.time < 75 ? 3 : this.drops <= 2 ? 2 : 1;
    this.events.emit('won', {
      time: this.time,
      drops: this.drops,
      checkpoints: this.checkpointIndex + 1,
      teamwork,
      stars,
    });
    this.say('complete');
  }

  /** Grandma's world pose while seated (for rendering), including her slide. */
  grandmaSeatPose(src: { p: Vec3; q: Quat }): { p: Vec3; q: Quat } {
    const g = this.grandma;
    const s = Math.min(1, g.slip);
    const local = v3(g.slipX * s * 0.35, 0.1 + s * 0.05, 0.12 + g.slipZ * s * 0.35);
    const r = rotate(src.q, local);
    return { p: v3(src.p.x + r.x, src.p.y + r.y, src.p.z + r.z), q: src.q };
  }
}
