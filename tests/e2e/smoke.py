"""
Browser smoke test (Playwright + Chrome, software WebGL).
Usage:  npm run build && python3 tests/e2e/smoke.py [--shots DIR]
Checks: page boots with no console errors; keyboard play works (grab + carry);
the autopilot finishes the level in a real browser; screenshots for review.
"""
import http.server, socketserver, threading, functools, sys, os, time
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'dist')
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
PORT = 4179

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.wasm': 'application/wasm'}

handler = functools.partial(Quiet, directory=os.path.abspath(ROOT))
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), handler)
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
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.on('pageerror', lambda e: errors.append(str(e)))

    # ── 1. boot + keyboard play ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.wait_for_timeout(800)
    shot(page, '01_title')
    page.click('#btn-play')
    page.wait_for_timeout(600)
    shot(page, '02_start')
    page.keyboard.press('KeyE')
    page.wait_for_timeout(1500)
    s = state(page); print('after grab:', s)
    if s['carriers'] != 2 or s['y'] < 0.8: ok = False; print('FAIL: grab/lift')
    z0 = s['z']
    page.keyboard.down('KeyW'); page.wait_for_timeout(1800); shot(page, '03_carrying'); page.wait_for_timeout(700); page.keyboard.up('KeyW')
    s = state(page); print('after W:', s)
    if z0 - s['z'] < 2: ok = False; print('FAIL: carry forward')
    # solo jump → tilt
    page.keyboard.press('Space'); page.wait_for_timeout(250); shot(page, '04_solo_jump')
    page.wait_for_timeout(1200)
    # restart key
    page.keyboard.press('KeyR'); page.wait_for_timeout(500)
    s = state(page); print('after R:', s)
    if s['phase'] != 'playing' or s['fallen']: ok = False; print('FAIL: restart')

    # ── 2. autopilot run in the real browser ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html?autopilot')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.click('#btn-play')
    t0 = time.time(); shots = {6: '05_slalom', 14: '06_truck', 22: '07_hurdle'}
    won = False
    while time.time() - t0 < 150:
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
    page.wait_for_timeout(1500)
    shot(page, '08_victory')
    if not won: ok = False; print('FAIL: autopilot did not win')

    # ── 3. forced drop → failure screen ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.click('#btn-play')
    page.keyboard.press('KeyE'); page.wait_for_timeout(1500)
    page.evaluate("() => { const s = window.__ddg.sim; s.chair.applyTorqueImpulse({x:0,y:0,z:260}, true); }")
    page.wait_for_timeout(700); shot(page, '09_falling')
    page.wait_for_timeout(2200)
    s = state(page); print('forced drop:', s)
    vis = page.evaluate("() => document.getElementById('screen-fail').classList.contains('visible')")
    shot(page, '10_fail')
    if not (s['phase'] == 'failed' and vis): ok = False; print('FAIL: failure flow')
    page.keyboard.press('KeyR'); page.wait_for_timeout(500)
    s = state(page); print('retry:', s)
    if s['phase'] != 'playing' or s['carriers'] != 2: ok = False; print('FAIL: retry from checkpoint')

    fps = page.evaluate("""() => new Promise(r => { let n = 0; const t0 = performance.now();
        const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / ((performance.now() - t0) / 1000)); };
        requestAnimationFrame(f); })""")
    print(f'fps (software GL, no GPU): {fps:.1f}')
    browser.close()

httpd.shutdown()
print('console errors:', errors)
if errors: ok = False
print('E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
