import type { Simulation } from '../sim/Simulation';
import type { RunStats } from '../core/types';
import { TUNING as T } from '../config/tuning';
import { isDifficulty, type Difficulty } from '../config/difficulty';
import { ENDLESS_LIVES, chunkAt } from '../maps/Endless';
import { CROSSWALK_HALF_WIDTH, ROAD_HALF_WIDTH } from '../maps/Neighborhood';
import { crossingGap, laneGap } from '../maps/Movers';
import type { MainRoad } from '../maps/Endless';
import type { MoverDef } from '../maps/GrandmaHouse';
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
}

const SURPRISE_LABEL: Record<string, string> = {
  sneeze: '🤧 SNEEZE INCOMING — brace!',
  shift: '🍑 Grandma is shifting her weight!',
  reach: '🍪 Grandma is reaching for a cookie!',
  doze: '😴 Grandma is dozing off…',
  look: '👀 Grandma spotted something!',
};

/** DOM HUD + overlays. Reads sim state each frame; buttons call the actions given to it. */
export class HUD {
  /** The endless Main Road stretch the chair is approaching or on, if any. */
  private mainRoadAt(sim: Simulation, z: number): MainRoad | undefined {
    if (sim.course !== 'endless') return undefined;
    for (const c of sim.chunks.values())
      for (const r of c.mainRoads) if (z <= r.waitZ + 3 && z > r.rule.zLo - 1) return r;
    return undefined;
  }

  private rageFill = $('rage-fill');
  private rageFace = $('rage-face');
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
  private emergency = $('emergency');
  private emergencyBar = $('emergency-bar');
  private surprise = $('surprise');
  private tantrum = $('tantrum-banner');
  private toast = $('toast');
  private achieveToast = $('achieve-toast');
  private toastTimer = 0;
  private achieveTimer = 0;
  private achieveQueue: Achievement[] = [];
  private steadyPractice = 0;
  current: ScreenId | null = null;

  constructor(
    private sim: Simulation,
    private progressStore: ProgressManager,
    actions: HudActions,
    private touch: boolean,
  ) {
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
    sim.events.on('caught', () => this.showToast('EMERGENCY CATCH! 🦸'));
    sim.events.on('knockback', ({ playerId }) => playerId === sim.localIndex && this.showToast('BONK!'));
    sim.events.on('cookie', ({ count, total }) => count === total && this.showToast('ALL COOKIES! 🍪'));
    sim.events.on('wig', ({ state }) => {
      if (state === 'off') this.showToast('THE WIG! GO GET IT! 💇');
      if (state === 'rescued') this.showToast('WIG RESCUED! 💇');
    });
    sim.events.on('release', ({ playerId, reason }) => {
      if (playerId === sim.localIndex && (reason === 'grip' || reason === 'stretch')) this.showToast(touch ? 'Lost your grip! Tap GRAB' : 'Lost your grip! Press E');
    });
    sim.events.on('failed', ({ message }) => {
      $('fail-msg').textContent = message;
      const endless = sim.course === 'endless';
      const left = ENDLESS_LIVES - sim.drops;
      $('btn-retry').innerHTML = sim.runOver ? 'NEW RUN <small>[R]</small>' : 'RETRY FROM CHECKPOINT <small>[R]</small>';
      $('fail-stats').innerHTML = !endless
        ? ''
        : sim.runOver
          ? `🏁 <b>${Math.floor(sim.distance)} m</b> · 🍪 ${sim.cookiesCollected} · best <b>${this.progressStore.data.endlessRecords[sim.difficulty] ?? 0} m</b>`
          : `${'❤'.repeat(left)}${'🖤'.repeat(ENDLESS_LIVES - left)} — ${left} ${left === 1 ? 'life' : 'lives'} left`;
      this.show('screen-fail');
    });
  }

  /** Story ↔ Endless: swap the progress bar for the distance counter and reset markers. */
  private onCourseChanged(): void {
    document.body.classList.toggle('endless', this.sim.course === 'endless');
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
          `<div class="grip"><span class="dot" style="background:#${p.color.toString(16).padStart(6, '0')}"></span><span class="name">${p.id === this.sim.localIndex ? 'You' : p.name}</span><div class="bar"><div class="fill" id="grip-${p.id}"></div></div></div>`,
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

  update(dt: number, speechPos: { x: number; y: number; visible: boolean }, holdingSteady: boolean): void {
    const sim = this.sim;
    const r = sim.rage.value;
    this.rageFill.style.width = `${r}%`;
    this.rageFill.style.background = r > 75 ? '#ff3b30' : r > 50 ? '#ff8a00' : r > 25 ? '#ffcc00' : '#4cd964';
    this.rageFace.textContent = sim.tantrumTimer > 0 ? '🩴' : r > 75 ? '🤬' : r > 50 ? '😠' : r > 25 ? '😒' : '😊';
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
      if (this.livesEl.textContent !== hearts) this.livesEl.textContent = hearts;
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
      }
    }

    // surprise warning
    const s = sim.surprises.current;
    const surpriseText = s ? SURPRISE_LABEL[s.kind] ?? '' : '';
    this.surprise.classList.toggle('visible', !!s && sim.phase === 'playing');
    if (this.surprise.textContent !== surpriseText) this.surprise.textContent = surpriseText;
    this.tantrum.classList.toggle('visible', sim.tantrumTimer > 0);

    // Teach from the local player's actions. A co-op guest uses the same prompts
    // with their own input and the server's mirrored chair and grip state.
    let msg = '';
    let lesson = '';
    const me = sim.human;
    const E = this.touch ? '<b>GRAB</b>' : '<b>E</b>';
    const Q = this.touch ? '<b>STEADY</b>' : '<b>Q</b>';
    const J = this.touch ? '<b>JUMP</b>' : '<b>SPACE</b>';
    if (sim.phase === 'playing' && this.current === null) {
      const pz = me.body.translation().z;
      const livingRoom = sim.level.livingRoom;
      let mainRoad: MainRoad | undefined;
      const road = sim.level.roads.find((crossing) => z <= crossing.z + T.traffic.previewDistance && z > crossing.z - ROAD_HALF_WIDTH - 1);
      if (sim.grandma.emergency && me.handle) msg = `HOLD ${Q} AND LEVEL THE CHAIR!`;
      else if (!me.handle && z > livingRoom.truckApproachZ) {
        lesson = 'grab';
        msg = this.touch ? `Tap ${E} at a glowing handle` : `Press ${E} at a glowing handle`;
      }
      else if (!me.handle) msg = me.regrabLock > 0 ? '' : `${E} near a glowing handle to grab`;
      else if (sim.carriers().length < Math.min(2, sim.players.length)) msg = 'Waiting for your teammates to grab…';
      else if (road) {
        if (z < road.z + ROAD_HALF_WIDTH) msg = 'Keep moving across the road';
        else if (Math.abs(sim.chairTrack.p.x) > CROSSWALK_HALF_WIDTH) msg = 'Line up on the marked crossing';
        else if (crossingGap(road, sim.moverTime, sim.trafficScale) >= T.traffic.crossingSeconds) msg = '<b>Gap in traffic</b> · Cross together';
        else msg = '<b>Traffic ahead</b> · Wait behind the line';
      }
      else if ((mainRoad = this.mainRoadAt(sim, z))) {
        const vehicles = mainRoad.rule.vehicles.map((n) => sim.mover(n)?.def).filter((d): d is MoverDef => !!d);
        const gap = laneGap(vehicles, mainRoad.rule.zLo, mainRoad.rule.zHi, sim.moverTime, sim.trafficScale);
        const clear = gap >= mainRoad.rule.need;
        if (z < mainRoad.rule.zHi + 0.6) msg = gap > 2.5 ? 'Keep going — back onto the footpath' : '<b>ONCOMING!</b> · Hurry back onto the footpath';
        else msg = clear ? '<b>Gap in traffic</b> · Step round the roadworks' : '<b>Footpath closed</b> · Wait for a gap in the oncoming lane';
      }
      else if (z > livingRoom.steadyStartZ) {
        lesson = 'carry';
        msg = this.touch ? 'Push the <b>joystick</b> forward to carry together' : 'Use <b>W A S D</b> to carry together';
      }
      else if (z > livingRoom.truckApproachZ) {
        if (this.steadyPractice < T.onboarding.steadyHold) {
          this.steadyPractice = holdingSteady ? this.steadyPractice + dt : 0;
        }
        if (this.steadyPractice < T.onboarding.steadyHold) {
          lesson = 'steady';
          msg = `Hold ${Q} to keep the chair level`;
        } else {
          lesson = 'carry';
          msg = sim.course === 'endless' ? 'Nice! Keep going — the road never ends' : 'Follow the rug around the sofa';
        }
      }
      else if (z > livingRoom.truckClearZ) {
        lesson = 'truck';
        msg = `Toy truck ahead. Hold ${Q} and wait for a gap.`;
      }
      else if (sim.tiltDeg > 12) msg = `Hold ${Q} to stabilise`;
      else if (sim.level.hurdles.some((hz) => Math.abs(pz - (hz + 0.25)) < 2.2)) msg = `Baskets! ${J} to jump`;
      else if (sim.onSlippery(me.body.translation())) msg = 'Spilled milk — careful!';
    }
    if (this.prompt.innerHTML !== msg) this.prompt.innerHTML = msg;
    if (this.prompt.dataset.lesson !== lesson) this.prompt.dataset.lesson = lesson;
    this.prompt.classList.toggle('visible', !!msg);

    const g = sim.grandma;
    this.emergency.classList.toggle('visible', g.emergency);
    if (g.emergency) this.emergencyBar.style.width = `${(g.emergencyTimer / sim.emergencyWindow) * 100}%`;

    // speech bubble over Grandma
    const show = g.lineTimer > 0 && speechPos.visible && !!g.line;
    this.speech.classList.toggle('visible', show);
    if (show) {
      if (this.speech.textContent !== g.line) this.speech.textContent = g.line;
      this.speech.style.transform = `translate(${speechPos.x}px, ${speechPos.y - 40}px) translate(-50%, -100%)`;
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
