/**
 * Cloudflare Worker WebSocket relay for DON'T DROP GRANDMA!
 * Runs entirely on standard port 443 WSS — works across any network (Wi-Fi <-> 4G/5G,
 * strict NAT, school/office firewalls) with zero WebRTC/STUN/TURN setup.
 *
 * Uses SQLite-backed Durable Objects (supported on Cloudflare's free tier, no card needed).
 */

import { MAX_PLAYERS, RELAY, RELAY_VERSION, Room } from './room';

export interface Env {
  ROOMS: DurableObjectNamespace;
  LOBBY: DurableObjectNamespace;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 5;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });

const normalizeCode = (raw: string | null) =>
  (raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

const randomCode = () => {
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]!;
  return out;
};

interface LobbyEntry {
  count: number;
  updatedAt: number;
}

const LOBBY_TTL_MS = 10 * 60 * 1000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS_HEADERS });

    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true, version: RELAY_VERSION });

    if (url.pathname === '/quick') {
      const lobby = env.LOBBY.get(env.LOBBY.idFromName('global'));
      const res = await lobby.fetch(new Request('https://lobby/find'));
      const data = (await res.json()) as { code: string | null };
      if (data.code) return json({ code: data.code, created: false });
      return json({ code: randomCode(), created: true });
    }

    if (url.pathname === '/ws') {
      const upgrade = request.headers.get('Upgrade');
      if (upgrade?.toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
      const code = normalizeCode(url.searchParams.get('room'));
      if (!code || code.length < 3 || code.length > 8) return new Response('Invalid room code', { status: 400 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      const roomUrl = new URL(request.url);
      roomUrl.searchParams.set('room', code);
      return stub.fetch(new Request(roomUrl.toString(), request));
    }

    return new Response('DON\'T DROP GRANDMA relay', { status: 200, headers: CORS_HEADERS });
  },
};

/** Global lightweight room directory for Quick Play. */
export class LobbyDO {
  private rooms = new Map<string, LobbyEntry>();

  constructor(private ctx: DurableObjectState) {
    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<[string, LobbyEntry][]>('rooms');
      if (saved) this.rooms = new Map(saved);
    });
  }

  private prune(): void {
    const cutoff = Date.now() - LOBBY_TTL_MS;
    for (const [code, entry] of this.rooms) {
      if (entry.updatedAt < cutoff || entry.count <= 0) this.rooms.delete(code);
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    this.prune();

    if (url.pathname === '/find') {
      for (const [code, entry] of this.rooms) {
        if (entry.count > 0 && entry.count < MAX_PLAYERS) return json({ code });
      }
      return json({ code: null });
    }

    if (url.pathname === '/update' && request.method === 'POST') {
      const { code, count } = (await request.json()) as { code: string; count: number };
      if (count > 0 && count < MAX_PLAYERS) this.rooms.set(code, { count, updatedAt: Date.now() });
      else this.rooms.delete(code);
      await this.ctx.storage.put('rooms', [...this.rooms.entries()]);
      return json({ ok: true });
    }

    return json({ error: 'Not found' }, 404);
  }
}

/** One Durable Object per active room (up to 4 players, WebSocket Hibernation API). What a room does is in room.ts. */
export class RoomDO {
  private room: Room;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    this.room = new Room({ now: () => Date.now(), list: (code, count) => this.ctx.waitUntil(this.updateLobby(code, count)) }, this.ctx.getWebSockets());
    this.watch();
  }

  /** Look around every 2 s while anybody is here; an empty room costs nothing. */
  private watch(): void {
    if (this.room.size && this.timer === null)
      this.timer = setInterval(() => {
        this.room.tick();
        this.watch();
      }, RELAY.tickMs);
    else if (!this.room.size && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async updateLobby(code: string, count: number): Promise<void> {
    try {
      const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName('global'));
      await lobby.fetch(
        new Request('https://lobby/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, count }),
        }),
      );
    } catch {
      /* best effort directory update */
    }
  }

  async fetch(request: Request): Promise<Response> {
    const q = new URL(request.url).searchParams;
    this.room.code = normalizeCode(q.get('room'));
    const mode = q.get('mode') ?? 'join';
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];

    if (mode === 'lane') {
      this.ctx.acceptWebSocket(server);
      if (!this.room.joinLane(server, q.get('peer') ?? '', q.get('key') ?? '', Number(q.get('lane')))) server.close(4001, 'Not in this room');
      return new Response(null, { status: 101, webSocket: client });
    }

    const no = this.room.refusal(mode);
    if (no) {
      server.accept();
      server.send(JSON.stringify(no.packet));
      server.close(no.code, no.reason);
      return new Response(null, { status: 101, webSocket: client });
    }

    this.ctx.acceptWebSocket(server);
    this.room.join(server, Number(q.get('v')) >= 2 ? 2 : 1);
    this.watch();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    this.room.message(ws, message);
    this.watch();
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.room.closed(ws);
    this.watch();
    try {
      // finish the closing handshake (Cloudflare asks for this before compatibility date 2026-04-07)
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
      else ws.close();
    } catch {
      /* already closed from our side */
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.room.closed(ws);
    this.watch();
  }
}
