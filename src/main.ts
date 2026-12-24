import './styles/main.css';
import { Simulation } from './sim/Simulation';
import { Renderer } from './rendering/Renderer';
import { KeyboardInput } from './input/KeyboardInput';
import { TouchInput } from './input/TouchInput';
import { HUD } from './ui/HUD';
import { Autopilot } from './dev/Autopilot';
import { AudioManager } from './audio/AudioManager';
import { ProgressManager } from './storage/ProgressManager';
import { TUNING as T } from './config/tuning';
import type { PlayerInput } from './core/types';
import { MatchManager } from './multiplayer/MatchManager';
import { LocalTransport } from './multiplayer/LocalTransport';
import { NetlibTransport } from './multiplayer/NetlibTransport';
import { PeerJsTransport } from './multiplayer/PeerJsTransport';
import { WebSocketTransport } from './multiplayer/WebSocketTransport';
import type { NetworkTransport } from './multiplayer/NetworkTransport';
import { LobbyScreen } from './ui/LobbyScreen';
import { NETLIB_GAME_ID } from './config/network';
import { initPoki } from './platform/Poki';
import { DebugOverlay } from './ui/DebugOverlay';
import { PlaytestLog } from './dev/PlaytestLog';
import { trafficThreats } from './sim/Danger';
import { createAssetManager } from './rendering/assets';
import { installErrorToast } from './ui/ErrorToast';

installErrorToast();

const pokiBuild = import.meta.env.MODE === 'poki';

async function boot() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const params = new URLSearchParams(location.search);
  const progress = new ProgressManager();
  // Blender models load alongside the physics engine; anything not ready in time uses its
  // procedural fallback and swaps in on the next spawn.
  const assets = createAssetManager();
  const loadingEl = document.getElementById('loading');
  const [sim, poki] = await Promise.all([
    Simulation.create({ aiTeammates: progress.data.aiTeammates, course: progress.data.route, seed: Math.floor(Math.random() * 2 ** 31) + 1 }),
    initPoki(),
    assets.preload(undefined, (f) => {
      if (loadingEl) loadingEl.textContent = `Warming up Grandma… ${Math.round(f * 100)}%`;
    }),
  ]);
  sim.difficulty = progress.data.difficulty;
  const renderer = new Renderer(canvas, sim, assets);
  const input = new KeyboardInput(canvas);
  const audio = new AudioManager(progress.data.volumes);
  let commercialBreakActive = false;
  let hasPlayerInput = false;
  const unlockAudio = () => {
    hasPlayerInput = true;
    audio.unlock();
  };
  const touch = new TouchInput(unlockAudio);
  let autopilot = !pokiBuild && params.has('autopilot') ? new Autopilot(sim) : null;

  const lockPointer = () => {
    if (touch.enabled) return;
    try {
      canvas.requestPointerLock?.()?.catch?.(() => {});
    } catch {
      /* sandboxed frames may refuse pointer lock */
    }
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  const log = new PlaytestLog(sim);
  /** Endless: remember the furthest point even if the run is abandoned. */
  const bankDistance = () => {
    if (sim.course === 'endless' && !sim.tutorial) progress.noteDistance(sim.distance, sim.difficulty);
  };
  const startPlaying = () => {
    hud.show(null);
    touch.setVisible(true);
    log.begin();
    if (sim.phase === 'ready') {
      // first time here (and playing solo): learn by doing, on the way
      if (!online() && !autopilot && progress.data.tutorial === 'new') sim.beginTutorial();
      newRunStarted();
      sim.start();
    }
    else if (sim.phase === 'paused') sim.pause(false);
    lockPointer();
  };
  const pause = () => {
    if (online()) {
      hud.show('screen-pause'); // the game keeps running for everyone else
      touch.setVisible(false);
      return;
    }
    if (sim.phase !== 'playing') return;
    sim.pause(true);
    hud.show('screen-pause');
    touch.setVisible(false);
  };
  const resume = () => continueAfterBreak(() => {
    hud.show(null);
    if (!online()) sim.pause(false);
    touch.setVisible(true);
  });
  /** A fresh Endless run: today's best is the one to beat. */
  let bestAnnounced = false;
  const newRunStarted = () => {
    hud.bestAtStart = progress.data.endlessRecords[sim.difficulty] ?? 0;
    bestAnnounced = false;
  };
  const endTutorial = () => {
    progress.finishTutorial();
    newRunStarted();
  };
  let match: MatchManager | null = null;
  const online = () => !!match?.started;
  const retry = () => continueAfterBreak(() => {
    hud.show(null);
    touch.setVisible(true);
    if (online()) match!.request('retry');
    else sim.restartFromCheckpoint();
  });
  const restartLevel = () => continueAfterBreak(() => {
    hud.show(null);
    touch.setVisible(true);
    bankDistance();
    if (online()) match!.request('restart');
    else sim.restartLevel();
  });
  const leaveOnline = async () => {
    bankDistance();
    if (match) await match.leave().catch(() => {});
    match = null;
    netBadge.classList.remove('visible');
    sim.setAiCount(progress.data.aiTeammates);
    sim.difficulty = progress.data.difficulty;
    if (sim.course !== progress.data.route) sim.setCourse(progress.data.route);
    sim.resetToMenu();
    touch.setVisible(false);
    hud.rebuildGrips();
    hud.show('screen-title');
  };
  const netBadge = document.getElementById('net-badge')!;

  // ── online play ──
  const netParam = params.get('net');
  const relayUrl = (import.meta.env.VITE_RELAY_URL as string | undefined)?.trim();
  const transportKind =
    !pokiBuild && netParam === 'local' ? 'local'
    : pokiBuild || netParam === 'netlib' ? 'netlib'
    : relayUrl ? 'ws'
    : 'peerjs';
  const makeTransport = (): NetworkTransport =>
    transportKind === 'local'
      ? new LocalTransport(Number(params.get('lag') ?? 0), Number(params.get('loss') ?? 0))
      : transportKind === 'netlib'
        ? new NetlibTransport(NETLIB_GAME_ID)
        : transportKind === 'ws'
          ? new WebSocketTransport(relayUrl!)
          : new PeerJsTransport();
  if (transportKind === 'peerjs') {
    const quickBtn = document.getElementById('btn-quick');
    if (quickBtn) quickBtn.style.display = 'none';
  }
  const inviteUrl = async (code: string) => {
    if (poki) {
      try {
        return await poki.shareableURL({ room: code });
      } catch {
        // A standard link also works for standalone builds and Inspector previews.
      }
    }
    const u = new URL(location.href);
    u.search = '';
    u.searchParams.set('room', code);
    if (transportKind === 'local') u.searchParams.set('net', 'local');
    else if (!pokiBuild && transportKind === 'netlib') u.searchParams.set('net', 'netlib');
    return u.toString();
  };
  const newMatch = () => {
    const m: MatchManager = new MatchManager(sim, makeTransport(), {
      onLobby: () => {
        if (!m.started) {
          lobby.render(m);
          if (hud.current !== 'screen-room') hud.show('screen-room');
        }
        hud.rebuildGrips();
      },
      onStart: () => {
        hud.rebuildGrips();
        startPlaying();
        netBadge.classList.add('visible');
      },
      onToast: (t) => hud.showToast(t),
      onError: (t) => {
        if (hud.current === 'screen-room') lobby.status('room-status', t, true);
        else if (m.started) hud.showToast(t);
        else lobby.status('online-status', t, true);
      },
    });
    return m;
  };
  const enterOnline = async (how: 'create' | 'quick' | { code: string }) => {
    if (match) await match.leave().catch(() => {});
    match = newMatch();
    lobby.setBusy(true);
    lobby.status(
      'online-status',
      transportKind === 'local'
        ? 'Connecting (local test network)…'
        : transportKind === 'netlib'
          ? 'Connecting to Poki matchmaking…'
          : 'Connecting to multiplayer server…',
    );
    try {
      if (how === 'create') await match.hostRoom();
      else if (how === 'quick') await match.quickPlay();
      else await match.joinRoom(how.code);
      lobby.render(match);
      hud.show('screen-room');
      lobby.status('online-status', '');
    } catch (e) {
      lobby.status('online-status', e instanceof Error ? e.message : String(e), true);
      match = null;
    } finally {
      lobby.setBusy(false);
    }
  };
  const lobby = new LobbyScreen(
    {
      create: () => void enterOnline('create'),
      quick: () => void enterOnline('quick'),
      join: (code) => void enterOnline({ code }),
      back: () => hud.show('screen-title'),
      leave: () => void leaveOnline(),
      click: () => audio.play('click'),
    },
    inviteUrl,
  );

  const hud = new HUD(
    sim,
    progress,
    {
      play: startPlaying,
      retry,
      online: () => hud.show('screen-online'),
      restart: restartLevel,
      resume,
      menu: () => {
        if (match) return void leaveOnline();
        bankDistance();
        sim.resetToMenu();
        touch.setVisible(false);
        hud.show('screen-title');
      },
      setTeam: (ai) => {
        sim.setAiCount(ai);
        if (autopilot) autopilot = new Autopilot(sim);
        progress.data.aiTeammates = ai;
        progress.save();
      },
      setCourse: (course) => {
        progress.data.route = course;
        progress.save();
        sim.setCourse(course, Math.floor(Math.random() * 2 ** 31) + 1);
        sim.resetToMenu();
        if (autopilot) autopilot = new Autopilot(sim);
      },
      setDifficulty: (difficulty) => {
        sim.difficulty = difficulty;
        progress.data.difficulty = difficulty;
        progress.save();
      },
      toggleMute: () => {
        audio.setVolumes({ muted: !audio.volumes.muted });
        hud.setMuted(audio.volumes.muted);
        progress.save();
      },
      setVolume: (k, v) => {
        audio.setVolumes({ [k]: v });
        progress.save();
      },
      click: () => audio.play('click'),
      skipTutorial: () => sim.skipTutorial(),
      replayTutorial: () => {
        if (online()) return;
        bankDistance();
        sim.pause(false);
        sim.resetToMenu();
        progress.data.tutorial = 'new';
        startPlaying();
      },
      copyPlaytest: () => {
        const text = JSON.stringify(log.summary(), null, 2);
        void navigator.clipboard?.writeText(text).then(
          () => hud.showToast('PLAYTEST NOTES COPIED'),
          () => hud.showToast('COULD NOT COPY'),
        );
        console.info('[playtest]', text);
      },
    },
    touch.enabled,
  );
  hud.setMuted(audio.volumes.muted);
  hud.show('screen-title');
  if (params.has('playtest')) document.getElementById('btn-playtest')!.style.display = 'block';
  window.addEventListener('pagehide', bankDistance);
  const inviteCode = poki?.getURLParam?.('room') || params.get('room');
  if (inviteCode) {
    hud.show('screen-online');
    void enterOnline({ code: inviteCode });
  }
  document.getElementById('t-pause')?.addEventListener('touchstart', (e) => {
    e.preventDefault();
    pause();
  });
  document.getElementById('loading')?.remove();
  poki?.gameLoadingFinished();

  let pokiPlaying = false;
  const syncPokiGameplay = () => {
    if (!poki) return;
    const playing = !commercialBreakActive && hasPlayerInput && !document.hidden && hud.current === null
      && (sim.phase === 'playing' || sim.phase === 'falling');
    if (playing === pokiPlaying) return;
    pokiPlaying = playing;
    if (playing) poki.gameplayStart();
    else poki.gameplayStop();
  };
  if (poki) document.addEventListener('visibilitychange', syncPokiGameplay);

  function continueAfterBreak(continueGame: () => void): void {
    if (commercialBreakActive) return;
    if (!poki || online() || !hud.current) {
      continueGame();
      return;
    }
    const screen = document.getElementById(hud.current)!;
    commercialBreakActive = true;
    screen.inert = true;
    audio.setAdMuted(true);
    syncPokiGameplay();
    void (async () => {
      try {
        await poki.commercialBreak();
      } catch {
        // An unavailable ad must not prevent the player from continuing.
      } finally {
        input.reset();
        gripQueued = false;
        touch.consumeGrab();
        audio.setAdMuted(false);
        screen.inert = false;
        commercialBreakActive = false;
        continueGame();
      }
    })();
  }

  // ── sim events → sound + progress ──
  const ev = sim.events;
  ev.on('grab', ({ playerId }) => playerId === sim.localIndex && audio.play('grab'));
  ev.on('release', ({ playerId, reason }) => (playerId === sim.localIndex || reason === 'grip') && audio.play('release'));
  ev.on('tutorial', ({ step }) => {
    if (step === 'done' || step === 'skipped') endTutorial();
    if (step !== 'approach' && step !== 'skipped') audio.play(step === 'done' ? 'achievement' : 'step');
  });
  ev.on('milestone', () => audio.play('milestone'));
  ev.on('nearMiss', ({ what }) => audio.play(what === 'lorry' ? 'horn_lorry' : what === 'bike' ? 'horn_bike' : 'horn_car'));
  ev.on('course', () => newRunStarted());
  ev.on('restart', () => {
    if (hud.current === 'screen-fail' || hud.current === 'screen-win') {
      hud.show(null);
      touch.setVisible(true);
    }
  });
  ev.on('impact', () => audio.play('thud'));
  ev.on('checkpoint', () => audio.play('checkpoint'));
  ev.on('fall', () => audio.play('fallWhistle'));
  ev.on('failed', () => {
    audio.play('fail');
    touch.setVisible(false);
  });
  ev.on('cookie', () => audio.play('cookie'));
  ev.on('knockback', () => audio.play('bonk'));
  ev.on('slipperHit', () => audio.play('smack'));
  ev.on('caught', ({ practice }) => {
    audio.play('catch');
    if (practice) return;
    const a = progress.unlock('hero');
    if (a) {
      hud.queueAchievement(a);
      audio.play('achievement');
    }
  });
  ev.on('wig', ({ state }) => {
    audio.play('pop');
    if (state === 'rescued') {
      const a = progress.unlock('wig');
      if (a) {
        hud.queueAchievement(a);
        audio.play('achievement');
      }
    }
  });
  ev.on('dialogue', ({ text, key }) => {
    if (key === 'sneeze') audio.play('sneeze');
    else if (key === 'dozeWarn') audio.play('snore');
    else audio.babble(text);
  });
  ev.on('runOver', (s) => {
    const { unlocked, newBest } = progress.recordEndless(s, sim.difficulty, hud.bestAtStart);
    for (const a of unlocked) hud.queueAchievement(a);
    if (unlocked.length) audio.play('achievement');
    if (newBest) hud.showToast(`NEW BEST: ${s.distance} m!`);
  });
  ev.on('won', (s) => {
    audio.play('win');
    touch.setVisible(false);
    const { unlocked, newBest } = progress.recordWin(s, sim.difficulty);
    hud.showVictory(s, unlocked, newBest);
  });

  if (!pokiBuild) {
    // Used by the standalone browser tests.
    (window as unknown as { __ddg: unknown }).__ddg = { sim, renderer, assets, autopilot, get debug() { return debug; }, progress, audio, log, hud, touch, get match() { return match; } };
  }

  const debug = new DebugOverlay(sim, log);
  let acc = 0;
  let last = performance.now();
  let fpsFrames = 0;
  let fpsTime = 0;
  let gripQueued = false;
  const lastJumpState = new Map<number, boolean>();

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (commercialBreakActive) return;
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime > 2) {
      renderer.adaptQuality(fpsFrames / fpsTime);
      fpsFrames = 0;
      fpsTime = 0;
    }

    // global keys
    if (input.consume('KeyE') || touch.consumeGrab()) gripQueued = true;
    if (input.consume('KeyM')) {
      audio.setVolumes({ muted: !audio.volumes.muted });
      hud.setMuted(audio.volumes.muted);
      progress.save();
    }
    if (input.consume('Escape') || input.consume('KeyP')) {
      if (hud.current === 'screen-pause') resume();
      else if (sim.phase === 'playing') pause();
      else if (sim.phase === 'paused') resume();
    }
    if (input.consume('KeyT') && sim.tutorial && hud.current === null) sim.skipTutorial();
    if (input.consume('KeyR') && (sim.phase === 'playing' || sim.phase === 'failed' || sim.phase === 'falling') && !hud.current?.startsWith('screen-room')) retry();
    if (input.consume('Enter')) {
      if (sim.phase === 'ready' && hud.current === 'screen-title') startPlaying();
      else if (sim.phase === 'failed') retry();
      else if (sim.phase === 'won') restartLevel();
    }
    if (commercialBreakActive) return;

    // camera
    renderer.camYaw -= (input.mouseDX + touch.camDX * 1.6) * 0.0035;
    renderer.camPitch = Math.max(0.12, Math.min(1.1, renderer.camPitch + (input.mouseDY + touch.camDY) * 0.0025));
    input.mouseDX = input.mouseDY = 0;
    touch.camDX = touch.camDY = 0;
    if (input.isDown('ArrowLeft')) renderer.camYaw += dt * 2;
    if (input.isDown('ArrowRight')) renderer.camYaw -= dt * 2;

    const client = simulate(dt);
    draw(dt, client);
    syncPokiGameplay();
  };

  /** Fixed-step simulation (and networking). Returns true when this screen is a network client. */
  const simulate = (dt: number): boolean => {
    acc += dt;
    let steps = 0;
    const client = !!(match?.started && match.role === 'client');
    while (acc >= T.fixedDt && steps < T.maxStepsPerFrame) {
      let inp: PlayerInput;
      if (autopilot && !match) inp = autopilot.input();
      else {
        inp = input.sample(renderer.camYaw, sim.tick, gripQueued && hud.current === null, touch);
        gripQueued = false;
      }
      if (client) match!.sendInput(inp);
      else if (match?.started) {
        sim.step(match.buildInputs(inp));
        match.afterStep();
      } else sim.step([inp]);
      // jump sounds for anyone leaving the ground
      for (const p of sim.players) {
        const air = !p.onGround && p.body.linvel().y > 3;
        if (air && !lastJumpState.get(p.id) && p.id === sim.localIndex) audio.play('jump');
        lastJumpState.set(p.id, air);
      }
      acc -= T.fixedDt;
      steps++;
    }
    if (steps === T.maxStepsPerFrame) acc = 0;
    return client;
  };

  const draw = (dt: number, client: boolean) => {
    if (sim.phase === 'playing') audio.chairStrain(sim.tiltDeg);
    let alpha = acc / T.fixedDt;
    if (client) alpha = match!.updateClient(dt);
    if (match?.started) {
      const peers = match.slots.filter((s) => s.kind === 'human').length;
      const lat = match.hostId && !match.isHost() ? match.transport.latency(match.hostId) : null;
      const sync = match.isHost() ? `tx ${match.snapsSent}` : `rx ${match.snapsReceived}${match.snapsReceived === 0 ? ' (waiting)' : ''}`;
      netBadge.textContent = `${match.isHost() ? '👑 Host' : '🌐 Online'} · ${peers} player${peers > 1 ? 's' : ''} · room ${match.code}${lat !== null ? ` · ${Math.round(lat)} ms` : ''} · ${sync}`;
    }
    touch.setCarrying(!!sim.human.handle);
    dangerSounds(dt);
    // passing your own record is worth a cheer the moment it happens, once per run
    if (sim.course === 'endless' && !bestAnnounced && hud.bestAtStart >= 20 && sim.phase === 'playing' && sim.distance > hud.bestAtStart) {
      bestAnnounced = true;
      hud.showToast('NEW PERSONAL BEST! 🏅');
      audio.play('achievement');
      if (!online()) sim.say('newBest');
    }
    renderer.setPortraitRect(hud.portraitRect());
    renderer.render(alpha, dt);
    debug.update(dt, {
      role: match?.started ? (match.isHost() ? 'host' : 'client') : 'offline',
      ping: match?.started && match.hostId && !match.isHost() ? match.transport.latency(match.hostId) : null,
    });
    hud.update(dt, renderer.worldToScreen(renderer.grandmaHeadWorld), {
      steady: input.isDown('KeyQ') || touch.stabilise,
      yaw: renderer.camYaw,
      portrait: renderer.portraitLive,
    });
  };

  /** Sounds that follow a state rather than an event: slipping grip, the emergency, vehicles bearing down. */
  let gripTimer = 0;
  let beatTimer = 0;
  const honked = new Set<string>();
  const dangerSounds = (dt: number) => {
    const live = sim.phase === 'playing' && hud.current === null;
    gripTimer -= dt;
    beatTimer -= dt;
    const me = sim.human;
    if (live && me.handle && me.grip < T.feedback.lowGrip && gripTimer <= 0) {
      gripTimer = 1.1;
      audio.play('gripWarn');
    }
    const g = sim.grandma;
    audio.duck(live && g.emergency);
    if (live && g.emergency && beatTimer <= 0) {
      audio.play('heartbeat');
      beatTimer = 0.32 + 0.35 * Math.min(1, g.emergencyTimer / sim.emergencyWindow); // quickens as time runs out
    }
    // a driver hoots when someone is on the crossing in front of them
    const threats = live && sim.onRoad ? trafficThreats(sim) : [];
    for (const t of threats) {
      const key = `${t.what}${t.side}`;
      if (t.eta < 1.4 && !honked.has(key)) {
        honked.add(key);
        audio.play(t.what === 'lorry' ? 'horn_lorry' : t.what === 'bike' ? 'horn_bike' : 'horn_car');
      }
    }
    if (!sim.onRoad) honked.clear();
  };
  requestAnimationFrame(frame);

  // Browsers pause animation frames in background tabs. If the HOST alt-tabs, everyone would
  // freeze — so a tiny worker keeps the simulation + snapshots ticking while the tab is hidden.
  try {
    const src = 'setInterval(() => postMessage(0), 16);';
    const ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    let lastBg = performance.now();
    ticker.onmessage = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastBg) / 1000);
      lastBg = now;
      if (document.hidden && match?.started && match.isHost()) {
        last = now; // keep the rAF clock in step for when the tab comes back
        simulate(dt);
      }
    };
  } catch {
    /* workers unavailable: the host simply pauses while hidden */
  }
}

boot().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.textContent = 'Failed to start: ' + (e instanceof Error ? e.message : String(e));
});
