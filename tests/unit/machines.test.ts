import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { TUNING as T } from '../../src/config/tuning';
import { generateChunk, type TemplateKind } from '../../src/maps/Endless';
import { MACHINE_KINDS, SWEEP_RADIUS, beltState, beltTravel, beltVelocity, cannonState, type BeltDef } from '../../src/maps/Machines';
import { AssetManager } from '../../src/rendering/AssetManager';
import { MACHINE_KITS, MACHINE_NODES, MachineVisuals, machineKitSpecs, type MachineNode } from '../../src/rendering/MachineVisuals';
import { ASSET_SPECS } from '../../src/rendering/assets';
import { currentHint } from '../../src/ui/Hints';
import { LESSONS, MachineCoach } from '../../src/ui/MachineCoach';
import { DIALOGUE } from '../../src/grandma/DialogueSystem';
import { parseLab } from '../../src/dev/ObstacleLab';
import { kbOf, parseAsset } from '../support/glb';
import { AT, facing, moveTeam } from '../support/machines';
import { run } from '../support/sim';

const nodes = Object.keys(MACHINE_NODES) as MachineNode[];
const boxOf = (o: THREE.Object3D) => {
  o.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(o.matrixWorld).invert();
  const box = new THREE.Box3();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
  });
  return box;
};
const triangles = (o: THREE.Object3D) => {
  let n = 0;
  o.traverse((c) => {
    const g = (c as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if ((c as THREE.Mesh).isMesh && g) n += (g.index ? g.index.count : g.attributes.position!.count) / 3;
  });
  return n;
};
async function loaded(): Promise<AssetManager> {
  const am = new AssetManager(machineKitSpecs((id) => id), (id) => parseAsset(id));
  await am.preload([...MACHINE_KITS]);
  return am;
}

describe('the obstacle models (Blender)', () => {
  it.each([...MACHINE_KITS])('%s.glb: every part is there, the right size, within budget, in the shared materials', async (kit) => {
    const spec = ASSET_SPECS.find((s) => s.id === kit)!;
    expect(spec.url).toBeTruthy();
    const { scene } = await parseAsset(kit);
    for (const n of nodes.filter((k) => MACHINE_NODES[k][0] === kit)) {
      const o = scene.getObjectByName(n);
      expect(o, n).toBeTruthy();
      const s = boxOf(o!).getSize(new THREE.Vector3()).toArray();
      MACHINE_NODES[n][1].forEach((want, i) => expect(Math.abs(s[i]! - want), `${n} ${'xyz'[i]}: ${s[i]!.toFixed(2)}, wanted ${want}`).toBeLessThan(0.06));
    }
    expect(triangles(scene)).toBeLessThanOrEqual(spec.budget!.triangles);
    expect(kbOf(kit)).toBeLessThanOrEqual(spec.budget!.kb);
    const names = new Set<string>();
    scene.traverse((o) => (o as THREE.Mesh).isMesh && names.add(((o as THREE.Mesh).material as THREE.Material).name));
    for (const n of names) expect(['DDG_ObstacleAtlas', 'DDG_ObstacleGlow', 'DDG_ObstacleSticker', 'DDG_BeltRubber', 'DDG_Water']).toContain(n);
  });

  it('what hits you is what you see: the hammer head, the jet and the hydrant match the numbers the physics uses', async () => {
    const H = T.machines.hammer;
    const arm = boxOf((await parseAsset('hammer')).scene.getObjectByName('hammer_arm')!);
    expect(arm.max.x).toBeCloseTo(H.reach + H.headRadius, 1);
    expect(arm.max.z).toBeCloseTo(H.headHalf, 1);
    expect(arm.min.z).toBeCloseTo(-H.headHalf, 1);
    expect(arm.max.y).toBeCloseTo(H.headRadius, 1);
    const water = (await parseAsset('water_cannon')).scene;
    const jet = boxOf(water.getObjectByName('water_jet')!);
    expect(jet.max.x).toBeCloseTo(1, 2); // one metre, stretched to the real reach
    expect(Math.max(jet.max.y, jet.max.z)).toBeGreaterThan(T.machines.water.radius * 0.9);
    expect(Math.max(jet.max.y, jet.max.z)).toBeLessThan(T.machines.water.radius * 1.3);
    expect(SWEEP_RADIUS).toBeGreaterThan(Math.hypot(H.reach + H.headRadius * 0.9, 0)); // the painted circle holds the head
  });

  it.each(nodes)('%s: the stand-in is about the same size', (n) => {
    const v = new MachineVisuals(null);
    const g = new THREE.Group();
    for (const p of v.partsOf(n)) {
      const m = new THREE.Mesh(p.geometry, p.material);
      m.applyMatrix4(p.local);
      g.add(m);
    }
    const s = boxOf(g).getSize(new THREE.Vector3()).toArray();
    const want = MACHINE_NODES[n][1];
    expect(Math.max(...s) / Math.max(...want)).toBeGreaterThan(0.6);
    expect(Math.max(...s) / Math.max(...want)).toBeLessThan(1.4);
    v.dispose();
  });
});

describe('drawing the machines', () => {
  it.each(MACHINE_KINDS)('%s: builds, moves and goes away again, with models and without', async (kind) => {
    for (const am of [null, await loaded()]) {
      const sim = await facing([kind], {});
      const v = new MachineVisuals(am);
      const chunk = sim.chunks.get(AT)!;
      const group = v.build(chunk)!;
      const scene = new THREE.Group();
      scene.add(group);
      const pose = () => {
        const out: number[] = [];
        group.traverse((o) => out.push(...o.position.toArray(), ...o.quaternion.toArray(), o.scale.x));
        group.traverse((o) => ((o as THREE.Mesh).material as THREE.MeshStandardMaterial)?.map && out.push(((o as THREE.Mesh).material as THREE.MeshStandardMaterial).map!.offset.y));
        return out.join();
      };
      v.update(1, 1 / 60, sim, null, false);
      const a = pose();
      v.update(2.3, 1 / 60, sim, null, false);
      expect(pose()).not.toBe(a);
      expect(a).not.toContain('NaN');
      const freed: string[] = [];
      const shared: string[] = [];
      group.traverse((o) => {
        const m = o as THREE.InstancedMesh;
        if (m.isInstancedMesh) m.addEventListener('dispose', () => freed.push(m.name));
        else if (m.isMesh) m.geometry.addEventListener('dispose', () => shared.push(m.name || 'belt plane'));
      });
      v.release(AT);
      expect(scene.children.length).toBe(0);
      expect(v.liveCount).toBe(0);
      expect(freed.length).toBeGreaterThan(0);
      expect(shared.filter((n) => n !== 'belt plane')).toEqual([]); // shared shapes stay for the next one
      v.dispose();
    }
  });

  it('a long run keeps nothing: 300 chunks in and out', async () => {
    const v = new MachineVisuals(await loaded());
    const sim = await facing(['hammer'], {});
    const made = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    let belts = 0;
    for (let i = 1; i <= 300; i++) {
      const c = generateChunk(7, i);
      belts += c.machines.belts.length;
      v.build(c);
      v.update(i, 0.1, sim, null, false);
      v.release(i - 4);
      expect(v.liveCount).toBeLessThanOrEqual(4);
    }
    v.clear();
    expect(made).toHaveBeenCalledTimes(belts); // the only shapes made per machine, all freed
    made.mockRestore();
    expect(v.liveCount).toBe(0);
  });

  it('with reduced motion nothing flashes or shakes, and the warnings still show', async () => {
    const sim = await facing(['jet'], {});
    const c = sim.machines.cannons[0]!;
    const v = new MachineVisuals(null);
    const g = v.build(sim.chunks.get(AT)!)!;
    const at = -c.phase + c.idle + 0.1;
    const lamp = () => (g.getObjectByName('hydrant_lamp')!.children[0] as THREE.Mesh).material;
    const seen = new Set<unknown>();
    for (let t = at; t < at + 1.2; t += 0.05) {
      expect(cannonState(c, t, 1).phase).toBe('pressure');
      v.update(t, 0.05, sim, null, true);
      seen.add(lamp());
    }
    expect(seen.size).toBe(1); // steadily lit
    seen.clear();
    let flashes = 0;
    let last: unknown = null;
    for (let t = at; t < at + 1.2; t += 0.01) {
      v.update(t, 0.01, sim, null, false);
      if (last && lamp() !== last) flashes++;
      last = lamp();
    }
    expect(flashes / 2 / 1.2).toBeLessThanOrEqual(2.1); // never faster than two a second
    expect(flashes).toBeGreaterThan(1);
    v.dispose();
  });
});

describe('belts as drawn and belts as felt', () => {
  const b: BeltDef = { name: 'b', x0: -1, x1: 1, z0: 1, z1: -1, vx: 0, vz: 1.9, reverse: { period: 9, phase: 2 } };
  it('the rubber moves exactly as far as it carries people', () => {
    for (const d of [b, { ...b, reverse: undefined }])
      for (const scale of [0.75, 1, 1.2]) {
        let sum = 0;
        const from = beltTravel(d, 3, scale);
        const dt = 1 / 600;
        for (let t = 3; t < 20; t += dt) sum += beltVelocity(d, t + dt / 2, scale).z * dt;
        expect(beltTravel(d, 20, scale) - from).toBeCloseTo(sum, 1);
      }
  });
  it('the lamp goes on before a turn, never without one', () => {
    for (let t = 0; t < 30; t += 0.05) {
      const s = beltState(b, t, 1);
      if (s.warn > 0) expect(Array.from({ length: Math.ceil((T.machines.belt.warn + T.machines.belt.reverseEase) / 0.05) }, (_, i) => Math.sign(beltState(b, t + i * 0.05, 1).k)).some((k) => k !== Math.sign(s.k))).toBe(true);
    }
  });
});

describe('words', () => {
  it('Grandma has several original lines for every machine, none too long for her speech bubble', () => {
    for (const k of ['hammerMiss', 'hammerHit', 'beltBack', 'beltForward', 'beltSplit', 'soaked', 'repeatFail'] as const) {
      expect(DIALOGUE[k].lines.length, k).toBeGreaterThanOrEqual(3);
      expect(new Set(DIALOGUE[k].lines).size).toBe(DIALOGUE[k].lines.length);
      for (const l of DIALOGUE[k].lines) expect(l.length).toBeLessThanOrEqual(46);
      if (k !== 'repeatFail') expect(DIALOGUE[k].cooldown, k).toBeGreaterThanOrEqual(4);
    }
    expect(DIALOGUE.caught.lines).toContain('Finally! Someone competent!');
    expect(DIALOGUE.hammerHit.priority).toBeGreaterThan(DIALOGUE.hammerMiss.priority); // a hit cuts "It MISSED me" short
  });

  it('tips say what to do at the right moment, without naming keys on a phone', async () => {
    const tips = async (kind: TemplateKind, touch: boolean, closer = 0) => {
      const sim = await facing([kind], {});
      (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
      moveTeam(sim, sim.machines.zones[0]!.x, sim.machines.zones[0]!.z0 - closer);
      const seen = new Set<string>();
      run(sim, 9, () => (seen.add(currentHint(sim, touch)?.html ?? ''), { stabilise: true }));
      return [...seen].join(' / ');
    };
    const hammer = await tips('hammer', false);
    expect(hammer).toContain('Wait for the hammer to pass!');
    expect(hammer).toContain('Now!');
    expect(await tips('beltBack', false)).toContain('against');
    const water = await tips('jet', true, 1.2); // too close already
    expect(water).toContain('Brace before the water hits!');
    expect(water).toContain('STEADY');
    expect(water).not.toContain('<b>Q</b>');
    for (const t of [hammer, water]) for (const line of t.split(' / ')) expect(line.replace(/<[^>]+>/g, '').length).toBeLessThanOrEqual(52);
  }, 30_000);

  it('never say the water is off while a jet is running', async () => {
    const said = new Set<string>();
    for (const kind of ['jet', 'jetAlternate', 'jetSweep', 'jetBursts'] as const) {
      const sim = await facing([kind], {});
      (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
      moveTeam(sim, sim.machines.zones[0]!.x, sim.machines.zones[0]!.z0);
      run(sim, 14, () => {
        const tip = currentHint(sim, false)?.html ?? '';
        const running = sim.machines.cannons.some((c) => c.name.startsWith(sim.machines.zones[0]!.name) && cannonState(c, sim.moverTime, sim.machineScale).phase === 'spray');
        if (tip.includes('water is off')) expect(running, kind).toBe(false);
        if (tip.includes('It ends before')) expect(running, kind).toBe(true);
        said.add(tip);
        return { stabilise: true };
      });
    }
    expect([...said].some((t) => t.includes('water is off'))).toBe(true);
    expect([...said].some((t) => t.includes('It ends before you get there'))).toBe(true);
  }, 30_000);

  it('on a belt that turns round, the advice turns round with it', async () => {
    const sim = await facing(['beltReverse'], {});
    (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
    const zone = sim.machines.zones[0]!;
    const said = new Set<string>();
    moveTeam(sim, zone.x, zone.z0);
    run(sim, 12, () => {
      const tip = currentHint(sim, false)?.html ?? '';
      const along = beltVelocity(sim.machines.belts[0]!, sim.moverTime, sim.beltScale).z < 0;
      if (tip.includes('against')) expect(along).toBe(false);
      if (tip.includes('carries you along')) expect(along).toBe(true);
      said.add(tip);
      return { stabilise: true };
    });
    for (const w of ['against', 'carries you along', 'turn round']) expect([...said].some((t) => t.includes(w)), w).toBe(true);
  }, 30_000);

  it('and stop once you have got past two of a kind', async () => {
    const met = {};
    let saved = 0;
    const coach = new MachineCoach(met, () => saved++);
    for (let n = 0; n < LESSONS; n++) {
      expect(coach.teaches('water')).toBe(true);
      const sim = await facing(['jet'], { seed: n + 1 });
      const z = sim.machines.zones[0]!;
      for (const at of [z.z0 + 3, z.z0 - 1, z.z1 + 0.2, z.z1 - 0.3]) {
        sim.chairTrack.p.z = at;
        coach.update(sim);
      }
    }
    expect(met).toEqual({ water: LESSONS });
    expect(saved).toBe(LESSONS);
    expect(coach.teaches('water')).toBe(false);
    expect(coach.teaches('hammer')).toBe(true);
    const sim = await facing(['jet'], {});
    moveTeam(sim, 0, sim.machines.zones[0]!.z0);
    run(sim, 0.1);
    expect(currentHint(sim, false, (f) => coach.teaches(f))).toBeNull();
  }, 30_000);
});

describe('the obstacle lab', () => {
  it('understands every variation and falls back to the single hammer', () => {
    for (const k of MACHINE_KINDS) expect(parseLab(k)).toEqual([k]);
    expect(parseLab('hammerSwing+jet')).toEqual(['hammerSwing', 'jet']);
    expect(parseLab(null)).toEqual(['hammer']);
    expect(parseLab('<script>')).toEqual(['hammer']);
  });
  it('is only reachable behind the development switch', () => {
    const main = Object.values(import.meta.glob('../../src/main.ts', { query: '?raw', import: 'default', eager: true }))[0] as string;
    expect(main).not.toMatch(/^import .*ObstacleLab/m);
    expect(main).toMatch(/if \(OBSTACLE_LAB && params\.has\('obstacle'\)\) \{\s+const \{ openLab \} = await import/);
    const others = import.meta.glob(['../../src/**/*.ts', '!../../src/main.ts', '!../../src/dev/ObstacleLab.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.entries(others).filter(([, code]) => /from '.*ObstacleLab'/.test(code)).map(([f]) => f)).toEqual([]);
  });
});
