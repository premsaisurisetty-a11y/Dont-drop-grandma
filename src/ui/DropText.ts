import type { DropCause, DropInfo } from '../sim/DropCause';

/** Turns the simulation's drop cause into one clear line and one thing to try. Pure text. */
const THING: Record<string, string> = {
  car: 'a car', lorry: 'a lorry', bike: 'a motorbike',
  truck: 'the toy truck', ball: 'a beach ball', lamp: 'the swinging lamp', door: 'the sliding doors',
  hammer: 'the foam hammer', water: 'the water cannon',
};
/** Hazards that need other advice than "go straight after it". */
const HAZARD_TIP: Record<string, (steady: string) => string> = {
  hammer: () => 'Watch it come round, then cross right behind it.',
  water: (steady) => `Cross while the light is off. If it gets you, hold ${steady} to brace.`,
};
const PLATFORM: Record<string, (steady: string) => [string, string, string]> = {
  seesaw: (steady) => ['Tipped by the seesaw', 'The seesaw moved faster than the team.', `Cross the middle together and slowly; hold ${steady} as it tips.`],
  landing: (steady) => ['Hard landing', 'The chair was askew when the team came down.', `Hold ${steady} before the jump and in the air.`],
  ride: (steady) => ['Shaken by the bridge', 'The bridge set off or stopped under the team.', `Stand still and hold ${steady} during the ride.`],
  pond: () => ['Into the duck pond', 'Grandma went for a swim.', 'Get everybody aboard before it moves, and stay in the middle.'],
};
const SURPRISE: Record<string, string> = { sneeze: 'a sneeze', shift: 'Grandma shifting her weight', reach: 'Grandma reaching for a cookie', doze: 'Grandma dozing off', look: 'Grandma looking round' };

/** Collider names → words. Unknown names stay generic rather than guessing. */
export function obstacleName(name = ''): string {
  const n = name.toLowerCase();
  for (const k of ['sofa', 'shelf', 'counter', 'planter', 'stall', 'basket', 'ramp']) if (n.includes(k)) return k === 'basket' ? 'the baskets' : `the ${k}`;
  if (n.includes('landing')) return 'the ramp';
  if (n.includes('bridge rail')) return 'the rail of the bridge';
  if (n.includes('terrace')) return 'the terrace';
  if (n.includes('barrier')) return 'the foam barrier';
  if (n.includes('hammer')) return 'the hammer machine';
  if (n.includes('rail')) return 'the side of the belt';
  if (n.includes('hydrant')) return 'the hydrant';
  if (n.includes('boundary')) return 'the fence';
  if (n.includes('wall') || n.startsWith('part') || n.includes('hall')) return 'a wall';
  return 'something';
}

export interface DropText {
  title: string;
  detail: string;
  tip: string;
}

export function describeDrop(d: DropInfo, nameOf: (id: number) => string, localId: number, touch: boolean): DropText {
  const steady = touch ? 'STEADY' : 'Q';
  const you = d.playerId === localId;
  const who = d.playerId === undefined ? 'Someone' : you ? 'You' : nameOf(d.playerId);
  const their = you ? 'your' : 'their';
  const thing = THING[d.what ?? ''] ?? 'something';
  const hit = d.playerId === undefined ? `The chair was hit by ${thing}` : `${who} ${you ? 'were' : 'was'} hit by ${thing}`;
  const C: Record<DropCause, [string, string, string]> = {
    traffic: ['Hit by traffic', `${hit}.`, 'Wait behind the line until the light turns green.'],
    hazard: [`Hit by ${thing}`, `${hit}.`, HAZARD_TIP[d.what ?? '']?.(steady) ?? 'Watch it swing past, then go straight after it.'],
    collision: ['Lost balance after a collision', `The chair bumped into ${obstacleName(d.what)}.`, 'Slow down and leave more room for the poles.'],
    lostGrip: ['Lost grip', `${who} lost ${their} grip on the handle.`, `Walk instead of sprinting; hold ${steady} to get grip back.`],
    letGo: ['Let go of the chair', `${who} let go of the handle.`, 'Keep hold until she is safely down.'],
    platform: PLATFORM[d.what ?? '']?.(steady) ?? ['Off balance', 'The ground moved under the team.', `Hold ${steady} while it moves.`],
    belt: ['Pulled apart by the belts', 'The two belts took the carriers different ways.', 'Keep everyone on the same belt, and walk against it.'],
    tantrum: ['Slipper tantrum', 'Grandma got so cross she shook the chair.', 'Smooth carrying and cookies keep her calm.'],
    surprise: ['Caught by surprise', `It was ${SURPRISE[d.what ?? ''] ?? 'a sudden movement'}.`, `Hold ${steady} as soon as the warning shows.`],
    jump: ['Tipped by a jump', 'The chair tilted as the team jumped.', `Jump straight on, then hold ${steady} to land level.`],
    sprint: ['Tilted too far while sprinting', 'The chair leaned over at full speed.', 'Ease off before you turn.'],
    tilt: ['Chair tilted too far', `It leaned ${d.tilt}° before she slid off.`, `Hold ${steady} when the arrow on the floor appears.`],
  };
  const [title, detail, tip] = C[d.cause];
  if (!d.missedCatch) return { title, detail, tip };
  return { title: 'Missed the emergency catch', detail: `${detail} The chair wasn’t level in time to save her.`, tip: `Hold ${steady} and stand still until she sits back.` };
}
