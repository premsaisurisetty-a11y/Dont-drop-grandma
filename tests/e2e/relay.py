"""
Online play through the relay, as on the public website: the real game, and the real relay (relay/) running in
Cloudflare's own runtime on this machine. Between them sits a small proxy that can take a player's signal away.
Nothing leaves the computer: this is NOT a test over the internet, and it never touches the live relay.
    python3 tests/e2e/relay.py        (installs relay/node_modules the first time)
"""
import functools, http.server, os, shutil, signal, socket, socketserver, subprocess, sys, tempfile, threading, time, urllib.request
from playwright.sync_api import sync_playwright
from returning import RETURNING

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SITE, PROXY, RELAY = 4391, 4392, 4393
tmp = tempfile.mkdtemp(prefix='ddg-relay-')

errors, failed = [], []
def check(ok, what):
    print(('  ok   ' if ok else '  FAIL ') + what, flush=True)
    if not ok: failed.append(what)
def until(page, js, timeout_s=60):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        page.wait_for_timeout(100)
    return False

# ── the website build (it plays over the relay because VITE_RELAY_URL is set), the relay, and a proxy in between ──
site = os.path.join(tmp, 'site')
subprocess.run(['npx', 'vite', 'build', '--outDir', site], cwd=ROOT, env={**os.environ, 'VITE_RELAY_URL': f'http://127.0.0.1:{PROXY}'}, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
if not os.path.exists(os.path.join(ROOT, 'relay', 'node_modules')):
    print('installing the relay\'s tools (relay/node_modules)…', flush=True)
    subprocess.run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=os.path.join(ROOT, 'relay'), check=True, stdout=subprocess.DEVNULL)
relay_log = open(os.path.join(tmp, 'relay.log'), 'w')
relay = subprocess.Popen(['npx', 'wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', str(RELAY), '--inspector-port', '0', '--persist-to', os.path.join(tmp, 'state')],
                         cwd=os.path.join(ROOT, 'relay'), env={**os.environ, 'CI': '1', 'WRANGLER_SEND_METRICS': 'false'}, stdout=relay_log, stderr=subprocess.STDOUT, start_new_session=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', SITE), functools.partial(Quiet, directory=site))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

links = []  # every connection through the proxy, oldest first. 'dead': swallows everything and tells nobody
def pump(a, b, link):
    try:
        while data := a.recv(65536):
            if not link['dead']: b.sendall(data)
    except OSError: pass
    if not link['dead']:
        for s in (a, b):
            try: s.shutdown(socket.SHUT_RDWR)
            except OSError: pass
def proxy():
    s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1); s.bind(('127.0.0.1', PROXY)); s.listen(50)
    while True:
        a, _ = s.accept(); b = socket.create_connection(('127.0.0.1', RELAY)); link = {'dead': False}; links.append(link)
        for x in (a, b): x.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)  # or small messages wait for no reason
        for x, y in ((a, b), (b, a)): threading.Thread(target=pump, args=(x, y, link), daemon=True).start()
threading.Thread(target=proxy, daemon=True).start()

HUMANS = "() => window.__ddg.match?.slots.filter(s => s.kind === 'human').length"
COARSE = "() => { const r = window.__ddg.renderer; r.applySettings({ quality: 'low', still: true, shake: 0 }); r.renderer.setPixelRatio(0.05) }"
OPEN_LINES = "() => window.__ddg.match.transport.lines.filter(w => w?.readyState === 1).length === 3"
STATUS = "() => document.getElementById('screen-online').classList.contains('visible') && document.getElementById('online-status').textContent"

try:
    for _ in range(240):
        try:
            if b'"version":2' in urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f'http://127.0.0.1:{RELAY}/health', timeout=2).read(): break
        except OSError: time.sleep(0.25)
    else: raise SystemExit('the relay did not start:\n' + open(relay_log.name).read())

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                    args=['--no-proxy-server', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
        def player(query=''):
            ctx = browser.new_context(viewport={'width': 640, 'height': 360}, device_scale_factor=0.25); ctx.add_init_script(RETURNING)
            page = ctx.new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(f'http://127.0.0.1:{SITE}/index.html{query}'); page.wait_for_function('window.__ddg !== undefined', timeout=60000); page.evaluate(COARSE)
            return page
        def seat(code=None):
            """joins (or opens) a room; page.links are that player's own connections"""
            before = len(links); page = player(f'?room={code}' if code else '')
            if not code: page.click('#btn-online'); page.click('#btn-create')
            check(until(page, "() => (document.getElementById('screen-room').classList.contains('visible') || window.__ddg.match?.started) && window.__ddg.match?.slots.length >= 1") and until(page, OPEN_LINES), 'a friend joins with the invite link, over three connections' if code else 'the host gets a room, over three connections')
            page.links = links[before:]; return page
        def table(n):
            host = seat(); code = host.inner_text('#room-code').strip(); guests = []
            for i in range(1, n):
                g = seat(code); guests.append(g); until(g, f'() => window.__ddg.match.slots.length === {i + 1}'); g.click('#btn-ready')
            host.wait_for_function("() => !document.getElementById('btn-start').disabled", timeout=60000); host.click('#btn-start')
            check(all(until(g, '() => window.__ddg.match.started && window.__ddg.match.snapsReceived > 5') for g in guests), f'the game starts for all {n}')
            return host, guests, code
        def lose_signal(page):
            for l in page.links: l['dead'] = True
            return time.time()

        print('Three friends')
        host, (blue, green), code = table(3)
        check(host.evaluate('() => window.__ddg.match.transport.name') == 'ws', 'over the relay, like the public website')
        blue.evaluate("() => { window.__kinds = {}; window.__ddg.match.transport.on(e => { if (e.type === 'message') { const t = JSON.parse(e.data).t; (window.__kinds[t] ??= [0, 0])[e.reliable ? 0 : 1]++ } }) }")
        check(until(blue, '() => (window.__kinds.SNAP?.[1] ?? 0) > 20 && window.__kinds.SNAP[0] === 0'), 'every snapshot goes the way that skips old ones')
        for g in (host, blue, green): g.keyboard.down('KeyW')
        check(until(host, '() => window.__ddg.sim.distance > 3', 120), 'and they carry her together')
        for g in (host, blue, green): g.keyboard.up('KeyW')
        full = player(f'?room={code}')
        check(until(full, "() => /already full/.test(document.getElementById('online-status').textContent)"), 'a fourth at a table for three is told it is full')
        full.click('#btn-quick'); check(until(full, "() => document.getElementById('screen-room').classList.contains('visible')") and full.evaluate('() => window.__ddg.match.isHost()'), 'and Quick Play opens a new room instead of sending them back there'); full.context.close()

        slow = player(); slow.click('#btn-online')
        slow.evaluate("() => { document.getElementById('btn-create').click(); setTimeout(() => { const t = performance.now(); while (performance.now() - t < 14000); }, 0) }")
        check(until(slow, "() => document.getElementById('screen-room').classList.contains('visible')", 40), 'a slow phone that stands still for 14 seconds while it connects still gets its room'); slow.context.close()

        print('Somebody loses their signal')
        t0 = lose_signal(green); ok = until(host, f'() => ({HUMANS})() === 2', 40); took = time.time() - t0
        check(ok and 14 < took < 21, f'a bot takes the handles after 15 to 20 seconds ({took:.0f} s)')
        check(until(green, f'() => /lost the connection/.test(({STATUS})())', 30), 'and the one without signal is told, on a screen with a way on'); green.context.close()
        green = seat(code); check(until(green, '() => window.__ddg.match?.started && window.__ddg.match.snapsReceived > 5'), 'back with the same code, mid-game')
        t0 = lose_signal(host); check(until(blue, '() => window.__ddg.match.stalled', 10), 'the host goes quiet: "waiting for the host" at first')
        ok = until(blue, '() => window.__ddg.match.isHost()', 40); took = time.time() - t0
        check(ok and 14 < took < 21, f'after 15 to 20 seconds a friend is the host ({took:.0f} s)')
        check(until(green, '() => !window.__ddg.match.stalled && window.__ddg.match.snapsReceived > 5', 20) and green.evaluate(HUMANS) == 2, 'and the third plays on with the two of them')
        host.context.close()

        print('Somebody closes the page')
        t0 = time.time(); green.close(); check(until(blue, f'() => ({HUMANS})() === 1', 10), f'a bot takes the handles at once ({time.time() - t0:.1f} s)'); blue.context.close()
        check(until(player('?room=' + code), "() => /No room with that code/.test(document.getElementById('online-status').textContent)"), 'when everybody has gone, so has the room')
        browser.close()
finally:
    os.killpg(relay.pid, signal.SIGTERM); shutil.rmtree(tmp, ignore_errors=True)

for e in errors: check(False, f'page error: {e}')
print('RELAY E2E PASS' if not failed else f'RELAY E2E FAILED ({len(failed)})')
sys.exit(1 if failed else 0)
