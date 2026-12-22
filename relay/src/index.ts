/**
 * Cloudflare Worker WebSocket relay for DON'T DROP GRANDMA!
 * Runs entirely on standard port 443 WSS — works across any network (Wi-Fi <-> 4G/5G,
 * strict NAT, school/office firewalls) with zero WebRTC/STUN/TURN setup.
 *
 * Uses SQLite-backed Durable Objects (supported on Cloudflare's free tier, no card needed).
 */

export interface Env {
  ROOMS: DurableObjectNamespace;
  LOBBY: DurableObjectNamespace;
}

const MAX_PLAYERS = 4;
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

const randomId = () => `p${Math.random().toString(36).slice(2, 8)}`;

const randomCode = () => {
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]!;
  return out;
};

interface PeerMeta {
  id: string;
  joinedAt: number;
}

type ClientPacket =
  | { t: 'send'; to?: string; data: string }
  | { t: 'ping'; ts: number }
  | { t: 'leave' };

interface LobbyEntry {
  count: number;
  updatedAt: number;
}

const LOBBY_TTL_MS = 10 * 60 * 1000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS_HEADERS });

    const url = new URL(request.url);
    if (url.pathname === '/health') return json({ ok: true });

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

/** One Durable Object per active room (up to 4 players, WebSocket Hibernation API). */
export class RoomDO {
  private roomCode = '';

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {}

  private listPeers(): { ws: WebSocket; meta: PeerMeta }[] {
    const out: { ws: WebSocket; meta: PeerMeta }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const meta = ws.deserializeAttachment() as PeerMeta | null;
      if (meta) out.push({ ws, meta });
    }
    out.sort((a, b) => a.meta.joinedAt - b.meta.joinedAt);
    return out;
  }

  private safeSend(ws: WebSocket, obj: unknown): void {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
      /* socket already closing */
    }
  }

  private async updateLobby(count: number): Promise<void> {
    if (!this.roomCode) return;
    try {
      const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName('global'));
      await lobby.fetch(
        new Request('https://lobby/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: this.roomCode, count }),
        }),
      );
    } catch {
      /* best effort directory update */
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    this.roomCode = normalizeCode(url.searchParams.get('room'));
    const mode = url.searchParams.get('mode') ?? 'join';
    const peers = this.listPeers();

    if (mode === 'join' && peers.length === 0) {
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      server.accept();
      this.safeSend(server, { t: 'error', message: `Room ${this.roomCode} not found (check the code or make sure the host is still in the room)` });
      server.close(4004, 'Room not found');
      return new Response(null, { status: 101, webSocket: client });
    }

    if (mode === 'create' && peers.length > 0) {
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      server.accept();
      this.safeSend(server, { t: 'error', code: 'occupied', message: 'Room code already in use' });
      server.close(4009, 'Room occupied');
      return new Response(null, { status: 101, webSocket: client });
    }

    if (peers.length >= MAX_PLAYERS) {
      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      server.accept();
      this.safeSend(server, { t: 'error', message: `Room ${this.roomCode} is full` });
      server.close(4003, 'Room full');
      return new Response(null, { status: 101, webSocket: client });
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);

    const id = randomId();
    const meta: PeerMeta = { id, joinedAt: Date.now() + Math.random() * 0.001 };
    server.serializeAttachment(meta);

    const updated = this.listPeers();
    const leader = updated[0]?.meta.id ?? id;

    this.safeSend(server, {
      t: 'welcome',
      id,
      room: this.roomCode,
      leader,
      peers: updated.filter((p) => p.meta.id !== id).map((p) => p.meta.id),
    });

    for (const p of updated) {
      if (p.meta.id !== id) this.safeSend(p.ws, { t: 'peerJoin', peer: id, leader });
    }

    await this.updateLobby(updated.length);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    const sender = ws.deserializeAttachment() as PeerMeta | null;
    if (!sender) return;

    let pkt: ClientPacket;
    try {
      pkt = JSON.parse(message) as ClientPacket;
    } catch {
      return;
    }

    if (pkt.t === 'ping') {
      this.safeSend(ws, { t: 'pong', ts: pkt.ts });
      return;
    }
    if (pkt.t === 'leave') {
      try {
        ws.close(1000, 'left');
      } catch {
        /* already closed */
      }
      await this.handleDisconnect(ws);
      return;
    }
    if (pkt.t === 'send') {
      const out = { t: 'msg', from: sender.id, data: pkt.data };
      for (const p of this.listPeers()) {
        if (p.meta.id === sender.id) continue;
        if (pkt.to && p.meta.id !== pkt.to) continue;
        this.safeSend(p.ws, out);
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    const sender = ws.deserializeAttachment() as PeerMeta | null;
    if (!sender) return;
    const prevPeers = this.listPeers();
    const prevLeader = prevPeers[0]?.meta.id ?? null;
    // Clear attachment so duplicate close/error events are idempotent.
    ws.serializeAttachment(null);

    const remaining = prevPeers.filter((p) => p.meta.id !== sender.id);
    const leader = remaining[0]?.meta.id ?? null;
    const leaderChanged = leader !== null && leader !== prevLeader;

    for (const p of remaining) {
      this.safeSend(p.ws, { t: 'peerLeave', peer: sender.id });
      if (leaderChanged && leader) this.safeSend(p.ws, { t: 'leader', peer: leader });
    }

    await this.updateLobby(remaining.length);
  }
}
