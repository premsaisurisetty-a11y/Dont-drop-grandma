"""
Menus, settings, results, lobby and layouts in a real browser.
Usage:  npm run build && npm run build:poki && npm run build:single && python3 tests/e2e/presentation.py [--shots DIR] [--port N]
Covers: loading (and starting with every model missing); the menu by keyboard alone; the menu cast never touching
the simulation; every setting changing something real, surviving a reload and resetting; pause / resume / hidden tab;
result screens showing the simulation's own numbers; lobby states for host and guest; reduced motion; graphics
levels; the particle limits in play; and every screen on phone-sized viewports. The Poki and single-file builds
are opened too.
Phone sizes here are SIMULATED viewports with synthetic touches: real devices still need testing.
"""
import http.server, socketserver, threading, functools, sys, os, time
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick
from states import SETTLED, drawn, eventually, until

arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SHOTS, PORT = arg('--shots'), int(arg('--port', '4231'))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=REPO))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/dist/index.html'

errors, ok = [], True
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg, flush=True)
    if not cond: ok = False
def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name + '.png'))

CARRY = "() => window.__ddg.sim.carriers().length >= 2 && window.__ddg.sim.chair.translation().y > 0.85"
CALM = "() => { window.__ddg.sim.surprises.cooldown = 1e9 }"
FOCUS = "() => document.activeElement && document.activeElement.id"
SCREEN = "() => window.__ddg.hud.current"
AT = lambda screen: f"() => window.__ddg.hud.current === {repr(screen) if screen else 'null'}"  # that screen is open (None: playing)
SAVED = "() => JSON.parse(localStorage.getItem('ddg.progress.v1'))"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), headless=True, args=[
        '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])

    def open_page(url=URL, wait=True, before=None, **ctx):
        c = browser.new_context(**({'viewport': {'width': 1100, 'height': 640}} | ctx))
        c.add_init_script(RETURNING)
        g = c.new_page()
        g.on('pageerror', lambda e: errors.append(str(e)))
        if before: before(g)
        g.goto(url)
        if wait: g.wait_for_function('window.__ddg !== undefined', timeout=60000)
        return g

    print('# Loading')
    def trickle(g): # models arrive one by one, as they do over a real connection
        g.route('**/*.glb', lambda r: (time.sleep(0.12), r.continue_()))
        g.add_init_script("""
        window.__p = []; new MutationObserver(() => { const f = document.getElementById('load-pct'); if (f) { const v = parseInt(f.textContent); if (window.__p.at(-1) !== v) window.__p.push(v) } })
          .observe(document, { subtree: true, childList: true, characterData: true })""")
    pg = open_page(wait=False, before=trickle)
    pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    seen = [v for v in pg.evaluate('window.__p') if v == v and v is not None]
    check(seen == sorted(seen) and seen[-1] == 100 and len(seen) >= 5, f'progress only goes up, to 100% ({len(seen)} steps)')
    check(pg.evaluate("() => { const l = document.getElementById('loading'); return !l || getComputedStyle(l).pointerEvents === 'none' }"), 'the menu is usable the moment the game is ready (no added wait)')
    pg.context.close()
    pg = open_page(before=lambda g: g.route('**/*.glb', lambda r: r.abort()))
    check(until(pg, "() => window.__ddg.renderer.stage.active && window.__ddg.renderer.stage.root.children.length === 4"), 'with every model missing the menu still opens, with the built-in cast')
    pg.click('#btn-play'); until(pg, "() => window.__ddg.sim.phase === 'playing'")
    check(pg.evaluate("() => window.__ddg.sim.phase") == 'playing', 'and the game still starts')
    pg.context.close()

    print('# Menu by keyboard')
    pg = open_page()
    check(pg.evaluate(FOCUS) == 'btn-play', 'PLAY SOLO is focused first')
    for sel in ('#btn-play', '#btn-online', '#btn-settings', '#btn-controls', '#btn-credits', '#route-endless', '#route-story'):
        if pg.locator(sel).count() != 1: check(False, f'{sel} exists')
    pg.focus('#route-endless'); pg.keyboard.press('ArrowRight'); until(pg, "() => window.__ddg.sim.course === 'story'")
    check(pg.evaluate("() => window.__ddg.sim.course") == 'story' and pg.evaluate(SAVED)['route'] == 'story', 'arrow keys switch the route, and it is remembered')
    pg.keyboard.press('ArrowLeft'); check(until(pg, "() => window.__ddg.sim.course === 'endless'") and pg.evaluate(SAVED)['route'] == 'endless', 'and back')
    for name in ('settings', 'controls', 'achievements', 'credits'):
        pg.focus(f'#btn-{name}'); pg.keyboard.press('Enter'); until(pg, AT(f'screen-{name}'))
        inside = pg.evaluate(SCREEN) == f'screen-{name}' and pg.is_visible(f'#screen-{name}') and not pg.is_visible('#screen-title') and pg.evaluate("() => document.activeElement.closest('.screen')?.id") == f'screen-{name}'
        # Tab walks through this screen's own controls and never into the menu behind it
        walk = []
        for _ in range(4): pg.keyboard.press('Tab'); walk.append(pg.evaluate("() => document.activeElement.closest('.screen')?.id ?? 'page'"))
        check(set(walk) <= {f'screen-{name}', 'page'}, f'{name}: Tab stays on this screen {walk}')
        pg.keyboard.press('Escape'); until(pg, AT('screen-title'))
        check(inside and pg.evaluate(SCREEN) == 'screen-title' and pg.is_visible('#screen-title') and not pg.is_visible(f'#screen-{name}') and pg.evaluate(FOCUS) == f'btn-{name}', f'{name}: Enter opens, Escape closes, focus returns')
    pg.focus('#btn-online'); pg.keyboard.press('Enter'); until(pg, AT('screen-online'))
    pg.focus('#join-code'); pg.keyboard.type('mrpx'); drawn(pg); check(pg.input_value('#join-code').lower() == 'mrpx' and pg.evaluate("() => !window.__ddg.audio.volumes.muted"), 'typing a room code only types (M does not mute)')
    pg.keyboard.press('Escape'); until(pg, AT('screen-title')); check(pg.evaluate(SCREEN) == 'screen-title', 'Escape leaves the online screen')

    print('# The menu cast is only a picture')
    a = pg.evaluate("() => { const s = window.__ddg.sim, c = s.chair.translation(); return [c.x, c.y, c.z, s.phase, s.players.length, s.players.map(p => p.handle)] }"); drawn(pg, 12)
    b = pg.evaluate("() => { const s = window.__ddg.sim, c = s.chair.translation(); return [c.x, c.y, c.z, s.phase, s.players.length, s.players.map(p => p.handle)] }")
    check(a == b and a[3] == 'ready' and a[4] == 2, 'the simulation waits, untouched, behind it')
    cast = pg.evaluate("() => { const s = window.__ddg.renderer.stage; return { n: s.actors.length, blender: s.actors.filter(a => a.blender).length, y: s.chairPos.y } }")
    check(cast['n'] == 4 and cast['blender'] == 4 and cast['y'] > 0.85, f'Grandma is held up by four Blender carriers {cast}')
    pg.focus('#btn-play'); pg.keyboard.press('Enter'); until(pg, "() => window.__ddg.sim.phase === 'playing' && window.__ddg.renderer.stage.actors.length === 0"); drawn(pg)
    check(pg.evaluate("() => window.__ddg.sim.phase === 'playing' && !window.__ddg.renderer.stage.active && window.__ddg.renderer.stage.actors.length === 0 && window.__ddg.renderer.camera.view?.enabled !== true"), 'they leave (and free their skeletons) when the run starts')
    # Every start picks another route, and the first car or hammer near the start brings its pictures along, once. A leak adds some every
    # time. So: go back until four counts in a row are the same, which something that leaks never reaches.
    tex = []
    while len(tex) < 16 and not (len(tex) >= 6 and len(set(tex[-4:])) == 1):
        pg.keyboard.press('Escape'); until(pg, AT('screen-pause')); pg.click('#btn-pause-menu'); until(pg, "() => window.__ddg.hud.current === 'screen-title' && window.__ddg.renderer.stage.actors.length === 4"); drawn(pg, 3)
        tex.append(pg.evaluate("() => window.__ddg.renderer.renderer.info.memory.textures")); pg.click('#btn-play'); until(pg, "() => window.__ddg.sim.phase === 'playing'"); drawn(pg)
    check(len(set(tex[-4:])) == 1, f'going back to the menu again and again does not pile up GPU textures {tex}')
    pg.context.close()

    print('# Settings do what they say')
    pg = open_page(); pg.mouse.click(600, 20) # a gesture, so audio exists
    bus = "() => { const a = window.__ddg.audio; return { master: a.master.gain.value, music: a.bus.music.gain.value, sfx: a.bus.sfx.gain.value, voice: a.bus.voice.gain.value } }"
    # gains glide to their value: wait until they have stopped
    still = lambda: (lambda a, b: a == b and min(a.values()) > 0.05)(pg.evaluate(bus), (pg.wait_for_timeout(250), pg.evaluate(bus))[1])
    eventually(pg, still); b0 = pg.evaluate(bus)
    pg.click('#btn-settings')
    for k in ('master', 'music', 'sfx', 'voice'):
        pg.focus(f'#vol-{k}')
        for _ in range(6): pg.keyboard.press('ArrowLeft')
    eventually(pg, lambda: (lambda b: all(b[k] < b0[k] - 0.05 for k in b0))(pg.evaluate(bus)), 20); b1 = pg.evaluate(bus)
    check(all(b1[k] < b0[k] - 0.05 for k in b0), f'all four volumes reach the speakers {({k: round(v, 2) for k, v in b1.items()})}')
    pg.check('#set-mute'); eventually(pg, lambda: pg.evaluate(bus)['master'] < 0.01, 20); check(pg.evaluate(bus)['master'] < 0.01, 'mute is silence'); pg.uncheck('#set-mute')
    ratio = "() => { const r = window.__ddg.renderer; return [r.renderer.getPixelRatio(), r.sun.castShadow, r.sun.shadow.mapSize.x, r.effects.blobs.cap] }"
    levels = []
    wanted = {'low': [0.75, False, 512, 30], 'medium': [1, True, 1024, 80], 'high': [1, True, 2048, 80]}
    for q in wanted:
        pick(pg, 'quality', q); eventually(pg, lambda: pg.evaluate(ratio) == wanted[q], 20); levels.append(pg.evaluate(ratio))
    check(levels == list(wanted.values()), f'graphics levels change resolution, shadows and effects {levels}')
    pg.evaluate("() => { const a = window.__ddg.autoQuality; for (let i = 0; i < 400; i++) a.frame(0.2) }"); check(pg.evaluate(ratio)[0] == 1, 'a chosen level stays put (only Auto adapts)'); check(pg.evaluate('() => window.__ddg.autoQuality.step') == 4, 'and Auto itself would have gone all the way down at 5 frames a second')
    pick(pg, 'quality', 'low'); pick(pg, 'motion', 'on'); until(pg, "() => document.body.classList.contains('calm') && window.__ddg.renderer.effects.still"); drawn(pg, 3)
    check(pg.evaluate("() => document.body.classList.contains('calm') && window.__ddg.renderer.cues.still && window.__ddg.renderer.effects.still"), 'Reduce motion reaches the page, the cues and the effects')
    q0 = pg.evaluate("() => window.__ddg.renderer.stage.chairQuat.toArray()"); drawn(pg, 12)
    check(q0 == pg.evaluate("() => window.__ddg.renderer.stage.chairQuat.toArray()"), 'and the menu cast stands still')
    pg.uncheck('#set-subtitles')
    for sel, key, n in (('#set-sensitivity', 'ArrowRight', 10), ('#set-shake', 'ArrowRight', 5)):
        pg.focus(sel)
        for _ in range(n): pg.keyboard.press(key)
    shot(pg, 'settings')
    pg.reload(); pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    s = pg.evaluate(SAVED)
    check(s['settings'] == {'sensitivity': 2, 'shake': 1, 'reducedMotion': 'on', 'subtitles': False, 'quality': 'low', 'autoStep': 0} and abs(s['volumes']['music'] - 0.3) < 0.01, f'saved on this device: {s["settings"]}')
    check(pg.evaluate(ratio)[0] == 0.75 and pg.evaluate("() => document.body.classList.contains('calm')"), 'and in force again after a reload')
    pg.click('#btn-play'); pg.evaluate(CALM); pg.keyboard.press('KeyE'); until(pg, CARRY)
    pg.evaluate("() => { const g = window.__ddg.sim.grandma; g.line = 'Hello?'; g.lineTimer = 9 }"); drawn(pg, 4)
    check(not pg.evaluate("() => document.getElementById('speech').classList.contains('visible')"), 'subtitles off: no speech bubble')
    turn = """(sens) => new Promise(done => { const d = window.__ddg; d.progress.data.settings.sensitivity = sens; const y = d.renderer.camYaw; d.touch.camDX = 100; const look = () => d.touch.camDX ? requestAnimationFrame(look) : done(Math.abs(d.renderer.camYaw - y)); requestAnimationFrame(look) })"""
    fast, slow = pg.evaluate(turn, 2), pg.evaluate(turn, 0.5)
    check(abs(fast / slow - 4) < 0.05, f'camera speed: 2.0 turns four times as far as 0.5 ({fast:.2f} / {slow:.2f} rad)')
    shake = """(o) => new Promise(done => { const r = window.__ddg.renderer; r.applySettings({ quality: 'low', still: o.still, shake: o.shake }); let most = 0, n = 0;
        r.trauma = 1; const f = () => { r.trauma = Math.max(r.trauma, 0.9); most = Math.max(most, r.camera.position.distanceTo(r.camPos)); ++n < 14 ? requestAnimationFrame(f) : done(most) }; requestAnimationFrame(f) })"""
    full, none, calm = pg.evaluate(shake, {'shake': 1, 'still': False}), pg.evaluate(shake, {'shake': 0, 'still': False}), pg.evaluate(shake, {'shake': 1, 'still': True})
    check(0.01 < full < 0.2 and none == 0 and calm == 0, f'camera shake: {full * 100:.0f} cm at most at 100%, none at 0% or with reduced motion')
    pg.keyboard.press('Escape'); pg.click('#btn-pause-settings'); pg.click('#btn-settings-reset'); eventually(pg, lambda: pg.evaluate(SAVED)['settings']['quality'] == 'auto')
    s = pg.evaluate(SAVED)
    check(s['settings'] == {'sensitivity': 1, 'shake': 0.5, 'reducedMotion': 'auto', 'subtitles': True, 'quality': 'auto', 'autoStep': 0} and s['volumes']['music'] == 0.6 and pg.input_value('#vol-music') == '0.6' and pg.is_checked('#quality-auto'), 'Reset to default puts everything back')
    # keys belong to the menu while it is open…
    WHERE = "() => { const t = window.__ddg.sim.human.body.translation(); return [t.x, t.z] }"
    at = pg.evaluate(WHERE); pg.keyboard.down('KeyW'); drawn(pg, 6); pg.keyboard.up('KeyW')
    check(pg.evaluate(WHERE) == at and pg.evaluate(SCREEN) == 'screen-settings', 'W on the settings screen moves nobody')
    pg.keyboard.press('Escape'); until(pg, AT('screen-pause')); check(pg.evaluate(SCREEN) == 'screen-pause' and pg.evaluate(FOCUS) == 'btn-pause-settings', 'Settings opened from the pause menu goes back there')

    print('# Pause, resume, hidden tab')
    t0 = pg.evaluate("() => window.__ddg.sim.time"); drawn(pg, 12)
    check(pg.evaluate("() => window.__ddg.sim.time") == t0, 'paused: the clock stands still')
    # listen to the voice channel itself: Chrome does not refresh gain.value on a channel nothing is playing through, so reading it proves nothing
    listen = """() => new Promise(done => { const a = window.__ddg.audio, n = a.ctx.createAnalyser(), o = a.ctx.createOscillator(), d = new Float32Array(n.fftSize); a.bus.voice.connect(n); o.connect(a.bus.voice); o.start();
        const t0 = a.ctx.currentTime; let loud = 0; const f = () => { const t = a.ctx.currentTime - t0; if (t > 0.5) { n.getFloatTimeDomainData(d); loud = Math.max(loud, ...d.map(Math.abs)) } if (t < 1) setTimeout(f, 40); else { o.stop(); o.disconnect(); a.bus.voice.disconnect(n); done(+loud.toFixed(4)) } }; f() })"""
    heard = pg.evaluate(listen); check(heard < 0.01 and until(pg, f"() => ({bus})().music < 0.12"), f'paused: Grandma is quiet ({heard}), the tune is far away')
    pg.keyboard.press('Escape'); until(pg, f"() => window.__ddg.hud.current === null && window.__ddg.sim.time > {t0}")
    check(pg.evaluate("() => window.__ddg.sim.time") > t0 and pg.evaluate(SCREEN) is None, 'Escape resumes')
    # …and to the game again afterwards: she walks when told to, and lets go of the handle on E
    at = pg.evaluate(WHERE); pg.keyboard.down('KeyW')
    check(until(pg, f"() => {{ const t = window.__ddg.sim.human.body.translation(); return Math.hypot(t.x - {at[0]}, t.z - {at[1]}) > 0.3 }}"), 'after the menus W walks again'); pg.keyboard.up('KeyW')
    held = pg.evaluate("() => window.__ddg.sim.human.handle"); pg.keyboard.press('KeyE')
    check(until(pg, f"() => (window.__ddg.sim.human.handle === null) !== {'true' if held is None else 'false'}"), 'and E works the handle')
    heard = pg.evaluate(listen); check(heard > 0.3, f'and Grandma can be heard again ({heard})')
    hide = "(h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }"
    pg.evaluate(hide, True); until(pg, "() => window.__ddg.audio.ctx.state === 'suspended' && window.__ddg.sim.phase === 'paused'")
    check(pg.evaluate("() => window.__ddg.audio.ctx.state") == 'suspended' and pg.evaluate("() => window.__ddg.sim.phase") == 'paused', 'hidden tab: silent, and a solo run pauses itself')
    pg.evaluate(hide, False); until(pg, "() => window.__ddg.audio.ctx.state === 'running'"); drawn(pg)
    check(pg.evaluate("() => window.__ddg.audio.ctx.state") == 'running' and pg.evaluate(SCREEN) == 'screen-pause', 'back again: sound returns, and you choose when to carry on')
    pg.context.close()

    print('# Results')
    pg = open_page(); pg.click('#btn-play'); pg.evaluate(CALM); pg.keyboard.press('KeyE'); until(pg, CARRY)
    pg.evaluate("""() => { const d = window.__ddg, s = d.sim; d.progress.data.endlessRecords.normal = 80; d.hud.bestAtStart = 80; s.streamCourse(-124); s.checkpointIndex = 4; s.restartFromCheckpoint(); s.time = 83.4; s.cookiesCollected = 5; s.drops = 2; s.wig.on = false }"""); until(pg, "() => window.__ddg.sim.time > 83.9 && window.__ddg.sim.carriers().length >= 2")
    # (no wig this time: it flies off when she falls, and one that lands on you is a rescue, which rightly beats a clean stretch)
    pg.keyboard.down('Space'); pg.evaluate("() => window.__ddg.sim.chair.applyTorqueImpulse({x:0,y:0,z:900}, true)")
    pg.locator('#screen-fail.visible').wait_for(timeout=60000); pg.keyboard.up('Space'); drawn(pg, 4)
    check(pg.evaluate(SCREEN) == 'screen-fail', 'a jump key held down as she falls does not press the new button')
    r = pg.evaluate("() => ({ s: window.__ddg.sim.runStats(), tiles: [...document.querySelectorAll('#fail-grid .tile')].map(t => t.innerText.replace(/\\s+/g, ' ')), big: document.querySelector('#fail-stats .big').textContent, best: getComputedStyle(document.getElementById('fail-best')).display, hl: document.getElementById('fail-highlight').innerText })")
    want = [f"{int(r['s']['time'] // 60)}:{r['s']['time'] % 60:04.1f} time", f"{r['s']['drops']} drops", f"{r['s']['cookies']} cookies", f"{r['s']['checkpoints']} checkpoints", f"{r['s']['teamwork']}% teamwork", f"{r['s']['catches']} catches"]
    check(r['tiles'] == want and r['big'] == f"{r['s']['distance']} m", f'every number is the simulation’s own {r["tiles"]}')
    check(r['best'] != 'none' and '36 m further' in pg.inner_text('#fail-stats'), 'a new best is announced, with how much further')
    check('without a single drop' in r['hl'], f'best moment really happened: {r["hl"]!r}'.replace('\\n', ' '))
    until(pg, "() => performance.now() - window.__ddg.hud.shownAt > 720")  # new result screens ignore Enter and Space for 0.7 s, on purpose
    shot(pg, 'run_over'); pg.keyboard.press('Enter'); until(pg, "() => window.__ddg.sim.phase === 'playing'")
    check(pg.evaluate("() => window.__ddg.sim.phase === 'playing' && window.__ddg.sim.drops === 0"), 'Enter starts a new run')
    pg.context.close()
    pg = open_page(); pick(pg, 'route', 'story'); until(pg, "() => window.__ddg.sim.course === 'story'"); pg.click('#btn-play'); pg.evaluate(CALM); pg.keyboard.press('KeyE'); until(pg, CARRY)
    pg.evaluate("() => { const s = window.__ddg.sim; s.checkpointIndex = 7; s.restartFromCheckpoint(); s.time = 104.2 }"); until(pg, "() => window.__ddg.sim.time > 104.5 && window.__ddg.sim.carriers().length >= 2")
    pg.evaluate("() => { const s = window.__ddg.sim, dz = -219.5 - s.chair.translation().z; for (const x of [s.chair, ...s.players.map(p => p.body)]) { const t = x.translation(); x.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true) } }")
    pg.evaluate("() => { window.__peak = 0; setInterval(() => (window.__peak = Math.max(window.__peak, window.__ddg.renderer.effects.flats.count)), 16) }")
    pg.keyboard.down('KeyW'); pg.locator('#screen-win.visible').wait_for(timeout=120000); pg.keyboard.up('KeyW')
    check(pg.get_attribute('#win-stars', 'aria-label') == '3 of 3 stars' and pg.locator('#win-grid .tile').count() == 6, 'story win: stars and six numbers')
    check(0 < pg.evaluate('window.__peak') <= 80, f'confetti flies, inside its pool (peak {pg.evaluate("window.__peak")})'); shot(pg, 'win')
    until(pg, "() => performance.now() - window.__ddg.hud.shownAt > 720"); pg.click('#btn-continue'); until(pg, "() => window.__ddg.sim.course === 'endless' && window.__ddg.sim.phase === 'playing'")
    check(pg.evaluate("() => window.__ddg.sim.course === 'endless' && window.__ddg.sim.phase === 'playing'"), 'Continue to Endless goes straight into a run')
    fx = pg.evaluate("() => { const e = window.__ddg.renderer.effects; for (let i = 0; i < 300; i++) { e.impact(0, 1, 0, 1); e.confetti(0, 1, 0, 70) } return [e.blobs.count, e.flats.count] }")
    check(fx == [80, 80], f'a flood of effects stops at the cap {fx}')
    pg.context.close()

    print('# Lobby')
    ctx = browser.new_context(viewport={'width': 960, 'height': 560})
    # both games share one software-rendered process here: Low graphics keeps the host from stalling past the test network's 6 s timeout
    ctx.add_init_script(RETURNING.replace("tutorial: 'done'", "tutorial: 'done', settings: { quality: 'low' }"))
    A, B = ctx.new_page(), ctx.new_page()
    for x in (A, B): x.on('pageerror', lambda e: errors.append(str(e)))
    A.goto(URL + '?net=local'); A.wait_for_function('window.__ddg !== undefined', timeout=60000)
    A.click('#btn-online'); A.fill('#join-code', 'zzzz'); A.click('#btn-join')
    check(until(A, "() => document.getElementById('online-status').classList.contains('error') && /No room with that code/.test(document.getElementById('online-status').textContent)"), f'a wrong code is explained: “{A.inner_text("#online-status")}”')
    A.click('#btn-create'); A.locator('#screen-room.visible').wait_for(); code = A.inner_text('#room-code').strip().lower()
    rows = lambda g: g.evaluate("() => [...document.querySelectorAll('.slot')].map(s => s.className + '|' + s.dataset.shape + '|' + s.innerText.replace(/\\s+/g, ' '))")
    r = rows(A); check('you' in r[0] and 'host' in r[0] and 'Bot' in r[1] and 'empty' in r[3], f'alone: you are the host, a bot fills in {r}')
    check('host' in A.inner_text('#room-conn') and 'START WITH BOTS' in A.inner_text('#btn-start'), 'connection line and START WITH BOTS')
    B.goto(f'{URL}?net=local&room={code}'); B.wait_for_function('window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2', timeout=60000)
    check(until(A, "() => /A friend joined/.test(document.getElementById('room-status').textContent)") and A.is_disabled('#btn-start'), 'the host is told, and cannot start before everyone is ready')
    check(B.is_disabled('#room-route-story') and not B.is_visible('#btn-start') and B.is_visible('#btn-ready'), 'the guest sees the route but only the host can change it')
    pick(A, 'room-route', 'story'); pick(A, 'room-difficulty', 'hard')
    check(until(B, "() => document.getElementById('room-route-story').checked && document.getElementById('room-difficulty-hard').checked"), 'route and difficulty reach the guest')
    B.click('#btn-ready'); check(until(A, "() => !document.getElementById('btn-start').disabled && /Everyone is ready/.test(document.getElementById('room-status').textContent)"), 'ready → START'); drawn(A); shot(A, 'lobby_host'); shot(B, 'lobby_guest')
    A.click('#btn-room-leave')
    check(until(B, "() => window.__ddg.match.isHost() && /You’re the host/.test(document.getElementById('room-conn').textContent)"), 'the host leaves: the guest takes over the room and is told so')
    check(until(B, "() => /host/i.test(document.getElementById('toast').textContent)"), f'“{B.inner_text("#toast")}”')
    B.evaluate("() => window.__ddg.match.cb.onError('Lost connection to multiplayer server')")
    check('lost the connection' in B.inner_text('#room-conn') and 'bad' in B.get_attribute('#room-conn', 'class'), 'a lost connection is said plainly, not with a code')
    ctx.close()

    print('# Every screen on phone-sized viewports (simulated)')
    FIT = """(sels) => { const bad = []; for (const s of sels) { const e = document.querySelector(s), r = e.getBoundingClientRect(); if (r.width < 1) { bad.push(s + ' hidden'); continue }
        if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) bad.push(s + ' off screen');
        else { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!t || !(e.contains(t) || t.contains(e) || t.closest('label')?.contains(e))) bad.push(s + ' covered by ' + (t && (t.id || t.className))) }
        if (Math.min(r.width, r.height) < 43) bad.push(`${s} small ${Math.round(r.width)}x${Math.round(r.height)}`) }
        const c = document.querySelector('.screen.visible .card') || document.querySelector('.menu-col'); if (c.scrollWidth > c.clientWidth + 1) bad.push('scrolls sideways');
        for (const x of document.querySelectorAll('.screen.visible .seg span, .screen.visible .btn, .screen.visible .chip')) if (x.scrollWidth > x.clientWidth + 1 && x.clientWidth) bad.push('text cut: ' + x.textContent.trim());
        return bad }"""
    for w, h in [(320, 568), (360, 640), (360, 800), (375, 812), (390, 844), (412, 915), (430, 932), (568, 320), (667, 375), (800, 360), (812, 375), (844, 390), (915, 412), (932, 430), (768, 1024), (1024, 768)]:
        pg = open_page(URL + '?net=local', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, device_scale_factor=1)
        # buttons and text are what is checked here: a coarse 3D picture behind them saves minutes on machines without a graphics card
        pg.evaluate("() => { const r = window.__ddg.renderer; r.applySettings({ quality: 'low', still: false, shake: 0 }); r.renderer.setPixelRatio(0.1) }")
        bad = []
        def arrived(screen):
            if not (until(pg, AT(screen)) and until(pg, SETTLED)): bad.append(f'{screen} never arrived')
        see = lambda tag, sels: bad.extend(f'{tag}: {x}' for x in pg.evaluate(FIT, sels))
        until(pg, "() => window.__ddg.renderer.stage.active"); arrived('screen-title')
        see('title', ['#btn-play', '#btn-online', 'label:has(#route-endless)', 'label:has(#route-story)', '#btn-settings', '#btn-credits', '#team-chips .chip'])
        logo = pg.evaluate("() => { const l = document.querySelector('.menu-head .logo').getBoundingClientRect(), n = document.querySelector('.menu-nav').getBoundingClientRect(); return l.width > 60 && l.top >= 0 && l.left >= -2 && l.right <= innerWidth + 2 && (l.top >= n.bottom - 12 || l.right <= n.left) }")
        if not logo: bad.append('title: logo clipped or under the buttons')
        for n, sels in (('settings', ['#btn-settings-back']), ('controls', ['#btn-controls-back']), ('achievements', ['#btn-ach-back']), ('credits', ['#btn-credits-back'])):
            pg.tap(f'#btn-{n}'); arrived(f'screen-{n}'); see(n, sels)
            if n == 'settings':
                small = pg.evaluate("() => [...document.querySelectorAll('#screen-settings .row')].filter(r => r.getBoundingClientRect().height < 43).length")
                if small: bad.append(f'settings: {small} rows under 44 px')
            pg.tap(sels[0]); arrived('screen-title')
        pg.tap('#btn-online'); arrived('screen-online'); see('online', ['#btn-create', '#btn-join', '#join-code'])
        pg.tap('#btn-create'); arrived('screen-room'); see('room', ['#btn-start', '#btn-copy', '#btn-room-leave'])
        if (w, h) in ((390, 844), (844, 390)): shot(pg, f'phone_{w}x{h}_room')
        pg.tap('#btn-room-leave'); arrived('screen-title')
        pg.tap('#btn-play'); arrived(None)
        pg.evaluate("() => { window.__ddg.sim.step = () => {}; document.getElementById('t-pause').dispatchEvent(new TouchEvent('touchstart', { cancelable: true, bubbles: true })) }"); arrived('screen-pause')
        see('pause', ['#btn-resume', '#btn-pause-settings']); pg.tap('#btn-resume'); arrived(None)
        pg.evaluate("""() => { const d = window.__ddg, s = d.sim; d.hud.bestAtStart = 80; s.runOver = true; s.distance = 12345; s.time = 3599; s.drops = 3; s.lastDrop = { cause: 'lostGrip', playerId: 1, missedCatch: true, tilt: 30 };
            s.events.emit('caught', { timeLeft: 0.1, lastSecond: true }); s.events.emit('runOver', s.runStats()); s.events.emit('failed', { message: 'RUN OVER', drop: s.lastDrop }) }"""); arrived('screen-fail')
        see('run over', ['#btn-retry', '#btn-fail-menu'])
        pg.evaluate("() => window.__ddg.sim.events.emit('won', { ...window.__ddg.sim.runStats(), course: 'story', stars: 3, cookiesTotal: 16 })"); arrived('screen-win')
        see('win', ['#btn-continue', '#btn-replay', '#btn-menu-win'])
        check(not bad, f'{w}×{h}: all eleven screens fit, main buttons in reach and at least 44 px' + (f' — {bad}' if bad else ''))
        pg.context.close()

    print('# The other builds')
    for build in ('dist-poki', 'dist-single'):
        if not os.path.exists(os.path.join(REPO, build, 'index.html')):
            check(False, f'{build} is missing: run its build first'); continue
        # offline Poki SDK, like the other suites: the live script must not decide a test
        g = open_page(URL.replace('/dist/', f'/{build}/'), wait=False, before=lambda g: g.route('https://game-cdn.poki.com/**', lambda r: r.abort()))
        g.wait_for_function("document.body.classList.contains('menu') && document.getElementById('screen-title').classList.contains('visible')", timeout=60000); until(g, SETTLED)
        g.click('#btn-settings'); g.focus('#vol-music'); g.keyboard.press('ArrowLeft'); pick(g, 'quality', 'low'); eventually(g, lambda: (g.evaluate(SAVED) or {}).get('settings', {}).get('quality') == 'low', 20)
        s = g.evaluate(SAVED); g.click('#btn-settings-back')
        font = g.evaluate("() => document.fonts.ready.then(() => [...document.fonts].some(f => f.family.includes('Fredoka') && f.status === 'loaded'))")
        check(s['settings']['quality'] == 'low' and s['volumes']['music'] < 0.6 and font, f'{build}: menu, settings and typeface work')
        g.click('#btn-play'); g.locator('#screen-title').wait_for(state='hidden', timeout=60000); drawn(g); check(g.is_hidden('#screen-title') and g.is_visible('#top-center'), f'{build}: the game starts'); g.context.close()
    browser.close()

httpd.shutdown()
print('console errors:', errors)
check(not errors, 'no console errors')
print('PRESENTATION E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
