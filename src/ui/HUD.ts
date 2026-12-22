import type { Simulation } from '../sim/Simulation';
import type { RunStats } from '../core/types';
import { TUNING as T } from '../config/tuning';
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
  private rageFill = $('rage-fill');
  private rageFace = $('rage-face');
  private timer = $('timer');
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
    this.buildProgressBar();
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
      this.show('screen-fail');
    });
  }

  private buildProgressBar(): void {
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
    if (d.bestTime !== null) bits.push(`Best ${formatTime(d.bestTime)}`);
    if (d.bestStars) bits.push('★'.repeat(d.bestStars));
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
    this.cookieCount.textContent = `🍪 ${sim.cookiesCollected}/${sim.cookies.length}`;

    const start = sim.level.start.z;
    const fin = sim.level.finishZ;
    const z = sim.chairTrack.p.z;
    const prog = Math.max(0, Math.min(1, (start - z) / (start - fin)));
    this.progress.style.width = `${prog * 100}%`;
    this.progressBar.querySelectorAll('.progress-cp').forEach((el, i) => el.classList.toggle('done', sim.checkpointIndex >= i));
    const cps = sim.level.checkpoints;
    const room = z > cps[0]!.z ? 'Living room' : z > cps[1]!.z ? 'Kitchen' : 'Hallway';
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
      if (sim.grandma.emergency && me.handle) msg = `HOLD ${Q} AND LEVEL THE CHAIR!`;
      else if (!me.handle && z > livingRoom.truckApproachZ) {
        lesson = 'grab';
        msg = this.touch ? `Tap ${E} at a glowing handle` : `Press ${E} at a glowing handle`;
      }
      else if (!me.handle) msg = me.regrabLock > 0 ? '' : `${E} near a glowing handle to grab`;
      else if (sim.carriers().length < Math.min(2, sim.players.length)) msg = 'Waiting for your teammates to grab…';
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
          msg = 'Follow the rug around the sofa';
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
    if (g.emergency) this.emergencyBar.style.width = `${(g.emergencyTimer / 1.6) * 100}%`;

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
