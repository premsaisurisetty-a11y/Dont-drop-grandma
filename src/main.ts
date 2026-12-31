import './styles/main.css';
import { Simulation } from './sim/Simulation';
import { Renderer } from './rendering/Renderer';
import { KeyboardInput } from './input/KeyboardInput';
import { TouchInput } from './input/TouchInput';
import { HUD } from './ui/HUD';
import { Autopilot } from './dev/Autopilot';
import { AudioManager, impactGain } from './audio/AudioManager';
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
import { SettingsScreen } from './ui/SettingsScreen';
import { Highlights } from './ui/Highlights';
import { explainNet, explainNotice } from './ui/NetText';
import { wantsStill } from './ui/motion';
import { DebugOverlay } from './ui/DebugOverlay';
import { PlaytestLog } from './dev/PlaytestLog';
import { trafficThreats } from './sim/Danger';
import { beltTurnsIn, cannonState, jetOffset } from './maps/Machines';
import { isToy, toyArrives, toyPass } from './maps/Toys';
import { createAssetManager } from './rendering/assets';
import { AutoQuality } from './rendering/AutoQuality';
import { installErrorToast } from './ui/ErrorToast';
import { explainStart, missingSupport } from './platform/support';

installErrorToast();

const LOADING_LINES = [
  'Finding her good slippers…',
  'Fluffing the cushion…',
  'Grandma is telling a story. Hold on…',
  'Checking the wig is on tight…',
  'Packing biscuits for the road…',
  'Oiling the knees…',
];

/** Loading screen: real progress, and a new line from Grandma's morning every little while. */
function loadingScreen() {
  const root = document.getElementById('loading');
  const fill = document.getElementById('load-fill');
  const pct = document.getElementById('load-pct');
  const text = document.getElementById('load-text');
  let n = 0;
  const timer = window.setInterval(() => text && (text.textContent = LOADING_LINES[++n % LOADING_LINES.length]!), 1700);
  return {
    progress(f: number) {
      const v = Math.round(f * 100);
      if (fill) fill.style.width = `${v}%`;
      if (pct) pct.textContent = `${v}%`;
      root?.querySelector('[role="progressbar"]')?.setAttribute('aria-valuenow', String(v));
    },
    done() {
      clearInterval(timer);
      root?.classList.add('done'); // the menu is usable already; this only fades the cover
      setTimeout(() => root?.remove(), 260);
    },
    fail(message: string) {
      clearInterval(timer);
      if (text) text.textContent = message;
      if (pct) pct.textContent = '';
    },
  };
}
const loading = loadingScreen();

const pokiBuild = import.meta.env.MODE === 'poki';
/** The obstacle lab is for development: `npm run dev`, or a build made with VITE_OBSTACLE_LAB=1. Everywhere else this is `false` and the code is left out. */
const OBSTACLE_LAB = !!import.meta.env.DEV || import.meta.env.VITE_OBSTACLE_LAB === '1';
/** a little under 1/30 s, so a 60 Hz screen lands on every second frame */
const MENU_FRAME_MS = 30;

async function boot() {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const params = new URLSearchParams(location.search);
  const progress = new ProgressManager();
  // Blender models load alongside the physics engine; anything not ready in time uses its
  // procedural fallback and swaps in on the next spawn.
  const assets = createAssetManager();
  const [sim, poki] = await Promise.all([
    Simulation.create({ aiTeammates: progress.data.aiTeammates, course: progress.data.route, seed: Math.floor(Math.random() * 2 ** 31) + 1 }),
    initPoki(),
    assets.preload(undefined, (f) => loading.progress(f)),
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
  /** Picture and motion choices → renderer, page and subtitles. Runs at start and on every change. */
  const autoQuality = new AutoQuality(progress.data.settings.autoStep);
  const applySettings = () => {
    const s = progress.data.settings;
    const still = wantsStill(s.reducedMotion);
    document.body.classList.toggle('calm', still);
    renderer.applySettings({ quality: s.quality, still, shake: s.shake, autoStep: autoQuality.step });
    hud.setSubtitles(s.subtitles);
  };
  let autopilot = !pokiBuild && params.has('autopilot') ? new Autopilot(sim) : null;

  const lockPointer = () => {
    if (touch.enabled || (OBSTACLE_LAB && params.has('obstacle'))) return; // the lab's panel needs the mouse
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
  const pauseText = (title: string, note: string) => {
    document.getElementById('pause-title')!.textContent = title;
    document.getElementById('pause-note')!.textContent = note;
    // restarting an online run, or a tutorial with friends, isn't one player's call to make by accident
    document.getElementById('btn-tutorial')!.style.display = online() ? 'none' : '';
  };
  const pause = () => {
    if (online()) {
      pauseText('Menu', 'The game keeps going for your friends.');
      hud.show('screen-pause'); // the game keeps running for everyone else
      touch.setVisible(false);
      return;
    }
    if (sim.phase !== 'playing') return;
    sim.pause(true);
    pauseText('Paused', '');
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
      onToast: (t) => hud.showToast(explainNotice(t)),
      onError: (t) => {
        console.warn('[net]', t);
        if (m !== match) return;
        if (m.rejected) {
          void leaveOnline().then(() => {
            hud.show('screen-online');
            lobby.problem('online-status', t);
          });
        } else if (hud.current === 'screen-room') lobby.problem('room-status', t);
        else if (!m.started) lobby.problem('online-status', t);
        else if (explainNet(t).over) {
          // the room is gone: say so somewhere they can act on it, not in a passing toast
          void leaveOnline().then(() => {
            hud.show('screen-online');
            lobby.problem('online-status', t);
          });
        } else hud.showToast(explainNet(t).text.split('. ')[0]!.toUpperCase());
      },
    });
    return m;
  };
  const enterOnline = async (how: 'create' | 'quick' | { code: string }) => {
    if (match) await match.leave().catch(() => {});
    const mine = (match = newMatch());
    lobby.reset();
    lobby.setBusy(true);
    lobby.status(
      'online-status',
      how === 'create' ? 'Making a room…' : how === 'quick' ? 'Looking for a team…' : `Joining room ${how.code.toUpperCase()}…`,
    );
    try {
      if (how === 'create') await match.hostRoom();
      else if (how === 'quick') await match.quickPlay();
      else await match.joinRoom(how.code);
      if (match !== mine) return; // turned away while joining: the reason is already on screen
      lobby.render(match);
      hud.show('screen-room');
      lobby.status('online-status', '');
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e);
      console.warn('[net]', raw);
      lobby.problem('online-status', raw);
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
      highlight: () => highlights.best(),
      continueEndless: () => {
        if (online()) return;
        progress.data.route = 'endless';
        progress.save();
        sim.setCourse('endless', Math.floor(Math.random() * 2 ** 31) + 1);
        sim.resetToMenu();
        startPlaying();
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
  const highlights = new Highlights(sim);
  const settingsScreen = new SettingsScreen({
    volumes: () => audio.volumes,
    settings: () => progress.data.settings,
    setVolume: (v) => {
      audio.setVolumes(v);
      progress.save();
    },
    setSetting: (v) => {
      Object.assign(progress.data.settings, v);
      progress.save();
      applySettings();
    },
    reset: () => {
      progress.resetSettings();
      audio.setVolumes({});
      applySettings();
    },
    click: () => audio.play('click'),
  });
  applySettings();
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', applySettings);
  hud.show('screen-title');
  if (!pokiBuild && params.has('playtest')) document.getElementById('btn-playtest')!.style.display = 'block';
  window.addEventListener('pagehide', bankDistance);
  const inviteCode = poki?.getURLParam?.('room') || params.get('room');
  if (inviteCode) {
    hud.show('screen-online');
    // Take the place only once the first pictures are there. The first one can block a very slow device for many seconds, and
    // the relay gives the place of somebody it doesn't hear for 15 seconds away.
    let pictures = 0;
    const join = () => {
      if (hud.current === 'screen-online' && !match) void enterOnline({ code: inviteCode });
    };
    const settled = () => void (++pictures < 3 ? requestAnimationFrame(settled) : join());
    lobby.status('online-status', `Joining room ${inviteCode.toUpperCase()}…`);
    if (document.hidden) join();
    else requestAnimationFrame(settled);
  }
  document.getElementById('t-pause')?.addEventListener('touchstart', (e) => {
    e.preventDefault();
    pause();
  });
  loading.done();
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
  // out of sight: be silent, and don't let a solo run go on without its player
  document.addEventListener('visibilitychange', () => {
    audio.sleep(document.hidden);
    if (document.hidden && !online() && sim.phase === 'playing' && hud.current === null && !autopilot) pause();
  });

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
  // your own hands are close to you; your teammates' are further away
  ev.on('grab', ({ playerId }) => audio.play('grab', { gain: playerId === sim.localIndex ? 1 : 0.3 }));
  ev.on('release', ({ playerId, reason }) => {
    if (reason === 'restart') return;
    if (playerId === sim.localIndex) audio.play('release');
    else if (reason === 'grip') audio.play('release', { gain: 0.5 });
  });
  ev.on('tutorial', ({ step }) => {
    if (step === 'done' || step === 'skipped') endTutorial();
    if (step !== 'approach' && step !== 'skipped') audio.play(step === 'done' ? 'achievement' : 'step');
  });
  ev.on('milestone', () => audio.play('milestone'));
  const horn = (what: string, gain: number) => audio.play(what === 'lorry' ? 'horn_lorry' : what === 'bike' ? 'horn_bike' : 'horn_car', { gain });
  ev.on('nearMiss', ({ what }) => (what === 'hammer' ? audio.play('release') : horn(what, 1))); // a hammer only makes a draught
  ev.on('bonk', () => audio.play('smack', { gain: 0.7 }));
  ev.on('toy', ({ name }) => name.includes('ball') && audio.play('pop'));
  ev.on('platform', ({ what, playerId }) => {
    if (what === 'charge' || what === 'tip') audio.play('creak');
    else if (what === 'launch') audio.play('jump');
    else if (what === 'land') audio.play('thud', { gain: 0.6 });
    else if (what === 'bell') audio.play('step');
    else if (what === 'arrive') audio.play('thud', { gain: 0.35 });
    else if (what === 'splash') audio.play('smack', { gain: playerId === undefined || playerId === sim.localIndex ? 1 : 0.6 });
    else if (what === 'back') audio.play('pop');
  });
  ev.on('soaked', ({ playerId }) => sim.impact.flair > 0 && audio.play('smack', { gain: playerId === sim.localIndex || playerId < 0 ? 0.7 : 0.4 }));
  ev.on('course', () => newRunStarted());
  ev.on('restart', () => {
    if (hud.current === 'screen-fail' || hud.current === 'screen-win') {
      hud.show(null);
      touch.setVisible(true);
    }
  });
  ev.on('impact', ({ speed }) => audio.play('thud', { gain: impactGain(speed) }));
  ev.on('checkpoint', () => audio.play('checkpoint'));
  ev.on('fall', () => audio.play('fallWhistle'));
  ev.on('failed', () => {
    // the tune at the end of a run is for the end of a run; between lives a short bump is enough
    if (sim.course === 'endless' && !sim.runOver) audio.play('smack', { gain: 0.8 });
    else audio.play('fail');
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
      audio.play('achievement', { delay: 0.35 });
    }
  });
  ev.on('wig', ({ state }) => {
    audio.play('pop');
    if (state === 'rescued') {
      const a = progress.unlock('wig');
      if (a) {
        hud.queueAchievement(a);
        audio.play('achievement', { delay: 0.2 });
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
    if (unlocked.length || newBest) audio.play('achievement', { delay: 1.7 }); // after the sad trombone
    if (newBest) renderer.celebrate(60);
  });
  ev.on('won', (s) => {
    audio.play('win');
    touch.setVisible(false);
    const { unlocked, newBest } = progress.recordWin(s, sim.difficulty);
    hud.showVictory(s, unlocked, newBest, highlights.best(), online());
    if (newBest || unlocked.length) audio.play('achievement', { delay: 1.6 });
  });

  if (!pokiBuild) {
    // Used by the standalone browser tests.
    (window as unknown as { __ddg: unknown }).__ddg = { sim, renderer, assets, autopilot, get debug() { return debug; }, progress, audio, log, hud, touch, highlights, autoQuality, get match() { return match; } };
  }

  const debug = pokiBuild ? null : new DebugOverlay(sim, log); // F3 is for us, not for players
  if (OBSTACLE_LAB && params.has('obstacle')) {
    const { openLab } = await import('./dev/ObstacleLab');
    progress.data.tutorial = 'done';
    progress.data.route = 'endless';
    openLab(sim, params.get('obstacle'), () => {
      if (sim.course !== 'endless') sim.setCourse('endless');
      sim.restartLevel();
      startPlaying();
      sim.checkpointIndex = 0; // straight to the machine
      sim.restartFromCheckpoint();
    }, params.get('impact'), params.get('toys'));
    sim.setCourse('endless');
    sim.resetToMenu();
  }

  let acc = 0;
  let last = performance.now();
  let judged = last;
  let drawn = 0;
  let gripQueued = false;
  const lastJumpState = new Map<number, boolean>();

  // The browser can take the graphics away at any time (driver reset, a phone short of memory, a laptop waking up).
  // Don't play on blind: a solo run waits; three.js puts everything back when the browser allows it.
  let pictureLost = false;
  canvas.addEventListener('webglcontextlost', () => {
    pictureLost = true;
    document.body.classList.add('no-picture');
    if (!online() && sim.phase === 'playing') {
      if (hud.current === null) pause();
      else sim.pause(true);
    }
  });
  canvas.addEventListener('webglcontextrestored', () => {
    pictureLost = false;
    document.body.classList.remove('no-picture');
  });

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    // a menu over a waiting or paused game: 30 pictures a second look the same and spare the battery
    if (pictureLost && !online()) return; // nothing to draw on (an online game carries on for the others)
    const resting = hud.current !== null && !online() && (sim.phase === 'ready' || sim.phase === 'paused');
    if (resting && now - drawn < MENU_FRAME_MS) return;
    drawn = now;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (commercialBreakActive) return;
    // judge the graphics by real play only: menus are drawn at half rate on purpose
    if (progress.data.settings.quality === 'auto' && hud.current === null && !document.hidden) {
      const took = (now - judged) / 1000;
      if (took > 1) autoQuality.settle(); // the tab was away, not slow
      else if (autoQuality.frame(took)) {
        progress.data.settings.autoStep = autoQuality.step;
        progress.save();
        applySettings();
      }
    } else autoQuality.settle();
    judged = now;

    // global keys
    if (input.consume('KeyE') || touch.consumeGrab()) gripQueued = true;
    if (input.consume('KeyM')) {
      audio.setVolumes({ muted: !audio.volumes.muted });
      settingsScreen.refresh();
      hud.showToast(audio.volumes.muted ? 'SOUND OFF' : 'SOUND ON', audio.volumes.muted ? 'mute' : 'sound');
      progress.save();
    }
    const esc = input.consume('Escape');
    if (input.consume('KeyP') || esc) {
      if (esc && hud.back()) audio.play('click');
      else if (hud.current === 'screen-pause') resume();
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
    const speed = progress.data.settings.sensitivity;
    renderer.camYaw -= (input.mouseDX + touch.camDX * 1.6) * 0.0035 * speed;
    renderer.camPitch = Math.max(0.12, Math.min(1.1, renderer.camPitch + (input.mouseDY + touch.camDY) * 0.0025 * speed));
    input.mouseDX = input.mouseDY = 0;
    touch.camDX = touch.camDY = 0;
    if (input.isDown('ArrowLeft')) renderer.camYaw += dt * 2 * speed;
    if (input.isDown('ArrowRight')) renderer.camYaw -= dt * 2 * speed;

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

  let lobbyTimer = 0;
  const draw = (dt: number, client: boolean) => {
    highlights.update();
    audio.setPaused(sim.phase === 'paused');
    renderer.menuOpen = hud.current !== null;
    if (sim.phase === 'playing') audio.chairStrain(sim.tiltDeg);
    let alpha = acc / T.fixedDt;
    if (client) alpha = match!.updateClient(dt);
    if (match?.started) {
      const peers = match.slots.filter((s) => s.kind === 'human').length;
      const lat = match.hostId && !match.isHost() ? match.transport.latency(match.hostId) : null;
      const text = `${match.isHost() ? 'Host' : 'Online'} · ${peers} player${peers > 1 ? 's' : ''} · room ${match.code}${lat !== null ? ` · ${Math.round(lat)} ms` : ''}${!match.isHost() && (match.snapsReceived === 0 || match.stalled) ? ' · waiting for the host…' : ''}`;
      if (netBadge.textContent !== text) netBadge.textContent = text;
    } else if (match && hud.current === 'screen-room' && (lobbyTimer -= dt) <= 0) {
      lobbyTimer = 1;
      lobby.ping(match);
    }
    touch.setCarrying(!!sim.human.handle);
    dangerSounds(dt);
    // passing your own record is worth a cheer the moment it happens, once per run
    if (sim.course === 'endless' && !bestAnnounced && hud.bestAtStart >= 20 && sim.phase === 'playing' && sim.distance > hud.bestAtStart) {
      bestAnnounced = true;
      hud.showToast('NEW PERSONAL BEST!', 'trophy');
      renderer.celebrate(44);
      audio.play('achievement');
      if (!online()) sim.say('newBest');
    }
    renderer.setPortraitRect(hud.portraitRect());
    renderer.render(alpha, dt);
    debug?.update(dt, {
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
  let gripWarnings = 0;
  let beatTimer = 0;
  const honked = new Set<string>();
  const dangerSounds = (dt: number) => {
    const live = sim.phase === 'playing' && hud.current === null;
    gripTimer -= dt;
    beatTimer -= dt;
    const me = sim.human;
    const g = sim.grandma;
    const slipping = live && !!me.handle && me.grip < T.feedback.lowGrip;
    if (!slipping && gripTimer <= 0) gripWarnings = 0;
    // say it, then say it less: 1.4 s, 2.1 s, 2.8 s… (and never over the heartbeat)
    if (slipping && !g.emergency && gripTimer <= 0) {
      audio.play('gripWarn', { gain: gripWarnings === 0 ? 1 : 0.7 });
      gripTimer = Math.min(3.5, 1.4 + 0.7 * gripWarnings++);
    }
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
        horn(t.what, 0.75);
      }
    }
    if (!sim.onRoad) honked.clear();
    machineSounds(live, dt);
  };
  /** Machines near the team, with the sounds the game already has: a creak as pressure builds, a slap where water hits, beeps before a belt turns. */
  const heard = new Map<object, string>();
  let slapIn = 0;
  const machineSounds = (live: boolean, dt: number) => {
    slapIn -= dt;
    const c = sim.chairTrack.p;
    if (!live) return;
    for (const d of sim.machines.cannons) {
      const gap = Math.abs(d.z - c.z);
      if (gap > 9) continue;
      const s = cannonState(d, sim.moverTime, sim.machineScale);
      if (heard.get(d) !== s.phase) {
        heard.set(d, s.phase);
        if (s.phase === 'pressure') audio.play('creak');
        else if (s.phase === 'spray') audio.play('release', { gain: 1 - gap / 12 });
      }
      if (s.power > 0 && slapIn <= 0 && sim.players.some((p) => { const o = jetOffset(d, s.angle, p.track.p.x, p.track.p.z); return o.along > 0 && o.aside < T.machines.water.radius + T.player.radius; })) {
        slapIn = 0.34;
        audio.play('smack', { gain: 0.45 });
      }
    }
    for (const b of sim.machines.belts) {
      if (!b.reverse || Math.abs((b.z0 + b.z1) / 2 - c.z) > 9) continue;
      const beat = String(Math.ceil(beltTurnsIn(b, sim.moverTime, sim.beltScale)) || ''); // 3, 2, 1, and off it goes
      if (heard.get(b) !== beat) {
        if (beat) audio.play('step', { gain: 0.6 });
        else if (heard.get(b) === '1') audio.play('horn_bike', { gain: 0.5 });
        heard.set(b, beat);
      }
    }
    // a toy on its way to the team, once a run: a toot from the truck, a bounce from a ball
    if (sim.toys.cues && sim.toyForces.zoneAt(c.z, 2.5))
      for (const m of sim.movers) {
        if (!isToy(m.def) || Math.abs(m.def.motion.type === 'sweepX' ? m.def.motion.z - c.z : 99) > 6) continue;
        const run = String(toyPass(m.def, sim.moverTime, sim.toyPace));
        if (heard.get(m) === run) continue;
        const eta = toyArrives(m.def, sim.moverTime, sim.toyPace, c.x);
        if (eta === null || eta > 1) continue;
        heard.set(m, run);
        audio.play(m.def.toy === 'truck' ? 'horn_bike' : 'pop', { gain: 0.4 });
      }
    if (heard.size > 40) heard.clear();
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

const missing = missingSupport();
if (missing) loading.fail(missing);
else
  boot().catch((e) => {
    console.error(e);
    loading.fail(explainStart(e));
  });
