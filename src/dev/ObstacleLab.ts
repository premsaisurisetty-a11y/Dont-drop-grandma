import { COMBOS, CHUNK_LEN, ENDLESS_START_Z, SEQUENCES, chunkStart, generateChunk, type TemplateKind } from '../maps/Endless';
import { PLATFORM_KINDS, isPlatform, type PlatformKind } from '../maps/Platforms';
import { DIFFICULTIES, isDifficulty, type Difficulty } from '../config/difficulty';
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
 * Seesaws, trampolines and moving bridges have a list of their own at the top, with difficulty, team size, seed and where to
 * start: ?obstacle=trampBig, ?obstacle=platforms (all twelve in a row) or ?obstacle=route (the ordinary Endless route), and
 * &difficulty=hard &team=4 &seed=7 &from=600. R or the button starts the same thing again at once.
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
export const PLATFORM_NAMES: Record<PlatformKind, string> = {
  seesaw: 'Seesaw 1: standard', seesawLong: 'Seesaw 2: long', seesawDouble: 'Seesaw 3: two in a row', seesawSide: 'Seesaw 4: tips sideways',
  tramp: 'Trampoline 1: small', trampBig: 'Trampoline 2: large', trampDouble: 'Trampoline 3: double bounce', trampAngled: 'Trampoline 4: angled',
  bridge: 'Bridge 1: straight', bridgeSide: 'Bridge 2: sideways', bridgeLift: 'Bridge 3: lift', bridgeTwo: 'Bridge 4: two stages',
};
/** All twelve platforms, one family after the other, easy ones first. */
export const PLATFORM_COURSE: TemplateKind[] = ['seesaw', 'tramp', 'bridge', 'seesawLong', 'trampBig', 'bridgeSide', 'seesawSide', 'trampAngled', 'bridgeLift', 'seesawDouble', 'trampDouble', 'bridgeTwo'];

export interface LabChoice {
  /** walk the whole course instead of one kind over and over */
  course: boolean;
  kinds: TemplateKind[];
  /** …of these instead of the machines */
  list?: TemplateKind[];
  /** the generator's own route */
  ordinary?: boolean;
  /** 0 = as it first appears in a run, 1 = at full depth */
  level: number;
}

/** "jet", "hammerSwing+jet" … → what to build; anything unknown gives the single hammer. */
export function parseLab(text: string | null): TemplateKind[] {
  const kinds = (text ?? '').split('+').filter((k): k is MachineKind | 'hurdle' | 'ramp' | 'milk' | 'truck' | 'balls' | PlatformKind => k in LAB_NAMES || isPlatform(k) || k in TOY_KINDS || ['hurdle', 'ramp', 'milk'].includes(k));
  return kinds.length ? kinds.slice(0, 2) : ['hammer'];
}

/** Endless, but every second chunk holds the chosen obstacle and the ones between are empty. */
export function useLab(sim: Simulation, choice: LabChoice): void {
  if (choice.ordinary) return void (sim.chunkSource = null);
  const list = choice.list ?? COURSE;
  sim.chunkSource = (seed, i) => generateChunk(seed, i, i % 2 ? (choice.course ? [list[((i - 1) / 2) % list.length]!] : choice.kinds) : [], choice.level);
}

/** The panel in the corner. `restart` starts a fresh run with the new choice. */
export function openLab(sim: Simulation, first: string | null, restart: () => void, impact: string | null = null, toys: string | null = null): void {
  const choice: LabChoice = { course: first === 'course' || first === 'platforms', kinds: parseLab(first), level: 0, ...(first === 'platforms' ? { list: PLATFORM_COURSE } : {}), ordinary: first === 'route' };
  const query = new URLSearchParams(location.search);
  const number = (name: string, or: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(query.get(name) ?? or)) || lo));
  const setup = {
    seed: number('seed', LAB_SEED, 1, 2 ** 31),
    difficulty: (isDifficulty(query.get('difficulty')) ? query.get('difficulty') : sim.difficulty) as Difficulty,
    team: number('team', sim.players.length, 1, 4),
    from: number('from', 0, 0, 20000), // m, only on the ordinary route
  };
  let preset: PresetName = impact && impact in PRESETS ? (impact as PresetName) : 'enhanced';
  sim.impact = PRESETS[preset];
  let toy: ToyPreset = toys && toys in TOY_PRESETS ? (toys as ToyPreset) : 'final';
  sim.toys = TOY_PRESETS[toy];
  useLab(sim, choice);
  const again = () => {
    if (innerWidth < 900) fold(true);
    useLab(sim, choice);
    sim.difficulty = setup.difficulty;
    if (sim.players.length !== setup.team) sim.setAiCount(setup.team - 1);
    restart();
    // the same course from the same moment, whichever preset it is
    sim.setCourse('endless', setup.seed);
    sim.moverTime = sim.prevMoverTime = 0;
    const chunk = choice.ordinary ? Math.floor((setup.from + ENDLESS_START_Z) / CHUNK_LEN) : 1;
    sim.checkpointIndex = chunk - 1; // -1: from the very start
    if (chunk > 0) sim.streamCourse(chunkStart(chunk) - 2.4);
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
  // on the right, where neither the menu nor the HUD has anything to press; on a phone only the title shows, on the left
  root.style.cssText = `${innerWidth < 900 ? 'left' : 'right'}:8px;` + 'position:fixed;bottom:8px;z-index:60;font:600 12px Fredoka,system-ui;color:#2b1840;background:#fff7eaee;border:2px solid #2b1840;border-radius:10px;padding:6px;max-height:52vh;overflow:auto;';
  const title = document.createElement('button');
  title.textContent = 'OBSTACLE LAB (development)';
  const list = document.createElement('div');
  /** folded, it leaves the thumbs their place */
  const fold = (away: boolean) => {
    list.hidden = away;
    root.style.width = away ? '150px' : '248px';
  };
  fold(innerWidth < 900);
  title.onclick = () => fold(!list.hidden);
  const style = 'display:block;width:100%;text-align:left;font:inherit;color:inherit;background:none;border:0;padding:4px 6px;border-radius:6px;cursor:pointer';
  title.style.cssText = style;
  const buttons: [HTMLButtonElement, string][] = [];
  const paint = () => buttons.forEach(([b, k]) => (b.style.background = k === (choice.ordinary || choice.list ? '' : choice.course ? 'course' : choice.kinds.join('+')) || k === `level ${choice.level}` || k === `impact ${preset}` || k === `toys ${toy}` ? '#ffc93c' : 'none'));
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
  // ── platforms: one list, and what to try them with ──
  const row = (label: string, control: HTMLElement) => {
    const l = document.createElement('label');
    l.style.cssText = 'display:flex;align-items:center;gap:6px;padding:2px 6px;font-weight:500';
    const s = document.createElement('span');
    s.textContent = label;
    s.style.width = '58px';
    control.style.cssText = 'flex:1;min-width:0;font:inherit;color:inherit;border:1px solid #2b184066;border-radius:6px;padding:2px 4px;background:#fff';
    l.append(s, control);
    list.append(l);
  };
  const choose = (name: string, options: [string, string][], value: string, use: (v: string) => void) => {
    const s = document.createElement('select');
    s.dataset.lab = name;
    for (const [v, text] of options) s.append(new Option(text, v, false, v === value));
    s.value = value;
    s.onchange = () => {
      use(s.value);
      paint();
      s.blur();
      again();
    };
    return s;
  };
  const pick = choose('platform', [['', '– choose –'], ...PLATFORM_KINDS.slice().sort((a, b) => PLATFORM_NAMES[a].localeCompare(PLATFORM_NAMES[b])).map((k): [string, string] => [k, PLATFORM_NAMES[k]]), ['platforms', 'All twelve in a row'], ...SEQUENCES.map((s): [string, string] => [s.join('>'), s.map((k) => PLATFORM_NAMES[k].split(':')[0]).join(' then ')]), ['route', 'Ordinary Endless route']], choice.ordinary ? 'route' : choice.list ? 'platforms' : !choice.course && isPlatform(choice.kinds[0]!) ? choice.kinds[0]! : '', (v) => {
    choice.ordinary = v === 'route';
    choice.course = v === 'platforms' || v.includes('>');
    if (v === 'platforms') choice.list = PLATFORM_COURSE;
    else if (v.includes('>')) choice.list = v.split('>') as TemplateKind[];
    else delete choice.list;
    if (isPlatform(v)) choice.kinds = [v];
  });
  row('Platform', pick);
  row('Difficulty', choose('difficulty', Object.entries(DIFFICULTIES).map(([k, d]): [string, string] => [k, d.label]), setup.difficulty, (v) => (setup.difficulty = v as Difficulty)));
  row('Team', choose('team', [1, 2, 3, 4].map((n): [string, string] => [`${n}`, n === 1 ? 'you alone' : `${n} carriers`]), `${setup.team}`, (v) => (setup.team = Number(v))));
  row('From', choose('from', [0, 150, 300, 450, 600, 850, 1000].map((m): [string, string] => [`${m}`, `${m} m (route only)`]), `${setup.from}`, (v) => (setup.from = Number(v))));
  const seed = document.createElement('input');
  seed.type = 'number';
  seed.min = '1';
  seed.value = `${setup.seed}`;
  seed.dataset.lab = 'seed';
  seed.onchange = () => {
    setup.seed = Math.min(2 ** 31, Math.max(1, Math.round(Number(seed.value)) || 1));
    seed.value = `${setup.seed}`;
    seed.blur();
    again();
  };
  seed.addEventListener('keydown', (e) => e.stopPropagation()); // typing a number is not playing
  row('Seed', seed);
  add('Again, exactly the same', 'again', () => {});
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
  const plain = () => {
    choice.ordinary = false;
    delete choice.list;
    pick.value = '';
  };
  add('Course: all 13 machines', 'course', () => (plain(), (choice.course = true)));
  const single = (kinds: TemplateKind[]) => () => (plain(), (choice.course = false), (choice.kinds = kinds));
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
  if (setup.team !== sim.players.length) sim.setAiCount(setup.team - 1);
  sim.difficulty = setup.difficulty;
}
