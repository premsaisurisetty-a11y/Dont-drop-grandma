"""
Endless mode in a real browser.
Usage:  npm run build && python3 tests/e2e/endless.py [--shots DIR]
Checks: route picker switches to Endless, chunks stream (and unload) while carrying, hazards and
cookies follow the chunks, 3 drops end the run, NEW RUN gives a fresh map, switching back to the story works.
"""
import http.server, socketserver, threading, functools, sys, os, time
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick  # not a first-time player: no tutorial (tests/e2e/firsttime.py covers it)

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'dist')
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
PORT = 4183

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=os.path.abspath(ROOT)))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

errors, ok = [], True
def check(cond, msg):
    global ok
    if not cond:
        ok = False
        print('FAIL:', msg)
def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name + '.png'))
STATE = """() => { const d = window.__ddg, s = d.sim, r = d.renderer;
  return { course: s.course, seed: s.seed, phase: s.phase, dist: Math.floor(s.distance), drops: s.drops, runOver: s.runOver,
           chunks: [...s.chunks.keys()], chunkMeshes: r.chunkGroups.size, movers: s.movers.length, moverMeshes: r.movers.size,
           cookies: s.cookies.length, cookieMeshes: r.cookies.size, endlessClass: document.body.classList.contains('endless'),
           hud: document.getElementById('distance').textContent, lives: document.getElementById('lives').getAttribute('aria-label') } }"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    ctx = browser.new_context(viewport={'width': 1280, 'height': 720})
    ctx.add_init_script(RETURNING)
    page = ctx.new_page()
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.on('pageerror', lambda e: errors.append(str(e)))

    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    pick(page, 'route', 'endless')
    page.wait_for_timeout(500)
    shot(page, 'e01_title_endless')
    s = page.evaluate(STATE); print('picked endless:', s)
    check(s['course'] == 'endless' and s['endlessClass'], 'route picker switches to endless')
    check(s['chunkMeshes'] == len(s['chunks']), 'chunk meshes built')

    # ── autopilot run (the picked route is remembered) ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html?autopilot')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.click('#btn-play')
    t0 = time.time(); taken = set(); maxChunks = 0; mismatch = 0
    for name, at in [('e02_start', 3), ('e03_running', 15), ('e04_further', 30), ('e05_far', 45)]:
        while time.time() - t0 < 200:
            s = page.evaluate(STATE)
            maxChunks = max(maxChunks, len(s['chunks']))
            if s['moverMeshes'] != s['movers'] or s['cookieMeshes'] != s['cookies'] or s['chunkMeshes'] != len(s['chunks']): mismatch += 1
            if s['phase'] == 'failed': page.keyboard.press('KeyR')
            if page.evaluate('window.__ddg.sim.time') >= at: break
            page.wait_for_timeout(400)
        shot(page, name); taken.add(name)
    s = page.evaluate(STATE); print('autopilot:', s, 'wall', round(time.time() - t0), 's')
    check(s['dist'] > 60, 'carried a fair distance')
    check(maxChunks <= 5, 'only a few chunks loaded at once')
    check(min(s['chunks']) > 0, 'old chunks unloaded')
    check(mismatch <= 2, f'meshes follow streamed content (mismatched samples: {mismatch})')
    check(s['hud'].endswith(' m') and s['lives'].endswith('lives left'), 'distance + lives in the HUD')

    # ── three drops → run over → new run ──
    page.goto(f'http://127.0.0.1:{PORT}/index.html')
    page.wait_for_function('window.__ddg !== undefined', timeout=30000)
    page.click('#btn-play')
    page.keyboard.press('KeyE')
    seed0 = page.evaluate('window.__ddg.sim.seed')
    for i in range(3):
        page.wait_for_function('window.__ddg.sim.carriers().length === 2 && window.__ddg.sim.chair.translation().y > 0.85', timeout=20000)
        page.evaluate("() => window.__ddg.sim.chair.applyTorqueImpulse({x:0,y:0,z:900}, true)")
        page.wait_for_function("document.getElementById('screen-fail').classList.contains('visible')", timeout=20000)
        if i == 0: shot(page, 'e06_one_drop')
        if i < 2: page.keyboard.press('KeyR')
    s = page.evaluate(STATE)
    retry = page.inner_text('#btn-retry'); stats = page.inner_text('#fail-stats'); msg = page.inner_text('#fail-msg')
    print('run over:', msg, '|', stats, '|', retry)
    shot(page, 'e07_run_over')
    check(s['runOver'] and 'RUN OVER' in msg and 'NEW RUN' in retry, 'run-over screen')
    page.keyboard.press('KeyR'); page.wait_for_timeout(800)
    s = page.evaluate(STATE); print('new run:', s)
    check(s['phase'] == 'playing' and s['drops'] == 0 and s['seed'] != seed0, 'new run has a fresh map')

    # ── back to the story route ──
    page.keyboard.press('Escape'); page.wait_for_timeout(300)
    page.click('#btn-pause-menu'); page.wait_for_timeout(500)
    pick(page, 'route', 'story'); page.wait_for_timeout(500)
    s = page.evaluate(STATE); print('story again:', s)
    check(s['course'] == 'story' and not s['endlessClass'] and s['chunkMeshes'] == 0, 'switch back to Road to Bingo')
    shot(page, 'e08_story_again')
    browser.close()

httpd.shutdown()
print('console errors:', errors)
check(not errors, 'console errors')
print('ENDLESS E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
