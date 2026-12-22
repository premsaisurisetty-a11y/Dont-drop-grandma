"""
Two-window multiplayer test over the local (BroadcastChannel) test network.
Usage:  npm run build && python3 tests/e2e/multiplayer.py [--shots DIR]
Covers: create room, join by invite link, ready/start, both players carry, network grab/release,
client mirrors the host, host leaves -> client takes over as host.
"""
import http.server, socketserver, threading, functools, sys, os
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(__file__), '..', '..', 'dist')
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
PORT = 4181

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
STATE = """() => { const d = window.__ddg, s = d.sim, m = d.match, c = s.chair.translation();
  return { role: m ? m.role : 'none', started: m ? m.started : false, slot: s.localIndex, z: c.z, y: c.y, phase: s.phase,
           players: s.players.map(p => [p.isAI ? 'ai' : 'human', p.handle]), fallen: s.grandma.fallen, bytes: m ? m.bytesOut : 0 } }"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
                                      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    ctx = browser.new_context(viewport={'width': 960, 'height': 540})
    A, B = ctx.new_page(), ctx.new_page()
    for pg in (A, B):
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))

    A.goto(f'http://127.0.0.1:{PORT}/index.html?net=local')
    A.wait_for_function('window.__ddg !== undefined', timeout=30000)
    A.click('#btn-online'); A.click('#btn-create')
    A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=10000)
    code = A.inner_text('#room-code').strip().lower()
    print('room code:', code)

    B.goto(f'http://127.0.0.1:{PORT}/index.html?net=local&room={code}')
    B.wait_for_function("window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2", timeout=15000)
    A.wait_for_function("window.__ddg.match.slots.length === 2", timeout=10000)
    shot(A, 'mp01_lobby_host')
    check(A.is_disabled('#btn-start'), 'start must wait for ready')
    B.click('#btn-ready')
    A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=10000)
    shot(B, 'mp02_lobby_client')
    A.click('#btn-start')
    B.wait_for_function("window.__ddg.match.started && window.__ddg.sim.players.length === 2", timeout=10000)
    A.wait_for_timeout(1200)
    sa, sb = A.evaluate(STATE), B.evaluate(STATE)
    print('started  A:', sa); print('started  B:', sb)
    check(sa['role'] == 'host' and sb['role'] == 'client', 'roles')
    check(sb['slot'] == 1, 'client slot')
    check(sa['players'][1][0] == 'human' and sa['players'][1][1] is not None, 'client carrying on host')

    # both walk forward for 2.5 s
    A.keyboard.down('KeyW'); B.keyboard.down('KeyW')
    A.wait_for_timeout(2500)
    shot(A, 'mp03_host_view'); shot(B, 'mp04_client_view')
    A.keyboard.up('KeyW'); B.keyboard.up('KeyW')
    A.wait_for_timeout(600)
    sa, sb = A.evaluate(STATE), B.evaluate(STATE)
    print('walked   A:', sa); print('walked   B:', sb)
    check(sa['z'] < -1.2, 'chair moved forward on host')  # two software-GL windows run the sim below real time
    check(abs(sa['z'] - sb['z']) < 1.0, 'client mirrors host chair')
    check(not sa['fallen'], 'grandma safe')

    # client releases its handle over the network (bring its window to the front, like a real player)
    B.bring_to_front(); B.wait_for_timeout(300)
    B.keyboard.press('KeyE'); B.wait_for_timeout(1200)
    sa = A.evaluate(STATE)
    print('B let go A:', sa['players'])
    check(sa['players'][1][1] is None, 'client release reached host')
    B.keyboard.press('KeyE'); B.wait_for_timeout(1200)
    check(A.evaluate(STATE)['players'][1][1] is not None, 'client re-grab reached host')

    # host leaves -> client takes over
    A.close()
    B.wait_for_function("window.__ddg.match.role === 'host'", timeout=10000)
    B.wait_for_timeout(800)
    sb = B.evaluate(STATE)
    print('migrated B:', sb)
    check(sb['role'] == 'host' and sb['players'][0][0] == 'ai', 'client became host, old host slot is a bot')
    z0 = sb['z']
    B.keyboard.down('KeyW'); B.wait_for_timeout(2000); B.keyboard.up('KeyW')
    sb = B.evaluate(STATE)
    shot(B, 'mp05_after_migration')
    print('after    B:', sb)
    check(sb['z'] < z0 - 1.5 and sb['phase'] in ('playing', 'won'), 'new host keeps playing')
    browser.close()

httpd.shutdown()
print('console errors:', errors)
check(not errors, 'console errors')
print('MULTIPLAYER E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
