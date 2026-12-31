"""
First-time player experience, feedback and phone layout in a real browser.
Usage:  npm run build && python3 tests/e2e/firsttime.py [--shots DIR] [--dist DIR] [--video DIR]
Covers: the tutorial played with real keys and with touch; skip; persistence; drop reasons on the retry
screen (and for a co-op guest); Endless distance / best / milestones / new run; danger cues; the live
portrait; reduced motion; and that nothing in the HUD overlaps on phone-sized screens.
Phone sizes here are SIMULATED viewports with synthetic touches: real devices still need testing.
"""
import http.server, socketserver, threading, functools, sys, os, time, itertools
from playwright.sync_api import sync_playwright
from returning import RETURNING

arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
ROOT = os.path.abspath(arg('--dist', os.path.join(os.path.dirname(__file__), '..', '..', 'dist')))
SHOTS, VIDEO = arg('--shots'), arg('--video')
PORT = int(arg('--port', '4201'))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/index.html'

errors, ok = [], True
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg)
    if not cond: ok = False
def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name + '.png'))
def until(page, js, timeout_s=30, every_ms=60):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        page.wait_for_timeout(every_ms)
    return False

T = """() => { const s = window.__ddg.sim, c = s.chair.translation(), p = s.human.body.translation(), t = s.tutorial;
  return { step: t ? t.step : null, x: c.x, z: c.z, px: p.x, pz: p.z, held: !!s.human.handle, time: s.time, phase: s.phase, drops: s.drops,
           hint: document.getElementById('prompt').textContent, lesson: document.getElementById('prompt').dataset.lesson } }"""
CARRY = "() => window.__ddg.sim.carriers().length >= 2 && window.__ddg.sim.chair.translation().y > 0.85"
CALM = "() => { window.__ddg.sim.surprises.cooldown = 1e9 }"

class Hands:
    """Holds exactly the wanted inputs, by keyboard or by touch."""
    def __init__(self, page, cdp=None): self.p, self.cdp, self.now = page, cdp, set()
    def hold(self, *want):
        want = set(want)
        if want == self.now: return
        if self.cdp: self._touch(want)
        else:
            for k in self.now - want: self.p.keyboard.up(k)
            for k in want - self.now: self.p.keyboard.down(k)
        self.now = want
    def _touch(self, want):
        if self.now: self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        pts, vp = [], self.p.viewport_size
        ox, oy = 90, vp['height'] - 110
        dx = (50 if 'KeyD' in want else 0) - (50 if 'KeyA' in want else 0)
        dy = (-50 if 'KeyW' in want else 0) + (50 if 'KeyS' in want else 0)
        if dx or dy: pts.append({'x': ox, 'y': oy, 'id': 1})
        if 'KeyQ' in want:
            b = self.p.locator('#t-steady').bounding_box()
            pts.append({'x': b['x'] + b['width'] / 2, 'y': b['y'] + b['height'] / 2, 'id': 2})
        if not pts: return
        self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pts})
        if dx or dy:
            pts[0] = {'x': ox + dx, 'y': oy + dy, 'id': 1}
            self.cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pts})
    def grab(self):
        if self.cdp: self.hold(); self.p.tap('#t-grab')
        else: self.p.keyboard.press('KeyE')

def play_tutorial(page, hands, tag, limit=150):
    """Follow the prompts the way a player would, and note when each lesson first appeared."""
    seen, t0, grabbed = [], time.time(), None
    while time.time() - t0 < limit:
        s = page.evaluate(T)
        if s['step'] is None: break
        if s['held'] and grabbed is None: grabbed = s['time']
        if s['step'] not in seen:
            seen.append(s['step']); page.wait_for_timeout(120)
            print(f"      {s['time']:5.1f}s {s['step']:9} “{page.inner_text('#prompt')}”"); shot(page, f'{tag}_{len(seen)}_{s["step"]}')
        keys = []
        if s['phase'] != 'playing': page.keyboard.press('KeyR')
        elif not s['held']:
            if s['step'] == 'approach': keys = (['KeyD'] if s['px'] < -0.75 else []) + (['KeyW'] if s['pz'] > 1.9 else [])
            else: # beside the handle: grab; knocked away: walk back first, like the prompt says
                d = page.evaluate("() => { const s = window.__ddg.sim, p = s.human.body.translation(), h = s.standSpot(s.isHandleFree('RL') ? 'RL' : 'RR'); return [h.x - p.x, h.z - p.z] }")
                if abs(d[0]) + abs(d[1]) < 1.6: hands.grab(); page.wait_for_timeout(250); continue
                keys = (['KeyD'] if d[0] > 0.4 else ['KeyA'] if d[0] < -0.4 else []) + (['KeyS'] if d[1] > 0.4 else ['KeyW'] if d[1] < -0.4 else [])
        elif s['lesson'] == 'catch' and 'slipping' in s['hint']: keys = ['KeyQ']
        elif s['step'] == 'team': keys = ['KeyW']
        elif s['step'] == 'turn':
            aim = 3.5 if s['z'] > -9.6 else 0
            if s['x'] < aim - 0.35: keys.append('KeyD')
            elif s['x'] > aim + 0.5: keys.append('KeyA')
            if s['z'] > -4.4 or s['x'] > 2.7: keys.append('KeyW')
        elif s['step'] == 'steady': keys = ['KeyQ']
        elif s['step'] == 'obstacle':
            if s['x'] > 0.6: keys.append('KeyA')
            if s['z'] > -22.6 or 'Now' in s['hint'] or 'Keep going!' in s['hint']: keys.append('KeyW')
            else: keys.append('KeyQ')
        elif s['step'] == 'catch': keys = ['KeyQ'] if s['lesson'] == 'catch' and 'slipping' in s['hint'] else []
        hands.hold(*keys)
        page.wait_for_timeout(50)
    hands.hold()
    return seen, grabbed

ORDER = ['approach', 'grab', 'team', 'turn', 'steady', 'obstacle', 'catch']

OVERLAP = """(ids) => { const out = [], W = innerWidth, H = innerHeight, vis = [];
  for (const id of ids) for (const e of document.querySelectorAll(id)) {
    const c = getComputedStyle(e), r = e.getBoundingClientRect();
    if (c.display === 'none' || c.visibility === 'hidden' || r.width < 2 || r.height < 2 || +c.opacity < 0.05) continue;
    vis.push([id, r]);
    if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) out.push(`${id} off screen (${[r.left, r.top, r.right, r.bottom].map(Math.round)})`);
  }
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    const [a, x] = vis[i], [b, y] = vis[j];
    const ox = Math.min(x.right, y.right) - Math.max(x.left, y.left), oy = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top);
    if (ox > 1 && oy > 1) out.push(`${a} × ${b} (${Math.round(ox)}×${Math.round(oy)})`);
  }
  return out }"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
                                      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    def open_page(returning=True, **kw):
        if VIDEO and kw.pop('video', False): kw.update(record_video_dir=VIDEO, record_video_size=kw['viewport'])
        kw.pop('video', None)
        c = browser.new_context(**kw)
        if returning: c.add_init_script(RETURNING)
        g = c.new_page()
        g.on('pageerror', lambda e: errors.append(str(e)))
        g.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        g.goto(URL); g.wait_for_function('window.__ddg !== undefined', timeout=60000)
        return g
    DESK = {'viewport': {'width': 1280, 'height': 720}}

    print('# A brand-new player, keyboard')
    pg = open_page(False, video=True, **DESK)
    pg.click('#btn-play')
    check(pg.evaluate(T)['step'] == 'approach', 'Play drops you straight into the game with the first lesson (no intro screens)')
    seen, grabbed = play_tutorial(pg, Hands(pg), 'key')
    check(seen == ORDER, f'lessons appear in order: {seen}')
    check(until(pg, "() => window.__ddg.sim.tutorial === null", 5), 'tutorial finishes')
    log = pg.evaluate("() => window.__ddg.log.summary()")
    check(grabbed is not None and grabbed < 15, f'first grab at {grabbed} s of game time (scripted player, target < 15 s)')
    cp = pg.evaluate("() => window.__ddg.sim.checkpointIndex")
    check(cp >= 0 and pg.evaluate('window.__ddg.sim.time') < 90, f'first checkpoint inside 90 s of game time (scripted player; run is at {pg.evaluate("window.__ddg.sim.time"):.0f} s)')
    check(log['tutorial'] == 'done' and log['firstGrabSeconds'] is not None, f"playtest log: grab {log['firstGrabSeconds']} s, checkpoint {log['firstCheckpointSeconds']} s (wall clock on this slow renderer)")
    shot(pg, 'key_8_done')
    pg.reload(); pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    pg.click('#btn-play'); pg.wait_for_timeout(600)
    check(pg.evaluate(T)['step'] is None, 'remembered: no tutorial next time')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.click('#btn-tutorial'); pg.wait_for_timeout(400)
    check(pg.evaluate(T)['step'] == 'approach', 'pause menu can replay it')
    pg.keyboard.press('KeyT'); pg.wait_for_timeout(300)
    s = pg.evaluate(T)
    check(s['step'] is None and s['phase'] == 'playing', 'T skips it and the run carries on')
    pg.context.close()

    print('# A brand-new player, phone (simulated touch)')
    pg = open_page(False, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=1)
    pg.tap('#btn-play')
    seen, grabbed = play_tutorial(pg, Hands(pg, pg.context.new_cdp_session(pg)), 'touch')
    check(seen == ORDER, f'touch: lessons in order: {seen}')
    pg.context.close()
    pg = open_page(False, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=1)
    pg.tap('#btn-play'); pg.wait_for_timeout(400)
    pg.tap('#btn-skip-tutorial'); pg.wait_for_timeout(300)
    check(pg.evaluate(T)['step'] is None and pg.evaluate("() => JSON.parse(localStorage.getItem('ddg.progress.v1')).tutorial") == 'done', 'Skip button works by touch and is saved')
    # accidental presses
    until(pg, "() => { const s = window.__ddg.sim; const h = s.standSpot('RL'); s.human.body.setTranslation(h, true); return true }")
    pg.tap('#t-grab'); check(until(pg, CARRY, 20), 'grab by touch')
    c = pg.context.new_cdp_session(pg); b = pg.locator('#t-grab').bounding_box()
    # 60 ms by Chrome's own finger: pg.tap waits for the page in between, and on a slow machine that makes it a long press
    c.send('Input.synthesizeTapGesture', {'x': b['x'] + 20, 'y': b['y'] + 20, 'duration': 60, 'gestureSourceType': 'touch'}); pg.wait_for_timeout(500)
    check(pg.evaluate('!!window.__ddg.sim.human.handle'), 'a quick tap on LET GO does not drop the chair')
    c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': b['x'] + 20, 'y': b['y'] + 20}]})
    check(until(pg, '!window.__ddg.sim.human.handle', 4), 'holding it lets go')
    c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    pg.tap('#t-run'); check(pg.evaluate("document.getElementById('t-run').classList.contains('on') && window.__ddg.touch.sprint"), 'RUN shows that it is on')
    pg.evaluate("window.dispatchEvent(new Event('blur'))")
    check(pg.evaluate("!window.__ddg.touch.sprint && window.__ddg.touch.moveF === 0"), 'losing focus releases every control')
    pg.context.close()

    print('# Why did she fall? + quick retry + Endless')
    pg = open_page(**DESK)
    # Endless picks a new route every time, and on about one in thirteen a market stall stands right where this
    # walks past 100 m. Always use route 7, which is clear there: walking blindly into a stall is a different test.
    pg.evaluate("() => { const s = window.__ddg.sim, set = s.setCourse.bind(s); s.setCourse = (mode, seed, keep) => set(mode, mode === 'endless' ? 7 : seed, keep); s.setCourse('endless', 7); s.resetToMenu() }")
    pg.click('#btn-play'); pg.evaluate(CALM); pg.keyboard.press('KeyE'); until(pg, CARRY)
    check(pg.evaluate("() => window.__ddg.sim.seed") == 7, 'on the fixed route')
    pg.evaluate("() => { const s = window.__ddg.sim; s.players[1].grip = -1; }"); until(pg, "() => window.__ddg.sim.players[1].lastRelease === 'grip'", 5)
    pg.evaluate("() => window.__ddg.sim.chair.applyTorqueImpulse({x:0,y:0,z:800}, true)")
    pg.locator('#screen-fail.visible').wait_for(timeout=20000)
    cause, why = pg.evaluate("() => window.__ddg.sim.lastDrop"), pg.inner_text('#fail-why')
    print('     ', cause, '|', why.replace('\n', ' / '))
    check(cause['cause'] == 'lostGrip' and 'Lost grip' in why and 'Blue Bot lost their grip' in why, 'retry screen gives the simulation’s reason')
    shot(pg, 'why_lost_grip')
    t0 = time.time(); pg.keyboard.press('KeyR'); check(until(pg, "() => window.__ddg.sim.phase === 'playing' && window.__ddg.sim.carriers().length === 2", 5), f'one key retries, already carrying ({time.time() - t0:.1f} s)')
    # best distance + milestone, driven through the sim's own events
    pg.evaluate("() => { const s = window.__ddg.sim; s.distance = 99.5; const o = s.step.bind(s); s.step = i => { const r = o(i); if (s.__push) s.distance = Math.max(s.distance, s.__push); return r } }")
    pg.evaluate("() => { const s = window.__ddg.sim; s.streamCourse(-101); s.checkpointIndex = 3; s.restartFromCheckpoint() }")
    pg.keyboard.down('KeyW'); hit = until(pg, "() => window.__ddg.sim.distance >= 100", 40); pg.keyboard.up('KeyW')
    check(hit and until(pg, "() => /100 m/.test(document.getElementById('toast').textContent)", 5), '100 m is celebrated'); shot(pg, 'milestone')
    pg.evaluate("() => { const s = window.__ddg.sim; s.drops = 2; s.chair.applyTorqueImpulse({x:0,y:0,z:900}, true) }")
    pg.locator('#screen-fail.visible').wait_for(timeout=20000)
    best = pg.evaluate("() => window.__ddg.progress.data.endlessRecords.normal")
    check('NEW RUN' in pg.inner_text('#btn-retry') and best >= 100 and str(best) in pg.inner_text('#fail-stats'), f'run over: NEW RUN button, best {best} m saved'); shot(pg, 'run_over')
    pg.keyboard.press('KeyR'); pg.wait_for_timeout(500)
    check(until(pg, f"() => document.getElementById('best').textContent === 'Best {best} m'", 5), 'next run shows the best to beat')
    until(pg, CARRY); pg.evaluate(CALM)
    pg.evaluate(f"() => {{ window.__ddg.sim.distance = {best} + 1 }}")
    check(until(pg, "() => document.getElementById('best').textContent.includes('NEW BEST')", 5), 'beating it is shown as it happens')
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200); pg.click('#btn-pause-menu')
    check(pg.evaluate("() => window.__ddg.progress.data.endlessRecords.normal") == best + 1, 'leaving the run early still keeps the new best')
    pg.context.close()

    print('# Danger cues, portrait, reduced motion')
    for reduced in (False, True):
        pg = open_page(reduced_motion='reduce' if reduced else 'no-preference', **DESK)
        pg.click('#btn-play'); pg.evaluate(CALM); pg.keyboard.press('KeyE'); until(pg, CARRY)
        pg.evaluate("""() => { const s = window.__ddg.sim, o = s.step.bind(s); s.step = i => { const r = o(i); s.players[0].grip = 0.2; if (!s.grandma.fallen) { s.grandma.slip = 0.8; s.downhill = { x: 1, z: 0 } } return r } }""")
        check(until(pg, "() => { const c = window.__ddg.renderer.cues, g = c.gauges.get(window.__ddg.sim.human.handle); return g.root.visible && g.bang.visible && c.lean.visible }", 8), f'low grip shows the ring with “!”, leaning shows floor arrows{" (reduced motion)" if reduced else ""}')
        if reduced:
            a = pg.evaluate("() => window.__ddg.renderer.cues.gauges.get(window.__ddg.sim.human.handle).root.scale.x"); pg.wait_for_timeout(300)
            b = pg.evaluate("() => window.__ddg.renderer.cues.gauges.get(window.__ddg.sim.human.handle).root.scale.x")
            check(a == b, 'reduced motion: the cues hold still')
        else:
            shot(pg, 'danger_cues')
            pg.evaluate("() => { window.__ddg.progress.data.settings.quality = 'medium'; window.__ddg.renderer.renderer.setPixelRatio(1) }")
            check(until(pg, "() => window.__ddg.renderer.portraitLive && document.getElementById('rage-face').classList.contains('live')", 15), 'Grandma’s real face is drawn in the HUD window'); pg.wait_for_timeout(300); shot(pg, 'portrait')
            pg.evaluate("() => window.__ddg.renderer.renderer.setPixelRatio(0.75)")
            check(until(pg, "() => !document.getElementById('rage-face').classList.contains('live') && document.querySelector('#rage-emoji svg') !== null", 5), 'slow devices get the drawn face instead')
        pg.context.close()

    print('# Co-op: the guest gets the same reason')
    ctx = browser.new_context(viewport={'width': 960, 'height': 540}); ctx.add_init_script(RETURNING)
    A, B = ctx.new_page(), ctx.new_page()
    for x in (A, B): x.on('pageerror', lambda e: errors.append(str(e)))
    A.goto(URL + '?net=local'); A.wait_for_function('window.__ddg !== undefined', timeout=60000)
    if A.evaluate("() => !!window.__ddg.sim"):
        A.click('#btn-online'); A.click('#btn-create'); A.locator('#screen-room.visible').wait_for()
        code = A.inner_text('#room-code').strip().lower()
        B.goto(f'{URL}?net=local&room={code}'); B.wait_for_function('window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2', timeout=60000)
        B.click('#btn-ready'); A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=15000); A.click('#btn-start')
        until(B, "() => window.__ddg.match.started && window.__ddg.sim.phase === 'playing'", 15); until(A, CARRY)
        A.evaluate("() => { window.__ddg.sim.players[1].grip = -1 }"); until(A, "() => window.__ddg.sim.players[1].lastRelease === 'grip'", 8)
        A.evaluate("() => window.__ddg.sim.chair.applyTorqueImpulse({x:0,y:0,z:800}, true)")
        B.locator('#screen-fail.visible').wait_for(timeout=30000)
        da, db, tb = A.evaluate('window.__ddg.sim.lastDrop'), B.evaluate('window.__ddg.sim.lastDrop'), B.inner_text('#fail-why')
        check(da == db and da['cause'] == 'lostGrip', f'same cause on both screens: {db}')
        check('You lost your grip' in tb, 'and it is worded for the guest (“You lost your grip”)')
    ctx.close()

    print('# Phone layouts (simulated viewports)')
    HUD = ['#rage-face', '#rage .col', '#top-center', '#stats', '.balance-panel', '#grips', '#t-pause', '#t-grab', '#t-steady', '#t-run', '#t-jump', '#prompt', '#tutorial', '#surprise']
    SOS = ['#rage-face', '#rage .col', '#top-center', '#stats', '.balance-panel', '#grips', '#t-pause', '#t-grab', '#t-run', '#t-jump', '#prompt', '#emergency']
    for w, h in [(320, 568), (360, 640), (360, 800), (375, 812), (390, 844), (412, 915), (430, 932), (568, 320), (667, 375), (800, 360), (812, 375), (844, 390), (915, 412), (932, 430), (768, 1024), (1024, 768)]:
        pg = open_page(viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, device_scale_factor=1)
        fits = lambda sel: pg.evaluate("(s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }", sel)
        bad = []
        if not fits('#btn-play'): # allowed only if the card scrolls to it
            pg.locator('#btn-play').scroll_into_view_if_needed()
            if not fits('#btn-play'): bad.append('PLAY unreachable')
        pg.evaluate("() => { window.__ddg.sim.setAiCount(3); window.__ddg.sim.beginTutorial() }"); pg.tap('#btn-play'); pg.wait_for_timeout(300)
        # worst case: every number long, every panel showing
        pg.evaluate("""() => { const d = window.__ddg, s = d.sim; d.progress.data.endlessRecords.normal = 12345; s.time = 3599.9; s.distance = 12344; s.cookiesCollected = 88;
            s.step = () => {}; s.surprises.current = { kind: 'reach', phase: 'warn', timer: 0.8, dir: 1 }; }"""); pg.wait_for_timeout(500)
        bad += pg.evaluate(OVERLAP, HUD)
        pg.evaluate("() => { const s = window.__ddg.sim; s.surprises.current = null; s.grandma.line = 'I ordered a carry, not a rocket!'; s.grandma.lineTimer = 99 }"); pg.wait_for_timeout(400)
        bad += ['speech ' + x for x in pg.evaluate(OVERLAP, ['#speech', '#top-center', '#rage-face', '#t-pause'])]
        if (w, h) in ((320, 568), (390, 844), (844, 390)): shot(pg, f'phone_{w}x{h}_busy')
        pg.evaluate("() => { const s = window.__ddg.sim; s.surprises.current = null; s.skipTutorial(); s.players.forEach((p, i) => { p.handle = ['RL','FR','RR','FL'][i]; p.grip = 0.2 }); s.grandma.emergency = true; s.grandma.emergencyTimer = 1 }"); pg.wait_for_timeout(400)
        bad += ['SOS ' + x for x in pg.evaluate(OVERLAP, SOS)]
        if (w, h) in ((320, 568), (390, 844), (844, 390)): shot(pg, f'phone_{w}x{h}_emergency')
        small = pg.evaluate("() => [...document.querySelectorAll('.tbtn, #t-pause')].filter(b => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height) < 44).map(b => b.id)")
        if small: bad.append(f'touch targets under 44 px: {small}')
        pg.evaluate("() => { const s = window.__ddg.sim; s.lastDrop = { cause: 'lostGrip', playerId: 1, missedCatch: true, tilt: 30 }; s.events.emit('failed', { message: 'DELIVERY UNSUCCESSFUL!', drop: s.lastDrop }) }"); pg.wait_for_timeout(250)
        if not fits('#btn-retry'): bad.append('RETRY not on screen')
        if (w, h) == (390, 844): shot(pg, 'phone_drop')
        check(not bad, f'{w}×{h}: nothing overlaps or leaves the screen' + (f' — {bad}' if bad else ''))
        pg.context.close()
    browser.close()

httpd.shutdown()
print('console errors:', errors)
check(not errors, 'no console errors')
print('FIRST-TIME E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
