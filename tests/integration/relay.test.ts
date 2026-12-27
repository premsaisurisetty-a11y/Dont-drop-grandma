import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELAY } from '../../relay/src/room';
import { WebSocketTransport } from '../../src/multiplayer/WebSocketTransport';
import { MatchManager } from '../../src/multiplayer/MatchManager';
import { Simulation } from '../../src/sim/Simulation';
import { emptyInput } from '../../src/core/types';
import type { TransportEvent } from '../../src/multiplayer/NetworkTransport';
import { FakeSocket, relay } from '../support/FakeRelay';
import { mulberry32 } from '../support/sim';

/** The relay (relay/src/room.ts) and the game's own WebSocketTransport, joined by pretend sockets, in pretend time. */

interface Player {
  t: WebSocketTransport;
  heard: TransportEvent[];
  got: string[];
  lines: FakeSocket[];
}
const kinds = (p: Player, type: TransportEvent['type']) => p.heard.filter((e) => e.type === type);

/** Time passes for everybody; the relay looks around every 2 s, as its timer does. */
async function pass(ms: number, each?: (at: number) => void): Promise<void> {
  for (let t = 0; t < ms; t += 50) {
    each?.(t);
    await vi.advanceTimersByTimeAsync(50);
    if (Date.now() % RELAY.tickMs < 50) relay.tick();
  }
}
async function player(code?: string): Promise<Player> {
  const t = new WebSocketTransport('https://relay.test');
  const p: Player = { t, heard: [], got: [], lines: [] };
  t.on((e) => {
    p.heard.push(e);
    if (e.type === 'message') p.got.push(e.data);
  });
  const before = relay.sockets.length;
  if (code) await t.joinRoom(code);
  else await t.createRoom();
  await pass(100);
  p.lines = relay.sockets.slice(before);
  return p;
}
const vanish = (p: Player) => p.lines.forEach((s) => (s.cut = true));

beforeEach(() => {
  relay.reset();
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('somebody vanishes without a goodbye', () => {
  it('a guest: the others are told once, after 15 to 20 seconds', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    const other = await player(host.t.room!);
    const id = guest.t.id;
    vanish(guest);
    await pass(14_500);
    expect(kinds(host, 'peerLeave')).toEqual([]);
    await pass(5_000);
    expect(kinds(host, 'peerLeave')).toEqual([{ type: 'peerLeave', peer: id }]);
    expect(kinds(other, 'peerLeave')).toEqual([{ type: 'peerLeave', peer: id }]);
    guest.lines.forEach((s) => relay.room(s).closed(s.server)); // the operating system gives up too, much later
    await pass(30_000);
    expect(kinds(host, 'peerLeave')).toHaveLength(1);
    expect(kinds(host, 'error')).toEqual([]);
  });

  it('the host: the next player becomes host, once, after 15 to 20 seconds', async () => {
    const host = await player();
    const a = await player(host.t.room!);
    const b = await player(host.t.room!);
    const before = [kinds(a, 'leader').length, kinds(b, 'leader').length];
    vanish(host);
    await pass(19_500);
    for (const [i, p] of [a, b].entries()) {
      expect(kinds(p, 'leader').slice(before[i])).toEqual([{ type: 'leader', peer: a.t.id }]);
      expect(p.t.leader).toBe(a.t.id);
    }
  });

  it('the one who vanished is told as well, once, if their own page is still running', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    vanish(guest);
    await pass(30_000);
    expect(kinds(guest, 'error')).toEqual([{ type: 'error', message: 'Lost connection to multiplayer server' }]);
    expect(guest.t.room).toBeNull();
  });

  it('only their main connection dies: snapshots alone are no game, so they are told, and their seat is freed', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    guest.lines[0]!.cut = true;
    const both = () => {
      host.t.sendUnreliable('s');
      guest.t.sendUnreliable('keys', host.t.id);
    };
    await pass(19_500, both);
    expect(kinds(guest, 'error')).toHaveLength(1);
    await pass(20_000, both);
    expect(kinds(host, 'peerLeave')).toHaveLength(1);
  });

  it('their seat is free again: a full room takes the next player', async () => {
    const host = await player();
    const code = host.t.room!;
    const guests = [await player(code), await player(code), await player(code)];
    await expect(player(code)).rejects.toThrow(/is full/);
    vanish(guests[1]!);
    await pass(19_500);
    const late = await player(code);
    expect(late.t.room).toBe(code);
    await expect(player(code)).rejects.toThrow(/is full/);
  });

  it('everybody at once: the room is gone, and its code can be used again', async () => {
    const host = await player();
    const code = host.t.room!;
    const guest = await player(code);
    [host, guest].forEach(vanish);
    await pass(25_000);
    expect(relay.rooms.get(code)!.size).toBe(0);
    expect(relay.listed.get(code)).toBe(0);
    await expect(player(code)).rejects.toThrow(/not found/);
  });
});

describe('not everybody who is quiet has gone', () => {
  it('ten seconds without signal is only a hiccup, and nothing that matters is lost', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    guest.lines.forEach((s) => s.hold(true, true));
    host.t.sendReliable('checkpoint');
    await pass(10_000);
    host.t.sendReliable('won');
    guest.lines.forEach((s) => s.release());
    await pass(20_000);
    expect(kinds(host, 'peerLeave')).toEqual([]);
    expect(kinds(guest, 'error')).toEqual([]);
    expect(guest.got).toEqual(['checkpoint', 'won']);
  });

  it('a hidden tab whose timers have stopped still answers, and keeps its seat', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    clearInterval((guest.t as unknown as { pingTimer: number }).pingTimer);
    await pass(120_000);
    expect(kinds(host, 'peerLeave')).toEqual([]);
  });

  it('a page that was asleep itself does not blame the relay when it wakes up', async () => {
    const host = await player();
    const t = host.t as unknown as { heard: number; looked: number };
    t.heard -= 60_000;
    t.looked -= 60_000;
    await pass(6_000);
    expect(kinds(host, 'error')).toEqual([]);
  });

  it('a game from before this relay can’t be asked: it gets 75 seconds, enough for a hidden tab that pings once a minute', async () => {
    relay.old = true;
    const host = await player();
    const guest = await player(host.t.room!);
    relay.old = false;
    clearInterval((guest.t as unknown as { pingTimer: number }).pingTimer);
    const ping = () => guest.lines[0]!.send(JSON.stringify({ t: 'ping', ts: 1 }));
    for (let i = 0; i < 3; i++) {
      await pass(60_000);
      ping();
    }
    expect(kinds(host, 'peerLeave')).toEqual([]);
    vanish(guest);
    await pass(78_000);
    expect(kinds(host, 'peerLeave')).toHaveLength(1);
  });
});

describe('a line that is held up', () => {
  it('a lost packet on one of the three connections does not stop the snapshots', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    expect(guest.lines).toHaveLength(3);
    guest.lines[1]!.hold(false, true); // relay → guest
    host.lines[2]!.hold(true, false); // host → relay
    let longest = 0;
    let last = Date.now();
    let n = 0;
    await pass(5_000, (at) => {
      host.t.sendUnreliable(`s${at}`);
      guest.t.sendUnreliable('keys', host.t.id);
      if (guest.got.length > n) {
        longest = Math.max(longest, Date.now() - last);
        last = Date.now();
        n = guest.got.length;
      }
    });
    expect(n).toBeGreaterThan(90);
    expect(longest).toBeLessThanOrEqual(150);
    expect(guest.lines[1]!.waiting.length).toBeLessThanOrEqual(2); // left alone while it is stuck
  });

  it('when nothing gets through, the queue stays short and ends with the newest snapshot; every event still arrives, in order', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    guest.lines.forEach((s) => s.hold(true, true));
    const events: string[] = [];
    await pass(8_000, (at) => {
      host.t.sendUnreliable(`s${at}`);
      if (at % 1000 === 0) {
        events.push(`e${at}`);
        host.t.sendReliable(`e${at}`);
      }
    });
    const snaps = guest.lines.flatMap((s) => s.waiting).filter((d) => JSON.parse(d).t === 'fast');
    expect(snaps.length).toBeLessThanOrEqual(RELAY.window + 8); // 160 were made
    guest.lines.forEach((s) => s.release());
    guest.t.sendUnreliable('keys', host.t.id); // a player's keys carry the confirmations
    await pass(100);
    expect(guest.got.filter((d) => d[0] === 'e')).toEqual(events);
    expect(guest.got.filter((d) => d[0] === 's').pop()).toBe('s7950');
  });

  it('the same towards the relay: the host does not pile up old snapshots either', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    host.lines.forEach((s) => s.hold(true, true));
    await pass(8_000, (at) => host.t.sendUnreliable(`s${at}`));
    host.t.sendReliable('won');
    host.lines.forEach((s) => s.release());
    await pass(100);
    const s = guest.got.filter((d) => d[0] === 's').map((d) => +d.slice(1));
    expect(s.length).toBeLessThanOrEqual(RELAY.window + 10);
    expect(Math.max(...s)).toBe(7950); // three lines, so not always last: the game skips an older snapshot (MatchManager, SNAP)
    expect(guest.got).toContain('won');
  });

  it('an extra connection that breaks costs nobody their seat, and comes back', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    const lane = guest.lines[1]!;
    lane.server.close(1006);
    relay.room(lane).closed(lane.server);
    await pass(1_000, (at) => host.t.sendUnreliable(`s${at}`));
    expect(guest.got).toHaveLength(20);
    await pass(6_000);
    expect(relay.sockets).toHaveLength(7);
    expect(relay.sockets[6]!.readyState).toBe(FakeSocket.OPEN);
    expect(kinds(host, 'peerLeave')).toEqual([]);
  });

  it('nobody can attach a connection to somebody else’s seat', async () => {
    const host = await player();
    const spy = new FakeSocket(`wss://relay.test/ws?room=${host.t.room}&mode=lane&peer=${host.t.id}&key=guess&lane=1`);
    await pass(50);
    expect(spy.server.closedWith).toBe(4001);
  });
});

describe('the room itself', () => {
  it('goes on after Cloudflare restarts the object: same host, same seats, and it still notices who has gone', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    const other = await player(host.t.room!);
    const id = guest.t.id;
    await pass(6_000);
    vanish(guest);
    relay.restart();
    await pass(1_000, (at) => host.t.sendUnreliable(`s${at}`));
    expect(other.got.length).toBeGreaterThan(15);
    await pass(20_000);
    expect(relay.sockets.filter((s) => s.query.get('peer') === other.t.id && s.readyState === FakeSocket.OPEN)).toHaveLength(2); // its extra connections are back
    expect(relay.sockets.filter((s) => s.query.get('mode') === 'lane').every((s) => s.server.deserializeAttachment() === null)).toBe(true);
    expect(kinds(other, 'peerLeave')).toEqual([{ type: 'peerLeave', peer: id }]);
    expect(other.t.leader).toBe(host.t.id);
    await host.t.leaveRoom();
    await pass(100);
    expect(other.t.leader).toBe(other.t.id);
    expect(relay.listed.get(other.t.room!)).toBe(1);
  });

  it('opened and closed fifty times, leaves nothing behind', async () => {
    for (let i = 0; i < 50; i++) {
      const host = await player();
      const guest = await player(host.t.room!);
      await (i % 2 ? host : guest).t.leaveRoom();
      await (i % 2 ? guest : host).t.leaveRoom();
    }
    await pass(10_000);
    expect([...relay.rooms.values()].map((r) => r.size).filter(Boolean)).toEqual([]);
    expect(relay.sockets.filter((s) => s.readyState === FakeSocket.OPEN || s.server.closedWith === null)).toEqual([]);
    expect([...relay.listed.values()].filter(Boolean)).toEqual([]);
  });

  it('a relay that doesn’t answer: told after 12 seconds, not counting time in which the page itself stood still', async () => {
    relay.down = true;
    const t = new WebSocketTransport('https://relay.test');
    let said = '';
    t.createRoom().catch((e: Error) => (said = e.message));
    await pass(6_000);
    // a slow phone building the scene: 20 seconds go by, and no timer or message gets a turn
    const now = performance.now.bind(performance);
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => now() + 20_000);
    await pass(4_000);
    expect(said).toBe('');
    await pass(3_000);
    expect(said).toMatch(/Could not reach/);
    expect(relay.sockets.every((s) => s.readyState === FakeSocket.CLOSED)).toBe(true);
    spy.mockRestore();
  });

  it('ignores what it does not understand', async () => {
    const host = await player();
    const guest = await player(host.t.room!);
    for (const bad of ['', '{', 'null', '7', '[]', '{"t":"fast"}', '{"t":"send","data":5}', '{"t":"ping","a":"x"}', '{"t":"ping","a":[-5,1e9,"x",9]}', JSON.stringify({ t: 'send', data: 'x'.repeat(50_000) })]) guest.lines[0]!.send(bad);
    host.t.sendUnreliable('still here');
    await pass(50);
    expect(host.got).toEqual([]);
    expect(guest.got).toEqual(['still here']);
  });
});

describe('old and new together', () => {
  it('a new game with the relay from before: one connection, nothing it does not know', async () => {
    relay.old = true;
    const host = await player();
    const guest = await player(host.t.room!);
    const said: string[] = [];
    const send = host.lines[0]!.send.bind(host.lines[0]);
    host.lines[0]!.send = (d) => (said.push((JSON.parse(d) as { t: string }).t), send(d));
    host.t.sendReliable('a');
    host.t.sendUnreliable('b');
    host.t.setOpen(false);
    await pass(2_500);
    expect(guest.got).toEqual(['a', 'b']);
    expect(new Set(said)).toEqual(new Set(['send', 'ping']));
    expect(host.lines).toHaveLength(1);
    host.lines[0]!.bufferedAmount = 100_000; // the line can't keep up: skip a snapshot, never an event
    host.t.sendUnreliable('skipped');
    host.t.sendReliable('kept');
    expect(guest.got).toEqual(['a', 'b', 'kept']);
  });

  it('an old and a new game in one room of the new relay understand each other', async () => {
    relay.old = true;
    const old = await player();
    relay.old = false;
    const young = await player(old.t.room!);
    old.t.sendUnreliable('from old');
    young.t.sendUnreliable('from new', old.t.id);
    await pass(50);
    expect([old.got, young.got]).toEqual([['from new'], ['from old']]);
    expect(old.lines[0]!.server.sent.map((d) => (JSON.parse(d) as { t: string }).t).filter((t) => !['welcome', 'peerJoin', 'peerLeave', 'leader', 'msg', 'pong', 'error'].includes(t))).toEqual([]);
  });
});

describe('the whole game over the relay', () => {
  async function seat(seed: number) {
    const sim = await Simulation.create({ aiTeammates: 1, rng: mulberry32(seed) });
    const toasts: string[] = [];
    const errors: string[] = [];
    const mm = new MatchManager(sim, new WebSocketTransport('https://relay.test'), { onLobby: () => {}, onStart: () => {}, onToast: (t) => toasts.push(t), onError: (t) => errors.push(t) });
    return { sim, mm, toasts, errors, lines: [] as FakeSocket[] };
  }
  type Seat = Awaited<ReturnType<typeof seat>>;
  const play = (all: Seat[], ms: number, keys: () => { moveZ?: number } = () => ({})) =>
    pass(ms, () => {
      for (let i = 0; i < 3; i++)
        for (const s of all) {
          const inp = { ...emptyInput(), ...keys() };
          if (s.mm.isHost()) {
            s.sim.step(s.mm.buildInputs(inp));
            s.mm.afterStep();
          } else {
            s.mm.sendInput(inp);
            s.mm.updateClient(1 / 60);
          }
        }
    });
  async function table(n: number): Promise<Seat[]> {
    const all: Seat[] = [];
    for (let i = 0; i < n; i++) {
      const s = await seat(i + 1);
      const before = relay.sockets.length;
      if (i) await s.mm.joinRoom(all[0]!.mm.code!);
      else await s.mm.hostRoom();
      await pass(100);
      s.lines = relay.sockets.slice(before);
      if (i) s.mm.setReady(true);
      all.push(s);
    }
    await pass(100);
    all[0]!.mm.startGame();
    await play(all, 1_000);
    return all;
  }

  it.each([2, 3, 4])('%i players: a guest vanishes, a bot takes the handles, the friend comes back', async (n) => {
    const all = await table(n);
    const [host, guest] = [all[0]!, all[1]!];
    const code = host.mm.code!;
    expect(host.mm.humans).toBe(n);
    guest.lines.forEach((s) => (s.cut = true));
    const rest = all.filter((s) => s !== guest);
    await play(rest, 19_500);
    expect(host.mm.humans).toBe(n - 1);
    expect(host.mm.slots[1]!.kind).toBe('ai');
    expect(host.toasts.filter((t) => /takes over/.test(t))).toHaveLength(1);
    const back = await seat(9);
    await back.mm.joinRoom(code);
    await play([...rest, back], 1_000);
    expect(back.mm.started && back.mm.snapsReceived > 10).toBe(true);
    expect(host.mm.humans).toBe(n);
    for (const s of [...rest, back]) expect(s.errors).toEqual([]);
  }, 60_000);

  it('the host vanishes: a guest takes over from the checkpoint and the others follow', async () => {
    const [host, a, b] = (await table(3)) as [Seat, Seat, Seat];
    host.lines.forEach((s) => (s.cut = true));
    await play([a, b], 5_000);
    expect(a.mm.stalled && b.mm.stalled).toBe(true); // "waiting for the host…" long before
    await play([a, b], 14_500);
    expect([a.mm.role, b.mm.role]).toEqual(['host', 'client']);
    expect(a.mm.humans).toBe(2);
    const before = b.mm.snapsReceived;
    await play([a, b], 1_000);
    expect(b.mm.snapsReceived).toBeGreaterThan(before + 10);
    expect(b.mm.hostId).toBe(a.mm.me);
  }, 60_000);

  it('Quick Play is sent only to tables with a place left', async () => {
    const [host, guest] = (await table(2)) as [Seat, Seat];
    const code = host.mm.code!;
    expect(relay.listed.get(code)).toBe(0); // two seats, two people
    await guest.mm.leave();
    await play([host], 200);
    expect(relay.listed.get(code)).toBe(1); // a bot holds the other end
  }, 60_000);

  it('keys that have not changed are said 10 times a second, a change at once', async () => {
    const [host, guest] = (await table(2)) as [Seat, Seat];
    let sent = 0;
    host.mm.transport.on((e) => e.type === 'message' && JSON.parse(e.data).t === 'INPUT' && sent++);
    await play([host, guest], 4_000, () => ({ moveZ: -1 }));
    expect(sent).toBeGreaterThanOrEqual(38);
    expect(sent).toBeLessThanOrEqual(46);
    let z = -1;
    await play([host, guest], 50, () => ({ moveZ: z }));
    z = 1;
    await play([host, guest], 50, () => ({ moveZ: z }));
    expect(host.mm.buildInputs(emptyInput())[1]!.moveZ).toBe(1);
  }, 60_000);
});
