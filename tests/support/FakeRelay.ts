import { Room, type Line } from '../../relay/src/room';

type Listener = (ev: { data?: string }) => void;

/** One WebSocket connection between a player's browser and the relay. Both ends run the real code. */
export class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = FakeSocket.CONNECTING;
  bufferedAmount = 0;
  /** no signal: nothing arrives in either direction, and nobody is told */
  cut = false;
  /** what waits because of `held` (a lost packet: TCP holds back everything behind it) */
  private upBox: string[] | null = null;
  private downBox: string[] | null = null;
  readonly query: URLSearchParams;
  private listeners = new Map<string, Listener[]>();
  readonly server: ServerEnd;

  constructor(url: string) {
    this.query = new URL(url).searchParams;
    this.server = new ServerEnd(this);
    relay.sockets.push(this);
    queueMicrotask(() => relay.arrive(this));
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  fire(type: string, data?: string): void {
    for (const f of this.listeners.get(type) ?? []) f({ data });
  }
  send(data: string): void {
    if (this.readyState !== FakeSocket.OPEN) throw new Error('not open');
    if (this.cut) return;
    if (this.upBox) this.upBox.push(data);
    else relay.room(this).message(this.server, data);
  }
  close(): void {
    if (this.readyState >= FakeSocket.CLOSING) return;
    this.readyState = FakeSocket.CLOSED;
    if (this.cut) return;
    relay.room(this).closed(this.server);
    this.server.closedWith ??= 1000; // index.ts finishes the closing handshake
  }
  /** hold back what is sent from now on, in one or both directions */
  hold(up: boolean, down: boolean): void {
    if (up) this.upBox ??= [];
    if (down) this.downBox ??= [];
  }
  /** the lost packet came through: everything behind it arrives at once, in order */
  release(): void {
    const [up, down] = [this.upBox ?? [], this.downBox ?? []];
    this.upBox = this.downBox = null;
    for (const d of up) relay.room(this).message(this.server, d);
    for (const d of down) this.fire('message', d);
  }
  get waiting(): string[] {
    return this.downBox ?? [];
  }
  deliver(data: string): void {
    if (this.cut || this.readyState !== FakeSocket.OPEN) return;
    if (this.downBox) this.downBox.push(data);
    else this.fire('message', data);
  }
}

class ServerEnd implements Line {
  sent: string[] = [];
  closedWith: number | null = null;
  private attachment = 'null';
  constructor(private far: FakeSocket) {}
  send(data: string): void {
    if (this.closedWith !== null) throw new Error('closed');
    this.sent.push(data);
    this.far.deliver(data);
  }
  close(code = 1005): void {
    if (this.closedWith !== null) return;
    this.closedWith = code;
    if (!this.far.cut && this.far.readyState < FakeSocket.CLOSING) {
      this.far.readyState = FakeSocket.CLOSED;
      this.far.fire('close');
    }
  }
  serializeAttachment(v: unknown): void {
    this.attachment = JSON.stringify(v ?? null);
  }
  deserializeAttachment(): unknown {
    return JSON.parse(this.attachment);
  }
}

/** What relay/src/index.ts does around the rooms. */
export const relay = {
  rooms: new Map<string, Room>(),
  sockets: [] as FakeSocket[],
  listed: new Map<string, number>(),
  /** pretend to be the relay from before 27 December 2026: says nothing of versions, knows none of the new packets */
  old: false,
  /** connections go nowhere */
  down: false,
  reset(): void {
    this.rooms.clear();
    this.sockets = [];
    this.listed.clear();
    this.old = this.down = false;
  },
  hooks() {
    return { now: () => Date.now(), list: (code: string, n: number) => void this.listed.set(code, n) };
  },
  room(s: FakeSocket): Room {
    const code = s.query.get('room')!;
    let r = this.rooms.get(code);
    if (!r) {
      this.rooms.set(code, (r = new Room(this.hooks())));
      r.code = code;
    }
    return r;
  },
  arrive(s: FakeSocket): void {
    if (this.down) return;
    const room = this.room(s);
    const mode = s.query.get('mode')!;
    s.readyState = FakeSocket.OPEN;
    s.fire('open');
    if (mode === 'lane') {
      if (!room.joinLane(s.server, s.query.get('peer') ?? '', s.query.get('key') ?? '', Number(s.query.get('lane')))) s.server.close(4001);
      return;
    }
    const no = room.refusal(mode);
    if (no) {
      s.server.send(JSON.stringify(no.packet));
      s.server.close(no.code);
    } else room.join(s.server, !this.old && Number(s.query.get('v')) >= 2 ? 2 : 1);
  },
  tick(): void {
    for (const r of this.rooms.values()) r.tick();
  },
  /** Cloudflare restarted the object: memory gone, connections and what was saved with them still there */
  restart(): void {
    for (const code of [...this.rooms.keys()]) this.rooms.set(code, new Room(this.hooks(), this.sockets.filter((s) => s.query.get('room') === code && s.server.closedWith === null && (s.cut || s.readyState === FakeSocket.OPEN)).map((s) => s.server)));
  },
};
