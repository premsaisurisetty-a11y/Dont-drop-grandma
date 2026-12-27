"""
Online play over the real PeerJS + WebRTC path that a normal website build uses, between two pages on this machine.
The public signalling server is replaced by a few lines below, so nothing leaves the computer: this is NOT a test
over the internet. Run after `npm run build`:  python3 tests/e2e/peerjs.py
"""
import functools, http.server, json, os, socketserver, sys, threading, time
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright
from returning import RETURNING

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PORT = 4381
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=os.path.join(ROOT, 'dist')))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/index.html'

errors, failed = [], []
def check(ok, what):
    print(('  ok   ' if ok else '  FAIL ') + what, flush=True)
    if not ok: failed.append(what)
def until(page, js, timeout_s=60):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        page.wait_for_timeout(150)
    return False

# ── a stand-in for the public PeerJS signalling server: it only introduces two players to each other ──
online, count = {}, [0]
def give_id(route):
    count[0] += 1
    route.fulfill(status=200, headers={'access-control-allow-origin': '*'}, body=f'guest-{count[0]}')
def signalling(ws):
    me = parse_qs(urlparse(ws.url).query)['id'][0]
    online[me] = ws
    def pass_on(raw):
        m = json.loads(raw)
        if m['type'] == 'HEARTBEAT': return
        to = online.get(m.get('dst'))
        if to: to.send(json.dumps({**m, 'src': me}))
        elif m['type'] == 'OFFER': ws.send(json.dumps({'type': 'EXPIRE', 'src': m['dst'], 'dst': me}))
    ws.on_message(pass_on)
    ws.send(json.dumps({'type': 'OPEN'}))

HUMANS = "() => window.__ddg.match.slots.filter(s => s.kind === 'human').length"
# what is on screen matters here, not how it is drawn: small, coarse pictures let three games run side by side without a
# graphics card, fast enough for the game's own 12 s limit on reaching the signalling server
COARSE = "() => { const r = window.__ddg.renderer; r.applySettings({ quality: 'low', still: true, shake: 0 }); r.renderer.setPixelRatio(0.05) }"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
                                      '--disable-backgrounding-occluded-windows', '--disable-features=WebRtcHideLocalIpsWithMdns', '--allow-loopback-in-peer-connection'])
    def player(query=''):
        ctx = browser.new_context(viewport={'width': 640, 'height': 360}, device_scale_factor=0.25); ctx.add_init_script(RETURNING)
        ctx.route('https://0.peerjs.com/**', give_id); ctx.route_web_socket('wss://0.peerjs.com/**', signalling)
        page = ctx.new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(URL + query); page.wait_for_function('window.__ddg !== undefined', timeout=60000); page.evaluate(COARSE)
        return page
    room_open = "() => document.getElementById('screen-room').classList.contains('visible')"

    print('A room')
    host = player(); host.click('#btn-online'); host.click('#btn-create')
    check(until(host, room_open), 'the host gets a room'); code = host.inner_text('#room-code').strip()
    check(host.evaluate('() => window.__ddg.match.transport.name') == 'peerjs', 'over PeerJS, like the website build')
    stranger = player('?room=ZZZZZ')
    check(until(stranger, "() => /No room with that code/.test(document.getElementById('online-status').textContent)"), 'a wrong code says there is no such room'); stranger.context.close()
    guest = player(f'?room={code}')
    check(until(guest, '() => window.__ddg.match?.slots.length === 2'), 'a friend joins with the invite link')
    guest.click('#btn-ready'); host.wait_for_function("() => !document.getElementById('btn-start').disabled", timeout=60000); host.click('#btn-start')
    check(until(guest, '() => window.__ddg.match.started && window.__ddg.match.snapsReceived > 5'), 'the game starts for both')

    print('Snapshots do not wait for lost ones')
    fast = "() => [...window.__ddg.match.transport.peers.values()].map(e => [e.fast?.readyState, e.fast?.ordered, e.fast?.maxRetransmits])"
    check(host.evaluate(fast) == [['open', False, 0]] and guest.evaluate(fast) == [['open', False, 0]], f'both ends have the channel that never sends anything twice {host.evaluate(fast)}')
    guest.evaluate("() => { window.__kinds = {}; window.__ddg.match.transport.on(e => { if (e.type === 'message') { const t = JSON.parse(e.data).t; (window.__kinds[t] ??= [0, 0])[e.reliable ? 0 : 1]++ } }) }")
    check(until(guest, '() => (window.__kinds.SNAP?.[1] ?? 0) > 20 && window.__kinds.SNAP[0] === 0'), 'every snapshot comes that way')
    host.keyboard.down('KeyW'); guest.keyboard.down('KeyW')
    check(until(host, '() => window.__ddg.sim.distance > 3', 120), 'and both carry her together'); host.keyboard.up('KeyW'); guest.keyboard.up('KeyW')

    print('Somebody vanishes without a word')
    full = player(f'?room={code}')
    full.evaluate("() => { window.__said = []; const el = document.getElementById('online-status'); new MutationObserver(() => window.__said.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true }) }")
    check(until(full, "() => document.getElementById('screen-online').classList.contains('visible') && /already full/.test(document.getElementById('online-status').textContent)"), 'a third player at a full table is told so, and is not left waiting in an empty lobby')
    check(until(full, "() => !document.getElementById('btn-create').disabled") and full.evaluate('() => window.__ddg.match === null'), 'and can start a room of their own')
    full.wait_for_timeout(1500); check(not any('host left' in t for t in full.evaluate('() => window.__said')), 'hanging up is not reported as the host leaving'); full.context.close()
    # no goodbye: what a dead battery, a killed app or a lost signal looks like to the others
    SILENTLY = "() => { const t = window.__ddg.match.transport; window.removeEventListener('pagehide', t.bye); return t.bye !== undefined }"
    check(guest.evaluate(SILENTLY), 'a page that closes normally says goodbye (switched off here)')
    t0 = time.time(); guest.close(run_before_unload=False)
    check(until(host, f'() => ({HUMANS})() === 1', 60), f'the page is killed: a bot takes the handles ({time.time() - t0:.0f} s)')
    check(host.evaluate("() => window.__ddg.match.started && window.__ddg.match.transport.peers.size === 0"), 'the host plays on and holds no dead connection')
    guest = player(f'?room={code}')
    check(until(guest, '() => window.__ddg.match?.started && window.__ddg.match.snapsReceived > 5'), 'the friend comes back with the same code, mid-game')

    print('A page in the background is not mistaken for a lost friend')
    host.evaluate("() => { const t = window.__ddg.match.transport; t.lastCheck -= 60000; for (const e of t.peers.values()) e.heard -= 60000 }")
    host.wait_for_timeout(5000); check(host.evaluate(HUMANS) == 2, 'after a minute asleep the host still has its guest')

    host.evaluate(SILENTLY); t0 = time.time(); host.close(run_before_unload=False)
    check(until(guest, "() => window.__ddg.match === null && /host left, so this room has closed/.test(document.getElementById('online-status').textContent)", 60), f'the host is killed: the guest is told, on a screen with a way on ({time.time() - t0:.0f} s)')
    check(until(guest, "() => window.__ddg.sim.phase === 'ready'"), 'and is back at the menu, ready to play')
    browser.close()

for e in errors: check(False, f'page error: {e}')
print('PEERJS E2E PASS' if not failed else f'PEERJS E2E FAILED ({len(failed)})')
sys.exit(1 if failed else 0)
