import { Simulation } from '../../src/sim/Simulation';
import { MatchManager } from '../../src/multiplayer/MatchManager';
import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput, type PlayerInput } from '../../src/core/types';
import { mulberry32 } from './sim';
import { NetSim, SimTransport, type Line } from './NetSim';

export interface Peer {
  sim: Simulation;
  mm: MatchManager;
  toasts: string[];
  errors: string[];
}

export async function peer(net: NetSim, seed = 1): Promise<Peer> {
  const sim = await Simulation.create({ aiTeammates: 1, rng: mulberry32(seed) });
  const toasts: string[] = [];
  const errors: string[] = [];
  const mm = new MatchManager(sim, new SimTransport(net), { onLobby: () => {}, onStart: () => {}, onToast: (t) => toasts.push(t), onError: (t) => errors.push(t) });
  return { sim, mm, toasts, errors };
}

export const TICK_MS = 1000 / 60;

/** One 60 Hz step of everybody's game loop, as main.ts runs it, then let the network move on by as much. */
export function tick(net: NetSim, peers: Peer[], input: (i: number) => Partial<PlayerInput>): void {
  peers.forEach((p, i) => {
    const inp = { ...emptyInput(), ...input(i) };
    if (p.mm.isHost()) {
      p.sim.step(p.mm.buildInputs(inp));
      p.mm.afterStep();
    } else p.mm.sendInput(inp);
  });
  net.advance(TICK_MS);
  for (const p of peers) if (!p.mm.isHost()) p.mm.updateClient(1 / 60);
}

/** A room of `n` people, all ready, started. */
export async function room(net: NetSim, n: number, opts: { course?: 'story' | 'endless'; seed?: number; teamSize?: number } = {}): Promise<Peer[]> {
  const peers: Peer[] = [];
  for (let i = 0; i < n; i++) peers.push(await peer(net, i + 1));
  const [host, ...guests] = peers as [Peer, ...Peer[]];
  await host.mm.hostRoom();
  for (const g of guests) {
    await g.mm.joinRoom('SIM');
    settle(net, peers);
  }
  if (opts.course) host.mm.setCourse(opts.course);
  if (opts.seed !== undefined) host.sim.setCourse(opts.course ?? 'endless', opts.seed);
  if (opts.teamSize) host.mm.setTeamSize(opts.teamSize);
  guests.forEach((g) => g.mm.setReady(true));
  settle(net, peers);
  host.mm.startGame();
  settle(net, peers);
  return peers;
}

/** Let everything already sent arrive (nobody plays meanwhile). */
export function settle(net: NetSim, _peers: Peer[] = [], ms = 4 * net.line.oneWayMs + 1500): void {
  for (let t = 0; t < ms; t += TICK_MS) net.advance(TICK_MS);
}

export interface NetReport {
  /** how far behind the host a guest's picture is: middle and worst, ms */
  behindMs: { median: number; worst: number };
  /** biggest jump of the chair between two frames on a guest's screen, beyond what the host saw (m) */
  jump: number;
  /** picture frozen for longer than 100 ms while the host's chair was moving (times) */
  freezes: number;
  /** chair position on the guest against the host's own at that same moment of the run (m) */
  error: number;
  metres: number;
  drops: number;
  hostKBs: number;
  guestUpKBs: number;
  messagesPerSecond: number;
}

/** Everyone carries along the generator's line for `seconds`; what do the guests' screens look like? */
export async function carryTogether(line: Line, players: number, seconds: number, seed = 7): Promise<{ report: NetReport; peers: Peer[]; net: NetSim }> {
  const net = new NetSim(line, seed);
  const peers = await room(net, players, { course: 'endless', seed });
  const host = peers[0]!;
  (host.sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
  const pilot = new Autopilot(host.sim);
  const history = new Map<number, { x: number; y: number; z: number }>();
  const behind: number[] = [];
  const last = peers.map(() => ({ z: 0, x: 0, still: 0, set: false }));
  let jump = 0;
  let freezes = 0;
  let error = 0;
  net.bytes.clear();
  const ticks = seconds * 60;
  for (let i = 0; i < ticks; i++) {
    const want = pilot.input();
    // guests press what the host's player presses: they see the same road, a little later
    tick(net, peers, () => ({ moveX: want.moveX, moveZ: want.moveZ, sprint: want.sprint, stabilise: want.stabilise, jump: want.jump }));
    const h = host.sim.chair.translation();
    const hv = host.sim.chair.linvel();
    history.set(host.sim.tick, { x: h.x, y: h.y, z: h.z });
    peers.forEach((p, k) => {
      if (k === 0 || !p.mm.snapsReceived) return;
      const alpha = (p.mm as unknown as { renderTime: number; snaps: { rt: number }[] }).renderTime;
      const t = p.sim.chairTrack;
      const snaps = (p.mm as unknown as { snaps: { rt: number }[] }).snaps;
      const newest = snaps[snaps.length - 1]!.rt;
      const shown = Math.min(alpha, newest);
      if (i > 120) behind.push((host.sim.realTime - shown) * 1000);
      // what is on screen: the pose between the two snapshots around the render time
      const a = snaps.filter((s) => s.rt <= shown).pop() ?? snaps[0]!;
      const b = snaps.find((s) => s.rt >= shown) ?? snaps[snaps.length - 1]!;
      const f = b.rt > a.rt ? (shown - a.rt) / (b.rt - a.rt) : 1;
      const x = t.prevP.x + (t.p.x - t.prevP.x) * f;
      const z = t.prevP.z + (t.p.z - t.prevP.z) * f;
      const L = last[k]!;
      if (L.set && i > 120 && host.sim.phase === 'playing') {
        const d = Math.hypot(x - L.x, z - L.z);
        if (d < 3) jump = Math.max(jump, d - 5.5 / 60); // faster than anyone can carry = a visible jump (3 m+ is a checkpoint reset)
        L.still = d < 1e-4 && Math.hypot(hv.x, hv.z) > 0.5 ? L.still + 1 : 0;
        if (L.still === 6) freezes++;
      }
      Object.assign(L, { x, z, set: true });
      const then = history.get(p.sim.tick);
      if (then) error = Math.max(error, Math.hypot(then.x - t.p.x, then.y - t.p.y, then.z - t.p.z));
    });
  }
  behind.sort((a, b) => a - b);
  const c = net.count(host.mm.me);
  const g = net.count(peers[1]!.mm.me);
  return {
    net,
    peers,
    report: {
      behindMs: { median: Math.round(behind[behind.length >> 1] ?? 0), worst: Math.round(behind[behind.length - 1] ?? 0) },
      jump: +Math.max(0, jump).toFixed(2),
      freezes,
      error: +error.toFixed(3),
      metres: Math.round(host.sim.distance),
      drops: host.sim.drops,
      hostKBs: +(c.sent / 1000 / seconds).toFixed(1),
      guestUpKBs: +(g.sent / 1000 / seconds).toFixed(2),
      messagesPerSecond: Math.round(c.messages / seconds),
    },
  };
}
