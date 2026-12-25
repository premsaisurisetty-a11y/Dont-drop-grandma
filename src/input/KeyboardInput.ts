import { emptyInput, type PlayerInput } from '../core/types';
import { JumpBuffer } from './JumpBuffer';
import type { TouchInput } from './TouchInput';

/** Keyboard + mouse. Converts camera-relative WASD into a world-space PlayerInput. */
export class KeyboardInput {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private jump = new JumpBuffer();
  private seq = 0;
  mouseDX = 0;
  mouseDY = 0;
  private dragging = false;

  constructor(canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      // on a menu the keys belong to the menu: Tab, arrows, Space and Enter work its buttons and sliders
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('.screen.visible')) {
        const typing = el instanceof HTMLInputElement && el.type === 'text';
        if (e.code === 'Escape' || (!typing && ['KeyP', 'KeyM', 'KeyR'].includes(e.code))) this.pressed.add(e.code);
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) {
        this.pressed.add(e.code);
        if (e.code === 'Space') this.jump.press();
      }
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => {
      this.down.clear();
      this.jump.clear();
    });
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
  sample(yaw: number, tick: number, gripPressed: boolean, touch?: TouchInput): PlayerInput {
    const inp = emptyInput();
    inp.sequence = ++this.seq;
    inp.tick = tick;
    const k = (a: string, b: string) => (this.down.has(a) || this.down.has(b) ? 1 : 0);
    const f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown') + (touch?.moveF ?? 0);
    const r = k('KeyD', 'KeyD') - k('KeyA', 'KeyA') + (touch?.moveR ?? 0);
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
    if (touch?.takeJumpTap()) this.jump.press();
    inp.jump = this.jump.step(this.down.has('Space') || !!touch?.jump);
    inp.sprint = this.down.has('ShiftLeft') || this.down.has('ShiftRight') || !!touch?.sprint;
    inp.stabilise = this.down.has('KeyQ') || !!touch?.stabilise;
    inp.grip = gripPressed;
    return inp;
  }

  reset(): void {
    this.down.clear();
    this.pressed.clear();
    this.jump.clear();
    this.mouseDX = this.mouseDY = 0;
    this.dragging = false;
  }
}
