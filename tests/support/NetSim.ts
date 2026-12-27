import { Emitter, type NetworkTransport, type TransportEvent } from '../../src/multiplayer/NetworkTransport';
import { mulberry32 } from './sim';

/** What the line between two players is like. Every time here is ONE WAY: a reply takes twice as long. */
export interface Line {
  /** milliseconds for a message to arrive, one way */
  oneWayMs: number;
  /** each message takes up to this much longer (ms, one way) */
  jitterMs?: number;
  /** part of the messages lost on the way, 0..1 */
  loss?: number;
  /**
   * PeerJS and the relay carry everything on one ordered, reliable channel: a lost message is sent again and
   * everything behind it waits. Netlib has a second channel for snapshots and inputs that just drops them.
   */
  oneOrderedChannel?: boolean;
}

interface Post {
  at: number;
  order: number;
  run: () => void;
}

/** A room on a simulated network, in simulated time: the same seed gives the same run, message for message. */
export class NetSim {
  now = 0; // ms
  members: SimTransport[] = [];
  bytes = new Map<string, { sent: number; received: number; messages: number }>();
  private posts: Post[] = [];
  private order = 0;
  private rng: () => number;
  /** nothing gets through to or from these players */
  cut = new Set<string>();

  constructor(public line: Line, seed = 1) {
    this.rng = mulberry32(seed);
  }

  count(id: string) {
    let c = this.bytes.get(id);
    if (!c) this.bytes.set(id, (c = { sent: 0, received: 0, messages: 0 }));
    return c;
  }

  carry(from: SimTransport, to: SimTransport, reliable: boolean, data: string): void {
    const L = this.line;
    const ordered = reliable || !!L.oneOrderedChannel;
    this.count(from.id).sent += data.length;
    this.count(from.id).messages++;
    let at = this.now + L.oneWayMs + this.rng() * (L.jitterMs ?? 0);
    const down = this.cut.has(from.id) || this.cut.has(to.id);
    if (!ordered && (down || this.rng() < (L.loss ?? 0))) return;
    // each try on a reliable channel costs a round trip and a little patience before it is sent again
    if (ordered) while (this.rng() < (L.loss ?? 0)) at += 2 * L.oneWayMs + 50;
    const lane = `${from.id}>${to.id}`;
    if (ordered) this.lanes.set(lane, (at = Math.max(at, this.lanes.get(lane) ?? 0)));
    const deliver = () => {
      if (ordered && (this.cut.has(from.id) || this.cut.has(to.id))) this.posts.push({ at: this.now + 50, order: this.order++, run: deliver });
      else {
        this.count(to.id).received += data.length;
        to.emit({ type: 'message', peer: from.id, reliable, data });
      }
    };
    this.posts.push({ at, order: this.order++, run: deliver });
  }
  private lanes = new Map<string, number>();

  /** Let time pass and deliver what is due, in order. */
  advance(ms: number): void {
    this.now += ms;
    for (;;) {
      const due = this.posts.filter((p) => p.at <= this.now);
      if (!due.length) return;
      this.posts = this.posts.filter((p) => p.at > this.now);
      due.sort((a, b) => a.at - b.at || a.order - b.order).forEach((p) => p.run());
    }
  }

  leave(t: SimTransport): void {
    const wasLeader = this.members[0] === t;
    this.members = this.members.filter((m) => m !== t);
    for (const m of this.members) m.emit({ type: 'peerLeave', peer: t.id });
    if (wasLeader && this.members[0]) for (const m of this.members) m.emit({ type: 'leader', peer: this.members[0]!.id });
  }
}

let nextId = 1;
export class SimTransport extends Emitter implements NetworkTransport {
  readonly name = 'simulated';
  readonly id = `s${nextId++}`;
  room: string | null = null;
  constructor(private net: NetSim) {
    super();
  }
  get leader(): string | null {
    return this.net.members[0]?.id ?? null;
  }
  async connect(): Promise<void> {}
  async createRoom(): Promise<string> {
    this.net.members = [this];
    return (this.room = 'SIM');
  }
  async joinRoom(): Promise<void> {
    if (this.net.members.length >= 4) throw new Error('Room SIM is full');
    this.room = 'SIM';
    for (const m of this.net.members) {
      m.emit({ type: 'peerJoin', peer: this.id });
      this.emit({ type: 'peerJoin', peer: m.id });
    }
    this.net.members.push(this);
  }
  async quickPlay(): Promise<string> {
    if (!this.net.members.length) return this.createRoom();
    await this.joinRoom();
    return 'SIM';
  }
  async leaveRoom(): Promise<void> {
    if (this.room) this.net.leave(this);
    this.room = null;
  }
  private post(data: string, reliable: boolean, to?: string): void {
    if (!this.room) return;
    for (const m of this.net.members) if (m !== this && (!to || m.id === to)) this.net.carry(this, m, reliable, data);
  }
  sendReliable(data: string, to?: string): void {
    this.post(data, true, to);
  }
  sendUnreliable(data: string, to?: string): void {
    this.post(data, false, to);
  }
  disconnect(): void {
    void this.leaveRoom();
  }
  latency(): number {
    return this.net.line.oneWayMs * 2;
  }
  override emit(e: TransportEvent): void {
    super.emit(e);
  }
}
