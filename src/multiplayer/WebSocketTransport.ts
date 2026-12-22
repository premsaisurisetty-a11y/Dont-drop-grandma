import { Emitter, type NetworkTransport, type TransportEvent } from './NetworkTransport';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 5;
const CONNECT_TIMEOUT_MS = 12000;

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
  | { t: 'welcome'; id: string; room: string; leader: string; peers: string[] }
  | { t: 'peerJoin'; peer: string; leader: string }
  | { t: 'peerLeave'; peer: string }
  | { t: 'leader'; peer: string }
  | { t: 'msg'; from: string; data: string }
  | { t: 'pong'; ts: number }
  | { t: 'error'; code?: string; message: string };

/**
 * Pure WebSocket relay transport over standard port 443 WSS (backed by Cloudflare Workers + Durable Objects).
 * Works across any network (Wi-Fi <-> 4G/5G, symmetric NAT, strict firewalls) with zero WebRTC/STUN/TURN,
 * supports Quick Play, and supports full host migration.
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

  sendUnreliable(data: string, to?: string): void {
    this.send(data, to);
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
    const url = `${this.wsBase}/ws?room=${encodeURIComponent(code)}&mode=${mode}`;

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;

      const fail = (err: Error & { code?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.cleanup();
        reject(err);
      };

      const timer = window.setTimeout(
        () => fail(new Error('Could not reach the multiplayer server — check your connection and try again')),
        CONNECT_TIMEOUT_MS,
      );

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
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
            clearTimeout(timer);
            this.startPinging();
            resolve();
          }
          this.emitter.emit({ type: 'leader', peer: pkt.leader });
          for (const p of pkt.peers) this.emitter.emit({ type: 'peerJoin', peer: p });
          return;
        }

        this.handlePacket(pkt);
      });

      ws.addEventListener('error', () => {
        if (!settled) fail(new Error('Could not reach the multiplayer server — check your connection and try again'));
        else this.emitter.emit({ type: 'error', message: 'Lost connection to multiplayer server' });
      });

      ws.addEventListener('close', () => {
        if (!settled) fail(new Error(`Could not connect to room ${code}`));
        else if (this.ws === ws) {
          this.cleanup();
          this.emitter.emit({ type: 'error', message: 'Disconnected from multiplayer server' });
        }
      });
    });
  }

  private handlePacket(pkt: ServerPacket): void {
    switch (pkt.t) {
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
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(to ? { t: 'send', to, data } : { t: 'send', data }));
    } catch {
      /* closing socket */
    }
  }

  private startPinging(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      try {
        ws.send(JSON.stringify({ t: 'ping', ts: Math.round(performance.now()) }));
      } catch {
        /* closing socket */
      }
    }, 2000);
  }

  private cleanup(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    const ws = this.ws;
    this.ws = null;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      try {
        ws.close(1000, 'bye');
      } catch {
        /* ignore */
      }
    }
    this._id = '';
    this.room = null;
    this.leader = null;
    this.rttMs = null;
  }
}
