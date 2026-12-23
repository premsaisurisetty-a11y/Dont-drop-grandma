import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { parseAsset } from '../support/glb';
import { AssetManager } from '../../src/rendering/AssetManager';
import { ASSET_SPECS } from '../../src/rendering/assets';
import {
  EXPRESSION_KEYS,
  GrandmaAnimator,
  MOOD_EXPRESSIONS,
  baseClip,
  expressionWeights,
  type GrandmaVisualState,
} from '../../src/rendering/GrandmaAnimator';
import type { GrandmaMood } from '../../src/core/types';

const parseGrandma = () => parseAsset('grandma');

const MOODS: GrandmaMood[] = ['CALM', 'HAPPY', 'CONFUSED', 'SCARED', 'ANNOYED', 'ANGRY', 'PANICKING', 'SLEEPING', 'CELEBRATING'];
const calm: GrandmaVisualState = { mood: 'CALM', tantrum: false, surprise: null, emergency: false, fallen: false, slip: 0 };

describe('Grandma GLB: structure the game relies on', () => {
  it('has the rig, named parts, separate wig and correct head position', async () => {
    const gltf = await parseGrandma();
    const root = gltf.scene.getObjectByName('grandma')!;
    expect(root).toBeTruthy();
    for (const name of ['head', 'neck', 'chest', 'spine', 'hips', 'wig_root', 'eyelid_L', 'eyelid_R', 'hand_R', 'hand_L', 'upperarm_L', 'upperarm_R', 'thigh_L', 'shin_R'])
      expect((root.getObjectByName(name) as THREE.Bone)?.isBone, `bone ${name}`).toBe(true);
    for (const name of ['wig', 'bald_hair', 'slipper_held', 'face', 'eyes', 'glasses', 'lids_L', 'lids_R', 'head_skin'])
      expect((root.getObjectByName(name) as THREE.Mesh)?.isMesh, `mesh ${name}`).toBe(true);
    // the wig is its own mesh, driven only by the wig_root bone
    const wig = root.getObjectByName('wig') as THREE.SkinnedMesh;
    expect(wig.skeleton.bones.map((b) => b.name)).toContain('wig_root');
    // the head bone passes through the spec's head centre (0, 0.873, -0.013)
    root.updateMatrixWorld(true);
    const head = root.getObjectByName('head')!;
    const neck = head.getWorldPosition(new THREE.Vector3());
    expect(Math.abs(neck.x)).toBeLessThan(0.01);
    expect(neck.y).toBeLessThan(0.873);
    expect(neck.y).toBeGreaterThan(0.7);
    const wigRoot = root.getObjectByName('wig_root')!.getWorldPosition(new THREE.Vector3());
    expect(wigRoot.distanceTo(new THREE.Vector3(0, 0.873, -0.013))).toBeLessThan(0.02);
  });

  it('fits the carrying chair (pivot = seat contact) without touching the backrest', async () => {
    const gltf = await parseGrandma();
    const root = gltf.scene.getObjectByName('grandma')!;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    // chair-local: backrest front face at z 0.45, Grandma sits at chair (0, 0.10, 0.12) → 0.33 in her space
    expect(box.max.z).toBeLessThan(0.33);
    // inside the poles (±0.55 minus the pole radius)
    expect(box.max.x).toBeLessThan(0.5);
    expect(box.min.x).toBeGreaterThan(-0.5);
    // dangling slippers stay above the floor (chair legs reach 0.49 m below her pivot)
    expect(box.min.y).toBeGreaterThan(-0.49);
  });

  it('clips only move bones — never the root, the rig node, or anything physics owns', async () => {
    const gltf = await parseGrandma();
    const root = gltf.scene.getObjectByName('grandma')!;
    const bones = new Set<string>();
    root.traverse((o) => (o as THREE.Bone).isBone && bones.add(o.name));
    for (const clip of gltf.animations)
      for (const t of clip.tracks) {
        const node = t.name.split('.')[0]!;
        expect(bones.has(node), `${clip.name} animates ${node}`).toBe(true);
        expect(['grandma', 'grandma_rig']).not.toContain(node);
      }
    // the blink is layered over everything, so it may only touch the eyelids
    const blink = gltf.animations.find((c) => c.name === 'Idle_Blink')!;
    expect(new Set(blink.tracks.map((t) => t.name.split('.')[0]))).toEqual(new Set(['eyelid_L', 'eyelid_R']));
  });
});

describe('Grandma moods → expressions and clips', () => {
  it('every game mood has an expression made of real shape keys', () => {
    for (const mood of MOODS) {
      expect(MOOD_EXPRESSIONS[mood]).toBeDefined();
      for (const k of Object.keys(MOOD_EXPRESSIONS[mood])) expect(EXPRESSION_KEYS).toContain(k);
      const w = expressionWeights({ ...calm, mood });
      expect(Object.keys(w).sort()).toEqual([...EXPRESSION_KEYS].sort());
    }
    expect(expressionWeights({ ...calm, mood: 'ANGRY' }).Angry).toBe(1);
    expect(expressionWeights({ ...calm, mood: 'PANICKING' }).Terrified).toBe(1);
    expect(expressionWeights({ ...calm, surprise: 'sneeze' }).Sneeze).toBe(1);
    expect(expressionWeights({ ...calm, tantrum: true }).Angry).toBe(1);
    expect(Object.values(expressionWeights(calm)).every((v) => v === 0)).toBe(true);
  });

  it('picks the body clip from gameplay state', () => {
    expect(baseClip(calm)).toBe('Idle_Seated');
    expect(baseClip({ ...calm, emergency: true })).toBe('Brace');
    expect(baseClip({ ...calm, slip: 0.6 })).toBe('Brace');
    expect(baseClip({ ...calm, fallen: true })).toBe('Brace');
    expect(baseClip({ ...calm, mood: 'CELEBRATING' })).toBe('Cheer');
    expect(baseClip({ ...calm, mood: 'SLEEPING' })).toBe('Sleep');
    expect(baseClip({ ...calm, surprise: 'doze' })).toBe('Sleep');
    expect(baseClip({ ...calm, tantrum: true, mood: 'HAPPY' })).toBe('Angry');
  });

  it('drives the real model: cross-fades, one-shots and shape keys', async () => {
    const gltf = await parseGrandma();
    const spec = ASSET_SPECS.find((s) => s.id === 'grandma')!;
    const am = new AssetManager([spec], async () => gltf);
    await am.load('grandma');
    const inst = am.instance('grandma');
    expect(inst.fallback).toBe(false);
    const anim = new GrandmaAnimator(inst);
    const step = (s: GrandmaVisualState, secs: number) => {
      for (let t = 0; t < secs; t += 1 / 30) {
        anim.update(1 / 30, s);
        am.update(1 / 30);
      }
    };
    step(calm, 0.5);
    expect(anim.baseClip).toBe('Idle_Seated');
    step({ ...calm, mood: 'ANGRY' }, 0.6);
    expect(anim.baseClip).toBe('Angry');
    expect(anim.weight('Angry')).toBeGreaterThan(0.9);
    const face = inst.object.getObjectByName('face') as THREE.Mesh;
    expect(face.morphTargetInfluences![face.morphTargetDictionary!['Angry']!]).toBeGreaterThan(0.9);
    // a sneeze surprise plays the Sneeze one-shot, then hands back to the base loop
    step({ ...calm, surprise: 'sneeze' }, 0.1);
    expect(anim.oneShotClip).toBe('Sneeze');
    step(calm, 2.5);
    expect(anim.oneShotClip).toBeNull();
    // waking up after sleeping
    step({ ...calm, mood: 'SLEEPING' }, 1);
    expect(anim.baseClip).toBe('Sleep');
    step(calm, 0.1);
    expect(anim.oneShotClip).toBe('WakeUp');
    // the root never moves: the renderer owns it
    expect(inst.object.position.length()).toBe(0);
    expect(inst.object.quaternion.equals(new THREE.Quaternion())).toBe(true);
  });
});
