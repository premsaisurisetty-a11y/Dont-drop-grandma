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
  | 'start'
  | 'sneezeWarn'
  | 'sneeze'
  | 'shiftWarn'
  | 'reachWarn'
  | 'dozeWarn'
  | 'lookWarn'
  | 'cookie'
  | 'wigOff'
  | 'wigBack'
  | 'wigLost'
  | 'tantrum'
  | 'reckless'
  | 'nearMiss'
  | 'lastSecond'
  | 'milestone'
  | 'newBest'
  | 'practice'
  | 'practiceMiss'
  | 'hammerMiss'
  | 'hammerHit'
  | 'beltBack'
  | 'beltForward'
  | 'beltSplit'
  | 'soaked'
  | 'seesaw'
  | 'takeOff'
  | 'touchDown'
  | 'board'
  | 'allAboard'
  | 'duckPond'
  | 'repeatFail';

interface Entry {
  lines: string[];
  priority: number; // higher interrupts lower
  cooldown: number; // seconds before this key may speak again
}

export const DIALOGUE: Record<DialogueKey, Entry> = {
  start: { lines: ['Ready, sweetie? Bingo’s waiting!', 'Bingo starts in ten minutes!'], priority: 1, cooldown: 30 },
  tooSlow: { lines: ["I'll get there faster myself!", 'A snail just overtook us.'], priority: 1, cooldown: 12 },
  tooFast: { lines: ["I'm not a racing car!", 'SLOW DOWN, speed demon!', 'My dentures are flapping!'], priority: 2, cooldown: 12 },
  tilt: { lines: ['MY BACK!', 'Level! LEVEL!', "I'm tipping!"], priority: 2, cooldown: 5 },
  hitWall: { lines: ['Are all of you blind?!', 'That was a WALL, dear.', 'Ow! My hip!'], priority: 3, cooldown: 3 },
  idle: { lines: ['Are we waiting for Christmas?', 'Hellooo? Anyone?'], priority: 1, cooldown: 14 },
  unstable: { lines: ['Hold me properly!', 'Whoa whoa WHOA!'], priority: 3, cooldown: 4 },
  jumpHigh: { lines: ['MY WIG!', "I'm too old to fly!"], priority: 2, cooldown: 5 },
  checkpoint: { lines: ['Finally! Some progress!', 'Ooh, a little rest stop.'], priority: 4, cooldown: 2 },
  complete: { lines: ['Not bad, you little potatoes!', 'Bingo, here I come!'], priority: 5, cooldown: 0 },
  fail: { lines: ["You're all grounded!", 'I am writing you OUT of my will!', 'I felt that in my HIP.', 'No pudding. For ANYONE.'], priority: 5, cooldown: 0 },
  emergency: { lines: ['CATCH ME!', "I'M SLIDING!"], priority: 4, cooldown: 1 },
  caught: { lines: ['Phew. Nice catch, dear.', "That's my grandchild!", 'Lovely hands, sweetie.', 'Finally! Someone competent!'], priority: 4, cooldown: 2 },
  lastSecond: { lines: ['I saw my WHOLE life! Mostly bingo.', 'My heart just skipped a decade!', 'That was closer than my last haircut!'], priority: 5, cooldown: 2 },
  grabbed: { lines: ['Ooh, up we go!', 'Gently now…'], priority: 1, cooldown: 20 },
  gripLost: { lines: ['Butterfingers!', 'Who let go?!'], priority: 3, cooldown: 3 },
  restart: { lines: ['Again?! Fine.', 'From the top, sweeties.'], priority: 4, cooldown: 0 },
  knockback: { lines: ['Watch out for the toys!', 'Who left that there?!'], priority: 3, cooldown: 4 },
  sneezeWarn: { lines: ['Ah… ah… AHHH…', 'Oh no… ah… ahh…'], priority: 4, cooldown: 0 },
  sneeze: { lines: ['ACHOO!!', 'AH-CHOOOO!'], priority: 4, cooldown: 0 },
  shiftWarn: { lines: ['Ooh, my hip… shifting!', 'Let me get comfy…'], priority: 4, cooldown: 0 },
  reachWarn: { lines: ['Ooh! Is that a cookie?!', 'Gimme that biscuit!'], priority: 4, cooldown: 0 },
  dozeWarn: { lines: ['*yawn* … just resting my eyes…', 'Zzz… zzz…'], priority: 4, cooldown: 0 },
  lookWarn: { lines: ['What was that?!', 'Did someone say BINGO?!'], priority: 4, cooldown: 0 },
  cookie: { lines: ['Mmm, cookie!', 'Crunchy!', 'One more for the road.'], priority: 2, cooldown: 2 },
  wigOff: { lines: ['MY WIG!!', 'NOBODY LOOK AT ME!'], priority: 5, cooldown: 1 },
  wigBack: { lines: ['My hero! My hair!', 'Ahh, much better.', 'Is it on backwards? Don’t answer.', 'It has GRASS in it!'], priority: 4, cooldown: 1 },
  wigLost: { lines: ['My beautiful wig… gone forever.'], priority: 4, cooldown: 1 },
  tantrum: { lines: ['THAT. IS. IT!', 'SLIPPER TIME!'], priority: 5, cooldown: 1 },
  reckless: { lines: ['Is there a FIRE?!', 'I ordered a carry, not a rocket!', "Walk! W-A-L-K! It's free!", 'My tea is still on the last street!'], priority: 3, cooldown: 14 },
  nearMiss: { lines: ['I could smell his aftershave!', 'He nearly took my slipper!', 'LEARN TO DRIVE, YOU MELON!', 'I am too pretty to be roadkill!'], priority: 4, cooldown: 8 },
  milestone: { lines: ["I've never been this far from my kettle!", 'Look at us go, potatoes!', 'Are we in another country yet?'], priority: 4, cooldown: 2 },
  newBest: { lines: ['A new record! Put it on the fridge!', "Further than EVER! I'm so proud!"], priority: 5, cooldown: 2 },
  hammerMiss: { lines: ['That almost fixed my back!', 'Ooh, a free haircut!', 'It MISSED me. Rude.', 'I have swatted flies harder than that!'], priority: 3, cooldown: 9 },
  hammerHit: { lines: ['Who put a mattress on a stick?!', 'BONK! I heard that one.', 'My chiropractor charges for that!', 'I felt my knees swap places!'], priority: 4, cooldown: 4 },
  beltBack: { lines: ['I thought we were going somewhere!', 'The pavement is walking the wrong way!', 'We have passed this spot TWICE.'], priority: 3, cooldown: 14 },
  beltForward: { lines: ['Now THIS is a proper pavement!', 'Wheee! Do not tell my doctor.', 'At last, something that moves!'], priority: 3, cooldown: 14 },
  beltSplit: { lines: ['My left half is leaving!', 'Pick ONE direction, potatoes!', 'I am not a wishbone!'], priority: 3, cooldown: 14 },
  soaked: { lines: ['I already had my bath!', 'My perm! My beautiful perm!', 'I am a grandma, not a geranium!', 'Now my biscuits are soup!'], priority: 4, cooldown: 7 },
  seesaw: { lines: ['Are we going up or down?', 'I didn’t sign up for gymnastics!', 'Someone get off the other end!'], priority: 3, cooldown: 12 },
  takeOff: { lines: ['I CAN FLY!', 'Put me down this instant!', 'Where is my parachute?'], priority: 5, cooldown: 1 },
  touchDown: { lines: ['Again! Again!', 'My stomach is still up there!', 'Tell my doctor NOTHING.'], priority: 5, cooldown: 3 },
  board: { lines: ['Mind the gap, children!', 'Everybody on? Wipe your feet!'], priority: 3, cooldown: 14 },
  allAboard: { lines: ['Is this thing insured?', 'Next stop, the bingo hall!', 'Hold on to your teeth!'], priority: 4, cooldown: 4 },
  duckPond: { lines: ['This is no time for a swim!', 'Come out, those are the ducks’!', 'He has no towel!'], priority: 4, cooldown: 4 },
  repeatFail: { lines: ['Who hired you people?', 'The same one? AGAIN?', 'Shall I carry YOU?'], priority: 4, cooldown: 0 },
  practice: { lines: ['Ooh! I’m sliding!'], priority: 5, cooldown: 0 },
  practiceMiss: { lines: ['Never mind, dear. Again!', 'Nearly! One more time.'], priority: 5, cooldown: 0 },
};

/** Picks lines with per-key cooldowns, a global gap, priority interrupts and no immediate repeats. */
export class DialogueSystem {
  private lastSaid = new Map<DialogueKey, number>();
  /** recently used line indices per key, newest last: a line only comes back once the others had a turn */
  private used = new Map<DialogueKey, number[]>();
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
    const used = this.used.get(key) ?? [];
    const fresh = e.lines.map((_, i) => i).filter((i) => !used.includes(i));
    const idx = fresh[Math.floor(this.rng() * fresh.length)] ?? 0;
    used.push(idx);
    while (used.length > Math.max(0, e.lines.length - 1)) used.shift();
    this.used.set(key, used);
    this.lastSaid.set(key, now);
    this.busyUntil = now + this.globalGap;
    this.currentPriority = e.priority;
    return e.lines[idx]!;
  }
}
