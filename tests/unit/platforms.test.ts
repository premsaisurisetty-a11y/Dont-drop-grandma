import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AssetManager } from '../../src/rendering/AssetManager';
import { ASSET_SPECS } from '../../src/rendering/assets';
import { PLATFORM_KITS, PLATFORM_NODES, PlatformVisuals, platformKitSpecs, type PlatformNode } from '../../src/rendering/PlatformVisuals';
import { CHUNK_LEN, ENDLESS_HALF, SEQUENCES, TEMPLATE_LEN, chunkStart, distanceAt, generateChunk, platformPlan } from '../../src/maps/Endless';
import { FERRY, PLATFORMS, PLATFORM_KINDS, ease, fallSpeed, ferryAt, flightTime, isPlatform, platformPose, platformTop, restState, type FerryDef, type SeesawDef, type TrampDef } from '../../src/maps/Platforms';
import { isMachine } from '../../src/maps/Machines';
import { TUNING as T } from '../../src/config/tuning';
import { DIALOGUE } from '../../src/grandma/DialogueSystem';
import { describeDrop } from '../../src/ui/DropText';
import { currentHint } from '../../src/ui/Hints';
import { Cheers } from '../../src/ui/Cheers';
import { decode, encode, type Snapshot } from '../../src/multiplayer/NetworkProtocol';
import { takeSnapshot } from '../../src/multiplayer/Snapshot';
import { LAB_NAMES, PLATFORM_COURSE, PLATFORM_NAMES, parseLab } from '../../src/dev/ObstacleLab';
import { Autopilot } from '../../src/dev/Autopilot';
import { kbOf, parseAsset } from '../support/glb';
import { AT, facing, moveTeam } from '../support/machines';
import { TEAM, canPass } from '../support/route';

const seeds = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) * 7919);
const sections = seeds(60).flatMap((seed) => Array.from({ length: 60 }, (_, i) => ({ seed, c: generateChunk(seed, i + 1) }))); // 3,600 sections, 1,400 m each
const kindOf = (c: (typeof sections)[number]['c']) => c.templates.find(isPlatform);
/** beyond this many metres two may follow one another */
const DOUBLES_TO = 1000;
const only = (kind: (typeof PLATFORM_KINDS)[number], seed = 7) => generateChunk(seed, AT, [kind]);
const def = <X>(kind: (typeof PLATFORM_KINDS)[number], n = 0) => only(kind).platforms.defs[n] as X;

describe('where platforms appear (3,600 generated sections)', () => {
  it('nothing in the first 150 m, then one family after the other, and never before its distance', () => {
    const seen = new Map<string, number>();
    for (const { c } of sections) {
      const k = kindOf(c);
      if (!k) continue;
      const at = distanceAt(c.z0);
      expect(at, k).toBeGreaterThanOrEqual(PLATFORMS[k].from);
      if (at < 600) expect(k).toBe(at < 300 ? 'seesaw' : at < 450 ? 'tramp' : 'bridge');
      if (at >= 850 && at < 1000) expect(['seesawDouble', 'trampDouble']).toContain(k);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    expect([...seen.keys()].sort()).toEqual([...PLATFORM_KINDS].sort());
    expect(Math.min(...seen.values())).toBeGreaterThan(15);
  });

  it('every run meets a seesaw, a trampoline and a bridge before 600 m', () => {
    for (const seed of seeds(60)) {
      const early = Array.from({ length: 24 }, (_, i) => platformPlan(seed, i + 1)).filter((k) => k && ['seesaw', 'tramp', 'bridge'].includes(k));
      expect(early, `seed ${seed}`).toEqual(['seesaw', 'tramp', 'bridge']);
    }
  });

  it('has a section to itself, and leaves the machines and every other section where they were', () => {
    for (const { seed, c } of sections) {
      if (!kindOf(c)) {
        expect(c.platforms).toEqual({ defs: [], ponds: [], zones: [] });
        continue;
      }
      expect(c.templates).toHaveLength(1);
      expect(c.machines.zones).toEqual([]);
      expect(platformPlan(seed, c.index)).toBe(c.templates[0]);
    }
    // 40 % and more of the way is neither: room to recover
    const busy = sections.filter(({ c }) => c.index > 28 && (kindOf(c) || c.templates.some(isMachine))).length / sections.filter(({ c }) => c.index > 28).length;
    expect(busy).toBeLessThan(0.75);
  });

  it('two may follow one another directly only beyond 1,000 m, and only in a tested order', () => {
    let pairs = 0;
    sections.forEach(({ seed, c }, i) => {
      const next = sections[i + 1];
      const [a, b] = [kindOf(c), next?.seed === seed ? kindOf(next.c) : undefined];
      if (!a || !b) return;
      pairs++;
      expect(distanceAt(c.z0)).toBeGreaterThanOrEqual(DOUBLES_TO);
      expect(SEQUENCES).toContainEqual([a, b]);
    });
    expect(pairs).toBeGreaterThan(10);
  });

  it('is the same for everybody: seed and number are enough', () => {
    for (const seed of seeds(5)) for (let i = 5; i < 60; i++) expect(JSON.stringify(generateChunk(seed, i))).toBe(JSON.stringify(generateChunk(seed, i)));
  });

  it('keeps clear of the checkpoint and of the next section, and the whole team fits through the entrance', () => {
    for (const k of PLATFORM_KINDS)
      for (const seed of seeds(12)) {
        const c = generateChunk(seed, AT, [k]);
        const name = `${k}, seed ${seed}`;
        expect(TEMPLATE_LEN[k]).toBe(PLATFORMS[k].length);
        const spawn = c.checkpoint!.spawn;
        const first = Math.max(...c.platforms.ponds.map((p) => p.z0), ...c.boxes.filter((b) => b.name.startsWith(`c${AT}t`)).map((b) => b.pos[2] + b.half[2]));
        const last = Math.min(...c.platforms.ponds.map((p) => p.z1), ...c.boxes.filter((b) => b.name.startsWith(`c${AT}t`)).map((b) => b.pos[2] - b.half[2]));
        expect(spawn.z - TEAM.halfLength - first, `${name}: room at the checkpoint`).toBeGreaterThan(0.3);
        expect(last - c.z1, `${name}: room before the next section`).toBeGreaterThanOrEqual(0.4);
        expect(canPass(c, 0.02), `${name}: an entrance`).toBe(true);
        for (const p of c.platforms.ponds) expect(spawn.z > p.z0 + 2 || spawn.z < p.z1 - 2, `${name}: the checkpoint is on dry land`).toBe(true);
      }
  });

  it('water has a bottom, two banks and nothing left of the ground above it', () => {
    for (const k of PLATFORM_KINDS) {
      const c = only(k);
      for (const p of c.platforms.ponds) {
        const z = (p.z0 + p.z1) / 2;
        const under = (x: number, at: number) => c.boxes.filter((b) => b.collide !== false && !b.name.includes('t0') && Math.abs(b.pos[0] - x) < b.half[0] && Math.abs(b.pos[2] - at) < b.half[2] && !['fence', 'boundary'].includes(b.kind)).map((b) => b.pos[1] + b.half[1]);
        expect(Math.max(...under(0, z))).toBeCloseTo(T.platforms.pond.bottom, 5);
        expect(Math.max(...under(0, p.z0 + 0.1))).toBeCloseTo(0, 5);
        expect(Math.max(...under(0, p.z1 - 0.1))).toBeCloseTo(0, 5);
        expect(Math.max(...under(ENDLESS_HALF + 1, z))).toBeCloseTo(0, 5); // dry beside the fences
      }
      expect(c.platforms.ponds.length).toBe(PLATFORMS[k].family === 'seesaw' ? 0 : 1);
    }
  });
});

describe('the shape of a platform', () => {
  it('seesaws: at full tilt the low end lies on the ground, and it is never steeper than Grandma can sit', () => {
    for (const k of ['seesaw', 'seesawLong', 'seesawDouble'] as const)
      for (const d of only(k).platforms.defs as SeesawDef[]) {
        const near = platformTop(d, d.max, d.x, d.z + d.hz * Math.cos(d.max))!;
        const far = platformTop(d, -d.max, d.x, d.z - d.hz * Math.cos(d.max))!;
        for (const y of [near, far]) expect(Math.abs(y)).toBeLessThan(0.05);
        expect(platformTop(d, d.rest, d.x, d.z + d.hz - 0.1)!).toBeLessThan(0.12); // a step anybody walks over
        expect(d.max * (180 / Math.PI)).toBeLessThan(T.balance.slipStartDeg - 4);
        expect(d.rest).toBeGreaterThan(0); // the end you come to is down
      }
    const s = def<SeesawDef>('seesawSide');
    expect(s.axis).toBe('roll');
    expect(s.rest).toBe(0);
    expect(s.max * (180 / Math.PI)).toBeLessThan(T.balance.slipStartDeg - 4);
  });

  it('the body that is stood on and the height everybody asks for agree, in every state', () => {
    for (const k of PLATFORM_KINDS)
      for (const d of only(k).platforms.defs) {
        const states = d.type === 'seesaw' ? [-d.max, 0, d.max] : d.type === 'tramp' ? [0, 0.5, 1] : [0, 0.4, d.stops.length - 1];
        for (const a of states) {
          const { p, q } = platformPose(d, a);
          const up = new THREE.Vector3(0, T.platforms.thick / 2, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).add(new THREE.Vector3(p.x, p.y, p.z));
          expect(platformTop(d, a, up.x, up.z)!).toBeCloseTo(up.y, 5);
        }
      }
  });

  it('trampolines: the throw is bounded, the landing is on the mat and dry, and gravity is the world’s own', () => {
    expect(T.gravity).toBe(-20);
    for (const k of ['tramp', 'trampBig', 'trampAngled', 'trampDouble'] as const) {
      const c = only(k);
      for (const d of c.platforms.defs as TrampDef[]) {
        const t = flightTime(d.up, d.height - T.platforms.tramp.sink, d.to.y);
        expect(t).toBeLessThan(1.5);
        expect(d.up).toBeLessThan(12);
        expect(Math.hypot(d.to.x - d.x, d.to.z - d.z) / t, `${k}: speed across`).toBeLessThan(T.platforms.tramp.maxAcross);
        const next = (c.platforms.defs as TrampDef[]).find((o) => o !== d && Math.abs(o.z - d.to.z) < 0.01);
        const mat = c.boxes.find((b) => b.name.endsWith('landing pad'))!;
        const [hx, hz] = next ? [next.hx, next.hz] : [mat.half[0], mat.half[2]];
        expect(d.to.next).toBe(!!next);
        if (!next) expect([d.to.x, d.to.z]).toEqual([mat.pos[0], mat.pos[2]]);
        // both pairs of feet have at least 40 cm to spare in every direction
        expect(hx - TEAM.halfWidth).toBeGreaterThan(0.4);
        expect(hz - (TEAM.halfLength - T.player.radius)).toBeGreaterThan(0.4);
      }
    }
    expect(only('trampAngled').platforms.defs.map((d) => Math.abs((d as TrampDef).to.x - (d as TrampDef).x))[0]).toBeGreaterThan(3);
  });

  it('nobody comes down faster than the padding allows', () => {
    expect(fallSpeed(-30, 0)).toBeCloseTo(-T.platforms.tramp.cushion.end, 5);
    expect(fallSpeed(-1, 0)).toBe(-1);
    expect(fallSpeed(-9, 5)).toBe(-9);
  });

  it('bridges: soft starts and stops, both ends against a bank, and never over the fence', () => {
    for (const k of ['bridge', 'bridgeSide', 'bridgeLift', 'bridgeTwo'] as const) {
      const c = only(k);
      const d = c.platforms.defs[0] as FerryDef;
      const pond = c.platforms.ponds[0]!;
      expect(d.legs).toHaveLength(d.stops.length - 1);
      const [a, b] = [d.stops[0]!, d.stops[d.stops.length - 1]!];
      expect(pond.z0 - (a.z + d.hz)).toBeLessThan(0.12);
      expect(b.z - d.hz - pond.z1).toBeLessThan(0.12);
      for (const s of d.stops) expect(Math.abs(s.x) + d.hx).toBeLessThan(ENDLESS_HALF - 0.2);
      // never more than what a standing team can take: 2 m/s²
      d.legs.forEach((T0, i) => {
        const [p, q] = [d.stops[i]!, d.stops[i + 1]!];
        const len = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
        expect((6 * len) / T0 ** 2, `${k}, leg ${i}`).toBeLessThan(2.1);
      });
      const start = restState(d);
      expect([start.a, start.phase]).toEqual([d.stops.length - 1, FERRY.away]); // waits on the far side
      expect(ferryAt(d, 0)).toEqual(a);
      expect(ferryAt(d, d.stops.length - 1)).toEqual(b);
    }
    expect(ease(0, 4)).toBe(0);
    expect(ease(4, 4)).toBe(1);
    expect(ease(2, 4)).toBeCloseTo(0.5, 5);
    expect(def<FerryDef>('bridgeLift').stops[1]!.y).toBeGreaterThan(1);
    expect(def<FerryDef>('bridgeTwo').stops).toHaveLength(3);
  });
});

describe('the Blender models', () => {
  const nodes = Object.keys(PLATFORM_NODES) as PlatformNode[];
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

  it.each([...PLATFORM_KITS])('%s.glb: every part is there, the right size in the right place, within budget, in the shared materials', async (kit) => {
    const spec = ASSET_SPECS.find((s) => s.id === kit)!;
    expect(spec.url).toBeTruthy();
    const { scene } = await parseAsset(kit);
    for (const n of nodes.filter((k) => PLATFORM_NODES[k][0] === kit)) {
      const o = scene.getObjectByName(n);
      expect(o, n).toBeTruthy();
      const b = boxOf(o!);
      const [size, mid] = [b.getSize(new THREE.Vector3()).toArray(), b.getCenter(new THREE.Vector3()).toArray()];
      PLATFORM_NODES[n][1].forEach((want, i) => expect(Math.abs(size[i]! - want), `${n} size ${'xyz'[i]}: ${size[i]!.toFixed(2)}, wanted ${want}`).toBeLessThan(0.07));
      PLATFORM_NODES[n][2].forEach((want, i) => expect(Math.abs(mid[i]! - want), `${n} middle ${'xyz'[i]}: ${mid[i]!.toFixed(2)}, wanted ${want}`).toBeLessThan(0.07));
    }
    let tris = 0;
    const names = new Set<string>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position!.count) / 3;
      names.add((m.material as THREE.Material).name);
    });
    expect(tris).toBeLessThanOrEqual(spec.budget!.triangles);
    expect(kbOf(kit)).toBeLessThanOrEqual(spec.budget!.kb);
    for (const n of names) expect(['DDG_ObstacleAtlas', 'DDG_ObstacleGlow']).toContain(n);
  });

  it('what you stand on is what you see: deck, plank, bed, mat and ramp match the numbers the physics uses', async () => {
    const S = (await parseAsset('seesaw')).scene;
    const B = (await parseAsset('moving_bridge')).scene;
    const M = (await parseAsset('trampoline')).scene;
    const deck = boxOf(B.getObjectByName('bridge_deck')!);
    expect(deck.max.x).toBeCloseTo(T.platforms.ferry.hx, 1);
    expect(deck.max.z).toBeCloseTo(T.platforms.ferry.hz, 1);
    expect(deck.max.y).toBeCloseTo(0, 1);
    expect(boxOf(S.getObjectByName('rocker_deck')!).max.x).toBeCloseTo(T.platforms.seesaw.side.hx, 1);
    expect(boxOf(S.getObjectByName('seesaw_plank')!).max.x).toBeCloseTo(T.platforms.seesaw.halfWidth + 0.08, 1);
    expect(boxOf(S.getObjectByName('seesaw_plank')!).max.y).toBeLessThan(T.platforms.seesaw.kerb + 0.02); // the kerb, not the boards
    expect(boxOf(M.getObjectByName('tramp_bed')!).min.y).toBeCloseTo(-1, 2); // one metre deep, squashed to what the physics says
    expect(boxOf(M.getObjectByName('tramp_pad')!).max.y).toBeLessThan(0.03);
  });

  it('builds every kind with the models and with plain shapes, and gives everything back', async () => {
    const am = new AssetManager(platformKitSpecs((id) => id), (id) => parseAsset(id));
    await am.preload([...PLATFORM_KITS]);
    for (const assets of [am, null]) {
      const v = new PlatformVisuals(assets);
      for (const k of PLATFORM_KINDS) {
        const sim = await facing([k]);
        const g = v.build(sim.chunks.get(AT)!)!;
        expect(g, k).toBeTruthy();
        const made: THREE.InstancedMesh[] = [];
        let gone = 0;
        g.traverse((o) => {
          if (!(o as THREE.InstancedMesh).isInstancedMesh) return;
          made.push(o as THREE.InstancedMesh);
          (o as THREE.InstancedMesh).addEventListener('dispose', () => gone++);
        });
        for (let i = 0; i < 5; i++) v.update(0.5, i / 60, 1 / 60, sim, i % 2 === 0);
        g.traverse((o) => expect(Number.isFinite(o.position.x + o.quaternion.w + o.scale.x), `${k} ${o.name}`).toBe(true));
        v.release(AT);
        expect(gone, k).toBe(made.length);
        expect(v.liveCount).toBe(0);
      }
      v.dispose();
    }
  });

  it('is drawn where the physics has it, between two steps', async () => {
    const v = new PlatformVisuals(null);
    const sim = await facing(['seesaw']);
    const g = v.build(sim.chunks.get(AT)!)!;
    const r = sim.platforms.list[0]!;
    r.prevA = 0.1;
    r.state = { a: -0.1, phase: 1, t: 0 };
    v.update(0.25, 0, 1 / 60, sim, false);
    let plank: THREE.Object3D | null = null;
    g.traverse((o) => o.name === 'seesaw_plank' && (plank = o));
    expect(plank!.parent!.parent!.rotation.x).toBeCloseTo(0.05, 6);
  });
});

describe('words', () => {
  it('says the lines that were asked for', () => {
    const has = (key: keyof typeof DIALOGUE, line: string) => expect(DIALOGUE[key].lines.map((l) => l.replace('’', "'"))).toContain(line);
    for (const l of ['Are we going up or down?', "I didn't sign up for gymnastics!", 'Someone get off the other end!']) has('seesaw', l);
    for (const l of ['I CAN FLY!', 'Put me down this instant!', 'Where is my parachute?']) has('takeOff', l);
    has('touchDown', 'Again! Again!');
    for (const l of ['Is this thing insured?', 'Next stop, the bingo hall!']) has('allAboard', l);
    has('board', 'Mind the gap, children!');
  });

  it('explains every way a platform can cost you Grandma, and only what the simulation noted', () => {
    const texts = ['seesaw', 'landing', 'ride', 'pond'].map((what) => describeDrop({ cause: 'platform', what, missedCatch: false, tilt: 30 }, () => 'Blue', 0, false));
    expect(new Set(texts.map((t) => t.title)).size).toBe(4);
    for (const t of texts) for (const s of [t.title, t.detail, t.tip]) expect(s.length).toBeGreaterThan(8);
    expect(describeDrop({ cause: 'platform', what: 'landing', missedCatch: false, tilt: 30 }, () => '', 0, true).tip).toContain('STEADY');
  });

  it('tips say what helps, at the moment it helps, and name the right button', async () => {
    const seen = new Map<string, string>();
    for (const k of ['seesaw', 'tramp', 'bridge', 'seesawSide'] as const) {
      const sim = await facing([k]);
      const pilot = new Autopilot(sim);
      for (let i = 0; i < 60 * 20 && sim.chair.translation().z > chunkStart(AT + 1); i++) {
        sim.step([pilot.input()]);
        const h = currentHint(sim, false);
        if (h?.id.startsWith('platform-')) seen.set(h.html, k);
        const phone = currentHint(sim, true);
        if (phone?.id.startsWith('platform-')) expect(phone.html).not.toMatch(/<b>[QE]<\/b>/);
      }
    }
    const all = [...seen.keys()].join('\n');
    for (const want of ['Walk on <b>together</b>', '<b>Wait</b> here until it tips over', 'Everybody onto the <b>middle</b>', 'Here we go! Hold <b>Q</b>', 'keep her level', 'Walk on board', 'Stand still and hold', 'Off you go', 'keep to the <b>middle</b>']) expect(all).toContain(want);
  });

  it('once you know a platform only the warnings are left', async () => {
    const sim = await facing(['tramp']);
    const d = sim.platforms.list[0]!.def as TrampDef;
    moveTeam(sim, d.x, d.z + 4.4);
    expect(currentHint(sim, false, () => false)).toBeNull();
    sim.platforms.list[0]!.state = { a: 0.5, phase: 1, t: 0.3 };
    sim.chairTrack.p = { x: d.x, y: 1.3, z: d.z };
    expect(currentHint(sim, false, () => false)?.html).toContain('Hold <b>Q</b>');
  });

  it('cheers for the throw and a good landing, never while she is slipping', async () => {
    const sim = await facing(['tramp']);
    const said: string[] = [];
    const cheers = new Cheers(sim, (t) => said.push(t));
    cheers.update(3);
    sim.events.emit('platform', { what: 'launch', name: 'x' });
    cheers.update(5);
    sim.events.emit('platform', { what: 'land', name: 'x' });
    expect(said).toEqual(['UP WE GO!', 'PERFECT LANDING!']);
    sim.grandma.emergency = true;
    cheers.update(5);
    sim.events.emit('platform', { what: 'launch', name: 'x' });
    expect(said).toHaveLength(2);
  });
});

describe('on the wire', () => {
  it('a snapshot carries four numbers for every platform nearby, and nothing where there is none', async () => {
    const plain = takeSnapshot(await facing([]));
    expect(plain.pl).toBeUndefined();
    expect(plain.fl).toBeUndefined();
    const snap = takeSnapshot(await facing(['seesawDouble']));
    expect(snap.pl).toHaveLength(8);
    expect(decode(encode({ t: 'SNAP', s: snap }))).toEqual({ t: 'SNAP', s: snap });
  });

  it('refuses platform numbers that make no sense', async () => {
    const good = takeSnapshot(await facing(['tramp']));
    const bad = (o: Partial<Record<keyof Snapshot, unknown>>) => expect(decode(JSON.stringify({ t: 'SNAP', s: { ...good, ...o } }))).toBeNull();
    bad({ pl: [1, 2, 3] });
    bad({ pl: [1, 2, 3, 'x'] });
    bad({ pl: Array(400).fill(0) });
    bad({ pl: 'all' });
    bad({ fl: -1 });
    bad({ fl: 'up' });
    const evt = (p: unknown) => decode(JSON.stringify({ t: 'EVT', name: 'platform', p }));
    expect(evt({ what: 'launch', name: 'c1t0', up: 9 })).toBeTruthy();
    for (const p of [{}, { what: 3, name: 'x' }, { what: 'splash', name: 'x', playerId: 9 }, { what: 'launch', name: 'x', up: 1e6 }]) expect(evt(p)).toBeNull();
  });
});

describe('the playground', () => {
  it('knows all twelve, one by one and in a row', () => {
    expect(Object.keys(PLATFORM_NAMES).sort()).toEqual([...PLATFORM_KINDS].sort());
    expect([...PLATFORM_COURSE].sort()).toEqual([...PLATFORM_KINDS].sort());
    for (const k of PLATFORM_KINDS) expect(parseLab(k)).toEqual([k]);
    expect(Object.keys(LAB_NAMES)).toHaveLength(13); // the machines are still there
    expect(new Set(Object.values(PLATFORM_NAMES)).size).toBe(12);
    expect(CHUNK_LEN).toBe(24);
  });
});
