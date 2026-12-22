import { Network } from '@poki/netlib';
import { Emitter, type NetworkTransport, type TransportEvent } from './NetworkTransport';

/**
 * Poki Netlib (WebRTC peer-to-peer, free signalling + TURN by Poki).
 * Only methods present in @poki/netlib 0.0.21's type definitions are used:
 * Network(gameID), on('ready'|'connected'|'disconnected'|'message'|'leader'|...),
 * create(), join(), joinOrCreate(), leave(), close(), send(), broadcast(), peers, id, currentLobby, currentLeader.
 * Bundle Netlib with the game so an open tab can use multiplayer after a deploy.
 */
export class NetlibTransport implements NetworkTransport {
  readonly name = 'netlib';
  private net: Network | null = null;
  private emitter = new Emitter();

  constructor(private gameId: string) {}

  get id(): string {
    return this.net?.id ?? '';
  }
  get room(): string | null {
    return this.net?.currentLobby ?? null;
  }
  get leader(): string | null {
    return this.net?.currentLeader ?? null;
  }

  async connect(): Promise<void> {
    if (this.net) return;
    const net = new Network(this.gameId);
    this.net = net;
    const emit = (e: TransportEvent) => this.emitter.emit(e);
    net.on('connected', (peer) => emit({ type: 'peerJoin', peer: peer.id }));
    net.on('disconnected', (peer) => emit({ type: 'peerLeave', peer: peer.id }));
    net.on('leader', (leader) => emit({ type: 'leader', peer: leader }));
    net.on('message', (peer, channel, data) => {
      if (typeof data === 'string') emit({ type: 'message', peer: peer.id, reliable: channel === 'reliable', data });
    });
    net.on('failed', () => emit({ type: 'error', message: 'Connection to a player failed' }));
    net.on('signalingerror', (e) => emit({ type: 'error', message: `Matchmaking error: ${e.message}` }));
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        net.close('timeout');
        if (this.net === net) this.net = null;
        reject(new Error('Could not reach the matchmaking server'));
      }, 12000);
      net.once('ready', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  async createRoom(): Promise<string> {
    const code = await this.net!.create({ public: true, maxPlayers: 4, codeFormat: 'short' });
    if (!code) throw new Error('Could not create a room on the matchmaking server');
    return code;
  }

  async joinRoom(code: string): Promise<void> {
    const clean = code.trim();
    if (!clean) throw new Error('Enter a room code');
    const info = await this.net!.join(clean);
    if (!info) throw new Error(`Room ${clean} not found`);
  }

  async quickPlay(): Promise<string> {
    const info = await this.net!.joinOrCreate({ maxPlayers: 4, codeFormat: 'short' });
    return info?.code ?? this.net!.currentLobby ?? '';
  }

  async leaveRoom(): Promise<void> {
    if (this.net?.currentLobby) await this.net.leave();
  }

  sendReliable(data: string, to?: string): void {
    if (!this.net) return;
    if (to) this.net.send('reliable', to, data);
    else this.net.broadcast('reliable', data);
  }

  sendUnreliable(data: string, to?: string): void {
    if (!this.net) return;
    if (to) this.net.send('unreliable', to, data);
    else this.net.broadcast('unreliable', data);
  }

  disconnect(): void {
    this.net?.close('bye');
    this.net = null;
  }

  latency(peer: string): number | null {
    const p = this.net?.peers.get(peer);
    return p ? p.latency.average : null;
  }

  on(fn: (e: TransportEvent) => void): () => void {
    return this.emitter.on(fn);
  }
}
