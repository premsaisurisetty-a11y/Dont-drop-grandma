import { describe, it, expect, vi } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { MatchManager } from '../../src/multiplayer/MatchManager';
import { takeSnapshot, applySnapshots, snapshotBytes } from '../../src/multiplayer/Snapshot';
import { emptyInput, type PlayerInput } from '../../src/core/types';
import { MemoryHub, MemoryTransport } from '../support/MemoryTransport';
import { NetSim } from '../support/NetSim';
import { room, TICK_MS, type Peer } from '../support/netrun';

const noop = { onLobby: () => {}, onStart: () => {}, onToast: () => {}, onError: () => {} };

async function makePeer(hub: MemoryHub) {
  const sim = await Simulation.create({ aiTeammates: 1, rng: () => 0.42 });
  const toasts: string[] = [];
  const mm = new MatchManager(sim, new MemoryTransport(hub), { ...noop, onToast: (t) => toasts.push(t) });
  return { sim, mm, toasts };
}

/** One frame of the networked game loop for every peer (host steps; clients send + mirror). */
function frame(hub: MemoryHub, peers: { sim: Simulation; mm: MatchManager }[], input: (i: number) => Partial<PlayerInput>) {
  peers.forEach((p, i) => {
    const inp = { ...emptyInput(), ...input(i) };
    if (p.mm.isHost()) {
      p.sim.step(p.mm.buildInputs(inp));
      p.mm.afterStep();
    } else p.mm.sendInput(inp);
  });
  hub.flush();
  for (const p of peers) if (!p.mm.isHost()) p.mm.updateClient(1 / 60);
}

describe('multiplayer (host-authoritative over an in-memory transport)', () => {
  it('snapshots round-trip host state onto a client sim', async () => {
    const host = await Simulation.create({ aiTeammates: 1 });
    const client = await Simulation.create({ aiTeammates: 1 });
    host.start();
    for (let i = 0; i < 120; i++) host.step([{ ...emptyInput(), grip: i === 0, moveZ: i > 60 ? -1 : 0 }]);
    const s = takeSnapshot(host);
    client.remote = true;
    applySnapshots(client, s, s);
    const hc = host.chair.translation();
    expect(client.chairTrack.p.z).toBeCloseTo(hc.z, 2);
    expect(client.players[1]!.handle).toBe(host.players[1]!.handle);
    expect(client.phase).toBe('playing');
    console.log('snapshot size (JSON):', snapshotBytes(s), 'bytes →', ((snapshotBytes(s) * 20) / 1024).toFixed(1), 'KB/s per client at 20 Hz');
    expect(snapshotBytes(s)).toBeLessThan(1500);
  });

  it('two players: lobby → ready → start → both carry, client sees the same world', async () => {
    const hub = new MemoryHub();
    const A = await makePeer(hub);
    const B = await makePeer(hub);
    const code = await A.mm.hostRoom();
    await B.mm.joinRoom(code);
    A.mm.setDifficulty('hard');
    hub.flush();
    expect(A.mm.slots.length).toBe(2);
    expect(B.mm.mySlot).toBe(1);
    expect(B.sim.difficulty).toBe('hard');
    A.mm.startGame(); // B not ready yet
    expect(A.mm.started).toBe(false);
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    expect(B.mm.started).toBe(true);
    expect(B.sim.trafficScale).toBe(A.sim.trafficScale);
    expect(B.sim.remote).toBe(true);
    expect(A.sim.players.length).toBe(2);
    expect(A.sim.players.every((p) => !p.isAI)).toBe(true); // two humans, no bots (team size 2)
    // both already carrying after start; walk forward together for 3 s
    for (let f = 0; f < 180; f++) frame(hub, [A, B], () => ({ moveZ: -1 }));
    const hz = A.sim.chair.translation().z;
    expect(hz).toBeLessThan(-4);
    expect(A.sim.carriers().length).toBe(2);
    expect(Math.abs(B.sim.chairTrack.p.z - hz)).toBeLessThan(1.2); // client lags by the interpolation delay only
    expect(B.sim.human.id).toBe(1);
    expect(A.sim.grandma.fallen).toBe(false);
  });

  it('a client grabbing/releasing over the network works', async () => {
    const hub = new MemoryHub();
    const A = await makePeer(hub);
    const B = await makePeer(hub);
    await B.mm.joinRoom(await A.mm.hostRoom());
    hub.flush();
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    frame(hub, [A, B], (i) => ({ grip: i === 1 })); // B lets go (arrives at the host next frame)
    frame(hub, [A, B], () => ({}));
    expect(A.sim.players[1]!.handle).toBeNull();
    for (let f = 0; f < 30; f++) frame(hub, [A, B], () => ({}));
    frame(hub, [A, B], (i) => ({ grip: i === 1 })); // B grabs again
    frame(hub, [A, B], () => ({}));
    expect(A.sim.players[1]!.handle).not.toBeNull();
    for (let f = 0; f < 10; f++) frame(hub, [A, B], () => ({}));
    expect(B.sim.players[1]!.handle).not.toBeNull(); // and the client sees it
  });

  it('introduces the client when the host data channel opens after joining the lobby', async () => {
    const hub = new MemoryHub();
    const host = await makePeer(hub);
    const guest = await makePeer(hub);
    const transport = guest.mm.transport;
    const subscribe = vi.spyOn(transport, 'on');
    const send = vi.spyOn(transport, 'sendReliable').mockImplementation(() => {});

    await guest.mm.joinRoom(await host.mm.hostRoom());
    hub.flush();
    expect(host.mm.humans).toBe(1);

    send.mockRestore();
    subscribe.mock.calls[0]![0]({ type: 'peerJoin', peer: host.mm.me });
    subscribe.mockRestore();
    hub.flush();
    expect(host.mm.humans).toBe(2);
    expect(guest.mm.mySlot).toBe(1);
  });

  it('a player who leaves mid-game is replaced by a bot', async () => {
    const hub = new MemoryHub();
    const A = await makePeer(hub);
    const B = await makePeer(hub);
    await B.mm.joinRoom(await A.mm.hostRoom());
    hub.flush();
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    for (let f = 0; f < 60; f++) frame(hub, [A, B], () => ({ moveZ: -1 }));
    await B.mm.leave();
    hub.flush();
    expect(A.mm.slots[1]!.kind).toBe('ai');
    expect(A.sim.players[1]!.isAI).toBe(true);
    expect(A.toasts.some((t) => t.includes('takes over'))).toBe(true);
    for (let f = 0; f < 120; f++) frame(hub, [A], () => ({ moveZ: -1 }));
    expect(A.sim.grandma.fallen).toBe(false);
  });

  it('host leaves mid-game → the client becomes host and continues from the checkpoint', async () => {
    const hub = new MemoryHub();
    const A = await makePeer(hub);
    const B = await makePeer(hub);
    await B.mm.joinRoom(await A.mm.hostRoom());
    hub.flush();
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    for (let f = 0; f < 60; f++) frame(hub, [A, B], () => ({ moveZ: -1 }));
    await A.mm.leave();
    hub.flush();
    expect(B.mm.isHost()).toBe(true);
    expect(B.sim.remote).toBe(false);
    expect(B.sim.players[0]!.isAI).toBe(true); // old host's slot is now a bot
    expect(B.sim.phase).toBe('playing');
    const z0 = B.sim.chair.translation().z;
    for (let f = 0; f < 120; f++) frame(hub, [B], () => ({ moveZ: -1 }));
    expect(B.sim.chair.translation().z).toBeLessThan(z0 - 2);
  });

  it('drop-in: a player joining mid-game takes a bot slot', async () => {
    const hub = new MemoryHub();
    const A = await makePeer(hub);
    const code = await A.mm.hostRoom();
    A.mm.setTeamSize(3);
    const B = await makePeer(hub);
    await B.mm.joinRoom(code);
    hub.flush();
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    expect(A.sim.players.map((p) => p.isAI)).toEqual([false, false, true]);
    const C = await makePeer(hub);
    await C.mm.joinRoom(code);
    hub.flush();
    expect(C.mm.started).toBe(true);
    expect(C.mm.mySlot).toBe(2);
    expect(A.sim.players[2]!.isAI).toBe(false);
  });

  it('survives 20% packet loss on the unreliable channel', async () => {
    const hub = new MemoryHub();
    hub.dropUnreliable = 0.2;
    const A = await makePeer(hub);
    const B = await makePeer(hub);
    await B.mm.joinRoom(await A.mm.hostRoom());
    hub.flush();
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    for (let f = 0; f < 180; f++) frame(hub, [A, B], () => ({ moveZ: -1 }));
    expect(A.sim.chair.translation().z).toBeLessThan(-4);
    expect(A.sim.grandma.fallen).toBe(false);
    expect(Math.abs(B.sim.chairTrack.p.z - A.sim.chair.translation().z)).toBeLessThan(1.5);
  });

  it('endless co-op: the client generates the same chunks from the host seed', async () => {
    const hub = new MemoryHub();
    const A = await makePeer(hub);
    const B = await makePeer(hub);
    const code = await A.mm.hostRoom();
    A.mm.setCourse('endless');
    await B.mm.joinRoom(code);
    hub.flush();
    expect(B.sim.course).toBe('endless');
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    for (let f = 0; f < 30 * 60; f++) frame(hub, [A, B], () => ({ moveZ: -1, stabilise: true }));
    expect(B.sim.seed).toBe(A.sim.seed);
    expect(A.sim.distance).toBeGreaterThan(24);
    const keys = (sim: Simulation) => [...sim.chunks.keys()].sort((x, y) => x - y).join(',');
    // the client renders slightly in the past, so allow its window to lag by one chunk
    const ka = [...A.sim.chunks.keys()];
    const kb = [...B.sim.chunks.keys()];
    expect(kb.filter((k) => ka.includes(k)).length).toBeGreaterThanOrEqual(Math.min(ka.length, kb.length) - 1);
    const first = Math.max(Math.min(...ka), Math.min(...kb));
    expect(JSON.stringify(B.sim.chunks.get(first)!.templates)).toBe(JSON.stringify(A.sim.chunks.get(first)!.templates));
    expect(B.sim.movers.length).toBeGreaterThan(0);
    expect(Math.abs(B.sim.distance - A.sim.distance)).toBeLessThan(3);
    void keys;
  }, 60_000);
});

describe('new gameplay feedback reaches every player', () => {
  async function pair() {
    const hub = new MemoryHub();
    const A = await makePeer(hub);
    const B = await makePeer(hub);
    await B.mm.joinRoom(await A.mm.hostRoom());
    hub.flush();
    B.mm.setReady(true);
    hub.flush();
    A.mm.startGame();
    hub.flush();
    return { hub, A, B };
  }

  it('the client is told the same drop cause as the host, by event and by snapshot', async () => {
    const { hub, A, B } = await pair();
    for (let f = 0; f < 60; f++) frame(hub, [A, B], () => ({}));
    const seen: unknown[] = [];
    B.sim.events.on('failed', ({ drop }) => seen.push(drop));
    A.sim.players[1]!.grip = -1; // the guest's hand slips
    frame(hub, [A, B], () => ({}));
    A.sim.chair.applyTorqueImpulse({ x: 0, y: 0, z: 800 }, true);
    for (let f = 0; f < 240 && A.sim.phase !== 'failed'; f++) frame(hub, [A, B], () => ({}));
    for (let f = 0; f < 6; f++) frame(hub, [A, B], () => ({}));
    expect(A.sim.lastDrop).toMatchObject({ cause: 'lostGrip', playerId: 1 });
    expect(seen).toEqual([A.sim.lastDrop]);
    expect(B.sim.lastDrop).toEqual(A.sim.lastDrop);
    const late = await Simulation.create({ aiTeammates: 1 }); // someone who joined after she fell
    late.remote = true;
    const s = takeSnapshot(A.sim);
    applySnapshots(late, s, s);
    expect(late.lastDrop).toEqual(A.sim.lastDrop);
  });

  it('surprises carry their warning, side and time left; milestones and near misses are relayed', async () => {
    const { hub, A, B } = await pair();
    A.sim.surprises.current = { kind: 'shift', phase: 'warn', timer: 0.8, dir: -1 };
    for (let f = 0; f < 14; f++) frame(hub, [A, B], () => ({}));
    expect(B.sim.surprises.current).toMatchObject({ kind: 'shift', phase: 'warn', dir: -1 });
    const got: string[] = [];
    B.sim.events.on('milestone', ({ distance }) => got.push(`m${distance}`));
    B.sim.events.on('nearMiss', ({ what }) => got.push(what));
    A.sim.events.emit('milestone', { distance: 250 });
    A.sim.events.emit('nearMiss', { what: 'lorry' });
    hub.flush();
    expect(got).toEqual(['m250', 'lorry']);
  });

  it('online games never run the tutorial or its hand-made chunks', async () => {
    const { A, B } = await pair();
    expect(A.sim.tutorial).toBeNull();
    B.sim.beginTutorial(); // a mirroring client must ignore it
    expect(B.sim.tutorial).toBeNull();
  });
});

describe('a guest whose connection stops for a moment', () => {
  it.each([1, 2, 3, 4, 6, 9])('never sees the world run backwards, drawing every %i ticks', async (every) => {
    const net = new NetSim({ oneWayMs: 60, jitterMs: 40, loss: 0.05 }, 3);
    const [host, guest] = (await room(net, 2, { course: 'endless', seed: 5 })) as [Peer, Peer];
    let last = -1;
    const back: number[] = [];
    for (let i = 0; i < 60 * 15; i++) {
      host.sim.step(host.mm.buildInputs({ ...emptyInput(), grip: i === 5, moveZ: i > 60 ? -1 : 0 }));
      if (i % 180 > 36) host.mm.afterStep(); // 0.6 s of silence every 3 s
      net.advance(TICK_MS);
      if (i % every) continue;
      guest.mm.updateClient(every / 60);
      if (guest.sim.moverTime < last - 1e-6) back.push(+(last - guest.sim.moverTime).toFixed(3));
      last = guest.sim.moverTime;
    }
    expect(back).toEqual([]);
    expect(host.sim.moverTime - last).toBeLessThan(0.5); // and it hasn't fallen behind
  });
});
