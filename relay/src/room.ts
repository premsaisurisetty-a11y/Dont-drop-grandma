/**
 * One room of the relay, without anything of Cloudflare in it: sockets come in through `Line`, time through `now()`.
 * That way `tests/integration/relay.test.ts` runs the very code that gets deployed.
 *
 * Two kinds of clients share a room:
 *  - version 1 (published before 27 December 2026): one connection, every message in order.
 *  - version 2: says so with `v=2`. It answers our questions ("are you there?"), confirms what it received, and opens
 *    two extra connections ("lanes"). Each snapshot or key press goes over the line with the fewest unconfirmed ones,
 *    so a line that is held up by a lost packet is left alone until it moves again.
 */
export const RELAY_VERSION = 2;
export const MAX_PLAYERS = 4;

export const RELAY = {
  maxLanes: 2,
  /** how often the room looks around */
  tickMs: 2000,
  /** nothing heard for this long: ask (a hidden tab can't keep its timers going, but it does answer) */
  askAfterMs: 9000,
  /** and give it at least this long to answer */
  answerMs: 4000,
  /** silent for this long, and no answer: gone */
  goneMs: 15000,
  /** version 1 can't be asked, and a hidden tab may ping only once a minute */
  goneOldMs: 75000,
  /** snapshots on their way to one player at most (1.5 s of them); after that only the newest one waits */
  window: 30,
  /** a full window still lets one through this often, so a lost confirmation can never stop the picture for good */
  trickleMs: 1000,
  /** the game ignores anything over 16,384 characters; escaping makes it longer on the way */
  maxMessage: 40000,
  /** keep the room on the Quick Play list (entries expire after 10 minutes) */
  relistMs: 5 * 60000,
};

/** The part of Cloudflare's WebSocket this needs. */
export interface Line {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

/** Kept with the connection, so it survives when Cloudflare restarts the object. */
interface Meta {
  id: string;
  joinedAt: number;
  room?: string;
  v?: number;
  key?: string;
  seen?: number;
  asked?: number;
  /** the host said there is no seat left at the table */
  shut?: boolean;
}

interface Peer {
  meta: Meta;
  /** the main connection */
  ws: Line;
  /** all of them: 0 = main, then the lanes */
  lines: (Line | null)[];
  turn: number;
  seen: number;
  saved: number;
  asked: number;
  /** newest-wins messages sent to them and not confirmed yet, by line */
  flying: number[];
  sentAt: number;
  /** the newest one from each sender, waiting for room */
  held: Map<string, string>;
}

export interface RoomHooks {
  now(): number;
  /** put the room on the Quick Play list, or take it off (count 0) */
  list(room: string, count: number): void;
}

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const token = (n: number) => {
  let s = '';
  while (s.length < n) s += Math.random().toString(36).slice(2);
  return s.slice(0, n);
};

export class Room {
  code = '';
  private peers = new Map<string, Peer>();
  private who = new Map<Line, Peer>();
  private listedAt = 0;

  /** `lines`: connections that were already here when the object was restarted. */
  constructor(
    private hooks: RoomHooks,
    lines: Line[] = [],
  ) {
    const known = lines.map((ws) => [ws, ws.deserializeAttachment() as Meta | null] as const);
    for (const [ws, m] of known.filter(([, m]) => m).sort((a, b) => a[1]!.joinedAt - b[1]!.joinedAt)) this.seat(ws, m!);
    // Extra connections carry no note of whose they are: the relay from before this one would take them for players if it
    // were ever put back. Close them; the game opens new ones by itself.
    for (const [ws, m] of known) if (!m) this.hangUp(ws, 1012, 'restarted');
    this.code = [...this.peers.values()].find((p) => p.meta.room)?.meta.room ?? '';
  }

  get size(): number {
    return this.peers.size;
  }

  private seat(ws: Line, meta: Meta): Peer {
    const now = this.hooks.now();
    // version 1 metadata has no `seen`: the clock starts now
    const p: Peer = { meta, ws, lines: [ws, ...new Array<null>(RELAY.maxLanes).fill(null)], turn: 0, seen: meta.seen ?? now, saved: now, asked: meta.asked ?? 0, flying: new Array<number>(RELAY.maxLanes + 1).fill(0), sentAt: 0, held: new Map() };
    this.peers.set(meta.id, p);
    this.who.set(ws, p);
    return p;
  }

  private save(p: Peer): void {
    p.saved = this.hooks.now();
    p.meta = { ...p.meta, seen: p.seen, asked: p.asked };
    try {
      p.ws.serializeAttachment(p.meta);
    } catch {
      /* closing */
    }
  }

  private get leader(): string | null {
    return this.peers.keys().next().value ?? null;
  }

  private post(ws: Line, packet: unknown): void {
    try {
      ws.send(JSON.stringify(packet));
    } catch {
      /* closing: the close event tidies up */
    }
  }

  // ───────────── coming in ─────────────

  /** Why this player can't come in, or null. */
  refusal(mode: string): { code: number; reason: string; packet: { t: 'error'; code?: string; message: string } } | null {
    if (mode === 'create' && this.size > 0) return { code: 4009, reason: 'Room occupied', packet: { t: 'error', code: 'occupied', message: 'Room code already in use' } };
    if (mode !== 'create' && this.size === 0)
      return { code: 4004, reason: 'Room not found', packet: { t: 'error', message: `Room ${this.code} not found (check the code or make sure the host is still in the room)` } };
    if (this.size >= MAX_PLAYERS) return { code: 4003, reason: 'Room full', packet: { t: 'error', message: `Room ${this.code} is full` } };
    return null;
  }

  /** A player takes a place (ask `refusal` first). */
  join(ws: Line, version = 1): string {
    let id = `p${token(6)}`;
    while (this.peers.has(id)) id = `p${token(6)}`;
    const last = [...this.peers.values()].pop();
    const now = this.hooks.now();
    const p = this.seat(ws, { id, joinedAt: Math.max(now, (last?.meta.joinedAt ?? 0) + 0.001), room: this.code, v: version, key: token(20), seen: now });
    this.save(p);
    const leader = this.leader!;
    const others = [...this.peers.values()].filter((o) => o !== p);
    this.post(ws, { t: 'welcome', id, room: this.code, leader, peers: others.map((o) => o.meta.id), ...(version >= 2 ? { v: RELAY_VERSION, key: p.meta.key, lanes: RELAY.maxLanes } : {}) });
    for (const o of others) this.post(o.ws, { t: 'peerJoin', peer: id, leader });
    this.relist();
    return id;
  }

  /** An extra connection for a player who is already here. False: not one of ours. */
  joinLane(ws: Line, id: string, key: string, lane: number): boolean {
    const p = this.peers.get(id);
    if (!p || !key || p.meta.key !== key || !Number.isInteger(lane) || lane < 1 || lane > RELAY.maxLanes) return false;
    const old = p.lines[lane];
    if (old) {
      this.closed(old); // it opened a new one, so the old one is dead to them
      this.hangUp(old, 1000, 'replaced');
    }
    p.lines[lane] = ws;
    p.flying[lane] = 0;
    this.who.set(ws, p);
    return true;
  }

  // ───────────── messages ─────────────

  message(ws: Line, raw: unknown): void {
    const p = this.who.get(ws);
    if (!p || typeof raw !== 'string' || raw.length > RELAY.maxMessage) return;
    let m: { t?: unknown; to?: unknown; data?: unknown; ts?: unknown; a?: unknown; open?: unknown };
    try {
      m = JSON.parse(raw) as typeof m;
    } catch {
      return;
    }
    if (typeof m !== 'object' || m === null) return;
    const now = this.hooks.now();
    p.seen = now;
    if (p.asked) {
      p.asked = 0;
      this.save(p);
    } else if (now - p.saved > 5000) this.save(p);
    if (Array.isArray(m.a)) this.confirmed(p, m.a);

    const to = typeof m.to === 'string' ? m.to : null;
    switch (m.t) {
      case 'fast':
        if (typeof m.data !== 'string') return;
        this.post(ws, { t: 'ack' }); // on the same line: the line is what it is about
        for (const o of this.peers.values()) if (o !== p && (!to || o.meta.id === to)) this.fast(o, p.meta.id, m.data, now);
        break;
      case 'send':
        if (typeof m.data !== 'string') return;
        for (const o of this.peers.values()) if (o !== p && (!to || o.meta.id === to)) this.post(o.ws, { t: 'msg', from: p.meta.id, data: m.data });
        break;
      case 'ping':
        this.post(p.ws, { t: 'pong', ts: m.ts });
        break;
      case 'room':
        if (p.meta.id !== this.leader || !!p.meta.shut === !m.open) return;
        p.meta.shut = !m.open;
        this.save(p);
        this.relist();
        break;
      case 'leave':
        this.drop(p, 1000, 'left');
        break;
    }
  }

  /** Newest wins: at most a window full on its way to each player, and behind it only the latest from each sender. */
  private fast(o: Peer, from: string, data: string, now: number): void {
    if ((o.meta.v ?? 1) < 2) return this.post(o.ws, { t: 'msg', from, data }); // can't confirm, so nothing to go by
    if (sum(o.flying) >= RELAY.window && now - o.sentAt < RELAY.trickleMs) {
      o.held.set(from, data);
      return;
    }
    o.held.delete(from);
    o.sentAt = now;
    // the line with the fewest on their way; when they are equal, take turns
    let best = -1;
    for (let i = 1; i <= o.lines.length; i++) {
      const k = (o.turn + i) % o.lines.length;
      if (o.lines[k] && (best < 0 || o.flying[k]! < o.flying[best]!)) best = k;
    }
    o.turn = best;
    o.flying[best]!++;
    this.post(o.lines[best]!, { t: 'fast', from, data });
  }

  private confirmed(p: Peer, counts: unknown[]): void {
    counts.forEach((n, i) => {
      if (typeof n === 'number' && n > 0 && i < p.flying.length) p.flying[i] = Math.max(0, p.flying[i]! - n);
    });
    for (const [from, data] of [...p.held]) if (sum(p.flying) < RELAY.window) this.fast(p, from, data, this.hooks.now());
  }

  // ───────────── going ─────────────

  /** The connection closed or broke. Safe to call twice. */
  closed(ws: Line): void {
    const p = this.who.get(ws);
    if (!p) return;
    if (ws === p.ws) return this.drop(p, 1000, 'left');
    this.who.delete(ws);
    const i = p.lines.indexOf(ws);
    if (i > 0) p.lines[i] = null;
    p.flying[i] = 0; // whatever was on it won't be confirmed any more
    this.forget(ws);
  }

  private hangUp(ws: Line, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      /* closed already */
    }
  }

  private forget(ws: Line): void {
    try {
      ws.serializeAttachment(null);
    } catch {
      /* gone already */
    }
  }

  private drop(p: Peer, code: number, reason: string): void {
    if (this.peers.get(p.meta.id) !== p) return;
    const wasLeader = this.leader === p.meta.id;
    this.peers.delete(p.meta.id);
    for (const ws of p.lines) {
      if (!ws) continue;
      this.who.delete(ws);
      this.forget(ws);
      this.hangUp(ws, code, reason);
    }
    const leader = this.leader;
    for (const o of this.peers.values()) {
      o.held.delete(p.meta.id);
      this.post(o.ws, { t: 'peerLeave', peer: p.meta.id });
      if (wasLeader && leader) this.post(o.ws, { t: 'leader', peer: leader });
    }
    this.relist();
  }

  /** Call every `RELAY.tickMs` while anybody is here. */
  tick(): void {
    const now = this.hooks.now();
    for (const p of [...this.peers.values()]) {
      const quiet = now - p.seen;
      if ((p.meta.v ?? 1) < 2) {
        if (quiet >= RELAY.goneOldMs) this.drop(p, 4008, 'silent');
      } else if (quiet >= RELAY.goneMs && p.asked && now - p.asked >= RELAY.answerMs) this.drop(p, 4008, 'silent');
      else if (quiet >= RELAY.askAfterMs && !p.asked) {
        p.asked = now;
        this.save(p);
        this.post(p.ws, { t: 'ping' });
      }
    }
    if (this.size && now - this.listedAt > RELAY.relistMs) this.relist();
  }

  private relist(): void {
    if (!this.code) return;
    this.listedAt = this.hooks.now();
    const host = this.peers.values().next().value;
    this.hooks.list(this.code, host && !host.meta.shut ? this.size : 0);
  }
}
