import { Emitter, type NetworkTransport, type TransportEvent } from './NetworkTransport';

interface Wire {
  room: string;
  from: string;
  to?: string;
  k: 'join' | 'members' | 'hb' | 'bye' | 'data' | 'announce';
  members?: string[];
  reliable?: boolean;
  data?: string;
  count?: number;
}

/** Longer than any pause of a tab that is still alive: two games drawn in software on one slow machine can stand still for 3 s. Closing a tab says goodbye at once. */
const GONE_MS = 6000;
/** Our own clock check (every 400 ms) came this late: this tab stood still, and what the others said meanwhile is still waiting to be read. */
const ASLEEP_MS = 2000;

/**
 * Same-machine transport over BroadcastChannel: every tab of the game on this origin can
 * see each other. Used for development and automated multiplayer tests without the internet.
 * Mimics Netlib's behaviour: room creator is leader; when the leader leaves, the oldest
 * remaining member becomes leader. Optional ?lag=ms&loss=0..1 simulate a bad network
 * (unreliable channel only drops; both channels are delayed).
 */
export class LocalTransport implements NetworkTransport {
  readonly name = 'local';
  readonly id = Math.random().toString(36).slice(2, 8);
  room: string | null = null;
  leader: string | null = null;
  private members: string[] = [];
  private lastSeen = new Map<string, number>();
  private bc: BroadcastChannel | null = null;
  private emitter = new Emitter();
  private hb: number | null = null;
  private lastBeat = 0;
  private bye = () => this.disconnect();
  private openRooms = new Map<string, { count: number; seen: number }>();

  constructor(
    private lagMs = 0,
    private loss = 0,
  ) {}

  async connect(): Promise<void> {
    if (this.bc) return;
    this.bc = new BroadcastChannel('ddg-local-net');
    this.bc.onmessage = (ev) => this.onWire(ev.data as Wire);
    window.addEventListener('pagehide', this.bye);
    this.hb = window.setInterval(() => this.heartbeat(), 400);
  }

  private post(w: Omit<Wire, 'from'>): void {
    const msg = { ...w, from: this.id };
    const bc = this.bc;
    const send = () => {
      try {
        bc?.postMessage(msg);
      } catch {
        /* closed meanwhile */
      }
    };
    // unreliable messages get jitter (may reorder); reliable ones keep their order
    if (this.lagMs > 0) setTimeout(send, w.k === 'data' && !w.reliable ? this.lagMs * (0.8 + Math.random() * 0.4) : this.lagMs);
    else send();
  }

  private heartbeat(): void {
    if (!this.room) return;
    this.post({ room: this.room, k: 'hb' });
    if (this.leader === this.id) this.post({ room: this.room, k: 'announce', count: this.members.length });
    const now = performance.now();
    // Whoever was asleep can't say that the others went quiet. A host that did threw out a guest who was just saying hello, and then never noticed the guest leaving.
    if (now - this.lastBeat > ASLEEP_MS) for (const m of this.members) this.lastSeen.set(m, now);
    this.lastBeat = now;
    for (const m of [...this.members]) if (m !== this.id && now - (this.lastSeen.get(m) ?? now) > GONE_MS) this.dropMember(m);
  }

  private setMembers(list: string[]): void {
    const before = new Set(this.members);
    this.members = list;
    const now = performance.now();
    for (const m of list) {
      if (!this.lastSeen.has(m)) this.lastSeen.set(m, now);
      if (m !== this.id && !before.has(m)) this.emitter.emit({ type: 'peerJoin', peer: m });
    }
    this.updateLeader();
  }

  private dropMember(m: string): void {
    if (!this.members.includes(m)) return;
    this.members = this.members.filter((x) => x !== m);
    this.lastSeen.delete(m);
    this.emitter.emit({ type: 'peerLeave', peer: m });
    this.updateLeader();
  }

  private updateLeader(): void {
    const l = this.members[0] ?? null;
    if (l !== this.leader) {
      this.leader = l;
      if (l) this.emitter.emit({ type: 'leader', peer: l });
    }
  }

  private onWire(w: Wire): void {
    if (w.k === 'announce') {
      this.openRooms.set(w.room, { count: w.count ?? 1, seen: performance.now() });
      return;
    }
    if (!this.room || w.room !== this.room || w.from === this.id) return;
    if (w.to && w.to !== this.id) return;
    this.lastSeen.set(w.from, performance.now());
    switch (w.k) {
      case 'join':
        if (this.leader === this.id && !this.members.includes(w.from) && this.members.length < 4) {
          this.setMembers([...this.members, w.from]);
          this.post({ room: this.room, k: 'members', members: this.members });
        }
        break;
      case 'members':
        if (w.members) this.setMembers(w.members);
        break;
      case 'bye':
        this.dropMember(w.from);
        break;
      case 'data':
        if (w.data !== undefined) this.emitter.emit({ type: 'message', peer: w.from, reliable: !!w.reliable, data: w.data });
        break;
    }
  }

  async createRoom(): Promise<string> {
    const code = Math.random().toString(36).slice(2, 6);
    this.room = code;
    this.setMembers([this.id]);
    return code;
  }

  async joinRoom(code: string): Promise<void> {
    this.room = code.trim().toLowerCase();
    this.members = [];
    this.post({ room: this.room, k: 'join' });
    await new Promise<void>((resolve, reject) => {
      const start = performance.now();
      const check = () => {
        if (this.members.includes(this.id)) resolve();
        else if (performance.now() - start > 3000) {
          this.room = null;
          reject(new Error(`Room ${code} not found or full`));
        } else {
          this.post({ room: this.room!, k: 'join' });
          setTimeout(check, 250);
        }
      };
      setTimeout(check, 250);
    });
  }

  async quickPlay(): Promise<string> {
    await new Promise((r) => setTimeout(r, 900)); // listen for room announcements
    const now = performance.now();
    for (const [code, info] of this.openRooms) {
      if (now - info.seen < 1500 && info.count < 4) {
        try {
          await this.joinRoom(code);
          return code;
        } catch {
          /* try next */
        }
      }
    }
    return this.createRoom();
  }

  async leaveRoom(): Promise<void> {
    if (this.room) this.post({ room: this.room, k: 'bye' });
    this.room = null;
    this.members = [];
    this.leader = null;
  }

  sendReliable(data: string, to?: string): void {
    if (this.room) this.post({ room: this.room, k: 'data', reliable: true, data, to });
  }

  sendUnreliable(data: string, to?: string): void {
    if (!this.room || (this.loss > 0 && Math.random() < this.loss)) return;
    this.post({ room: this.room, k: 'data', reliable: false, data, to });
  }

  disconnect(): void {
    if (this.room) this.bc?.postMessage({ room: this.room, from: this.id, k: 'bye' });
    if (this.hb !== null) clearInterval(this.hb);
    this.hb = null;
    window.removeEventListener('pagehide', this.bye);
    const bc = this.bc;
    this.bc = null;
    if (bc) {
      bc.onmessage = null;
      if (this.lagMs > 0) setTimeout(() => bc.close(), this.lagMs * 2); // what was just said still has to go out
      else bc.close();
    }
    this.room = null;
  }

  latency(): number | null {
    return this.lagMs * 2 || 1;
  }

  on(fn: (e: TransportEvent) => void): () => void {
    return this.emitter.on(fn);
  }
}
