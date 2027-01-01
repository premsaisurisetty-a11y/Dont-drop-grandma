import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalTransport } from '../../src/multiplayer/LocalTransport';
import { MatchManager } from '../../src/multiplayer/MatchManager';
import { Simulation } from '../../src/sim/Simulation';
import { emptyInput } from '../../src/core/types';
import { explainNet } from '../../src/ui/NetText';

/** The transport for two tabs on one computer (?net=local: development and browser tests only), with a clock and a mailbox we control. */
let now = 0;
const channels = new Set<FakeChannel>();
const mail: { to: FakeChannel; data: unknown }[] = [];
class FakeChannel {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor() { channels.add(this); }
  postMessage(data: unknown): void { for (const c of channels) if (c !== this) mail.push({ to: c, data }); }
  close(): void { channels.delete(this); }
}
const deliver = () => { while (mail.length) { const m = mail.shift()!; if (channels.has(m.to)) m.to.onmessage?.({ data: m.data }); } };
const beat = (t: LocalTransport) => (t as unknown as { heartbeat(): void }).heartbeat();

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); channels.clear(); mail.length = 0; });

async function room() {
  const [sa, sb] = [await Simulation.create({ aiTeammates: 1 }), await Simulation.create({ aiTeammates: 1 })];
  now = 0;
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, setInterval: () => 1, performance }); // (the physics engine looks for its clock there)
  vi.stubGlobal('clearInterval', () => {});
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const cb = { onLobby() {}, onStart() {}, onToast() {}, onError(e: string) { throw new Error(e); } };
  const [ta, tb] = [new LocalTransport(), new LocalTransport()];
  const [a, b] = [new MatchManager(sa, ta, cb as never), new MatchManager(sb, tb, cb as never)];
  const code = await a.hostRoom();
  return { a, b, ta, tb, code };
}

describe('two tabs on one computer', () => {
  it('a host that stood still while a guest came in still notices the guest leaving', async () => {
    const { a, b, ta, tb, code } = await room();
    const joining = b.joinRoom(code);
    await new Promise((r) => setTimeout(r, 20));
    deliver(); // the host lets the guest in
    await joining; // …and the guest says hello
    now += 7000; // the host's tab stood still meanwhile: its own clock check comes before the waiting mail
    beat(ta);
    deliver();
    beat(tb); deliver(); beat(ta); deliver();
    b.setReady(true); deliver();
    expect(a.slots.length).toBe(2);
    a.startGame(); deliver();
    tb.disconnect(); // the guest closes the tab
    for (let i = 0; i < 100; i++) { now += 400; beat(ta); deliver(); }
    expect(a.sim.players[1]!.isAI).toBe(true);
  });

  it('a guest whose goodbye got lost is still missed after fifteen seconds, as with the real connections, and not before', async () => {
    const { a, b, ta, tb, code } = await room();
    const joining = b.joinRoom(code);
    await new Promise((r) => setTimeout(r, 20));
    deliver();
    await joining;
    deliver();
    b.setReady(true); deliver();
    a.startGame(); deliver();
    for (let i = 0; i < 20; i++) { now += 400; beat(ta); beat(tb); deliver(); }
    expect(a.sim.players[1]!.isAI).toBe(false);
    channels.delete((tb as unknown as { bc: FakeChannel }).bc); // gone without a word
    const left = now;
    while (!a.sim.players[1]!.isAI && now - left < 40000) { now += 400; beat(ta); deliver(); }
    expect(now - left).toBeGreaterThan(14500);
    expect(now - left).toBeLessThan(16000);
  });
});

/**
 * A whole table of tabs, any of which can stand still: a frozen tab does nothing at all, and its mail waits. That is what a busy computer does to a
 * page (GitHub, 31 December: both tabs of the machines suite ended up as hosts, each with a clock of its own).
 */
class Tab {
  frozen = false;
  errors: string[] = [];
  toasts: string[] = [];
  constructor(readonly sim: Simulation, readonly net: LocalTransport, public match: MatchManager = null as never) {}
  get ch(): FakeChannel { return (this.net as unknown as { bc: FakeChannel }).bc; }
  /** runs a game that others could be in: has a room and is its host */
  get hosting(): boolean { return !!this.net.room && this.match.isHost(); }
}

async function tab(): Promise<Tab> {
  const t = new Tab(await Simulation.create({ aiTeammates: 1 }), new LocalTransport());
  t.match = new MatchManager(t.sim, t.net, {
    onLobby() {}, onStart() {},
    onToast: (m: string) => t.toasts.push(m),
    onError: (m: string) => { t.errors.push(m); if (explainNet(m).over) void t.match.leave(); }, // as the game does (main.ts)
  } as never);
  return t;
}

const post = (tabs: Tab[]) => {
  for (let i = 0; i < mail.length; ) {
    const m = mail[i]!;
    if (tabs.some((t) => t.frozen && t.ch === m.to)) { i++; continue; } // waits
    mail.splice(i, 1);
    if (channels.has(m.to)) m.to.onmessage?.({ data: m.data });
  }
};

/** Time goes by. `twoHosts`: how long more than one tab that is awake was running the room. */
function pass(tabs: Tab[], ms: number, mailFirst = false): { twoHosts: number } {
  let twoHosts = 0;
  for (let t = 0; t < ms; t += 100) {
    now += 100;
    if (mailFirst) post(tabs);
    for (const [i, x] of tabs.entries()) {
      if (x.frozen) continue;
      if (now % 400 === 100 * i) beat(x.net); // never all at the same moment, and the last in line looks first
      if (x.hosting && x.match.started) for (let i = 0; i < 6; i++) { x.sim.step(x.match.buildInputs(emptyInput())); x.match.afterStep(); }
    }
    post(tabs);
    for (const x of tabs) if (!x.frozen && !x.match.isHost()) for (let i = 0; i < 6; i++) x.match.updateClient(1 / 60);
    if (tabs.filter((x) => !x.frozen && x.hosting).length > 1) twoHosts += 100;
  }
  return { twoHosts };
}

async function table(n: number): Promise<{ tabs: Tab[]; code: string }> {
  const first = await room();
  await first.a.leave(); await first.b.leave(); channels.clear(); mail.length = 0; now = 0; // (only its stand-ins for the browser are wanted here)
  const tabs: Tab[] = [];
  for (let i = 0; i < n; i++) tabs.push(await tab());
  const code = await tabs[0]!.match.hostRoom();
  tabs[0]!.match.setCourse('endless');
  for (const t of tabs.slice(1)) await join(tabs, t, code);
  for (const t of tabs.slice(1)) t.match.setReady(true);
  post(tabs);
  tabs[0]!.match.startGame();
  pass(tabs, 1200);
  return { tabs, code };
}

async function join(tabs: Tab[], t: Tab, code: string): Promise<void> {
  const joining = t.match.joinRoom(code);
  await new Promise((r) => setTimeout(r, 5));
  beat(t.net); // its own clock goes on while it knocks: that must not count as somebody who was given up
  post(tabs);
  await joining;
  post(tabs);
}

/** The same world: same clock within a tenth of a second and the same route. */
function sameWorld(host: Tab, guest: Tab): void {
  expect(guest.sim.remote).toBe(true);
  expect(guest.sim.seed).toBe(host.sim.seed);
  expect(Math.abs(guest.sim.moverTime - host.sim.moverTime)).toBeLessThan(0.3);
  expect(Math.abs(guest.sim.chairTrack.p.z - host.sim.chair.translation().z)).toBeLessThan(0.5);
}

const PAUSES = [1, 3, 5, 6, 8, 10, 12, 14, 15, 16, 20, 30];
describe.each([2, 3, 4])('two tabs on one computer, one stands still: %i players', (n) => {
  it.each(PAUSES)('the host for %i s', async (s) => {
    const { tabs, code } = await table(n);
    const [host, ...guests] = tabs as [Tab, ...Tab[]];
    host.frozen = true;
    expect(pass(tabs, s * 1000).twoHosts).toBe(0);
    host.frozen = false;
    const back = pass(tabs, 3000, s % 2 === 0); // what had piled up is read before its own clock check, or after it
    expect(back.twoHosts).toBeLessThanOrEqual(600);
    expect(pass(tabs, 3000).twoHosts).toBe(0);
    await new Promise((r) => setTimeout(r, 0)); // leaving is asynchronous
    if (s <= 14) {
      expect(host.hosting).toBe(true);
      expect(guests.map((g) => g.match.isHost())).toEqual(guests.map(() => false));
      expect(host.match.slots.map((x) => x.kind)).toEqual(tabs.map(() => 'human'));
      expect(tabs.flatMap((t) => [...t.errors, ...t.toasts])).toEqual([]);
      guests.forEach((g) => sameWorld(host, g));
    }
    if (s >= 16) {
      // the room went on without it: the first guest is the host now, and the old one knows
      expect(host.net.room).toBe(null);
      expect(host.match.isHost()).toBe(false);
      expect(host.errors).toEqual(['Lost connection to multiplayer server']);
      const [boss, ...others] = guests as [Tab, ...Tab[]];
      expect(boss.hosting).toBe(true);
      expect(boss.match.slots.map((x) => x.kind)).toEqual(['ai', ...guests.map(() => 'human')]);
      others.forEach((g) => sameWorld(boss, g));
      // and can come back with the same code, as a guest who sees the new host's world
      const again = await tab();
      const now4 = [...guests, again];
      await join(now4, again, code);
      pass(now4, 2000);
      expect(again.match.isHost()).toBe(false);
      expect(boss.match.slots.every((x) => x.kind === 'human')).toBe(true);
      sameWorld(boss, again);
    }
    expect(tabs.filter((t) => t.hosting).length).toBe(1);
  });

  it.each([5, 8, 14, 16, 30])('a guest for %i s', async (s) => {
    const { tabs } = await table(n);
    const [host, guest] = tabs as [Tab, Tab];
    guest.frozen = true;
    pass(tabs, s * 1000);
    guest.frozen = false;
    expect(pass(tabs, 4000).twoHosts).toBe(0);
    expect(host.hosting).toBe(true);
    expect(host.errors).toEqual([]);
    if (s <= 14) { expect(host.match.slots[1]!.kind).toBe('human'); sameWorld(host, guest); }
    else { expect(host.match.slots[1]!.kind).toBe('ai'); expect(guest.net.room).toBe(null); expect(guest.errors).toEqual(['Lost connection to multiplayer server']); }
  });

  it('closing the host’s tab: the next one takes over at once', async () => {
    const { tabs } = await table(n);
    tabs[0]!.net.disconnect();
    const rest = tabs.slice(1);
    pass(rest, 400);
    expect(rest.map((t) => t.hosting)).toEqual(rest.map((_, i) => i === 0));
    expect(rest[0]!.match.slots[0]!.kind).toBe('ai');
  });

  it('the host’s tab vanishes without a goodbye: taken over after 15 s, not before', async () => {
    const { tabs } = await table(n);
    channels.delete(tabs[0]!.ch);
    const rest = tabs.slice(1);
    pass(rest, 14400);
    expect(rest.some((t) => t.hosting)).toBe(false);
    pass(rest, 1600);
    expect(rest.map((t) => t.hosting)).toEqual(rest.map((_, i) => i === 0));
  });
});

it('a pause of just about 15 s: whatever happens to the host, all four agree who it is', async () => {
  for (let s = 14.2; s < 16; s += 0.1) {
    const { tabs } = await table(4);
    const [host, ...guests] = tabs as [Tab, ...Tab[]];
    host.frozen = true; pass(tabs, Math.round(s * 10) * 100);
    host.frozen = false; pass(tabs, 3000);
    const boss = tabs.filter((t) => t.hosting);
    expect(boss.length, `${s.toFixed(1)} s`).toBe(1);
    for (const g of guests) if (g !== boss[0]) { expect(g.net.leader, `${s.toFixed(1)} s`).toBe(boss[0]!.net.id); sameWorld(boss[0]!, g); }
  }
}, 60000);

it('two tabs that gave up each other don’t both go: one keeps the room', async () => {
  const { tabs } = await table(2);
  const [a, b] = tabs as [Tab, Tab];
  a.frozen = true; pass(tabs, 16000); // b gives up a…
  a.frozen = false; b.frozen = true; pass(tabs, 16000); // …and stands still itself before it can say so
  b.frozen = false;
  pass(tabs, 2000);
  expect(tabs.filter((t) => t.hosting).length).toBe(1);
  expect(tabs.filter((t) => t.net.room).length).toBe(1);
});
