/**
 * The testing panel. Only pages served by device-testing/serve.mjs (or a copy it exported) load this; the game itself never does.
 * It reads the game through window.__ddg, which every normal build already has for the browser tests, and changes nothing in it.
 */
(() => {
  const T = window.__DDG_TEST ?? { build: '?', exported: false };
  const player = new URLSearchParams(location.search).get('player'); // ?player=P3: only the player's form, no numbers on screen
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('ddg.test.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('ddg.test.' + k, JSON.stringify(v)); } catch { /* private window */ } } };
  const round = (x, n = 0) => (Number.isFinite(x) ? +x.toFixed(n) : null);

  // ── what device is this? ──
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const phone = ios || android;
  const browser = [[/EdgA?\/(\d+)/, 'Edge'], [/SamsungBrowser\/(\d+)/, 'Samsung Internet'], [/OPR\/(\d+)/, 'Opera'], [/Firefox\/(\d+)|FxiOS\/(\d+)/, 'Firefox'], [/CriOS\/(\d+)/, 'Chrome (iOS)'], [/Chrome\/(\d+)/, 'Chrome'], [/Version\/([\d.]+).*Safari/, 'Safari']].map(([re, n]) => { const m = re.exec(ua); return m && `${n} ${m[1] ?? m[2]}`; }).find(Boolean) ?? 'unknown browser';
  const system = ios ? 'iPhone or iPad' : android ? `Android ${/Android ([\d.]+)/.exec(ua)?.[1] ?? ''}`.trim() : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown system';

  // ── measuring ──
  const M = { errors: [], loading: null, sizeKB: null, contextLost: 0, stalls: 0, longestStall: 0 };
  const note = (kind, text) => M.errors.length < 40 && M.errors.push(`${round(performance.now() / 1000, 1)} s ${kind}: ${String(text).slice(0, 220)}`);
  addEventListener('error', (e) => note('error', e.message)); addEventListener('unhandledrejection', (e) => note('promise', e.reason?.message ?? e.reason));
  for (const k of ['error', 'warn']) { const real = console[k]; console[k] = (...a) => { note(k, a.map((x) => x?.message ?? x).join(' ')); real.apply(console, a); }; }
  const meter = () => ({ frames: [], work: 0, calls: 0, tris: 0, maxCalls: 0, since: performance.now() });
  let live = meter(), run = meter(), step = null, last = 0, game = null, lastSnaps = 0, snapAt = 0;
  const playing = () => game && game.sim.phase === 'playing' && game.hud.current === null;
  const add = (m, dt, work, calls, tris) => { if (m.frames.length > 60000) m.frames.splice(0, 30000); m.frames.push(dt); m.work += work; m.calls += calls; m.tris += tris; m.maxCalls = Math.max(m.maxCalls, calls); };
  const read = (m) => {
    const n = m.frames.length; if (!n) return null;
    const s = [...m.frames].sort((a, b) => a - b), sum = s.reduce((a, b) => a + b, 0), slow = s.slice(-Math.max(1, Math.ceil(n / 100)));
    return { seconds: round(sum / 1000), fps: round((1000 * n) / sum, 1), low: round((1000 * slow.length) / slow.reduce((a, b) => a + b, 0), 1), frameMs: round(s[n >> 1], 1), worstMs: round(s[n - 1]), scriptMs: round(m.work / n, 1), calls: round(m.calls / n), maxCalls: m.maxCalls, triangles: round(m.tris / n) };
  };
  function hook(d) {
    game = d; const R = d.renderer, info = R.renderer.info.render, draw = R.render;
    R.render = function (...a) {
      const t = performance.now(), r = draw.apply(this, a), end = performance.now(), dt = t - last; last = t;
      if (dt > 0 && dt < 1000 && !document.hidden) { // longer = the page was away, not slow
        add(live, dt, end - t, info.calls, info.triangles);
        if (playing()) { add(run, dt, end - t, info.calls, info.triangles); if (step) add(step, dt, end - t, info.calls, info.triangles); }
      }
      const m = d.match;
      if (m?.started && !m.isHost()) { // how long does a guest go without news?
        if (m.snapsReceived !== lastSnaps) { const gap = t - snapAt; if (lastSnaps && m.snapsReceived > lastSnaps && gap > 250 && gap < 60000 && dt < 200) { M.stalls++; M.longestStall = Math.max(M.longestStall, Math.round(gap)); } lastSnaps = m.snapsReceived; snapAt = t; }
      } else lastSnaps = 0;
      return r;
    };
    R.renderer.domElement.addEventListener('webglcontextlost', () => M.contextLost++);
    const gl = R.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    M.graphics = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    M.software = /swiftshader|llvmpipe|software|basic render/i.test(M.graphics);
  }
  const ready = setInterval(() => {
    const d = window.__ddg; if (!d || d.hud.current === null) return; // the menu, or the online screen when an invite link was opened
    clearInterval(ready); M.loading = round(performance.now() / 1000, 1);
    M.sizeKB = round(performance.getEntriesByType('resource').reduce((a, e) => a + (e.transferSize || 0), 0) / 1000);
    hook(d); build();
  }, 50);
  const quality = () => { const s = game.progress.data.settings, a = game.autoQuality.step; return s.quality === 'auto' ? `Auto (step ${a + 1} of 5)` : s.quality[0].toUpperCase() + s.quality.slice(1); };
  const memory = () => (performance.memory ? `${round(performance.memory.usedJSHeapSize / 1048576)} MB` : 'not shown by this browser');
  const others = () => { const m = game.match; if (!m) return []; return m.slots.filter((s) => s.kind === 'human' && s.peer && s.peer !== m.me && (m.isHost() || s.peer === m.hostId)).map((s) => ({ name: s.name, ms: round(m.transport.latency(s.peer)) })); };
  const network = () => { const m = game.match; if (!m) return 'not online'; const o = others(); return o.length ? o.map((x) => `${x.name}: ${x.ms === null ? 'measuring' : `${x.ms} ms`}`).join(', ') : 'nobody else yet'; };
  /** direct or through a relay? (PeerJS only) */
  async function route() {
    const out = [];
    for (const e of game?.match?.transport?.peers?.values?.() ?? []) { try { const st = await e.conn.peerConnection.getStats(); let pair = null; st.forEach((x) => { if (x.type === 'transport' && x.selectedCandidatePairId) pair = st.get(x.selectedCandidatePairId); }); if (!pair) st.forEach((x) => { if (x.type === 'candidate-pair' && x.nominated && x.state === 'succeeded') pair = x; }); const a = pair && st.get(pair.localCandidateId), b = pair && st.get(pair.remoteCandidateId); if (a) out.push(`${a.candidateType} to ${b?.candidateType} over ${a.protocol}${a.networkType ? ` (${a.networkType})` : ''}`); } catch { /* closed meanwhile */ } }
    return out.join(', ') || null;
  }
  const snapshot = async () => ({ quality: quality(), pixelRatio: round(game.renderer.renderer.getPixelRatio(), 2), memory: performance.memory ? round(performance.memory.usedJSHeapSize / 1048576) : null, textures: game.renderer.renderer.info.memory.textures, network: network(), transport: game.match?.transport.name ?? null, connection: await route(), stalls: M.stalls, longestStallMs: M.longestStall });
  const about = () => ({ build: T.build, device: store.get('device', '') || system, system, browser, graphics: M.graphics, software: M.software, screen: `${innerWidth}x${innerHeight} at ${devicePixelRatio}`, loadingSeconds: M.loading, downloadedKB: M.sizeKB, cores: navigator.hardwareConcurrency ?? null, userAgent: ua });

  // ── the guided session, about 15 minutes ──
  const laptop = !phone;
  const SOLO = [
    ['loading', 'Loading', 'Open the page in a private window and wait for the menu. The seconds are measured for you.', 'Did it load without an error, and did it feel quick enough?'],
    ['tutorial', 'Tutorial', 'Press PLAY and do only what the game tells you. Not offered? Menu, Controls, then Play the tutorial.', 'Could you follow it without help?'],
    ['moving', 'Moving', phone ? 'Walk with the left thumb while turning the view with the right.' : 'Walk with W A S D, turn with the mouse, sprint with Shift.', 'Did it always do what you wanted?'],
    ['grabbing', 'Grabbing', phone ? 'Let go and grab again five times, at different handles.' : 'Let go and grab again five times with E, at different handles.', 'Did every grab work the first time?'],
    ['jumping', 'Jumping', 'Jump ten times: standing, walking and while carrying.', 'Did every press make a jump?'],
    ['catching', 'Emergency catch', phone ? 'Tip the chair until the warning shows, then hold STEADY with one finger while walking and turning with two others.' : 'Tip the chair until the warning shows, then hold Q. Do it three times.', 'Was the warning clear, and could you save her?'],
    ['story', 'Story mode', 'Play Road to Bingo to the first road, about 3 minutes.', 'Did everything look right, and did it stay smooth?'],
    ['endless', 'Endless mode', 'Play Endless for 3 minutes.', 'Did it stay smooth, without hitches when new streets appear?'],
    ['traffic', 'Heavy traffic', 'Set Hard, play Endless and cross two or three roads.', 'Did it stay smooth, and could you see every vehicle coming?'],
    ['quality', 'Graphics', 'While playing: pause, Settings, and try Low, Medium and High for 20 seconds each. Then Auto for 30 seconds.', 'Did each level work, and did Auto settle down?'],
    ['sound', 'Sound', ios ? 'Play for a while with the silent switch off. Change the volumes in Settings.' : 'Listen while playing. Change the volumes in Settings and switch Mute all on and off.', 'Did you hear music, Grandma and bumps, and did the sliders work?'],
    phone ? ['rotating', 'Turning the phone', 'Turn it sideways and back, twice, while playing. Look at the notch and the home bar.', 'Did everything still fit and work?'] : ['window', 'Window size', 'Make the window small and large again. Press F11 for full screen and leave it again.', 'Did everything still fit and work?'],
    ['background', 'Away and back', phone ? 'While walking, go to the home screen, wait 10 seconds and come back. Then lock the phone and unlock it.' : 'While walking, switch to another window for 10 seconds and come back.', 'Was it paused, did the sound come back, and was nobody walking alone?'],
    ...(laptop ? [['battery', 'On battery', 'Unplug the laptop and play Endless for one minute. Skip this on a desktop computer.', 'Was it still smooth?']] : []),
    ['restart', 'Starting again', 'Reload the page. This panel remembers where you were.', 'Are your settings and best distance still there?'],
  ];
  const DUO = [
    ['room', 'Making a room', 'Player 1: PLAY WITH FRIENDS, then CREATE ROOM. Note how long it takes.', 'Did a room code appear within 10 seconds?'],
    ['invite', 'Invite link', 'Player 1: Copy invite link, and send it by WhatsApp. Player 2: open it.', 'Did the link lead straight into the room?'],
    ['code', 'Joining by code', 'Player 2: leave, then join again by typing the code.', 'Did that work too?'],
    ['walking', 'Moving together', 'Start the game. Carry her 100 m. Say aloud when you turn.', 'Did you see each other move without jumping about?'],
    ['delay', 'Your own keys', 'Player 2: walk and stop, ten times.', 'Did your own carrier answer quickly enough to be fun?'],
    ['chair', 'The chair', 'Carry over a ramp, then stand still together for 10 seconds.', 'Was the chair calm and in the same place on both screens?'],
    ['cars', 'Traffic', 'Stop at a road. Each says aloud when a vehicle passes.', 'Did both see the same vehicles at almost the same moment?'],
    ['catching2', 'Catching together', 'Tip the chair, then both hold STEADY.', 'Could you save her together?'],
    ['switch', 'Another app', 'Player 2: go to another app for 5 seconds and come back.', 'Did the game carry on?'],
    ['guestleaves', 'Player 2 disappears', 'Player 2: switch on flight mode. Player 1: count the seconds.', 'Did a bot take over within 20 seconds?'],
    ['comeback', 'Coming back', 'Player 2: flight mode off, open the invite link again.', 'Could player 2 rejoin the same game?'],
    ['hostleaves', 'Player 1 leaves', 'Player 1: close the page. Player 2: watch the screen for 30 seconds.', 'Did player 2 get a clear message and a way on?'],
    ['again', 'Clean start', 'Both: make a new room and start a new game.', 'Did that work without reloading?'],
  ];
  const SESSIONS = { solo: { name: 'This device, 15 minutes', steps: SOLO }, wifi: { name: 'Two players, same Wi-Fi', steps: DUO }, internet: { name: 'Two players, different networks', steps: DUO } };

  // ── the panel ──
  let root, box, tab = player ? 'form' : 'live', open = false, pausedByUs = false, message = '';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const $ = (q) => root.querySelector(q);
  const press = (code) => { for (const type of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true })); };
  function toggle(on) {
    open = on; message = '';
    if (on && playing() && !game.match) { press('KeyP'); pausedByUs = true; } else if (!on && pausedByUs) { pausedByUs = false; if (game.sim.phase === 'paused') press('KeyP'); }
    draw();
  }
  function build() {
    const host = document.createElement('div'); host.id = 'ddg-testing'; host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;touch-action:manipulation';
    root = host.attachShadow({ mode: 'open' });
    // what happens in here is not for the game: no walking while typing, no turning the view while scrolling
    for (const t of ['keydown', 'keyup', 'pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'mousemove', 'click', 'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'contextmenu']) host.addEventListener(t, (e) => e.stopPropagation());
    root.innerHTML = `<style>
      *{box-sizing:border-box;font-family:system-ui,sans-serif} button,input,textarea,select{font-size:16px;color:#2b1840}
      .pill{pointer-events:auto;position:absolute;left:calc(4px + env(safe-area-inset-left));top:34%;min-width:48px;min-height:44px;border:2px solid #2b1840;border-radius:10px;background:#fff7eacc;font-weight:700;font-size:13px}
      .mini{position:absolute;left:calc(4px + env(safe-area-inset-left));top:calc(34% + 50px);background:#141020c9;color:#dff5df;border-radius:8px;padding:3px 7px;font:11px/1.35 ui-monospace,Consolas,monospace;white-space:pre;pointer-events:none}
      .box{pointer-events:auto;position:absolute;inset:0;margin:auto;width:min(560px,100%);max-height:100%;height:fit-content;overflow:auto;overscroll-behavior:contain;touch-action:pan-y;-webkit-user-select:text;user-select:text;background:#fff7ea;color:#2b1840;border:3px solid #2b1840;border-radius:16px;padding:calc(12px + env(safe-area-inset-top)) 16px calc(14px + env(safe-area-inset-bottom));font-size:16px;line-height:1.4}
      h2{font-size:20px;margin:14px 0 4px} p{margin:6px 0} .top{display:flex;gap:6px;flex-wrap:wrap} .quiet{color:#5d4a73;font-size:14px}
      button{min-height:46px;padding:6px 14px;border:2px solid #2b1840;border-radius:11px;background:#fff;font-weight:600;cursor:pointer} button.on{background:#7b4fa3;color:#fff} button.go{background:#ffc93c} button:disabled{opacity:.5} button:focus-visible,input:focus-visible,textarea:focus-visible,select:focus-visible{outline:3px solid #7b4fa3;outline-offset:2px}
      table{width:100%;border-collapse:collapse} td{padding:5px 0;border-bottom:1px solid #d9cbe6;vertical-align:top} td:last-child{text-align:right;font-variant-numeric:tabular-nums;font-weight:600;padding-left:10px}
      input,textarea,select{width:100%;min-height:46px;border:2px solid #2b1840;border-radius:10px;background:#fff;padding:8px} textarea{min-height:64px} label{display:block;margin:12px 0 4px;font-weight:600} .row{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0} .row button{flex:1}
      .say{background:#efe6fa;border-radius:10px;padding:8px 12px;margin:10px 0} .bar{height:8px;border-radius:4px;background:#e4d6f2;overflow:hidden} .bar i{display:block;height:100%;background:#7b4fa3}
    </style><button class="pill" type="button">${player ? 'FORM' : 'TEST'}</button><div class="mini" hidden></div><div class="box" role="dialog" aria-label="Testing panel" hidden></div>`;
    document.body.append(host); box = $('.box');
    $('.pill').onclick = () => toggle(!open);
    box.addEventListener('click', onClick); box.addEventListener('input', onInput); box.addEventListener('change', onInput);
    if (sessionNow()) step = meter();
    setInterval(refresh, 500); draw();
  }
  const sessionNow = () => store.get('session', null);
  const tell = (t) => { message = t; draw(); };

  function rows() {
    const now = read(live), all = read(run), o = network();
    live = meter();
    return [['FPS now', now?.fps ?? '…'], ['Average FPS while playing', all ? `${all.fps} (${all.seconds} s)` : 'play first'], ['Slowest 1% of pictures', all ? `${all.low} FPS` : '…'], ['Frame time, usual / worst', now ? `${now.frameMs} / ${now.worstMs} ms` : '…'], ['Script time per picture', now ? `${now.scriptMs} ms` : '…'], ['Draw calls', now?.calls ?? '…'], ['Triangles', now?.triangles?.toLocaleString() ?? '…'], ['Graphics quality', quality()], ['Picture size', `${Math.round(innerWidth * game.renderer.renderer.getPixelRatio())} x ${Math.round(innerHeight * game.renderer.renderer.getPixelRatio())}`], ['Network, there and back', o], ['Pauses in the connection', game.match ? `${M.stalls} (longest ${M.longestStall} ms)` : 'not online'], ['Memory (JavaScript)', memory()], ['Textures / shapes', `${game.renderer.renderer.info.memory.textures} / ${game.renderer.renderer.info.memory.geometries}`], ['Loading', `${M.loading} s, ${M.sizeKB ? `${(M.sizeKB / 1000).toFixed(1)} MB` : 'size unknown'}`], ['Drawn by', M.graphics + (M.software ? ' (NO graphics card: these FPS do not count)' : '')], ['Problems noticed', M.errors.length + M.contextLost]];
  }
  function refresh() {
    const mini = $('.mini'), show = !player && !open && store.get('mini', false); mini.hidden = !show;
    if (show) { const n = read(live), a = read(run); live = meter(); if (n) mini.textContent = [`${Math.round(n.fps)} FPS, avg ${a ? Math.round(a.fps) : '-'}`, `${n.frameMs} ms`, `${n.calls} draws`, `${Math.round(n.triangles / 1000)}k tris`, quality().replace('step ', '').replace(' of ', '/'), ...(performance.memory ? [memory()] : []), ...(game.match ? others().map((o) => `ping ${o.ms ?? '-'} ms`) : [])].join('\n'); }
    if (open && tab === 'live') { const t = $('#live'); if (t) t.innerHTML = rows().map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join(''); }
  }
  function draw() {
    box.hidden = !open; if (!open) return refresh();
    const tabs = player ? '' : `<div class="top">${[['live', 'Numbers'], ['session', 'Test session'], ['form', 'Player form']].map(([k, n]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
    box.innerHTML = `${tabs}${message ? `<p class="say" role="status">${esc(message)}</p>` : ''}${{ live: liveView, session: sessionView, form: formView }[tab]()}<div class="row"><button data-do="close">Back to the game</button></div>`;
    refresh();
  }
  const liveView = () => `<table><tbody id="live"></tbody></table><div class="row"><button data-do="reset">Start the average again</button><button data-do="mini" class="${store.get('mini', false) ? 'on' : ''}">${store.get('mini', false) ? 'Hide' : 'Show'} numbers while playing</button></div>`;
  function sessionView() {
    const s = sessionNow();
    if (!s) return `<h2>Start a test session</h2><label for="dev">Which device is this? (model and year)</label><input id="dev" data-keep="device" value="${esc(store.get('device', ''))}" placeholder="${phone ? 'Redmi Note 12, 2023' : 'HP laptop, Intel graphics, 2022'}"><p class="quiet">Detected: ${esc(system)}, ${esc(browser)}, ${esc(M.graphics)}</p><div class="row" style="flex-direction:column">${Object.entries(SESSIONS).map(([k, v]) => `<button data-start="${k}" class="${k === 'solo' ? 'go' : ''}">${v.name}</button>`).join('')}</div>`;
    const list = SESSIONS[s.type].steps, i = list.findIndex(([id]) => !s.answers[id]);
    if (i < 0) return `<h2>All done. Thank you!</h2><label for="odd">Anything odd, in your own words?</label><textarea id="odd" data-session="odd">${esc(s.odd)}</textarea>${s.type === 'solo' ? `<label for="hot">After 15 minutes: slower? hot? battery used?</label><input id="hot" data-session="heat" value="${esc(s.heat)}">` : ''}${sendButtons('session')}`;
    const [id, name, what, ask] = list[i];
    return `<div class="bar" style="margin-top:12px"><i style="width:${(100 * i) / list.length}%"></i></div><p class="quiet">Step ${i + 1} of ${list.length}, ${esc(SESSIONS[s.type].name)}</p><h2>${name}</h2><p>${what}</p><p class="quiet">Go back to the game to do it, then open this panel again. Speed is measured by itself.</p><label for="why">${ask}</label><input id="why" placeholder="Anything to add? (optional)"><div class="row"><button data-answer="yes" class="go">Yes</button><button data-answer="no">No</button><button data-answer="skipped">Could not test</button></div><div class="row"><button data-do="undo" ${i ? '' : 'disabled'}>One step back</button><button data-do="abandon">Give up this session</button></div>`;
  }
  const FORM = [['fun', 'How much fun was it?', 'score'], ['difficulty', 'How difficult was it? (1 = far too easy, 5 = far too hard)', 'score'], ['replay', 'Would you play again?', ['Yes', 'Maybe', 'No']], ['invite', 'Would you invite friends?', ['Yes', 'Maybe', 'No']], ['frustrating', 'Most frustrating moment?', 'text'], ['funniest', 'Funniest moment?', 'text'], ['suggestion', 'One thing you would improve?', 'text']];
  function formView() {
    const f = store.get('form', {}), L = game.log.summary();
    return `<h2>Player ${esc(player ?? '')}</h2>${player ? '' : `<label for="pn">Player number (no real names)</label><input id="pn" data-form="player" value="${esc(f.player)}" placeholder="P1">`}
      <p class="quiet">Noted by itself: loading ${M.loading} s, first grab ${L.firstGrabSeconds ?? '-'} s, first checkpoint ${L.firstCheckpointSeconds ?? '-'} s, drops ${L.drops.length}, played ${Math.round(L.sessionSeconds / 60)} min</p>
      ${FORM.map(([k, q, kind]) => `<label ${kind === 'text' ? `for="f-${k}"` : ''}>${q}</label>${kind === 'text' ? `<textarea id="f-${k}" data-form="${k}">${esc(f[k])}</textarea>` : `<div class="row" role="group" aria-label="${esc(q)}">${(kind === 'score' ? [1, 2, 3, 4, 5] : kind).map((v) => `<button data-pick="${k}" data-value="${v}" class="${String(f[k]) === String(v) ? 'on' : ''}">${v}</button>`).join('')}</div>`}`).join('')}${sendButtons('form')}`;
  }
  const sendButtons = (what) => `<div class="row">${T.exported ? '' : `<button data-send="${what}" class="go">Send to the laptop</button>`}<button data-share="${what}" class="${T.exported ? 'go' : ''}">${T.exported ? 'Share the results' : 'Show as text'}</button></div>`;

  async function result(what) {
    const a = about(), L = game.log.summary();
    if (what === 'form') {
      const f = store.get('form', {});
      return { kind: 'player', about: a, playtest: L, run: read(run), errors: M.errors, answers: f, row: { build: a.build, player: player ?? f.player, device: a.device, browser: `${a.system}, ${a.browser}`, loadingSeconds: M.loading, firstGrabSeconds: L.firstGrabSeconds, firstCheckpointSeconds: L.firstCheckpointSeconds, drops: L.drops.length, playedSeconds: L.sessionSeconds, ...Object.fromEntries(FORM.map(([k]) => [k, f[k]])) } };
    }
    const s = sessionNow(), g = (id, k) => s.answers[id]?.measured?.[k] ?? '', count = (x) => Object.values(s.answers).filter((v) => v.answer === x).length;
    return { kind: 'device', about: a, session: s, now: await snapshot(), run: read(run), errors: M.errors, row: { build: a.build, session: s.type, device: a.device, browser: `${a.system}, ${a.browser}`, graphics: a.graphics, software: a.software ? 'YES, do not count' : 'no', screen: a.screen, loadingSeconds: s.loading ?? M.loading, endlessFps: g('endless', 'fps'), endlessLow: g('endless', 'low'), storyFps: g('story', 'fps'), storyLow: g('story', 'low'), trafficFps: g('traffic', 'fps'), trafficLow: g('traffic', 'low'), yes: count('yes'), no: count('no'), skipped: count('skipped'), errors: M.errors.length } };
  }
  function onInput(e) {
    const t = e.target, v = t.value;
    if (t.dataset.keep) store.set(t.dataset.keep, v);
    if (t.dataset.form) store.set('form', { ...store.get('form', {}), [t.dataset.form]: v });
    if (t.dataset.session) store.set('session', { ...sessionNow(), [t.dataset.session]: v });
  }
  async function onClick(e) {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.tab) { tab = d.tab; message = ''; return draw(); }
    if (d.pick) { store.set('form', { ...store.get('form', {}), [d.pick]: d.value }); const y = box.scrollTop; draw(); box.scrollTop = y; return; }
    if (d.start) { store.set('session', { type: d.start, started: new Date().toISOString(), loading: M.loading, answers: {} }); step = meter(); return draw(); }
    if (d.answer) {
      const s = sessionNow(), [id] = SESSIONS[s.type].steps.find(([k]) => !s.answers[k]);
      s.answers[id] = { answer: d.answer, note: $('#why').value, measured: step ? read(step) : null, ...(await snapshot()) }; store.set('session', s); step = meter(); message = ''; box.scrollTop = 0; return draw();
    }
    if (d.send) {
      b.disabled = true;
      if (d.send === 'form' && !(player ?? store.get('form', {}).player)) return tell('Fill in the player number first, for example P1.');
      try { const r = await fetch('/device-testing/result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(await result(d.send)) }); if (!r.ok) throw new Error(r.status); store.set(d.send === 'form' ? 'form' : 'session', null); tell('Saved on the laptop. Thank you!'); } catch { tell('The laptop did not answer. Is the test server still running? Your answers are still here: try again, or use “Show as text”.'); }
      return;
    }
    if (d.share) {
      const text = JSON.stringify(await result(d.share), null, 1);
      if (T.exported && navigator.share) { try { await navigator.share({ title: 'Test results', text }); return; } catch { /* closed: show the text instead */ } }
      message = 'Copy all of this text and send it:'; draw(); const area = document.createElement('textarea'); area.readOnly = true; area.style.height = '40vh'; area.value = text; box.querySelector('.say').after(area); box.scrollTop = 0; area.focus(); area.select(); return;
    }
    const act = { close: () => toggle(false), reset: () => { run = meter(); M.stalls = M.longestStall = 0; draw(); }, mini: () => { store.set('mini', !store.get('mini', false)); draw(); }, undo: () => { const s = sessionNow(), done = SESSIONS[s.type].steps.filter(([k]) => s.answers[k]); if (done.length) delete s.answers[done.at(-1)[0]]; store.set('session', s); step = meter(); draw(); }, abandon: () => { if (confirm('Throw away the answers of this session?')) { store.set('session', null); step = null; draw(); } } }[d.do];
    act?.();
  }
  window.__ddgTest = { M, read: () => read(run), rows };
})();
