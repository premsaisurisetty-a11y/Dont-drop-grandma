import type { Simulation } from '../sim/Simulation';
import type { RunStats } from '../core/types';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

/** DOM HUD + overlays. Reads sim state each frame. Buttons call the callbacks given to it. */
export class HUD {
  private rageFill = $('rage-fill');
  private rageFace = $('rage-face');
  private timer = $('timer');
  private progress = $('progress-fill');
  private progressCp = $('progress-cp');
  private bubbleDot = $('balance-dot');
  private balanceRing = $('balance');
  private grips = $('grips');
  private prompt = $('prompt');
  private speech = $('speech');
  private emergency = $('emergency');
  private emergencyBar = $('emergency-bar');
  private toast = $('toast');
  private toastTimer = 0;

  constructor(
    private sim: Simulation,
    actions: { play: () => void; retry: () => void; restart: () => void; resume: () => void },
  ) {
    $('btn-play').onclick = actions.play;
    $('btn-retry').onclick = actions.retry;
    $('btn-restart-fail').onclick = actions.restart;
    $('btn-replay').onclick = actions.restart;
    $('btn-resume').onclick = actions.resume;
    $('btn-pause-restart').onclick = actions.restart;
    $('btn-next').onclick = () => this.showToast('More rooms coming soon — this is the prototype!');
    this.grips.innerHTML = sim.players
      .map(
        (p) =>
          `<div class="grip"><span class="dot" style="background:#${p.color.toString(16).padStart(6, '0')}"></span><span class="name">${p.name}</span><div class="bar"><div class="fill" id="grip-${p.id}"></div></div></div>`,
      )
      .join('');
    sim.events.on('checkpoint', () => this.showToast('✔ CHECKPOINT!'));
    sim.events.on('caught', () => this.showToast('EMERGENCY CATCH! 🦸'));
    sim.events.on('knockback', ({ playerId }) => playerId === 0 && this.showToast('BONK! 🚚'));
    sim.events.on('release', ({ playerId, reason }) => {
      if (playerId === 0 && (reason === 'grip' || reason === 'stretch')) this.showToast('You lost your grip! Press E');
    });
    sim.events.on('failed', ({ message }) => {
      $('fail-msg').textContent = message;
      this.show('screen-fail');
    });
    sim.events.on('won', (s) => this.showVictory(s));
  }

  show(id: string | null): void {
    for (const s of ['screen-title', 'screen-fail', 'screen-win', 'screen-pause']) $(s).classList.toggle('visible', s === id);
  }

  showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('visible');
    this.toastTimer = 1.8;
  }

  private showVictory(s: RunStats): void {
    $('win-time').textContent = fmtTime(s.time);
    $('win-drops').textContent = String(s.drops);
    $('win-cp').textContent = `${s.checkpoints}/${this.sim.level.checkpoints.length}`;
    $('win-team').textContent = `${s.teamwork}`;
    $('win-stars').textContent = '★'.repeat(s.stars) + '☆'.repeat(3 - s.stars);
    setTimeout(() => this.show('screen-win'), 900);
  }

  update(dt: number, speechPos: { x: number; y: number; visible: boolean }): void {
    const sim = this.sim;
    const r = sim.rage.value;
    this.rageFill.style.width = `${r}%`;
    this.rageFill.style.background = r > 75 ? '#ff3b30' : r > 50 ? '#ff8a00' : r > 25 ? '#ffcc00' : '#4cd964';
    this.rageFace.textContent = r > 75 ? '🤬' : r > 50 ? '😠' : r > 25 ? '😒' : '😊';
    this.timer.textContent = fmtTime(sim.time);

    const start = sim.level.start.z;
    const fin = sim.level.finishZ;
    const z = sim.chairTrack.p.z;
    const prog = Math.max(0, Math.min(1, (start - z) / (start - fin)));
    this.progress.style.width = `${prog * 100}%`;
    const cp = sim.level.checkpoints[0];
    if (cp) {
      this.progressCp.style.left = `${((start - cp.z) / (start - fin)) * 100}%`;
      this.progressCp.classList.toggle('done', sim.checkpointIndex >= 0);
    }

    // balance bubble: dot drifts downhill with tilt
    const max = 30;
    const k = Math.min(1, sim.tiltDeg / max);
    // chair-local downhill → screen (x right, z towards camera = down)
    this.bubbleDot.style.transform = `translate(${sim.downhill.x * k * 42}px, ${sim.downhill.z * k * 42}px)`;
    this.balanceRing.className = sim.tiltDeg > 15 ? 'danger' : sim.tiltDeg > 8 ? 'warn' : '';

    for (const p of sim.players) {
      const el = document.getElementById(`grip-${p.id}`);
      if (el) {
        el.style.width = `${p.grip * 100}%`;
        el.style.opacity = p.handle ? '1' : '0.35';
      }
    }

    // contextual prompt
    let msg = '';
    const me = sim.human;
    if (sim.phase === 'playing') {
      if (!me.handle) msg = me.regrabLock > 0 ? '' : 'Press <b>E</b> near a glowing handle to grab';
      else if (sim.carriers().length < 2) msg = 'Waiting for your teammate to grab…';
      else if (sim.grandma.emergency) msg = 'HOLD <b>Q</b> AND LEVEL THE CHAIR!';
      else if (sim.tiltDeg > 12) msg = 'Hold <b>Q</b> to stabilise';
      else if (Math.abs(me.body.translation().z - (sim.level.hurdleZ + 0.25)) < 2.2) msg = 'Baskets! <b>SPACE</b> to jump';
    }
    this.prompt.innerHTML = msg;
    this.prompt.classList.toggle('visible', !!msg);

    // emergency catch window
    const g = sim.grandma;
    this.emergency.classList.toggle('visible', g.emergency);
    if (g.emergency) this.emergencyBar.style.width = `${(g.emergencyTimer / 1.6) * 100}%`;

    // speech bubble over Grandma
    const show = g.lineTimer > 0 && speechPos.visible;
    this.speech.classList.toggle('visible', show);
    if (show) {
      if (this.speech.textContent !== g.line) this.speech.textContent = g.line;
      this.speech.style.transform = `translate(${speechPos.x}px, ${speechPos.y - 40}px) translate(-50%, -100%)`;
    }

    this.toastTimer -= dt;
    if (this.toastTimer <= 0) this.toast.classList.remove('visible');
  }
}
