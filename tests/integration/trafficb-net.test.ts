import { describe, expect, it } from 'vitest';
import { Autopilot } from '../../src/dev/Autopilot';
import { generateChunk } from '../../src/maps/Endless';
import { decode, PROTOCOL_VERSION } from '../../src/multiplayer/NetworkProtocol';
import { NetSim, SimTransport } from '../support/NetSim';
import { peer, room, settle, tick, type Peer } from '../support/netrun';
import { startAt } from '../support/walkers';

/**
 * Traffic B online: guests only get the seed and build the route themselves, so host and guests must see the same roads, the same cars at the
 * same moment and the same platforms. A simulated network (60 ms one way, 15 ms jitter, 2% loss); nothing here was played over the internet.
 */
const LINE = { oneWayMs: 60, jitterMs: 15, loss: 0.02 };
const same = (a: Peer, b: Peer) => {
  let shared = 0;
  for (const [i, c] of a.sim.chunks) {
    const d = b.sim.chunks.get(i);
    if (!d) continue;
    shared++;
    expect(JSON.stringify(d)).toBe(JSON.stringify(c));
  }
  return shared;
};
/** The first section from `from` on with a road, and the first after it with a platform. */
const find = (seed: number, from: number, what: (c: ReturnType<typeof generateChunk>) => boolean) => {
  for (let i = from; ; i++) if (what(generateChunk(seed, i))) return i;
};

async function play(players: number, seed: number, bots = 0) {
  const net = new NetSim(LINE, seed);
  const peers = await room(net, players, { course: 'endless', seed, teamSize: players + bots });
  const host = peers[0]!;
  host.sim.setCourse('endless', seed); // starting a match draws its own seed; the guests get this one with the next snapshot
  host.sim.start();
  (host.sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
  const pilot = new Autopilot(host.sim);
  // where everything was at each moment of the host's run, to hold the guests' pictures against
  const cars = new Map<number, Map<string, { x: number; z: number }>>();
  const far = { cars: 0, chair: 0, compared: 0, moving: 0 };
  const step = (who = peers) => {
    const want = pilot.input();
    tick(net, who, () => ({ moveX: want.moveX, moveZ: want.moveZ, sprint: want.sprint, stabilise: want.stabilise, jump: want.jump }));
    const now = new Map<string, { x: number; z: number }>();
    for (const m of host.sim.movers) now.set(m.def.name, { x: m.body.translation().x, z: m.body.translation().z });
    const p = host.sim.chair.translation();
    now.set('chair', { x: p.x, z: p.z });
    cars.set(host.sim.tick, now);
    for (const g of who) {
      const then = g === host || !g.mm.snapsReceived ? undefined : cars.get(g.sim.tick);
      if (!then || g.sim.phase !== 'playing') continue;
      far.compared++;
      for (const m of g.sim.movers) {
        const h = then.get(m.def.name);
        if (!h || m.def.motion.type !== 'traffic') continue;
        const d = Math.abs(m.track.p.x - h.x);
        if (Math.abs(h.x) < 20) far.moving++; // near the crossing, not parked out of sight
        if (d < m.def.motion.length / 2) far.cars = Math.max(far.cars, d); // a car that starts over at the far end is the same car
      }
      const c = then.get('chair')!;
      far.chair = Math.max(far.chair, Math.hypot(g.sim.chairTrack.p.x - c.x, g.sim.chairTrack.p.z - c.z));
    }
  };
  return { net, peers, host, far, step };
}

describe('Traffic B online', () => {
  for (const players of [2, 3, 4])
    it(`${players} players: same route, same cars, same platforms on every screen`, async () => {
      for (const seed of [11, 862081973]) {
        const { peers, host, far, step } = await play(players, seed, players === 2 ? 1 : 0);
        const road = generateChunk(seed, find(seed, 8, (c) => c.roads.length > 0));
        const platform = generateChunk(seed, find(seed, 20, (c) => c.platforms.zones.length > 0));
        for (const [c, target] of [[road, road.roads[0]!.z - 2.6], [platform, platform.z0 - 12]] as const) {
          // guests press what the host's player presses, a moment late: good enough to get across, and all that is needed to compare the pictures
          startAt(host.sim, c.index);
          for (let i = 0; i < 60 * 70 && host.sim.chair.translation().z > target; i++) {
            step();
            if (host.sim.phase === 'failed') host.sim.restartFromCheckpoint();
          }
          expect(host.sim.chair.translation().z, `seed ${seed}, section ${c.index}`).toBeLessThan(target);
          for (let i = 0; i < 30; i++) step(); // let the last snapshots arrive
          for (const g of peers.slice(1)) {
            expect(g.sim.seed).toBe(seed);
            expect(same(host, g)).toBeGreaterThanOrEqual(3);
            expect(g.sim.platforms.list.map((r) => r.def.name).sort()).toEqual(host.sim.platforms.list.map((r) => r.def.name).sort());
          }
        }
        expect(far.compared).toBeGreaterThan(300);
        expect(far.moving).toBeGreaterThan(80); // cars near the crossing really were compared
        expect(far.cars).toBeLessThan(0.15); // m: a fast car drives 12 cm in one sixtieth of a second
        expect(far.chair).toBeLessThan(0.05);
      }
    }, 120_000);

  it('somebody leaves in front of a road: a bot takes over, the route stays, and after a drop everybody is back at the same checkpoint', async () => {
    const seed = 11;
    const { net, peers, host, step } = await play(3, seed);
    const at = find(seed, 8, (c) => c.roads.length > 0);
    startAt(host.sim, at);
    for (let i = 0; i < 90; i++) step();
    peers[1]!.mm.leave();
    const rest = [host, peers[2]!];
    for (let i = 0; i < 60 * 20 && !host.sim.players[1]!.isAI; i++) step(rest);
    expect(host.sim.players[1]!.isAI).toBe(true);
    const guest = peers[2]!;
    host.sim.restartFromCheckpoint();
    for (let i = 0; i < 90; i++) step(rest);
    expect(guest.sim.checkpointIndex).toBe(host.sim.checkpointIndex);
    expect(Math.abs(guest.sim.chairTrack.p.z - host.sim.chair.translation().z)).toBeLessThan(1.5); // the guest is a moment behind
    expect(same(host, guest)).toBeGreaterThanOrEqual(3);
    settle(net);
  }, 120_000);

  it.each([6, 7, PROTOCOL_VERSION + 1])('a game with protocol %i does not get in, and is told why', async (version) => {
    const net = new NetSim({ oneWayMs: 20 }, 10);
    const host = await peer(net);
    await host.mm.hostRoom();
    const got: string[] = [];
    const other = new SimTransport(net);
    other.on((e) => e.type === 'message' && got.push(e.data));
    await other.joinRoom();
    other.sendReliable(JSON.stringify({ t: 'HELLO', v: version, name: 'Player' }), host.mm.me);
    settle(net);
    const answer = got.map((d) => decode(d)).find((m) => m?.t === 'REJECT') as { reason: string } | undefined;
    expect(answer?.reason).toMatch(/version/);
    expect(got.map((d) => decode(d)?.t)).not.toContain('WELCOME');
    expect(host.mm.slots.length).toBe(1);
  });
});
