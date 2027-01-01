import { describe, expect, it } from 'vitest';
import { MatchManager } from '../../src/multiplayer/MatchManager';
import { PROTOCOL_VERSION } from '../../src/multiplayer/NetworkProtocol';
import { snapshotBytes, takeSnapshot } from '../../src/multiplayer/Snapshot';
import { Simulation } from '../../src/sim/Simulation';
import { chunkStart, generateChunk } from '../../src/maps/Endless';
import { FERRY, PLATFORM_KINDS, platformPose, type FerryDef, type PlatformKind } from '../../src/maps/Platforms';
import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput, type GameEvents, type PlayerInput } from '../../src/core/types';
import { MemoryHub, MemoryTransport } from '../support/MemoryTransport';
import { mulberry32 } from '../support/sim';
import { AT, END, facing } from '../support/machines';
import { startAt } from '../support/walkers';

/**
 * Platforms online. What they do depends on who stands on them, so only the host works it out and everybody else gets it with
 * the snapshots. A simulated network in this process: it shows that the logic holds, not how a real connection feels.
 */
const quiet = { onLobby: () => {}, onStart: () => {}, onToast: () => {}, onError: () => {} };
interface Peer { sim: Simulation; mm: MatchManager }

async function match(players: number, kinds: PlatformKind[], o: { bots?: number; lagTicks?: number; loss?: number } = {}) {
  const hub = new MemoryHub();
  const peers: Peer[] = [];
  let code = '';
  const source = (s: number, n: number) => generateChunk(s, n, n >= AT && n < AT + kinds.length ? [kinds[n - AT]!] : []);
  const add = async () => {
    const i = peers.length;
    const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', rng: mulberry32(i + 1) });
    sim.chunkSource = source;
    const mm = new MatchManager(sim, new MemoryTransport(hub), quiet);
    if (i === 0) code = await mm.hostRoom();
    else await mm.joinRoom(code);
    peers.push({ sim, mm });
    hub.flush();
    return peers[i]!;
  };
  for (let i = 0; i < players; i++) await add();
  const host = peers[0]!;
  host.mm.setTeamSize(players + (o.bots ?? 0));
  hub.flush();
  peers.slice(1).forEach((p) => p.mm.setReady(true));
  hub.flush();
  host.mm.startGame();
  hub.flush();
  startAt(host.sim, AT);
  const pilot = new Autopilot(host.sim);
  const queue: (() => void)[][] = [];
  const rng = mulberry32(5);
  let lost = 0;
  if (o.lagTicks || o.loss) {
    // snapshots and inputs arrive late, and some not at all; the reliable channel only arrives late
    const T0 = host.mm.transport as MemoryTransport;
    for (const p of peers) {
      const T = p.mm.transport as MemoryTransport;
      const real = T.sendUnreliable.bind(T);
      T.sendUnreliable = ((data: string, to?: string) => {
        if (rng() < (o.loss ?? 0)) return void lost++;
        (queue[(o.lagTicks ?? 0) + Math.floor(rng() * 3)] ??= []).push(() => real(data, to));
      }) as typeof T.sendUnreliable;
    }
    void T0;
  }
  /** Every human walks with the host's scripted player; guests send what they press. */
  const frame = (input: PlayerInput | null = null) => {
    const inp = input ?? pilot.input();
    for (const p of peers) {
      if (p.mm.isHost()) {
        p.sim.step(p.mm.buildInputs(p === host ? inp : { ...inp, grip: false }));
        p.mm.afterStep();
      } else p.mm.sendInput({ ...inp, grip: false });
    }
    for (const f of queue.shift() ?? []) f();
    hub.flush();
    return peers.map((p) => (p.mm.isHost() ? 1 : p.mm.updateClient(1 / 60)));
  };
  return { hub, peers, host, frame, add, lost: () => lost };
}

const across = (sim: Simulation) => sim.chair.translation().z < END;

describe('platforms online', () => {
  it('older games are told to update: the same seed builds another route now', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(7); // 7: platforms in the route and in the snapshot
  });

  it.each([[2, 0], [3, 0], [4, 0], [2, 2]])('%i players and %i bots get over a seesaw, a trampoline and a bridge; guests see what the host does', async (players, bots) => {
    for (const kind of ['seesaw', 'trampAngled', 'bridgeSide'] as const) {
      const { peers, host, frame } = await match(players, [kind], { bots });
      const heard = peers.map(() => [] as string[]);
      peers.forEach((p, i) => p.sim.events.on('platform', (e: GameEvents['platform']) => heard[i]!.push(e.what)));
      const past: { rt: number; a: number }[] = [];
      let compared = 0;
      let flew = 0;
      for (let i = 0; i < 60 * 40 && !across(host.sim); i++) {
        frame();
        const h = host.sim.platforms.list.find((r) => r.chunk === AT)!;
        past.push({ rt: host.sim.realTime, a: h.state.a });
        for (const g of peers.slice(1)) {
          const r = g.sim.platforms.list.find((x) => x.id === h.id);
          if (!r || i < 60) continue;
          // a guest draws the past: its platform has to be exactly where the host's was at one of the last moments
          const near = past.slice(-40).reduce((m, q) => Math.min(m, Math.abs(q.a - r.state.a)), Infinity);
          expect(near, kind).toBeLessThan(0.0002);
          expect(r.track.p.x).toBeCloseTo(platformPose(r.def, r.state.a).p.x, 6);
          if (r.gates) expect(r.gates.near[0]!.isEnabled()).toBe(r.state.phase !== FERRY.boarding);
          if (g.sim.platforms.airborne) flew++;
          expect(g.sim.platforms.flight).toBeNull(); // it never works anything out itself
          compared++;
        }
      }
      for (let i = 0; i < 40; i++) frame();
      expect(across(host.sim), `${kind}, ${players} players`).toBe(true);
      expect(host.sim.drops).toBe(0);
      expect(compared).toBeGreaterThan(200);
      if (kind === 'trampAngled') expect(flew).toBeGreaterThan(20);
      for (const h of heard) expect(h).toEqual(heard[0]);
      expect(heard[0]!.length).toBeGreaterThan(0);
    }
  }, 120_000);

  it.each(PLATFORM_KINDS)('%s: works with 100 ms of delay and 5 %% of the messages lost', async (kind) => {
    const { peers, host, frame, lost } = await match(2, [kind], { lagTicks: 6, loss: 0.05 });
    for (let i = 0; i < 60 * 45 && !across(host.sim); i++) frame();
    expect(across(host.sim)).toBe(true);
    expect(host.sim.drops).toBe(0);
    expect(lost()).toBeGreaterThan(10);
    for (let i = 0; i < 30; i++) frame();
    const g = peers[1]!.sim;
    expect(Math.abs(g.chairTrack.p.z - host.sim.chair.translation().z)).toBeLessThan(2);
  }, 60_000);

  it('somebody who joins in the middle of a ride gets the bridge where it is, with themselves on it', async () => {
    const { peers, host, frame, add } = await match(1, ['bridgeTwo'], { bots: 1 });
    const r = host.sim.platforms.list.find((x) => x.chunk === AT)!;
    for (let i = 0; i < 60 * 30 && !(r.state.phase === FERRY.riding && r.state.a > 0.5); i++) frame();
    expect(r.state.phase).toBe(FERRY.riding);
    await add();
    for (let i = 0; i < 20; i++) frame();
    const g = peers[1]!;
    expect(g.mm.started).toBe(true);
    const gr = g.sim.platforms.list.find((x) => x.id === r.id)!;
    expect(gr.state.phase).toBe(FERRY.riding);
    expect(Math.abs(gr.state.a - r.state.a)).toBeLessThan(0.25);
    const me = g.sim.human.track.p;
    expect(Math.abs(me.x - gr.track.p.x)).toBeLessThan((r.def as FerryDef).hx);
    for (let i = 0; i < 60 * 25 && !across(host.sim); i++) frame();
    expect(across(host.sim)).toBe(true);
    expect(host.sim.drops).toBe(0);
  }, 60_000);

  it.each(['trampBig', 'bridge', 'seesawLong'] as const)('%s: a guest who disconnects in the middle of it is replaced by a bot, and the team arrives', async (kind) => {
    const { peers, host, frame } = await match(3, [kind]);
    const there = () => {
      const r = host.sim.platforms.list.find((x) => x.chunk === AT)!;
      return kind === 'trampBig' ? !!host.sim.platforms.flight && host.sim.platforms.flight.t > 0.3 : kind === 'bridge' ? r.state.phase === FERRY.riding && r.state.a > 0.3 : host.sim.chair.translation().z < r.track.p.z + 1;
    };
    for (let i = 0; i < 60 * 30 && !there(); i++) frame();
    expect(there()).toBe(true);
    const gone = peers.pop()!;
    await gone.mm.leave();
    for (let i = 0; i < 60 * 25 && !across(host.sim); i++) frame();
    expect(host.sim.players.filter((p) => p.isAI)).toHaveLength(1);
    expect(across(host.sim)).toBe(true);
    expect(host.sim.drops).toBe(0);
  }, 60_000);

  it.each(['trampAngled', 'bridgeTwo', 'seesaw'] as const)('%s: when the host disconnects in the middle of it the next one starts again from the checkpoint, on dry land, and gets across', async (kind) => {
    const { peers, host, frame } = await match(3, [kind]);
    const r = host.sim.platforms.list.find((x) => x.chunk === AT)!;
    const there = () => (kind === 'trampAngled' ? !!host.sim.platforms.flight : kind === 'bridgeTwo' ? r.state.phase === FERRY.riding && r.state.a > 0.3 : r.state.a < 0);
    for (let i = 0; i < 60 * 30 && !there(); i++) frame();
    for (let i = 0; i < 12; i++) frame();
    const seed = host.sim.seed;
    await host.mm.leave();
    peers.shift();
    const next = peers[0]!;
    for (let i = 0; i < 90 && !next.mm.isHost(); i++) frame(emptyInput());
    expect(next.mm.isHost()).toBe(true);
    expect(next.sim.seed).toBe(seed);
    expect(next.sim.checkpointIndex).toBe(AT - 1);
    expect(next.sim.platforms.airborne).toBe(false);
    for (const p of next.sim.players) expect(next.sim.platforms.overPond(p.body.translation().x, p.body.translation().z)).toBe(false);
    const pilot = new Autopilot(next.sim);
    for (let i = 0; i < 60 * 45 && !across(next.sim); i++) frame(pilot.input());
    expect(across(next.sim)).toBe(true);
    expect(next.sim.drops).toBe(0);
    const other = peers[1]!;
    for (let i = 0; i < 30; i++) frame(pilot.input());
    expect(other.sim.platforms.list.map((x) => x.id)).toEqual(next.sim.platforms.list.map((x) => x.id));
  }, 60_000);

  it('a drop in the pond brings everybody back to the same checkpoint with the same platform', async () => {
    const { peers, host, frame } = await match(2, ['tramp'], { bots: 1 });
    for (let i = 0; i < 30; i++) frame(emptyInput());
    const pond = host.sim.platforms.ponds[0]!;
    for (const b of [host.sim.chair, ...host.sim.players.map((p) => p.body)]) b.setTranslation({ x: 5, y: -0.2, z: pond.z0 - 2.4 }, true);
    for (let i = 0; i < 120; i++) frame(emptyInput());
    expect(host.sim.drops).toBe(1);
    for (const p of peers) expect(p.sim.lastDrop).toMatchObject({ cause: 'platform', what: 'pond' });
    peers[1]!.mm.request('retry');
    for (let i = 0; i < 40; i++) frame(emptyInput());
    const z = host.sim.level.checkpoints[AT - 1]!.spawn.z;
    for (const p of peers) {
      expect(p.sim.phase).toBe('playing');
      expect(Math.abs(p.sim.chairTrack.p.z - z)).toBeLessThan(1);
      const r = p.sim.platforms.list.find((x) => x.chunk === AT)!;
      expect(r.state.phase).toBe(0);
      expect(r.state.a).toBeLessThan(0.05);
    }
  }, 30_000);

  it('costs very little: what a platform adds to a snapshot', async () => {
    const size = async (kinds: PlatformKind[]) => {
      const sim = await facing(kinds, { bots: 3 });
      const pilot = new Autopilot(sim);
      let most = 0;
      for (let i = 0; i < 600 && sim.chair.translation().z > chunkStart(AT + 1); i++) {
        sim.step([pilot.input()]);
        if (i % 3 === 0) most = Math.max(most, snapshotBytes({ ...takeSnapshot(sim), c: [0], p: [[0]], g: [0] })); // the rest of it differs from step to step
      }
      return most;
    };
    const plain = await size([]);
    let worst = 0;
    for (const k of PLATFORM_KINDS) worst = Math.max(worst, (await size([k])) - plain);
    console.log(`A platform adds at most ${worst} characters to a snapshot.`);
    expect(worst).toBeLessThan(80);
  }, 60_000);
});
