import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../../src/config/difficulty';
import { TUNING as T } from '../../src/config/tuning';
import { chunkStart, distanceAt, generateChunk, roadTiming, TEMPLATE_LEN, type ChunkDef, type TemplateKind } from '../../src/maps/Endless';
import { CROSSWALK_HALF_WIDTH } from '../../src/maps/Neighborhood';
import { MACHINE_KINDS } from '../../src/maps/Machines';
import { PLATFORM_KINDS } from '../../src/maps/Platforms';
import { PROTOCOL_VERSION } from '../../src/multiplayer/NetworkProtocol';
import { Simulation } from '../../src/sim/Simulation';

/**
 * Traffic B (docs/GAME_DESIGN.md, "Traffic"): about 3.5 roads per km in Endless without taking anything from the machines and platforms.
 * 300 routes of 3 km with fixed seeds: what is counted here is what players get, on every difficulty.
 */
const ROUTES = 300;
const METRES = 3000;
const seeds = Array.from({ length: ROUTES }, (_, i) => (Math.imul(i + 1, 2654435761) >>> 0) % 2147483647);
const routes = seeds.map((seed) => {
  const list: ChunkDef[] = [];
  for (let i = 1; distanceAt(chunkStart(i)) < METRES; i++) list.push(generateChunk(seed, i));
  return list;
});
const count = new Map<TemplateKind, number>();
for (const c of routes.flat()) for (const k of c.templates) count.set(k, (count.get(k) ?? 0) + 1);
const perKm = (k: TemplateKind) => (count.get(k) ?? 0) / ((ROUTES * METRES) / 1000);

/** Per km on the same 300 routes before Traffic B (2.33 roads). */
const BEFORE = { machines: 17.1033, platforms: 8.9411, others: { hurdle: 10.01, truck: 2.69, slalom: 2.74, doors: 1.74, milk: 3.66, ramp: 2.76, lamp: 3.69, balls: 2.13 } };

/** FNV-1a over everything two players have to agree on. */
function fingerprint(): string {
  let h = 0x811c9dc5;
  for (const seed of [1, 7919, 862081973])
    for (let i = 0; i < 130; i++) for (const ch of JSON.stringify(generateChunk(seed, i))) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

describe('Traffic B', () => {
  it('brings about 3.5 roads per kilometre, to almost every route', () => {
    expect(perKm('road')).toBeGreaterThan(3.3);
    expect(perKm('road')).toBeLessThan(3.7);
    const early = routes.filter((r) => r.some((c) => c.roads.length && distanceAt(c.z0) < 500)).length;
    expect(early / ROUTES).toBeGreaterThan(0.82); // 72% before
    expect(routes.filter((r) => !r.some((c) => c.roads.length && distanceAt(c.z0) < 1500)).length).toBeLessThanOrEqual(3);
  });

  it('never puts roads in two sections in a row', () => {
    for (const r of routes) r.forEach((c, i) => c.roads.length && expect(r[i - 1]?.roads.length ?? 0, `seed route, section ${c.index}`).toBe(0));
    for (const c of routes.flat()) expect(c.roads.length).toBeLessThanOrEqual(1);
  });

  it('leaves the 25 machines and platforms exactly as often as they were, and nothing disappears', () => {
    const machines = MACHINE_KINDS.reduce((a, k) => a + perKm(k), 0);
    const platforms = PLATFORM_KINDS.reduce((a, k) => a + perKm(k), 0);
    expect(machines).toBeCloseTo(BEFORE.machines, 3);
    expect(platforms).toBeCloseTo(BEFORE.platforms, 3);
    for (const k of [...MACHINE_KINDS, ...PLATFORM_KINDS]) expect(count.get(k) ?? 0, k).toBeGreaterThan(20);
    for (const [k, before] of Object.entries(BEFORE.others)) {
      expect(perKm(k as TemplateKind) / before, k).toBeGreaterThan(0.8);
      expect(perKm(k as TemplateKind) / before, k).toBeLessThan(1.1);
    }
  });

  it('keeps it varied: hardly ever the same thing twice running, no long nothing', () => {
    let twice = 0, all = 0, run = 1, longest = 1, empty = 0;
    for (const r of routes) {
      let last = '', end = 0;
      for (const c of r) {
        const used = c.templates.reduce((a, k) => a + TEMPLATE_LEN[k], 0) + (c.templates.length - 1) * 0.5;
        let at = distanceAt(c.z0) + 5 + (18.5 - used) / 2;
        for (const k of c.templates) {
          all++;
          run = k === last ? run + 1 : 1;
          if (run === 2) twice++;
          longest = Math.max(longest, run);
          if (end) empty = Math.max(empty, at - end);
          last = k;
          at += TEMPLATE_LEN[k] + 0.5;
          end = at - 0.5;
        }
      }
    }
    expect(twice / all).toBeLessThan(0.02);
    expect(longest).toBeLessThanOrEqual(4);
    expect(empty).toBeLessThan(20); // m between two obstacles
  });

  it('leaves room at every checkpoint, and time to cross every road, even on Hard', () => {
    let roads = 0;
    for (const c of routes.flat()) {
      expect(c.templates.reduce((a, k) => a + TEMPLATE_LEN[k], 0) + (c.templates.length - 1) * 0.5).toBeLessThanOrEqual(18.5 + 1e-9);
      for (const road of c.roads) {
        roads++;
        expect(c.z0 - (road.z + CROSSWALK_HALF_WIDTH)).toBeGreaterThan(5); // the first 5 m stay free for the restart
        const cars = road.cars.map((m) => {
          if (m.motion.type !== 'traffic' || !('box' in m.shape)) throw new Error('a car without traffic');
          return { speed: m.motion.speed, half: m.shape.box[0], lane: m.motion.length / m.motion.speed };
        });
        // both lanes share one period; what the cars leave of it is free for the team
        const period = cars[0]!.lane;
        expect(cars[1]!.lane).toBeCloseTo(period, 6);
        const { blocked } = roadTiming(cars, 0.8); // the latest the second lane ever starts
        expect((period - blocked) / DIFFICULTIES.hard.traffic).toBeGreaterThan(T.traffic.crossingSeconds);
      }
    }
    expect(roads).toBeGreaterThan(2900);
  });

  it('still gets harder on the way: more obstacles per section, faster cars', () => {
    const part = (from: number, to: number) => routes.flat().filter((c) => distanceAt(c.z0) >= from && distanceAt(c.z0) < to && !c.machines.zones.length && !c.platforms.zones.length);
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const perSection = (l: ChunkDef[]) => mean(l.map((c) => c.templates.length));
    const speed = (l: ChunkDef[]) => mean(l.flatMap((c) => c.roads.flatMap((r) => r.cars.map((m) => (m.motion.type === 'traffic' ? m.motion.speed : 0)))));
    expect(perSection(part(500, 1000))).toBeGreaterThan(perSection(part(0, 250)) + 0.3);
    expect(speed(part(600, 1500))).toBeGreaterThan(speed(part(0, 250)) + 1);
  });

  it('is the same route for everybody: same seed, same sections, whatever the difficulty and the order of loading', async () => {
    for (const seed of seeds.slice(0, 20)) {
      const ahead = Array.from({ length: 60 }, (_, i) => JSON.stringify(generateChunk(seed, i)));
      for (let i = 59; i >= 0; i--) expect(JSON.stringify(generateChunk(seed, i))).toBe(ahead[i]);
    }
    const seen: string[] = [];
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      const sim = await Simulation.create({ course: 'endless', seed: 4242, aiTeammates: 1 });
      sim.difficulty = difficulty;
      sim.start();
      const list: string[] = [];
      for (let z = 0; z > -1500; z -= 24) {
        sim.streamCourse(z);
        list.push([...sim.chunks.values()].map((c) => `${c.index}:${c.templates.join('+')}`).sort().join());
      }
      seen.push(list.join('|'));
    }
    expect(new Set(seen).size).toBe(1);
  });

  it('a changed route needs a new protocol number', () => {
    // Host and guests build the route from the seed alone. If this fails, the generator gives other routes than the version players have:
    // raise PROTOCOL_VERSION, so that the two never share a room, and write both new values here.
    expect({ version: PROTOCOL_VERSION, routes: fingerprint() }).toEqual({ version: 8, routes: '429cff99' });
  });
});
