import { COMBOS, generateChunk, type TemplateKind } from '../maps/Endless';
import type { MachineKind } from '../maps/Machines';
import type { Simulation } from '../sim/Simulation';
import { PRESETS, PRESET_NAMES, type PresetName } from './ImpactPresets';
import { TOY_NAMES, TOY_PRESETS, type ToyPreset } from './ToyPresets';

/**
 * Development only: walk straight up to any Endless machine instead of playing hundreds of metres first.
 * `npm run dev`, then http://localhost:5173/?obstacle (a panel with every variation) or ?obstacle=jetSweep.
 * A, B and C (or the keys 1, 2, 3) switch how hard the machines hit, and start the same course again from the same moment:
 * same seed, same clock, so only the impact differs. ?obstacle=course&impact=chaos starts there. What happened on the
 * course is counted for each of the three.
 * The toy truck and the balls are here too (?obstacle=truck, ?obstacle=balls), with their own three versions: the keys
 * 4, 5, 6 or &toys=original, limited or final.
 * Every choice puts the team right in front of the machine, already carrying. The mouse stays free (look round with the
 * arrow keys), so the panel can be clicked while playing.
 * Public builds do not contain this file: main.ts only imports it when OBSTACLE_LAB is on (see vite.config.ts).
 */
export const TOY_KINDS = { truck: 'Toy truck', balls: 'Beach balls' } as const;
export const LAB_NAMES: Record<MachineKind, string> = {
  hammer: 'Hammer: single', hammer2: 'Hammer: double-ended', hammerPair: 'Hammer: alternating pair', hammerSwing: 'Hammer: pendulum',
  beltBack: 'Belt: backwards', beltForward: 'Belt: forwards', beltSide: 'Belt: sideways', beltSplit: 'Belt: two ways at once', beltReverse: 'Belt: reversing',
  jet: 'Water: single jet', jetAlternate: 'Water: left and right', jetSweep: 'Water: sweeping', jetBursts: 'Water: timed bursts',
};

/** Every machine once, easy ones first, with a breather between them. The same for all presets. */
export const COURSE: TemplateKind[] = ['hammer', 'beltBack', 'jet', 'beltSide', 'hammer2', 'beltSplit', 'jetAlternate', 'hammerSwing', 'beltReverse', 'jetSweep', 'hammerPair', 'beltForward', 'jetBursts'];
export const LAB_SEED = 20261228;

export interface LabChoice {
  /** walk the whole course instead of one kind over and over */
  course: boolean;
  kinds: TemplateKind[];
  /** 0 = as it first appears in a run, 1 = at full depth */
  level: number;
}

/** "jet", "hammerSwing+jet" … → what to build; anything unknown gives the single hammer. */
export function parseLab(text: string | null): TemplateKind[] {
  const kinds = (text ?? '').split('+').filter((k): k is MachineKind | 'hurdle' | 'ramp' | 'milk' | 'truck' | 'balls' => k in LAB_NAMES || k in TOY_KINDS || ['hurdle', 'ramp', 'milk'].includes(k));
  return kinds.length ? kinds.slice(0, 2) : ['hammer'];
}

/** Endless, but every second chunk holds the chosen obstacle and the ones between are empty. */
export function useLab(sim: Simulation, choice: LabChoice): void {
  sim.chunkSource = (seed, i) => generateChunk(seed, i, i % 2 ? (choice.course ? [COURSE[((i - 1) / 2) % COURSE.length]!] : choice.kinds) : [], choice.level);
}

/** The panel in the corner. `restart` starts a fresh run with the new choice. */
export function openLab(sim: Simulation, first: string | null, restart: () => void, impact: string | null = null, toys: string | null = null): void {
  const choice: LabChoice = { course: first === 'course', kinds: parseLab(first), level: 0 };
  let preset: PresetName = impact && impact in PRESETS ? (impact as PresetName) : 'enhanced';
  sim.impact = PRESETS[preset];
  let toy: ToyPreset = toys && toys in TOY_PRESETS ? (toys as ToyPreset) : 'final';
  sim.toys = TOY_PRESETS[toy];
  useLab(sim, choice);
  const again = () => {
    restart();
    // the same course from the same moment, whichever preset it is
    sim.setCourse('endless', LAB_SEED);
    sim.moverTime = sim.prevMoverTime = 0;
    sim.restartFromCheckpoint();
  };
  const tally = Object.fromEntries(Object.keys(PRESETS).map((k) => [k, { hits: 0, near: 0, saved: 0, drops: 0 }])) as Record<PresetName, { hits: number; near: number; saved: number; drops: number }>;
  const count = (k: 'hits' | 'near' | 'saved' | 'drops') => () => ((tally[preset][k] += 1), score());
  sim.events.on('knockback', count('hits'));
  sim.events.on('bonk', count('hits'));
  sim.events.on('soaked', (e) => e.playerId >= 0 && count('hits')());
  sim.events.on('emergency', count('near'));
  sim.events.on('caught', count('saved'));
  sim.events.on('fall', count('drops'));
  const root = document.createElement('div');
  root.id = 'obstacle-lab';
  root.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:60;font:600 12px Fredoka,system-ui;color:#2b1840;background:#fff7eaee;border:2px solid #2b1840;border-radius:10px;padding:6px;max-height:62vh;overflow:auto;width:190px';
  const title = document.createElement('button');
  title.textContent = 'OBSTACLE LAB (development)';
  const list = document.createElement('div');
  list.hidden = innerWidth < 900;
  title.onclick = () => (list.hidden = !list.hidden);
  const style = 'display:block;width:100%;text-align:left;font:inherit;color:inherit;background:none;border:0;padding:4px 6px;border-radius:6px;cursor:pointer';
  title.style.cssText = style;
  const buttons: [HTMLButtonElement, string][] = [];
  const paint = () => buttons.forEach(([b, k]) => (b.style.background = k === (choice.course ? 'course' : choice.kinds.join('+')) || k === `level ${choice.level}` || k === `impact ${preset}` || k === `toys ${toy}` ? '#ffc93c' : 'none'));
  const add = (label: string, key: string, act: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = style;
    b.dataset.lab = key;
    b.onclick = () => {
      act();
      paint();
      b.blur(); // so SPACE jumps instead of pressing it again
      again();
    };
    buttons.push([b, key]);
    list.append(b);
  };
  const table = document.createElement('div');
  table.style.cssText = 'padding:2px 6px 6px;font-weight:500;font-size:11px;white-space:pre-line;border-bottom:2px solid #2b1840;margin-bottom:4px';
  const score = () => (table.textContent = `hits / near-drops / saved / dropped\n${(Object.keys(PRESETS) as PresetName[]).map((k) => `${PRESET_NAMES[k][0]}   ${tally[k].hits} / ${tally[k].near} / ${tally[k].saved} / ${tally[k].drops}`).join('\n')}`);
  const use = (k: PresetName) => {
    preset = k;
    sim.impact = PRESETS[k];
  };
  for (const k of Object.keys(PRESETS) as PresetName[]) add(PRESET_NAMES[k], `impact ${k}`, () => use(k));
  const useToys = (k: ToyPreset) => {
    toy = k;
    sim.toys = TOY_PRESETS[k];
  };
  for (const k of Object.keys(TOY_PRESETS) as ToyPreset[]) add(TOY_NAMES[k], `toys ${k}`, () => useToys(k));
  list.append(table);
  score();
  window.addEventListener('keydown', (e) => {
    const k = (Object.keys(PRESETS) as PresetName[])[['Digit1', 'Digit2', 'Digit3'].indexOf(e.code)];
    const t = (Object.keys(TOY_PRESETS) as ToyPreset[])[['Digit4', 'Digit5', 'Digit6'].indexOf(e.code)];
    if ((!k && !t) || e.repeat) return;
    if (k) use(k);
    if (t) useToys(t);
    paint();
    again();
  });
  add('Course: all 13 machines', 'course', () => (choice.course = true));
  const single = (kinds: TemplateKind[]) => () => ((choice.course = false), (choice.kinds = kinds));
  for (const k of ['truck', 'balls'] as const) add(TOY_KINDS[k], k, single([k]));
  for (const k of Object.keys(LAB_NAMES) as MachineKind[]) add(LAB_NAMES[k], k, single([k]));
  for (const c of COMBOS) add(c.join(' + '), c.join('+'), single([...c]));
  add('As first met', 'level 0', () => (choice.level = 0));
  add('As at 600 m and beyond', 'level 1', () => (choice.level = 1));
  root.append(title, list);
  // clicks here are not clicks on the game
  for (const e of ['pointerdown', 'mousedown', 'touchstart'] as const) root.addEventListener(e, (x) => x.stopPropagation());
  document.body.append(root);
  paint();
}
