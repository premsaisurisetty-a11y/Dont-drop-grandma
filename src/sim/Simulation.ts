import { RAPIER, GROUPS, initPhysics } from '../physics/PhysicsWorld';
import { SHIPPED_IMPACT, type Impact } from '../config/impact';
import { SHIPPED_TOYS, type ToyKind, type Toys } from '../config/toys';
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
import { moverPose } from '../maps/Movers';
import type { MoverDef } from '../maps/GrandmaHouse';
import { DIFFICULTIES, type Difficulty } from '../config/difficulty';
import { GrandmaSurprises } from '../grandma/GrandmaSurprises';
import {
  ENDLESS_LEVEL, ENDLESS_LIVES, ENDLESS_TUTORIAL, LOOK_AHEAD, LOOK_BEHIND, TUTORIAL_CHUNKS,
  chunkAt, distanceAt, generateChunk, nextMilestone, tutorialChunk, type ChunkDef,
} from '../maps/Endless';
import { ROAD_HALF_WIDTH } from '../maps/Neighborhood';
import { DropTracker, type DropInfo } from './DropCause';
import { Tutorial } from './Tutorial';
import { MachineForces } from './MachineForces';
import { ToyForces } from './ToyForces';
import { PlatformForces } from './PlatformForces';
import type { ToyZone } from '../maps/Toys';
import type { MachineSet, MachineZone } from '../maps/Machines';

export type CourseMode = 'story' | 'endless';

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
  /** s left of stumbling after a shove (counts down once the stun is over) */
  stumble: number;
  regrabLock: number;
  stretch: number;
  input: PlayerInput;
  facing: number; // yaw for visuals
  /** why this player last lost a handle (null while holding one) */
  lastRelease: ReleaseReason | null;
  velHistory: { t: number; x: number; z: number; jumped: boolean; steady: boolean }[];
}

export interface MoverRuntime {
  /** chunk index for endless-mode hazards; -1 for the fixed level */
  chunk: number;
  def: MoverDef;
  body: Body;
  collider: Collider;
  track: Tracked;
  v: Vec3;
}

export interface WigState {
  on: boolean;
  body: Body | null;
  track: Tracked | null;
  timer: number;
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
  /** name of the machine she was last dropped in, if it was one */
  droppedIn: string | null;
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

export const PLAYER_COLOURS = [0xe6463c, 0x3c7ee6, 0x3cbf5a, 0xf2c230];
export const PLAYER_NAMES = ['You', 'Blue Bot', 'Green Bot', 'Yellow Bot'];
export const COLOUR_NAMES = ['Red', 'Blue', 'Green', 'Yellow'];

export interface RosterSlot {
  ai: boolean;
  name: string;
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
  course?: CourseMode;
  seed?: number;
}

export interface Cookie {
  x: number;
  z: number;
  taken: boolean;
  id: number;
  chunk: number;
}

/**
 * Headless, deterministic-step game simulation. No DOM, no Three.js scene.
 * Renderer/UI read its state; input arrives as PlayerInput per player per tick.
 * In multiplayer this class is what the host runs.
 */
export class Simulation {
  readonly events = new EventBus<GameEvents>();
  readonly world: InstanceType<typeof RAPIER.World>;
  /** The active course. Endless mode rewrites its arrays as chunks stream in and out. */
  level!: LevelDef;
  course: CourseMode = 'story';
  seed = 1;
  /** Bumped whenever the course is rebuilt (renderer rebuilds its level meshes). */
  levelVersion = 0;
  /** Loaded endless chunks by index. */
  chunks = new Map<number, ChunkDef>();
  private chunkBodies = new Map<number, Body[]>(); // -1 = fixed level
  /** Endless: the hammers, belts and water cannons of the loaded chunks (pure functions of `moverTime`). */
  machines: MachineSet & { zones: MachineZone[] } = { hammers: [], belts: [], cannons: [], zones: [] };
  readonly machineForces = new MachineForces(this);
  /** Endless: the lanes of the toy trucks and beach balls that are loaded. */
  toyZones: ToyZone[] = [];
  readonly toyForces = new ToyForces(this);
  /** Endless: seesaws, trampolines and moving bridges. Their state depends on who stands on them, so it lives here and in the snapshots. */
  readonly platforms = new PlatformForces(this);
  /** Development only (src/dev/ObstacleLab.ts): lays out Endless chunks itself instead of the generator. */
  chunkSource: ((seed: number, index: number) => ChunkDef) | null = null;
  private seenCheckpoints = new Set<number>();
  /** Endless: furthest distance reached this run (m). */
  distance = 0;
  /** Endless: out of lives — the next retry starts a fresh run. */
  runOver = false;
  readonly rng: () => number;
  difficulty: Difficulty = 'normal';

  get trafficScale(): number { return DIFFICULTIES[this.difficulty].traffic; }
  /** Pace of hammers and water cannons, and of belts, on this difficulty. */
  get machineScale(): number { return DIFFICULTIES[this.difficulty].machines; }
  get beltScale(): number { return DIFFICULTIES[this.difficulty].belts; }
  get emergencyWindow(): number { return this.practice ? T.onboarding.practiceWindow : T.balance.emergencyWindow * this.rules.recovery; }
  /** Current difficulty rules; the tutorial is always as forgiving as Easy. */
  get rules(): (typeof DIFFICULTIES)[Difficulty] { return DIFFICULTIES[this.tutorial ? 'easy' : this.difficulty]; }

  /** First-run tutorial (solo only); null when not running. */
  tutorial: Tutorial | null = null;
  /** The current emergency is the tutorial's practice slip: missing it costs nothing. */
  practice = false;
  private tutorialMap = false;
  /** Why Grandma was last dropped (clients get it from the host). */
  lastDrop: DropInfo | null = null;
  private causes = new DropTracker();
  private closest = new Map<MoverRuntime, number>();
  private nearMissTimer = 0;
  private lastKnock = -Infinity;
  /** how hard machines hit (host only; a development build can swap it) */
  impact: Impact = SHIPPED_IMPACT;
  get impactScale(): number { return this.impact.scale[this.tutorial ? 'easy' : this.difficulty]; }
  /** how the toy truck and the balls of Endless behave (a development build can swap it) */
  toys: Toys = SHIPPED_TOYS;
  /** Pace of the Endless toys on this difficulty. */
  get toyPace(): Record<ToyKind, number> {
    const { truck, ball } = this.toys.pace;
    const d = this.tutorial ? 'easy' : this.difficulty;
    return { truck: truck[d], ball: ball[d] };
  }
  /** What the clock runs at for a moving hazard: traffic, the Endless toys, or 1. */
  paceOf(def: MoverDef): number { return def.toy ? this.toyPace[def.toy] : this.trafficScale; }
  private sprintTime = 0;

  tick = 0;
  time = 0; // run timer (only advances while playing)
  phase: Phase = 'ready';
  private phaseBeforePause: Phase = 'ready';
  private usedAdvancedCarry = false;
  failTimer = 0;
  failMessage = '';

  chair!: Body;
  chairColliders: Collider[] = [];
  chairTrack!: Tracked;
  players: SimPlayer[] = [];
  grandma: GrandmaState;
  rage = new RageSystem();
  dialogue: DialogueSystem;

  movers: MoverRuntime[] = [];
  moverTime = 0;
  /** the hazard clock one step (on clients: one snapshot) ago, so machines can be drawn between the two */
  prevMoverTime = 0;
  cookies: Cookie[] = [];
  cookiesCollected = 0;
  surprises: GrandmaSurprises;
  wig: WigState = { on: true, body: null, track: null, timer: 0 };
  tantrumTimer = 0;
  private tantrumTick = 0;
  maxRage = 0;
  catches = 0;
  wigRescues = 0;
  envColliders = new Map<number, string>(); // collider handle -> name

  checkpointIndex = -1;
  drops = 0;
  tiltDeg = 0;
  downhill = { x: 0, z: 0 };
  chairSpeed = 0;
  private idleTimer = 0;
  private slowTimer = 0;
  private impactCooldown = 0;
  private liftedFor = 0;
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
    this.customLevel = opts.level ?? null;
    this.level = opts.course === 'endless' ? (ENDLESS_LEVEL as LevelDef) : (this.customLevel ?? GRANDMA_HOUSE);
    this.dialogue = new DialogueSystem(this.rng);
    this.surprises = new GrandmaSurprises(this.rng);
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
      droppedIn: null,
    };
    this.buildChair();
    this.setCourse(opts.course ?? 'story', opts.seed ?? 1);
    this.players.push(this.makePlayer(0, PLAYER_NAMES[0]!, PLAYER_COLOURS[0]!, false));
    this.setAiCount(opts.aiTeammates ?? 1, false);
  }

  /** Change the number of AI carriers (0..3) for solo play. */
  setAiCount(count: number, carried = false): void {
    const n = Math.max(0, Math.min(3, Math.round(count)));
    const roster: RosterSlot[] = [{ ai: false, name: PLAYER_NAMES[0]! }];
    for (let i = 1; i <= n; i++) roster.push({ ai: true, name: PLAYER_NAMES[i]! });
    this.localIndex = 0;
    this.setRoster(roster, { place: true, carried });
  }

  /**
   * Set who occupies each carrying slot (index = slot = colour). Used by solo play and by
   * multiplayer, where humans and bots mix and a bot can take over a disconnected player's slot
   * mid-game (bodies are kept, so nobody teleports unless `place` is set).
   */
  setRoster(roster: RosterSlot[], opts: { place?: boolean; carried?: boolean } = {}): void {
    const slots = roster.slice(0, 4);
    if (opts.place) for (const p of this.players) if (p.handle) this.release(p, 'restart');
    while (this.players.length > slots.length) {
      const p = this.players.pop()!;
      this.world.removeRigidBody(p.body);
    }
    const added: SimPlayer[] = [];
    slots.forEach((slot, i) => {
      let p = this.players[i];
      if (!p) {
        p = this.makePlayer(i, slot.name, PLAYER_COLOURS[i]!, slot.ai);
        this.players.push(p);
        added.push(p);
      }
      p.isAI = slot.ai;
      p.name = slot.name;
    });
    this.ai = this.players.filter((p) => p.isAI).map((p) => new AIPlayerController(this, p));
    if (opts.place) this.placeAtStart(!!opts.carried);
    else
      for (const p of added) {
        const order: HandleId[] = ['RL', 'FR', 'RR', 'FL'];
        const spot = this.standSpot(order[p.id]!);
        spot.y += this.platforms.floorUnderChair();
        p.body.setTranslation(spot, true);
        p.track.p = copyV(spot);
        p.track.prevP = copyV(spot);
      }
    this.events.emit('team', { size: this.players.length });
  }

  // ───────────────────────────── construction ─────────────────────────────

  private track(body: Body): Tracked {
    const p = copyV(body.translation());
    const q = copyQ(body.rotation());
    return { body, p, q, prevP: copyV(p), prevQ: copyQ(q) };
  }

  private customLevel: LevelDef | null = null;

  /**
   * Switch between the hand-built route and endless mode (also used to start a new endless run
   * with a fresh seed). Removes every level body and rebuilds. Players and the chair are kept.
   */
  setCourse(mode: CourseMode, seed = this.seed, tutorialMap = false): void {
    this.tutorialMap = tutorialMap;
    this.closest.clear();
    this.machines = { hammers: [], belts: [], cannons: [], zones: [] };
    this.machineForces.reset();
    this.toyZones = [];
    this.toyForces.reset();
    this.platforms.reset();
    this.platforms.ponds = [];
    this.platforms.zones = [];
    for (const idx of [...this.chunkBodies.keys()]) this.removeContent(idx);
    this.chunks.clear();
    this.seenCheckpoints.clear();
    this.course = mode;
    this.seed = seed >>> 0;
    const base = mode === 'endless' ? ENDLESS_LEVEL : (this.customLevel ?? GRANDMA_HOUSE);
    this.level = {
      ...base,
      checkpoints: [...base.checkpoints],
      roads: [...base.roads],
      hurdles: [...base.hurdles],
      slippery: [...base.slippery],
      cookies: [...base.cookies],
      movers: [...base.movers],
      boxes: [...base.boxes],
    } as LevelDef;
    this.addContent(-1, base.boxes, base.movers);
    this.cookies = [];
    this.resetCookies();
    this.distance = 0;
    this.runOver = false;
    this.levelVersion++;
    if (mode === 'endless') this.streamCourse(this.chair ? this.chair.translation().z : base.start.z);
    this.events.emit('course', { mode, seed: this.seed });
  }

  private chunkFor(idx: number): ChunkDef {
    if (this.chunkSource) return this.chunkSource(this.seed, idx);
    return this.tutorialMap && idx < TUTORIAL_CHUNKS ? tutorialChunk(this.seed, idx) : generateChunk(this.seed, idx);
  }

  /**
   * Endless: keep chunks [current - LOOK_BEHIND, current + LOOK_AHEAD] loaded around `z`.
   * Pure function of (seed, chunk index), so clients call it too and get the same world.
   */
  streamCourse(z = this.chair.translation().z): void {
    if (this.course !== 'endless') return;
    const cur = chunkAt(z);
    const lo = Math.max(0, cur - LOOK_BEHIND);
    const hi = cur + LOOK_AHEAD;
    let changed = false;
    for (const idx of [...this.chunks.keys()])
      if (idx < lo || idx > hi) {
        this.removeContent(idx);
        this.chunks.delete(idx);
        changed = true;
      }
    for (let idx = lo; idx <= hi; idx++) {
      if (this.chunks.has(idx)) continue;
      const c = this.chunkFor(idx);
      this.chunks.set(idx, c);
      this.addContent(idx, c.boxes, c.movers);
      if (c.platforms.defs.length) this.chunkBodies.get(idx)!.push(...this.platforms.add(idx, c.platforms.defs));
      for (const k of c.cookies) this.cookies.push({ ...k, taken: false, chunk: idx });
      changed = true;
    }
    // Checkpoints stay contiguous (index k = chunk k + 1) even if this sim skipped chunks, e.g. a
    // client mirroring a host that jumped ahead: after a host migration its checkpoint index must
    // still point at the same checkpoint the old host meant.
    let added = false;
    for (let idx = 1; idx <= hi; idx++) {
      if (this.seenCheckpoints.has(idx)) continue;
      const cp = (this.chunks.get(idx) ?? this.chunkFor(idx)).checkpoint;
      this.seenCheckpoints.add(idx);
      if (cp) {
        this.level.checkpoints.push(cp);
        added = true;
      }
    }
    if (added) this.level.checkpoints.sort((a, b) => b.z - a.z);
    if (changed) {
      const loaded = [...this.chunks.values()];
      this.level.hurdles = loaded.flatMap((c) => c.hurdles);
      this.level.slippery = loaded.flatMap((c) => c.slippery);
      this.level.roads = loaded.flatMap((c) => c.roads);
      const m = loaded.map((c) => c.machines);
      this.toyZones = [...this.chunks.values()].flatMap((c) => c.toys);
      this.platforms.ponds = loaded.flatMap((c) => c.platforms.ponds);
      this.platforms.zones = loaded.flatMap((c) => c.platforms.zones);
      this.machines = { hammers: m.flatMap((c) => c.hammers), belts: m.flatMap((c) => c.belts), cannons: m.flatMap((c) => c.cannons), zones: m.flatMap((c) => c.zones) };
    }
  }

  /** Create colliders + hazard bodies for a piece of level. `tag` = chunk index (-1 = fixed level). */
  private addContent(tag: number, boxes: LevelDef['boxes'], movers: MoverDef[]): void {
    const w = this.world;
    const bodies: Body[] = [];
    for (const b of boxes) {
      if (b.collide === false) continue;
      const desc = RAPIER.RigidBodyDesc.fixed().setTranslation(...b.pos);
      if (b.rotX) desc.setRotation({ x: Math.sin(b.rotX / 2), y: 0, z: 0, w: Math.cos(b.rotX / 2) });
      const body = w.createRigidBody(desc);
      const c = w.createCollider(
        RAPIER.ColliderDesc.cuboid(...b.half).setCollisionGroups(GROUPS.env).setFriction(b.kind === 'floor' || b.kind === 'grass' ? 0.9 : 0.4),
        body,
      );
      this.envColliders.set(c.handle, b.kind === 'grass' || b.floor ? 'floor' : b.name);
      bodies.push(body);
    }
    for (const def of movers) {
      const pose = moverPose(def, this.moverTime, this.paceOf(def));
      const body = w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(pose.p.x, pose.p.y, pose.p.z).setRotation(pose.q));
      const cd = 'box' in def.shape ? RAPIER.ColliderDesc.cuboid(...def.shape.box) : RAPIER.ColliderDesc.ball(def.shape.ball);
      const collider = w.createCollider(cd.setCollisionGroups(GROUPS.obstacle).setFriction(0.3).setSensor(!!def.toy && this.toys.bounded), body);
      this.envColliders.set(collider.handle, def.name);
      this.movers.push({ chunk: tag, def, body, collider, track: this.track(body), v: pose.v });
      bodies.push(body);
    }
    this.chunkBodies.set(tag, bodies);
  }

  private removeContent(tag: number): void {
    this.platforms.remove(tag);
    for (const body of this.chunkBodies.get(tag) ?? []) {
      for (let i = 0; i < body.numColliders(); i++) this.envColliders.delete(body.collider(i).handle);
      this.world.removeRigidBody(body);
    }
    this.chunkBodies.delete(tag);
    this.movers = this.movers.filter((m) => m.chunk !== tag);
    this.cookies = this.cookies.filter((k) => k.chunk !== tag);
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
      RAPIER.ColliderDesc.capsule(P.halfHeight, P.radius)
        .setMass(T.player.mass)
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min) // movement is fully script-driven
        .setCollisionGroups(GROUPS.player),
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
      stumble: 0,
      regrabLock: 0,
      stretch: 0,
      input: emptyInput(),
      facing: 0,
      lastRelease: null,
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

  /** Slot index of the player on THIS screen (camera, HUD prompts). */
  localIndex = 0;
  /** True on multiplayer clients: the host simulates, this sim only mirrors snapshots. */
  remote = false;

  /** The player on this screen. */
  get human(): SimPlayer {
    return this.players[this.localIndex] ?? this.players[0]!;
  }

  /** The human the bots follow (first human slot). */
  get leader(): SimPlayer {
    return this.players.find((p) => !p.isAI) ?? this.players[0]!;
  }

  private attach(p: SimPlayer, id: HandleId): void {
    p.handle = id;
    p.lastRelease = null;
    p.grip = Math.max(p.grip, T.grip.regrab);
    this.events.emit('grab', { playerId: p.id, handle: id });
    if (!p.isAI) this.say('grabbed');
  }

  release(p: SimPlayer, reason: ReleaseReason): void {
    if (!p.handle) return;
    p.handle = null;
    p.regrabLock = reason === 'manual' ? 0.15 : T.player.regrabLockout;
    p.lastRelease = reason;
    if (this.phase === 'playing') {
      if (reason === 'grip' || reason === 'stretch') {
        // a handle torn away because the chair just hit something: the bump is the reason, not the hand
        const why = this.causes.current(this.realTime);
        if (why.what === 'pond') this.notePlatform('pond', p.id);
        else if (why.cause === 'collision') this.causes.note('collision', this.realTime, { what: why.what });
        else if (why.cause !== 'hazard' && this.machineForces.shear() > T.machines.belt.shear) this.noteBelt(p.id);
        else this.causes.note('lostGrip', this.realTime, { playerId: p.id });
      }
      // when bots put the chair down because the player did, the player's release stays the reason
      else if (reason === 'manual' && this.causes.current(this.realTime).cause !== 'letGo') this.causes.note('letGo', this.realTime, { playerId: p.id });
    }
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
  private lastDropZone: string | null = null;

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
      p.stumble = 0;
      p.regrabLock = 0;
      p.grip = 1;
      p.velHistory.length = 0;
      p.facing = 0;
      if (carried) this.attach(p, order[i]!);
    });
    this.liftedFor = carried ? T.carry.liftOff : 0;
    for (const t of [this.chairTrack, ...this.players.map((p) => p.track)]) {
      t.p = copyV(t.body.translation());
      t.q = copyQ(t.body.rotation());
      t.prevP = copyV(t.p);
      t.prevQ = copyQ(t.q);
    }
  }

  /** Instant retry from the last checkpoint, already carrying. */
  restartFromCheckpoint(line: DialogueKey = 'restart'): void {
    if (this.runOver) return this.restartLevel(line);
    const g = this.grandma;
    this.causes.reset();
    this.closest.clear();
    this.practice = false;
    this.sprintTime = 0;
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
    this.restoreWig();
    this.surprises.reset();
    this.tantrumTimer = 0;
    g.mood = 'CONFUSED';
    g.moodTimer = 1.5;
    this.rage.add(T.rage.restartRelief);
    this.machineForces.reset();
    this.toyForces.reset();
    this.platforms.reset();
    // dropped in the same machine again?
    if (g.droppedIn && g.droppedIn === this.lastDropZone && line === 'restart') line = 'repeatFail';
    this.lastDropZone = g.droppedIn;
    this.streamCourse(this.checkpointIndex >= 0 ? this.level.checkpoints[this.checkpointIndex]!.spawn.z : this.level.start.z);
    this.placeAtStart(true);
    this.phase = 'playing';
    this.touching.clear();
    this.events.emit('restart', {});
    this.say(line);
  }

  /** Back to the title screen: fresh run, chair resting on the floor. */
  resetToMenu(): void {
    this.tutorial = null;
    this.restartLevel();
    this.placeAtStart(false);
    this.grandma.line = '';
    this.phase = 'ready';
  }

  /** Full level restart (timer, drops and checkpoints reset). */
  restartLevel(line: DialogueKey = 'restart'): void {
    this.runOver = false;
    this.checkpointIndex = -1;
    // endless: every new run is a fresh, never-seen route
    if (this.course === 'endless') this.setCourse('endless', Math.floor(this.rng() * 2 ** 31) + 1);
    this.drops = 0;
    this.time = 0;
    this.rage.value = 0;
    this.maxRage = 0;
    this.catches = 0;
    this.wigRescues = 0;
    this.usedAdvancedCarry = false;
    this.resetCookies();
    this.tiltSum = 0;
    this.tiltSamples = 0;
    this.lastDrop = null;
    this.restartFromCheckpoint(line);
    if (this.tutorial) {
      this.beginTutorial();
      this.phase = 'playing';
    }
  }

  // ───────────────────────────── tutorial ─────────────────────────────

  /**
   * Set up the first-run tutorial at the start of the current route (call before start()).
   * Same game, same physics: you begin a few steps from your handle, and Endless lays out its
   * first two chunks by hand.
   */
  beginTutorial(): void {
    if (this.remote) return;
    const endless = this.course === 'endless';
    this.checkpointIndex = -1;
    if (endless) this.setCourse('endless', this.seed, true);
    this.placeAtStart(false);
    const me = this.human;
    const spot = this.standSpot('RL');
    spot.z = Math.min(spot.z + T.onboarding.spawnBehind, 3.4); // stay clear of the living-room wall
    spot.x -= 1.1;
    me.body.setTranslation(spot, true);
    me.track.p = copyV(spot);
    me.track.prevP = copyV(spot);
    this.tutorial = new Tutorial(this, endless ? ENDLESS_TUTORIAL : { turnZ: -9.4, obstacleZ: -16, clearZ: this.level.livingRoom.truckClearZ });
    this.events.emit('tutorial', { step: 'approach' });
  }

  /** The player chose to skip: carry on with the run from here. */
  skipTutorial(): void {
    if (!this.tutorial) return;
    this.endPractice();
    this.tutorial = null;
    this.events.emit('tutorial', { step: 'skipped' });
  }

  /** Tutorial: Grandma starts sliding on purpose, with plenty of time and nothing at stake. */
  practiceSlip(): void {
    const g = this.grandma;
    if (this.phase !== 'playing' || g.emergency || g.fallen) return;
    this.practice = true;
    g.slip = 1;
    g.emergency = true;
    g.emergencyTimer = this.emergencyWindow;
    this.chair.applyTorqueImpulse(rotate(this.chair.rotation(), v3(0, 0, -T.onboarding.practiceTilt)), true);
    this.events.emit('emergency', { window: this.emergencyWindow });
    this.say('practice');
  }

  private endPractice(): void {
    if (!this.practice) return;
    this.practice = false;
    this.grandma.emergency = false;
    this.grandma.slip = Math.min(this.grandma.slip, 0.3);
    this.causes.reset();
  }

  // ───────────────────────────── step ─────────────────────────────

  /** Advance exactly one fixed tick. `inputs[i]` is the input for player i (AI inputs are generated). */
  step(inputs: PlayerInput[]): void {
    const dt = T.fixedDt;
    this.realTime += dt;
    this.prevMoverTime = this.moverTime;
    for (const t of this.allTracks()) {
      t.prevP = t.p;
      t.prevQ = t.q;
    }
    if (this.remote) return; // clients mirror the host's snapshots instead of simulating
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

    this.platforms.move(dt);
    for (const p of this.players) this.controlPlayer(p, dt);
    this.applyCarrying(dt);
    this.platforms.apply(dt);
    this.moveMovers(dt);
    this.machineForces.apply(dt);
    this.toyForces.apply();

    this.world.step();

    this.syncTracks();
    this.postStep(dt);
  }

  private allTracks(): Tracked[] {
    const list = [this.chairTrack, ...this.movers.map((m) => m.track), ...this.platforms.list.map((m) => m.track), ...this.players.map((p) => p.track)];
    if (this.grandma.track) list.push(this.grandma.track);
    if (this.wig.track) list.push(this.wig.track);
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
    const stumbling = p.stun <= 0 && p.stumble > 0;
    if (stumbling) p.stumble -= dt;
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
    let speed: number = inp.sprint ? P.sprintSpeed : P.walkSpeed;
    // dragging a chair that still stands on two legs tips it over: wait for the lift, then go
    if (p.handle && this.players.length > 1) {
      const up = this.carriers().length < 2 ? 0 : Math.min(1, this.liftedFor / T.carry.liftOff);
      speed *= T.carry.aloneSpeed + (1 - T.carry.aloneSpeed) * up;
    }
    if (stumbling) speed *= T.stumble.speed;
    let tx = mx * speed;
    let tz = mz * speed;
    const intentX = tx;
    const intentZ = tz;
    let vx = v.x;
    let vz = v.z;
    let vy = v.y;
    const belt = this.machineForces.beltShare(p, dt);
    // on a moving deck, a tilting plank or in the air after a trampoline: legs work in that frame of reference
    const ride = this.platforms.ride(p);
    if (ride) {
      vx -= ride.was.x;
      vz -= ride.was.z;
      tx = tx * ride.walk + ride.slipX;
      tz = tz * ride.walk + ride.slipZ;
    }
    if (p.stun <= 0) {
      tx += belt.x;
      tz += belt.z;
      const a = Math.min(1, (p.onGround ? this.traction(p.body.translation()) : P.airAccel) * (stumbling ? T.stumble.accel : 1) * dt);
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
        if (p.handle) this.causes.note('jump', this.realTime, { playerId: p.id });
        p.onGround = false;
      }
    }
    if (ride) {
      vx += ride.now.x;
      vz += ride.now.z;
    }
    p.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    if (Math.hypot(vx - (ride?.now.x ?? 0), vz - (ride?.now.z ?? 0)) > 0.4) p.facing = Math.atan2(-vx, -vz);
    if (p.handle) {
      const c = this.chair.translation();
      const pos = p.body.translation();
      p.facing = Math.atan2(-(c.x - pos.x), -(c.z - pos.z));
    }
    p.velHistory.push({ t: this.realTime, x: intentX, z: intentZ, jumped: inp.jump && vy === P.jumpVelocity, steady: inp.stabilise });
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
    const flying = !!this.platforms.flight; // nobody carries anything while everybody falls together
    const lift = waiting || flying ? 0 : (-T.gravity * mass) / n;
    for (const p of carriers) {
      const h = this.handleWorld(p.handle!);
      const tgt = this.handTarget(p);
      if (waiting) tgt.y = Math.min(tgt.y, this.platforms.floorUnderChair() + T.chair.restHeight + 0.06);
      const vh = chair.velocityAtPoint(h);
      const vp = p.body.linvel();
      const fx = (C.kH * (tgt.x - h.x) - C.cH * (vh.x - vp.x)) * scale;
      const fz = (C.kH * (tgt.z - h.z) - C.cH * (vh.z - vp.z)) * scale;
      const fy = (C.kV * (tgt.y - h.y) - C.cV * (vh.y - vp.y)) * scale * (flying ? T.platforms.tramp.arms : 1) + lift;
      chair.addForceAtPoint({ x: 0, y: fy, z: 0 }, h, true);
      chair.addForceAtPoint({ x: fx, y: 0, z: fz }, { x: h.x, y: h.y + C.armLift, z: h.z }, true);
      p.stretch = Math.hypot(tgt.x - h.x, tgt.y - h.y, tgt.z - h.z);
    }
    // self-levelling: carriers instinctively keep Grandma upright; Q makes them try harder
    const stabilisers = carriers.filter((p) => p.input.stabilise).length;
    const stab = stabilisers > 0 ? 1 + (C.stabiliseMul - 1) * Math.min(1, stabilisers / Math.max(1, n)) * 1.0 : 1;
    const stabD = stabilisers > 0 ? C.stabiliseDampMul : 1;
    const people = Math.min(1, n / 2) * (n === 1 ? 0.55 : 1) * (flying ? T.platforms.tramp.upright : 1);
    const k = C.uprightK * stab * people * this.rage.steadiness;
    const c = C.uprightC * stabD * people;
    const corr = uprightCorrection(chair.rotation());
    const w = chair.angvel();
    const extra = rotate(chair.rotation(), this.extraTorqueLocal);
    chair.addTorque(
      {
        x: corr.ax * corr.angle * k - w.x * c + extra.x,
        y: -w.y * C.yawC + extra.y,
        z: corr.az * corr.angle * k - w.z * c + extra.z,
      },
      true,
    );
    void dt;
  }

  private extraTorqueLocal: Vec3 = v3();

  private moveMovers(dt: number): void {
    this.moverTime += dt;
    for (const m of this.movers) {
      const pose = moverPose(m.def, this.moverTime + dt, this.paceOf(m.def));
      if (m.def.motion.type === 'traffic' && Math.abs(m.track.p.x - pose.p.x) > m.def.motion.length / 2) {
        // Teleport only off the playable area, with no swept contact across the road.
        m.body.setTranslation(pose.p, true);
        m.track.prevP = pose.p;
      }
      m.body.setNextKinematicTranslation(pose.p);
      m.body.setNextKinematicRotation(pose.q);
      m.v = pose.v;
    }
  }

  mover(name: string): MoverRuntime | undefined {
    return this.movers.find((m) => m.def.name === name);
  }

  /** How well feet grip the ground here: dry, wet from a water cannon, or spilled milk. */
  private traction(p: Vec3): number {
    const P = T.player;
    if (this.onSlippery(p)) return P.slipperyAccel;
    const wet = this.machineForces.wetAt(p);
    return P.accel + (T.machines.water.wetAccel - P.accel) * Math.min(1, wet * 2); // stays slippery, then dries quickly
  }

  onSlippery(p: Vec3): boolean {
    return this.level.slippery.some((z) => p.x > z.x0 && p.x < z.x1 && p.z < z.z0 && p.z > z.z1);
  }

  private resetCookies(): void {
    if (this.course === 'endless') {
      for (const k of this.cookies) k.taken = false;
    } else this.cookies = this.level.cookies.map((c, i) => ({ ...c, taken: false, id: i, chunk: -1 }));
    this.cookiesCollected = 0;
  }

  private nearestCookieSide(): number {
    const c = this.chair.translation();
    let best: { x: number; z: number } | null = null;
    let bd = 8;
    for (const k of this.cookies) {
      if (k.taken) continue;
      const d = Math.hypot(k.x - c.x, k.z - c.z);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    if (!best) return 0;
    // side in chair-local x
    const q = this.chair.rotation();
    const right = rotate(q, v3(1, 0, 0));
    return Math.sign((best.x - c.x) * right.x + (best.z - c.z) * right.z) || 1;
  }

  private isVehicle(m: MoverRuntime): boolean {
    return m.def.motion.type === 'traffic';
  }

  // ── what the machines tell the rest of the game (src/sim/MachineForces.ts) ──
  noteHazard(what: string, playerId?: number): void {
    this.causes.note('hazard', this.realTime, { what, ...(playerId === undefined ? {} : { playerId }) });
  }
  noteBelt(playerId?: number): void {
    this.causes.note('belt', this.realTime, playerId === undefined ? {} : { playerId });
  }
  notePlatform(what: 'seesaw' | 'landing' | 'ride' | 'pond', playerId?: number): void {
    this.causes.note('platform', this.realTime, { what, ...(playerId === undefined ? {} : { playerId }) });
  }
  /** Back on the ground after a trampoline: she slides as far as the chair is askew, never out of it in one go. */
  landed(another: boolean): void {
    if (this.phase !== 'playing') return;
    const tilt = tiltInfo(this.chair.rotation()).tilt * RAD;
    this.addSlip(Math.max(0, (tilt - 6) / 19) * T.platforms.tramp.slide * this.rules.slip, 0.95);
    if (!another && tilt > 13) this.scareGrandma(0.8);
  }
  /** Grandma and her chair in the duck pond. */
  chairInPond(): void {
    if (this.phase !== 'playing' || this.grandma.fallen) return;
    this.causes.reset();
    this.notePlatform('pond');
    this.events.emit('platform', { what: 'splash', name: 'pond' });
    this.dropGrandma(false);
  }
  /** Something soft shoved the chair: she slides a little, but a bump alone never throws her out. */
  bumpChair(slip: number, line: DialogueKey): void {
    if (this.phase !== 'playing') return;
    this.lastKnock = this.realTime;
    this.addSlip(slip * this.rules.slip, 0.95);
    this.rage.add(T.rage.impactBase);
    this.events.emit('impact', { speed: 2.5 });
    this.say(line);
    this.scareGrandma(0.8);
  }
  /** Grandma slides without the chair tilting (a wet seat). At the end of it there is still the emergency catch. */
  slideGrandma(amount: number): void {
    if (this.phase === 'playing' && !this.grandma.emergency) this.addSlip(amount * this.rules.slip);
  }
  scareGrandma(seconds: number): void {
    if (this.grandma.fallen || this.grandma.moodTimer > seconds) return;
    this.grandma.mood = 'SCARED';
    this.grandma.moodTimer = seconds;
  }
  nearMiss(what: string, line: DialogueKey): void {
    if (this.phase !== 'playing' || this.nearMissTimer > 0 || this.realTime - this.lastKnock < 2) return;
    this.nearMissTimer = T.moments.nearMissCooldown;
    this.events.emit('nearMiss', { what });
    this.say(line);
  }

  private noteMover(m: MoverRuntime, playerId?: number): void {
    this.causes.note(this.isVehicle(m) ? 'traffic' : 'hazard', this.realTime, { what: m.def.model, ...(playerId === undefined ? {} : { playerId }) });
  }

  /** Is the chair (centre) on a road? Surprises wait, and near misses count. */
  get onRoad(): boolean {
    const z = this.chairTrack.p.z;
    return this.level.roads.some((r) => Math.abs(z - r.z) < ROAD_HALF_WIDTH);
  }

  /** A vehicle that passes very close to the team without touching anyone is worth a squeal. */
  private watchNearMisses(dt: number): void {
    this.nearMissTimer -= dt;
    if (!this.onRoad) {
      if (this.closest.size) this.closest.clear();
      return;
    }
    const c = this.chair.translation();
    for (const m of this.movers) {
      if (!this.isVehicle(m) || !('box' in m.def.shape)) continue;
      const mp = m.body.translation();
      if (Math.abs(mp.x - c.x) > 8 || Math.abs(mp.z - c.z) > 6) continue;
      const [hx, , hz] = m.def.shape.box;
      const gap = (p: Vec3, r: number) => Math.hypot(Math.max(0, Math.abs(p.x - mp.x) - hx), Math.max(0, Math.abs(p.z - mp.z) - hz)) - r;
      const d = Math.min(gap(c, 0.55), ...this.players.map((p) => gap(p.body.translation(), T.player.radius)));
      const best = Math.min(this.closest.get(m) ?? Infinity, d);
      this.closest.set(m, best);
      const behind = (c.x - mp.x) * Math.sign(m.v.x) < -(hx + 1.2);
      if (!behind) continue;
      this.closest.delete(m);
      if (best < T.moments.nearMiss && this.nearMissTimer <= 0 && this.realTime - this.lastKnock > 2) {
        this.nearMissTimer = T.moments.nearMissCooldown;
        this.events.emit('nearMiss', { what: m.def.model });
        this.say('nearMiss');
      }
    }
  }

  private addSlip(delta: number, cap = 1): void {
    const g = this.grandma;
    const before = g.slip;
    g.slip = Math.max(0, Math.min(Math.max(cap, before), before + delta));
    this.causes.slip(g.slip - before, g.slip, this.causes.current(this.realTime));
  }

  knockPlayer(p: SimPlayer, dirX: number, dirZ: number, how?: MoverRuntime | { speed: number; up: number; stun: number; gripLoss: number; stumble: number; say: DialogueKey }): void {
    const own = how && 'say' in how ? how : null;
    const K = own ?? T.knock;
    if (how && !('say' in how)) this.noteMover(how, p.id);
    this.lastKnock = this.realTime;
    const d = Math.hypot(dirX, dirZ) || 1;
    p.body.setLinvel({ x: (dirX / d) * K.speed, y: K.up, z: (dirZ / d) * K.speed }, true);
    p.stun = K.stun;
    p.stumble = own?.stumble ?? 0;
    p.grip = Math.max(0, p.grip - K.gripLoss);
    this.events.emit('knockback', { playerId: p.id });
    this.say(own?.say ?? 'knockback');
    this.rage.add(4);
  }

  private popWig(): void {
    const w = this.wig;
    if (!w.on || this.grandma.fallen) return;
    w.on = false;
    w.timer = T.wig.lifetime;
    const c = this.chair.translation();
    const up = rotate(this.chair.rotation(), v3(0, 1.1, 0));
    const lv = this.chair.linvel();
    const a = this.rng() * Math.PI * 2;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(c.x + up.x, c.y + up.y, c.z + up.z)
        .setLinvel(lv.x + Math.cos(a) * T.wig.launch, 6, lv.z + Math.sin(a) * T.wig.launch * 0.6 + 1.5)
        .setAngvel({ x: 4, y: 9, z: 2 })
        .setLinearDamping(0.4),
    );
    this.world.createCollider(RAPIER.ColliderDesc.ball(0.2).setMass(0.4).setRestitution(0.5).setCollisionGroups(GROUPS.grandma), body);
    w.body = body;
    w.track = this.track(body);
    this.events.emit('wig', { state: 'off' });
    this.say('wigOff');
  }

  private restoreWig(): void {
    const w = this.wig;
    if (w.body) this.world.removeRigidBody(w.body);
    w.body = null;
    w.track = null;
    w.on = true;
  }

  private postStep(dt: number): void {
    const P = T.player;
    if (this.course === 'endless') {
      this.streamCourse();
      if (this.phase === 'playing') {
        const goal = nextMilestone(this.distance);
        this.distance = Math.max(this.distance, distanceAt(this.chair.translation().z));
        if (this.distance >= goal) {
          this.events.emit('milestone', { distance: goal });
          this.say('milestone');
        }
      }
    }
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

    this.platforms.after(dt);

    // moving hazards knock players over
    for (const m of this.movers) {
      if (!m.def.knock || (m.def.toy && this.toys.bounded)) continue; // Endless toys: src/sim/ToyForces.ts
      const mp = m.body.translation();
      for (const p of this.players) {
        if (p.stun > 0) continue;
        const pos = p.body.translation();
        let hit = false;
        if ('box' in m.def.shape) {
          const h = m.def.shape.box;
          hit = Math.abs(pos.x - mp.x) < h[0] + P.radius + 0.05 && Math.abs(pos.z - mp.z) < h[2] + P.radius + 0.05 && Math.abs(pos.y - mp.y) < h[1] + P.halfHeight + P.radius;
        } else {
          const r = m.def.shape.ball + P.radius + 0.05;
          // distance from ball centre to the capsule's segment
          const cy = Math.max(pos.y - P.halfHeight, Math.min(pos.y + P.halfHeight, mp.y));
          hit = Math.hypot(pos.x - mp.x, cy - mp.y, pos.z - mp.z) < r;
        }
        if (hit) {
          const vx = m.v.x || pos.x - mp.x;
          const vz = m.v.z || pos.z - mp.z;
          this.knockPlayer(p, vx, vz, m);
        }
      }
    }

    // the wig, if it's flying around: anyone touching it brings it back
    if (this.wig.body) {
      const wp = this.wig.body.translation();
      this.wig.timer -= dt;
      for (const p of this.players) {
        const pos = p.body.translation();
        if (Math.hypot(pos.x - wp.x, pos.z - wp.z) < T.wig.pickup && wp.y < 2.2) {
          this.restoreWig();
          if (!p.isAI) this.wigRescues++;
          this.rage.add(T.wig.rescueRage);
          this.events.emit('wig', { state: p.isAI ? 'back' : 'rescued' });
          this.say('wigBack');
          this.grandma.mood = 'CELEBRATING';
          this.grandma.moodTimer = 1.6;
          break;
        }
      }
      if (this.wig.body && (this.wig.timer <= 0 || wp.y < -3)) {
        this.restoreWig();
        this.rage.add(T.wig.lostRage);
        this.events.emit('wig', { state: 'lost' });
        this.say('wigLost');
      }
    }

    if (this.phase === 'falling') {
      this.failTimer -= dt;
      if (this.failTimer <= 0) {
        this.phase = 'failed';
        if (this.course === 'endless' && this.drops >= ENDLESS_LIVES) {
          this.runOver = true;
          this.failMessage = `RUN OVER — ${Math.floor(this.distance)} m`;
          this.events.emit('runOver', this.runStats());
        }
        this.events.emit('failed', { message: this.failMessage, drop: this.lastDrop! });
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
    const diff = this.rules;
    const now = this.realTime;
    const sprinter = carriers.find((p) => p.input.sprint && Math.hypot(p.input.moveX, p.input.moveZ) > 0.5);
    if (sprinter && this.chairSpeed > T.player.walkSpeed + 0.4) this.causes.note('sprint', now, { playerId: sprinter.id });
    if (this.surprises.current?.phase === 'act') this.causes.note('surprise', now, { what: this.surprises.current.kind });
    if (this.tantrumTimer > 0) this.causes.note('tantrum', now);
    this.watchNearMisses(dt);
    this.tiltSum += this.tiltDeg;
    this.tiltSamples++;

    // grip + stretch
    for (const p of carriers) {
      p.grip = updateGrip(p.grip, { stretch: p.stretch, sprint: p.input.sprint, spin, stabilise: p.input.stabilise, drain: diff.grip }, dt);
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
      const mover = this.movers.find((m) => m.collider.handle === h);
      if (mover) {
        if (mover.def.model !== 'door') this.lastKnock = now;
        this.noteMover(mover);
      } else if (!this.touching.has(h)) this.causes.note('collision', now, { what: this.envColliders.get(h) });
      if (!this.touching.has(h) && this.impactCooldown <= 0 && carried) {
        const sp = Math.max(this.chairSpeed, 1);
        this.impactCooldown = B.impactCooldown;
        this.addSlip((0.12 + 0.07 * sp) * diff.slip, 0.99);
        this.rage.add(T.rage.impactBase + T.rage.impactPerSpeed * sp);
        this.events.emit('impact', { speed: sp });
        this.say('hitWall');
        if (sp > T.wig.impactSpeed && this.wig.on) this.popWig();
      }
    }
    this.touching = nowTouching;

    // Grandma slipping
    if (!g.emergency) {
      if (this.tiltDeg > B.slipStartDeg) {
        this.addSlip(((this.tiltDeg - B.slipStartDeg) / 20) * B.slipRate * diff.slip * dt);
        if (this.tiltDeg > 20) this.say('tilt');
      } else this.addSlip(-(anyStab ? B.stabiliseSlipDecay : B.slipDecay) * dt);
      if (g.slip > 0.5) this.say('unstable');
      if (g.slip >= 1) {
        g.slip = 1;
        g.emergency = true;
        g.emergencyTimer = this.emergencyWindow;
        this.rage.add(T.rage.emergency);
        this.events.emit('emergency', { window: this.emergencyWindow, why: this.causes.main(now) });
        this.say('emergency');
      }
    } else {
      g.emergencyTimer -= dt * this.machineForces.catchClock();
      const needHuman = this.players.some((p) => !p.isAI);
      const caught = this.tiltDeg < B.recoverTiltDeg && carried && (needHuman ? humanStab : anyStab);
      if (caught) {
        const timeLeft = Math.max(0, g.emergencyTimer);
        const practice = this.practice;
        const lastSecond = !practice && timeLeft < T.moments.lastSecond * this.emergencyWindow;
        g.emergency = false;
        g.slip = 0.55;
        this.rage.add(-5);
        if (practice) this.endPractice();
        else this.catches++;
        g.mood = 'CELEBRATING';
        g.moodTimer = 1.2;
        this.events.emit('caught', { timeLeft, lastSecond, practice });
        this.say(lastSecond ? 'lastSecond' : 'caught');
        if (practice) this.tutorial?.onPractice(true);
      } else if (g.emergencyTimer <= 0) {
        if (this.practice) {
          this.endPractice();
          this.say('practiceMiss');
          this.tutorial?.onPractice(false);
        } else this.dropGrandma(true);
      }
    }
    if (this.tiltDeg > diff.fallDeg) this.dropGrandma(false);
    if (g.fallen) return;
    const k = Math.min(1, 6 * dt);
    if (Math.hypot(ti.downhillX, ti.downhillZ) > 0) {
      g.slipX += (ti.downhillX - g.slipX) * k;
      g.slipZ += (ti.downhillZ - g.slipZ) * k;
    }

    // Grandma's surprise moves (always telegraphed first)
    const fullyCarried = carriers.length >= Math.min(2, this.players.length);
    if (!this.usedAdvancedCarry) this.usedAdvancedCarry = carriers.some((p) => !p.isAI && (p.input.sprint || p.input.jump));
    // never in the tutorial, and never started in the middle of a road or at a machine
    const canSurprise = !this.tutorial && !this.onRoad && !this.machineForces.zoneAt(this.chairTrack.p.z, 3) && !this.platforms.near(this.chairTrack.p.z, 3) && (this.usedAdvancedCarry || this.chairTrack.p.z < this.level.livingRoom.truckClearZ);
    const surprise = this.surprises.update(dt, canSurprise && fullyCarried && !g.emergency && this.tantrumTimer <= 0, (1 + 0.15 * this.rage.stage) * diff.surprise, this.nearestCookieSide());
    if (surprise.say) this.say(surprise.say);
    this.extraTorqueLocal = { ...surprise.torque };
    if (surprise.impulse) {
      const imp = rotate(this.chair.rotation(), surprise.impulse);
      this.chair.applyTorqueImpulse(imp, true);
      this.events.emit('surprise', { kind: this.surprises.current?.kind ?? 'sneeze' });
    }

    // slipper tantrum at max rage: a short burst of chaos, then she calms down a bit
    if (this.tantrumTimer <= 0 && this.rage.value >= 100 && carried && !this.tutorial) {
      this.tantrumTimer = T.tantrum.duration;
      this.tantrumTick = 0;
      this.events.emit('tantrum', {});
      this.say('tantrum');
    }
    if (this.tantrumTimer > 0) {
      this.tantrumTimer -= dt;
      this.tantrumTick -= dt;
      if (this.tantrumTick <= 0) {
        this.tantrumTick = T.tantrum.swingEvery;
        const s = this.rng() < 0.5 ? -1 : 1;
        this.chair.applyTorqueImpulse(rotate(this.chair.rotation(), v3((this.rng() - 0.5) * T.tantrum.impulse, 0, s * T.tantrum.impulse)), true);
        const victim = carriers[Math.floor(this.rng() * carriers.length)];
        if (victim) {
          victim.grip = Math.max(0.05, victim.grip - T.tantrum.gripHit);
          this.events.emit('slipperHit', { playerId: victim.id });
        }
      }
      if (this.tantrumTimer <= 0) this.rage.value = T.tantrum.rageAfter;
    }

    // cookies: carry Grandma past them (or walk through them)
    const cp0 = this.chair.translation();
    for (const k of this.cookies) {
      if (k.taken) continue;
      const near =
        Math.hypot(k.x - cp0.x, k.z - cp0.z) < T.cookies.chairRadius ||
        this.players.some((p) => {
          const pp = p.body.translation();
          return Math.hypot(k.x - pp.x, k.z - pp.z) < T.cookies.playerRadius;
        });
      if (near) {
        k.taken = true;
        this.cookiesCollected++;
        this.rage.add(T.cookies.rage);
        this.events.emit('cookie', { count: this.cookiesCollected, total: this.cookies.length });
        this.say('cookie');
      }
    }

    // rage + chatter
    this.rage.update({ tiltDeg: this.tiltDeg, carried, speed: this.chairSpeed }, dt);
    this.maxRage = Math.max(this.maxRage, this.rage.value);
    if (this.chairSpeed > 4.4) this.say('tooFast');
    this.sprintTime = sprinter && !sprinter.isAI ? this.sprintTime + dt : 0;
    if (this.sprintTime > T.moments.recklessSprint) {
      this.say('reckless');
      this.sprintTime = 0;
    }
    this.liftedFor = fullyCarried ? this.liftedFor + dt : 0;
    if (lv.y > 3 && this.liftedFor > 1.2) this.say('jumpHigh'); // not for the initial lift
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

    this.tutorial?.update(dt);
    if (this.tutorial?.step === 'done') this.tutorial = null;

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

  private dropGrandma(missedCatch: boolean): void {
    const g = this.grandma;
    if (g.fallen) return;
    this.lastDrop = this.causes.resolve(this.realTime, this.tiltDeg, missedCatch);
    g.droppedIn = (this.machineForces.zoneAt(this.chairTrack.p.z, 3) ?? this.platforms.zoneAt(this.chairTrack.p.z, 1))?.name ?? null;
    this.practice = false;
    if (this.wig.on) this.popWig();
    g.fallen = true;
    g.emergency = false;
    g.mood = 'PANICKING';
    if (!this.tutorial) this.drops++; // tutorial drops are practice
    this.rage.add(T.rage.drop);
    this.surprises.reset();
    this.extraTorqueLocal = v3();
    this.tantrumTimer = 0;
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
    this.failTimer = T.balance.fallTime;
    this.failMessage = FAIL_MESSAGES[Math.floor(this.rng() * FAIL_MESSAGES.length)]!;
    this.events.emit('fall', this.lastDrop);
    this.say('fail');
  }

  /** Stats for the current run (victory screen, endless run-over screen, achievements). */
  runStats(): import('../core/types').RunStats {
    const avgTilt = this.tiltSamples ? this.tiltSum / this.tiltSamples : 0;
    const teamwork = Math.max(0, Math.round(100 - this.drops * 15 - avgTilt * 3 - this.rage.value * 0.2));
    const stars = this.drops === 0 && this.time < T.stars.threeStarTime ? 3 : this.drops <= 2 ? 2 : 1;
    return {
      time: this.time,
      drops: this.drops,
      checkpoints: this.checkpointIndex + 1,
      teamwork,
      stars,
      cookies: this.cookiesCollected,
      cookiesTotal: this.cookies.length,
      maxRage: this.maxRage,
      catches: this.catches,
      wigRescues: this.wigRescues,
      teamSize: this.players.length,
      distance: Math.floor(this.distance),
      course: this.course,
    };
  }

  private win(): void {
    this.phase = 'won';
    const g = this.grandma;
    g.mood = 'CELEBRATING';
    g.moodTimer = 999;
    const avgTilt = this.tiltSamples ? this.tiltSum / this.tiltSamples : 0;
    const teamwork = Math.max(0, Math.round(100 - this.drops * 15 - avgTilt * 3 - this.rage.value * 0.2));
    const stars = this.drops === 0 && this.time < T.stars.threeStarTime ? 3 : this.drops <= 2 ? 2 : 1;
    this.events.emit('won', {
      time: this.time,
      drops: this.drops,
      checkpoints: this.checkpointIndex + 1,
      teamwork,
      stars,
      cookies: this.cookiesCollected,
      cookiesTotal: this.cookies.length,
      maxRage: this.maxRage,
      catches: this.catches,
      wigRescues: this.wigRescues,
      teamSize: this.players.length,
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
