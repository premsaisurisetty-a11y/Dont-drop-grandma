/**
 * Measures one player's game, under a number and nothing else. Only pages sent out by device-testing/serve.mjs load this; the game itself never does.
 * It reads the game through window.__ddg, which every normal build already has for the browser tests, and changes nothing in it.
 * Every 5 seconds the numbers go to the laptop that runs the test, and nowhere else.
 */
(() => {
  const T = window.__DDG_TEST ?? { build: '?' };
  const id = new URLSearchParams(location.search).get('player') ?? localStorage.getItem('ddg.test.id');
  const round = (x, n = 0) => (Number.isFinite(x) ? +x.toFixed(n) : null);
  const now = () => performance.now() / 1000;

  // ── the device, in general words only: no full browser signature, no address ──
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
  const browser = [[/EdgA?\/(\d+)/, 'Edge'], [/SamsungBrowser\/(\d+)/, 'Samsung Internet'], [/OPR\/(\d+)/, 'Opera'], [/Firefox\/(\d+)|FxiOS\/(\d+)/, 'Firefox'], [/CriOS\/(\d+)/, 'Chrome (iOS)'], [/Chrome\/(\d+)/, 'Chrome'], [/Version\/(\d+).*Safari/, 'Safari']].map(([re, n]) => { const m = re.exec(ua); return m && `${n} ${m[1] ?? m[2]}`; }).find(Boolean) ?? 'unknown browser';
  const V = {
    v: 1, player: id, visit: Math.random().toString(36).slice(2, 10), build: T.build, startedAt: new Date(Date.now() - performance.now()).toISOString(),
    simulated: !!navigator.webdriver,
    device: { kind: ios || android ? (Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'phone') : 'laptop or computer', system: ios ? 'iOS' : android ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown', browser, graphics: null, software: false, screen: `${innerWidth}x${innerHeight} at ${round(devicePixelRatio, 2)}`, touch: navigator.maxTouchPoints > 0 },
    loadingSeconds: null, played: false, playedAt: null, activeSeconds: 0, playingSeconds: 0,
    understoodSeconds: null, firstGrabSeconds: null, firstCheckpointSeconds: null, tutorial: 'off', emergencies: 0, saves: 0, continues: 0,
    runs: [], drops: [], obstacles: {}, frames: { hist: [], ms: 0, worst: 0, over50: 0, over100: 0, freezes: 0 }, fpsByMinute: [], quality: null, errors: [], now: {},
  };
  const problem = (kind, text) => V.errors.length < 20 && V.errors.push(`${round(now(), 1)} s ${kind}: ${String(text).replace(/https?:\/\/\S+/g, '(address)').slice(0, 160)}`);
  addEventListener('error', (e) => problem('error', e.message)); addEventListener('unhandledrejection', (e) => problem('promise', e.reason?.message ?? e.reason));

  // ── is somebody doing something? ──
  let lastInput = -1e9; const held = new Set();
  const input = () => { lastInput = now(); };
  addEventListener('keydown', (e) => { held.add(e.code); input(); }, true); addEventListener('keyup', (e) => { held.delete(e.code); input(); }, true); addEventListener('blur', () => held.clear());
  for (const t of ['pointerdown', 'pointermove', 'touchstart', 'touchmove']) addEventListener(t, input, { capture: true, passive: true });
  let fingers = 0; for (const t of ['touchstart', 'touchend', 'touchcancel']) addEventListener(t, (e) => { fingers = e.touches.length; }, { capture: true, passive: true });
  let pressed = -1e9; addEventListener('keydown', (e) => { if (e.code === 'KeyR' || e.code === 'Enter') pressed = now(); }, true);
  const busy = () => held.size > 0 || fingers > 0;

  let g = null, playAt = null, run = null, lastTick = now(), lastPos = null, carried = 0, spot = null, still = 0, minute = { n: 0, ms: 0 };
  const since = () => { if (playAt === null && g.sim.phase === 'playing') { playAt = now(); V.played = true; V.playedAt = round(playAt, 1); } return playAt === null ? null : now() - playAt; };
  const playing = () => g.sim.phase === 'playing' && g.hud.current === null;
  const metresNow = () => (g.sim.course === 'endless' ? g.sim.distance : Math.max(0, g.sim.level.start.z - g.sim.chair.translation().z));
  const team = () => { const bots = g.sim.players.filter((p) => p.isAI).length; return [g.sim.players.length - bots, bots]; };
  const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };

  /** Which obstacle is the chair at? Machines, platforms, roads and toys say where they are; the rest fill the remaining part of the 24 m section. */
  function obstacleAt(z) {
    const s = g.sim; if (s.course !== 'endless') return 'story';
    for (const c of s.chunks.values()) {
      if (!(z <= c.z0 && z > c.z1)) continue;
      for (const m of [...c.machines.zones, ...c.platforms.zones]) if (z <= m.z0 + 1 && z >= m.z1) return m.kind;
      for (const r of c.roads) if (z <= r.z + 7 && z >= r.z - 4) return 'road';
      for (const t of c.toys) if (z <= Math.max(t.wait, ...t.lanes) + 1.5 && z >= Math.min(...t.lanes) - t.half - 1) return t.what === 'truck' ? 'truck' : 'balls';
      const placed = new Set([...c.machines.zones, ...c.platforms.zones].map((m) => m.kind)); if (c.roads.length) placed.add('road'); for (const t of c.toys) placed.add(t.what === 'truck' ? 'truck' : 'balls');
      const rest = c.templates.filter((k) => !placed.has(k));
      if (!rest.length || z > c.z0 - 5) return 'open';
      return rest.length === 1 ? rest[0] : rest[Math.min(rest.length - 1, Math.floor((rest.length * (c.z0 - 5 - z)) / (c.z0 - 5 - c.z1)))];
    }
    return 'open';
  }

  function begin() {
    const s = g.sim, m = g.match?.started ? g.match : null;
    // a guest's page shows its own street for a moment before the host's arrives: that is not a run
    const stray = m && !m.isHost() && V.runs.at(-1)?.online && V.runs.at(-1).ended === 'restarted' && V.runs.at(-1).seconds < 3 && !V.runs.at(-1).drops && now() - pressed > 2.5 ? V.runs.pop() : null, before = V.runs.at(-1);
    const begun = stray ? stray.begun : !before ? 'first' : before.ended === 'over' || before.ended === 'won' ? 'again' : before.ended === 'tutorial' ? 'after tutorial' : before.ended === 'menu' ? 'menu' : 'restart';
    run = { begun, pressedHere: now() - pressed < 2.5, start: round(since(), 1), route: s.course, difficulty: s.difficulty, online: !!m, host: m ? m.isHost() : null, match: m ? `${hash(m.code)}-${hash(String(s.seed))}` : null, tutorial: !!s.tutorial, seconds: 0, metres: 0, drops: 0, saves: 0, emergencies: 0, teams: {}, ended: null };
    run.seed = s.seed; run.time = s.time; V.runs.push(run); if (V.runs.length > 200) V.runs.shift();
  }
  const end = (how) => { if (run && !run.ended) run.ended = how; };

  function tick() {
    const t = now(), dt = Math.min(1, t - lastTick); lastTick = t;
    const s = g.sim, ph = s.phase, tutorial = !!s.tutorial;
    if (playAt === null) { since(); return; }
    if (!document.hidden && (busy() || t - lastInput < 60)) V.activeSeconds += dt;
    if (ph === 'ready') { end('menu'); run = null; lastPos = null; return; }
    if (ph === 'playing' || ph === 'paused') {
      // a new route, or the clock went back to zero: a new run has begun
      if (!run || s.seed !== run.seed || s.course !== run.route || s.time < run.time - 0.5) { if (run && !run.ended) end(run.tutorial && !tutorial ? 'tutorial' : 'restarted'); begin(); lastPos = null; spot = null; }
      run.time = s.time;
      if (run.tutorial && !tutorial) { end('tutorial'); begin(); run.begun = 'after tutorial'; run.from = run.metres = round(metresNow(), 1); } // the tutorial's metres are not counted again
    }
    const c = s.chair.translation(), moved = lastPos ? Math.hypot(c.x - lastPos.x, c.z - lastPos.z) : 0; lastPos = { x: c.x, z: c.z };
    const metres = run ? Math.max(run.metres, round(metresNow(), 1)) : 0;
    if (run && playing()) {
      V.playingSeconds += dt; run.seconds += dt;
      const [p, b] = team(), k = `${p}+${b}`, x = (run.teams[k] ??= { seconds: 0, metres: 0, drops: 0, saves: 0 }); x.seconds += dt; x.metres += metres - run.metres; run.metres = metres;
      // "understood": has carried her 5 m with the own hand on a handle and the own keys or thumb
      const me = s.players[s.localIndex];
      if (V.understoodSeconds === null && me?.handle && moved < 2 && (busy() || t - lastInput < 0.5)) { carried += moved; if (carried >= 5) V.understoodSeconds = round(since(), 1); }
      if (!tutorial) {
        const o = obstacleAt(c.z), r = (V.obstacles[o] ??= { met: 0, seconds: 0, waited: 0, longestWait: 0 });
        if (o !== spot) { spot = o; still = 0; r.met++; }
        r.seconds += dt;
        if (moved < 0.25 * dt) { still += dt; if (still > 1) { r.waited += still - dt < 1 ? still : dt; r.longestWait = Math.max(r.longestWait, still); } } else still = 0;
      }
    }
    V.now = { t: round(since(), 1), phase: g.hud.current ?? ph, metres: round(run?.metres ?? 0), obstacle: playing() && !tutorial ? obstacleAt(c.z) : null, drops: V.drops.filter((d) => !d.practice).length, runs: V.runs.length, people: team()[0], bots: team()[1], tutorial };
  }

  function listen() {
    const s = g.sim, ev = s.events;
    ev.on('grab', ({ playerId }) => { if (playerId === s.localIndex && since() !== null) V.firstGrabSeconds ??= round(since(), 1); });
    ev.on('checkpoint', () => { if (since() !== null) V.firstCheckpointSeconds ??= round(since(), 1); });
    ev.on('tutorial', ({ step }) => { V.tutorial = step === 'done' || step === 'skipped' ? step : V.tutorial === 'done' ? 'done' : 'running'; });
    ev.on('emergency', () => { if (s.practice) return; V.emergencies++; if (run) run.emergencies++; });
    ev.on('caught', ({ practice }) => { if (practice) return; V.saves++; if (run) { run.saves++; const x = run.teams[team().join('+')]; if (x) x.saves++; } });
    ev.on('fall', (d) => {
      const practice = !!s.tutorial, [people, bots] = team(); if (!run) return;
      V.drops.push({ t: round(since(), 1), run: V.runs.length, metres: round(run.metres, 1), obstacle: practice ? null : obstacleAt(s.chair.translation().z), cause: d.cause, ...(d.what ? { what: d.what } : {}), missedCatch: !!d.missedCatch, tilt: round(d.tilt), people, bots, practice });
      if (V.drops.length > 400) V.drops.shift();
      if (!practice) { run.drops++; const x = (run.teams[`${people}+${bots}`] ??= { seconds: 0, metres: 0, drops: 0, saves: 0 }); x.drops++; }
    });
    ev.on('restart', () => { if (run && !run.ended && s.time > 1 && V.drops.at(-1)?.run === V.runs.length) V.continues++; });
    ev.on('runOver', () => end('over')); ev.on('won', () => end('won'));
    document.addEventListener('click', (e) => { if (e.target.closest?.('#btn-play,#btn-retry,#btn-replay,#btn-restart-fail,#btn-pause-restart,#btn-continue')) pressed = now(); }, true);
  }

  function hook() {
    const R = g.renderer, draw = R.render, F = V.frames; let last = 0, hiddenAt = -1, wasPlaying = false;
    document.addEventListener('visibilitychange', () => { hiddenAt = performance.now(); });
    R.render = function (...a) {
      const r = draw.apply(this, a), t = performance.now(), dt = t - last, on = playing(), away = hiddenAt > last; last = t;
      if (on && wasPlaying && !away && dt > 0) {
        if (dt >= 1000) F.freezes++;
        else { const i = Math.min(250, Math.floor(dt)); F.hist[i] = (F.hist[i] ?? 0) + 1; F.ms += dt; F.worst = Math.max(F.worst, dt); if (dt > 50) F.over50++; if (dt > 100) F.over100++; minute.n++; minute.ms += dt; if (minute.ms >= 60000) { V.fpsByMinute.push(round((1000 * minute.n) / minute.ms, 1)); minute = { n: 0, ms: 0 }; } }
      }
      wasPlaying = on; return r;
    };
    const gl = R.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    V.device.graphics = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).slice(0, 90);
    V.device.software = /swiftshader|llvmpipe|software|basic render/i.test(V.device.graphics);
  }

  // ── to the laptop ──
  const packed = () => {
    const q = g?.progress.data.settings.quality; V.quality = q === 'auto' ? `auto, step ${g.autoQuality.step + 1} of 5` : q ?? null; if (g?.autopilot) V.simulated = true;
    return JSON.stringify({ ...V, activeSeconds: round(V.activeSeconds, 1), playingSeconds: round(V.playingSeconds, 1), frames: { ...V.frames, hist: Array.from(V.frames.hist, (n) => n ?? 0), ms: round(V.frames.ms), worst: round(V.frames.worst) }, runs: V.runs.map(({ seed, time, ...r }) => ({ ...r, seconds: round(r.seconds, 1), metres: round(r.metres, 1), teams: Object.fromEntries(Object.entries(r.teams).map(([k, t]) => [k, { ...t, seconds: round(t.seconds, 1), metres: round(t.metres, 1) }])) })), obstacles: Object.fromEntries(Object.entries(V.obstacles).map(([k, o]) => [k, { ...o, seconds: round(o.seconds, 1), waited: round(o.waited, 1), longestWait: round(o.longestWait, 1) }])) });
  };
  let failed = 0;
  async function send() {
    try { const r = await fetch('/device-testing/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: packed() }); failed = r.ok ? 0 : failed + 1; } catch { failed++; }
    if (pill) pill.title = failed > 2 ? 'The laptop is not answering' : '';
    root?.querySelector('.lost')?.toggleAttribute('hidden', failed < 3);
  }
  const last = () => { if (g) navigator.sendBeacon?.('/device-testing/visit', new Blob([packed()], { type: 'application/json' })); };
  addEventListener('pagehide', last); document.addEventListener('visibilitychange', () => document.hidden && last());

  // ── one small button ──
  let root = null, pill = null, pausedByUs = false;
  const press = (code) => { for (const type of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true })); };
  function button() {
    const host = document.createElement('div'); host.id = 'ddg-testing'; host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;touch-action:manipulation';
    root = host.attachShadow({ mode: 'open' });
    for (const t of ['keydown', 'keyup', 'pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'mousemove', 'click', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'contextmenu']) host.addEventListener(t, (e) => e.stopPropagation());
    root.innerHTML = `<style>*{box-sizing:border-box;font-family:system-ui,sans-serif}button{min-height:48px;border:2px solid #2b1840;border-radius:11px;background:#fff;color:#2b1840;font-size:16px;font-weight:600;cursor:pointer}button:focus-visible{outline:3px solid #7b4fa3;outline-offset:2px}
      .pill{pointer-events:auto;position:absolute;left:calc(4px + env(safe-area-inset-left));top:34%;min-width:52px;min-height:44px;padding:0 6px;background:#fff7eacc;font-size:12px;line-height:1.15}
      .box{pointer-events:auto;position:absolute;inset:0;margin:auto;width:min(360px,calc(100% - 24px));height:fit-content;max-height:100%;overflow:auto;background:#fff7ea;color:#2b1840;border:3px solid #2b1840;border-radius:16px;padding:18px;text-align:center;font-size:17px;line-height:1.4}.box button{display:block;width:100%;margin-top:10px}.go{background:#ffc93c}[hidden]{display:none}.lost{font-size:14px;color:#8a1f11}</style>
      <button class="pill" type="button">I’M<br>DONE</button><div class="box" role="dialog" aria-label="Finished?" hidden><b>Finished playing, ${id}?</b><p class="lost" hidden>The laptop is not answering right now. Tell the person who runs the test.</p><button class="go" type="button" data-yes>Yes, show me the questions</button><button type="button" data-no>No, keep playing</button></div>`;
    document.body.append(host); pill = root.querySelector('.pill'); const box = root.querySelector('.box');
    const open = (on) => { box.hidden = !on; if (on && playing() && !g.match) { press('KeyP'); pausedByUs = true; } else if (!on && pausedByUs) { pausedByUs = false; if (g.sim.phase === 'paused') press('KeyP'); } if (on) box.querySelector('.go').focus(); };
    pill.onclick = () => open(box.hidden); root.querySelector('[data-no]').onclick = () => open(false);
    root.querySelector('[data-yes]').onclick = async () => { await send(); location.href = `/device-testing/feedback?player=${id}`; };
  }

  // a number that was deleted on the laptop (or never given) has to be asked for again
  fetch('/device-testing/hello', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player: id }) }).then((r) => r.json()).then((r) => { if (!r.known) { try { localStorage.removeItem('ddg.test.id'); } catch { /* private window */ } location.replace('/join'); } }).catch(() => {});

  const ready = setInterval(() => {
    const d = window.__ddg; if (!d || d.hud.current === null) return;
    clearInterval(ready); g = d; V.loadingSeconds = round(now(), 1); hook(); listen(); button(); lastTick = now(); setInterval(tick, 100); void send(); setInterval(send, 5000);
  }, 50);
  window.__ddgPlayer = { V, packed, send };
})();
