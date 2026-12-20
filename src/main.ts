import './styles/main.css';
import { Simulation } from './sim/Simulation';
import { Renderer } from './rendering/Renderer';
import { KeyboardInput } from './input/KeyboardInput';
import { HUD } from './ui/HUD';
import { Autopilot } from './dev/Autopilot';
import { TUNING as T } from './config/tuning';
import type { PlayerInput } from './core/types';

async function boot() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const params = new URLSearchParams(location.search);
  const sim = await Simulation.create({ aiTeammates: 1 });
  const renderer = new Renderer(canvas, sim);
  const input = new KeyboardInput(canvas);
  const autopilot = params.has('autopilot') ? new Autopilot(sim) : null;

  const play = () => {
    hud.show(null);
    if (sim.phase === 'ready') sim.start();
    else if (sim.phase === 'paused') sim.pause(false);
    try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* sandboxed frames may refuse pointer lock */ }
  };
  const hud = new HUD(sim, {
    play,
    retry: () => {
      hud.show(null);
      sim.restartFromCheckpoint();
    },
    restart: () => {
      hud.show(null);
      sim.restartLevel();
    },
    resume: () => {
      hud.show(null);
      sim.pause(false);
    },
  });
  hud.show('screen-title');
  document.getElementById('loading')?.remove();

  // dev/test hook (used by Playwright); harmless in production
  (window as unknown as { __ddg: unknown }).__ddg = { sim, renderer, autopilot };

  let acc = 0;
  let last = performance.now();
  let fpsFrames = 0;
  let fpsTime = 0;
  let gripQueued = false;

  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime > 2) {
      renderer.adaptQuality(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }

    // global keys
    if (input.consume('KeyE')) gripQueued = true;
    if (input.consume('Escape') || input.consume('KeyP')) {
      if (sim.phase === 'playing') {
        sim.pause(true);
        hud.show('screen-pause');
      } else if (sim.phase === 'paused') {
        hud.show(null);
        sim.pause(false);
      }
    }
    if (input.consume('KeyR') && (sim.phase === 'playing' || sim.phase === 'failed' || sim.phase === 'falling')) {
      hud.show(null);
      sim.restartFromCheckpoint();
    }
    if (input.consume('Enter')) {
      if (sim.phase === 'ready') play();
      else if (sim.phase === 'failed') {
        hud.show(null);
        sim.restartFromCheckpoint();
      } else if (sim.phase === 'won') {
        hud.show(null);
        sim.restartLevel();
      }
    }

    // camera
    renderer.camYaw -= input.mouseDX * 0.0035;
    renderer.camPitch = Math.max(0.12, Math.min(1.1, renderer.camPitch + input.mouseDY * 0.0025));
    input.mouseDX = input.mouseDY = 0;
    if (input.isDown('ArrowLeft')) renderer.camYaw += dt * 2;
    if (input.isDown('ArrowRight')) renderer.camYaw -= dt * 2;

    acc += dt;
    let steps = 0;
    while (acc >= T.fixedDt && steps < T.maxStepsPerFrame) {
      let inp: PlayerInput;
      if (autopilot) inp = autopilot.input();
      else {
        inp = input.sample(renderer.camYaw, sim.tick, gripQueued);
        gripQueued = false;
      }
      sim.step([inp]);
      acc -= T.fixedDt;
      steps++;
    }
    if (steps === T.maxStepsPerFrame) acc = 0;
    renderer.render(acc / T.fixedDt, dt);
    hud.update(dt, renderer.worldToScreen(renderer.grandmaHeadWorld));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.textContent = 'Failed to start: ' + (e instanceof Error ? e.message : String(e));
});
