export type DialogueKey =
  | 'tooSlow'
  | 'tooFast'
  | 'tilt'
  | 'hitWall'
  | 'idle'
  | 'unstable'
  | 'jumpHigh'
  | 'checkpoint'
  | 'complete'
  | 'fail'
  | 'emergency'
  | 'caught'
  | 'grabbed'
  | 'gripLost'
  | 'restart'
  | 'knockback'
  | 'start';

interface Entry {
  lines: string[];
  priority: number; // higher interrupts lower
  cooldown: number; // seconds before this key may speak again
}

export const DIALOGUE: Record<DialogueKey, Entry> = {
  start: { lines: ['Well? Pick me up, sweetie!', 'Bingo starts in ten minutes!'], priority: 1, cooldown: 30 },
  tooSlow: { lines: ["I'll get there faster myself!", 'A snail just overtook us.'], priority: 1, cooldown: 12 },
  tooFast: { lines: ["I'm not a racing car!", 'SLOW DOWN, speed demon!'], priority: 2, cooldown: 8 },
  tilt: { lines: ['MY BACK!', 'Level! LEVEL!', "I'm tipping!"], priority: 2, cooldown: 5 },
  hitWall: { lines: ['Are all of you blind?!', 'That was a WALL, dear.', 'Ow! My hip!'], priority: 3, cooldown: 3 },
  idle: { lines: ['Are we waiting for Christmas?', 'Hellooo? Anyone?'], priority: 1, cooldown: 14 },
  unstable: { lines: ['Hold me properly!', 'Whoa whoa WHOA!'], priority: 3, cooldown: 4 },
  jumpHigh: { lines: ['MY WIG!', "I'm too old to fly!"], priority: 2, cooldown: 5 },
  checkpoint: { lines: ['Finally! Some progress!', 'Ooh, a little rest stop.'], priority: 4, cooldown: 2 },
  complete: { lines: ['Not bad, you little potatoes!', 'Bingo, here I come!'], priority: 5, cooldown: 0 },
  fail: { lines: ["You're all grounded!", 'I am writing you OUT of my will!'], priority: 5, cooldown: 0 },
  emergency: { lines: ['CATCH ME!', "I'M SLIDING!"], priority: 4, cooldown: 1 },
  caught: { lines: ['Phew. Nice catch, dear.', "That's my grandchild!"], priority: 4, cooldown: 2 },
  grabbed: { lines: ['Ooh, up we go!', 'Gently now…'], priority: 1, cooldown: 20 },
  gripLost: { lines: ['Butterfingers!', 'Who let go?!'], priority: 3, cooldown: 3 },
  restart: { lines: ['Again?! Fine.', 'From the top, sweeties.'], priority: 4, cooldown: 0 },
  knockback: { lines: ['Watch out for the toys!', 'Who left that there?!'], priority: 3, cooldown: 4 },
};

/** Picks lines with per-key cooldowns, a global gap, priority interrupts and no immediate repeats. */
export class DialogueSystem {
  private lastSaid = new Map<DialogueKey, number>();
  private lastLine = new Map<DialogueKey, number>();
  private busyUntil = -Infinity;
  private currentPriority = 0;

  constructor(
    private rng: () => number = Math.random,
    private globalGap = 2.2,
  ) {}

  trigger(key: DialogueKey, now: number): string | null {
    const e = DIALOGUE[key];
    const last = this.lastSaid.get(key) ?? -Infinity;
    if (now - last < e.cooldown) return null;
    const busy = now < this.busyUntil;
    if (busy && e.priority <= this.currentPriority) return null;
    let idx = Math.floor(this.rng() * e.lines.length);
    if (e.lines.length > 1 && idx === this.lastLine.get(key)) idx = (idx + 1) % e.lines.length;
    this.lastLine.set(key, idx);
    this.lastSaid.set(key, now);
    this.busyUntil = now + this.globalGap;
    this.currentPriority = e.priority;
    return e.lines[idx]!;
  }
}
