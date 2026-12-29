import * as THREE from 'three';
import type { AssetInstance } from './AssetManager';

/**
 * Drives one Blender carrier (carrier_0 … carrier_3) from gameplay state, for local players, remote
 * players and AI teammates alike. Purely visual: it reads values that the simulation and multiplayer
 * snapshots already carry (velocity, ground contact, stun, handle) and never writes back.
 *
 *  body : one looping base clip chosen from the state (Idle/Walk/Run, Carry_*, Brace, Jump), blended
 *         by weight; locomotion playback speed follows the real movement speed
 *  extra: one-shots on top (Grab, Release, Land, Stumble, Fall, Recover)
 *  hands: while holding a handle, a two-bone IK puts both hands on the grip (targets come from the
 *         chair pose, i.e. the authoritative simulation). The physics tether lets a handle drift up to
 *         ~0.6 m from the shoulder (about 1 frame in 10), beyond a straight arm, so a "reach assist"
 *         bends the torso towards it (a deep bow when the chair rests on the floor), squats for a
 *         handle near the floor (knees bend exactly as much as the body drops, so the feet stay
 *         planted), slides the model up to 0.15 m and finally stretches the arm up to 12% (cartoon). All of this only moves bones of this model; it applies no forces.
 *
 * No per-frame allocations: all scratch vectors are module-level.
 */

export const CARRIER_CLIPS = [
  'Idle', 'Walk', 'Run', 'Jump', 'Land', 'Grab', 'Release',
  'Carry_Idle', 'Carry_Walk', 'Carry_Run', 'Brace', 'Stumble', 'Fall', 'Recover',
] as const;
export type CarrierClip = (typeof CARRIER_CLIPS)[number];
export type BaseClip = 'Idle' | 'Walk' | 'Run' | 'Jump' | 'Carry_Idle' | 'Carry_Walk' | 'Carry_Run' | 'Brace';
export type OneShot = 'Grab' | 'Release' | 'Land' | 'Stumble' | 'Fall' | 'Recover';

/** Bones every carrier has, with identical names and rest orientations (the clips rely on it). */
export const CARRIER_BONES = [
  'root', 'pelvis', 'spine', 'chest', 'neck', 'head',
  'shoulder_L', 'upperarm_L', 'forearm_L', 'hand_L', 'shoulder_R', 'upperarm_R', 'forearm_R', 'hand_R',
  'thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R',
] as const;

/** Speeds the locomotion clips were authored for (m/s): tuning.player.walkSpeed / sprintSpeed. */
const DESIGN: Partial<Record<BaseClip, number>> = { Walk: 3.2, Run: 5.0, Carry_Walk: 3.2, Carry_Run: 5.0 };
const LOCOMOTION = new Set<BaseClip>(['Walk', 'Run', 'Carry_Walk', 'Carry_Run']);
/** How fast the body goes after a handle that gets away (per second), and how gently it straightens up again. */
const REACH_OUT = 26;
const REACH_BACK = 8;
/** Ease towards `want`: quickly when reaching further, slowly when relaxing. */
const reachEase = (cur: number, want: number, dt: number) => cur + (want - cur) * (1 - Math.exp(-dt * (want > cur ? REACH_OUT : REACH_BACK)));
/** Reach assist limits: torso bend (rad), model slide (m), arm stretch (factor). */
export const REACH = { lean: 0.6, leanLow: 1.05, squat: 0.2, shift: 0.15, stretch: 1.12 };
/** Thigh + shin length (m) used to keep the feet planted while squatting. */
const LEG = 0.52;
const ONESHOT_LEN: Record<OneShot, number> = { Grab: 0.3, Release: 0.4, Land: 0.33, Stumble: 0.6, Fall: 0.4, Recover: 0.6 };

export interface CarrierVisualState {
  /** horizontal speed (m/s) */
  speed: number;
  /** vertical velocity (m/s) */
  vy: number;
  onGround: boolean;
  carrying: boolean;
  stunned: boolean;
  /** brace for a fall: emergency or a strong tilt while carrying; or a jet of water in the face */
  brace: boolean;
  /** shoved: still up, but the legs are all over the place */
  stumbling?: boolean;
  /** 0..1 how hard they are working against a conveyor belt */
  effort?: number;
}

export interface SpeedLimits {
  walk: number;
  sprint: number;
}

/** Which looping clip fits the moment (most urgent first). Pure, so it is unit-tested. */
export function selectBase(s: CarrierVisualState, airTime: number, lim: SpeedLimits): BaseClip {
  if (!s.onGround && (s.vy > 0.6 || airTime > 0.15)) return 'Jump';
  const run = (lim.walk + lim.sprint) / 2;
  if (s.carrying) {
    if (s.brace) return 'Brace';
    if (s.speed > run) return 'Carry_Run';
    return s.speed > 0.35 ? 'Carry_Walk' : 'Carry_Idle';
  }
  if (s.speed > run) return 'Run';
  return s.speed > 0.35 ? 'Walk' : 'Idle';
}

/** Playback speed of a looping clip so the feet keep up with the movement. */
export function clipTimeScale(clip: BaseClip, speed: number): number {
  const d = DESIGN[clip];
  if (!d) return 1;
  return THREE.MathUtils.clamp(speed / d, 0.55, 1.7);
}

/** Hand targets for one handle, in world space (both from the chair = the simulation). */
export interface GripTarget {
  /** handle point on the pole */
  point: THREE.Vector3;
  /** pole direction, pointing from the chair out towards the carrier */
  pole: THREE.Vector3;
  /** chair up */
  up: THREE.Vector3;
}

// ── scratch (no allocations per frame) ──
const _s = new THREE.Vector3();
const _e = new THREE.Vector3();
const _w = new THREE.Vector3();
const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _side = new THREE.Vector3();
const _right = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _poleHint = new THREE.Vector3();
const _fingers = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qw = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _th = [0, 0];
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _targets = [new THREE.Vector3(), new THREE.Vector3()];
const _fingerTargets = [new THREE.Vector3(), new THREE.Vector3()];
const _palmTargets = [new THREE.Vector3(), new THREE.Vector3()];

interface Arm {
  side: -1 | 1;
  shoulder: THREE.Bone;
  upper: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  /** rest lengths: shoulder→elbow, elbow→wrist */
  a: number;
  b: number;
  /** hand-local axes at rest: along the hand (wrist → fingers), palm normal */
  axis: THREE.Vector3;
  palm: THREE.Vector3;
  /** rest offsets of the elbow and wrist joints (stretched a little when a handle is out of reach) */
  foreRest: THREE.Vector3;
  handRest: THREE.Vector3;
  /** IK result, kept to blend against the clip pose */
  qUpper: THREE.Quaternion;
  qFore: THREE.Quaternion;
  qHand: THREE.Quaternion;
}

/** Rotate `bone` (in world space) so its direction from `from` to `to` turns into `from` → `target`. */
function aimBone(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3, target: THREE.Vector3): void {
  _a.subVectors(to, from).normalize();
  _b.subVectors(target, from).normalize();
  if (_a.lengthSq() < 1e-10 || _b.lengthSq() < 1e-10) return;
  _q.setFromUnitVectors(_a, _b);
  bone.getWorldQuaternion(_qw);
  _qw.premultiply(_q);
  bone.parent!.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_qw));
  bone.updateMatrixWorld(true);
}

/** Rotate a bone by `angle` about a world-space axis (keeps the rest of its pose). */
export function turnWorld(bone: THREE.Bone, axis: THREE.Vector3, angle: number): void {
  _q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_qw);
  _qw.premultiply(_q);
  bone.parent!.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_qw));
  bone.updateMatrixWorld(true);
}

export class PlayerAnimator {
  readonly root: THREE.Object3D;
  /** this instance's own copy of DDG_TeamColor (never shared between carriers) */
  readonly teamMaterial: THREE.MeshStandardMaterial | null;
  private actions = new Map<CarrierClip, THREE.AnimationAction>();
  private weights = new Map<BaseClip, number>();
  private base: BaseClip = 'Idle';
  private oneShot: { clip: OneShot; t: number; len: number } | null = null;
  private prev: CarrierVisualState = { speed: 0, vy: 0, onGround: true, carrying: false, stunned: false, brace: false };
  private started = false;
  private airTime = 0;
  private fellOver = false;
  private ik = 0;
  private lean = 0;
  private spineClip = new THREE.Quaternion();
  private leanAxis = new THREE.Vector3(1, 0, 0);
  private reachShift = 0;
  private shift = new THREE.Vector3();
  private squat = 0;
  private legs: { thigh: THREE.Bone; shin: THREE.Bone; foot: THREE.Bone }[] = [];
  private arms: Arm[] = [];
  private spine: THREE.Bone | null;
  private ponytail: THREE.Bone | null;
  private ponyRest = new THREE.Quaternion();
  private ponySwing = 0;
  private ponyVel = 0;
  private t = 0;
  private effort = 0;
  private wobble = 0;
  /** reduced motion: they lean, but don't sway */
  calm = false;
  private ownedMaterials: THREE.Material[] = [];
  /** last IK error (m) per hand, for tests/debug */
  readonly handError: [number, number] = [0, 0];
  /** reach assist in use (debug): shoulder→target excess before assist (m), lean (rad), slide (m), arm stretch */
  readonly reach = { excess: 0, lean: 0, squat: 0, shift: 0, stretch: 1 };

  constructor(
    private inst: AssetInstance,
    teamColor: number,
    private lim: SpeedLimits = { walk: 3.2, sprint: 5 },
  ) {
    this.root = inst.object;
    // own team material: cloning a character must never recolour another one
    let team: THREE.MeshStandardMaterial | null = null;
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.frustumCulled = false; // bind-pose bounds would cull mid-animation
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const next = mats.map((m) => {
        if (m.name !== 'DDG_TeamColor') return m;
        if (!team) {
          team = (m as THREE.MeshStandardMaterial).clone();
          team.color.setHex(teamColor);
          this.ownedMaterials.push(team);
        }
        return team;
      });
      mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
    });
    this.teamMaterial = team;
    const bone = (n: string) => (this.root.getObjectByName(n) as THREE.Bone | undefined) ?? null;
    this.spine = bone('spine');
    for (const side of ['L', 'R']) {
      const thigh = bone(`thigh_${side}`);
      const shin = bone(`shin_${side}`);
      const foot = bone(`foot_${side}`);
      if (thigh && shin && foot) this.legs.push({ thigh, shin, foot });
    }
    this.ponytail = bone('ponytail');
    if (this.ponytail) this.ponyRest.copy(this.ponytail.quaternion);
    this.root.updateMatrixWorld(true);
    for (const [side, s] of [['L', -1], ['R', 1]] as const) {
      const shoulder = bone(`shoulder_${side}`);
      const upper = bone(`upperarm_${side}`);
      const fore = bone(`forearm_${side}`);
      const hand = bone(`hand_${side}`);
      if (!shoulder || !upper || !fore || !hand) continue;
      upper.getWorldPosition(_s);
      fore.getWorldPosition(_e);
      hand.getWorldPosition(_w);
      // at rest the hand continues the forearm; the palm faces the body (towards -side X)
      hand.getWorldQuaternion(_qw).invert();
      const axis = _d.subVectors(_w, _e).normalize().clone().applyQuaternion(_qw);
      const palm = new THREE.Vector3(-s, 0, 0);
      this.root.getWorldQuaternion(_q);
      palm.applyQuaternion(_q).applyQuaternion(_qw);
      palm.addScaledVector(axis, -palm.dot(axis)).normalize();
      this.arms.push({
        side: s, shoulder, upper, fore, hand,
        a: _s.distanceTo(_e), b: _e.distanceTo(_w), axis, palm,
        foreRest: fore.position.clone(), handRest: hand.position.clone(),
        qUpper: new THREE.Quaternion(), qFore: new THREE.Quaternion(), qHand: new THREE.Quaternion(),
      });
    }
    const mixer = inst.mixer;
    if (mixer)
      for (const name of CARRIER_CLIPS) {
        const clip = inst.clips.find((c) => c.name === name);
        if (!clip) continue;
        const a = mixer.clipAction(clip);
        const once = !['Idle', 'Walk', 'Run', 'Carry_Idle', 'Carry_Walk', 'Carry_Run', 'Brace'].includes(name);
        a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        a.clampWhenFinished = once;
        a.enabled = true;
        a.setEffectiveWeight(0);
        a.play();
        this.actions.set(name, a);
      }
    this.actions.get('Idle')?.setEffectiveWeight(1);
    this.weights.set('Idle', 1);
  }

  /** True when every clip the animator needs is available. */
  get complete(): boolean {
    return CARRIER_CLIPS.every((c) => this.actions.has(c));
  }

  get currentBase(): BaseClip {
    return this.base;
  }

  get currentOneShot(): OneShot | null {
    return this.oneShot?.clip ?? null;
  }

  get ikWeight(): number {
    return this.ik;
  }

  setTeamColor(hex: number): void {
    this.teamMaterial?.color.setHex(hex);
  }

  private trigger(clip: OneShot): void {
    const a = this.actions.get(clip);
    if (!a) return;
    a.reset();
    a.play();
    this.oneShot = { clip, t: 0, len: Math.min(ONESHOT_LEN[clip], a.getClip().duration || ONESHOT_LEN[clip]) };
  }

  /** Release reason from the simulation ('stretch'/'grip' = ripped out of the hands). */
  onRelease(reason: string): void {
    if (reason === 'stretch' || reason === 'grip') this.trigger('Stumble');
  }

  /**
   * Call once per frame AFTER the mixer has advanced (AssetManager.update) and after the model's
   * root has been placed. `grip` is the held handle (null when not carrying).
   */
  update(dt: number, s: CarrierVisualState, grip: GripTarget | null): void {
    this.t += dt;
    const p = this.prev;
    // ── events from state changes ──
    if (this.started) {
      if (s.stunned && !p.stunned) {
        this.fellOver = !s.onGround;
        this.trigger(this.fellOver ? 'Fall' : 'Stumble');
      } else if (!s.stunned && p.stunned && this.fellOver) {
        this.trigger('Recover');
        this.fellOver = false;
      } else if (s.stumbling && !p.stumbling && !s.stunned && this.oneShot?.clip !== 'Recover') this.trigger('Stumble');
      else if (s.carrying && !p.carrying) this.trigger('Grab');
      else if (!s.carrying && p.carrying && this.oneShot?.clip !== 'Stumble') this.trigger('Release');
      else if (s.onGround && !p.onGround && this.airTime > 0.2 && !s.stunned) this.trigger('Land');
    }
    this.airTime = s.onGround ? 0 : this.airTime + dt;
    Object.assign(p, s);
    this.started = true;

    // ── base clip: weights move towards the chosen clip; locomotion keeps its phase ──
    const next = selectBase(s, this.airTime, this.lim);
    if (next !== this.base) {
      const from = this.actions.get(this.base);
      const to = this.actions.get(next);
      if (to && from && LOCOMOTION.has(next) && LOCOMOTION.has(this.base)) {
        to.time = (from.time / Math.max(1e-3, from.getClip().duration)) * to.getClip().duration;
      } else if (to && (this.weights.get(next) ?? 0) < 0.05) to.reset().play();
      this.base = next;
    }
    const fade = Math.min(1, dt / 0.15);
    let os = 0;
    if (this.oneShot) {
      const o = this.oneShot;
      o.t += dt;
      const fin = Math.max(0, o.len - 0.12);
      os = o.t < 0.06 ? o.t / 0.06 : o.t > fin ? Math.max(0, 1 - (o.t - fin) / 0.12) : 1;
      if (o.clip === 'Fall' && s.stunned) os = Math.max(os, o.t > 0.06 ? 1 : os); // stay down while stunned
      if (o.t >= o.len && !(o.clip === 'Fall' && s.stunned)) this.oneShot = null;
    }
    for (const name of ['Idle', 'Walk', 'Run', 'Jump', 'Carry_Idle', 'Carry_Walk', 'Carry_Run', 'Brace'] as BaseClip[]) {
      const w0 = this.weights.get(name) ?? 0;
      const w = w0 + ((name === this.base ? 1 : 0) - w0) * fade;
      this.weights.set(name, w);
      const a = this.actions.get(name);
      if (!a) continue;
      a.setEffectiveWeight(w * (1 - os));
      if (name === this.base) a.setEffectiveTimeScale(clipTimeScale(name, s.speed));
    }
    for (const name of ['Grab', 'Release', 'Land', 'Stumble', 'Fall', 'Recover'] as OneShot[]) {
      const a = this.actions.get(name);
      if (a) a.setEffectiveWeight(this.oneShot?.clip === name ? os : 0);
    }

    // ── ponytail: lags behind movement and bounces (visual spring) ──
    if (this.ponytail) {
      const target = -Math.min(1, s.speed / 5) * 0.5 + (s.onGround ? 0 : 0.4);
      this.ponyVel += ((target - this.ponySwing) * 60 - this.ponyVel * 7) * dt;
      this.ponySwing += this.ponyVel * dt;
      this.ponytail.quaternion.copy(this.ponyRest);
      this.ponytail.rotateX(this.ponySwing);
    }

    this.struggle(s, dt);

    // ── hands on the handle ──
    const want = s.carrying && grip && !s.stunned ? 1 : 0;
    this.ik += (want - this.ik) * Math.min(1, dt / (want ? 0.12 : 0.18));
    if (this.ik < 0.01 || !grip) {
      for (const arm of this.arms) {
        arm.fore.position.copy(arm.foreRest);
        arm.hand.position.copy(arm.handRest);
      }
      this.lean += (0 - this.lean) * Math.min(1, dt * 6);
      this.shift.multiplyScalar(1 - Math.min(1, dt * 6));
      this.squat += (0 - this.squat) * Math.min(1, dt * 6);
      this.root.position.copy(this.shift);
      this.applySquat();
      this.applyLean();
      return;
    }
    this.solveHands(grip, dt);
  }

  /** Leaning into it and heaving against a belt; swaying about while stumbling. Before the hands, so they stay on the pole. */
  private struggle(s: CarrierVisualState, dt: number): void {
    this.effort += ((s.effort ?? 0) - this.effort) * Math.min(1, dt * 6);
    this.wobble += ((s.stumbling ? 1 : 0) - this.wobble) * Math.min(1, dt * (s.stumbling ? 14 : 4));
    if (!this.spine || (this.effort < 0.02 && this.wobble < 0.02)) return;
    this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(_q2);
    // forward is -Z, so bending forward turns about -X
    const heave = this.effort * (0.3 + (this.calm ? 0 : 0.09 * Math.sin(this.t * 11)));
    turnWorld(this.spine, _right.set(-1, 0, 0).applyQuaternion(_q2), heave);
    if (!this.calm) turnWorld(this.spine, _right.set(0, 0, 1).applyQuaternion(_q2), this.wobble * 0.3 * Math.sin(this.t * 9) + this.effort * 0.07 * Math.sin(this.t * 5.5));
  }

  /** Drop the model by `squat` metres and bend the knees so the feet stay where they were. */
  private applySquat(): void {
    if (this.squat < 1e-4 || !this.legs.length) return;
    this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(_q2);
    _right.set(1, 0, 0).applyQuaternion(_q2);
    // extra knee bend per leg from its current hip-to-ankle height (the clip may already crouch):
    // with thigh and shin at +-phi the height is LEG*cos(phi); drop it by `squat`
    const th = _th;
    for (let i = 0; i < this.legs.length; i++) {
      const l = this.legs[i]!;
      const v0 = l.thigh.getWorldPosition(_a).y - l.foot.getWorldPosition(_b).y;
      const phi0 = Math.acos(THREE.MathUtils.clamp(v0 / LEG, -1, 1));
      const phi = Math.acos(THREE.MathUtils.clamp((v0 - this.squat) / LEG, -1, 1));
      th[i] = phi - phi0;
    }
    this.root.position.y -= this.squat;
    this.root.updateMatrixWorld(true);
    this.legs.forEach((l, i) => {
      turnWorld(l.thigh, _right, th[i]!); // thigh forward
      turnWorld(l.shin, _right, -2 * th[i]!); // knee bends back
      turnWorld(l.foot, _right, th[i]!); // foot flat again
    });
  }

  /** Bend the spine by `lean` radians about a world axis (set towards the handle). */
  private applyLean(): void {
    const sp = this.spine;
    if (!sp || Math.abs(this.lean) < 1e-4) return;
    _q.setFromAxisAngle(this.leanAxis, this.lean);
    sp.getWorldQuaternion(_qw);
    _qw.premultiply(_q);
    sp.parent!.getWorldQuaternion(_qp).invert();
    sp.quaternion.copy(_qp.multiply(_qw));
    sp.updateMatrixWorld(true);
  }

  private solveHands(g: GripTarget, dt: number): void {
    const root = this.root;
    root.position.set(0, 0, 0); // measure reach from the model's true spot (the shift is re-derived below)
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(_q2);
    _right.set(1, 0, 0).applyQuaternion(_q2);
    _fwd.set(0, 0, -1).applyQuaternion(_q2);
    // the side of the pole each hand goes to: across the pole, picked by the character's right
    _side.crossVectors(g.pole, g.up).normalize();
    if (_side.dot(_right) < 0) _side.negate();
    for (let i = 0; i < 2; i++) {
      const arm = this.arms[i];
      if (!arm) continue;
      const s = arm.side;
      // wrist just above and beside the grip; left hand a little further down the pole
      _targets[i]!.copy(g.point).addScaledVector(_side, s * 0.05).addScaledVector(g.up, 0.035).addScaledVector(g.pole, s < 0 ? 0.03 : -0.01);
      // fingers wrap over the top of the pole and down its far side; palm faces the pole
      _fingerTargets[i]!.copy(g.point).addScaledVector(_side, -s * 0.012).addScaledVector(g.up, -0.025);
      _palmTargets[i]!.copy(g.point).addScaledVector(g.up, -0.01);
    }

    // lean the torso towards the handle when the arms can't reach it (visual only)
    let excess = 0;
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]!;
      arm.upper.getWorldPosition(_s);
      excess = Math.max(excess, _s.distanceTo(_targets[i]!) - 0.97 * (arm.a + arm.b));
    }
    // bend the torso towards the handle (in 3D: forward and down for a low handle, barely for a high one)
    const sp = this.spine;
    let leanMax = REACH.lean;
    if (sp) {
      sp.getWorldPosition(_c);
      _a.set(0, 1, 0).applyQuaternion(sp.getWorldQuaternion(_qw)); // spine "up" (the clip may already tilt it)
      _b.subVectors(g.point, _c).normalize();
      _d.crossVectors(_a, _b);
      if (_d.lengthSq() > 1e-8) this.leanAxis.copy(_d.normalize());
      // a handle below the waist (chair resting on the floor) calls for a real bow, like lifting a box
      const low = THREE.MathUtils.clamp((_c.y - g.point.y) / 0.35, 0, 1);
      leanMax = Math.min(THREE.MathUtils.lerp(REACH.lean, REACH.leanLow, low), _a.angleTo(_b) * 0.6);
    }
    this.reach.excess = excess;
    // find the bend that brings the shoulders within reach: try, re-measure, bend more (3 passes)
    let leanWant = 0;
    if (sp) {
      this.spineClip.copy(sp.quaternion);
      for (let pass = 0; pass < 3 && excess > 0; pass++) {
        leanWant = Math.min(leanMax, leanWant + excess / 0.28);
        sp.quaternion.copy(this.spineClip);
        sp.updateMatrixWorld(true);
        const keep = this.lean;
        this.lean = leanWant;
        this.applyLean();
        this.lean = keep;
        excess = 0;
        for (let i = 0; i < this.arms.length; i++) {
          const arm = this.arms[i]!;
          arm.upper.getWorldPosition(_s);
          excess = Math.max(excess, _s.distanceTo(_targets[i]!) - 0.97 * (arm.a + arm.b));
        }
        if (leanWant >= leanMax) break;
      }
      sp.quaternion.copy(this.spineClip);
      sp.updateMatrixWorld(true);
    }
    this.lean = reachEase(this.lean, leanWant, dt);
    // a handle near the floor: squat (only when bowing isn't enough)
    let squatWant = 0;
    if (sp && excess > 0) {
      sp.getWorldPosition(_c);
      const low = THREE.MathUtils.clamp((_c.y - g.point.y) / 0.35, 0, 1);
      squatWant = THREE.MathUtils.clamp(excess * 1.4 * low, 0, REACH.squat);
    }
    this.squat = reachEase(this.squat, squatWant, dt);
    this.applySquat();
    this.applyLean();
    // still out of reach after leaning: slide the whole model a little towards the handle
    let excess2 = 0;
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]!;
      arm.upper.getWorldPosition(_s);
      excess2 = Math.max(excess2, _s.distanceTo(_targets[i]!) - 0.98 * (arm.a + arm.b));
    }
    const shiftWant = THREE.MathUtils.clamp(excess2, 0, REACH.shift);
    // what lean and squat haven't covered yet, at once: it follows the handle, which moves smoothly by itself
    this.reachShift = shiftWant > this.reachShift ? shiftWant : reachEase(this.reachShift, shiftWant, dt);
    // position (not add): the offset is recomputed every frame, so it never accumulates
    root.getWorldPosition(_c);
    _c.subVectors(g.point, _c).setY(0);
    if (_c.lengthSq() > 1e-8 && this.reachShift > 1e-4) {
      _c.normalize().multiplyScalar(this.reachShift);
      if (root.parent) _c.applyQuaternion(root.parent.getWorldQuaternion(_qp).invert());
      this.shift.copy(_c);
    } else this.shift.set(0, 0, 0);
    root.position.copy(this.shift);
    root.position.y -= this.squat;
    root.updateMatrixWorld(true);
    this.reach.lean = this.lean;
    this.reach.shift = this.shift.length();
    this.reach.squat = this.squat;
    this.reach.stretch = 1;

    const w = this.ik;
    for (let i = 0; i < this.arms.length; i++) {
      const arm = this.arms[i]!;
      const tgt = _targets[i]!;
      // remember the clip pose so a partial weight blends from it
      arm.qUpper.copy(arm.upper.quaternion);
      arm.qFore.copy(arm.fore.quaternion);
      arm.qHand.copy(arm.hand.quaternion);
      arm.upper.getWorldPosition(_s);
      // last resort for a handle out of reach: stretch the arm a little at elbow and wrist (cartoon)
      const k = THREE.MathUtils.clamp((_s.distanceTo(tgt) / (0.999 * (arm.a + arm.b))) * w + (1 - w), 1, REACH.stretch);
      arm.fore.position.copy(arm.foreRest).multiplyScalar(k);
      arm.hand.position.copy(arm.handRest).multiplyScalar(k);
      this.reach.stretch = Math.max(this.reach.stretch, k);
      arm.upper.updateMatrixWorld(true);
      arm.fore.getWorldPosition(_e);
      // two-bone IK: elbow on the circle that keeps both bone lengths, bent towards the hint
      const a = arm.a * k;
      const b = arm.b * k;
      _d.subVectors(tgt, _s);
      const dist = THREE.MathUtils.clamp(_d.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
      _d.normalize();
      const cosA = (a * a + dist * dist - b * b) / (2 * a * dist);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      // elbows out to the side and down
      _poleHint.copy(_s).addScaledVector(_right, arm.side * 0.45).addScaledVector(_up, -0.55).addScaledVector(_fwd, -0.15);
      _c.subVectors(_poleHint, _s);
      _c.addScaledVector(_d, -_c.dot(_d));
      if (_c.lengthSq() < 1e-8) _c.copy(_up).negate();
      _c.normalize();
      _t.copy(_s).addScaledVector(_d, a * cosA).addScaledVector(_c, a * sinA); // elbow target
      aimBone(arm.upper, _s, _e, _t);
      arm.fore.getWorldPosition(_e);
      arm.hand.getWorldPosition(_w);
      _t.copy(_s).addScaledVector(_d, dist); // reachable wrist target
      aimBone(arm.fore, _e, _w, _t);
      // hand: axis towards the fingers' target, palm towards the pole
      arm.hand.getWorldPosition(_w);
      _fingers.subVectors(_fingerTargets[i]!, _w).normalize();
      _palm.subVectors(_palmTargets[i]!, _w);
      _palm.addScaledVector(_fingers, -_palm.dot(_fingers));
      if (_palm.lengthSq() > 1e-8) {
        _palm.normalize();
        // world rotation taking (axis, palm) in hand-local space to (fingers, palm) in the world
        _m.makeBasis(arm.axis, arm.palm, _a.crossVectors(arm.axis, arm.palm));
        _m2.makeBasis(_fingers, _palm, _b.crossVectors(_fingers, _palm));
        _m2.multiply(_m.transpose());
        _q.setFromRotationMatrix(_m2);
        arm.hand.parent!.getWorldQuaternion(_qp).invert();
        arm.hand.quaternion.copy(_qp.multiply(_q));
      }
      if (w < 0.999) {
        arm.upper.quaternion.slerpQuaternions(arm.qUpper, _qb.copy(arm.upper.quaternion), w);
        arm.fore.quaternion.slerpQuaternions(arm.qFore, _qb.copy(arm.fore.quaternion), w);
        arm.hand.quaternion.slerpQuaternions(arm.qHand, _qb.copy(arm.hand.quaternion), w);
      }
      arm.upper.updateMatrixWorld(true);
      arm.hand.getWorldPosition(_w);
      this.handError[i] = _w.distanceTo(tgt);
    }
  }

  /** Stop the clips and free what this instance owns (its team material). */
  dispose(): void {
    this.inst.mixer?.stopAllAction();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedMaterials.length = 0;
    this.actions.clear();
  }
}
