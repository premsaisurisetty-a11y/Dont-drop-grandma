import { Emitter, type NetworkTransport, type TransportEvent } from './NetworkTransport';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 5;
const CONNECT_TIMEOUT_MS = 12000;
const CONNECT_CHECK_MS = 250;
const PING_EVERY_MS = 2000;
/** The relay answers every ping, so this much silence means our own connection is dead, whatever the browser thinks. */
const SILENT_MS = 15000;
/** Newest-wins messages on their way to the relay at most (1.5 s of snapshots); behind them only the latest one waits. */
const WINDOW = 30;
/** A full window still lets one through this often, so a lost confirmation can never stop us for good. */
const TRICKLE_MS = 1000;
/** Older relays confirm nothing: then the browser's own queue is all there is to go by. */
const BACKLOG_BYTES = 16000;
const LANE_RETRY_MS = 5000;

const randomCode = () => {
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]!;
  return out;
};

const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

const toHttpBase = (raw: string): string => {
  const clean = raw.trim().replace(/\/+$/, '');
  if (clean.startsWith('wss://')) return `https://${clean.slice(6)}`;
  if (clean.startsWith('ws://')) return `http://${clean.slice(5)}`;
  if (clean.startsWith('https://') || clean.startsWith('http://')) return clean;
  return `https://${clean}`;
};

const toWsBase = (httpBase: string): string =>
  httpBase.startsWith('https://') ? `wss://${httpBase.slice(8)}` : `ws://${httpBase.slice(7)}`;

type ServerPacket =
  | { t: 'welcome'; id: string; room: string; leader: string; peers: string[]; v?: number; key?: string; lanes?: number }
  | { t: 'peerJoin'; peer: string; leader: string }
  | { t: 'peerLeave'; peer: string }
  | { t: 'leader'; peer: string }
  | { t: 'msg'; from: string; data: string }
  | { t: 'pong'; ts: number }
  // from relay version 2 on
  | { t: 'fast'; from: string; data: string }
  | { t: 'ack' }
  | { t: 'ping' }
  | { t: 'error'; code?: string; message: string };

/**
 * Pure WebSocket relay transport over standard port 443 WSS (backed by Cloudflare Workers + Durable Objects).
 * Works across any network (Wi-Fi <-> 4G/5G, symmetric NAT, strict firewalls) with zero WebRTC/STUN/TURN,
 * supports Quick Play, and supports full host migration.
 *
 * TCP delivers in order, so one lost packet holds up everything behind it. With a version 2 relay, snapshots and key
 * presses therefore go over whichever of three connections has the fewest on their way, and only the newest one waits
 * when all are full (docs/RELAY.md). With an older relay everything goes over the one connection, as before.
 */
export class WebSocketTransport implements NetworkTransport {
  readonly name = 'ws';
  room: string | null = null;
  leader: string | null = null;
  private _id = '';
  private ws: WebSocket | null = null;
  private emitter = new Emitter();
  private pingTimer: number | null = null;
  private rttMs: number | null = null;
  /** when the relay was last heard on the main connection, which carries all that matters, and when we last looked */
  private heard = 0;
  private looked = 0;
  // version 2 only
  private key: string | null = null;
  /** 0 is the main connection, then the extra ones */
  private lines: (WebSocket | null)[] = [];
  private laneTimer: number | null = null;
  private turn = 0;
  /** newest-wins messages the relay hasn't confirmed, and those we haven't confirmed to it, by line */
  private flying: number[] = [];
  private got: number[] = [];
  private fastAt = 0;
  private held = new Map<string, string>();
  private readonly httpBase: string;
  private readonly wsBase: string;

  constructor(relayUrl: string) {
    this.httpBase = toHttpBase(relayUrl);
    this.wsBase = toWsBase(this.httpBase);
  }

  get id(): string {
    return this._id;
  }

  async connect(): Promise<void> {
    // Connection is opened per-room in createRoom / joinRoom / quickPlay.
  }

  async createRoom(): Promise<string> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = randomCode();
      try {
        await this.openRoom(code, 'create');
        return code;
      } catch (e) {
        if ((e as { code?: string }).code === 'occupied' && attempt < 2) continue;
        throw e;
      }
    }
    throw new Error('Could not allocate a room code — please try again');
  }

  async joinRoom(rawCode: string): Promise<void> {
    const code = normalizeCode(rawCode);
    if (!code) throw new Error('Enter a room code');
    await this.openRoom(code, 'join');
  }

  async quickPlay(): Promise<string> {
    const res = await fetch(`${this.httpBase}/quick`);
    if (!res.ok) throw new Error('Could not reach the multiplayer server');
    const data = (await res.json()) as { code: string; created: boolean };
    if (!data.created) {
      try {
        await this.openRoom(data.code, 'join');
        return data.code;
      } catch {
        // Room filled or closed between lookup and join; fall through to create a new one.
      }
    }
    return this.createRoom();
  }

  async leaveRoom(): Promise<void> {
    const ws = this.ws;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ t: 'leave' }));
      } catch {
        /* ignore */
      }
    }
    this.cleanup();
  }

  sendReliable(data: string, to?: string): void {
    this.send(data, to);
  }

  /** Newest wins: an older one that is still waiting is replaced, never queued. */
  sendUnreliable(data: string, to?: string): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (this.key === null) {
      if (ws.bufferedAmount < BACKLOG_BYTES) this.send(data, to);
      return;
    }
    const now = performance.now();
    if (this.inFlight >= WINDOW && now - this.fastAt < TRICKLE_MS) {
      this.held.set(to ?? '', data);
      return;
    }
    this.held.delete(to ?? '');
    this.fastAt = now;
    // the line with the fewest on their way (one that is held up by a lost packet keeps its count); when equal, take turns
    let best = -1;
    for (let i = 1; i <= this.lines.length; i++) {
      const k = (this.turn + i) % this.lines.length;
      if (this.lines[k]?.readyState === WebSocket.OPEN && (best < 0 || this.flying[k]! < this.flying[best]!)) best = k;
    }
    this.turn = best;
    this.flying[best]!++;
    this.post(this.lines[best]!, to ? { t: 'fast', to, data } : { t: 'fast', data });
  }

  private get inFlight(): number {
    return this.flying.reduce((a, b) => a + b, 0);
  }

  /** Host: is there a place left at the table? Quick Play only sends people to rooms that have one. */
  setOpen(open: boolean): void {
    if (this.key !== null && this.ws) this.post(this.ws, { t: 'room', open });
  }

  disconnect(): void {
    this.cleanup();
  }

  latency(): number | null {
    return this.rttMs;
  }

  on(fn: (e: TransportEvent) => void): () => void {
    return this.emitter.on(fn);
  }

  private openRoom(code: string, mode: 'create' | 'join'): Promise<void> {
    this.cleanup();
    const url = `${this.wsBase}/ws?room=${encodeURIComponent(code)}&mode=${mode}&v=2`;

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;

      const fail = (err: Error & { code?: string }) => {
        if (settled) return;
        settled = true;
        clearInterval(timer);
        this.cleanup();
        reject(err);
      };

      // Only time in which the page was running counts. An invite link joins while the scene is still being built, and on a
      // slow phone that can block everything for longer than the limit, with the relay's answer waiting all along.
      let waited = 0;
      let looked = performance.now();
      const timer = window.setInterval(() => {
        const now = performance.now();
        waited += Math.min(now - looked, 2 * CONNECT_CHECK_MS);
        looked = now;
        if (waited >= CONNECT_TIMEOUT_MS) fail(new Error('Could not reach the multiplayer server — check your connection and try again'));
      }, CONNECT_CHECK_MS);

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        this.heard = performance.now();
        let pkt: ServerPacket;
        try {
          pkt = JSON.parse(ev.data) as ServerPacket;
        } catch {
          return;
        }

        if (pkt.t === 'error') {
          const err = new Error(pkt.message) as Error & { code?: string };
          err.code = pkt.code;
          if (!settled) fail(err);
          else this.emitter.emit({ type: 'error', message: pkt.message });
          return;
        }

        if (pkt.t === 'welcome') {
          this._id = pkt.id;
          this.room = pkt.room;
          this.leader = pkt.leader;
          if (!settled) {
            settled = true;
            clearInterval(timer);
            this.startPinging();
            if ((pkt.v ?? 1) >= 2 && pkt.key) {
              this.key = pkt.key;
              this.lines = [ws, ...new Array<null>(Math.min(4, pkt.lanes ?? 0)).fill(null)];
              this.flying = this.lines.map(() => 0);
              this.got = this.lines.map(() => 0);
              this.openLanes();
            }
            resolve();
          }
          this.emitter.emit({ type: 'leader', peer: pkt.leader });
          for (const p of pkt.peers) this.emitter.emit({ type: 'peerJoin', peer: p });
          return;
        }

        this.handlePacket(pkt, 0);
      });

      ws.addEventListener('error', () => {
        if (!settled) fail(new Error('Could not reach the multiplayer server — check your connection and try again'));
        else if (this.ws === ws) this.lost('Lost connection to multiplayer server');
      });

      ws.addEventListener('close', () => {
        if (!settled) fail(new Error(`Could not connect to room ${code}`));
        else if (this.ws === ws) this.lost('Disconnected from multiplayer server');
      });
    });
  }

  /** Our connection is gone. Said once, however many ways the browser tells us. */
  private lost(message: string): void {
    this.cleanup();
    this.emitter.emit({ type: 'error', message });
  }

  /** The extra connections. The game never depends on them: what can't go over one goes over another. */
  private openLanes(): void {
    this.lines.forEach((line, i) => {
      if (line || this.key === null || !this.room) return;
      const ws = new WebSocket(`${this.wsBase}/ws?room=${encodeURIComponent(this.room)}&mode=lane&v=2&peer=${encodeURIComponent(this._id)}&key=${encodeURIComponent(this.key)}&lane=${i}`);
      this.lines[i] = ws;
      ws.addEventListener('message', (ev) => {
        if (this.lines[i] !== ws || typeof ev.data !== 'string') return;
        try {
          this.handlePacket(JSON.parse(ev.data) as ServerPacket, i);
        } catch {
          /* not for us */
        }
      });
      ws.addEventListener('close', () => {
        if (this.lines[i] !== ws) return;
        this.lines[i] = null;
        this.flying[i] = this.got[i] = 0; // whatever was on it won't be confirmed any more
        this.laneTimer ??= window.setTimeout(() => {
          this.laneTimer = null;
          this.openLanes();
        }, LANE_RETRY_MS);
      });
    });
  }

  private handlePacket(pkt: ServerPacket, line: number): void {
    switch (pkt.t) {
      case 'fast':
        this.got[line]!++;
        this.emitter.emit({ type: 'message', peer: pkt.from, reliable: false, data: pkt.data });
        break;
      case 'ack':
        this.flying[line] = Math.max(0, this.flying[line]! - 1);
        for (const [to, data] of [...this.held]) if (this.inFlight < WINDOW) this.sendUnreliable(data, to || undefined);
        break;
      case 'ping': // "are you there?" Answered from the message itself, because a hidden tab's timers hardly run
        if (this.ws) this.post(this.ws, { t: 'pong' });
        break;
      case 'peerJoin':
        this.leader = pkt.leader;
        this.emitter.emit({ type: 'peerJoin', peer: pkt.peer });
        break;
      case 'peerLeave':
        this.emitter.emit({ type: 'peerLeave', peer: pkt.peer });
        break;
      case 'leader':
        this.leader = pkt.peer;
        this.emitter.emit({ type: 'leader', peer: pkt.peer });
        break;
      case 'msg':
        this.emitter.emit({ type: 'message', peer: pkt.from, reliable: true, data: pkt.data });
        break;
      case 'pong': {
        const rtt = Math.max(0, performance.now() - pkt.ts);
        this.rttMs = this.rttMs === null ? rtt : this.rttMs * 0.7 + rtt * 0.3;
        break;
      }
    }
  }

  private send(data: string, to?: string): void {
    const ws = this.ws;
    if (ws) this.post(ws, to ? { t: 'send', to, data } : { t: 'send', data });
  }

  private post(ws: WebSocket, packet: Record<string, unknown>): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    try {
      const news = this.got.some((n) => n > 0);
      ws.send(JSON.stringify(news ? { ...packet, a: this.got } : packet)); // a: "that many more have arrived", by line
      if (news) this.got.fill(0);
    } catch {
      /* closing socket */
    }
  }

  private startPinging(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.heard = this.looked = performance.now();
    this.pingTimer = window.setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const now = performance.now();
      if (now - this.looked > 2 * PING_EVERY_MS) this.heard = now; // our own page was asleep: give the relay a fresh start
      this.looked = now;
      if (now - this.heard > SILENT_MS) return this.lost('Lost connection to multiplayer server');
      this.post(ws, { t: 'ping', ts: Math.round(now) });
    }, PING_EVERY_MS);
  }

  private cleanup(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.laneTimer !== null) {
      clearTimeout(this.laneTimer);
      this.laneTimer = null;
    }
    const lines = this.lines.length ? this.lines : [this.ws]; // the lines include the main one once there are several
    this.ws = null;
    this.lines = [];
    this.key = null;
    this.flying = [];
    this.got = [];
    this.held.clear();
    for (const ws of lines) {
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        try {
          ws.close(1000, 'bye');
        } catch {
          /* ignore */
        }
      }
    }
    this._id = '';
    this.room = null;
    this.leader = null;
    this.rttMs = null;
  }
}
