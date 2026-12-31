"""
Browser checks for things going wrong, and for fingers.
Usage:  npm run build && npm run build:poki && python3 tests/e2e/robust.py [--shots DIR]
Covers: several fingers at once, a lost touch, turning the phone round mid-run, no page scrolling or zooming, leaving
the page and coming back (simulated phone, real touch events from the browser); Auto graphics settling on a slow machine
and a chosen level staying; losing the graphics and getting them back; a browser without 3D; the physics file
missing, damaged or both gone; saves blocked; and that a solo game talks to nobody but its own server.
Phones here are SIMULATED: docs/DEVICE_TESTING.md has the list for real ones.
"""
import functools, http.server, json, os, socketserver, sys, threading, time
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.wasm': 'application/wasm'}
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
for folder, port in (('dist', 4371), ('dist-poki', 4372)):
    h = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=os.path.join(HERE, '..', '..', folder)))
    threading.Thread(target=h.serve_forever, daemon=True).start()
URL, POKI = 'http://127.0.0.1:4371/index.html', 'http://127.0.0.1:4372/index.html'

errors, ok = [], True
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg, flush=True)
    if not cond: ok = False
def until(page, js, timeout_s=20, every_ms=100):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        page.wait_for_timeout(every_ms)
    return False
def shot(page, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); page.screenshot(path=os.path.join(SHOTS, name + '.png'))
READY = "() => window.__ddg && document.getElementById('screen-title').classList.contains('visible')"
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']
CHROME = dict(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), headless=True)

with sync_playwright() as p:
    browser = p.chromium.launch(args=ARGS, **CHROME)
    def open_page(url=URL, before=None, returning=True, **ctx):
        c = browser.new_context(**({'viewport': {'width': 800, 'height': 450}} | ctx))
        if returning: c.add_init_script(RETURNING)
        g = c.new_page(); g.on('pageerror', lambda e: errors.append(str(e)))
        if before: before(g)
        g.goto(url)
        return g

    print('# Fingers (simulated phone)')
    pg = open_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    check(until(pg, READY, 60), 'the menu comes up on a phone')
    pg.tap('#btn-play'); until(pg, "() => window.__ddg.sim.phase === 'playing'")
    cdp = pg.context.new_cdp_session(pg)
    mid = lambda sel: pg.evaluate("(s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }", sel)
    down = {}
    def touch(kind, **points): # each finger has a name; "End" is sent with the fingers that are lifted, the others with all that are down
        lifted = {k: down.pop(k) for k in points if k in down} if kind == 'End' else {}
        if kind != 'End': down.update(points)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touch' + kind, 'touchPoints': [{'x': x, 'y': y, 'id': ord(k[0])} for k, (x, y) in (lifted or down).items()]})
    T = "() => { const t = window.__ddg.touch; return { f: +t.moveF.toFixed(2), r: +t.moveR.toFixed(2), sprint: t.sprint, steady: t.stabilise, yaw: window.__ddg.renderer.camYaw } }"
    touch('Start', grab=mid('#t-grab')); pg.wait_for_timeout(60); touch('End', grab=0)
    check(until(pg, "() => window.__ddg.sim.human.handle !== null", 20), 'a tap on GRAB takes hold')
    touch('Start', stick=(90, 640)); touch('Move', stick=(90, 580)); pg.wait_for_timeout(60)
    touch('Start', run=mid('#t-run')); touch('End', run=0); touch('Start', qsteady=mid('#t-steady'))
    yaw = pg.evaluate(T)['yaw']; touch('Start', view=(250, 300)); touch('Move', view=(200, 300)); until(pg, f"() => Math.abs(window.__ddg.renderer.camYaw - {yaw}) > 0.05", 10); s = pg.evaluate(T)
    check(s['f'] == 1 and s['sprint'] and s['steady'] and abs(s['yaw'] - yaw) > 0.05, f'walk, run, steady and look round, all at the same time {s}')
    touch('End', view=0); touch('End', qsteady=0)
    check(until(pg, "() => !window.__ddg.touch.stabilise", 5) and pg.evaluate(T)['f'] == 1, f'lifting some fingers leaves the others alone {pg.evaluate(T)}')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchCancel', 'touchPoints': []}); down.clear(); pg.wait_for_timeout(60); s = pg.evaluate(T)
    check(s['f'] == 0 and not s['sprint'], f'a touch the phone takes away lets go of the stick {s}')
    pg.evaluate("() => { window.__let = []; window.__ddg.sim.events.on('release', (e) => window.__let.push(e)); const b = document.getElementById('t-grab'); for (const k of ['touchstart', 'touchend']) b.addEventListener(k, (e) => window.__let.push(k + ' ' + Math.round(e.timeStamp) + ' seen ' + Math.round(performance.now()))) }")
    # Chrome moves this finger by itself, so a slow page can't keep it down longer: 60 ms are 60 ms. (Sent as two messages, "down" waits for the
    # page before "up" is sent, and on a slow machine a tap became a long press: 287 ms on GitHub. Letting go after 280 ms was right.)
    def finger(ms):
        pg.evaluate('() => { window.__let.length = 0 }'); x, y = mid('#t-grab')
        cdp.send('Input.synthesizeTapGesture', {'x': x, 'y': y, 'duration': ms, 'gestureSourceType': 'touch'})
        until(pg, "() => window.__let.some(x => /^touchend/.test(x))", 10); pg.wait_for_timeout(600)
        pg.evaluate("() => new Promise(done => { let n = 4; const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f() })"); seen = pg.evaluate('() => window.__let')
        at = {x.split()[0]: int(x.split()[1]) for x in seen if isinstance(x, str)}
        return at.get('touchend', 9999) - at.get('touchstart', 0), any(isinstance(x, dict) and x['reason'] == 'manual' and x['playerId'] == 0 for x in seen), seen
    HOLDS = "() => window.__ddg.sim.human.handle !== null && window.__ddg.touch.carrying"
    until(pg, HOLDS, 20); lasted, dropped, seen = finger(1500); check(lasted > 1400 and dropped, f'holding LET GO ({lasted} ms) lets go {seen}')
    until(pg, "() => window.__ddg.sim.human.regrabLock <= 0 && !window.__ddg.touch.carrying", 10); finger(60); check(until(pg, HOLDS, 20), 'and a tap on GRAB takes hold again')
    lasted, dropped, seen = finger(60); check(lasted < 150 and not dropped and pg.evaluate(HOLDS), f'a stray tap on LET GO ({lasted} ms) does not drop her {seen}')
    lasted, dropped, seen = finger(200); check(150 < lasted < 250 and not dropped and pg.evaluate(HOLDS), f'nor does a slow tap ({lasted} ms, letting go takes 280) {seen}')
    before = pg.evaluate("() => { window.__j = 0; const s = window.__ddg.sim, h = s.human, st = s.step.bind(s); s.step = (i) => { const t = h.jumpTimer; const r = st(i); if (h.jumpTimer > t) window.__j++; return r } }")
    until(pg, "() => window.__ddg.sim.human.onGround && window.__ddg.sim.human.jumpTimer <= 0"); touch('Start', jump=mid('#t-jump')); touch('End', jump=0)
    check(until(pg, "() => window.__j === 1", 10), 'a quick tap on JUMP is one jump')
    # nothing the thumbs do may scroll, bounce or zoom the page
    touch('Start', a=(200, 700)); [touch('Move', a=(200, 700 - i * 40)) for i in range(1, 12)]; touch('End', a=0)
    touch('Start', a=(150, 400), b=(250, 400)); touch('Move', a=(60, 400), b=(340, 400)); touch('End', a=0, b=0)
    for _ in range(2): touch('Start', a=(200, 250)); touch('End', a=0)
    v = pg.evaluate("() => [visualViewport.scale, scrollX, scrollY, document.scrollingElement.scrollTop]"); check(v == [1, 0, 0, 0], f'swiping, pinching and double-tapping do not move or zoom the page {v}')
    # turn the phone round while walking
    touch('Start', stick=(90, 640)); touch('Move', stick=(90, 580)); pg.set_viewport_size({'width': 844, 'height': 390}); pg.wait_for_timeout(700)
    fit = pg.evaluate("""() => { const c = document.getElementById('game'), r = window.__ddg.renderer, bad = []; if (Math.abs(r.camera.aspect - innerWidth / innerHeight) > 0.01) bad.push('camera'); if (Math.abs(c.width - innerWidth * r.renderer.getPixelRatio()) > 3) bad.push('canvas');
      for (const s of ['#t-jump', '#t-grab', '#t-steady', '#t-run', '#t-pause', '#top-center']) { const b = document.querySelector(s).getBoundingClientRect(); if (b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight) bad.push(s); if (s[1] === 't' && s !== '#top-center' && Math.min(b.width, b.height) < 44) bad.push(s + ' small') } return bad }""")
    check(fit == [], f'turning the phone mid-run: picture and buttons fit the new shape {fit}'); shot(pg, 'r01_turned')
    touch('End', stick=0); check(pg.evaluate(T)['f'] == 0, 'and the stick lets go when the thumb does'); pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(300)
    touch('Start', stick=(90, 640)); touch('Move', stick=(90, 580)); pg.wait_for_timeout(50)
    HIDE = "(h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')) }"
    pg.evaluate(HIDE, True); pg.wait_for_timeout(200); s = pg.evaluate("() => [window.__ddg.sim.phase, window.__ddg.touch.moveF]"); check(s == ['paused', 0], f'switching to another app pauses and lets go of everything {s}')
    pg.evaluate(HIDE, False); down.clear(); pg.wait_for_timeout(300); check(pg.is_visible('#screen-pause') and pg.evaluate("() => window.__ddg.sim.phase") == 'paused', 'coming back: still paused, waiting for you'); shot(pg, 'r02_back')
    pg.context.close()

    print('# Graphics levels in play')
    pg = open_page(viewport={'width': 1280, 'height': 720}); until(pg, READY, 60); pg.click('#btn-play'); until(pg, "() => window.__ddg.sim.phase === 'playing'")
    pg.evaluate("() => { window.__steps = [window.__ddg.autoQuality.step]; setInterval(() => { const s = window.__ddg.autoQuality.step; if (window.__steps.at(-1) !== s) window.__steps.push(s) }, 100) }")
    L = "() => { const r = window.__ddg.renderer; return [r.renderer.getPixelRatio(), r.sun.castShadow, r.sun.shadow.mapSize.x, r.detail] }"
    # drive the clock's opinion of this machine instead of depending on how fast it really is
    pg.evaluate("() => { const a = window.__ddg.autoQuality, real = a.frame.bind(a); window.__fps = 18; a.frame = () => real(1 / window.__fps) }")
    check(until(pg, "() => window.__ddg.autoQuality.step === 4", 120), 'Auto comes down on a device that is far too slow'); check(pg.evaluate(L) == [0.75, False, 512, 40], f'and ends at exactly Low {pg.evaluate(L)}')
    check(pg.evaluate("() => JSON.parse(localStorage.getItem('ddg.progress.v1')).settings.autoStep") == 4, 'it is remembered for the next visit')
    steps = pg.evaluate('() => window.__steps'); check(steps == sorted(steps), f'one way down, no going back and forth {steps}')
    seen = pg.evaluate("() => { const s = window.__ddg.sim; return [s.movers.length, s.level.boxes.length, s.chunks.size] }"); check(all(x > 0 for x in seen[2:]), 'the course is all still there')
    pg.evaluate("() => { document.getElementById('quality-high').click() }"); before = pg.evaluate(L); pg.wait_for_timeout(5000)
    check(before[1:3] == [True, 2048] and pg.evaluate(L) == before, f'a level the player chose stays, however slow it is {before}'); pg.context.close()

    print('# Losing the graphics')
    pg = open_page(); until(pg, READY, 60); pg.click('#btn-play'); until(pg, "() => window.__ddg.sim.phase === 'playing'")
    pg.evaluate("() => { window.__lose = window.__ddg.renderer.renderer.getContext().getExtension('WEBGL_lose_context'); window.__lose.loseContext() }")
    check(until(pg, "() => window.__ddg.sim.phase === 'paused' && getComputedStyle(document.getElementById('picture-lost')).display === 'block'", 10), 'the game waits and says what happened'); shot(pg, 'r03_picture_lost')
    tick = pg.evaluate('() => window.__ddg.sim.tick'); pg.wait_for_timeout(700); check(pg.evaluate('() => window.__ddg.sim.tick') == tick, 'nothing goes on behind the player’s back')
    pg.evaluate('() => window.__lose.restoreContext()'); check(until(pg, "() => !document.body.classList.contains('no-picture')", 10), 'the message goes when the graphics are back')
    pg.click('#btn-resume'); check(until(pg, """() => { const r = window.__ddg.renderer; r.render(1, 0); const g = r.renderer.getContext(), w = g.drawingBufferWidth, b = new Uint8Array(4 * w); g.readPixels(0, g.drawingBufferHeight >> 1, w, 1, g.RGBA, g.UNSIGNED_BYTE, b); return window.__ddg.sim.phase === 'playing' && new Set(b).size > 30 }""", 20), 'and the run goes on with a full picture'); shot(pg, 'r04_picture_back'); pg.context.close()

    print('# Downloads that go wrong')
    pg = open_page(before=lambda g: g.route('**/physics-gz-*.bin', lambda r: r.abort())); check(until(pg, READY, 60), 'small physics file missing: the plain one is used'); pg.context.close()
    pg = open_page(before=lambda g: g.route('**/physics-gz-*.bin', lambda r: r.fulfill(body=b'not a zip file', status=200))); check(until(pg, READY, 60), 'small physics file damaged: the plain one is used'); pg.context.close()
    pg = open_page(before=lambda g: g.route('**/physics-*', lambda r: r.abort())); check(until(pg, "() => /internet connection/.test(document.getElementById('load-text')?.textContent)", 30), 'both gone: a sentence a player can act on: “%s”' % pg.inner_text('#load-text')); shot(pg, 'r05_download'); pg.context.close()
    pg = open_page(before=lambda g: g.route('**/*.glb', lambda r: r.abort())); check(until(pg, READY, 60), 'every model missing: the built-in ones play'); pg.click('#btn-play'); check(until(pg, "() => window.__ddg.sim.phase === 'playing'"), 'and the game starts'); pg.context.close()
    pg = open_page(returning=False, before=lambda g: g.add_init_script("Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError') } })")); check(until(pg, READY, 60), 'saving blocked (private windows, some frames): the game still works'); pg.context.close()

    print('# Who it talks to')
    asked = []
    pg = open_page(before=lambda g: g.on('request', lambda r: asked.append(r.url))); until(pg, READY, 60); pg.click('#btn-play'); until(pg, "() => window.__ddg.sim.phase === 'playing'"); pg.wait_for_timeout(1500)
    outside = sorted({u for u in asked if not u.startswith(('http://127.0.0.1:4371/', 'data:', 'blob:'))}); check(outside == [], f'a solo game asks only its own server {outside}'); pg.context.close()
    asked.clear()
    def poki(g): g.on('request', lambda r: asked.append(r.url)); g.route('https://game-cdn.poki.com/**', lambda r: r.abort())
    pg = open_page(POKI, before=poki); pg.wait_for_selector('#btn-play', state='visible', timeout=60000); pg.click('#btn-play'); pg.wait_for_timeout(1500)
    outside = sorted({u.split('/')[2] for u in asked if not u.startswith(('http://127.0.0.1:4372/', 'data:', 'blob:'))}); check(outside == ['game-cdn.poki.com'], f'the Poki build adds only Poki’s own script {outside}')
    check(pg.evaluate("() => window.__ddg === undefined"), 'and has no test hooks'); pg.keyboard.press('F3'); pg.wait_for_timeout(300); check(pg.evaluate("() => ![...document.querySelectorAll('body *')].some(e => /bodies/.test(e.textContent) && /FPS/.test(e.textContent) && e.offsetWidth)"), 'nor the F3 panel'); pg.context.close(); browser.close()

    print('# A browser without 3D')
    browser = p.chromium.launch(args=['--disable-gpu', '--disable-software-rasterizer', '--disable-3d-apis'], **CHROME); pg = open_page()
    check(until(pg, "() => /can’t draw 3D/.test(document.getElementById('load-text')?.textContent)", 20), 'is told what to do: “%s”' % pg.inner_text('#load-text')); shot(pg, 'r06_no_3d'); browser.close()

check(not errors, f'no page errors {errors[:3]}')
print('ROBUST E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
