import { describe, expect, it } from 'vitest';
import { MatchManager } from '../../src/multiplayer/MatchManager';
import { PROTOCOL_VERSION } from '../../src/multiplayer/NetworkProtocol';
import { snapshotBytes, takeSnapshot } from '../../src/multiplayer/Snapshot';
import { Simulation } from '../../src/sim/Simulation';
import { moverPose } from '../../src/maps/Movers';
import { cannonState, hammerAngle } from '../../src/maps/Machines';
import { chunkStart, generateChunk, type TemplateKind } from '../../src/maps/Endless';
import { emptyInput, type PlayerInput } from '../../src/core/types';
import { MemoryHub, MemoryTransport } from '../support/MemoryTransport';
import { mulberry32 } from '../support/sim';
import { AT, facing, moveTeam } from '../support/machines';
import { startAt } from '../support/walkers';

/** Machines online: nothing about them is sent, so everybody has to work out the same thing from the seed and the clock. */
const quiet = { onLobby: () => {}, onStart: () => {}, onToast: () => {}, onError: () => {} };

async function match(players: number, kinds: TemplateKind[]) {
  const hub = new MemoryHub();
  const peers: { sim: Simulation; mm: MatchManager }[] = [];
  let code = '';
  const sent: Record<string, number> = {};
  for (let i = 0; i < players; i++) {
    const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', rng: mulberry32(i + 1) });
    sim.chunkSource = (s, n) => generateChunk(s, n, n === AT ? kinds : []);
    const mm = new MatchManager(sim, new MemoryTransport(hub), quiet);
    if (i === 0) code = await mm.hostRoom();
    else await mm.joinRoom(code);
    peers.push({ sim, mm });
    hub.flush();
  }
  const host = peers[0]!;
  host.mm.setDifficulty('hard');
  if (players > 1) host.mm.setTeamSize(players);
  hub.flush();
  peers.slice(1).forEach((p) => p.mm.setReady(true));
  hub.flush();
  host.mm.startGame();
  hub.flush();
  const T = host.mm.transport as MemoryTransport; // count what the host really sends
  for (const k of ['sendReliable', 'sendUnreliable'] as const) {
    const f = T[k];
    T[k] = function (this: unknown, data: string, to?: string) {
      const m = JSON.parse(data) as { t: string; name?: string };
      const key = m.t === 'EVT' ? `EVT ${m.name}` : m.t;
      sent[key] = (sent[key] ?? 0) + 1;
      return f.call(this, data, to);
    } as typeof f;
  }
  const frame = (input: (i: number) => Partial<PlayerInput>) => {
    peers.forEach((p, i) => {
      const inp = { ...emptyInput(), ...input(i) };
      if (p.mm.isHost()) {
        p.sim.step(p.mm.buildInputs(inp));
        p.mm.afterStep();
      } else p.mm.sendInput(inp);
    });
    hub.flush();
    // like main.ts: how far between its two snapshots each guest draws
    return peers.map((p) => (p.mm.isHost() ? 1 : p.mm.updateClient(1 / 60)));
  };
  return { hub, peers, host, frame, sent };
}

describe('machines online', () => {
  it.each([2, 3, 4])('%i players see every hammer, belt and jet at the same moment of the same clock', async (players) => {
    const { peers, host, frame } = await match(players, ['jetAlternate']);
    startAt(host.sim, AT);
    let worst = 0;
    const shown: number[] = [];
    for (let f = 0; f < 60 * 8; f++) {
      const alpha = frame(() => ({}));
      if (f < 60) continue;
      for (const [i, p] of peers.entries()) {
        if (i === 0) continue;
        // the moment the guest's picture shows: always forwards, never in jumps, or a hammer would shake
        const now = p.sim.prevMoverTime + (p.sim.moverTime - p.sim.prevMoverTime) * alpha[i]!;
        if (shown[i] !== undefined) {
          expect(now - shown[i]!).toBeGreaterThan(0);
          expect(now - shown[i]!).toBeLessThan(3 / 60);
        }
        shown[i] = now;
        expect(p.sim.machines).toEqual(host.sim.machines); // built from the seed, on each computer
        expect(p.sim.machineScale).toBe(host.sim.machineScale);
        worst = Math.max(worst, host.sim.moverTime - p.sim.moverTime);
        // what is drawn lies between the two snapshots, like everybody's position
        expect(p.sim.prevMoverTime).toBeLessThanOrEqual(p.sim.moverTime);
      }
    }
    expect(peers.length).toBe(players);
    expect(worst).toBeLessThan(0.25); // only the interpolation delay every player has anyway
  }, 60_000);

  it('host and guests agree about every pose at a given clock time', async () => {
    const { peers, host } = await match(2, ['hammerPair']);
    startAt(host.sim, AT);
    peers[1]!.sim.setCourse('endless', host.sim.seed);
    peers[1]!.sim.streamCourse(chunkStart(AT) - 3);
    host.sim.machines.hammers.forEach((h, i) => {
      for (const t of [0, 12.34, 500]) expect(hammerAngle(peers[1]!.sim.machines.hammers[i]!, t, 1)).toBe(hammerAngle(h, t, 1));
    });
  }, 30_000);

  it('add no message of their own: snapshots stay the same size, and only hits are events', async () => {
    const { host, frame, sent } = await match(2, ['jet']);
    startAt(host.sim, AT);
    const before = { ...sent };
    for (let f = 0; f < 60 * 20; f++) frame(() => ({ moveZ: 0 }));
    expect(sent.SNAP).toBeGreaterThan(300);
    const during = Object.keys(sent).filter((k) => sent[k] !== before[k]);
    for (const k of during) expect(['SNAP', 'LOBBY', 'EVT dialogue', 'EVT grab', 'EVT release', 'EVT emergency', 'EVT caught', 'EVT impact', 'EVT bonk', 'EVT walloped', 'EVT soaked', 'EVT knockback', 'EVT nearMiss', 'EVT wig', 'EVT surprise', 'EVT restart', 'EVT checkpoint', 'EVT cookie', 'EVT milestone']).toContain(k);
    const plain = await facing([], {});
    const busy = await facing(['jetBursts'], {});
    for (const s of [plain, busy]) for (let i = 0; i < 60; i++) s.step([emptyInput()]);
    expect(Object.keys(takeSnapshot(busy)).sort()).toEqual(Object.keys(takeSnapshot(plain)).sort());
    expect(Math.abs(snapshotBytes(takeSnapshot(busy)) - snapshotBytes(takeSnapshot(plain)))).toBeLessThan(40);
  }, 60_000);

  it('only the host works out hits: a guest’s copy never pushes anybody', async () => {
    const { peers, host, frame } = await match(2, ['hammer']);
    startAt(host.sim, AT);
    let forces = 0;
    const guest = peers[1]!.sim;
    const f = guest.machineForces.apply.bind(guest.machineForces);
    guest.machineForces.apply = (dt) => (forces++, f(dt));
    const seen: string[] = [];
    for (const e of ['knockback', 'bonk', 'nearMiss'] as const) guest.events.on(e, () => seen.push(e));
    const real: string[] = [];
    for (const e of ['knockback', 'bonk', 'nearMiss'] as const) host.sim.events.on(e, () => real.push(e));
    for (let i = 0; i < 60 * 15; i++) frame(() => ({ moveZ: host.sim.chair.translation().z > host.sim.machines.hammers[0]!.z + 1 ? -1 : 0 }));
    expect(forces).toBe(0);
    expect(real.length).toBeGreaterThan(0);
    expect(seen).toEqual(real); // and hears about each one
  }, 60_000);

  it('guests see who stumbles and who gets wet', async () => {
    const { peers, host, frame } = await match(2, ['jet']);
    startAt(host.sim, AT);
    const c = host.sim.machines.cannons[0]!;
    moveTeam(host.sim, 0, c.z - 1.57);
    const guest = peers[1]!.sim;
    const wet = { host: [] as number[], guest: [] as number[] };
    host.sim.events.on('soaked', (e) => wet.host.push(e.playerId));
    guest.events.on('soaked', (e) => wet.guest.push(e.playerId));
    let tripped = 0;
    let mistaken = 0;
    for (let i = 0; i < 60 * 8; i++) {
      frame(() => ({}));
      if (guest.players.some((p) => p.stumble > 0)) tripped++;
      if (guest.players.some((p) => p.stun > 0)) mistaken++; // stumbling is not lying on the floor
    }
    expect(wet.host.length).toBeGreaterThan(0);
    expect(wet.guest).toEqual(wet.host);
    expect(tripped).toBeGreaterThan(5);
    expect(mistaken).toBe(0);
  }, 60_000);

  it.each([2, 4])('%i players: the toy balls are in the same place for everybody at the same clock, and a hit is seen by all', async (players) => {
    const { peers, host, frame } = await match(players, ['balls']);
    startAt(host.sim, AT);
    for (let f = 0; f < 60; f++) frame(() => ({}));
    moveTeam(host.sim, 0, host.sim.toyZones[0]!.lanes[0]!);
    const seen = peers.map(() => [] as string[]);
    peers.forEach((p, i) => p.sim.events.on('toy', ({ name, power }) => seen[i]!.push(`${name} ${power.toFixed(2)}`)));
    for (let f = 0; f < 60 * 6; f++) frame(() => ({}));
    expect(seen[0]!.length).toBeGreaterThan(0);
    for (const [i, p] of peers.entries()) {
      expect(seen[i]).toEqual(seen[0]);
      expect(p.sim.toyPace).toEqual(host.sim.toyPace);
      expect(p.sim.toyPace.ball).not.toBe(1); // it is Hard, and the balls have their own pace there
      expect(p.sim.toyZones).toEqual(host.sim.toyZones);
      for (const m of p.sim.movers) {
        const h = host.sim.mover(m.def.name)!;
        expect(moverPose(m.def, 321, p.sim.paceOf(m.def))).toEqual(moverPose(h.def, 321, host.sim.paceOf(h.def)));
        // and what this guest draws is where the host has it at that clock, not just what the formula says
        const there = moverPose(h.def, p.sim.moverTime, host.sim.paceOf(h.def)).p;
        expect(Math.hypot(m.track.p.x - there.x, m.track.p.z - there.z)).toBeLessThan(i === 0 ? 0.3 : 0.001);
      }
    }
  }, 60_000);

  it('an older game is told to update instead of building a different route from the same seed', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(6); // 6: the toys have a pace for each difficulty
  });

  it('a new host after a disconnection carries on with the same machines at the same moment', async () => {
    const { peers, host, frame } = await match(2, ['jet']);
    startAt(host.sim, AT);
    for (let i = 0; i < 120; i++) frame(() => ({}));
    const guest = peers[1]!;
    const c = guest.sim.machines.cannons[0]!;
    const before = guest.sim.moverTime;
    await host.mm.leave();
    peers.shift();
    for (let i = 0; i < 90 && !guest.mm.isHost(); i++) frame(() => ({}));
    expect(guest.mm.isHost()).toBe(true);
    for (let i = 0; i < 30; i++) frame(() => ({}));
    expect(guest.sim.machines.cannons[0]).toEqual(c);
    expect(guest.sim.moverTime).toBeGreaterThan(before);
    expect(guest.sim.moverTime - before).toBeLessThan(3);
    expect(cannonState(c, guest.sim.moverTime, guest.sim.machineScale)).toBeTruthy();
  }, 60_000);
});
