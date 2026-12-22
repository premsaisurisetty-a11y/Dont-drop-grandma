import Peer, { type DataConnection } from 'peerjs';
import { Emitter, type NetworkTransport, type TransportEvent } from './NetworkTransport';

const ROOM_PREFIX = 'ddg-room-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 5;
const OPEN_TIMEOUT_MS = 12000;
const JOIN_TIMEOUT_MS = 20000;
const PING_PREFIX = '\x00p:';
const PONG_PREFIX = '\x00q:';

const textDecoder = new TextDecoder();
const decodeRaw = (raw: unknown): string | null => {
  if (typeof raw === 'string') return raw;
  if (raw instanceof ArrayBuffer) return textDecoder.decode(raw);
  if (ArrayBuffer.isView(raw)) return textDecoder.decode(raw);
  return null;
};

interface PeerEntry {
  conn: DataConnection;
  joined: boolean;
  latency: number | null;
}

/**
 * Verified reachable STUN servers (PeerJS's default TURN hosts eu-0/us-0.turn.peerjs.com
 * no longer resolve). Optional TURN relay can be configured via Vercel/Vite env vars:
 *   VITE_TURN_URL        (single URL or comma-separated list, e.g. turn:global.relay.metered.ca:443?transport=tcp)
 *   VITE_TURN_USERNAME
 *   VITE_TURN_CREDENTIAL
 */
function buildRtcConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.cloudflare.com:53' },
    { urls: 'stun:stun.l.google.com:3478' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.nextcloud.com:3478' },
  ];
  const turnUrl = (import.meta.env.VITE_TURN_URL as string | undefined)?.trim();
  const username = (import.meta.env.VITE_TURN_USERNAME as string | undefined)?.trim();
  const credential = (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined)?.trim();
  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({
        urls,
        ...(username ? { username } : {}),
        ...(credential ? { credential } : {}),
      });
    }
  }
  return { iceServers, iceCandidatePoolSize: 2 };
}

const randomCode = () => {
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]!;
  return out;
};

const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

const peerErrorMessage = (err: { type?: string; message?: string }, code?: string): string => {
  switch (err.type) {
    case 'peer-unavailable':
      return code ? `Room ${code} not found (check the code or make sure the host is still in the room)` : 'Host is not available';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'Could not reach the multiplayer server — check your connection and try again';
    case 'browser-incompatible':
      return 'Your browser does not support WebRTC multiplayer';
    case 'ssl-unavailable':
      return 'Secure connection unavailable for multiplayer';
    default:
      return err.message || 'Multiplayer connection error';
  }
};

/**
 * PeerJS WebRTC transport (uses 0.peerjs.com signaling + verified STUN servers + optional env TURN).
 * Used for non-Poki builds (e.g. Vercel) so multiplayer works even on networks that block poki.io.
 * Star topology matching MatchManager: host registers `ddg-room-<CODE>` and guests dial it with
 * a single reliable raw DataConnection (avoids dual-RTCPeerConnection races and overhead).
 */
export class PeerJsTransport implements NetworkTransport {
  readonly name = 'peerjs';
  room: string | null = null;
  leader: string | null = null;
  private peer: Peer | null = null;
  private _id = '';
  private peers = new Map<string, PeerEntry>();
  private emitter = new Emitter();
  private pingTimer: number | null = null;
  private isHostPeer = false;

  get id(): string {
    return this._id;
  }

  async connect(): Promise<void> {
    // PeerJS registers the peer ID at creation time (in createRoom/joinRoom).
  }

  async createRoom(): Promise<string> {
    this.cleanup();
    this.isHostPeer = true;
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = randomCode();
      const hostId = ROOM_PREFIX + code;
      try {
        await this.openPeer(hostId);
        this.room = code;
        this.leader = this._id;
        this.attachHostListeners();
        this.startPinging();
        this.emitter.emit({ type: 'leader', peer: this._id });
        return code;
      } catch (e) {
        this.cleanup();
        this.isHostPeer = true;
        if ((e as { type?: string }).type === 'unavailable-id' && attempt < 2) continue;
        throw new Error(peerErrorMessage(e as { type?: string; message?: string }));
      }
    }
    throw new Error('Could not allocate a room code — please try again');
  }

  async joinRoom(rawCode: string): Promise<void> {
    const code = normalizeCode(rawCode);
    if (!code) throw new Error('Enter a room code');
    this.cleanup();
    this.isHostPeer = false;
    try {
      await this.openPeer();
    } catch (e) {
      this.cleanup();
      throw new Error(peerErrorMessage(e as { type?: string; message?: string }, code));
    }
    const peer = this.peer!;
    const hostId = ROOM_PREFIX + code;
    this.room = code;
    this.leader = hostId;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let conn: DataConnection | undefined;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        peer.off('error', onErr);
        if (err) {
          this.cleanup();
          reject(err);
        } else {
          resolve();
        }
      };
      const diag = () => {
        const pc = conn?.peerConnection;
        const ice = pc?.iceConnectionState ?? 'none';
        return `ICE: ${ice}`;
      };
      const timer = window.setTimeout(
        () => done(new Error(`Timed out connecting to room ${code} (${diag()}) — try the same Wi-Fi or check your firewall/NAT`)),
        JOIN_TIMEOUT_MS,
      );
      const onErr = (err: { type?: string; message?: string }) => done(new Error(peerErrorMessage(err, code)));
      peer.on('error', onErr);

      conn = peer.connect(hostId, { label: 'reliable', reliable: true, serialization: 'raw' });
      this.registerConn(hostId, conn, () => done());
      conn.once('error', (err) => done(new Error(peerErrorMessage(err as { type?: string; message?: string }, code))));
      conn.once('close', () => done(new Error(`Could not connect to room ${code} (${diag()}) — check the code and try again`)));
      const watchIce = () => {
        const pc = conn?.peerConnection;
        if (!pc) return;
        pc.addEventListener('iceconnectionstatechange', () => {
          if (pc.iceConnectionState === 'failed') {
            done(new Error(`Direct connection to room ${code} failed (strict NAT/firewall)`));
          }
        });
      };
      watchIce();
    });

    this.attachRuntimeErrorListener();
    this.startPinging();
    this.emitter.emit({ type: 'leader', peer: hostId });
  }

  async quickPlay(): Promise<string> {
    throw new Error('Quick Play is not available on this server. Use Create Room and share the code or invite link.');
  }

  async leaveRoom(): Promise<void> {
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

  latency(peer: string): number | null {
    return this.peers.get(peer)?.latency ?? null;
  }

  on(fn: (e: TransportEvent) => void): () => void {
    return this.emitter.on(fn);
  }

  private openPeer(id?: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const options = { config: buildRtcConfig(), debug: 1 };
      const peer = id ? new Peer(id, options) : new Peer(options);
      this.peer = peer;
      let settled = false;
      const finish = (ok: boolean, val: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        peer.off('open', onOpen);
        peer.off('error', onErr);
        if (ok) resolve(val as string);
        else reject(val);
      };
      const timer = window.setTimeout(
        () => finish(false, { type: 'network', message: 'Could not reach the multiplayer server' }),
        OPEN_TIMEOUT_MS,
      );
      const onOpen = (assignedId: string) => {
        this._id = assignedId;
        finish(true, assignedId);
      };
      const onErr = (err: unknown) => finish(false, err);
      peer.on('open', onOpen);
      peer.on('error', onErr);
    });
  }

  private attachHostListeners(): void {
    const peer = this.peer;
    if (!peer) return;
    peer.on('connection', (conn) => {
      this.registerConn(conn.peer, conn);
    });
    this.attachRuntimeErrorListener();
  }

  private attachRuntimeErrorListener(): void {
    this.peer?.on('error', (err) => {
      const e = err as { type?: string; message?: string };
      if (e.type === 'peer-unavailable') return;
      this.emitter.emit({ type: 'error', message: peerErrorMessage(e, this.room ?? undefined) });
    });
  }

  private registerConn(peerId: string, conn: DataConnection, onOpenExtra?: () => void): void {
    const prev = this.peers.get(peerId);
    if (prev && prev.conn !== conn) prev.conn.close();
    this.peers.set(peerId, { conn, joined: false, latency: null });

    conn.on('open', () => {
      const current = this.peers.get(peerId);
      if (!current || current.conn !== conn) return;
      if (!current.joined) {
        current.joined = true;
        this.emitter.emit({ type: 'peerJoin', peer: peerId });
      }
      onOpenExtra?.();
    });

    conn.on('data', (raw) => {
      const text = decodeRaw(raw);
      if (text === null) return;
      if (text.startsWith(PING_PREFIX)) {
        const ts = text.slice(PING_PREFIX.length);
        this.safeSend(conn, PONG_PREFIX + ts);
        return;
      }
      if (text.startsWith(PONG_PREFIX)) {
        const sent = Number(text.slice(PONG_PREFIX.length));
        const current = this.peers.get(peerId);
        if (current && Number.isFinite(sent)) {
          const rtt = Math.max(0, performance.now() - sent);
          current.latency = current.latency === null ? rtt : current.latency * 0.7 + rtt * 0.3;
        }
        return;
      }
      this.emitter.emit({ type: 'message', peer: peerId, reliable: true, data: text });
    });

    conn.on('close', () => {
      const current = this.peers.get(peerId);
      if (!current || current.conn !== conn) return;
      this.peers.delete(peerId);
      if (current.joined) {
        this.emitter.emit({ type: 'peerLeave', peer: peerId });
        if (!this.isHostPeer && peerId === this.leader) {
          this.emitter.emit({ type: 'error', message: 'Host disconnected — leave the room to start a new game' });
        }
      }
    });
  }

  private safeSend(conn: DataConnection, data: string): void {
    if (!conn.open) return;
    try {
      conn.send(data);
    } catch {
      // DataChannel may be closing; close listener cleans up the peer entry.
    }
  }

  private send(data: string, to?: string): void {
    const targets = to ? [this.peers.get(to)] : [...this.peers.values()];
    for (const entry of targets) {
      if (entry) this.safeSend(entry.conn, data);
    }
  }

  private startPinging(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      const payload = PING_PREFIX + Math.round(performance.now());
      for (const entry of this.peers.values()) {
        this.safeSend(entry.conn, payload);
      }
    }, 2000);
  }

  private cleanup(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const entry of this.peers.values()) entry.conn.close();
    this.peers.clear();
    if (this.peer && !this.peer.destroyed) this.peer.destroy();
    this.peer = null;
    this._id = '';
    this.room = null;
    this.leader = null;
  }
}
