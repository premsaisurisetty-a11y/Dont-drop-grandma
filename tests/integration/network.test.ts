import { describe, expect, it, vi } from 'vitest';
import type { Snapshot } from '../../src/multiplayer/NetworkProtocol';
import { decode, encode, PROTOCOL_VERSION } from '../../src/multiplayer/NetworkProtocol';
import { takeSnapshot } from '../../src/multiplayer/Snapshot';
import { mulberry32 } from '../support/sim';
import { NetSim, type Line } from '../support/NetSim';
import { carryTogether, peer, room, settle, tick, type Peer } from '../support/netrun';

/**
 * Multiplayer on bad connections, in simulated time (tests/support/NetSim.ts). Latencies are ONE WAY.
 * This is a model of a network, not the internet: real sessions still have to be played (docs/DEVICE_TESTING.md).
 */
const finite = (p: Peer) => {
  const t = p.sim.chair.translation();
  return [t.x, t.y, t.z, ...p.sim.players.flatMap((q) => [q.body.translation().x, q.body.translation().y, q.body.translation().z, q.grip])].every(Number.isFinite);
};

describe('bad connections', () => {
  const lines: [string, Line, number][] = [
    ['50 ms', { oneWayMs: 50 }, 230],
    ['100 ms', { oneWayMs: 100 }, 280],
    ['200 ms', { oneWayMs: 200 }, 380],
    ['300 ms', { oneWayMs: 300 }, 480],
    ['50 ms, 1% lost', { oneWayMs: 50, loss: 0.01 }, 260],
    ['50 ms, 5% lost', { oneWayMs: 50, loss: 0.05 }, 280],
    ['50 ms, 10% lost', { oneWayMs: 50, loss: 0.1 }, 300],
    ['50 to 200 ms, jumping about', { oneWayMs: 50, jitterMs: 150 }, 380],
  ];
  it.each(lines)('%s: the guest sees the host’s world, smoothly, a moment later', async (_name, line, worst) => {
    const { report, peers } = await carryTogether(line, 2, 20);
    expect(report.error).toBeLessThan(0.01); // the same chair, to the centimetre, for the same moment
    expect(report.behindMs.worst).toBeLessThan(worst);
    expect(report.freezes).toBe(0);
    expect(report.jump).toBeLessThan(0.05);
    expect(peers.flatMap((p) => p.errors)).toEqual([]);
    expect(peers.map((p) => p.mm.badMessages)).toEqual([0, 0]);
  }, 60_000);

  it('one ordered channel (PeerJS, the relay) with 5% lost: it catches up instead of falling behind', async () => {
    const { report } = await carryTogether({ oneWayMs: 50, loss: 0.05, oneOrderedChannel: true }, 2, 40);
    expect(report.error).toBeLessThan(0.01);
    expect(report.behindMs.median).toBeLessThan(250);
    expect(report.behindMs.worst).toBeLessThan(700);
    expect(report.jump).toBeLessThan(0.5);
  }, 60_000);

  it.each([2, 3, 4])('%i people see the same course, traffic, checkpoints, cookies, grips and Grandma', async (n) => {
    const { peers, net } = await carryTogether({ oneWayMs: 100, jitterMs: 30, loss: 0.02 }, n, 25);
    // stand still until everybody has the last word, then compare worlds
    peers[0]!.sim.pause(true);
    const s = takeSnapshot(peers[0]!.sim);
    for (let i = 0; i < 90; i++) tick(net, peers, () => ({}));
    const host = peers[0]!.sim;
    for (const g of peers.slice(1)) {
      const c = g.sim;
      expect(c.seed).toBe(host.seed);
      expect([...c.chunks.keys()].filter((k) => host.chunks.has(k)).length).toBeGreaterThan(3);
      for (const [k, chunk] of host.chunks) if (c.chunks.has(k)) expect(c.chunks.get(k)!.boxes).toEqual(chunk.boxes);
      expect(c.checkpointIndex).toBe(s.cp);
      expect(c.drops).toBe(s.dr);
      expect(c.cookiesCollected).toBe(s.cc);
      expect(c.grandma.mood).toBe(host.grandma.mood);
      expect(c.players.map((p) => p.handle)).toEqual(host.players.map((p) => p.handle));
      expect(c.players.map((p) => p.color)).toEqual(host.players.map((p) => p.color));
      const where = (sim: typeof host) => sim.movers.map((m) => `${m.def.name} ${m.track.p.x.toFixed(1)} ${m.track.p.z.toFixed(1)}`).sort();
      const seen = new Set(where(c));
      expect(where(host).filter((m) => seen.has(m)).length).toBe(where(host).length);
    }
  }, 60_000);

  it('a drop shows the same reason to everyone', async () => {
    const net = new NetSim({ oneWayMs: 150, jitterMs: 50, loss: 0.05 }, 3);
    const peers = await room(net, 3, { course: 'endless', seed: 7 });
    for (let i = 0; i < 60; i++) tick(net, peers, () => ({}));
    for (let i = 0; i < 1200 && peers[0]!.sim.phase === 'playing'; i++) tick(net, peers, (k) => (k === 0 ? { moveX: 1, sprint: true } : { moveX: -1, sprint: true, moveZ: 1 }));
    expect(peers[0]!.sim.drops).toBe(1);
    for (let i = 0; i < 60; i++) tick(net, peers, () => ({}));
    for (const g of peers.slice(1)) expect(g.sim.lastDrop).toEqual(JSON.parse(JSON.stringify(peers[0]!.sim.lastDrop)));
  }, 60_000);
});

describe('interruptions', () => {
  it('someone whose connection stalls stops walking within half a second, and is back in step afterwards', async () => {
    const net = new NetSim({ oneWayMs: 50 }, 5);
    const peers = await room(net, 2, { course: 'endless', seed: 7 });
    const [host, guest] = peers as [Peer, Peer];
    for (let i = 0; i < 60; i++) tick(net, peers, () => ({ moveZ: -1 }));
    const speed = () => Math.abs(host.sim.players[1]!.input.moveZ);
    expect(speed()).toBe(1);
    net.cut.add(guest.mm.me);
    for (let i = 0; i < 36; i++) tick(net, peers, () => ({ moveZ: -1 }));
    expect(speed()).toBe(0);
    for (let i = 0; i < 84; i++) tick(net, peers, () => ({}));
    expect(guest.mm.stalled).toBe(true); // and is told so
    net.cut.clear();
    for (let i = 0; i < 90; i++) tick(net, peers, () => ({ moveZ: -1 }));
    expect(guest.mm.stalled).toBe(false);
    expect(speed()).toBe(1);
    expect(Math.abs(guest.sim.chairTrack.p.z - host.sim.chair.translation().z)).toBeLessThan(1);
    expect(guest.errors).toEqual([]);
  }, 60_000);

  it('the host leaves: the next in line hosts from the checkpoint, the third follows, a bot fills in', async () => {
    const net = new NetSim({ oneWayMs: 80, jitterMs: 40, loss: 0.03 }, 6);
    const [a, b, c] = (await room(net, 3, { course: 'endless', seed: 7 })) as [Peer, Peer, Peer];
    for (let i = 0; i < 120; i++) tick(net, [a, b, c], () => ({ moveZ: -1 }));
    await a.mm.leave();
    settle(net);
    expect([b.mm.isHost(), c.mm.isHost()]).toEqual([true, false]);
    expect(b.mm.slots.filter((s) => s.kind === 'human').length).toBe(2);
    for (let i = 0; i < 240; i++) tick(net, [b, c], () => ({ moveZ: -1 }));
    expect(b.sim.remote).toBe(false);
    expect(c.sim.seed).toBe(b.sim.seed);
    expect(Math.abs(c.sim.chairTrack.p.z - b.sim.chair.translation().z)).toBeLessThan(1.5);
    expect(c.mm.mySlot).not.toBe(b.mm.mySlot);
    expect([...b.errors, ...c.errors]).toEqual([]);
  }, 60_000);

  it('leaving and coming back with the same code: a bot holds the place, then hands it back', async () => {
    const net = new NetSim({ oneWayMs: 50 }, 8);
    const [host, guest] = (await room(net, 2, { course: 'endless', seed: 7 })) as [Peer, Peer];
    for (let i = 0; i < 60; i++) tick(net, [host, guest], () => ({ moveZ: -1 }));
    for (let round = 0; round < 5; round++) {
      await guest.mm.leave();
      settle(net);
      expect(host.sim.players[1]!.isAI).toBe(true);
      await guest.mm.joinRoom('SIM');
      settle(net);
      for (let i = 0; i < 60; i++) tick(net, [host, guest], () => ({ moveZ: -1 }));
      expect(host.sim.players[1]!.isAI).toBe(false);
      expect(guest.mm.started).toBe(true);
      expect(host.sim.players[1]!.input.moveZ).toBe(-1); // and their keys work again
      expect(Math.abs(guest.sim.chairTrack.p.z - host.sim.chair.translation().z)).toBeLessThan(1.2);
    }
    expect(host.sim.players.length).toBe(2);
  }, 60_000);

  it('quick play makes a room when there is none and joins the open one after that; start needs everyone ready', async () => {
    const net = new NetSim({ oneWayMs: 60, jitterMs: 30, loss: 0.02 }, 13);
    const peers = [await peer(net, 1), await peer(net, 2), await peer(net, 3)] as [Peer, Peer, Peer];
    for (const p of peers) {
      await p.mm.quickPlay();
      settle(net);
    }
    expect(peers.map((p) => p.mm.isHost())).toEqual([true, false, false]);
    expect(peers.map((p) => p.mm.mySlot)).toEqual([0, 1, 2]);
    expect(peers.map((p) => p.mm.slots.length)).toEqual([3, 3, 3]);
    peers[1].mm.startGame(); // only the host may
    peers[0].mm.startGame(); // and not before everyone is ready
    settle(net);
    expect(peers.map((p) => p.mm.started)).toEqual([false, false, false]);
    peers[1].mm.setReady(true);
    peers[2].mm.setReady(true);
    settle(net);
    peers[0].mm.startGame();
    settle(net);
    expect(peers.map((p) => p.mm.started)).toEqual([true, true, true]);
    // everybody goes home: nobody is left hosting or thinking they are in a game
    for (const p of [...peers].reverse()) await p.mm.leave();
    settle(net);
    expect(peers.map((p) => [p.mm.role, p.mm.started, p.sim.remote])).toEqual(peers.map(() => ['none', false, false]));
    expect(net.members).toEqual([]);
  }, 60_000);

  it('leaving closes the connection as well as the room', async () => {
    const net = new NetSim({ oneWayMs: 20 }, 8);
    const [host, guest] = (await room(net, 2)) as [Peer, Peer];
    const closed = vi.spyOn(guest.mm.transport, 'disconnect');
    await guest.mm.leave();
    expect(closed).toHaveBeenCalledTimes(1);
    vi.spyOn(host.mm.transport, 'leaveRoom').mockRejectedValue(new Error('server gone'));
    const hostClosed = vi.spyOn(host.mm.transport, 'disconnect');
    await host.mm.leave().catch(() => {});
    expect(hostClosed).toHaveBeenCalledTimes(1); // even when the server doesn't answer
  }, 60_000);

  it('a fifth player is turned away', async () => {
    const net = new NetSim({ oneWayMs: 20 }, 9);
    await room(net, 4);
    const late = await peer(net, 9);
    await expect(late.mm.joinRoom('SIM')).rejects.toThrow(/full/);
  }, 60_000);

  it('a player with another version of the game is told so, whatever else their hello looks like', async () => {
    const net = new NetSim({ oneWayMs: 20 }, 10);
    const host = await peer(net);
    await host.mm.hostRoom();
    const got: string[] = [];
    const { SimTransport } = await import('../support/NetSim');
    const old = new SimTransport(net);
    old.on((e) => e.type === 'message' && got.push(e.data));
    await old.joinRoom();
    old.sendReliable(JSON.stringify({ t: 'HELLO', v: PROTOCOL_VERSION - 1, extra: [1] }), host.mm.me);
    settle(net);
    expect(got.map((d) => decode(d)?.t)).toContain('REJECT');
    expect(host.mm.slots.length).toBe(1);
  }, 60_000);
});

describe('messages that make no sense', () => {
  it('are ignored: wrong types, wrong lengths, not-numbers, giants', async () => {
    const net = new NetSim({ oneWayMs: 0 }, 11);
    const [host] = (await room(net, 2)) as [Peer];
    const good = takeSnapshot(host.sim);
    expect(decode(encode({ t: 'SNAP', s: good }))).not.toBeNull();
    const snap = (change: (s: Record<string, unknown>) => void) => {
      const s = JSON.parse(JSON.stringify(good)) as Record<string, unknown>;
      change(s);
      return JSON.stringify({ t: 'SNAP', s });
    };
    const bad = [
      '', 'null', '7', '[]', '{}', '{"t":"NOPE"}', '{"t":"SNAP"}', '{"t":"SNAP","s":null}', '{"t":"INPUT","seq":1,"mx":null,"mz":0,"b":0}', '{"t":"INPUT","seq":1,"mx":1e300,"mz":0,"b":0}',
      '{"t":"INPUT","seq":1,"mx":"1","mz":0,"b":0}', '{"t":"INPUT","mx":0,"mz":0,"b":0}', '{"t":"WELCOME","v":3,"slot":9}', '{"t":"WELCOME","v":3,"slot":-1}', '{"t":"LOBBY","slots":null,"teamSize":2,"difficulty":"normal"}',
      '{"t":"LOBBY","slots":[],"teamSize":2,"difficulty":"normal"}', '{"t":"START","slots":[{"kind":"wizard"}],"difficulty":"normal"}', '{"t":"EVT","name":"runOver","p":{}}', '{"t":"EVT","name":"dialogue","p":{"text":5}}',
      '{"t":"EVT","name":"won","p":null}', '{"t":"TOAST"}', `{"t":"TOAST","text":"${'x'.repeat(50_000)}"}`,
      snap((s) => (s.c = [1, 2])), snap((s) => ((s.c as unknown[])[0] = null)), snap((s) => (s.p = [])), snap((s) => ((s.p as unknown[][])[0]![7] = 44)), snap((s) => (s.ph = 'dancing')), snap((s) => delete s.g), snap((s) => (s.gb = [1])), snap((s) => (s.sd = 1.5)),
    ];
    expect(bad.filter((d) => decode(d) !== null)).toEqual([]);
  }, 60_000);

  it('20,000 damaged messages in both directions neither stop the game nor bend it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const net = new NetSim({ oneWayMs: 10 }, 12);
    const peers = await room(net, 3, { course: 'endless', seed: 7 });
    const [host, guest] = peers as [Peer, Peer];
    const rnd = mulberry32(99);
    const deliver = (to: Peer, from: Peer, data: string) => (to.mm as unknown as { onTransport: (e: unknown) => void }).onTransport({ type: 'message', peer: from.mm.me, reliable: true, data });
    const junk = () => [null, NaN, -1, 1e308, '', 'x', [], {}, true, [[[]]], undefined][Math.floor(rnd() * 11)];
    const spoil = (v: unknown, depth = 0): unknown => {
      if (rnd() < 0.12 && depth > 0) return junk();
      if (Array.isArray(v)) return v.map((x) => spoil(x, depth + 1)).slice(0, rnd() < 0.1 ? 1 : undefined);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(() => rnd() > 0.04).map(([k, x]) => [k, spoil(x, depth + 1)]));
      return v;
    };
    let snap: Snapshot = takeSnapshot(host.sim);
    for (let i = 0; i < 10_000; i++) {
      if (i % 40 === 0) {
        tick(net, peers, () => ({ moveZ: -1 }));
        snap = takeSnapshot(host.sim);
      }
      const toGuest = [{ t: 'SNAP', s: { ...snap, rt: snap.rt + rnd() } }, { t: 'EVT', name: 'dialogue', p: { text: 'hello', key: 'x' } }, { t: 'LOBBY', slots: host.mm.slots, teamSize: 3, started: true, difficulty: 'normal' }, { t: 'EVT', name: 'grab', p: { playerId: 1 } }][i % 4];
      const toHost = [{ t: 'INPUT', seq: i, mx: 0.5, mz: -1, b: 3 }, { t: 'HELLO', v: 3, name: 'n' }, { t: 'READY', ready: true }, { t: 'ACT', act: 'x' }][i % 4];
      deliver(guest, host, i % 9 ? JSON.stringify(spoil(toGuest)) : JSON.stringify(toGuest).slice(0, Math.floor(rnd() * 200)));
      deliver(host, guest, JSON.stringify(spoil(toHost)));
    }
    for (let i = 0; i < 180; i++) tick(net, peers, () => ({}));
    expect(peers.every(finite)).toBe(true);
    expect(host.mm.badMessages + guest.mm.badMessages).toBeGreaterThan(5_000);
    expect(host.sim.players.length).toBe(3);
    // the only thing anybody is told: a hello with a spoiled version number is, rightly, another version
    expect(new Set(peers.flatMap((p) => p.errors).filter((e) => !/different game version/i.test(e)))).toEqual(new Set());
    warn.mockRestore();
  }, 120_000);
});
