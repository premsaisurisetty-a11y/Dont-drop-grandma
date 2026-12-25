import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TUNING as T } from '../../src/config/tuning';
import { emptyInput } from '../../src/core/types';
import { JUMP_BUFFER_STEPS, JumpBuffer } from '../../src/input/JumpBuffer';
import { KeyboardInput } from '../../src/input/KeyboardInput';
import type { TouchInput } from '../../src/input/TouchInput';
import { packButtons, unpackButtons } from '../../src/multiplayer/NetworkProtocol';
import { Simulation } from '../../src/sim/Simulation';

/**
 * Real keyboard code + real simulation + the game loop's own stepping rule, with frames placed by hand.
 * Nothing here waits for a clock, so a tap can be put exactly between two frames.
 */
class FakeElement extends EventTarget {}

const key = (type: 'keydown' | 'keyup', code = 'Space') => window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }));
const down = () => key('keydown');
const up = () => key('keyup');

async function game(fps: number, touch?: { jump: boolean; tapped: boolean }) {
  const input = new KeyboardInput(new FakeElement() as unknown as HTMLCanvasElement);
  const sim = await Simulation.create({ aiTeammates: 1, course: 'story', rng: () => 0.42 });
  sim.start();
  const finger = touch && ({ moveF: 0, moveR: 0, sprint: false, stabilise: false, get jump() { return touch.jump; }, takeJumpTap() { const had = touch.tapped; touch.tapped = false; return had; } } as unknown as TouchInput);
  let jumps = 0;
  let acc = 0;
  const me = sim.players[0]!;
  /** as in main.ts: at most five steps a frame */
  const frame = () => {
    acc += Math.min(0.1, 1 / fps);
    let steps = 0;
    while (acc >= T.fixedDt - 1e-9 && steps < T.maxStepsPerFrame) {
      const before = me.jumpTimer;
      sim.step([input.sample(0, sim.tick, false, finger)]);
      if (me.jumpTimer > before) jumps++; // the cooldown only ever goes up when a jump starts
      acc -= T.fixedDt;
      steps++;
    }
    if (steps === T.maxStepsPerFrame) acc = 0;
  };
  const until = (what: () => boolean) => {
    for (let i = 0; i < 2000; i++) {
      if (what()) return;
      frame();
    }
    throw new Error('never happened');
  };
  const ready = () => until(() => me.onGround && me.jumpTimer <= 0 && Math.abs(me.body.linvel().y) < 0.05);
  ready();
  return { sim, me, frame, until, ready, jumps: () => jumps };
}

describe('jump input', () => {
  beforeEach(() => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { performance })); // the physics engine reads its clock from window
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('HTMLInputElement', class {});
    vi.stubGlobal('document', { pointerLockElement: null });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('a tap that begins and ends between two frames still jumps, exactly once, at every frame rate', async () => {
    for (const fps of [4, 10, 20, 30, 60, 144]) {
      const g = await game(fps);
      for (let n = 1; n <= 5; n++) {
        g.ready();
        down();
        up();
        g.frame();
        g.until(() => g.me.onGround && g.me.jumpTimer <= 0);
        for (let i = 0; i < 20; i++) g.frame();
        expect(g.jumps(), `${fps} fps, tap ${n}`).toBe(n);
      }
    }
  });

  it('one press is one jump however long a normal press lasts', async () => {
    for (const fps of [8, 60]) {
      for (const held of [0.02, 0.08, 0.15, 0.3]) {
        const g = await game(fps);
        down();
        for (let i = 0; i < Math.round(held * fps); i++) g.frame();
        up();
        for (let i = 0; i < fps * 3; i++) g.frame();
        expect(g.jumps(), `${fps} fps, held ${held} s`).toBe(1);
      }
    }
  });

  it('auto-repeat from a held key does not add presses', async () => {
    const g = await game(60);
    down();
    for (let i = 0; i < 12; i++) {
      down(); // what the browser sends while the key stays down
      g.frame();
    }
    up();
    for (let i = 0; i < 120; i++) g.frame();
    expect(g.jumps()).toBe(1);
  });

  it('a tap high in the air is not saved up for the landing', async () => {
    const g = await game(60);
    down();
    up();
    g.until(() => !g.me.onGround && g.me.body.linvel().y < 1);
    down();
    up();
    for (let i = 0; i < 180; i++) g.frame();
    expect(g.jumps()).toBe(1);
  });

  it('never jumps by itself: no press, a lost window, or a press on a menu', async () => {
    const g = await game(60);
    for (let i = 0; i < 60; i++) g.frame();
    expect(g.jumps()).toBe(0);
    down();
    window.dispatchEvent(new Event('blur')); // switched to another window before the next frame
    for (let i = 0; i < 60; i++) g.frame();
    expect(g.jumps()).toBe(0);
    const button = Object.assign(new FakeElement(), { closest: () => ({}) });
    const e = Object.assign(new Event('keydown', { cancelable: true }), { code: 'Space' });
    Object.defineProperty(e, 'target', { value: button });
    window.dispatchEvent(e); // Space on a focused menu button
    for (let i = 0; i < 60; i++) g.frame();
    expect(g.jumps()).toBe(0);
  });

  it('a quick tap on the touch button counts too, once', async () => {
    const touch = { jump: false, tapped: false };
    const g = await game(8, touch);
    touch.tapped = true; // finger down and up again before the frame
    for (let i = 0; i < 24; i++) g.frame();
    expect(g.jumps()).toBe(1);
  });

  it('leaves the jump itself alone: same speed and same height as holding the key', async () => {
    const top = async (tap: boolean) => {
      const g = await game(60);
      const from = g.me.body.translation().y;
      let peak = 0;
      let vy = 0;
      down();
      if (tap) up();
      for (let i = 0; i < 30; i++) {
        g.frame();
        vy = Math.max(vy, g.me.body.linvel().y);
        peak = Math.max(peak, g.me.body.translation().y - from);
      }
      up();
      return { vy, peak };
    };
    const [tap, held] = [await top(true), await top(false)];
    expect(tap).toEqual(held);
    expect(tap.vy).toBeGreaterThan(6);
  });

  it('online: the host sees one jump even when it only gets the last input of each slow frame', async () => {
    const buffer = new JumpBuffer();
    const host = await Simulation.create({ aiTeammates: 1, course: 'story', rng: () => 0.42 });
    host.start();
    for (let i = 0; i < 60; i++) host.step([emptyInput()]);
    let jumps = 0;
    buffer.press();
    for (let burst = 0; burst < 12; burst++) {
      let last = emptyInput();
      for (let i = 0; i < T.maxStepsPerFrame; i++) last = { ...emptyInput(), ...unpackButtons(packButtons({ ...emptyInput(), jump: buffer.step(false) })) };
      for (let i = 0; i < 15; i++) {
        const before = host.players[0]!.jumpTimer;
        host.step([last]);
        if (host.players[0]!.jumpTimer > before) jumps++;
      }
    }
    expect(jumps).toBe(1);
  });

  it('is remembered for longer than a slow frame’s steps and for less than the jump cooldown', () => {
    expect(JUMP_BUFFER_STEPS).toBeGreaterThan(T.maxStepsPerFrame);
    expect(T.player.jumpBuffer).toBeLessThan(T.player.jumpCooldown);
  });
});
