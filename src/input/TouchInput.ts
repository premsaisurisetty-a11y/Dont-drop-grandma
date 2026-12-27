/**
 * Mobile / tablet controls: a floating joystick on the left, action buttons on the right,
 * and drag-anywhere-else to turn the camera. Page scrolling and zooming are blocked during play.
 * Letting go of the chair needs a short hold, so a stray thumb on GRAB can't drop Grandma.
 */
/** Joystick feel: ignore the first tremble, reach full speed a little before the rim. */
export function stickAxis(dx: number, dy: number, radius: number): { r: number; f: number } {
  const d = Math.hypot(dx, dy) / radius;
  const DEAD = 0.14;
  const FULL = 0.85;
  if (d < DEAD) return { r: 0, f: 0 };
  const k = Math.min(1, (d - DEAD) / (FULL - DEAD)) / (d * radius);
  return { r: dx * k, f: -dy * k };
}

/** ms GRAB must be held to let go of a handle */
export const LET_GO_HOLD = 280;

export class TouchInput {
  readonly enabled: boolean;
  moveF = 0; // forward (+) / back (-)
  moveR = 0; // right (+) / left (-)
  jump = false;
  sprint = false;
  stabilise = false;
  camDX = 0;
  camDY = 0;
  private jumpTapped = false;
  private grabQueued = false;
  private carrying = false;
  private letGoTimer: number | null = null;
  private grabBtn: HTMLElement | null = null;
  private runBtn: HTMLElement | null = null;
  private stickId: number | null = null;
  private camId: number | null = null;
  private origin = { x: 0, y: 0 };
  private last = { x: 0, y: 0 };
  private root: HTMLElement;
  private base: HTMLElement;
  private knob: HTMLElement;

  constructor(onFirstTouch: () => void) {
    this.root = document.getElementById('touch')!;
    this.base = document.getElementById('stick-base')!;
    this.knob = document.getElementById('stick-knob')!;
    const ipad = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    this.enabled = ipad || 'ontouchstart' in window || matchMedia('(pointer: coarse)').matches;
    if (!this.enabled) return;
    document.body.classList.add('touch');
    const R = 55;

    const btn = (id: string, down: () => void, up: () => void) => {
      const el = document.getElementById(id)!;
      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onFirstTouch();
        el.classList.add('down');
        down();
      });
      const end = (e: TouchEvent) => {
        e.preventDefault();
        el.classList.remove('down');
        up();
      };
      el.addEventListener('touchend', end);
      el.addEventListener('touchcancel', end);
    };
    btn('t-jump', () => (this.jump = this.jumpTapped = true), () => (this.jump = false));
    btn(
      't-grab',
      () => {
        if (!this.carrying) this.grabQueued = true;
        else this.letGoTimer = window.setTimeout(() => this.holdDone(), LET_GO_HOLD);
      },
      () => this.cancelLetGo(),
    );
    btn('t-steady', () => (this.stabilise = true), () => (this.stabilise = false));
    btn('t-run', () => this.setSprint(!this.sprint), () => {});
    this.grabBtn = document.getElementById('t-grab');
    this.runBtn = document.getElementById('t-run');
    // a phone call, a notification or a lost touch must never leave a button or the stick held down
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => document.hidden && this.reset());

    this.root.addEventListener(
      'touchstart',
      (e) => {
        onFirstTouch();
        for (const t of Array.from(e.changedTouches)) {
          if (t.clientX < window.innerWidth * 0.45 && t.clientY > window.innerHeight * 0.3 && this.stickId === null) {
            this.stickId = t.identifier;
            // keep the whole stick on the screen, even when the thumb lands in a corner
            const m = 62;
            this.origin = { x: Math.max(m, t.clientX), y: Math.min(window.innerHeight - m, t.clientY) };
            this.base.style.transform = `translate(${this.origin.x}px, ${this.origin.y}px)`;
            this.base.classList.add('active');
          } else if (this.camId === null) {
            this.camId = t.identifier;
            this.last = { x: t.clientX, y: t.clientY };
          }
        }
        e.preventDefault();
      },
      { passive: false },
    );
    this.root.addEventListener(
      'touchmove',
      (e) => {
        for (const t of Array.from(e.changedTouches)) {
          if (t.identifier === this.stickId) {
            let dx = t.clientX - this.origin.x;
            let dy = t.clientY - this.origin.y;
            const d = Math.hypot(dx, dy);
            if (d > R) {
              dx = (dx / d) * R;
              dy = (dy / d) * R;
            }
            this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
            const a = stickAxis(dx, dy, R);
            this.moveR = a.r;
            this.moveF = a.f;
          } else if (t.identifier === this.camId) {
            this.camDX += t.clientX - this.last.x;
            this.camDY += t.clientY - this.last.y;
            this.last = { x: t.clientX, y: t.clientY };
          }
        }
        e.preventDefault();
      },
      { passive: false },
    );
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === this.stickId) this.dropStick(); else if (t.identifier === this.camId) this.camId = null;
      }
    };
    this.root.addEventListener('touchend', end);
    this.root.addEventListener('touchcancel', end);
  }

  private dropStick(): void {
    this.stickId = null;
    this.moveF = this.moveR = 0;
    this.knob.style.transform = '';
    this.base.classList.remove('active');
    this.setSprint(false); // RUN is for this stride only: standing still turns it off
  }

  private setSprint(on: boolean): void {
    this.sprint = on;
    this.runBtn?.classList.toggle('on', on);
  }

  /**
   * GRAB has been down long enough to let go. On a phone too slow to keep up, the finger may be long gone and its
   * "up" still waiting in line: let the browser hand that over first (it always does before the next frame).
   */
  private holdDone(): void {
    const hold = this.letGoTimer;
    requestAnimationFrame(() => {
      if (hold !== null && this.letGoTimer === hold) this.grabQueued = true;
    });
  }

  private cancelLetGo(): void {
    if (this.letGoTimer !== null) clearTimeout(this.letGoTimer);
    this.letGoTimer = null;
  }

  /** Forget every held button and finger. */
  reset(): void {
    if (!this.enabled) return;
    this.dropStick();
    this.cancelLetGo();
    this.camId = null;
    this.jump = this.jumpTapped = this.stabilise = this.grabQueued = false;
    for (const id of ['t-jump', 't-grab', 't-steady', 't-run']) document.getElementById(id)?.classList.remove('down');
  }

  /** True once per tap on JUMP, even if the finger is already up again. */
  takeJumpTap(): boolean {
    const had = this.jumpTapped;
    this.jumpTapped = false;
    return had;
  }

  /** While you hold a handle the GRAB button becomes "hold to let go". */
  setCarrying(on: boolean): void {
    if (!this.enabled || on === this.carrying) return;
    this.carrying = on;
    this.cancelLetGo();
    if (this.grabBtn) this.grabBtn.innerHTML = on ? 'LET GO<small>hold</small>' : 'GRAB';
    this.grabBtn?.classList.toggle('letgo', on);
  }

  consumeGrab(): boolean {
    const g = this.grabQueued;
    this.grabQueued = false;
    return g;
  }

  setVisible(v: boolean): void {
    if (this.enabled) this.root.classList.toggle('visible', v);
  }
}
