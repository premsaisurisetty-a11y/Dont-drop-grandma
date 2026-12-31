import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalTransport } from '../../src/multiplayer/LocalTransport';
import { MatchManager } from '../../src/multiplayer/MatchManager';
import { Simulation } from '../../src/sim/Simulation';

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
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, setInterval: () => 1 });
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

  it('a guest whose goodbye got lost is still missed after six seconds, and not before', async () => {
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
    while (!a.sim.players[1]!.isAI && now - left < 20000) { now += 400; beat(ta); deliver(); }
    expect(now - left).toBeGreaterThan(5500);
    expect(now - left).toBeLessThan(7000);
  });
});
