import * as THREE from 'three';
import { TUNING as T } from '../config/tuning';
import { PLAYER_COLOURS } from '../sim/Simulation';
import type { GrandmaMood } from '../core/types';
import type { AssetInstance, AssetManager } from './AssetManager';
import { makePlayer, type PlayerModel } from './Models';
import { PlayerAnimator, type CarrierVisualState, type GripTarget } from './PlayerAnimator';

/** Capsule centre above the ground, and the pole height the four of them hold her at. */
const STAND = T.player.radius + T.player.halfHeight;
const CARRY = STAND + T.player.handHeight;
/** Every so often somebody nearly loses her (visual only): seconds between wobbles, and how long one takes. */
const WOBBLE_EVERY = 8.5;
const WOBBLE_LEN = 1.9;
/** The cast is turned a little away from the camera so nobody stands in front of anybody else. */
const TURN = 0.54;

interface Actor {
  root: THREE.Group;
  inst: AssetInstance | null;
  animator: PlayerAnimator | null;
  proc: PlayerModel | null;
  blender: boolean;
}

/**
 * The main menu's picture: Grandma in her chair with all four carriers, standing in the real game
 * world and turned to face the camera. It only poses models. The simulation underneath is waiting in
 * its 'ready' phase and never knows; nobody here has a body, a grip or an input.
 */
export class MenuStage {
  readonly root = new THREE.Group();
  active = false;
  mood: GrandmaMood = 'CALM';
  /** chair pose for this frame, read by the renderer */
  readonly chairPos = new THREE.Vector3();
  readonly chairQuat = new THREE.Quaternion();
  private actors: Actor[] = [];
  private t = 0;
  private side = 1;
  private lastBeat = -1;
  private euler = new THREE.Euler();
  private state: CarrierVisualState = { speed: 0, vy: 0, onGround: true, carrying: true, stunned: false, brace: false };
  private grip: GripTarget = { point: new THREE.Vector3(), pole: new THREE.Vector3(), up: new THREE.Vector3() };

  constructor(private assets: AssetManager) {
    this.root.name = 'menu_stage';
    this.root.rotation.y = TURN;
    this.root.visible = false;
  }

  /** Bring the cast on, or send them home and free their skeletons and mixers. */
  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.root.visible = on;
    if (on) {
      this.t = 0;
      this.lastBeat = -1;
      for (let i = 0; i < 4; i++) this.actors.push(this.cast(i));
    } else {
      this.actors.forEach((a) => this.dismiss(a));
      this.actors = [];
    }
  }

  private cast(i: number): Actor {
    const root = new THREE.Group();
    const h = T.chair.handles[i]!;
    // the chair is turned round to face the camera, so its handles swap sides
    root.position.set(-h.x, STAND, -(h.z + Math.sign(h.z) * T.player.standOffset));
    root.rotation.y = Math.PI;
    this.root.add(root);
    const actor: Actor = { root, inst: null, animator: null, proc: null, blender: false };
    this.dress(actor, i);
    return actor;
  }

  /** The Blender carrier if it has loaded, the built-in one until then. */
  private dress(a: Actor, i: number): void {
    const id = `carrier_${i}`;
    if (this.assets.isUsable(id)) {
      const inst = this.assets.instance(id);
      const animator = new PlayerAnimator(inst, PLAYER_COLOURS[i]!, { walk: T.player.walkSpeed, sprint: T.player.sprintSpeed });
      if (!inst.fallback && animator.complete && inst.object.getObjectByName('hand_L')) {
        if (a.proc) a.proc.root.removeFromParent();
        inst.object.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.receiveShadow = true;
        });
        a.root.add(inst.object);
        Object.assign(a, { inst, animator, proc: null, blender: true });
        return;
      }
      animator.dispose();
      this.assets.release(inst);
    }
    if (!a.proc) {
      a.proc = makePlayer(i, PLAYER_COLOURS[i]!);
      a.root.add(a.proc.root);
    }
  }

  private dismiss(a: Actor): void {
    a.animator?.dispose();
    if (a.inst) this.assets.release(a.inst);
    a.root.removeFromParent();
  }

  /** Place the stage in the world and work out this frame's chair pose. Call before placing Grandma. */
  update(dt: number, still: boolean, at: { x: number; z: number }): void {
    this.t += dt;
    this.root.position.set(at.x, 0, at.z);
    const beat = Math.floor(this.t / WOBBLE_EVERY);
    if (beat !== this.lastBeat) {
      this.lastBeat = beat;
      this.side = -this.side;
    }
    const into = this.t - beat * WOBBLE_EVERY - (WOBBLE_EVERY - WOBBLE_LEN - 2.2);
    const wobbling = !still && into > 0 && into < WOBBLE_LEN;
    // out and back once, with a little rebound
    const w = wobbling ? Math.sin((into / WOBBLE_LEN) * Math.PI * 2) * Math.sin((into / WOBBLE_LEN) * Math.PI) : 0;
    this.mood = wobbling ? 'SCARED' : !still && into >= WOBBLE_LEN && into < WOBBLE_LEN + 1.7 ? 'ANNOYED' : 'HAPPY';
    this.state.brace = wobbling;
    const breathe = still ? 0 : Math.sin(this.t * 1.5);
    this.euler.set(0.02 * breathe, Math.PI + TURN, 0.016 * (still ? 0 : Math.sin(this.t * 0.9)) + w * 0.17 * this.side, 'YXZ');
    this.chairQuat.setFromEuler(this.euler);
    this.chairPos.set(at.x + w * 0.05 * this.side, CARRY + 0.012 * breathe, at.z);
  }

  /** Hands onto the poles. Call after the chair has been placed and the asset mixers have advanced. */
  pose(dt: number, chair: THREE.Object3D): void {
    chair.updateMatrixWorld(true);
    this.root.updateMatrixWorld(true);
    this.actors.forEach((a, i) => {
      if (!a.blender) this.dress(a, i);
      if (!a.animator) return;
      const h = T.chair.handles[i]!;
      chair.localToWorld(this.grip.point.set(h.x, 0, h.z));
      this.grip.pole.set(0, 0, Math.sign(h.z)).applyQuaternion(chair.quaternion);
      this.grip.up.set(0, 1, 0).applyQuaternion(chair.quaternion);
      a.animator.update(dt, this.state, this.grip);
    });
  }
}
