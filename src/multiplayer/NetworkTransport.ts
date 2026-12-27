/**
 * Transport abstraction so the networking provider can be swapped (Poki Netlib today,
 * a dedicated server later). Messages are opaque strings; the protocol lives above this.
 */
export type TransportEvent =
  | { type: 'peerJoin'; peer: string }
  | { type: 'peerLeave'; peer: string }
  | { type: 'message'; peer: string; reliable: boolean; data: string }
  | { type: 'leader'; peer: string }
  | { type: 'error'; message: string };

export interface NetworkTransport {
  readonly name: string;
  /** my peer id (valid after connect) */
  readonly id: string;
  readonly room: string | null;
  readonly leader: string | null;
  connect(): Promise<void>;
  createRoom(): Promise<string>;
  joinRoom(code: string): Promise<void>;
  /** join a random open public room or create one */
  quickPlay(): Promise<string>;
  leaveRoom(): Promise<void>;
  /** to = peer id, omitted = everyone in the room */
  sendReliable(data: string, to?: string): void;
  /** for snapshots and key presses only: may be lost, late or skipped when a newer one exists */
  sendUnreliable(data: string, to?: string): void;
  disconnect(): void;
  /** Host: is there a place left at the table? For transports that send strangers to open rooms. */
  setOpen?(open: boolean): void;
  /** average round-trip latency to a peer in ms, if known */
  latency(peer: string): number | null;
  on(fn: (e: TransportEvent) => void): () => void;
}

export class Emitter {
  private fns: ((e: TransportEvent) => void)[] = [];
  on(fn: (e: TransportEvent) => void): () => void {
    this.fns.push(fn);
    return () => (this.fns = this.fns.filter((f) => f !== fn));
  }
  emit(e: TransportEvent): void {
    for (const f of [...this.fns]) f(e);
  }
}
