import type { Simulation } from '../sim/Simulation';
import type { GrandmaMood, RunStats } from '../core/types';
import { TUNING as T } from '../config/tuning';
import { trafficThreats } from '../sim/Danger';
import { TUTORIAL_STEPS } from '../sim/Tutorial';
import { describeDrop } from './DropText';
import { currentHint } from './Hints';
import { isDifficulty, type Difficulty } from '../config/difficulty';
import { ENDLESS_LIVES, chunkAt } from '../maps/Endless';
import { ACHIEVEMENTS, formatTime, type Achievement, type ProgressManager } from '../storage/ProgressManager';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export type ScreenId = 'screen-title' | 'screen-fail' | 'screen-win' | 'screen-pause' | 'screen-achievements' | 'screen-online' | 'screen-room';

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
  toggleMute: () => void;
  setVolume: (key: 'master' | 'music' | 'sfx' | 'voice', v: number) => void;
  click: () => void;
  skipTutorial: () => void;
  replayTutorial: () => void;
  copyPlaytest: () => void;
}

/** Fallback for the live portrait, and what the portrait frame's alarm state is based on. */
const MOOD_FACE: Record<GrandmaMood, string> = {
  CALM: '🙂', HAPPY: '😊', CONFUSED: '😕', SCARED: '😨', ANNOYED: '😒', ANGRY: '😠', PANICKING: '😱', SLEEPING: '😴', CELEBRATING: '🥳',
};
const VEHICLE_FACE: Record<string, string> = { car: '🚗', lorry: '🚚', bike: '🏍️' };

const SURPRISE_LABEL: Record<string, string> = {
  sneeze: '🤧 Sneeze coming',
  shift: '🍑 She’s shifting her weight',
  reach: '🍪 She’s reaching for a cookie',
  doze: '😴 She’s nodding off',
  look: '👀 She spotted something',
};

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
  private roomName = $('room-name');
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
  private toastTimer = 0;
  private achieveTimer = 0;
  private achieveQueue: Achievement[] = [];
  current: ScreenId | null = null;
  private promptHtml = '';
  private dotStep = -1;
  /** best Endless distance when this run began (so "new best" can be shown as it happens) */
  bestAtStart = 0;

  constructor(
    private sim: Simulation,
    private progressStore: ProgressManager,
    actions: HudActions,
    private touch: boolean,
  ) {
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
    on('btn-replay', actions.restart);
    on('btn-resume', actions.resume);
    on('btn-pause-restart', actions.restart);
    on('btn-pause-menu', actions.menu);
    on('btn-menu-win', actions.menu);
    on('btn-mute', actions.toggleMute);
    on('btn-achievements', () => this.showAchievements());
    on('btn-skip-tutorial', actions.skipTutorial);
    on('btn-tutorial', actions.replayTutorial);
    on('btn-playtest', actions.copyPlaytest);
    on('btn-ach-back', () => this.show('screen-title'));
    const route = $<HTMLSelectElement>('route');
    route.value = progressStore.data.route;
    route.onchange = () => {
      actions.setCourse(route.value === 'endless' ? 'endless' : 'story');
      this.refreshTitleStats();
    };
    sim.events.on('course', () => this.onCourseChanged());
    const picker = $<HTMLSelectElement>('difficulty');
    picker.value = progressStore.data.difficulty;
    picker.onchange = () => {
      if (!isDifficulty(picker.value)) return;
      actions.setDifficulty(picker.value);
      this.refreshTitleStats();
    };
    document.querySelectorAll<HTMLButtonElement>('#team-chips .chip').forEach((b) => {
      b.onclick = () => {
        actions.click();
        actions.setTeam(Number(b.dataset.ai));
        this.refreshTeamChips();
      };
    });
    for (const k of ['master', 'music', 'sfx', 'voice'] as const) {
      const el = $<HTMLInputElement>(`vol-${k}`);
      el.value = String(progressStore.data.volumes[k]);
      el.oninput = () => actions.setVolume(k, Number(el.value));
    }
    this.onCourseChanged();
    this.rebuildGrips();
    this.refreshTeamChips();
    this.refreshTitleStats();

    sim.events.on('team', () => this.rebuildGrips());
    sim.events.on('checkpoint', ({ index }) => this.showToast(`✔ CHECKPOINT: ${sim.level.checkpoints[index]?.name.toUpperCase() ?? ''}`));
    sim.events.on('caught', ({ lastSecond, practice }) => this.showToast(practice ? 'NICE CATCH! 🦸' : lastSecond ? 'LAST-SECOND CATCH!! 🦸' : 'EMERGENCY CATCH! 🦸'));
    sim.events.on('nearMiss', ({ what }) => this.showToast(`${VEHICLE_FACE[what] ?? ''} THAT WAS CLOSE!`));
    sim.events.on('milestone', ({ distance }) => this.showToast(`🎉 ${distance} m!`));
    sim.events.on('tutorial', ({ step }) => step === 'done' && this.showToast('YOU’RE READY! 🎉'));
    sim.events.on('knockback', ({ playerId }) => playerId === sim.localIndex && this.showToast('BONK!'));
    sim.events.on('cookie', ({ count, total }) => count === total && this.showToast('ALL COOKIES! 🍪'));
    sim.events.on('wig', ({ state }) => {
      if (state === 'off') this.showToast('THE WIG! GO GET IT! 💇');
      if (state === 'rescued') this.showToast('WIG RESCUED! 💇');
    });
    sim.events.on('release', ({ playerId, reason }) => {
      if (playerId === sim.localIndex && (reason === 'grip' || reason === 'stretch')) this.showToast('LOST YOUR GRIP!');
    });
    sim.events.on('failed', ({ message, drop }) => {
      $('fail-msg').textContent = message;
      const why = describeDrop(drop, (id) => sim.players[id]?.name ?? 'A teammate', sim.localIndex, touch);
      $('fail-cause').textContent = why.title;
      $('fail-detail').textContent = why.detail;
      $('fail-tip').textContent = why.tip;
      const endless = sim.course === 'endless';
      const left = ENDLESS_LIVES - sim.drops;
      $('btn-retry').innerHTML = sim.runOver ? `NEW RUN${touch ? '' : ' <small>[R]</small>'}` : `RETRY${touch ? '' : ' <small>[R]</small>'}`;
      $('btn-restart-fail').textContent = endless ? 'New run' : 'Restart level';
      $('btn-restart-fail').style.display = sim.runOver ? 'none' : '';
      $('fail-stats').innerHTML = !endless
        ? ''
        : sim.tutorial
          ? 'Practice — no life lost'
        : sim.runOver
          ? `🏁 <b>${Math.floor(sim.distance)} m</b> · 🍪 ${sim.cookiesCollected} · best <b>${this.progressStore.data.endlessRecords[sim.difficulty] ?? 0} m</b>`
          : `${'❤'.repeat(left)}${'🖤'.repeat(ENDLESS_LIVES - left)} — ${left} ${left === 1 ? 'life' : 'lives'} left`;
      this.show('screen-fail');
    });
  }

  /** Story ↔ Endless: swap the progress bar for the distance counter and reset markers. */
  private onCourseChanged(): void {
    document.body.classList.toggle('endless', this.sim.course === 'endless');
    $('btn-pause-restart').textContent = this.sim.course === 'endless' ? 'New run' : 'Restart level';
    const goal = document.querySelector('#screen-title .goal');
    if (goal)
      goal.textContent =
        this.sim.course === 'endless'
          ? 'The road never ends. Carry Grandma as far as you can: dodge traffic, grab cookies, and you only get 3 drops.'
          : 'Carry Grandma from her living room to bingo. Find the gaps in traffic, grab cookies, and whatever you do… don’t drop her.';
    this.progressBar.querySelectorAll('.progress-cp').forEach((el) => el.remove());
    if (this.sim.course === 'story') this.buildProgressBar();
    const route = $<HTMLSelectElement>('route');
    if (route.value !== this.sim.course && !this.sim.remote) route.value = this.sim.course;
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
          `<div class="grip${p.id === this.sim.localIndex ? ' me' : ''}" id="griprow-${p.id}"><span class="dot" style="background:#${p.color.toString(16).padStart(6, '0')}"></span><span class="name">${p.id === this.sim.localIndex ? 'You' : p.name}</span><div class="bar"><div class="fill" id="grip-${p.id}"></div></div><span class="warn">!</span></div>`,
      )
      .join('');
  }

  refreshTeamChips(): void {
    const ai = this.sim.players.length - 1;
    document.querySelectorAll<HTMLButtonElement>('#team-chips .chip').forEach((b) => b.classList.toggle('selected', Number(b.dataset.ai) === ai));
  }

  refreshTitleStats(): void {
    const d = this.progressStore.data;
    const bits = [];
    const record = d.routeRecords[d.difficulty];
    if (d.route === 'endless') {
      const best = d.endlessRecords[d.difficulty];
      if (best) bits.push(`Best ♾ ${best} m`);
    } else if (record) bits.push(`Best ${formatTime(record.time)}`, '★'.repeat(record.stars));
    bits.push(`🏆 ${d.achievements.length}/${ACHIEVEMENTS.length}`);
    if (d.totalCookies) bits.push(`🍪 ${d.totalCookies} eaten`);
    $('title-stats').textContent = bits.join('  ·  ');
  }

  private showAchievements(): void {
    const got = new Set(this.progressStore.data.achievements);
    $('achievement-list').innerHTML = ACHIEVEMENTS.map(
      (a) => `<div class="ach ${got.has(a.id) ? 'got' : ''}"><span class="ic">${got.has(a.id) ? a.icon : '🔒'}</span><div><b>${a.name}</b><small>${a.desc}</small></div></div>`,
    ).join('');
    this.show('screen-achievements');
  }

  show(id: ScreenId | null): void {
    this.current = id;
    if (id && document.pointerLockElement?.id === 'game') document.exitPointerLock();
    for (const s of ['screen-title', 'screen-fail', 'screen-win', 'screen-pause', 'screen-achievements', 'screen-online', 'screen-room']) $(s).classList.toggle('visible', s === id);
    if (id === 'screen-title') this.refreshTitleStats();
  }

  showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('visible');
    this.toastTimer = 1.8;
  }

  queueAchievement(a: Achievement): void {
    this.achieveQueue.push(a);
  }

  setMuted(m: boolean): void {
    $('btn-mute').textContent = m ? '🔇' : '🔊';
  }

  showVictory(s: RunStats, unlocked: Achievement[], newBest: boolean): void {
    $('win-time').textContent = formatTime(s.time);
    $('win-drops').textContent = String(s.drops);
    $('win-cookies').textContent = `${s.cookies}/${s.cookiesTotal}`;
    $('win-cp').textContent = `${s.checkpoints}/${this.sim.level.checkpoints.length}`;
    $('win-team').textContent = `${s.teamwork}`;
    $('win-catches').textContent = String(s.catches);
    $('win-stars').textContent = '★'.repeat(s.stars) + '☆'.repeat(3 - s.stars);
    $('win-best').style.display = newBest ? 'block' : 'none';
    $('win-achievements').innerHTML = unlocked.map((a) => `<div class="ach got"><span class="ic">${a.icon}</span><div><b>${a.name}</b><small>${a.desc}</small></div></div>`).join('');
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
    this.rageFill.style.background = r > 75 ? '#ff3b30' : r > 50 ? '#ff8a00' : r > 25 ? '#ffcc00' : '#4cd964';
    const face = sim.tantrumTimer > 0 ? '🤬' : sim.surprises.current?.kind === 'sneeze' ? '🤧' : MOOD_FACE[sim.grandma.mood];
    if (this.rageEmoji.textContent !== face) this.rageEmoji.textContent = face;
    this.rageFace.classList.toggle('live', view.portrait);
    this.rageFace.classList.toggle('alarm', sim.grandma.emergency || sim.tantrumTimer > 0);
    this.timer.textContent = formatTime(sim.time);
    this.cookieCount.textContent = sim.course === 'endless' ? `🍪 ${sim.cookiesCollected}` : `🍪 ${sim.cookiesCollected}/${sim.cookies.length}`;

    const start = sim.level.start.z;
    const fin = sim.level.finishZ;
    const z = sim.chairTrack.p.z;
    const prog = Math.max(0, Math.min(1, (start - z) / (start - fin)));
    this.progress.style.width = `${prog * 100}%`;
    this.progressBar.querySelectorAll('.progress-cp').forEach((el, i) => el.classList.toggle('done', sim.checkpointIndex >= i));
    let room = sim.course === 'endless' ? 'Endless' : 'Living room';
    if (sim.course === 'endless') {
      room = sim.chunks.get(chunkAt(z))?.theme.name ?? room;
      const dist = `${Math.floor(sim.distance)} m`;
      if (this.distanceEl.textContent !== dist) this.distanceEl.textContent = dist;
      const left = Math.max(0, ENDLESS_LIVES - sim.drops);
      const hearts = '❤'.repeat(left) + '🖤'.repeat(ENDLESS_LIVES - left);
      if (this.livesEl.textContent !== hearts) {
        this.livesEl.textContent = hearts;
        this.livesEl.setAttribute('aria-label', `${left} lives left`);
      }
      const best = this.progressStore.data.endlessRecords[sim.difficulty] ?? 0;
      const beaten = this.bestAtStart > 0 && sim.distance > this.bestAtStart;
      const bestText = beaten ? '★ NEW BEST' : best ? `BEST ${best} m` : '';
      if (this.bestEl.textContent !== bestText) this.bestEl.textContent = bestText;
      this.bestEl.classList.toggle('beaten', beaten);
    } else for (const checkpoint of sim.level.checkpoints) if (z < checkpoint.z) room = checkpoint.name;
    if (this.roomName.textContent !== room) this.roomName.textContent = room;

    // balance bubble: dot drifts downhill with tilt (chair-local downhill → screen)
    const k = Math.min(1, sim.tiltDeg / 30);
    this.bubbleDot.style.transform = `translate(${sim.downhill.x * k * 42}px, ${sim.downhill.z * k * 42}px)`;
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
      const label = `${sided && !right ? '◀ ' : ''}${SURPRISE_LABEL[s.kind] ?? ''} — hold ${this.touch ? 'STEADY' : 'Q'}!${sided && right ? ' ▶' : ''}`;
      if (this.surpriseText.textContent !== label) this.surpriseText.textContent = label;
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
      const text = `${VEHICLE_FACE[t.what] ?? '🚗'} ${now ? 'passing' : `${t.eta.toFixed(1)}s`}`;
      if (el.textContent !== text) el.textContent = text;
    }

    // one line at a time: the current lesson, or the most urgent problem and what fixes it
    const hint = this.current === null ? currentHint(sim, this.touch) : null;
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
    if (g.emergency) {
      this.emergencyBar.style.width = `${Math.min(1, g.emergencyTimer / sim.emergencyWindow) * 100}%`;
      // the two things the catch needs, ticked off as they happen
      const need = (id: string, ok: boolean, text: string) => {
        const el = $(id);
        el.classList.toggle('ok', ok);
        const t = `${ok ? '✔' : '○'} ${text}`;
        if (el.textContent !== t) el.textContent = t;
      };
      need('need-steady', view.steady, this.touch ? 'Hold STEADY' : 'Hold Q');
      need('need-level', sim.tiltDeg < T.balance.recoverTiltDeg, 'Chair level');
    }

    // speech bubble over Grandma
    const show = g.lineTimer > 0 && speechPos.visible && !!g.line;
    this.speech.classList.toggle('visible', show);
    if (show) {
      if (this.speech.textContent !== g.line) this.speech.textContent = g.line;
      // keep the whole bubble on the screen and below the meters
      const half = this.speech.offsetWidth / 2 + 6;
      const x = Math.max(half, Math.min(window.innerWidth - half, speechPos.x));
      const y = Math.max(this.topEl.offsetTop + this.topEl.offsetHeight + this.speech.offsetHeight + 8, speechPos.y - 40);
      this.speech.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }

    this.toastTimer -= dt;
    if (this.toastTimer <= 0) this.toast.classList.remove('visible');
    this.achieveTimer -= dt;
    if (this.achieveTimer <= 0) {
      const next = this.achieveQueue.shift();
      if (next) {
        this.achieveToast.innerHTML = `<span class="ic">${next.icon}</span><div><small>ACHIEVEMENT UNLOCKED</small><b>${next.name}</b></div>`;
        this.achieveToast.classList.add('visible');
        this.achieveTimer = 2.6;
      } else this.achieveToast.classList.remove('visible');
    }
  }
}
