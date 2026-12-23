import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { kbOf, parseAsset } from '../support/glb';
import { AssetManager } from '../../src/rendering/AssetManager';
import { ASSET_SPECS } from '../../src/rendering/assets';
import {
  CARRIER_BONES,
  CARRIER_CLIPS,
  PlayerAnimator,
  clipTimeScale,
  selectBase,
  type CarrierVisualState,
  type GripTarget,
} from '../../src/rendering/PlayerAnimator';
import { MARKER_SHAPES, makeTeamMarker } from '../../src/rendering/TeamMarker';
import { TUNING as T } from '../../src/config/tuning';
import { PLAYER_COLOURS, Simulation } from '../../src/sim/Simulation';

const IDS = [0, 1, 2, 3].map((i) => `carrier_${i}`);
const CENTRE = T.player.radius + T.player.halfHeight; // 0.77
const LIM = { walk: T.player.walkSpeed, sprint: T.player.sprintSpeed };
const idle: CarrierVisualState = { speed: 0, vy: 0, onGround: true, carrying: false, stunned: false, brace: false };

/** An AssetManager that "downloads" the exported GLBs from the repo (via the test inliner). */
function manager(fail: string[] = []): AssetManager {
  return new AssetManager(ASSET_SPECS, async (url) => {
    const id = url.split('/').pop()!.replace(/(-[\w-]+)?\.glb.*$/, '').replace(/\?.*$/, '');
    const known = ASSET_SPECS.find((s) => s.url === url)?.id ?? id;
    if (fail.includes(known)) throw new Error(`blocked ${known}`);
    return parseAsset(known);
  });
}

async function loaded(fail: string[] = []): Promise<AssetManager> {
  const am = manager(fail);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await am.preload([...IDS, 'carrier_anims']);
  warn.mockRestore();
  return am;
}

function restLocalQuat(root: THREE.Object3D, name: string): THREE.Quaternion {
  return (root.getObjectByName(name) as THREE.Bone).quaternion.clone();
}

describe('carrier GLBs', () => {
  it('four distinct skinned characters within the budgets', async () => {
    const sizes: string[] = [];
    for (const [i, id] of IDS.entries()) {
      const gltf = await parseAsset(id);
      const root = gltf.scene.getObjectByName(id)!;
      expect(root, id).toBeTruthy();
      let tris = 0;
      const mats = new Set<string>();
      let skinned = 0;
      root.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isMesh) return;
        if (m.isSkinnedMesh) skinned++;
        tris += m.geometry.index!.count / 3;
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mats.add(mat.name);
      });
      expect(skinned, `${id} is one skinned mesh`).toBeGreaterThanOrEqual(1);
      expect(tris).toBeLessThanOrEqual(4000);
      expect(mats.size).toBeLessThanOrEqual(6);
      expect([...mats]).toContain('DDG_TeamColor');
      let bones = 0;
      root.traverse((o) => ((o as THREE.Bone).isBone ? bones++ : 0));
      expect(bones).toBeLessThanOrEqual(30);
      expect(kbOf(id)).toBeLessThanOrEqual(300);
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      sizes.push(box.getSize(new THREE.Vector3()).toArray().map((v) => v.toFixed(2)).join('x'));
      // feet on the floor: pivot = capsule centre, 0.77 m up
      expect(box.min.y).toBeCloseTo(-CENTRE, 1);
      expect(Math.abs(box.min.y + CENTRE)).toBeLessThan(0.01);
      // within the capsule envelope as far as practical (see ASSET_MANIFEST for the extras)
      expect(box.max.y).toBeLessThan(CENTRE + 0.12); // hair/cap may poke ~10 cm above the capsule top
      expect(Math.max(-box.min.x, box.max.x)).toBeLessThan(T.player.radius + 0.07); // shoulders/hands
      expect(i).toBeGreaterThanOrEqual(0);
    }
    // distinct silhouettes: no two carriers share the same bounds
    expect(new Set(sizes).size).toBe(4);
  });

  it('share one skeleton: same bone names and rest orientations, root at the origin, same hip height', async () => {
    const roots = await Promise.all(IDS.map(async (id) => (await parseAsset(id)).scene.getObjectByName(id)!));
    const anims = (await parseAsset('carrier_anims')).scene;
    for (const root of [...roots, anims]) {
      for (const b of CARRIER_BONES) expect((root.getObjectByName(b) as THREE.Bone)?.isBone ?? !!root.getObjectByName(b), `${root.name}: ${b}`).toBeTruthy();
      const r = root.getObjectByName('root')!;
      expect(r.position.length()).toBeLessThan(1e-4);
    }
    for (const b of CARRIER_BONES) {
      const ref = restLocalQuat(anims, b);
      for (const root of roots) expect(restLocalQuat(root, b).angleTo(ref), `${root.name}.${b} rest orientation`).toBeLessThan(1e-3);
    }
    const hip = (root: THREE.Object3D) => root.getObjectByName('pelvis')!.position;
    for (const root of roots) expect(hip(root).distanceTo(hip(anims))).toBeLessThan(1e-3);
    // only Yellow has the extra (procedurally swung) ponytail bone
    expect(roots.map((r) => !!r.getObjectByName('ponytail'))).toEqual([false, false, false, true]);
  });

  it('one shared clip library: every clip, in place, rotations only except the root', async () => {
    const gltf = await parseAsset('carrier_anims');
    const names = gltf.animations.map((c) => c.name);
    for (const c of CARRIER_CLIPS) expect(names).toContain(c);
    const bones = new Set<string>(CARRIER_BONES);
    for (const clip of gltf.animations) {
      expect(clip.duration).toBeGreaterThan(0.1);
      for (const tr of clip.tracks) {
        const [node, prop] = tr.name.split('.');
        expect(bones.has(node!), `${clip.name}: ${tr.name} targets a shared bone`).toBe(true);
        if (prop === 'position') expect(node).toBe('root');
        expect(prop).not.toBe('scale');
        if (prop === 'position' && !['Fall', 'Recover'].includes(clip.name)) {
          // in place: the simulation moves the character; clips only bob/crouch
          for (let k = 0; k < tr.values.length; k += 3) {
            expect(Math.abs(tr.values[k]!)).toBeLessThan(0.06);
            expect(Math.abs(tr.values[k + 2]!)).toBeLessThan(0.06);
          }
        }
      }
    }
    // the characters carry no clips of their own (no duplicated animation data)
    for (const id of IDS) expect((await parseAsset(id)).animations).toHaveLength(0);
  });
});

describe('PlayerAnimator: clip choice', () => {
  it('picks locomotion, carrying, brace and air clips from the state', () => {
    expect(selectBase(idle, 0, LIM)).toBe('Idle');
    expect(selectBase({ ...idle, speed: 3 }, 0, LIM)).toBe('Walk');
    expect(selectBase({ ...idle, speed: 4.9 }, 0, LIM)).toBe('Run');
    expect(selectBase({ ...idle, carrying: true }, 0, LIM)).toBe('Carry_Idle');
    expect(selectBase({ ...idle, carrying: true, speed: 3 }, 0, LIM)).toBe('Carry_Walk');
    expect(selectBase({ ...idle, carrying: true, speed: 4.9 }, 0, LIM)).toBe('Carry_Run');
    expect(selectBase({ ...idle, carrying: true, speed: 4.9, brace: true }, 0, LIM)).toBe('Brace');
    expect(selectBase({ ...idle, onGround: false, vy: 5 }, 0, LIM)).toBe('Jump');
    expect(selectBase({ ...idle, onGround: false, vy: 0 }, 0.05, LIM)).toBe('Idle'); // a bump, not a jump
  });

  it('scales locomotion playback with the real speed (feet keep up)', () => {
    expect(clipTimeScale('Walk', T.player.walkSpeed)).toBeCloseTo(1);
    expect(clipTimeScale('Run', T.player.sprintSpeed)).toBeCloseTo(1);
    expect(clipTimeScale('Walk', 1.6)).toBeCloseTo(0.55);
    expect(clipTimeScale('Carry_Walk', 2.4)).toBeCloseTo(0.75);
    expect(clipTimeScale('Idle', 3)).toBe(1);
  });
});

/** Place a carrier like the simulation does: at its handle's stand spot, facing the chair centre. */
function standAt(obj: THREE.Object3D, hx: number, hz: number, chair: THREE.Object3D): void {
  const sx = hx;
  const sz = hz + Math.sign(hz) * T.player.standOffset;
  const c = chair.position;
  obj.position.set(c.x + sx, CENTRE, c.z + sz);
  obj.rotation.set(0, Math.atan2(-(0 - sx), -(0 - sz)), 0);
}

function gripFor(chair: THREE.Object3D, hx: number, hz: number): GripTarget {
  chair.updateMatrixWorld(true);
  const q = chair.getWorldQuaternion(new THREE.Quaternion());
  return {
    point: chair.localToWorld(new THREE.Vector3(hx, 0, hz)),
    pole: new THREE.Vector3(0, 0, Math.sign(hz)).applyQuaternion(q),
    up: new THREE.Vector3(0, 1, 0).applyQuaternion(q),
  };
}

function run(anim: PlayerAnimator, inst: { mixer: THREE.AnimationMixer | null }, s: CarrierVisualState, grip: GripTarget | null, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) {
    inst.mixer?.update(1 / 60);
    anim.update(1 / 60, s, grip);
  }
}

describe('hands on the handles (visual IK from the simulation pose)', () => {
  it('every carrier grips every handle: carrying, walking, sprinting, tilted and braced', async () => {
    const am = await loaded();
    const holder = new THREE.Group();
    const scene = new THREE.Scene();
    scene.add(holder);
    const chair = new THREE.Group();
    scene.add(chair);
    const report: string[] = [];
    let minElbow = 180;
    for (const [slot, id] of IDS.entries()) {
      const inst = am.instance(id);
      expect(inst.fallback).toBe(false);
      expect(inst.clips.length).toBe(CARRIER_CLIPS.length);
      const player = new THREE.Group();
      holder.add(player);
      player.add(inst.object);
      const anim = new PlayerAnimator(inst, PLAYER_COLOURS[slot]!, LIM);
      expect(anim.complete).toBe(true);
      for (const h of T.chair.handles) {
        for (const [label, tilt, state] of [
          ['carry', 0, { ...idle, carrying: true }],
          ['walk', 0, { ...idle, carrying: true, speed: 3.2 }],
          ['sprint', 0, { ...idle, carrying: true, speed: 5 }],
          // ~p99 tilt seen in play (front/back ends 20 cm up or down)
          ['tilted', 0.15, { ...idle, carrying: true, speed: 2 }],
          ['brace', -0.15, { ...idle, carrying: true, brace: true }],
          // handle dragged 0.2 m past the hand target (the tether's slack): reach assist kicks in
          ['far', 0, { ...idle, carrying: true, speed: 3.2 }],
          // resting low: one carrier waiting for the others (handle near rest height)
          ['low', 0, { ...idle, carrying: true }],
          // just grabbed: the chair still standing on its legs
          ['floor', 0, { ...idle, carrying: true }],
        ] as const) {
          const y = label === 'low' ? T.chair.restHeight + 0.06 : label === 'floor' ? T.chair.restHeight : CENTRE + T.player.handHeight;
          chair.position.set(0, y, 0);
          chair.rotation.set(tilt, 0, tilt * 0.5);
          standAt(player, h.x, h.z, chair);
          if (label === 'far') player.position.z += Math.sign(h.z) * 0.2;
          const grip = gripFor(chair, h.x, h.z);
          run(anim, inst, state, grip, 0.6);
          const [eL, eR] = anim.handError;
          report.push(`${id} ${h.id} ${label}: ${(eL * 100).toFixed(1)} / ${(eR * 100).toFixed(1)} cm`);
          // wrists sit on the grip (within 2 cm) — no floating hands
          expect(eL, `${id} ${h.id} ${label} left`).toBeLessThan(0.02);
          expect(eR, `${id} ${h.id} ${label} right`).toBeLessThan(0.02);
          // hands are on either side of the pole, not inside it or on the same side
          const hl = inst.object.getObjectByName('hand_L')!.getWorldPosition(new THREE.Vector3());
          const hr = inst.object.getObjectByName('hand_R')!.getWorldPosition(new THREE.Vector3());
          expect(hl.distanceTo(hr)).toBeGreaterThan(0.06);
          // feet stay planted (the squat bends the knees as much as the body drops)
          let lowest = 1;
          for (const side of ['L', 'R']) {
            const ankle = inst.object.getObjectByName(`foot_${side}`)!.getWorldPosition(new THREE.Vector3());
            const above = ankle.y - (player.position.y - CENTRE);
            expect(above, `${id} ${h.id} ${label} ankle ${side} above the floor`).toBeGreaterThan(0.02);
            lowest = Math.min(lowest, above);
          }
          expect(lowest, `${id} ${h.id} ${label}: a foot on the floor`).toBeLessThan(0.13);
          // elbows bend sensibly (never folded back or hyper-extended)
          for (const side of ['L', 'R']) {
            const s = inst.object.getObjectByName(`upperarm_${side}`)!.getWorldPosition(new THREE.Vector3());
            const e = inst.object.getObjectByName(`forearm_${side}`)!.getWorldPosition(new THREE.Vector3());
            const w = inst.object.getObjectByName(`hand_${side}`)!.getWorldPosition(new THREE.Vector3());
            const angle = new THREE.Vector3().subVectors(s, e).angleTo(new THREE.Vector3().subVectors(w, e)) * THREE.MathUtils.RAD2DEG;
            minElbow = Math.min(minElbow, angle);
            expect(angle, `${id} ${h.id} ${label} elbow ${side}`).toBeGreaterThan(50); // folded, never hyper-extended (IK caps at 0.999 reach)
            // elbows hang down/out, never pop up above the shoulder-wrist line like wings
            expect(e.y, `${id} ${h.id} ${label} elbow ${side} height`).toBeLessThan(Math.max(s.y, w.y) + 0.02);
          }
        }
      }
      // letting go hands the arms back to the clips
      run(anim, inst, idle, null, 1.0);
      expect(anim.ikWeight).toBeLessThan(0.02);
      anim.dispose();
      am.release(inst);
    }
    expect(report.length).toBe(4 * 4 * 8);
    expect(minElbow).toBeLessThan(175); // arms are bent, not locked straight
  }, 60000);

  it('the IK never moves physics: it only touches this model', async () => {
    const sim = await Simulation.create({ aiTeammates: 3 });
    sim.setAiCount(3, true);
    const before = sim.players.map((p) => ({ ...p.body.translation() }));
    const chairBefore = { ...sim.chair.translation() };
    const am = await loaded();
    const inst = am.instance('carrier_0');
    const anim = new PlayerAnimator(inst, PLAYER_COLOURS[0]!, LIM);
    const chair = new THREE.Group();
    chair.position.set(chairBefore.x, chairBefore.y, chairBefore.z);
    run(anim, inst, { ...idle, carrying: true }, gripFor(chair, -0.55, 1.15), 0.5);
    expect(sim.players.map((p) => ({ ...p.body.translation() }))).toEqual(before);
    expect({ ...sim.chair.translation() }).toEqual(chairBefore);
  });
});

describe('one-shots and transitions', () => {
  it('grab, release, jump/land, stumble and fall/recover play the right clips', async () => {
    const am = await loaded();
    const inst = am.instance('carrier_2');
    const anim = new PlayerAnimator(inst, PLAYER_COLOURS[2]!, LIM);
    const chair = new THREE.Group();
    const grip = gripFor(chair, 0.55, -1.15);
    run(anim, inst, idle, null, 0.2);
    anim.update(1 / 60, { ...idle, carrying: true }, grip);
    expect(anim.currentOneShot).toBe('Grab');
    run(anim, inst, { ...idle, carrying: true }, grip, 0.6);
    expect(anim.currentBase).toBe('Carry_Idle');
    expect(anim.ikWeight).toBeGreaterThan(0.95);
    anim.update(1 / 60, idle, null);
    expect(anim.currentOneShot).toBe('Release');
    // ripped out of the hands -> stumble instead of a calm release
    run(anim, inst, { ...idle, carrying: true }, grip, 0.4);
    anim.onRelease('stretch');
    anim.update(1 / 60, idle, null);
    expect(anim.currentOneShot).toBe('Stumble');
    run(anim, inst, idle, null, 0.8);
    run(anim, inst, { ...idle, onGround: false, vy: 6 }, null, 0.4);
    expect(anim.currentBase).toBe('Jump');
    anim.update(1 / 60, idle, null);
    expect(anim.currentOneShot).toBe('Land');
    run(anim, inst, idle, null, 0.6);
    // knocked into the air -> fall; stays down while stunned; recovers when the stun ends
    anim.update(1 / 60, { ...idle, onGround: false, vy: 3, stunned: true }, null);
    expect(anim.currentOneShot).toBe('Fall');
    run(anim, inst, { ...idle, stunned: true }, null, 0.8);
    expect(anim.currentOneShot).toBe('Fall');
    anim.update(1 / 60, idle, null);
    expect(anim.currentOneShot).toBe('Recover');
    anim.dispose();
  });
});

describe('team identity, cloning and disposal', () => {
  it('each instance owns its team colour; shared materials stay shared (draw-call friendly)', async () => {
    const am = await loaded();
    const a = am.instance('carrier_1');
    const b = am.instance('carrier_1');
    const pa = new PlayerAnimator(a, 0x3c7ee6, LIM);
    const pb = new PlayerAnimator(b, 0xff00ff, LIM);
    expect(pa.teamMaterial).not.toBe(pb.teamMaterial);
    expect(pa.teamMaterial!.color.getHex()).toBe(0x3c7ee6);
    expect(pb.teamMaterial!.color.getHex()).toBe(0xff00ff);
    pb.setTeamColor(0x00ff00);
    expect(pa.teamMaterial!.color.getHex()).toBe(0x3c7ee6);
    const matsOf = (o: THREE.Object3D) => {
      const out: THREE.Material[] = [];
      o.traverse((c) => {
        const m = (c as THREE.Mesh).material;
        if (m) out.push(...(Array.isArray(m) ? m : [m]));
      });
      return out;
    };
    const atlasA = matsOf(a.object).find((m) => m.name === 'DDG_CarrierAtlas');
    const atlasB = matsOf(b.object).find((m) => m.name === 'DDG_CarrierAtlas');
    expect(atlasA).toBe(atlasB);
    // the cached original is untouched by either instance
    const fresh = am.instance('carrier_1');
    expect((matsOf(fresh.object).find((m) => m.name === 'DDG_TeamColor') as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff);
  });

  it('clones have their own skeleton and animation state', async () => {
    const am = await loaded();
    const a = am.instance('carrier_3');
    const b = am.instance('carrier_3');
    const ba = a.object.getObjectByName('upperarm_L')!;
    const bb = b.object.getObjectByName('upperarm_L')!;
    expect(ba).not.toBe(bb);
    expect(a.mixer).not.toBe(b.mixer);
    const pa = new PlayerAnimator(a, 0xf2c230, LIM);
    const pb = new PlayerAnimator(b, 0xf2c230, LIM);
    const rest = bb.quaternion.clone();
    run(pa, a, { ...idle, speed: 5 }, null, 0.5);
    expect(pa.currentBase).toBe('Run');
    expect(pb.currentBase).toBe('Idle');
    expect(bb.quaternion.equals(rest)).toBe(true);
    expect(ba.quaternion.equals(rest)).toBe(false);
  });

  it('dispose frees the instance-owned material and releases the clone', async () => {
    const am = await loaded();
    const inst = am.instance('carrier_0');
    const anim = new PlayerAnimator(inst, 0xe6463c, LIM);
    const spy = vi.spyOn(anim.teamMaterial!, 'dispose');
    const live = am.liveCount;
    anim.dispose();
    am.release(inst);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(am.liveCount).toBe(live - 1);
    expect(inst.object.parent).toBeNull();
  });

  it('falls back to the procedural carrier when a carrier or the shared clips fail to load', async () => {
    const noClips = await loaded(['carrier_anims']);
    expect(noClips.isReady('carrier_0')).toBe(true);
    expect(noClips.isUsable('carrier_0')).toBe(false); // renderer keeps makePlayer()
    const noModel = await loaded(['carrier_2']);
    expect(noModel.isUsable('carrier_2')).toBe(false);
    expect(noModel.instance('carrier_2').fallback).toBe(true);
    expect(noModel.isUsable('carrier_1')).toBe(true);
  });

  it('slot = colour = character, kept when a bot takes over a slot', async () => {
    const sim = await Simulation.create({ aiTeammates: 3 });
    expect(sim.players.map((p) => p.id)).toEqual([0, 1, 2, 3]);
    expect(sim.players.map((p) => p.color)).toEqual(PLAYER_COLOURS);
    const bodies = sim.players.map((p) => p.body);
    // slot 2 goes from human to bot and back: same body, same colour, same character id
    sim.setRoster([
      { ai: false, name: 'Red Player' }, { ai: true, name: 'Blue Bot' }, { ai: false, name: 'Green Player' }, { ai: true, name: 'Yellow Bot' },
    ]);
    sim.setRoster([
      { ai: false, name: 'Red Player' }, { ai: true, name: 'Blue Bot' }, { ai: true, name: 'Green Bot' }, { ai: true, name: 'Yellow Bot' },
    ]);
    expect(sim.players[2]!.id).toBe(2);
    expect(sim.players[2]!.color).toBe(PLAYER_COLOURS[2]);
    expect(sim.players[2]!.body).toBe(bodies[2]);
    expect(ASSET_SPECS.find((s) => s.id === `carrier_${sim.players[2]!.id}`)).toBeTruthy();
  });

  it('floor markers use a different shape per slot, not just colour', () => {
    expect(new Set(MARKER_SHAPES).size).toBe(4);
    const markers = [0, 1, 2, 3].map((i) => makeTeamMarker(i, PLAYER_COLOURS[i]!));
    expect(new Set(markers.map((m) => m.userData.shape)).size).toBe(4);
    const geo = (m: THREE.Group) => (m.children[1] as THREE.Mesh).geometry.attributes.position!.count;
    expect(new Set(markers.map(geo)).size).toBeGreaterThan(1);
  });
});
