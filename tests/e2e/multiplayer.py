"""
Two-window multiplayer test over the local (BroadcastChannel) test network.
Usage:  npm run build && python3 tests/e2e/multiplayer.py [--shots DIR]
Covers: create room, join by invite link, ready/start, both players carry, network grab/release,
client mirrors the host, a host whose tab stands still (for a while: keeps the room; for too long: one host, not two),
host leaves -> client takes over as host.
"""
import http.server, socketserver, threading, functools, sys, os
from playwright.sync_api import sync_playwright
from returning import RETURNING  # not a first-time player: no tutorial (tests/e2e/firsttime.py covers it)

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
def until(page, js, timeout_s, every_ms=200, action=None):
    """Poll game state instead of sleeping fixed times (software-GL windows run below real time).
    `action` (optional) is retried each poll, e.g. pressing a key again after a regrab lockout."""
    import time
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        if action: action()
        page.wait_for_timeout(every_ms)
    return False
def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name + '.png'))
STATE = """() => { const d = window.__ddg, s = d.sim, m = d.match, c = s.chair.translation();
  return { role: m ? m.role : 'none', started: m ? m.started : false, slot: s.localIndex, z: c.z, y: c.y, phase: s.phase,
           players: s.players.map(p => [p.isAI ? 'ai' : 'human', p.handle]), fallen: s.grandma.fallen, bytes: m ? m.bytesOut : 0 } }"""

STAND_STILL = "(s) => { const t = performance.now(); while (performance.now() - t < s * 1000); }"  # the page does nothing else meanwhile

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
                                      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    ctx = browser.new_context(viewport={'width': 960, 'height': 540})
    ctx.add_init_script(RETURNING)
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

    # both walk forward until the chair has gone 1.5 m (or 25 s pass)
    A.keyboard.down('KeyW'); B.keyboard.down('KeyW')
    moved = until(A, "() => window.__ddg.sim.chair.translation().z < -1.5", 25)
    shot(A, 'mp03_host_view'); shot(B, 'mp04_client_view')
    A.keyboard.up('KeyW'); B.keyboard.up('KeyW')
    # let the client catch up with the last snapshots before comparing
    until(B, "() => Math.abs(window.__ddg.sim.chair.translation().z - (%s)) < 0.5" % A.evaluate("() => window.__ddg.sim.chair.translation().z"), 5)
    sa, sb = A.evaluate(STATE), B.evaluate(STATE)
    print('walked   A:', sa); print('walked   B:', sb)
    check(moved, 'chair moved forward on host')
    check(abs(sa['z'] - sb['z']) < 1.0, 'client mirrors host chair')
    check(not sa['fallen'], 'grandma safe')

    # The host's tab stands still, as on an overloaded computer, and comes back: still the host, and the guest still follows it.
    # (On GitHub, 31 December, the guest had taken the room over and both were hosts.)
    A.evaluate(STAND_STILL, 8); B.wait_for_timeout(1500)
    sa, sb = A.evaluate(STATE), B.evaluate(STATE)
    print('paused 8 s: A', sa['role'], sa['players'], 'B', sb['role'])
    check(sa['role'] == 'host' and sb['role'] == 'client' and sa['players'][1][0] == 'human', 'a host that stood still for 8 s is still the only host, and the guest still plays')
    clock = A.evaluate("() => window.__ddg.sim.moverTime")
    check(until(B, "() => window.__ddg.sim.moverTime > %f" % clock, 15) and A.evaluate("() => window.__ddg.sim.moverTime") >= B.evaluate("() => window.__ddg.sim.prevMoverTime") - 0.01, 'and both follow one clock again')

    # client releases its handle over the network (bring its window to the front, like a real player)
    B.bring_to_front(); B.wait_for_timeout(300)
    B.keyboard.press('KeyE')
    released = until(A, "() => window.__ddg.sim.players[1].handle === null", 10)
    print('B let go A:', A.evaluate(STATE)['players'])
    check(released, 'client release reached host')
    # the sim has a short regrab lockout (in sim time), so keep pressing E until the host sees the grab
    regrabbed = until(A, "() => window.__ddg.sim.players[1].handle !== null", 15, every_ms=700, action=lambda: B.keyboard.press('KeyE'))
    check(regrabbed, 'client re-grab reached host')

    # host leaves -> client takes over
    A.close()
    B.wait_for_function("window.__ddg.match.role === 'host'", timeout=30000)
    B.wait_for_timeout(800)
    sb = B.evaluate(STATE)
    print('migrated B:', sb)
    check(sb['role'] == 'host' and sb['players'][0][0] == 'ai', 'client became host, old host slot is a bot')
    z0 = sb['z']
    B.keyboard.down('KeyW')
    until(B, "() => window.__ddg.sim.chair.translation().z < %f" % (z0 - 1.5), 20)
    B.keyboard.up('KeyW')
    sb = B.evaluate(STATE)
    shot(B, 'mp05_after_migration')
    print('after    B:', sb)
    check(sb['z'] < z0 - 1.5 and sb['phase'] in ('playing', 'won'), 'new host keeps playing')

    # the old host's place is free again. Now B stands still for too long: C takes over, and B, once awake, is told and goes. Never two hosts for good.
    code = B.evaluate("() => window.__ddg.match.code")
    C = ctx.new_page(); C.on('pageerror', lambda e: errors.append(str(e)))
    C.goto(f'http://127.0.0.1:{PORT}/index.html?net=local&room={code}')
    check(until(C, "() => window.__ddg?.match?.started && !window.__ddg.match.isHost()", 60), 'somebody drops in')
    B.evaluate(STAND_STILL, 18)
    check(until(C, "() => window.__ddg.match.role === 'host'", 15), 'a host that stood still for 18 s is given up')
    gone = until(B, "() => window.__ddg.hud.current === 'screen-online' && window.__ddg.match?.role !== 'host'", 20)
    print('paused 18 s: B', B.evaluate("() => [window.__ddg.hud.current, window.__ddg.match?.role, document.getElementById('online-status').textContent]"), 'C', C.evaluate(STATE)['role'])
    check(gone and 'lost the connection' in B.inner_text('#online-status'), 'and is told so when it wakes up, instead of playing on as a second host')
    check(C.evaluate(STATE)['role'] == 'host', 'one host is left')
    browser.close()

httpd.shutdown()
print('console errors:', errors)
check(not errors, 'console errors')
print('MULTIPLAYER E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
