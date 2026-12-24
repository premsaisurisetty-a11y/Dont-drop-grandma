import type { Simulation } from '../sim/Simulation';
import type { PlaytestLog } from '../dev/PlaytestLog';

export interface DebugInfo {
  ping: number | null;
  role: string;
}

/**
 * F3 (or ?debug in the URL) toggles a small corner panel: FPS, frame time, physics bodies,
 * hazards, endless chunks, distance and network ping. Read-only: it never touches the sim.
 */
export class DebugOverlay {
  private el = document.createElement('pre');
  private frames = 0;
  private time = 0;
  private worst = 0;
  private fps = 0;
  private worstMs = 0;
  visible: boolean;

  constructor(private sim: Simulation, private log?: PlaytestLog) {
    this.visible = new URLSearchParams(location.search).has('debug');
    this.el.id = 'debug-overlay';
    this.el.style.display = this.visible ? 'block' : 'none';
    document.body.appendChild(this.el);
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'F3') return;
      e.preventDefault();
      this.visible = !this.visible;
      this.el.style.display = this.visible ? 'block' : 'none';
    });
  }

  update(dt: number, info: DebugInfo): void {
    this.frames++;
    this.time += dt;
    this.worst = Math.max(this.worst, dt);
    if (this.time < 0.5) return;
    this.fps = this.frames / this.time;
    this.worstMs = this.worst * 1000;
    this.frames = 0;
    this.time = 0;
    this.worst = 0;
    if (!this.visible) return;
    const s = this.sim;
    const lines = [
      `FPS   ${this.fps.toFixed(0)}  (worst frame ${this.worstMs.toFixed(0)} ms)`,
      `phase ${s.phase} · ${s.course}${s.course === 'endless' ? ` seed ${s.seed}` : ''}`,
      `bodies ${s.world.bodies.len()} · hazards ${s.movers.length}${s.course === 'endless' ? ` · chunks ${s.chunks.size}` : ''}`,
      `distance ${Math.floor(s.distance)} m · drops ${s.drops}`,
      `net ${info.role}${info.ping !== null ? ` · ping ${Math.round(info.ping)} ms` : ''}`,
    ];
    const L = this.log;
    if (L) lines.push(`grab ${L.firstGrab ?? '–'} s · checkpoint ${L.firstCheckpoint ?? '–'} s · falls ${L.drops.map((d) => d.cause + (d.missedCatch ? '*' : '')).join(', ') || 'none'}`);
    this.el.textContent = lines.join('\n');
  }

  /** Last measured values (for tests). */
  get stats() { return { fps: this.fps, worstMs: this.worstMs }; }
}
