import { clearView, framing, type Blocker } from './CameraRig';
import { DangerCues } from './DangerCues';
import { MenuStage } from './MenuStage';
import { Effects } from './Effects';
import { qualityPlan, type Quality } from '../config/settings';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PLAYER_COLOURS, type Simulation, type SimPlayer, type Tracked } from '../sim/Simulation';
import type { StaticBox } from '../maps/GrandmaHouse';
import { TUNING as T } from '../config/tuning';
import type { AssetInstance, AssetManager } from './AssetManager';
import { GrandmaAnimator, type GrandmaVisualState } from './GrandmaAnimator';
import { gripLook } from './ChairFeedback';
import { PlayerAnimator, type CarrierVisualState, type GripTarget } from './PlayerAnimator';
import { makeTeamMarker } from './TeamMarker';
import { PaintCache, VehicleAnimator, isVehicle, makeContactShadow, vehiclePaint, type VehicleModel } from './VehicleVisuals';
import { createAssetManager } from './assets';
import { SceneryKit, batchStats, buildBatch } from './Scenery';
import { Atmosphere } from './Atmosphere';
import { MachineVisuals } from './MachineVisuals';
import { ToyVisuals } from './ToyVisuals';
import { PlatformVisuals } from './PlatformVisuals';
import { DOOR_FRAMES, chunkScenery, storyScenery, storySection, type Placement } from '../maps/Scenery';
import { makeBall, makeBike, makeLorry, makeCar, makeChair, makeDoor, makeGrandma, makeLamp, makeLooseWig, makePlayer, makeTruck, type GrandmaModel, type PlayerModel } from './Models';
import { NEIGHBORHOOD, ROAD_HALF_WIDTH, CROSSWALK_HALF_WIDTH } from '../maps/Neighborhood';
import { crossingGap } from '../maps/Movers';
import type { CheckpointDef, MoverDef } from '../maps/GrandmaHouse';
import type { Road } from '../maps/Neighborhood';
import type { ChunkDef } from '../maps/Endless';
import { ENDLESS_HALF, distanceAt } from '../maps/Endless';
import type { Cookie, MoverRuntime } from '../sim/Simulation';

/** Free GPU memory of an object tree that is being thrown away. */
function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // environment kit batches: free the instance buffers only (geometry/materials are the kit's, shared)
    if (mesh.userData.sharedResources) {
      if ((mesh as THREE.InstancedMesh).isInstancedMesh) (mesh as THREE.InstancedMesh).dispose();
      return;
    }
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      const map = (m as THREE.MeshBasicMaterial).map;
      if (map) map.dispose();
      m.dispose();
    }
  });
}

const _p = new THREE.Vector3();
/** Grandma's head centre relative to her seat pivot (docs/ASSET_MANIFEST.md). */
const GRANDMA_HEAD_CENTRE = new THREE.Vector3(0, 0.873, -0.013);
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const segmentDirection = new THREE.Vector3();
const handlePoint = new THREE.Vector3();

interface MoverVisual {
  obj: THREE.Object3D;
  cord: THREE.Line | null;
  /** traffic only */
  vehicle?: VehicleModel;
  model?: THREE.Object3D | null;
  inst?: AssetInstance | null;
  anim?: VehicleAnimator | null;
  paint?: number;
}
const _dizzy = [0, 1, 2, 3].map(() => new THREE.Vector3());
const carrierScratch: CarrierVisualState = { speed: 0, vy: 0, onGround: true, carrying: false, stunned: false, brace: false };
const gripScratch: GripTarget = { point: new THREE.Vector3(), pole: new THREE.Vector3(), up: new THREE.Vector3() };
const wrist = new THREE.Vector3();
const elbow = new THREE.Vector3();

function poseSegment(part: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
  segmentDirection.subVectors(to, from);
  part.position.addVectors(from, to).multiplyScalar(0.5);
  part.scale.y = Math.max(0.001, segmentDirection.length());
  part.quaternion.setFromUnitVectors(up, segmentDirection.normalize());
}

/** z extent of a list of placements, padded by the largest footprint they could have. */
function zRangeOf(list: Placement[]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of list) {
    lo = Math.min(lo, p.z);
    hi = Math.max(hi, p.z);
  }
  return [lo - 6, hi + 6];
}

function lerpTrack(t: Tracked, alpha: number, outP: THREE.Vector3, outQ: THREE.Quaternion): void {
  outP.set(
    t.prevP.x + (t.p.x - t.prevP.x) * alpha,
    t.prevP.y + (t.p.y - t.prevP.y) * alpha,
    t.prevP.z + (t.p.z - t.prevP.z) * alpha,
  );
  outQ.set(t.prevQ.x, t.prevQ.y, t.prevQ.z, t.prevQ.w);
  _q2.set(t.q.x, t.q.y, t.q.z, t.q.w);
  outQ.slerp(_q2, alpha);
}

/** Renders the simulation. Reads sim state only; never writes to it. */
/** Grandma and the lights are also on this layer, so the HUD portrait draws only her. */
const PORTRAIT_LAYER = 1;
/** The camera looks this far (m) past the team. */
const LOOK_PAST = 0.9;
/** Vehicles beyond the edge of the ground are not drawn (their lanes wrap round out there). */
const TRAFFIC_VISIBLE = 23.5;
/** Cookies further along the route than this (m) are a handful of pixels: not drawn yet. */
const COOKIE_VISIBLE = 45;
/** Parts of Grandma that her face window can never show. */
const NOT_IN_PORTRAIT = new Set(['body_lower_1', 'body_lower_2', 'handbag', 'slipper_held']);
const _look = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _chairP = new THREE.Vector3();
const _chairQ = new THREE.Quaternion();
/** Camera shake at full strength: metres and radians. Small on purpose: it's a nudge, not an earthquake. */
const SHAKE = { move: 0.09, roll: 0.022 };
/** Where the menu's cast stands along the route (clear of furniture and planters on both routes). */
const STAGE_AT = { endless: { x: 0, z: -0.4 }, endlessTall: { x: 0, z: -2.6 }, story: { x: 0, z: -3.1 } };
const tallScreen = () => window.innerWidth < window.innerHeight && window.innerWidth <= 820;

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  camYaw = 0;
  camPitch = 0.42;
  private camPos = new THREE.Vector3(0, 5, 9);
  private camLook = new THREE.Vector3();
  private chair = makeChair();
  private grandma: GrandmaModel = makeGrandma();
  private players: PlayerModel[] = [];
  private movers = new Map<MoverRuntime, MoverVisual>();
  /** one paint material per (vehicle model, colour), shared by every vehicle of that colour */
  private paintCache = new PaintCache();
  private cookies = new Map<Cookie, AssetInstance>();
  private liveMovers = new Set<MoverRuntime>();
  private liveCookies = new Set<Cookie>();
  /** Everything that belongs to the current course (rebuilt when the course changes). */
  private levelRoot = new THREE.Group();
  private builtVersion = -1;
  private chunkGroups = new Map<number, THREE.Group>();
  /** Environment kits (Blender, instanced). Drawn once every kit has loaded; procedural scenery before that. */
  readonly kit: SceneryKit;
  /** hammers, belts and water cannons of the loaded Endless chunks */
  readonly machines: MachineVisuals;
  readonly toys = new ToyVisuals();
  readonly platforms: PlatformVisuals;
  /** whether the current course was built with the kits */
  private kitScenery = false;
  /** scenery batches / Endless chunks hidden when wholly beyond the fog (cheap distance culling) */
  private cullables: THREE.Object3D[] = [];
  private looseWig = makeLooseWig();
  /** The Blender Grandma (grandma.glb) once loaded; until then the procedural one above is drawn. */
  private glbGrandma: {
    inst: AssetInstance;
    animator: GrandmaAnimator;
    head: THREE.Object3D;
    wig: THREE.Object3D;
    wigRoot: THREE.Object3D | null;
    wigRest: THREE.Vector3;
    bald: THREE.Object3D | null;
    slipper: THREE.Object3D | null;
  } | null = null;
  private cpFlags = new Map<CheckpointDef, THREE.MeshStandardMaterial>();
  private crossingLights = new Map<Road, THREE.MeshBasicMaterial>();
  private handleMarkers: THREE.Mesh[] = [];
  /**
   * Blender carriers (carrier_<slot>.glb + the shared carrier_anims.glb), by player index. Each is
   * parented inside the procedural player's root (same pivot = capsule centre), whose own meshes
   * are hidden; the procedural carrier comes back if the GLB is ever released.
   */
  private glbPlayers: ({ inst: AssetInstance; animator: PlayerAnimator; slot: number } | null)[] = [];
  /** Floor marker under each carrier: team colour + a shape per slot (▲ ● ■ ◆), so colour isn't the only cue. */
  private teamMarkers: THREE.Object3D[] = [];
  private frameDt = 1 / 60;
  /** The Blender chair (chair.glb), parented inside `this.chair` once loaded; grips by handle id. */
  private glbChair: { inst: AssetInstance; grips: Map<string, THREE.MeshStandardMaterial> } | null = null;
  readonly grandmaHeadWorld = new THREE.Vector3();
  private t = 0;
  /** grip rings, lean arrows, handle beacon */
  readonly cues = new DangerCues(false);
  /** Grandma and the four carriers posed for the main menu */
  readonly stage: MenuStage;
  /** dust, bumps, sweat, crumbs, confetti */
  readonly effects = new Effects();
  /** a menu is open before the run: show the stage instead of the waiting team */
  menuOpen = false;
  /** reduced motion */
  private still = false;
  private shakeAmount = 0.5;
  private trauma = 0;
  /** decorative props further away than their size times this are left out (QualityPlan.detail) */
  private detail = 80;
  /** metres each carrier has run since the last puff of dust, and seconds since the last sweat drop */
  private strideLeft: number[] = [];
  private sweatIn: number[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    private sim: Simulation,
    /** Blender models (GLB) with procedural fallbacks; see src/rendering/assets.ts. */
    readonly assets: AssetManager = createAssetManager(),
  ) {
    this.kit = new SceneryKit(assets);
    this.machines = new MachineVisuals(assets);
    this.platforms = new PlatformVisuals(assets);
    this.stage = new MenuStage(assets);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75)); // until applySettings()
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // three.js now draws PCFSoftShadowMap as this one, with a warning
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.background = new THREE.Color(0xfde3c8);
    this.scene.fog = new THREE.Fog(0xfde3c8, 30, 70);

    const hemi = new THREE.HemisphereLight(0xfff4e0, 0xb58a6a, 1.6);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(6, 14, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -12;
    sc.right = 12;
    sc.top = 12;
    sc.bottom = -12;
    sc.near = 1;
    sc.far = 40;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.atmosphere = new Atmosphere(this.scene, hemi, sun);
    hemi.layers.enable(PORTRAIT_LAYER);
    sun.layers.enable(PORTRAIT_LAYER);
    this.renderer.info.autoReset = false; // two passes per frame: count them together
    this.scene.add(this.cues.root, this.stage.root, this.effects.root);

    this.scene.add(this.levelRoot);
    this.buildCourse();

    this.scene.add(this.chair);
    this.scene.add(this.grandma.root);
    this.syncPlayers();
    this.looseWig.visible = false;
    this.scene.add(this.looseWig);

    // handle markers (glow when a handle is free and you're close)
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.04, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
      );
      m.rotation.x = Math.PI / 2;
      this.handleMarkers.push(m);
      this.scene.add(m);
    }
    // a handle ripped out of someone's hands makes them stumble (forwarded to clients too)
    sim.events.on('release', ({ playerId, reason }) => {
      const i = sim.players.findIndex((p) => p.id === playerId);
      this.glbPlayers[i]?.animator.onRelease(reason);
    });
    this.wireEffects();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** What happened in the game → a little cartoon emphasis. Reads events only. */
  private wireEffects(): void {
    const ev = this.sim.events;
    const fx = this.effects;
    const chair = () => this.chair.position;
    ev.on('impact', ({ speed }) => {
      const force = Math.min(1, speed / 5);
      const c = chair();
      fx.impact(c.x, Math.max(0.25, c.y - 0.55), c.z, force);
      this.shake(0.25 + 0.45 * force);
    });
    const flair = () => this.sim.impact.flair;
    /** Grandma feels what happens to the people under her: thrown towards the far side of whoever was hit */
    const throwGrandma = (from: { x: number; z: number } | null, strength: number) => {
      const c = chair();
      const [x, z] = from ? [c.x - from.x, c.z - from.z] : [this.sim.chair.linvel().x || 1, this.sim.chair.linvel().z];
      this.glbGrandma?.animator.jolt(x, z, strength * flair());
      if (strength > 0.7) this.wigHop = 0.16 * Math.min(1.6, strength * flair());
    };
    ev.on('knockback', ({ playerId }) => {
      const m = this.players[this.sim.players.findIndex((p) => p.id === playerId)];
      if (m) {
        const at = m.root.position;
        fx.impact(at.x, at.y + 0.2, at.z, 0.7);
        if (flair()) {
          fx.pow(at.x, at.y + 0.75, at.z, 1 * flair());
          throwGrandma(at, 1);
        }
      }
      if (playerId === this.sim.localIndex) this.shake(0.7);
    });
    ev.on('bonk', ({ playerId, hard }) => {
      const m = this.players[this.sim.players.findIndex((p) => p.id === playerId)];
      if (m) {
        const at = m.root.position;
        fx.impact(at.x, at.y + 0.3, at.z, 0.35);
        if (flair()) {
          if (hard) fx.pow(at.x, at.y + 0.7, at.z, 0.45 * flair());
          throwGrandma(at, hard ? 0.7 : 0.35);
        }
      }
      if (playerId === this.sim.localIndex) this.shake(0.35);
    });
    ev.on('walloped', () => {
      const h = this.grandmaHeadWorld;
      fx.pow(h.x, h.y - 0.35, h.z, 0.35 * flair());
      throwGrandma(null, 1.1);
    });
    ev.on('toy', ({ name, power }) => this.toys.leap(name, power, this.still));
    ev.on('platform', ({ what, playerId }) => {
      const c = chair();
      const feet = Math.max(0.05, c.y - 0.9);
      const flying = this.sim.chair.linvel();
      if (what === 'launch') {
        fx.impact(c.x, feet, c.z, 0.55);
        this.glbGrandma?.animator.jolt(-flying.x, -flying.z, 0.9);
        this.wigHop = 0.26;
      } else if (what === 'land') {
        for (const p of this.players) if (p.root.visible) fx.impact(p.root.position.x, p.root.position.y - 0.7, p.root.position.z, 0.3);
        this.glbGrandma?.animator.jolt(0.4, -1, 0.75);
        this.wigHop = 0.18;
        this.shake(0.3);
      } else if (what === 'tip' || what === 'depart' || what === 'arrive') this.glbGrandma?.animator.jolt(0, what === 'arrive' ? -1 : 1, 0.35);
      else if (what === 'splash') {
        const at = playerId === undefined ? c : this.players[this.sim.players.findIndex((p) => p.id === playerId)]?.root.position;
        if (!at) return;
        for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) fx.soak(at.x, -0.3, at.z, x, z, playerId === undefined ? 1.2 : 0.8);
        if (playerId !== undefined) this.wetFor[this.sim.players.findIndex((p) => p.id === playerId)] = 4;
      }
    });
    ev.on('soaked', ({ playerId }) => {
      if (!flair()) return;
      const i = this.sim.players.findIndex((p) => p.id === playerId);
      const at = playerId < 0 ? this.grandmaHeadWorld : this.players[i]?.root.position;
      if (!at) return;
      const jet = this.machines.jetAt(this.sim, at);
      const [dx, dz] = jet ? [jet.x, jet.z] : [1, 0];
      fx.soak(at.x, at.y + (playerId < 0 ? -0.25 : 0.2), at.z, dx, dz, (playerId < 0 ? 1.1 : 0.9) * flair());
      if (playerId < 0) this.glbGrandma?.animator.soak(dx, dz, flair());
      this.wetFor[playerId < 0 ? 4 : i] = 3;
      if (playerId === this.sim.localIndex) this.shake(0.3);
    });
    ev.on('slipperHit', ({ playerId }) => {
      const m = this.players[this.sim.players.findIndex((p) => p.id === playerId)];
      if (m) fx.impact(m.root.position.x, m.root.position.y + 0.6, m.root.position.z, 0.2);
    });
    ev.on('fall', () => this.shake(0.5));
    ev.on('failed', () => {
      const g = this.grandmaHeadWorld;
      fx.impact(g.x, 0.15, g.z, 0.9);
      this.shake(0.8);
    });
    ev.on('caught', () => fx.caught(chair().x, chair().z));
    ev.on('checkpoint', () => this.celebrate(26));
    ev.on('milestone', () => this.celebrate(26));
    ev.on('won', () => this.celebrate(70));
    ev.on('course', () => fx.clear());
    ev.on('restart', () => this.toys.calmDown());
  }

  /** Confetti either side of the team (checkpoints, milestones, a new best, the finish). */
  celebrate(amount: number): void {
    const c = this.chair.position;
    this.effects.confetti(c.x, 0.5, c.z, amount);
  }

  private shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** The Settings screen's picture and motion choices. Takes effect at once. */
  applySettings(o: { quality: Quality; still: boolean; shake: number; autoStep?: number }): void {
    this.still = this.cues.still = this.effects.still = o.still;
    this.shakeAmount = o.shake;
    const q = qualityPlan(o.quality, window.devicePixelRatio, o.autoStep);
    this.detail = q.detail;
    if (this.renderer.getPixelRatio() !== q.ratio) this.renderer.setPixelRatio(q.ratio);
    this.effects.setLow(q.fewEffects);
    this.sun.castShadow = q.shadows;
    if (this.sun.shadow.mapSize.x !== q.shadowMap) {
      this.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null; // made again at the new size
    }
  }
  private sun: THREE.DirectionalLight;
  /** sky dome + indoor/outdoor light mood */
  readonly atmosphere: Atmosphere;
  /** Environment counters for the perf script / debug overlay. */
  readonly scenery = { stats: () => ({ kit: this.kitScenery, ...batchStats(this.levelRoot) }) };

  private buildBox(b: StaticBox): THREE.Object3D {
    const [hx, hy, hz] = b.half;
    const g = new THREE.Group();
    g.position.set(...b.pos);
    if (b.rotX) g.rotation.x = b.rotX;
    const m =
      b.kind === 'puddle'
        ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85 })
        : new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.85 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), m);
    box.receiveShadow = true;
    box.castShadow = !['floor', 'wall', 'rug', 'puddle', 'grass', 'paving', 'fence'].includes(b.kind);
    g.add(box);
    if (b.kind === 'floor') {
      // floorboards: all the lines in one geometry (one draw call)
      const parts: THREE.BufferGeometry[] = [];
      for (let x = -6; x <= 6; x += 0.8) parts.push(new THREE.PlaneGeometry(0.03, hz * 2).rotateX(-Math.PI / 2).translate(x, hy + 0.002, 0));
      const lines = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ color: 0xcfa775 }));
      for (const p of parts) p.dispose();
      g.add(lines);
    }
    if (b.kind === 'wall') {
      // wainscoting stripe
      const s = new THREE.Mesh(
        new THREE.BoxGeometry(hx * 2 + 0.02, 0.9, hz * 2 + 0.02),
        new THREE.MeshStandardMaterial({ color: 0xc98aa1, roughness: 0.9 }),
      );
      s.position.y = -hy + 0.45;
      g.add(s);
    }
    if (b.kind === 'sofa') {
      const cush = new THREE.MeshStandardMaterial({ color: 0x8fdcb8, roughness: 1 });
      const width = (2 * hx - 0.5) / 4;
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, 0.23, 1), cush);
        c.position.set((i - 1.5) * width, hy + 0.1, 0.06);
        c.castShadow = true;
        g.add(c);
      }
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.4, hz * 2), m);
        arm.position.set(side * (hx - 0.14), hy + 0.18, 0);
        arm.castShadow = true;
        g.add(arm);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 0.7, 0.3), m);
      back.position.set(0, hy + 0.3, -hz + 0.15);
      back.castShadow = true;
      g.add(back);
    }
    if (b.kind === 'shelf') {
      const colors = [0xe74c3c, 0x3498db, 0xf1c40f, 0x9b59b6, 0x2ecc71];
      for (let i = 0; i < 9; i++) {
        const bk = new THREE.Mesh(
          new THREE.BoxGeometry(0.12 + (i % 3) * 0.04, 0.35 + (i % 4) * 0.05, 0.5),
          new THREE.MeshStandardMaterial({ color: colors[i % colors.length]! }),
        );
        bk.position.set(-hx + (i + 0.5) * (2 * hx / 9), hy + 0.18 + (i % 4) * 0.025, 0);
        bk.castShadow = true;
        g.add(bk);
      }
    }
    if (b.kind === 'counter') {
      const top = new THREE.Mesh(new THREE.BoxGeometry(hx * 2 + 0.08, 0.06, hz * 2 + 0.08), new THREE.MeshStandardMaterial({ color: 0x8fb3c9, roughness: 0.3 }));
      top.position.y = hy + 0.03;
      g.add(top);
      const pots = [0xe74c3c, 0xf1c40f, 0x2ecc71];
      for (let i = 0; i < 3; i++) {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.22, 12), new THREE.MeshStandardMaterial({ color: pots[i]! }));
        pot.position.set(0, hy + 0.17, -hz + 1 + i * (hz - 0.5));
        pot.castShadow = true;
        g.add(pot);
      }
    }
    if (b.kind === 'planter') {
      const leaves = new THREE.MeshStandardMaterial({ color: 0x457c52 });
      for (let i = 0; i < 6; i++) {
        const plant = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 0), leaves);
        plant.position.set((i - 2.5) * hx / 3, hy + 0.22, 0);
        plant.scale.set(1.3, 1 + (i % 3) * 0.23, 0.9);
        plant.castShadow = true;
        g.add(plant);
      }
    }
    if (b.kind === 'stall') {
      const wood = new THREE.MeshStandardMaterial({ color: 0x785044 });
      const stripe = new THREE.MeshStandardMaterial({ color: 0xffedcc });
      for (const x of [-hx + 0.13, hx - 0.13]) {
        for (const z of [-hz + 0.15, hz - 0.15]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.54, 0.13), wood);
          post.position.set(x, hy + 0.72, z);
          g.add(post);
        }
      }
      for (let i = 0; i < 8; i++) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(hx / 4 + 0.018, 0.16, hz * 2.15), i % 2 ? stripe : m);
        panel.position.set((i - 3.5) * hx / 4, hy + 1.51, 0);
        panel.castShadow = true;
        g.add(panel);
      }
    }
    if (b.kind === 'puddle') {
      // a toppled milk carton at the edge of the spill
      const carton = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.55), new THREE.MeshStandardMaterial({ color: 0x5fa8ff }));
      carton.position.set(hx - 0.4, 0.15, -hz + 0.6);
      carton.rotation.y = 0.6;
      carton.castShadow = true;
      g.add(carton);
    }
    if (b.kind === 'hurdle') {
      const yarn = [0xe74c3c, 0x3498db, 0xf1c40f, 0x9b59b6, 0x2ecc71, 0xff7fbf];
      for (let i = 0; i < 12; i++) {
        const ball = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 12, 10),
          new THREE.MeshStandardMaterial({ color: yarn[i % yarn.length]!, roughness: 1 }),
        );
        ball.position.set(-hx + 0.5 + i * 1.0, hy + 0.08, 0);
        ball.castShadow = true;
        g.add(ball);
      }
    }
    return g;
  }

  private buildLivingRoomRunner(): void {
    const route = this.sim.level.livingRoom.runner;
    for (const [width, y, color] of [[1.45, 0.015, 0xf0be78], [1.32, 0.018, 0x9f3653]] as const) {
      const vertices: number[] = [];
      const indices: number[] = [];
      route.forEach(([x, z], i) => {
        vertices.push(x - width, y, z, x + width, y, z);
        if (i > 0) {
          const j = (i - 1) * 2;
          indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
        }
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const rug = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 1 }));
      rug.receiveShadow = true;
      this.levelRoot.add(rug);
    }

    const chevron = new THREE.Shape();
    chevron.moveTo(-0.32, 0);
    chevron.lineTo(0, 0.27);
    chevron.lineTo(0.32, 0);
    chevron.lineTo(0.32, -0.13);
    chevron.lineTo(0, 0.13);
    chevron.lineTo(-0.32, -0.13);
    chevron.closePath();
    const geometry = new THREE.ShapeGeometry(chevron);
    geometry.rotateX(-Math.PI / 2);
    const stitch = new THREE.MeshBasicMaterial({ color: 0xffda95 });
    for (let i = 1; i < route.length; i++) {
      const [fromX, fromZ] = route[i - 1]!;
      const [toX, toZ] = route[i]!;
      const arrow = new THREE.Mesh(geometry, stitch);
      arrow.position.set((fromX + toX) / 2, 0.023, (fromZ + toZ) / 2);
      arrow.rotation.y = Math.atan2(fromX - toX, fromZ - toZ);
      this.levelRoot.add(arrow);
    }
  }

  private buildDecor(): void {
    if (this.kitScenery) return this.buildDoor(); // windows, lamp, furniture come from the house kit
    // windows (emissive panes) along the walls for colour
    const pane = new THREE.MeshBasicMaterial({ color: 0xbfe6ff });
    const windowTrim = new THREE.MeshBasicMaterial({ color: 0xffecd7 });
    const windowFrame = new THREE.PlaneGeometry(2.16, 1.26);
    const mullion = new THREE.PlaneGeometry(0.055, 1.1);
    const crossbar = new THREE.PlaneGeometry(2, 0.055);
    for (const z of [-6, -18, -36, -44, -52, -62, -70]) {
      for (const x of [-5.99, 5.99]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.1), pane);
        w.position.set(x, 1.9, z);
        w.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
        this.levelRoot.add(w);
        if (z >= -18) {
          const frame = new THREE.Mesh(windowFrame, windowTrim);
          const upright = new THREE.Mesh(mullion, windowTrim);
          const bar = new THREE.Mesh(crossbar, windowTrim);
          frame.position.z = -0.002;
          upright.position.z = bar.position.z = 0.002;
          w.add(frame, upright, bar);
        }
      }
    }
    this.buildDoor();
    // standing lamp near start
    const lamp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8), new THREE.MeshStandardMaterial({ color: 0x555555 }));
    pole.position.y = 0.9;
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.4, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xffe9a8, side: THREE.DoubleSide }));
    shade.position.y = 1.9;
    lamp.add(pole, shade);
    lamp.position.set(-5, 0, 2.5);
    this.levelRoot.add(lamp);
  }

  private buildDoor(): void {
    // front door
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 0.12), new THREE.MeshStandardMaterial({ color: 0x3fae5a }));
    door.position.set(2.62, 1.3, -75.05);
    door.rotation.y = Math.PI / 2;
    this.levelRoot.add(door);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffd34d, metalness: 0.7 }));
    knob.position.set(2.53, 1.2, -75.83);
    this.levelRoot.add(knob);
  }

  private buildNeighborhood(parent: THREE.Object3D = this.levelRoot, roads: Road[] = this.sim.level.roads, scenery = true): void {
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x484e5c });
    const white = new THREE.MeshBasicMaterial({ color: 0xfff2d6 });
    const yellow = new THREE.MeshBasicMaterial({ color: 0xeab75a });
    const post = new THREE.MeshStandardMaterial({ color: 0x323947 });
    const surface = (width: number, depth: number, x: number, z: number, y: number, material: THREE.Material) => {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(x, y, z);
      plane.receiveShadow = true;
      parent.add(plane);
    };
    for (const road of roads) {
      surface(48, ROAD_HALF_WIDTH * 2, 0, road.z, 0.021, asphalt);
      if (this.kitScenery) {
        // markings, poles, kerbs, lights come from the street kit; the bulbs stay live (sim-driven colour)
        const bulb = new THREE.MeshBasicMaterial({ color: 0xf25651 });
        this.crossingLights.set(road, bulb);
        for (const z of [road.z - 4.3, road.z + 4.3]) {
          const light = new THREE.Mesh(new THREE.SphereGeometry(0.126, 10, 8), bulb);
          light.position.set(2.47, 1.66, z + 0.13);
          parent.add(light);
        }
        continue;
      }
      for (const side of [-1, 1]) {
        surface(48, 0.115, 0, road.z + side * (ROAD_HALF_WIDTH - 0.17), 0.025, white);
        for (let x = 4.4; x < 23; x += 3) surface(1.5, 0.09, x * side, road.z, 0.025, yellow);
      }
      for (let i = -3; i <= 3; i++) surface(0.34, ROAD_HALF_WIDTH * 1.79, i * CROSSWALK_HALF_WIDTH / 3, road.z, 0.028, white);
      const bulb = new THREE.MeshBasicMaterial({ color: 0xf25651 });
      this.crossingLights.set(road, bulb);
      for (const z of [road.z - 4.3, road.z + 4.3]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 1.6, 8), post);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.4, 0.27), post);
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.126, 10, 8), bulb);
        pole.position.set(2.47, 0.8, z);
        head.position.set(2.47, 1.64, z);
        light.position.set(2.47, 1.66, z + 0.13);
        parent.add(pole, head, light);
      }
    }
    if (!scenery || this.kitScenery) return;
    const bark = new THREE.MeshStandardMaterial({ color: 0x87684b });
    const leaves = new THREE.MeshStandardMaterial({ color: 0x4e9466 });
    const trunkGeometry = new THREE.CylinderGeometry(0.13, 0.22, 1.8, 7);
    const leafGeometry = new THREE.IcosahedronGeometry(1.23, 1);
    for (const z of [-82, -91, -113, -122, -133, -145, -173, -181, -202, -214]) {
      for (const side of [-1, 1]) {
        const x = side * (7.1 + (Math.abs(z) % 3) * 0.47);
        const trunk = new THREE.Mesh(trunkGeometry, bark);
        const crown = new THREE.Mesh(leafGeometry, leaves);
        trunk.position.set(x, 0.9, z);
        crown.position.set(x, 2.25, z);
        crown.scale.y = 1.26;
        crown.castShadow = true;
        parent.add(trunk, crown);
      }
    }
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 128;
    const ctx = signCanvas.getContext('2d')!;
    ctx.fillStyle = '#42283d';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#f5c56b';
    ctx.lineWidth = 8;
    ctx.strokeRect(11, 11, 490, 106);
    ctx.fillStyle = '#fff0cf';
    ctx.font = '900 60px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BINGO HALL', 256, 65);
    const signTexture = new THREE.CanvasTexture(signCanvas);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.8), new THREE.MeshBasicMaterial({ map: signTexture }));
    sign.position.set(0, 2.8, NEIGHBORHOOD.endZ + 0.1);
    const doors = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.55, 0.12), new THREE.MeshStandardMaterial({ color: 0x664076 }));
    doors.position.set(0, 1.275, NEIGHBORHOOD.endZ + 0.13);
    parent.add(sign, doors);
  }

  private buildCheckpointAndFinish(): void {
    for (const cp of this.sim.level.checkpoints) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      pole.position.set(-5.4, 1.1, cp.z);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshStandardMaterial({ color: 0xff5e5e, side: THREE.DoubleSide }));
      flag.position.set(-4.92, 1.9, cp.z);
      this.levelRoot.add(pole, flag);
      this.cpFlags.set(cp, flag.material as THREE.MeshStandardMaterial);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(12, 0.25), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.012, cp.z);
      this.levelRoot.add(line);
    }
    const fin = new THREE.Mesh(
      new THREE.PlaneGeometry(8, this.sim.level.finishZ - NEIGHBORHOOD.endZ),
      new THREE.MeshBasicMaterial({ color: 0x7cff8a, transparent: true, opacity: 0.25 }),
    );
    fin.rotation.x = -Math.PI / 2;
    fin.position.set(0, 0.029, (this.sim.level.finishZ + NEIGHBORHOOD.endZ) / 2);
    this.levelRoot.add(fin);
  }

  /**
   * Traffic: a wrapper group (what the simulation pose moves) holding the vehicle model and a soft
   * contact shadow. The model is an instance of the cached Blender GLB (never re-downloaded when a
   * chunk streams in), or the procedural vehicle until the GLB is ready / if it fails.
   */
  private makeVehicle(d: MoverDef, model: VehicleModel): MoverVisual {
    const wrapper = new THREE.Group();
    wrapper.name = `vehicle ${d.name}`;
    const v: MoverVisual = { obj: wrapper, cord: null, vehicle: model, model: null, inst: null, anim: null, paint: vehiclePaint(d.color) };
    this.fitVehicleModel(v, d);
    wrapper.add(makeContactShadow(model));
    this.scene.add(wrapper);
    return v;
  }

  /** Put the best available model into a vehicle wrapper (Blender GLB if loaded, else procedural). */
  private fitVehicleModel(v: MoverVisual, d: MoverDef): void {
    const model = v.vehicle!;
    const paint = v.paint ?? vehiclePaint(d.color);
    if (this.assets.isReady(model)) {
      const inst = this.assets.instance(model);
      if (!inst.fallback) {
        inst.object.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            o.castShadow = true;
            o.receiveShadow = false;
          }
        });
        let seed = 0;
        for (let i = 0; i < d.name.length; i++) seed = (seed * 31 + d.name.charCodeAt(i)) % 1000;
        v.anim = new VehicleAnimator(inst.object, model, paint, this.paintCache, seed / 100);
        v.inst = inst;
        v.model = inst.object;
        v.obj.add(inst.object);
        return;
      }
      this.assets.release(inst);
    }
    const proc = model === 'car' ? makeCar(paint) : model === 'lorry' ? makeLorry(paint) : makeBike(paint);
    v.model = proc;
    v.obj.add(proc);
  }

  /** Free a vehicle: the shared shadow stays alive, GLB clones go back to the asset manager. */
  private freeVehicleModel(v: MoverVisual): void {
    if (v.inst) {
      v.anim?.dispose();
      this.assets.release(v.inst);
    } else if (v.model) {
      v.obj.remove(v.model);
      disposeTree(v.model);
    }
    v.inst = null;
    v.anim = null;
    v.model = null;
  }

  private makeMover(d: MoverDef): MoverVisual {
    if (isVehicle(d.model)) return this.makeVehicle(d, d.model);
    let obj: THREE.Object3D;
    if (d.model === 'truck' && 'box' in d.shape) obj = makeTruck(d.shape.box);
    else if (d.model === 'door' && 'box' in d.shape) obj = makeDoor(d.shape.box, d.color);
    else if (d.model === 'lamp' && 'ball' in d.shape) obj = makeLamp(d.shape.ball, d.color);
    else obj = makeBall('ball' in d.shape ? d.shape.ball : 0.4, d.color);
    this.scene.add(obj);
    let cord: THREE.Line | null = null;
    if (d.motion.type === 'pendulum') {
      cord = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x333333 }));
      this.scene.add(cord);
    }
    return { obj, cord };
  }

  /** (Re)build the meshes of the current course. Endless chunks are added by syncCourse(). */
  private buildCourse(): void {
    this.machines.clear();
    this.toys.clear();
    this.platforms.clear();
    for (const child of [...this.levelRoot.children]) {
      this.levelRoot.remove(child);
      disposeTree(child);
    }
    this.chunkGroups.clear();
    this.cullables = [];
    this.cpFlags.clear();
    this.crossingLights.clear();
    const sim = this.sim;
    this.kitScenery = this.kit.ready;
    if (sim.course === 'story') {
      const plan = this.kitScenery ? storyScenery(sim.level) : null;
      for (const b of sim.level.boxes) {
        if (b.kind === 'boundary' || plan?.replaces.has(b.name)) continue;
        const box = this.buildBox(b);
        box.userData.zRange = [b.pos[2] - b.half[2] - 1, b.pos[2] + b.half[2] + 1];
        this.levelRoot.add(box);
        this.cullables.push(box);
      }
      this.buildLivingRoomRunner();
      this.buildDecor();
      this.buildNeighborhood();
      this.buildCheckpointAndFinish();
      if (plan) {
        // light, much-repeated props (fences, kerbs, markings, frames, signs: <= 80 triangles) go in one
        // shared batch: one draw call each for the whole route. Everything else is batched per section
        // along the route, so sections behind the camera or beyond the fog are culled.
        const light = plan.placements.filter((p) => this.kit.trianglesOf(p.prop) <= 80);
        if (light.length) this.levelRoot.add(buildBatch(this.kit, light, 'story scenery shared'));
        const sections = new Map<number, Placement[]>();
        for (const p of plan.placements) {
          if (this.kit.trianglesOf(p.prop) <= 80) continue;
          const k = storySection(p.z);
          const list = sections.get(k);
          if (list) list.push(p);
          else sections.set(k, [p]);
        }
        for (const [k, list] of sections) {
          const batch = buildBatch(this.kit, list, `story scenery ${k}`);
          batch.userData.zRange = zRangeOf(list);
          this.levelRoot.add(batch);
          this.cullables.push(batch);
        }
      }
    }
    this.builtVersion = sim.levelVersion;
  }

  /** Rebuild after a course switch; add/remove endless chunk meshes as the sim streams them. */
  private syncCourse(): void {
    const sim = this.sim;
    if (this.builtVersion !== sim.levelVersion || (!this.kitScenery && this.kit.ready) || this.machines.stale || this.platforms.stale) this.buildCourse();
    if (sim.course !== 'endless') return;
    for (const [idx, chunk] of sim.chunks) if (!this.chunkGroups.has(idx)) this.buildChunk(chunk);
    for (const [idx, group] of this.chunkGroups)
      if (!sim.chunks.has(idx)) {
        this.levelRoot.remove(group);
        this.machines.release(idx);
        this.toys.release(idx);
        this.platforms.release(idx);
        disposeTree(group);
        this.chunkGroups.delete(idx);
        this.cullables = this.cullables.filter((o) => o !== group);
        for (const [cp] of this.cpFlags) if (cp.z <= group.userData.z0 && cp.z > group.userData.z1) this.cpFlags.delete(cp);
        for (const [road] of this.crossingLights) if (road.z <= group.userData.z0 && road.z > group.userData.z1) this.crossingLights.delete(road);
      }
  }

  private buildChunk(c: ChunkDef): void {
    const g = new THREE.Group();
    g.userData = { z0: c.z0, z1: c.z1 };
    const plan = this.kitScenery ? chunkScenery(this.sim.seed, c) : null;
    for (const b of c.boxes) {
      if (b.kind === 'boundary' || b.kind === 'machine' || b.kind === 'barrier' || plan?.replaces.has(b.name)) continue; // machines draw themselves
      g.add(this.buildBox(b));
    }
    if (c.roads.length) this.buildNeighborhood(g, c.roads, false);
    if (plan) g.add(buildBatch(this.kit, plan.placements, `chunk ${c.index} scenery`));
    const machines = this.machines.build(c);
    if (machines) g.add(machines);
    const toys = this.toys.build(c);
    if (toys) g.add(toys);
    const platforms = this.platforms.build(c);
    if (platforms) g.add(platforms);
    // scenery outside the fences
    const bark = new THREE.MeshStandardMaterial({ color: 0x87684b });
    const leaves = new THREE.MeshStandardMaterial({ color: c.theme.name === 'Seaside Walk' ? 0x5aa37f : 0x4e9466 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x323947 });
    const glow = new THREE.MeshBasicMaterial({ color: 0xfff2b0 });
    for (const d of plan ? [] : c.decor) {
      const o = new THREE.Group();
      o.position.set(d.x, 0, d.z);
      o.scale.setScalar(d.scale);
      if (d.kind === 'tree') {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.22, 1.8, 7), bark);
        trunk.position.y = 0.9;
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.23, 1), leaves);
        crown.position.y = 2.25;
        crown.scale.y = 1.26;
        crown.castShadow = true;
        o.add(trunk, crown);
      } else if (d.kind === 'bush') {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), leaves);
        bush.position.y = 0.45;
        bush.scale.y = 0.7;
        o.add(bush);
      } else {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3, 8), metal);
        pole.position.y = 1.5;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), glow);
        bulb.position.y = 3.05;
        o.add(pole, bulb);
      }
      g.add(o);
    }
    // checkpoint flag + distance board
    if (c.checkpoint) {
      const cp = c.checkpoint;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      pole.position.set(-(ENDLESS_HALF - 0.6), 1.1, cp.z);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshStandardMaterial({ color: 0xff5e5e, side: THREE.DoubleSide }));
      flag.position.set(-(ENDLESS_HALF - 1.08), 1.9, cp.z);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(ENDLESS_HALF * 2, 0.25), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.03, cp.z);
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 96;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#2b1840';
      ctx.fillRect(0, 0, 256, 96);
      ctx.fillStyle = '#ffd34d';
      ctx.font = '900 54px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(distanceAt(c.z0))} m`, 128, 50);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ map: tex }));
      board.position.set(ENDLESS_HALF - 0.9, 1.7, cp.z);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4), metal);
      post.position.set(ENDLESS_HALF - 0.9, 0.7, cp.z - 0.02);
      g.add(pole, flag, line, board, post);
      this.cpFlags.set(cp, flag.material as THREE.MeshStandardMaterial);
    }
    g.userData.zRange = [c.z1 - 12, c.z0 + 12]; // + room for scenery/roads that reach over the chunk edges
    this.levelRoot.add(g);
    this.chunkGroups.set(c.index, g);
    this.cullables.push(g);
  }

  /** Keep previously used carriers around when the selected team size changes. */
  private syncPlayers(): void {
    const sim = this.sim;
    while (this.players.length < sim.players.length) {
      const p = sim.players[this.players.length]!;
      const m = makePlayer(p.id, p.color);
      this.players.push(m);
      this.glbPlayers.push(null);
      this.scene.add(m.root);
      const marker = makeTeamMarker(p.id, p.color);
      this.teamMarkers.push(marker);
      this.scene.add(marker);
    }
    this.players.forEach((model, i) => {
      model.root.visible = i < sim.players.length;
      this.teamMarkers[i]!.visible = model.root.visible;
    });
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.frame = framing(w / h);
    this.camera.fov = this.frame.fov;
    this.camera.updateProjectionMatrix();
  }

  render(alpha: number, dt: number): void {
    this.t += dt;
    this.frameDt = dt;
    this.assets.update(dt);
    const sim = this.sim;

    // chair
    lerpTrack(sim.chairTrack, alpha, _p, _q);
    // the menu's cast stands in for the waiting team; the simulation's own pose is left alone
    const onStage = this.menuOpen && sim.phase === 'ready';
    this.stage.setActive(onStage);
    if (onStage) {
      this.stage.update(dt, this.still, this.stageSpot());
      _p.copy(this.stage.chairPos);
      _q.copy(this.stage.chairQuat);
    }
    this.chair.position.copy(_p);
    this.chair.quaternion.copy(_q);
    const chairP = _chairP.copy(_p);
    const chairQ = _chairQ.copy(_q);

    this.ensureGlbChair();
    if (onStage) this.stage.pose(dt, this.chair);
    // grandma (the model's root follows the sim; animations only move bones under it)
    const g = sim.grandma;
    this.ensureGlbGrandma();
    const groot = this.glbGrandma ? this.glbGrandma.inst.object : this.grandma.root;
    if (g.fallen && g.track) {
      lerpTrack(g.track, alpha, _p, _q);
      groot.position.copy(_p);
      groot.quaternion.copy(_q);
      groot.position.y -= 0.35;
    } else {
      const pose = sim.grandmaSeatPose({ p: chairP, q: chairQ });
      groot.position.set(pose.p.x, pose.p.y, pose.p.z);
      groot.quaternion.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
      // lean away from the slide like she's hanging on
      groot.rotateZ(-g.slipX * g.slip * 0.5);
      groot.rotateX(g.slipZ * g.slip * 0.5);
    }
    if (this.glbGrandma) this.animateGlbGrandma(dt);
    else this.animateGrandma(dt);
    (this.glbGrandma ? this.glbGrandma.head : this.grandma.head).getWorldPosition(this.grandmaHeadWorld);

    // players
    this.syncPlayers();
    sim.players.forEach((p, i) => this.updatePlayer(p, this.players[i]!, alpha, i));
    if (onStage) this.players.forEach((m, i) => (m.root.visible = this.teamMarkers[i]!.visible = false));

    // course + endless chunks
    this.syncCourse();

    // moving hazards (created/removed as endless chunks stream in and out)
    const liveMovers = this.liveMovers;
    liveMovers.clear();
    const fogEnd = (this.scene.fog as THREE.Fog).far + 4; // past this everything is exactly the colour of the fog
    sim.movers.forEach((m) => {
      liveMovers.add(m);
      let r = this.movers.get(m);
      if (!r) {
        r = this.makeMover(m.def);
        this.movers.set(m, r);
      }
      lerpTrack(m.track, alpha, _p, _q);
      if (m.def.toy && sim.toys.bounded) {
        this.toys.place(r.obj, m.def, _p, m.v.x, this.frameDt, this.still);
        return;
      }
      r.obj.position.copy(_p);
      r.obj.quaternion.copy(_q);
      if (r.vehicle) {
        // the GLB arrived after this vehicle was made: swap the procedural one out
        if (!r.inst && this.assets.isReady(r.vehicle)) {
          this.freeVehicleModel(r);
          this.fitVehicleModel(r, m.def);
        }
        r.anim?.update(this.frameDt, Math.hypot(m.v.x, m.v.z));
        r.obj.visible = Math.abs(_p.x) < TRAFFIC_VISIBLE && Math.abs(_p.z - this.camera.position.z) < fogEnd;
      }
      if (m.def.model === 'truck') r.obj.rotation.y = m.v.x > 0 ? 0 : Math.PI;
      if (m.def.model === 'ball') r.obj.rotation.z = -_p.x / 0.45; // roll
      if (r.cord && m.def.motion.type === 'pendulum') {
        const pos = r.cord.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, ...m.def.motion.pivot);
        pos.setXYZ(1, _p.x, _p.y + 0.3, _p.z);
        pos.needsUpdate = true;
      }
    });
    for (const [m, r] of this.movers)
      if (!liveMovers.has(m)) {
        this.scene.remove(r.obj);
        if (r.vehicle) this.freeVehicleModel(r); // the contact shadow is shared: never disposed here
        else disposeTree(r.obj);
        if (r.cord) {
          this.scene.remove(r.cord);
          disposeTree(r.cord);
        }
        this.movers.delete(m);
      }
    // cookies spin and bob until collected
    const liveCookies = this.liveCookies;
    liveCookies.clear();
    sim.cookies.forEach((c, i) => {
      liveCookies.add(c);
      let m = this.cookies.get(c);
      if (!m) {
        m = this.assets.instance('cookie');
        m.mixer?.setTime(i * 0.73); // don't let every cookie bob in sync
        m.object.position.set(c.x, 0.6, c.z);
        this.scene.add(m.object);
        this.cookies.set(c, m);
      }
      if (c.taken && m.object.visible && !onStage) this.effects.cookie(c.x, 0.65, c.z);
      m.object.visible = !c.taken && !onStage && Math.abs(c.z - this.camera.position.z) < COOKIE_VISIBLE;
      if (!m.mixer) {
        // procedural fallback: spin and bob in code (the GLB has an "Idle" clip for this)
        m.object.rotation.y = this.t * 2 + i;
        m.object.position.y = 0.6 + Math.sin(this.t * 3 + i) * 0.08;
      }
    });
    for (const [c, m] of this.cookies)
      if (!liveCookies.has(c)) {
        this.assets.release(m);
        this.cookies.delete(c);
      }
    // flying wig
    const w = sim.wig;
    this.grandma.wig.visible = w.on;
    if (this.glbGrandma) {
      this.glbGrandma.wig.visible = w.on;
      if (this.glbGrandma.bald) this.glbGrandma.bald.visible = !w.on; // fringe + curl only show without the wig
    }
    this.looseWig.visible = !!w.track;
    if (w.track) {
      lerpTrack(w.track, alpha, _p, _q);
      this.looseWig.position.copy(_p);
      this.looseWig.quaternion.copy(_q);
    }

    // handle markers: show free handles near the human (+ grip colours on the Blender chair)
    const me = sim.human;
    const mp = me.body.translation();
    T.chair.handles.forEach((h, i) => {
      const m = this.handleMarkers[i]!;
      const w = sim.handleWorld(h.id);
      const free = sim.isHandleFree(h.id);
      const near = Math.hypot(w.x - mp.x, w.z - mp.z) < T.player.grabRange + 0.5;
      m.visible = !onStage && free && !me.handle && near && (sim.phase === 'playing' || sim.phase === 'ready');
      const gripMat = this.glbChair?.grips.get(h.id);
      if (gripMat) {
        const holder = sim.players.find((p) => p.handle === h.id) ?? null;
        const look = gripLook({
          holderColor: onStage ? PLAYER_COLOURS[i]! : holder ? holder.color : null,
          grip: holder ? holder.grip : 1,
          grabbable: m.visible,
          emergency: sim.grandma.emergency,
          t: this.t,
          lowGrip: T.feedback.lowGrip,
        });
        gripMat.color.setHex(look.color);
        gripMat.emissive.setHex(look.emissive);
        gripMat.emissiveIntensity = look.emissiveIntensity;
        gripMat.userData.state = look.state;
      }
      m.position.set(w.x, w.y + 0.02, w.z);
      const s = 1 + Math.sin(this.t * 6) * 0.15;
      m.scale.set(s, s, s);
    });
    for (const [cp, f] of this.cpFlags) f.color.setHex(sim.level.checkpoints.indexOf(cp) <= sim.checkpointIndex ? 0x4cd964 : 0xff5e5e);
    for (const road of sim.level.roads) {
      const light = this.crossingLights.get(road);
      if (!light) continue;
      const clear = crossingGap(road, sim.moverTime, sim.trafficScale) >= T.traffic.crossingSeconds;
      light.color.setHex(clear ? 0x62ea8e : 0xf25651);
    }

    if (onStage) this.stageCamera();
    else this.updateCamera(dt);
    // warm inside Grandma's house, bright afternoon outside (story); always outdoors in Endless
    this.atmosphere.set(sim.course === 'story' ? Math.min(1, Math.max(0, (chairP.z + 78) / 6)) : 0);
    this.atmosphere.follow(this.camera);
    this.cullByDistance();
    // shadow camera follows the action
    this.sun.position.set(chairP.x + 6, 14, chairP.z + 6);
    this.sun.target.position.set(chairP.x, 0, chairP.z);
    this.cues.update(dt, sim, this.chair, this.camera);
    this.machines.update(sim.prevMoverTime + (sim.moverTime - sim.prevMoverTime) * alpha, dt, sim, this.effects, this.still);
    this.toys.update(sim.prevMoverTime + (sim.moverTime - sim.prevMoverTime) * alpha, sim);
    this.platforms.update(alpha, this.t, this.frameDt, sim, this.still);
    this.aftermath(dt);
    this.effects.update(dt);
    this.renderer.info.reset();
    this.renderer.render(this.scene, this.camera);
    this.portraitLive = this.drawPortrait();
  }

  /** Hide scenery sections / chunks that lie wholly beyond the fog (they would be fog-coloured anyway). */
  private cullByDistance(): void {
    const reach = (this.scene.fog as THREE.Fog).far + 6;
    const cz = this.camera.position.z;
    for (const o of this.cullables) {
      const [z0, z1] = o.userData.zRange as [number, number];
      o.visible = z1 > cz - reach && z0 < cz + reach;
      if (o.visible) this.thinOut(o, Math.max(0, z0 - cz, cz - z1));
    }
  }

  /** Leave out props that would only be a few pixels at this distance (decoration only: see QualityPlan.detail). */
  private thinOut(group: THREE.Object3D, away: number): void {
    for (const c of group.children) {
      const size = c.userData.size as number | undefined;
      if (size !== undefined) c.visible = away < size * this.detail;
      else if (c.userData.sceneryBatch) this.thinOut(c, away);
    }
  }

  private updatePlayer(p: SimPlayer, m: PlayerModel, alpha: number, index: number): void {
    lerpTrack(p.track, alpha, _p, _q);
    m.root.position.copy(_p);
    // smooth facing
    let cur = m.root.rotation.y;
    let d = p.facing - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    cur += d * 0.25;
    m.root.rotation.y = cur;
    const marker = this.teamMarkers[index];
    if (marker) {
      marker.position.set(_p.x, _p.y - (T.player.radius + T.player.halfHeight) + 0.025, _p.z);
      marker.rotation.y = cur;
    }
    if (this.sim.phase === 'playing') this.exertion(p, index, _p);
    this.ensureGlbPlayer(p, m, index);
    const glb = this.glbPlayers[index];
    if (glb) {
      this.animateGlbPlayer(p, glb.animator);
      return;
    }
    const velocity = p.body.linvel();
    const stride = Math.min(1, Math.hypot(velocity.x, velocity.z) / T.player.walkSpeed);
    const cycle = Math.sin(this.t * 12 + p.id * Math.PI / 2);
    m.body.position.y = p.onGround ? Math.abs(cycle) * stride * 0.028 : 0;
    m.body.rotation.z = p.stun > 0 ? Math.sin(this.t * 30) * 0.4 : 0;
    m.head.rotation.z = cycle * stride * 0.04;
    m.legs[0].rotation.x = p.onGround ? cycle * stride * 0.65 : 0.32;
    m.legs[1].rotation.x = p.onGround ? -cycle * stride * 0.65 : -0.28;

    const grip = p.handle && T.chair.handles.find((h) => h.id === p.handle);
    if (grip) {
      this.chair.localToWorld(handlePoint.set(grip.x, 0, grip.z));
      m.body.worldToLocal(handlePoint);
    }
    m.arms.forEach(({ shoulder, upper, forearm, hand }, i) => {
      const side = i === 0 ? -1 : 1;
      if (grip) {
        wrist.copy(handlePoint);
        wrist.x += side * 0.056;
        wrist.y += 0.022;
      } else {
        wrist.set(shoulder.x + side * 0.032, -0.31, -side * cycle * stride * 0.15);
      }
      wrist.sub(shoulder).clampLength(0, 0.7).add(shoulder);
      elbow.lerpVectors(shoulder, wrist, 0.48);
      elbow.x += side * 0.055;
      elbow.y -= grip ? 0.096 : 0.01;
      poseSegment(upper, shoulder, elbow);
      poseSegment(forearm, elbow, wrist);
      hand.position.copy(wrist);
    });
  }

  /** Drops off whoever has just been soaked (0–3 the carriers, 4 Grandma), and stars round dizzy heads. */
  private aftermath(dt: number): void {
    this.dripIn -= dt;
    const drip = this.dripIn <= 0;
    if (drip) this.dripIn = 0.09;
    this.dizzyHeads.length = 0;
    for (let i = 0; i < 5; i++) {
      const left = (this.wetFor[i] = Math.max(0, (this.wetFor[i] ?? 0) - dt));
      const at = i === 4 ? this.grandmaHeadWorld : this.players[i]?.root.position;
      if (drip && left > 0 && at && Math.random() < 0.3 + left / 3) this.effects.drip(at.x, at.y + (i === 4 ? -0.1 : 0.5), at.z);
      const p = this.sim.players[i];
      if (p && at && this.sim.impact.flair > 0 && (p.stun > 0 || p.stumble > 0)) this.dizzyHeads.push(_dizzy[i]!.set(at.x, at.y + 1.02, at.z));
    }
    this.effects.setDizzy(this.sim.phase === 'playing' ? this.dizzyHeads : [], dt);
    this.effects.face(this.camera.quaternion);
  }
  private wetFor: number[] = [0, 0, 0, 0, 0];
  private dripIn = 0;
  private wigHop = 0;
  private dizzyHeads: THREE.Vector3[] = [];

  /** Dust behind running feet, and a drop of sweat when a grip is going. */
  private exertion(p: SimPlayer, index: number, at: THREE.Vector3): void {
    const v = p.body.linvel();
    const speed = Math.hypot(v.x, v.z);
    let left = (this.strideLeft[index] ?? 0) - speed * this.frameDt;
    if (left <= 0) {
      left = 0.75;
      if (p.onGround && speed > T.player.walkSpeed * 0.8) this.effects.dust(at.x, at.y - T.player.radius - T.player.halfHeight, at.z, v.x, v.z);
    }
    this.strideLeft[index] = left;
    let wait = (this.sweatIn[index] ?? 0) - this.frameDt;
    if (wait <= 0) {
      wait = 0.28;
      if (p.handle && (p.grip < 0.45 || this.struggling(p))) this.effects.sweat(at.x, at.y + 0.85, at.z, Math.random() < 0.5 ? -1 : 1);
    }
    this.sweatIn[index] = wait;
  }

  private struggling(p: SimPlayer): boolean {
    return this.sim.impact.flair > 0 && !!p.handle && (this.carrierState(p, carrierScratch).effort ?? 0) > 0.6;
  }

  /** Swap in this slot's Blender carrier once its GLB and the shared clips have loaded. */
  private ensureGlbPlayer(p: SimPlayer, m: PlayerModel, index: number): void {
    const cur = this.glbPlayers[index];
    if (cur && cur.slot === p.id) return;
    const id = `carrier_${p.id}`;
    if (!this.assets.isUsable(id)) return;
    if (cur) this.releaseGlbPlayer(index, m);
    const inst = this.assets.instance(id);
    const animator = new PlayerAnimator(inst, p.color, { walk: T.player.walkSpeed, sprint: T.player.sprintSpeed });
    if (inst.fallback || !animator.complete || !inst.object.getObjectByName('hand_L')) {
      animator.dispose();
      this.assets.release(inst); // not the model we expect: keep the procedural carrier
      return;
    }
    inst.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.receiveShadow = true;
    });
    m.body.visible = false;
    m.root.add(inst.object);
    this.glbPlayers[index] = { inst, animator, slot: p.id };
  }

  private releaseGlbPlayer(index: number, m: PlayerModel): void {
    const g = this.glbPlayers[index];
    if (!g) return;
    g.animator.dispose();
    this.assets.release(g.inst);
    m.body.visible = true;
    this.glbPlayers[index] = null;
  }

  /** Visual state for the carrier animator: only values the snapshots also carry. */
  private carrierState(p: SimPlayer, out: CarrierVisualState): CarrierVisualState {
    const v = p.body.linvel();
    out.speed = Math.hypot(v.x, v.z);
    out.stumbling = p.stumble > 0;
    out.effort = 0;
    // on a belt the feet have to keep up with the belt, not with the ground: running to stay where you are
    const belt = p.onGround ? this.sim.machineForces.beltAt(p.track.p) : null;
    if (belt && this.sim.impact.flair > 0) {
      const [rx, rz] = [v.x - belt.x, v.z - belt.z];
      out.speed = Math.hypot(rx, rz);
      const b = Math.hypot(belt.x, belt.z);
      if (b > 0.3 && out.speed > 0.6) out.effort = Math.max(0, Math.min(1, -(rx * belt.x + rz * belt.z) / (b * out.speed))) * Math.min(1, b / 1.2);
    }
    // standing on a deck that moves is standing still
    const deck = p.onGround ? this.sim.platforms.deckSpeed(p) : null;
    if (deck) out.speed = Math.hypot(v.x - deck.x, v.z - deck.z);
    out.vy = v.y;
    out.onGround = p.onGround;
    out.carrying = p.handle !== null;
    out.stunned = p.stun > 0;
    out.brace = out.carrying && (this.sim.grandma.emergency || this.sim.tiltDeg > 22 || (this.sim.impact.flair > 0 && !!this.machines.jetAt(this.sim, p.track.p)));
    return out;
  }

  private animateGlbPlayer(p: SimPlayer, animator: PlayerAnimator): void {
    const state = this.carrierState(p, carrierScratch);
    let grip: GripTarget | null = null;
    const h = p.handle ? T.chair.handles.find((x) => x.id === p.handle) : undefined;
    if (h) {
      // the handle as the simulation has it: the chair group follows the interpolated chair body
      this.chair.updateMatrixWorld(true);
      this.chair.localToWorld(gripScratch.point.set(h.x, 0, h.z));
      this.chair.getWorldQuaternion(_q2);
      gripScratch.pole.set(0, 0, Math.sign(h.z)).applyQuaternion(_q2);
      gripScratch.up.set(0, 1, 0).applyQuaternion(_q2);
      grip = gripScratch;
    }
    animator.calm = this.still;
    animator.update(this.frameDt, state, grip);
  }

  /** The carrier animator for a player index (tests / debug). */
  playerAnimator(index: number): PlayerAnimator | null {
    return this.glbPlayers[index]?.animator ?? null;
  }

  /**
   * Swap in the Blender chair as soon as chair.glb has loaded. It is parented inside the existing
   * chair group (same pivot), so physics pose, handle points and the players' hands are unchanged.
   * The procedural chair's meshes are only hidden, and come back if the GLB is ever released.
   */
  private ensureGlbChair(): void {
    if (this.glbChair || !this.assets.isReady('chair')) return;
    const inst = this.assets.instance('chair');
    const grips = new Map<string, THREE.MeshStandardMaterial>();
    for (const h of T.chair.handles) {
      const g = inst.object.getObjectByName(`grip_${h.id}`) as THREE.Mesh | undefined;
      if (!g) {
        this.assets.release(inst); // not the model we expect: keep the procedural chair
        return;
      }
      const mat = (g.material as THREE.MeshStandardMaterial).clone(); // own material per grip
      g.material = mat;
      grips.set(h.id, mat);
    }
    inst.object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.receiveShadow = true;
    });
    for (const c of this.chair.children) c.visible = false;
    this.chair.add(inst.object);
    this.glbChair = { inst, grips };
  }

  /** Swap in the Blender Grandma as soon as grandma.glb has loaded (keeps the procedural one as fallback). */
  private ensureGlbGrandma(): void {
    if (this.glbGrandma || !this.assets.isReady('grandma')) return;
    const inst = this.assets.instance('grandma');
    const o = inst.object;
    const head = o.getObjectByName('head');
    const wig = o.getObjectByName('wig');
    if (!head || !wig) {
      this.assets.release(inst); // not the model we expect: keep the procedural Grandma
      return;
    }
    const wigRoot = o.getObjectByName('wig_root') ?? null;
    const bald = o.getObjectByName('bald_hair') ?? null;
    const slipper = o.getObjectByName('slipper_held') ?? null;
    if (bald) bald.visible = false;
    if (slipper) slipper.visible = false;
    o.traverse((c) => {
      // skinned meshes move with their bones; their bind-pose bounds would cull wrongly mid-animation
      if ((c as THREE.SkinnedMesh).isSkinnedMesh) c.frustumCulled = false;
      if (!NOT_IN_PORTRAIT.has(c.name)) c.layers.enable(PORTRAIT_LAYER);
    });
    this.scene.add(o);
    this.grandma.root.visible = false;
    o.add(this.grandma.zzz); // reuse the sleep "z" marker
    // the flying wig uses the same mesh, re-centred on the head (its pivot = head centre)
    const wigMesh = wig as THREE.Mesh;
    const loose = new THREE.Mesh(wigMesh.geometry, wigMesh.material);
    loose.position.set(0, -GRANDMA_HEAD_CENTRE.y, -GRANDMA_HEAD_CENTRE.z);
    loose.castShadow = true;
    this.looseWig.clear();
    this.looseWig.add(loose);
    this.glbGrandma = {
      inst,
      animator: new GrandmaAnimator(inst),
      head,
      wig,
      wigRoot,
      wigRest: wigRoot ? wigRoot.position.clone() : new THREE.Vector3(),
      bald,
      slipper,
    };
  }

  private grandmaVisualState(): GrandmaVisualState {
    const g = this.sim.grandma;
    return {
      mood: this.stage.active ? this.stage.mood : g.mood,
      tantrum: this.sim.tantrumTimer > 0,
      surprise: this.sim.surprises.current?.kind ?? null,
      emergency: g.emergency,
      fallen: g.fallen,
      slip: g.slip,
    };
  }

  private animateGlbGrandma(dt: number): void {
    const G = this.glbGrandma!;
    const state = this.grandmaVisualState();
    G.animator.still = this.still;
    G.animator.update(dt, state);
    this.wigHop = Math.max(0, this.wigHop - dt * 0.45);
    if (G.slipper) G.slipper.visible = state.tantrum;
    const zzz = this.grandma.zzz;
    zzz.visible = state.mood === 'SLEEPING' || state.surprise === 'doze';
    if (zzz.visible) zzz.position.y = 1.35 + ((this.t * 0.5) % 0.4);
    // wig pops up on big jumps/falls (no clip touches the wig_root bone)
    if (G.wigRoot) {
      const lift = this.sim.grandma.fallen ? 0.25 : Math.max(this.still ? 0 : this.wigHop, (this.sim.chair.linvel().y - 2) * 0.05, 0);
      const k = Math.min(1, dt * 10);
      const cur = G.wigRoot.position.y - G.wigRest.y;
      G.wigRoot.position.y = G.wigRest.y + cur + (lift - cur) * k;
    }
  }

  private animateGrandma(dt: number): void {
    const g = this.sim.grandma;
    const m = this.grandma;
    const t = this.t;
    const mood = this.stage.active ? this.stage.mood : g.mood;
    let brow = 0;
    let mouthOpen = 0.4;
    let armUp = 0;
    let shake = 0;
    switch (mood) {
      case 'HAPPY':
      case 'CELEBRATING':
        brow = 0.25;
        mouthOpen = 0.9;
        armUp = mood === 'CELEBRATING' ? 2.6 + Math.sin(t * 12) * 0.4 : 0;
        break;
      case 'ANNOYED':
        brow = -0.3;
        mouthOpen = 0.25;
        break;
      case 'ANGRY':
        brow = -0.55;
        mouthOpen = 0.6;
        shake = 0.04;
        armUp = 1.2 + Math.sin(t * 14) * 0.6; // shaking a fist
        break;
      case 'SCARED':
        brow = 0.45;
        mouthOpen = 1.4;
        armUp = 0.9;
        break;
      case 'PANICKING':
        brow = 0.6;
        mouthOpen = 1.8;
        armUp = 2.2 + Math.sin(t * 25) * 0.7;
        shake = 0.05;
        break;
      case 'SLEEPING':
        brow = 0;
        mouthOpen = 0.2;
        break;
      case 'CONFUSED':
        brow = 0.3;
        mouthOpen = 0.5;
        break;
    }
    const k = Math.min(1, dt * 10);
    m.browL.rotation.z += (brow - m.browL.rotation.z) * k;
    m.browR.rotation.z += (-brow - m.browR.rotation.z) * k;
    m.browL.position.y = 0.13 + Math.abs(brow) * 0.03 * Math.sign(brow);
    m.browR.position.y = m.browL.position.y;
    const blink = t % 4.2;
    m.eyes.scale.y = mood === 'SLEEPING' ? 0.08 : blink < 0.16 ? 1 - 0.92 * Math.sin((blink / 0.16) * Math.PI) : 1;
    const ms = m.mouth.scale;
    ms.y += (mouthOpen * 0.5 - ms.y) * k;
    m.armL.rotation.z += (-armUp * 0.8 - m.armL.rotation.z) * k;
    m.armR.rotation.z += (armUp * 0.8 - m.armR.rotation.z) * k;
    m.armL.rotation.x = -armUp * 0.3;
    m.armR.rotation.x = -armUp * 0.3;
    m.head.position.x = Math.sin(t * 40) * shake;
    m.head.rotation.z = mood === 'SLEEPING' ? 0.35 : Math.sin(t * 1.3) * 0.05;
    const tantrum = this.sim.tantrumTimer > 0;
    m.slipper.visible = tantrum;
    if (tantrum) {
      m.armR.rotation.z = 2.4;
      m.armR.rotation.x = Math.sin(t * 22) * 1.4;
      m.browL.rotation.z = -0.6;
      m.browR.rotation.z = 0.6;
    }
    m.zzz.visible = mood === 'SLEEPING' || this.sim.surprises.current?.kind === 'doze';
    if (m.zzz.visible) m.zzz.position.y = 1.2 + ((t * 0.5) % 0.4);
    // wig pops up on big jumps/falls
    const lift = g.fallen ? 0.25 : Math.max(0, this.sim.chair.linvel().y - 2) * 0.05;
    m.wig.position.y += (lift - m.wig.position.y) * k;
  }

  /** Solid things tall enough to hide the team, for the current course (vehicles are added per frame). */
  private viewBlockers(): Blocker[] {
    const sim = this.sim;
    const key = `${sim.levelVersion}:${[...sim.chunks.keys()].join()}`;
    if (key !== this.blockerKey) {
      this.blockerKey = key;
      const boxes = [...sim.level.boxes, ...[...sim.chunks.values()].flatMap((c) => c.boxes)];
      this.blockers = boxes
        .filter((b) => b.collide !== false && b.kind !== 'boundary' && b.kind !== 'machine' && b.pos[1] + b.half[1] > 1.1)
        .map((b) => ({ c: { x: b.pos[0], y: b.pos[1], z: b.pos[2] }, h: { x: b.half[0], y: b.half[1], z: b.half[2] } }));
      if (sim.course === 'story') for (const f of DOOR_FRAMES) this.blockers.push({ c: { x: 0, y: 2.75, z: f.z }, h: { x: f.gap + 0.3, y: 0.25, z: 0.25 } });
    }
    const near = this.sim.chairTrack.p;
    const live = sim.movers
      .filter((m) => 'box' in m.def.shape && m.def.model !== 'truck' && Math.abs(m.track.p.z - near.z) < 10 && Math.abs(m.track.p.x - near.x) < 8)
      .map((m) => {
        const h = (m.def.shape as { box: [number, number, number] }).box;
        return { c: m.track.p, h: { x: h[0], y: h[1], z: h[2] } };
      });
    return live.length ? [...this.blockers, ...live] : this.blockers;
  }

  private cameraSpot(target: THREE.Vector3, lift: number, zoom: number): THREE.Vector3 {
    const f = this.frame;
    const pitch = Math.min(1.3, this.camPitch + f.pitch + lift);
    const dist = (f.dist + this.rise * 0.5) * zoom;
    const p = new THREE.Vector3(
      target.x + Math.sin(this.camYaw) * Math.cos(pitch) * dist,
      target.y + Math.sin(pitch) * dist + 0.6 * zoom,
      target.z + Math.cos(this.camYaw) * Math.cos(pitch) * dist,
    );
    if (this.sim.course === 'endless') {
      p.x = THREE.MathUtils.clamp(p.x, -(ENDLESS_HALF - 0.4), ENDLESS_HALF - 0.4);
      p.z = Math.min(p.z, 6.6);
    } else {
      const cameraWidth = this.sim.human.track.p.z > NEIGHBORHOOD.startZ ? 5.6 : NEIGHBORHOOD.halfWidth - 0.4;
      p.x = THREE.MathUtils.clamp(p.x, -cameraWidth, cameraWidth);
      p.z = THREE.MathUtils.clamp(p.z, NEIGHBORHOOD.endZ + 0.6, 3.6);
    }
    return p;
  }

  private updateCamera(dt: number): void {
    const pp = this.sim.human.track.p;
    const c = this.sim.chairTrack.p;
    // thrown into the air or lifted by a platform: the picture goes up with the chair, softly, and a little further back
    const high = this.sim.platforms.any ? Math.max(0, c.y - 0.95) : 0;
    this.rise = high > 0.05 || this.rise > 0.01 ? this.rise + (high - this.rise) * (1 - Math.exp(-dt * (this.still ? 4 : 7))) : 0;
    const target = new THREE.Vector3(pp.x * 0.55 + c.x * 0.45, 1.0 + this.rise * 0.9, pp.z * 0.55 + c.z * 0.45);
    // walls, shelves, lorries: rise over them if that's enough, otherwise move in front of them
    const eyes = [{ x: pp.x, y: 1.3 + this.rise, z: pp.z }, { x: c.x, y: 1.7 + this.rise, z: c.z }];
    const want = clearView(eyes, (lift) => this.cameraSpot(target, lift, 1), this.viewBlockers());
    // get out of the way quickly, settle back slowly, so passing things don't make the view pump
    const ease = (cur: number, to: number, closer: boolean) => cur + (to - cur) * (1 - Math.exp(-dt * (closer ? 7 : 1.8)));
    this.view.lift = ease(this.view.lift, want.lift, want.lift > this.view.lift);
    this.view.zoom = ease(this.view.zoom, want.zoom, want.zoom < this.view.zoom);
    const desired = this.cameraSpot(target, this.view.lift, this.view.zoom);
    // look a little past the team: what's coming matters more than what's behind
    const look = target.clone();
    look.x -= Math.sin(this.camYaw) * LOOK_PAST;
    look.z -= Math.cos(this.camYaw) * LOOK_PAST;
    const k = 1 - Math.exp(-dt * 8);
    this.camPos.lerp(desired, k);
    this.camLook.lerp(look, k);
    if (this.camera.view) {
      this.camera.fov = this.frame.fov;
      this.camera.clearViewOffset(); // also refreshes the projection
      if (this.still) {
        this.camPos.copy(desired); // no swoop from the menu
        this.camLook.copy(look);
      }
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.trauma = Math.max(0, this.trauma - dt * 2.2);
    const s = this.still ? 0 : this.trauma * this.trauma * this.shakeAmount;
    if (s > 0.001) {
      const t = this.t * 31;
      this.camera.translateX(Math.sin(t) * SHAKE.move * s);
      this.camera.translateY(Math.sin(t * 1.31 + 1) * SHAKE.move * s);
      this.camera.rotateZ(Math.sin(t * 0.83 + 2) * SHAKE.roll * s);
    }
  }

  private stageSpot(): { x: number; z: number } {
    return this.sim.course === 'story' ? STAGE_AT.story : tallScreen() ? STAGE_AT.endlessTall : STAGE_AT.endless;
  }

  /**
   * The menu's view: from the front, a little to one side, so all five faces show. The picture is
   * slid sideways (or up, on a tall phone) with a view offset to leave room for the buttons.
   */
  private stageCamera(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const tall = tallScreen();
    const drift = this.still ? 0 : Math.sin(this.t * 0.22) * 0.09;
    const yaw = -0.36 + drift;
    // indoors the back wall is close behind the camera
    const dist = tall ? (this.sim.course === 'story' ? 6.9 : 9) : 6.6;
    const at = this.stageSpot();
    _spot.set(at.x, tall ? 1.3 : 1.42, at.z);
    this.camPos.set(_spot.x + Math.sin(yaw) * dist, tall ? 2.6 : 2.15, _spot.z + Math.cos(yaw) * dist);
    this.camLook.copy(_spot);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(_spot);
    const fov = tall ? (this.sim.course === 'story' ? 64 : 52) : 42;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const dx = tall ? 0 : Math.round(w * (w <= 820 ? 0.24 : 0.2));
    const dy = tall ? Math.round(h * 0.08) : 0;
    this.camera.setViewOffset(w, h, -dx, dy, w, h);
    this.trauma = 0;
  }

  /**
   * Grandma faces away from the gameplay camera, so her real face is drawn a second time into a small
   * window in the HUD (the camera itself is never taken away from the player). Returns false when it
   * can't be shown: model not loaded, or the device is already struggling.
   */
  private drawPortrait(): boolean {
    const r = this.portraitRect;
    const G = this.glbGrandma;
    if (!r || !G || this.renderer.getPixelRatio() <= 0.75 || r.w < 8) return false;
    const root = G.inst.object;
    root.getWorldQuaternion(_q2);
    const cam = this.portraitCam;
    cam.up.set(0, 1, 0).applyQuaternion(_q2);
    cam.position.set(0.22, 0.02, -1.25).applyQuaternion(_q2).add(this.grandmaHeadWorld);
    cam.position.y += 0.05;
    cam.lookAt(_look.set(0, 0.07, 0).applyQuaternion(_q2).add(this.grandmaHeadWorld));
    const R = this.renderer;
    const y = window.innerHeight - r.y - r.h;
    const bg = this.scene.background;
    this.scene.background = this.portraitBg;
    R.shadowMap.autoUpdate = false;
    R.setScissorTest(true);
    R.setScissor(r.x, y, r.w, r.h);
    R.setViewport(r.x, y, r.w, r.h);
    R.render(this.scene, cam);
    R.setScissorTest(false);
    R.setViewport(0, 0, window.innerWidth, window.innerHeight);
    R.shadowMap.autoUpdate = true;
    this.scene.background = bg;
    return true;
  }

  /** Where the HUD's face window is on screen (CSS pixels), or null for none. */
  setPortraitRect(r: { x: number; y: number; w: number; h: number } | null): void {
    this.portraitRect = r;
  }
  /** Whether Grandma's live face was drawn in the last frame (the HUD shows an emoji otherwise). */
  portraitLive = false;
  private portraitRect: { x: number; y: number; w: number; h: number } | null = null;
  private portraitCam = (() => {
    const c = new THREE.PerspectiveCamera(34, 1, 0.1, 10);
    c.layers.set(PORTRAIT_LAYER);
    return c;
  })();
  private portraitBg = new THREE.Color(0xffdfae);
  private view = { lift: 0, zoom: 1 };
  /** m the picture is raised while the team is off the ground */
  private rise = 0;
  private frame = framing(16 / 9);
  private blockers: Blocker[] = [];
  private blockerKey = '';

  worldToScreen(v: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight, visible: p.z < 1 };
  }
}
