import { emptyInput, type PlayerInput } from '../core/types';

/** Keyboard + mouse. Converts camera-relative WASD into a world-space PlayerInput. */
export class KeyboardInput {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private seq = 0;
  mouseDX = 0;
  mouseDY = 0;
  private dragging = false;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('click', () => {
      if (document.pointerLockElement !== canvas) try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* sandboxed frames may refuse pointer lock */ }
    });
    canvas.addEventListener('mousedown', () => (this.dragging = true));
    window.addEventListener('mouseup', () => (this.dragging = false));
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas || this.dragging) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  /** True once per physical key press. */
  consume(code: string): boolean {
    const had = this.pressed.has(code);
    this.pressed.delete(code);
    return had;
  }

  /** Build this tick's input. `yaw` is the camera yaw (0 = looking towards -Z). */
  sample(yaw: number, tick: number, gripPressed: boolean): PlayerInput {
    const inp = emptyInput();
    inp.sequence = ++this.seq;
    inp.tick = tick;
    const f = (this.down.has('KeyW') ? 1 : 0) - (this.down.has('KeyS') ? 1 : 0);
    const r = (this.down.has('KeyD') ? 1 : 0) - (this.down.has('KeyA') ? 1 : 0);
    // forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
    let x = -Math.sin(yaw) * f + Math.cos(yaw) * r;
    let z = -Math.cos(yaw) * f - Math.sin(yaw) * r;
    const l = Math.hypot(x, z);
    if (l > 1) {
      x /= l;
      z /= l;
    }
    inp.moveX = x;
    inp.moveZ = z;
    inp.jump = this.down.has('Space');
    inp.sprint = this.down.has('ShiftLeft') || this.down.has('ShiftRight');
    inp.stabilise = this.down.has('KeyQ');
    inp.grip = gripPressed;
    return inp;
  }

  clearPressed(): void {
    this.pressed.clear();
  }
}
