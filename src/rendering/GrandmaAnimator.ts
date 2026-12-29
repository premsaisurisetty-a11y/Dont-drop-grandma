import * as THREE from 'three';
import type { GrandmaMood } from '../core/types';
import type { AssetInstance } from './AssetManager';
import { turnWorld } from './PlayerAnimator';

/**
 * Drives the Blender Grandma (grandma.glb) from gameplay state.
 *
 * Purely visual: it reads simulation state (mood, emergency, fallen, slip, tantrum, surprise) —
 * the same values that multiplayer snapshots carry — and never writes back. Physics, the seat pose
 * and the fall are positioned by the renderer on the model's root; clips only move bones under it.
 *
 *   face  : shape keys (Happy, Angry, Worried, Terrified, Surprised, Sleepy, Excited, Sneeze)
 *   body  : one looping base clip (Idle_Seated, Brace, Cheer, Angry, Sleep) with cross-fades
 *   extras: one-shots on top (Sneeze, WakeUp) and Idle_Blink on the eyelid bones only
 */

export const EXPRESSION_KEYS = ['Happy', 'Angry', 'Worried', 'Terrified', 'Surprised', 'Sleepy', 'Excited', 'Sneeze'] as const;
export type ExpressionKey = (typeof EXPRESSION_KEYS)[number];
export const GRANDMA_CLIPS = ['Idle_Seated', 'Idle_Blink', 'Brace', 'Cheer', 'Angry', 'Sneeze', 'Sleep', 'WakeUp'] as const;
export type GrandmaClip = (typeof GRANDMA_CLIPS)[number];
export type BaseClip = 'Idle_Seated' | 'Brace' | 'Cheer' | 'Angry' | 'Sleep';

export interface GrandmaVisualState {
  mood: GrandmaMood;
  tantrum: boolean;
  /** current surprise kind, if any ('sneeze', 'doze', …) */
  surprise: string | null;
  emergency: boolean;
  fallen: boolean;
  /** 0 seated … 1 about to fall */
  slip: number;
}

/** Every game mood → a readable face (weights 0..1). CALM is the neutral basis. */
export const MOOD_EXPRESSIONS: Record<GrandmaMood, Partial<Record<ExpressionKey, number>>> = {
  CALM: {},
  HAPPY: { Happy: 1 },
  CELEBRATING: { Excited: 1 },
  CONFUSED: { Worried: 0.55, Surprised: 0.45 },
  SCARED: { Terrified: 0.6, Worried: 0.4 },
  ANNOYED: { Angry: 0.55 },
  ANGRY: { Angry: 1 },
  PANICKING: { Terrified: 1 },
  SLEEPING: { Sleepy: 1 },
};

export function expressionWeights(s: GrandmaVisualState): Record<ExpressionKey, number> {
  const out = Object.fromEntries(EXPRESSION_KEYS.map((k) => [k, 0])) as Record<ExpressionKey, number>;
  const pick = s.surprise === 'sneeze' ? { Sneeze: 1 } : s.tantrum ? { Angry: 1 } : s.fallen ? { Terrified: 1 } : MOOD_EXPRESSIONS[s.mood];
  for (const [k, v] of Object.entries(pick)) out[k as ExpressionKey] = v!;
  return out;
}

/** Which looping body clip fits the moment (priority from most to least urgent). */
export function baseClip(s: GrandmaVisualState): BaseClip {
  if (s.tantrum || s.mood === 'ANGRY') return 'Angry';
  if (s.fallen || s.emergency || s.mood === 'PANICKING' || s.mood === 'SCARED' || s.slip > 0.35) return 'Brace';
  if (s.mood === 'CELEBRATING') return 'Cheer';
  if (s.mood === 'SLEEPING' || s.surprise === 'doze') return 'Sleep';
  return 'Idle_Seated';
}

const FADE = 0.25;
const _side = new THREE.Vector3();
const _rootQ = new THREE.Quaternion();

/** A knock or a soaking on top of whatever she is doing. Bones and face only; nothing here is read by the game. */
interface Reaction {
  face: Partial<Record<ExpressionKey, number>>;
  t: number;
}

/** Bring a faded-out (disabled) action back in. */
function resume(a: THREE.AnimationAction): void {
  a.enabled = true;
  a.setEffectiveTimeScale(1);
  a.fadeIn(FADE);
  a.play();
}

export class GrandmaAnimator {
  private actions = new Map<string, THREE.AnimationAction>();
  private base: BaseClip | null = null;
  private oneShot: THREE.AnimationAction | null = null;
  private prev: GrandmaVisualState | null = null;
  private blinkIn = 2.5;
  private morphMeshes: THREE.Mesh[] = [];
  private weights = new Map<ExpressionKey, number>();
  private bones: Partial<Record<'spine' | 'neck' | 'head' | 'upperarm_L' | 'upperarm_R', THREE.Bone>> = {};
  private root: THREE.Object3D;
  /** how far she is thrown about: a spring in the chair's own directions (x = to her right, z = backwards) */
  private sway = { x: 0, z: 0, vx: 0, vz: 0 };
  private shiverFor = 0;
  private clock = 0;
  private reactions: Reaction[] = [];
  /** reduced motion: her face still reacts, her body stays calm */
  still = false;
  /** Names of clips the model provides (for tests and the debug overlay). */
  readonly clips: string[];

  constructor(inst: AssetInstance) {
    this.root = inst.object;
    for (const n of ['spine', 'neck', 'head', 'upperarm_L', 'upperarm_R'] as const) this.bones[n] = inst.object.getObjectByName(n) as THREE.Bone | undefined;
    this.clips = inst.clips.map((c) => c.name);
    if (inst.mixer) {
      for (const clip of inst.clips) this.actions.set(clip.name, inst.mixer.clipAction(clip));
      inst.mixer.addEventListener('finished', (e) => {
        if (e.action === this.oneShot) {
          this.oneShot.fadeOut(FADE);
          this.oneShot = null;
          const cur = this.current();
          if (cur) resume(cur);
        }
      });
    }
    inst.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.morphTargetDictionary && m.morphTargetInfluences) this.morphMeshes.push(m);
    });
    for (const k of EXPRESSION_KEYS) this.weights.set(k, 0);
  }

  /** Something hit the chair or whoever carries it: she is thrown the way it pushed (world x, z), arms up. */
  jolt(x: number, z: number, strength: number): void {
    const l = Math.hypot(x, z) || 1;
    _rootQ.copy(this.root.getWorldQuaternion(_rootQ)).invert();
    _side.set(x / l, 0, z / l).applyQuaternion(_rootQ);
    this.sway.vx += _side.x * 9 * strength;
    this.sway.vz += _side.z * 9 * strength;
    this.reactions = [{ face: { Surprised: 1 }, t: 0.65 }];
  }

  /** Cold water: a gasp, a shiver, and then she is cross about it. */
  soak(x: number, z: number, strength: number): void {
    this.jolt(x, z, 0.55 * strength);
    this.shiverFor = 1.5;
    this.reactions = [{ face: { Surprised: 1, Terrified: 0.3 }, t: 0.8 }, { face: { Angry: 1 }, t: 1.3 }];
  }

  /** How she is being thrown about right now, rad (tests, debugging). */
  get thrown(): number {
    return Math.hypot(this.sway.x, this.sway.z);
  }
  get shivering(): boolean {
    return this.shiverFor > 0;
  }

  /** On top of the clips: whiplash through spine, neck and head, arms flung up, shivers. */
  private react(dt: number): void {
    const s = this.sway;
    this.clock += dt;
    this.shiverFor = Math.max(0, this.shiverFor - dt);
    // two small steps: the spring is stiff and pictures can be far apart
    for (let i = 0, n = Math.max(1, Math.ceil(dt / 0.02)), h = Math.min(dt, 0.25) / n; i < n; i++) {
      s.vx += (-s.x * 95 - s.vx * 7) * h;
      s.vz += (-s.z * 95 - s.vz * 7) * h;
      s.x = Math.max(-0.75, Math.min(0.75, s.x + s.vx * h));
      s.z = Math.max(-0.75, Math.min(0.75, s.z + s.vz * h));
    }
    const shiver = this.shiverFor > 0 ? Math.sin(this.clock * 46) * 0.05 * Math.min(1, this.shiverFor) : 0;
    const much = this.thrown;
    if (this.still || (much < 0.003 && !shiver)) return;
    this.root.updateMatrixWorld(true);
    const q = this.root.getWorldQuaternion(_rootQ);
    const lean = (bone: THREE.Bone | undefined, k: number, extra = 0) => {
      if (!bone) return;
      // leaning towards +x is a turn about -z, towards +z a turn about +x
      turnWorld(bone, _side.set(1, 0, 0).applyQuaternion(q), s.z * k);
      turnWorld(bone, _side.set(0, 0, -1).applyQuaternion(q), s.x * k + extra);
    };
    lean(this.bones.spine, 0.55, shiver);
    lean(this.bones.neck, 0.22);
    lean(this.bones.head, -0.2, -shiver * 1.6); // her face stays towards you: the little window is where you read it
    const up = Math.min(1.1, much * 2.2);
    for (const [b, side] of [[this.bones.upperarm_L, -1], [this.bones.upperarm_R, 1]] as const)
      if (b && up > 0.03) turnWorld(b, _side.set(0, 0, 1).applyQuaternion(q), side * up);
  }

  /** Name of the base clip currently playing (debug/tests). */
  get baseClip(): BaseClip | null {
    return this.base;
  }

  get oneShotClip(): string | null {
    return this.oneShot?.getClip().name ?? null;
  }

  /** Current weight of a face shape key (debug/tests). */
  weight(key: ExpressionKey): number {
    return this.weights.get(key) ?? 0;
  }

  update(dt: number, s: GrandmaVisualState): void {
    // ── body: base loop with cross-fade ──
    const want = baseClip(s);
    if (want !== this.base) {
      const next = this.actions.get(want);
      const prev = this.current();
      if (next) {
        next.reset().setLoop(THREE.LoopRepeat, Infinity);
        next.enabled = true;
        next.play();
        if (this.oneShot) {
          next.setEffectiveWeight(0); // the one-shot finishes first, then this fades in
          prev?.stop();
        } else if (prev && prev.enabled) next.crossFadeFrom(prev, FADE, false);
        else next.fadeIn(FADE);
      }
      this.base = want;
    }

    // ── one-shots: sneeze when a sneeze surprise starts, wake-up when she stops sleeping ──
    const p = this.prev;
    if (p) {
      if (s.surprise === 'sneeze' && p.surprise !== 'sneeze') this.playOnce('Sneeze');
      const wasAsleep = p.mood === 'SLEEPING' || p.surprise === 'doze';
      const asleep = s.mood === 'SLEEPING' || s.surprise === 'doze';
      if (wasAsleep && !asleep) this.playOnce('WakeUp');
    }
    this.prev = { ...s };

    // ── blink: eyelid bones only, layered over everything (not while asleep) ──
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      const asleep = s.mood === 'SLEEPING' || s.surprise === 'doze';
      const blink = this.actions.get('Idle_Blink');
      if (blink && !asleep) blink.reset().setLoop(THREE.LoopOnce, 1).play();
      this.blinkIn = 2.6 + Math.random() * 2.6; // 2.6–5.2 s (visual only)
    }

    // ── face: ease shape keys towards the mood's expression ──
    const target = expressionWeights(s);
    let k = Math.min(1, dt * 9);
    const now = this.reactions[0];
    if (now && !s.fallen && !s.tantrum) {
      for (const key of EXPRESSION_KEYS) target[key] = now.face[key] ?? 0;
      k = Math.min(1, dt * 22); // a gasp is quick
      if ((now.t -= dt) <= 0) this.reactions.shift();
    }
    for (const key of EXPRESSION_KEYS) {
      const w = this.weights.get(key)! + (target[key] - this.weights.get(key)!) * k;
      this.weights.set(key, w);
      for (const m of this.morphMeshes) {
        const i = m.morphTargetDictionary![key];
        if (i !== undefined) m.morphTargetInfluences![i] = w;
      }
    }
    this.react(dt);
  }

  private current(): THREE.AnimationAction | undefined {
    return this.base ? this.actions.get(this.base) : undefined;
  }

  private playOnce(name: GrandmaClip): void {
    const a = this.actions.get(name);
    if (!a) return;
    this.oneShot?.stop();
    a.reset().setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = false;
    a.setEffectiveWeight(1).play();
    this.current()?.fadeOut(0.12);
    this.oneShot = a;
  }
}
