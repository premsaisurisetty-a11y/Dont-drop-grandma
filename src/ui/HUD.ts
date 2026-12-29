import type { Simulation } from '../sim/Simulation';
import type { RunStats } from '../core/types';
import { TUNING as T } from '../config/tuning';
import { trafficThreats } from '../sim/Danger';
import { TUTORIAL_STEPS } from '../sim/Tutorial';
import { describeDrop } from './DropText';
import { currentHint } from './Hints';
import { MachineCoach } from './MachineCoach';
import { Cheers, type Rank } from './Cheers';
import { isDifficulty, type Difficulty } from '../config/difficulty';
import { ENDLESS_LIVES, chunkAt, nextMilestone } from '../maps/Endless';
import { ACHIEVEMENTS, formatTime, type Achievement, type ProgressManager } from '../storage/ProgressManager';

import { grandmaFace, type FaceMood } from './GrandmaFace';
import { hydrateIcons, icon, teamBadge, type IconName } from './icons';
import type { Highlight } from './Highlights';
import { bestLine, resultTiles, starNote } from './Results';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const SCREENS = [
  'screen-title', 'screen-online', 'screen-room', 'screen-settings', 'screen-controls', 'screen-credits', 'screen-achievements',
  'screen-pause', 'screen-fail', 'screen-win',
] as const;
export type ScreenId = (typeof SCREENS)[number];
/** Screens that open on top of another one and go back to it. */
const SUB: ScreenId[] = ['screen-settings', 'screen-controls', 'screen-credits', 'screen-achievements'];

export interface HudActions {
  play: () => void;
  online: () => void;
  retry: () => void;
  restart: () => void;
  resume: () => void;
  menu: () => void;
  setTeam: (ai: number) => void;
  setDifficulty: (difficulty: Difficulty) => void;
  setCourse: (course: 'story' | 'endless') => void;
  highlight: () => Highlight | null;
  continueEndless: () => void;
  click: () => void;
  skipTutorial: () => void;
  replayTutorial: () => void;
  copyPlaytest: () => void;
}

const VEHICLE_ICON: Record<string, IconName> = { car: 'car', lorry: 'lorry', bike: 'bike' };

const SURPRISE: Record<string, [IconName, string]> = {
  sneeze: ['sneeze', 'Sneeze coming'],
  shift: ['sway', 'She’s shifting her weight'],
  reach: ['cookie', 'She’s reaching for a cookie'],
  doze: ['sleep', 'She’s nodding off'],
  look: ['eye', 'She spotted something'],
};
/** Seconds of play before the keyboard reminder at the bottom goes away. */
const KEYS_SHOWN = 14;

/** Only touch the page when something changed: layout work is the interface's main cost. */
function setHtml(el: HTMLElement, html: string): void {
  if (el.dataset.h === html) return;
  el.dataset.h = html;
  el.innerHTML = html;
}
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** DOM HUD + overlays. Reads sim state each frame; buttons call the actions given to it. */
export class HUD {
  private rageFill = $('rage-fill');
  private rageFace = $('rage-face');
  private rageEmoji = $('rage-emoji');
  private bestEl = $('best');
  private root = $('hud');
  private traffic = { left: $('traffic-left'), right: $('traffic-right') };
  private tutorialEl = $('tutorial');
  private dots = $('tutorial-dots');
  private timer = $('timer');
  private distanceEl = $('distance');
  private livesEl = $('lives');
  private cookieCount = $('cookie-count');
  private progress = $('progress-fill');
  private progressBar = $('progress');
  private objective = $('objective');
  private bubbleDot = $('balance-dot');
  private balanceRing = $('balance');
  private grips = $('grips');
  private prompt = $('prompt');
  private speech = $('speech');
  private topEl = $('top-center');
  private emergency = $('emergency');
  private emergencyBar = $('emergency-bar');
  private surprise = $('surprise');
  private surpriseText = $('surprise-text');
  private surpriseBar = $('surprise-bar');
  private surpriseSeen = { key: '', total: 1 };
  private tantrum = $('tantrum-banner');
  private toast = $('toast');
  private achieveToast = $('achieve-toast');
  private speechHidden = false;
  private keysTimer = KEYS_SHOWN;
  private toastTimer = 0;
  private achieveTimer = 0;
  private achieveQueue: Achievement[] = [];
  current: ScreenId | null = null;
  /** where Back goes from Settings, Controls, Credits and Awards */
  private cameFrom: ScreenId = 'screen-title';
  private shownAt = 0;
  private promptHtml = '';
  private dotStep = -1;
  /** best Endless distance when this run began (so "new best" can be shown as it happens) */
  bestAtStart = 0;

  /** short tips for the first hammers, belts and water cannons this player meets */
  private coach!: MachineCoach;

  constructor(
    private sim: Simulation,
    private progressStore: ProgressManager,
    actions: HudActions,
    private touch: boolean,
  ) {
    this.coach = new MachineCoach(progressStore.data.machinesMet, () => progressStore.save());
    hydrateIcons();
    this.dots.innerHTML = TUTORIAL_STEPS.map(() => '<i></i>').join('');
    const on = (id: string, fn: () => void) =>
      ($(id).onclick = () => {
        actions.click();
        fn();
      });
    on('btn-play', actions.play);
    on('btn-online', actions.online);
    on('btn-retry', actions.retry);
    on('btn-restart-fail', actions.restart);
    on('btn-fail-menu', actions.menu);
    on('btn-replay', actions.restart);
    on('btn-continue', actions.continueEndless);
    on('btn-resume', actions.resume);
    on('btn-pause-restart', actions.restart);
    on('btn-pause-menu', actions.menu);
    on('btn-menu-win', actions.menu);
    on('btn-achievements', () => this.showAchievements());
    for (const id of ['btn-settings', 'btn-pause-settings']) on(id, () => this.open('screen-settings'));
    for (const id of ['btn-controls', 'btn-pause-controls']) on(id, () => this.open('screen-controls'));
    on('btn-credits', () => this.open('screen-credits'));
    for (const id of ['btn-settings-back', 'btn-controls-back', 'btn-credits-back', 'btn-ach-back']) on(id, () => this.back());
    on('btn-skip-tutorial', actions.skipTutorial);
    on('btn-tutorial', actions.replayTutorial);
    on('btn-tutorial-menu', actions.replayTutorial);
    on('btn-playtest', actions.copyPlaytest);
    // jumping (SPACE) as she falls must not press the button that has just appeared under the key
    for (const type of ['keydown', 'keyup'] as const)
      window.addEventListener(type, (e) => (e.code === 'Space' || e.code === 'Enter') && performance.now() - this.shownAt < 700 && (this.current === 'screen-fail' || this.current === 'screen-win') && e.preventDefault(), true);
    for (const el of document.querySelectorAll<HTMLInputElement>('input[name="route"]')) {
      el.checked = el.value === progressStore.data.route;
      el.onchange = () => {
        actions.click();
        actions.setCourse(el.value === 'endless' ? 'endless' : 'story');
        this.refreshTitleStats();
      };
    }
    sim.events.on('course', () => this.onCourseChanged());
    for (const el of document.querySelectorAll<HTMLInputElement>('input[name="difficulty"]')) {
      el.checked = el.value === progressStore.data.difficulty;
      el.onchange = () => {
        if (!isDifficulty(el.value)) return;
        actions.click();
        actions.setDifficulty(el.value);
        this.refreshTitleStats();
      };
    }
    document.querySelectorAll<HTMLButtonElement>('#team-chips .chip').forEach((b) => {
      b.onclick = () => {
        actions.click();
        actions.setTeam(Number(b.dataset.ai));
        this.refreshTeamChips();
      };
    });
    this.onCourseChanged();
    this.rebuildGrips();
    this.refreshTeamChips();
    this.refreshTitleStats();

    sim.events.on('team', () => this.rebuildGrips());
    this.cheers = new Cheers(sim, (text, ic) => this.putToast(text, ic));
    const enhanced = () => sim.impact.flair > 0;
    sim.events.on('checkpoint', ({ index }) => this.showToast(sim.level.checkpoints[index]?.name.toUpperCase() ?? 'CHECKPOINT', 'flag', 'place'));
    sim.events.on('caught', ({ lastSecond, practice }) => {
      this.showToast(practice ? 'NICE CATCH!' : lastSecond ? 'LAST-SECOND SAVE!' : enhanced() ? 'GRANDMA SAVED!' : 'CAUGHT HER!', 'hands');
      this.caughtTimer = 0.6;
    });
    sim.events.on('nearMiss', ({ what }) => this.showToast('THAT WAS CLOSE!', VEHICLE_ICON[what] ?? 'car', 'moment'));
    sim.events.on('milestone', ({ distance }) => this.showToast(`${distance} m!`, 'party', 'trouble'));
    sim.events.on('tutorial', ({ step }) => step === 'done' && this.showToast('YOU’RE READY!', 'party'));
    sim.events.on('knockback', ({ playerId }) => playerId === sim.localIndex && (enhanced() ? this.cheers.bonk() : this.showToast('BONK!')));
    sim.events.on('cookie', ({ count, total }) => count === total && this.showToast('ALL COOKIES!', 'cookie', 'moment'));
    sim.events.on('wig', ({ state }) => {
      if (state === 'off') this.showToast('THE WIG! GO GET IT!', 'wig');
      if (state === 'rescued') this.showToast('WIG RESCUED!', 'wig');
    });
    sim.events.on('release', ({ playerId, reason }) => {
      if (playerId === sim.localIndex && (reason === 'grip' || reason === 'stretch')) this.showToast('LOST YOUR GRIP!', undefined, 'moment');
    });
    sim.events.on('restart', () => (this.keysTimer = KEYS_SHOWN));
    // the statistics come with the event: a guest's own copy of the simulation doesn't count them
    sim.events.on('runOver', (s) => (this.overStats = s));
    sim.events.on('failed', ({ message, drop }) => {
      const why = describeDrop(drop, (id) => sim.players[id]?.name ?? 'A teammate', sim.localIndex, touch);
      $('fail-cause').textContent = why.title;
      $('fail-detail').textContent = why.detail;
      $('fail-tip').textContent = why.tip;
      const endless = sim.course === 'endless';
      const over = sim.runOver;
      const left = ENDLESS_LIVES - sim.drops;
      const best = this.progressStore.data.endlessRecords[sim.difficulty] ?? 0;
      const isBest = over && best > this.bestAtStart && Math.floor(sim.distance) >= best && best > 0;
      $('fail-msg').textContent = over ? 'RUN OVER!' : message; // the distance gets a line of its own
      const key = touch ? '' : ' <small>[R]</small>';
      $('fail-face').innerHTML = grandmaFace(isBest ? 'HAPPY' : over ? 'ANGRY' : 'ANNOYED');
      $('btn-retry').innerHTML = `${icon('retry')}${over ? 'NEW RUN' : 'RETRY'}${key}`;
      $('btn-restart-fail').textContent = endless ? 'New run' : 'Restart level';
      $('btn-restart-fail').style.display = over ? 'none' : '';
      $('fail-best').style.display = isBest ? 'inline-flex' : 'none';
      $('fail-stats').innerHTML = !endless
        ? ''
        : sim.tutorial
          ? 'Practice: no life lost'
          : over
            ? `<span><span class="big">${Math.floor(sim.distance)} m</span><br />${bestLine(sim.distance, this.bestAtStart)}</span>`
            : `<span>${this.hearts(left)}</span>${left} ${left === 1 ? 'life' : 'lives'} left`;
      // between lives, only what went wrong matters; the whole story comes at the end of the run
      this.tiles('fail-grid', over ? this.overStats ?? sim.runStats() : null);
      this.highlight('fail-highlight', over ? actions.highlight() : null);
      this.show('screen-fail');
    });
  }

  private overStats: RunStats | null = null;
  private caughtTimer = 0;

  private hearts(left: number): string {
    return icon('heart').repeat(Math.max(0, left)) + icon('heartEmpty').repeat(Math.max(0, ENDLESS_LIVES - left));
  }

  private tiles(id: string, s: RunStats | null): void {
    $(id).innerHTML = s
      ? resultTiles(s, this.sim.course === 'story' ? this.sim.level.checkpoints.length : null)
          .map((t) => `<div class="tile">${icon(t.icon)}<b>${t.value}</b><small>${t.label}</small></div>`)
          .join('')
      : '';
  }

  private highlight(id: string, h: Highlight | null): void {
    $(id).innerHTML = h ? `${icon(h.icon)}<div><small>BEST MOMENT</small>${h.text}</div>` : '';
  }

  /** Story ↔ Endless: swap the progress bar for the distance counter and reset markers. */
  private onCourseChanged(): void {
    document.body.classList.toggle('endless', this.sim.course === 'endless');
    $('btn-pause-restart').querySelector('span')!.textContent = this.sim.course === 'endless' ? 'New run' : 'Restart level';
    this.progressBar.querySelectorAll('.progress-cp').forEach((el) => el.remove());
    if (this.sim.course === 'story') this.buildProgressBar();
    if (!this.sim.remote) for (const el of document.querySelectorAll<HTMLInputElement>('input[name="route"]')) el.checked = el.value === this.sim.course;
  }

  private buildProgressBar(): void {
    if (this.sim.course !== 'story') return;
    const start = this.sim.level.start.z;
    const fin = this.sim.level.finishZ;
    for (const cp of this.sim.level.checkpoints) {
      const m = document.createElement('div');
      m.className = 'progress-cp';
      m.style.left = `${((start - cp.z) / (start - fin)) * 100}%`;
      this.progressBar.appendChild(m);
    }
  }

  rebuildGrips(): void {
    this.grips.innerHTML = this.sim.players
      .map(
        (p) =>
          `<div class="grip${p.id === this.sim.localIndex ? ' me' : ''}" id="griprow-${p.id}">${teamBadge(p.id)}<span class="name">${p.id === this.sim.localIndex ? 'You' : p.name}</span><div class="bar"><div class="fill" id="grip-${p.id}"></div></div><span class="warn">!</span></div>`,
      )
      .join('');
  }

  refreshTeamChips(): void {
    const ai = this.sim.players.length - 1;
    document.querySelectorAll<HTMLButtonElement>('#team-chips .chip').forEach((b) => {
      const on = Number(b.dataset.ai) === ai;
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-label', `${Number(b.dataset.ai) + 1} carriers`);
    });
  }

  refreshTitleStats(): void {
    const d = this.progressStore.data;
    const bits: string[] = [];
    const add = (i: IconName, t: string) => bits.push(`<span>${icon(i)}${t}</span>`);
    const record = d.routeRecords[d.difficulty];
    if (d.route === 'endless') {
      const best = d.endlessRecords[d.difficulty];
      if (best) add('trophy', `Best ${best} m`);
    } else if (record) {
      add('clock', `Best ${formatTime(record.time)}`);
      add('star', `${record.stars}/3`);
    }
    if (d.totalCookies) add('cookie', `${d.totalCookies} eaten`);
    setHtml($('title-stats'), bits.join(''));
  }

  private showAchievements(): void {
    const got = new Set(this.progressStore.data.achievements);
    $('achievement-list').innerHTML = ACHIEVEMENTS.map(
      (a) => `<div class="ach ${got.has(a.id) ? 'got' : ''}">${icon(got.has(a.id) ? a.icon : 'lock')}<div><b>${a.name}</b><small>${a.desc}</small></div></div>`,
    ).join('');
    this.open('screen-achievements');
  }

  /** Open Settings, Controls, Credits or Awards on top of the current screen. */
  open(id: ScreenId): void {
    if (this.current && !SUB.includes(this.current)) this.cameFrom = this.current;
    this.show(id);
  }

  /** Escape and the Back buttons. Returns false where there is nothing to go back to. */
  back(): boolean {
    if (!this.current) return false;
    if (SUB.includes(this.current)) this.show(this.cameFrom);
    else if (this.current === 'screen-online') this.show('screen-title');
    else return false;
    return true;
  }

  show(id: ScreenId | null): void {
    const before = this.current;
    this.current = id;
    this.shownAt = performance.now();
    if (id && document.pointerLockElement?.id === 'game') document.exitPointerLock();
    for (const s of SCREENS) $(s).classList.toggle('visible', s === id);
    // the meters mean nothing before the run or on its result screen
    document.body.classList.toggle('menu', id !== null && (this.sim.phase === 'ready' || id === 'screen-fail' || id === 'screen-win'));
    if (id === 'screen-title') this.refreshTitleStats();
    if (id === null) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      return;
    }
    if (this.touch || id === before) return;
    // keyboard players land on the main button (or back on the one that opened the last screen)
    const opener = before && SUB.includes(before) ? { 'screen-settings': 'settings', 'screen-controls': 'controls', 'screen-credits': 'credits', 'screen-achievements': 'achievements' }[before as string] : null;
    const el = (opener && document.querySelector<HTMLElement>(`#${id} #btn-${opener}, #${id} #btn-pause-${opener}`)) || document.querySelector<HTMLElement>(`#${id} [data-primary]`);
    if (el && el.offsetParent) el.focus({ preventScroll: true });
  }

  private cheers!: Cheers;

  /** Big words over the game, one at a time: see Cheers for which may interrupt which. */
  showToast(text: string, ic?: IconName, rank: Rank = 'news'): void {
    this.cheers.say(text, rank, ic);
  }

  /** `text` can come from another player's game, so it is only ever set as text. */
  private putToast(text: string, ic?: IconName): void {
    this.toast.innerHTML = ic ? icon(ic) : '';
    const span = document.createElement('span');
    span.textContent = text;
    this.toast.appendChild(span);
    this.toast.classList.add('visible');
    this.toast.style.top = '';
    this.toastTimer = 1.6;
  }

  queueAchievement(a: Achievement): void {
    this.achieveQueue.push(a);
  }

  /** Settings → Grandma's subtitles. */
  setSubtitles(on: boolean): void {
    this.speechHidden = !on;
  }

  showVictory(s: RunStats, unlocked: Achievement[], newBest: boolean, highlight: Highlight | null, online: boolean): void {
    this.tiles('win-grid', s);
    $('win-stars').innerHTML = [1, 2, 3].map((n) => icon('star', n <= s.stars ? '' : 'off')).join('');
    $('win-stars').setAttribute('aria-label', `${s.stars} of 3 stars`);
    $('win-note').textContent = starNote(s);
    $('win-best').style.display = newBest ? 'inline-flex' : 'none';
    $('btn-continue').style.display = online ? 'none' : '';
    $('btn-replay').classList.toggle('primary', online);
    this.highlight('win-highlight', highlight);
    $('win-achievements').innerHTML = unlocked.map((a) => `<span class="chip-won">${icon(a.icon)}${a.name}</span>`).join('');
    setTimeout(() => this.show('screen-win'), 900);
  }

  /** Where the renderer should draw Grandma's face (CSS pixels). */
  portraitRect(): { x: number; y: number; w: number; h: number } | null {
    if (this.current !== null) return null; // menus dim the game: leave the window empty
    const b = this.rageFace.getBoundingClientRect();
    const e = this.rageFace.clientLeft;
    return { x: b.left + e, y: b.top + e, w: b.width - 2 * e, h: b.height - 2 * e };
  }

  update(dt: number, speechPos: { x: number; y: number; visible: boolean }, view: { steady: boolean; yaw: number; portrait: boolean }): void {
    const sim = this.sim;
    const r = sim.rage.value;
    this.rageFill.style.width = `${r}%`;
    this.rageFill.style.background = r > 75 ? '#c23a27' : r > 50 ? '#f2844f' : r > 25 ? '#ffc93c' : '#3fae6a';
    const face: FaceMood = sim.tantrumTimer > 0 ? 'TANTRUM' : sim.surprises.current?.kind === 'sneeze' ? 'SNEEZE' : sim.grandma.mood;
    if (!view.portrait && this.rageEmoji.dataset.mood !== face) {
      this.rageEmoji.dataset.mood = face;
      this.rageEmoji.innerHTML = grandmaFace(face);
    }
    this.rageFace.classList.toggle('live', view.portrait);
    this.rageFace.classList.toggle('alarm', sim.grandma.emergency || sim.tantrumTimer > 0);
    const t = formatTime(sim.time);
    setText(this.timer, t.slice(0, -2)); // whole seconds: tenths flicker and nobody needs them mid-run
    setText(this.cookieCount, sim.course === 'endless' ? `${sim.cookiesCollected}` : `${sim.cookiesCollected}/${sim.cookies.length}`);

    const start = sim.level.start.z;
    const fin = sim.level.finishZ;
    const z = sim.chairTrack.p.z;
    const prog = Math.max(0, Math.min(1, (start - z) / (start - fin)));
    this.progress.style.width = `${prog * 100}%`;
    this.progressBar.querySelectorAll('.progress-cp').forEach((el, i) => el.classList.toggle('done', sim.checkpointIndex >= i));
    if (sim.course === 'endless') {
      setText(this.distanceEl, `${Math.floor(sim.distance)} m`);
      const left = Math.max(0, ENDLESS_LIVES - sim.drops);
      if (this.livesEl.dataset.left !== String(left)) {
        this.livesEl.dataset.left = String(left);
        this.livesEl.innerHTML = this.hearts(left);
        this.livesEl.setAttribute('aria-label', `${left} lives left`);
      }
      const best = this.progressStore.data.endlessRecords[sim.difficulty] ?? 0;
      const beaten = this.bestAtStart > 0 && sim.distance > this.bestAtStart;
      setText(this.bestEl, beaten ? 'NEW BEST!' : best ? `Best ${best} m` : '');
      this.bestEl.classList.toggle('beaten', beaten);
    }
    setText(this.objective, this.goal(z));

    // balance bubble: dot drifts downhill with tilt (chair-local downhill → screen)
    const k = Math.min(1, sim.tiltDeg / 30);
    const reach = (this.balanceRing.clientWidth || 100) * 0.4;
    this.bubbleDot.style.transform = `translate(${(sim.downhill.x * k * reach).toFixed(1)}px, ${(sim.downhill.z * k * reach).toFixed(1)}px)`;
    this.balanceRing.className = sim.tiltDeg > 15 ? 'danger' : sim.tiltDeg > 8 ? 'warn' : '';

    for (const p of sim.players) {
      const el = document.getElementById(`grip-${p.id}`);
      if (el) {
        el.style.width = `${p.grip * 100}%`;
        el.style.opacity = p.handle ? '1' : '0.35';
        const row = document.getElementById(`griprow-${p.id}`)!;
        row.classList.toggle('low', !!p.handle && p.grip < T.feedback.lowGrip);
        row.classList.toggle('mid', !!p.handle && p.grip >= T.feedback.lowGrip && p.grip < 0.5);
      }
    }

    // Grandma is about to move: what, which way, how long, and what to do about it
    const s = sim.surprises.current;
    const playing = sim.phase === 'playing' && this.current === null;
    this.surprise.classList.toggle('visible', !!s && playing);
    if (s) {
      const key = `${s.kind}:${s.phase}`;
      if (key !== this.surpriseSeen.key || s.timer > this.surpriseSeen.total) this.surpriseSeen = { key, total: Math.max(0.1, s.timer) };
      const sided = s.kind === 'shift' || s.kind === 'reach' || s.kind === 'look';
      // chair-local +X → screen: flipped when the camera looks at her from the front
      const right = s.dir * Math.cos(view.yaw) > 0;
      const [ic, what] = SURPRISE[s.kind] ?? ['info', ''];
      setHtml(this.surpriseText, `${sided && !right ? icon('left') : ''} ${icon(ic)} ${what}. Hold ${this.touch ? 'STEADY' : 'Q'}!${sided && right ? ` ${icon('right')}` : ''}`);
      this.surprise.classList.toggle('act', s.phase === 'act');
      this.surpriseBar.style.width = `${Math.max(0, Math.min(1, s.timer / this.surpriseSeen.total)) * 100}%`;
    } else this.surpriseSeen.key = '';
    this.tantrum.classList.toggle('visible', sim.tantrumTimer > 0);

    // vehicles about to reach the crossing, on the side of the screen they come from
    const threats = playing ? trafficThreats(sim) : [];
    for (const side of ['left', 'right'] as const) {
      const t = threats.find((x) => (x.side * Math.cos(view.yaw) < 0 ? 'left' : 'right') === side);
      const el = this.traffic[side];
      el.classList.toggle('visible', !!t);
      if (!t) continue;
      const now = t.eta < 0.05;
      el.classList.toggle('now', now);
      setHtml(el, `${icon(VEHICLE_ICON[t.what] ?? 'car')}<span>${now ? 'passing' : `${t.eta.toFixed(1)}s`}</span>`);
    }

    // one line at a time: the current lesson, or the most urgent problem and what fixes it
    const hint = this.current === null ? currentHint(sim, this.touch, (f) => this.coach.teaches(f)) : null;
    this.coach.update(sim);
    this.cheers.update(dt);
    const msg = hint?.html ?? '';
    if (this.promptHtml !== msg) this.prompt.innerHTML = this.promptHtml = msg;
    if (this.prompt.dataset.lesson !== (hint?.id ?? '')) this.prompt.dataset.lesson = hint?.id ?? '';
    this.prompt.classList.toggle('visible', !!msg);
    const lesson = playing ? sim.tutorial : null;
    this.root.classList.toggle('teaching', !!lesson);
    this.tutorialEl.classList.toggle('visible', !!lesson);
    if (lesson && this.dotStep !== lesson.index) {
      this.dotStep = lesson.index;
      [...this.dots.children].forEach((d, i) => (d.className = i < lesson.index ? 'done' : i === lesson.index ? 'now' : ''));
    }

    const g = sim.grandma;
    this.emergency.classList.toggle('visible', g.emergency);
    this.root.classList.toggle('emergency', g.emergency);
    this.caughtTimer -= dt;
    this.root.classList.toggle('caught', this.caughtTimer > 0 && !g.emergency);
    if (playing && !lesson) this.keysTimer -= dt;
    this.root.classList.toggle('settled', this.keysTimer <= 0);
    if (g.emergency) {
      this.emergencyBar.style.width = `${Math.min(1, g.emergencyTimer / sim.emergencyWindow) * 100}%`;
      // the two things the catch needs, ticked off as they happen
      const need = (id: string, ok: boolean, text: string) => {
        const el = $(id);
        el.classList.toggle('ok', ok);
        setHtml(el, `${icon(ok ? 'check' : 'ring')} ${text}`);
      };
      need('need-steady', view.steady, this.touch ? 'Hold STEADY' : 'Hold Q');
      need('need-level', sim.tiltDeg < T.balance.recoverTiltDeg, 'Chair level');
    }

    // speech bubble over Grandma
    const show = !this.speechHidden && g.lineTimer > 0 && speechPos.visible && !!g.line;
    this.speech.classList.toggle('visible', show);
    if (show) {
      if (this.speech.textContent !== g.line) this.speech.textContent = g.line;
      // keep the whole bubble on the screen and below the meters
      const half = this.speech.offsetWidth / 2 + 6;
      const x = Math.max(half, Math.min(window.innerWidth - half, speechPos.x));
      const y = Math.max(this.topEl.offsetTop + this.topEl.offsetHeight + this.speech.offsetHeight + 8, speechPos.y - 40);
      this.speech.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      // "BONK!" and what Grandma says about it come together: the big word makes room, just above the tip
      if (this.toastTimer > 0 && !this.toast.style.top) {
        const t = this.toast;
        const over = Math.abs(x - window.innerWidth / 2) < half + t.offsetWidth / 2 && t.offsetTop < y + 14 && t.offsetTop + t.offsetHeight > y - this.speech.offsetHeight;
        const floor = this.prompt.offsetTop > 0 ? this.prompt.offsetTop : window.innerHeight * 0.8;
        if (over) t.style.top = `${floor - t.offsetHeight - 10}px`;
      }
    }

    this.toastTimer -= dt;
    if (this.toastTimer <= 0) this.toast.classList.remove('visible');
    this.achieveTimer -= dt;
    if (this.achieveTimer <= 0) {
      const next = this.achieveQueue.shift();
      if (next) {
        this.achieveToast.innerHTML = `${icon(next.icon)}<div><small>AWARD UNLOCKED</small><b>${next.name}</b></div>`;
        this.achieveToast.classList.add('visible');
        this.achieveTimer = 2.6;
      } else this.achieveToast.classList.remove('visible');
    }
  }

  /** The one thing to aim for right now. */
  private goal(z: number): string {
    const sim = this.sim;
    if (sim.tutorial) return 'Learning the ropes';
    if (sim.course === 'story') {
      const next = sim.level.checkpoints[sim.checkpointIndex + 1];
      return next ? `Next: ${next.name}` : 'Last stretch: the Bingo Hall!';
    }
    const best = this.bestAtStart;
    const place = sim.chunks.get(chunkAt(z))?.theme.name ?? 'Endless';
    const goal = nextMilestone(sim.distance);
    if (best > sim.distance && best <= goal) return `Beat your best: ${best} m`;
    return `${place} · next ${goal} m`;
  }
}
