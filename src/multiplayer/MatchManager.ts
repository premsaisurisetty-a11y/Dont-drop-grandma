import { emptyInput, type GameEvents, type PlayerInput } from '../core/types';
import { COLOUR_NAMES, type RosterSlot, type Simulation } from '../sim/Simulation';
import { NET } from '../config/network';
import { isDifficulty, type Difficulty } from '../config/difficulty';
import { decode, encode, packButtons, PROTOCOL_VERSION, unpackButtons, type LobbySlot, type NetMessage, type Snapshot } from './NetworkProtocol';
import type { NetworkTransport, TransportEvent } from './NetworkTransport';
import { applySnapshots, takeSnapshot } from './Snapshot';

export type Role = 'none' | 'host' | 'client';

export interface MatchCallbacks {
  onLobby: () => void;
  onStart: () => void;
  onToast: (text: string) => void;
  onError: (text: string) => void;
}

/** Sim events the host relays to clients so their HUD and audio react identically. */
const FORWARDED: (keyof GameEvents)[] = [
  'grab', 'release', 'checkpoint', 'impact', 'emergency', 'caught', 'fall', 'failed', 'won',
  'restart', 'knockback', 'dialogue', 'wig', 'surprise', 'tantrum', 'slipperHit', 'cookie', 'runOver',
  'nearMiss', 'milestone', 'bonk', 'walloped', 'soaked', 'toy', 'platform',
];

const botName = (slot: number) => `${COLOUR_NAMES[slot]} Bot`;
const humanName = (slot: number) => `${COLOUR_NAMES[slot]} Player`;

/**
 * Host-authoritative co-op over any NetworkTransport.
 * - The lobby leader is the host: it runs the real Simulation and broadcasts snapshots (20 Hz).
 * - Clients send inputs (30 Hz, unreliable) and grabs (reliable); they render interpolated snapshots.
 * - A player who leaves mid-game is replaced by a bot. If the host leaves, the new lobby leader
 *   takes over from the last checkpoint.
 * The host can cheat (P2P); fine for a co-op game with no competitive stakes.
 */
export class MatchManager {
  role: Role = 'none';
  slots: LobbySlot[] = [];
  teamSize = 2;
  started = false;
  mySlot = 0;
  hostId: string | null = null;
  code: string | null = null;
  bytesOut = 0;
  snapsSent = 0;
  snapsReceived = 0;
  /** the host turned us away (room full, other version): there is no lobby to wait in */
  rejected = false;
  /** messages that made no sense and were ignored (debug / tests) */
  badMessages = 0;
  private peerInputs = new Map<number, { seq: number; input: PlayerInput; at: number }>();
  private hostTicks = 0;
  private sinceSnap = 0;
  private grabs = new Set<number>();
  private snaps: Snapshot[] = [];
  private renderTime = -1;
  private tickCounter = 0;
  private inputSeq = 0;
  private lastInput = { keys: '', times: 0, tick: 0 };
  private offTransport: (() => void) | null = null;
  private offEvents: (() => void)[] = [];

  constructor(
    readonly sim: Simulation,
    readonly transport: NetworkTransport,
    private cb: MatchCallbacks,
  ) {}

  get me(): string {
    return this.transport.id;
  }
  get humans(): number {
    return this.slots.filter((s) => s.kind === 'human').length;
  }
  get allReady(): boolean {
    return this.slots.filter((s) => s.kind === 'human').every((s) => s.ready);
  }
  isHost(): boolean {
    return this.role === 'host';
  }
  /** Guest: the host has gone quiet (its picture is standing still). */
  get stalled(): boolean {
    return this.role === 'client' && this.started && this.sinceSnap > NET.stallAfter;
  }

  // ───────────── entering a room ─────────────

  private async prepare(): Promise<void> {
    this.offTransport?.();
    this.offTransport = this.transport.on((e) => this.onTransport(e));
    try {
      await this.transport.connect();
    } catch (e) {
      this.offTransport?.();
      this.offTransport = null;
      this.transport.disconnect();
      throw e;
    }
  }

  async hostRoom(): Promise<string> {
    await this.prepare();
    this.code = await this.transport.createRoom();
    this.becomeHost(true);
    return this.code;
  }

  async joinRoom(code: string): Promise<void> {
    await this.prepare();
    await this.transport.joinRoom(code);
    this.code = this.transport.room ?? code.trim();
    this.afterJoin();
  }

  async quickPlay(): Promise<string> {
    await this.prepare();
    this.code = await this.transport.quickPlay();
    if (this.transport.leader === this.me || !this.transport.leader) this.becomeHost(true);
    else this.afterJoin();
    return this.code;
  }

  private afterJoin(): void {
    this.role = 'client';
    this.hostId = this.transport.leader;
    if (this.hostId === this.me) {
      this.becomeHost(true);
      return;
    }
    this.sayHello();
  }

  private sayHello(): void {
    if (this.hostId) this.send({ t: 'HELLO', v: PROTOCOL_VERSION, name: 'Player' }, this.hostId);
  }

  async leave(): Promise<void> {
    this.offEvents.forEach((f) => f());
    this.offEvents = [];
    try {
      await this.transport.leaveRoom();
    } finally {
      this.offTransport?.();
      this.offTransport = null;
      this.transport.disconnect(); // every match makes its own connection: close it, or they pile up
    }
    this.role = 'none';
    this.started = false;
    this.slots = [];
    this.sim.remote = false;
    this.sim.localIndex = 0;
  }

  private send(m: NetMessage, to?: string, reliable = true): void {
    const data = encode(m);
    this.bytesOut += data.length;
    if (reliable) this.transport.sendReliable(data, to);
    else this.transport.sendUnreliable(data, to);
  }

  // ───────────── host ─────────────

  private becomeHost(fresh: boolean): void {
    this.role = 'host';
    this.hostId = this.me;
    if (fresh) {
      this.slots = [{ kind: 'human', peer: this.me, name: humanName(0), ready: true }];
      this.mySlot = 0;
    }
    this.offEvents.forEach((f) => f());
    this.offEvents = FORWARDED.map((name) =>
      this.sim.events.on(name, (p) => this.send({ t: 'EVT', name, p })),
    );
    this.cb.onLobby();
  }

  private broadcastLobby(): void {
    this.transport.setOpen?.(this.started ? this.slots.some((s) => s.kind === 'ai') : this.slots.length < NET.maxPlayers);
    this.send({ t: 'LOBBY', slots: this.slots, teamSize: this.teamSize, started: this.started, difficulty: this.sim.difficulty, course: this.sim.course });
    this.cb.onLobby();
  }

  /** Host: how many carriers in total (bots fill the gap). */
  setTeamSize(n: number): void {
    if (!this.isHost()) return;
    this.teamSize = Math.max(2, Math.min(4, n));
    this.broadcastLobby();
  }

  /** Host, in the lobby: Road to Bingo or Endless. */
  setCourse(course: 'story' | 'endless'): void {
    if (!this.isHost() || this.started) return;
    this.sim.setCourse(course);
    this.broadcastLobby();
  }

  setDifficulty(difficulty: Difficulty): void {
    if (!this.isHost() || this.started) return;
    this.sim.difficulty = difficulty;
    this.broadcastLobby();
  }

  private rosterOf(slots: LobbySlot[]): RosterSlot[] {
    return slots.map((s, i) => ({ ai: s.kind === 'ai', name: s.kind === 'ai' ? botName(i) : s.name }));
  }

  /** Host: everyone's ready — go. */
  startGame(): void {
    if (!this.isHost() || !this.allReady) return;
    const humans = this.slots.filter((s) => s.kind === 'human');
    const total = Math.max(humans.length, this.teamSize);
    this.slots = humans.map((s, i) => ({ ...s, name: humanName(i) }));
    for (let i = this.slots.length; i < total; i++) this.slots.push({ kind: 'ai', peer: null, name: botName(i), ready: true });
    this.slots.forEach((s, i) => s.peer && s.peer !== this.me && this.send({ t: 'WELCOME', v: PROTOCOL_VERSION, slot: i }, s.peer));
    this.mySlot = this.slots.findIndex((s) => s.peer === this.me);
    this.started = true;
    this.tickCounter = 0;
    this.snapsSent = 0;
    this.send({ t: 'START', slots: this.slots, difficulty: this.sim.difficulty, course: this.sim.course });
    this.enterGameAsHost(true);
    this.broadcastLobby();
  }

  private enterGameAsHost(freshRun: boolean): void {
    const sim = this.sim;
    sim.remote = false;
    sim.localIndex = this.mySlot;
    sim.setRoster(this.rosterOf(this.slots), { place: true, carried: true });
    if (freshRun) sim.restartLevel('start');
    else sim.restartFromCheckpoint();
    this.cb.onStart();
  }

  /** Host: inputs for this tick, one per slot (bots are generated by the sim). */
  buildInputs(local: PlayerInput): PlayerInput[] {
    const out: PlayerInput[] = [];
    this.slots.forEach((s, i) => {
      if (i === this.mySlot) out[i] = local;
      else if (s.kind === 'human') {
        // a stalled connection or a hidden tab must not leave someone walking into traffic for ever
        const last = this.peerInputs.get(i);
        const inp = { ...(last && this.hostTicks - last.at <= NET.inputTimeoutTicks ? last.input : emptyInput()) };
        inp.grip = this.grabs.has(i);
        out[i] = inp;
      } else out[i] = emptyInput();
    });
    this.grabs.clear();
    this.hostTicks++;
    return out;
  }

  /** Host: call after each sim.step(). */
  afterStep(): void {
    if (!this.isHost() || !this.started || this.humans < 2) return;
    if (++this.tickCounter % NET.snapshotEveryTicks === 0) {
      try {
        this.send({ t: 'SNAP', s: takeSnapshot(this.sim) }, undefined, false);
        this.snapsSent++;
      } catch (e) {
        this.cb.onError(`Sync error: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** Host: a client asked for a retry/restart (from its failure/victory screen). */
  request(req: 'retry' | 'restart'): void {
    if (this.isHost()) {
      if (req === 'retry') this.sim.restartFromCheckpoint();
      else this.sim.restartLevel();
    } else if (this.hostId) this.send({ t: 'REQ', req }, this.hostId);
  }

  // ───────────── client ─────────────

  setReady(ready: boolean): void {
    const s = this.slots[this.mySlot];
    if (s) s.ready = ready;
    if (this.hostId && !this.isHost()) this.send({ t: 'READY', ready }, this.hostId);
    this.cb.onLobby();
  }

  /** Client: call every sim tick with the local input. */
  sendInput(inp: PlayerInput): void {
    if (this.role !== 'client' || !this.started || !this.hostId) return;
    if (inp.grip) this.send({ t: 'ACT', act: 'grab' }, this.hostId);
    if (++this.tickCounter % NET.inputEveryTicks) return;
    const [mx, mz, b] = [Math.round(inp.moveX * 100) / 100, Math.round(inp.moveZ * 100) / 100, packButtons(inp)];
    // the host goes on with the last keys it heard, so the same ones needn't be said 30 times a second
    const keys = `${mx},${mz},${b}`;
    const last = this.lastInput;
    if (keys === last.keys && last.times >= NET.inputRepeats && this.tickCounter - last.tick < NET.inputAgainTicks) return;
    this.lastInput = { keys, times: keys === last.keys ? last.times + 1 : 1, tick: this.tickCounter };
    this.send({ t: 'INPUT', seq: ++this.inputSeq, mx, mz, b }, this.hostId, false);
  }

  /** Client: advance the interpolation clock and mirror the host. Returns render alpha. */
  updateClient(dt: number): number {
    this.sinceSnap += dt;
    const n = this.snaps.length;
    if (this.role !== 'client' || n === 0) return 1;
    const latest = this.snaps[n - 1]!;
    const target = latest.rt - NET.interpDelay;
    const next = this.renderTime < 0 || Math.abs(this.renderTime + dt - target) > 0.25 ? target : this.renderTime + dt + (target - this.renderTime - dt) * 0.08;
    // The clock may wait, but it never runs backwards: when nothing new arrived for a while, a slow guest used to jump back and forth
    this.renderTime = Math.max(this.renderTime, Math.min(next, latest.rt));
    let a = this.snaps[0]!;
    let b = a; // …right after the start: before the first one we have
    for (let i = 0; i < n - 1; i++) {
      if (this.snaps[i]!.rt <= this.renderTime && this.snaps[i + 1]!.rt >= this.renderTime) {
        a = this.snaps[i]!;
        b = this.snaps[i + 1]!;
        break;
      }
    }
    if (this.renderTime >= latest.rt) a = b = latest;
    try {
      applySnapshots(this.sim, a, b);
    } catch (e) {
      this.cb.onError(`Sync error: ${e instanceof Error ? e.message : String(e)}`);
    }
    const span = b.rt - a.rt;
    return span > 0 ? Math.max(0, Math.min(1, (this.renderTime - a.rt) / span)) : 1;
  }

  // ───────────── transport events ─────────────

  private onTransport(e: TransportEvent): void {
    switch (e.type) {
      case 'message': {
        const m = decode(e.data);
        if (m) this.onMessage(e.peer, m);
        else if (++this.badMessages === 1) console.warn('[net] ignored a message this version does not understand');
        break;
      }
      case 'peerLeave':
        if (this.isHost()) this.onPeerLeft(e.peer);
        else if (e.peer === this.hostId) this.cb.onToast('Host disconnected…');
        break;
      case 'leader':
        this.onLeader(e.peer);
        break;
      case 'error':
        this.cb.onError(e.message);
        break;
      case 'peerJoin':
        // Netlib can return the leader before its data channels can carry the first HELLO.
        if (this.role === 'client' && e.peer === this.transport.leader) {
          this.hostId = e.peer;
          this.sayHello();
        }
        break;
    }
  }

  private onLeader(leader: string): void {
    if (this.role === 'none') return;
    if (leader === this.me && this.role === 'client') {
      // host migration: I'm in charge now
      const oldHost = this.hostId;
      this.slots = this.slots
        .map((s, i) => (s.peer === oldHost ? (this.started ? { kind: 'ai' as const, peer: null, name: botName(i), ready: true } : null) : s))
        .filter((s): s is LobbySlot => !!s);
      this.mySlot = Math.max(0, this.slots.findIndex((s) => s.peer === this.me));
      this.becomeHost(false);
      if (this.started) this.enterGameAsHost(false);
      this.broadcastLobby();
      this.cb.onToast("The host left — you're the host now!");
    } else if (this.role === 'client' && leader !== this.hostId) {
      this.hostId = leader;
      this.snaps = [];
      this.renderTime = -1;
      this.cb.onToast('The host left — a new host is taking over');
    }
  }

  private onPeerLeft(peer: string): void {
    const i = this.slots.findIndex((s) => s.peer === peer);
    if (i < 0) return;
    if (this.started) {
      this.slots[i] = { kind: 'ai', peer: null, name: botName(i), ready: true };
      this.sim.setRoster(this.rosterOf(this.slots));
      this.peerInputs.delete(i);
      this.send({ t: 'TOAST', text: `${humanName(i)} left — ${botName(i)} takes over` });
      this.cb.onToast(`${humanName(i)} left — ${botName(i)} takes over`);
    } else {
      this.slots.splice(i, 1);
      this.reassignSlots();
    }
    this.broadcastLobby();
  }

  private reassignSlots(): void {
    this.slots.forEach((s, i) => {
      s.name = s.kind === 'ai' ? botName(i) : humanName(i);
      if (s.peer && s.peer !== this.me) this.send({ t: 'WELCOME', v: PROTOCOL_VERSION, slot: i }, s.peer);
    });
    this.mySlot = this.slots.findIndex((s) => s.peer === this.me);
  }

  private onMessage(peer: string, m: NetMessage): void {
    try {
      if (this.isHost()) this.onHostMessage(peer, m);
      else this.onClientMessage(peer, m);
    } catch (e) {
      this.cb.onError(`Multiplayer error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private onHostMessage(peer: string, m: NetMessage): void {
    const slot = this.slots.findIndex((s) => s.peer === peer);
    switch (m.t) {
      case 'HELLO': {
        if (m.v !== PROTOCOL_VERSION) return this.send({ t: 'REJECT', reason: 'Different game version — refresh the page' }, peer);
        if (slot >= 0) return this.send({ t: 'WELCOME', v: PROTOCOL_VERSION, slot }, peer);
        let i = -1;
        if (this.started) i = this.slots.findIndex((s) => s.kind === 'ai'); // drop-in: take a bot's place
        else if (this.slots.length < NET.maxPlayers) i = this.slots.length;
        if (i < 0) return this.send({ t: 'REJECT', reason: 'This room is full' }, peer);
        this.slots[i] = { kind: 'human', peer, name: humanName(i), ready: this.started };
        this.send({ t: 'WELCOME', v: PROTOCOL_VERSION, slot: i }, peer);
        if (this.started) {
          this.sim.setRoster(this.rosterOf(this.slots));
          this.send({ t: 'START', slots: this.slots, difficulty: this.sim.difficulty, course: this.sim.course }, peer);
          this.send({ t: 'TOAST', text: `${humanName(i)} joined!` });
          this.cb.onToast(`${humanName(i)} joined!`);
        }
        this.broadcastLobby();
        break;
      }
      case 'READY':
        if (slot >= 0) {
          this.slots[slot]!.ready = m.ready;
          this.broadcastLobby();
        }
        break;
      case 'INPUT': {
        if (slot < 0) return;
        const prev = this.peerInputs.get(slot);
        if (prev && m.seq <= prev.seq) return; // stale (unreliable channel can reorder)
        this.peerInputs.set(slot, { seq: m.seq, at: this.hostTicks, input: { ...emptyInput(), sequence: m.seq, moveX: m.mx, moveZ: m.mz, ...unpackButtons(m.b) } });
        break;
      }
      case 'ACT':
        if (slot >= 0) this.grabs.add(slot);
        break;
      case 'REQ':
        if (slot >= 0) this.request(m.req);
        break;
    }
  }

  private onClientMessage(peer: string, m: NetMessage): void {
    if (peer !== this.hostId && m.t !== 'LOBBY') return;
    switch (m.t) {
      case 'WELCOME':
        if (m.v !== PROTOCOL_VERSION) return (this.rejected = true), this.cb.onError('Different game version — refresh the page');
        this.mySlot = m.slot;
        this.sim.localIndex = m.slot;
        this.cb.onLobby();
        break;
      case 'REJECT':
        this.rejected = true;
        this.cb.onError(m.reason);
        break;
      case 'LOBBY':
        if (peer !== this.hostId || !isDifficulty(m.difficulty)) return;
        this.sim.difficulty = m.difficulty;
        if (m.course && m.course !== this.sim.course && !this.started) this.sim.setCourse(m.course);
        this.slots = m.slots;
        this.teamSize = m.teamSize;
        if (this.started) this.sim.setRoster(this.rosterOf(this.slots));
        this.cb.onLobby();
        break;
      case 'START':
        if (!isDifficulty(m.difficulty)) return;
        this.sim.difficulty = m.difficulty;
        if (m.course && m.course !== this.sim.course) this.sim.setCourse(m.course); // the first snapshot brings the seed
        this.slots = m.slots;
        this.started = true;
        this.snaps = [];
        this.snapsReceived = 0;
        this.sinceSnap = 0;
        this.tickCounter = 0;
        this.lastInput = { keys: '', times: 0, tick: 0 };
        this.renderTime = -1;
        this.sim.remote = true;
        this.sim.localIndex = this.mySlot;
        this.sim.setRoster(this.rosterOf(this.slots), { place: true, carried: true });
        this.sim.phase = 'playing';
        this.cb.onStart();
        break;
      case 'SNAP':
        if (this.snaps.length && m.s.rt <= this.snaps[this.snaps.length - 1]!.rt) return;
        this.snaps.push(m.s);
        this.snapsReceived++;
        this.sinceSnap = 0;
        while (this.snaps.length > 30) this.snaps.shift();
        break;
      case 'EVT':
        if (m.name === 'dialogue') {
          const d = m.p as GameEvents['dialogue'];
          this.sim.grandma.line = d.text;
        }
        if (m.name === 'fall') this.sim.lastDrop = m.p as GameEvents['fall'];
        if ((FORWARDED as string[]).includes(m.name)) (this.sim.events.emit as (k: string, p: unknown) => void)(m.name, m.p ?? undefined);
        break;
      case 'TOAST':
        this.cb.onToast(m.text);
        break;
    }
  }
}
