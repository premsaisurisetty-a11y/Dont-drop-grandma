/**
 * Mobile / tablet controls: a floating joystick on the left, action buttons on the right,
 * and drag-anywhere-else to turn the camera. Page scrolling and zooming are blocked during play.
 */
export class TouchInput {
  readonly enabled: boolean;
  moveF = 0; // forward (+) / back (-)
  moveR = 0; // right (+) / left (-)
  jump = false;
  sprint = false;
  stabilise = false;
  camDX = 0;
  camDY = 0;
  private grabQueued = false;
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
    btn('t-jump', () => (this.jump = true), () => (this.jump = false));
    btn('t-grab', () => (this.grabQueued = true), () => {});
    btn('t-steady', () => (this.stabilise = true), () => (this.stabilise = false));
    btn('t-run', () => (this.sprint = !this.sprint), () => {});

    this.root.addEventListener(
      'touchstart',
      (e) => {
        onFirstTouch();
        for (const t of Array.from(e.changedTouches)) {
          if (t.clientX < window.innerWidth * 0.45 && this.stickId === null) {
            this.stickId = t.identifier;
            this.origin = { x: t.clientX, y: t.clientY };
            this.base.style.transform = `translate(${t.clientX}px, ${t.clientY}px)`;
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
            this.moveR = dx / R;
            this.moveF = -dy / R;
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
        if (t.identifier === this.stickId) {
          this.stickId = null;
          this.moveF = this.moveR = 0;
          this.knob.style.transform = '';
          this.base.classList.remove('active');
        } else if (t.identifier === this.camId) this.camId = null;
      }
    };
    this.root.addEventListener('touchend', end);
    this.root.addEventListener('touchcancel', end);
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
