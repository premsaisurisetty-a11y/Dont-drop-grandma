"""
Browser smoke test (Playwright + Chrome, software WebGL).
Usage:  npm run build && python3 tests/e2e/smoke.py [--shots DIR]
Checks: page boots with no console errors; keyboard play works (grab + carry);
the autopilot finishes the level in a real browser; screenshots for review.
"""
import http.server, socketserver, threading, functools, sys, os, time
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick  # not a first-time player: no tutorial (tests/e2e/firsttime.py covers it)
from states import drawn, until

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'dist')
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
PORT = 4179

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.wasm': 'application/wasm'}

handler = functools.partial(Quiet, directory=os.path.abspath(ROOT))
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), handler)
threading.Thread(target=httpd.serve_forever, daemon=True).start()

errors = []
def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name + '.png'))

def state(page):
    return page.evaluate("""() => { const s = window.__ddg.sim; const c = s.chair.translation();
      return { phase: s.phase, z: c.z, y: c.y, tilt: s.tiltDeg, carriers: s.carriers().length, fallen: s.grandma.fallen,
               time: s.time, drops: s.drops, cp: s.checkpointIndex, line: s.grandma.line, mood: s.grandma.mood } }""")

ok = True
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    page = browser.new_page(viewport={'width': 1280, 'height': 720})
    page.add_init_script(RETURNING)
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.on('pageerror', lambda e: errors.append(str(e)))

    # ── 1. boot + keyboard play ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    pick(page, 'route', 'story')  # Endless is the default; this test covers the story route
    drawn(page)
    shot(page, '01_title')
    page.click('#btn-play')
    page.locator('#prompt.visible[data-lesson="grab"]').wait_for()
    shot(page, '02_start')
    page.keyboard.press('KeyE')
    page.wait_for_function('window.__ddg.sim.carriers().length === 2 && window.__ddg.sim.chair.translation().y > 0.85')
    s = state(page); print('after grab:', s)
    if s['carriers'] != 2 or s['y'] < 0.8: ok = False; print('FAIL: grab/lift')
    z0 = s['z']
    page.keyboard.down('KeyW')
    page.wait_for_function('window.__ddg.sim.chair.translation().z < -2.6', timeout=20000)
    page.keyboard.up('KeyW')
    shot(page, '03_carrying')
    s = state(page); print('after W:', s)
    if z0 - s['z'] < 2: ok = False; print('FAIL: carry forward')
    page.keyboard.down('KeyQ')
    page.wait_for_function('window.__ddg.sim.human.input.stabilise && window.__ddg.sim.players[1].input.stabilise', timeout=10000)
    page.keyboard.up('KeyQ')
    print('keyboard grab, carry and steady passed (the bot steadies too)')
    # solo jump → tilt
    page.keyboard.press('Space'); page.wait_for_timeout(250); shot(page, '04_solo_jump')
    page.wait_for_timeout(1200)
    # restart key
    page.evaluate("() => { window.__restarts = 0; window.__ddg.sim.events.on('restart', () => window.__restarts++) }")
    page.keyboard.press('KeyR'); again = until(page, '() => window.__restarts === 1'); drawn(page)
    s = state(page); print('after R:', s)
    if not again or s['phase'] != 'playing' or s['fallen'] or abs(s['z']) > 1: ok = False; print('FAIL: restart')

    # ── 2. autopilot run in the real browser ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html?autopilot')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.click('#btn-play')
    t0 = time.time(); shots = {7: '05_slalom', 15.5: '06_truck', 19.5: '07_doors', 21.5: '08_milk', 24.5: '09_lamp', 28.5: '10_balls', 30.6: '11_hurdle'}
    won = False
    while time.time() - t0 < 900:  # she needs about 75 s of game time; a machine that draws little takes several times that
        page.wait_for_timeout(500)
        s = state(page)
        for k in list(shots):
            if s['time'] >= k:
                shot(page, shots.pop(k))
        if s['phase'] == 'failed':
            page.keyboard.press('KeyR')
        if s['phase'] == 'won':
            won = True; break
    print('autopilot final:', s, 'wall', round(time.time() - t0, 1), 's')
    drawn(page)
    shot(page, '12_victory')
    if not won: ok = False; print('FAIL: autopilot did not win')

    # ── 3. forced drop → failure screen ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.click('#btn-play')
    page.keyboard.press('KeyE')
    page.wait_for_function('window.__ddg.sim.carriers().length === 2 && window.__ddg.sim.chair.translation().y > 0.85', timeout=20000)
    page.evaluate("() => { const s = window.__ddg.sim; s.chair.applyTorqueImpulse({x:0,y:0,z:700}, true); }")
    drawn(page); shot(page, '13_falling')
    page.locator('#screen-fail.visible').wait_for(timeout=60000)
    s = state(page); print('forced drop:', s)
    vis = page.evaluate("() => document.getElementById('screen-fail').classList.contains('visible')")
    shot(page, '14_fail')
    if not (s['phase'] == 'failed' and vis): ok = False; print('FAIL: failure flow')
    page.keyboard.press('KeyR'); until(page, "() => window.__ddg.sim.phase === 'playing'"); drawn(page)
    s = state(page); print('retry:', s)
    if s['phase'] != 'playing' or s['carriers'] != 2: ok = False; print('FAIL: retry from checkpoint')

    # ── 4. team size from the title screen ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.click('#team-chips .chip[data-ai="3"]')
    page.click('#btn-play'); page.keyboard.press('KeyE')
    page.wait_for_function('window.__ddg.sim.carriers().length === 4')
    s = state(page); print('squad:', s)
    shot(page, '15_squad')
    if s['carriers'] != 4: ok = False; print('FAIL: squad of four')
    page.click('#team-chips .chip[data-ai="1"]') if False else None

    fps = page.evaluate("""() => new Promise(r => { let n = 0; const t0 = performance.now();
        const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); };
        requestAnimationFrame(f); })""")
    print(f'fps (software GL, no GPU): {fps:.1f}')
    # ── debug overlay (F3) ──
    page.keyboard.press('F3')
    until(page, "() => /FPS[^]*bodies/.test(document.getElementById('debug-overlay').textContent)", 30)
    dbg = page.evaluate("() => { const e = document.getElementById('debug-overlay'); return { shown: getComputedStyle(e).display !== 'none', text: e.textContent } }")
    print('debug overlay:', dbg)
    if not dbg['shown'] or 'FPS' not in dbg['text'] or 'bodies' not in dbg['text']: ok = False; print('FAIL: F3 debug overlay')
    page.keyboard.press('F3')
    # ── 5. phone: touch controls ──
    ctx = browser.new_context(viewport={'width': 844, 'height': 390}, is_mobile=True, has_touch=True, device_scale_factor=2)
    ctx.add_init_script(RETURNING)
    ph = ctx.new_page()
    ph.on('pageerror', lambda e: errors.append(str(e)))
    ph.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    ph.goto(f'http://127.0.0.1:{PORT}/index.html')
    ph.wait_for_function('window.__ddg !== undefined', timeout=30000)
    pick(ph, 'route', 'story')  # the touch lessons below are the story route's living room
    drawn(ph)
    ph.evaluate("() => window.__ddg.sim.setAiCount(1)")
    ph.tap('#btn-play')
    ph.get_by_text('Tap GRAB at a glowing handle', exact=True).wait_for()
    ph.tap('#t-grab')
    ph.wait_for_function('window.__ddg.sim.carriers().length === 2')
    s = state(ph); print('touch grab:', s)
    vis = ph.evaluate("() => document.getElementById('touch').classList.contains('visible')")
    shot(ph, '16_phone')
    if not vis or s['carriers'] != 2: ok = False; print('FAIL: touch controls')
    cdp = ctx.new_cdp_session(ph)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': 100, 'y': 270}]})
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': 100, 'y': 205}]})
    ph.wait_for_function('window.__ddg.sim.chair.translation().z < -2', timeout=20000)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    steady = ph.locator('#t-steady').bounding_box()
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [
        {'x': steady['x'] + steady['width'] / 2, 'y': steady['y'] + steady['height'] / 2},
    ]})
    ph.wait_for_function('window.__ddg.sim.human.input.stabilise', timeout=10000)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    print('touch grab, joystick and STEADY passed')
    ctx.close()
    # ── crash toast (separate page: this error is deliberate) ──
    ep = browser.new_page()
    ep.add_init_script(RETURNING)
    ep.goto(f'http://127.0.0.1:{PORT}/index.html')
    ep.wait_for_function('window.__ddg !== undefined', timeout=30000)
    ep.evaluate("() => setTimeout(() => { throw new Error('deliberate test error') }, 0)")
    ep.locator('#error-toast button').wait_for(timeout=60000)
    print('crash toast shown')
    ep.close()
    browser.close()

httpd.shutdown()
print('console errors:', errors)
if errors: ok = False
print('E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
