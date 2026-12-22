import { Emitter, type NetworkTransport, type TransportEvent } from '../../src/multiplayer/NetworkTransport';

/** In-memory network for tests: messages are queued and delivered on hub.flush(). */
export class MemoryHub {
  rooms = new Map<string, MemoryTransport[]>();
  queue: (() => void)[] = [];
  dropUnreliable = 0;
  flush(): void {
    while (this.queue.length) this.queue.shift()!();
  }
}

let nextId = 1;

export class MemoryTransport implements NetworkTransport {
  readonly name = 'memory';
  readonly id = `p${nextId++}`;
  room: string | null = null;
  private emitter = new Emitter();
  constructor(private hub: MemoryHub) {}

  get leader(): string | null {
    return this.room ? (this.hub.rooms.get(this.room)?.[0]?.id ?? null) : null;
  }
  private members(): MemoryTransport[] {
    return this.room ? (this.hub.rooms.get(this.room) ?? []) : [];
  }
  async connect(): Promise<void> {}
  async createRoom(): Promise<string> {
    const code = `r${nextId++}`;
    this.hub.rooms.set(code, [this]);
    this.room = code;
    this.emitter.emit({ type: 'leader', peer: this.id });
    return code;
  }
  async joinRoom(code: string): Promise<void> {
    const list = this.hub.rooms.get(code);
    if (!list) throw new Error('no room');
    this.room = code;
    for (const m of list) {
      m.emitter.emit({ type: 'peerJoin', peer: this.id });
      this.emitter.emit({ type: 'peerJoin', peer: m.id });
    }
    list.push(this);
    this.emitter.emit({ type: 'leader', peer: list[0]!.id });
  }
  async quickPlay(): Promise<string> {
    for (const [code, list] of this.hub.rooms) if (list.length < 4) return this.joinRoom(code).then(() => code);
    return this.createRoom();
  }
  async leaveRoom(): Promise<void> {
    const list = this.members();
    const wasLeader = list[0] === this;
    const rest = list.filter((m) => m !== this);
    if (this.room) this.hub.rooms.set(this.room, rest);
    for (const m of rest) m.emitter.emit({ type: 'peerLeave', peer: this.id });
    if (wasLeader && rest[0]) for (const m of rest) m.emitter.emit({ type: 'leader', peer: rest[0].id });
    this.room = null;
  }
  private deliver(data: string, reliable: boolean, to?: string): void {
    for (const m of this.members()) {
      if (m === this || (to && m.id !== to)) continue;
      if (!reliable && Math.random() < this.hub.dropUnreliable) continue;
      const from = this.id;
      this.hub.queue.push(() => m.emitter.emit({ type: 'message', peer: from, reliable, data }));
    }
  }
  sendReliable(data: string, to?: string): void {
    this.deliver(data, true, to);
  }
  sendUnreliable(data: string, to?: string): void {
    this.deliver(data, false, to);
  }
  disconnect(): void {
    void this.leaveRoom();
  }
  latency(): number | null {
    return 0;
  }
  on(fn: (e: TransportEvent) => void): () => void {
    return this.emitter.on(fn);
  }
}
