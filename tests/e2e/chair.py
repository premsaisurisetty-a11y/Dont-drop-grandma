"""
Browser checks for the Blender carrying chair (chair.glb).
Usage:  npm run build && npm run build:single && python3 tests/e2e/chair.py [--shots DIR]
Covers: GLB replaces the procedural chair inside the same physics-driven group; grips line up with
the simulation's handle points; grip feedback (free / grabbable / held in team colour / low grip /
emergency); checkpoint reset; a real tip-over; Story + Endless; procedural fallback when the GLB is
blocked; mobile; single-file build; multiplayer (the client sees the host's held grip in its colour).
"""
import functools, http.server, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick  # not a first-time player: no tutorial (tests/e2e/firsttime.py covers it)

HERE = os.path.dirname(__file__)
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.glb': 'model/gltf-binary'}

socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
def serve(folder, port):
    h = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=os.path.abspath(os.path.join(HERE, '..', '..', folder))))
    threading.Thread(target=h.serve_forever, daemon=True).start()
serve('dist', 4187)
serve('dist-single', 4188)

errors, ok = [], True
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg)
    if not cond: ok = False

def until(page, js, timeout_s=15, every_ms=150):
    # it returns the moment the state is there, so patience costs nothing; slow machines draw 2 frames a second
    timeout_s = max(timeout_s, 45)
    import time
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        page.wait_for_timeout(every_ms)
    return False

PROJECT = """() => { const r = window.__ddg.renderer; const p = r.chair.position.clone().project(r.camera);
  return p.z < 1 ? { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight } : null }"""
def shot(page, name, close=True):
    if not SHOTS: return
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))
    v = page.evaluate(PROJECT) if close else None
    if v:
        w, h = page.viewport_size['width'], page.viewport_size['height']
        x, y = max(0, min(w - 320, v['x'] - 160)), max(0, min(h - 260, v['y'] - 160))
        page.screenshot(path=os.path.join(SHOTS, name + '_close.png'), clip={'x': x, 'y': y, 'width': 320, 'height': 260})

INFO = """() => { const r = window.__ddg.renderer, C = r.glbChair, s = window.__ddg.sim;
  const grips = {}; if (C) for (const [id, m] of C.grips) grips[id] = { state: m.userData.state, color: m.color.getHex() };
  return { glb: !!C, procHidden: r.chair.children.filter(c => !C || c !== C.inst.object).every(c => !c.visible),
    parented: !!C && C.inst.object.parent === r.chair, grips, phase: s.phase, fallen: s.grandma.fallen } }"""
ALIGN = """() => { const r = window.__ddg.renderer, s = window.__ddg.sim, C = r.glbChair, THREE_V = r.chair.position.constructor;
  let worst = 0; for (const h of ['FL','FR','RL','RR']) { const g = C.inst.object.getObjectByName('grip_' + h);
    g.geometry.computeBoundingBox(); const c = g.geometry.boundingBox.getCenter(new THREE_V()); g.localToWorld(c);
    const w = s.handleWorld(h); worst = Math.max(worst, Math.hypot(c.x - w.x, c.y - w.y, c.z - w.z)); } return worst }"""
FORCE = """() => { const s = window.__ddg.sim; if (s.__forced) return; s.__forced = true; window.__force = {};
  const orig = s.step.bind(s);
  s.step = (inp) => { const r = orig(inp); const f = window.__force;
    if (f.lowGrip) s.human.grip = 0.1;
    if (f.emergency && s.phase === 'playing') { s.grandma.slip = 1; s.grandma.emergency = true; s.grandma.emergencyTimer = s.emergencyWindow } // countdown held open, or she falls at once
    return r; } }"""

def start(page, url, route=None, tap=False):
    page.goto(url)
    page.wait_for_function('window.__ddg !== undefined', timeout=60000)
    if route: pick(page, 'route', route)
    (page.tap if tap else page.click)('#btn-play')
    page.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
    page.wait_for_timeout(700)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
                                      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    def page_for(**kw):
        pg = browser.new_page(**kw)
        pg.add_init_script(RETURNING)
        pg.on('pageerror', lambda e: errors.append(str(e)))
        return pg

    print('# Endless (desktop)')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4187/index.html', 'endless')
    i = pg.evaluate(INFO)
    check(i['glb'] and i['parented'] and i['procHidden'], 'Blender chair replaces the procedural one inside the physics-driven chair group')
    d = pg.evaluate(ALIGN); check(d < 0.02, f'all four grips sit on the simulation handle points (worst {d * 100:.1f} cm)')
    check(any(g['state'] == 'grabbable' for g in i['grips'].values()), 'a free grip near you glows (grab location)')
    shot(pg, 'c01_endless_start')
    pg.keyboard.press('KeyE')
    check(until(pg, "() => window.__ddg.sim.carriers().length === 2", 15), 'you and the bot grab handles')
    pg.wait_for_timeout(400)
    i = pg.evaluate(INFO)
    held = {k: v for k, v in i['grips'].items() if v['state'] == 'held'}
    check(len(held) == 2 and all(v['color'] != 0xffffff for v in held.values()), f'held grips take the holders\' team colours {held}')
    mine = pg.evaluate("() => window.__ddg.sim.human.handle")
    pg.evaluate(FORCE)
    pg.evaluate("() => { window.__force = { lowGrip: true } }")
    check(until(pg, f"() => window.__ddg.renderer.glbChair.grips.get('{mine}').userData.state === 'lowGrip'", 6), 'your grip flashes red when it is low')
    shot(pg, 'c02_low_grip')
    pg.evaluate("() => { window.__force = { emergency: true } }")
    check(until(pg, "() => [...window.__ddg.renderer.glbChair.grips.values()].some(m => m.userData.state === 'emergency')", 6), 'emergency window: held grips pulse amber')
    shot(pg, 'c03_emergency')
    pg.evaluate("() => { window.__force = {} }")
    pg.wait_for_timeout(300)
    # walk a little, then a checkpoint reset
    pg.keyboard.down('KeyW'); pg.wait_for_timeout(1500); pg.keyboard.up('KeyW')
    shot(pg, 'c04_carrying')
    pg.evaluate("() => window.__ddg.sim.restartFromCheckpoint()")
    pg.wait_for_timeout(600)
    i = pg.evaluate(INFO); d = pg.evaluate(ALIGN)
    check(i['glb'] and i['phase'] in ('playing', 'ready') and d < 0.02, f'checkpoint reset keeps the Blender chair aligned ({d * 100:.1f} cm)')
    pg.close()

    print('# Tip-over')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4187/index.html', 'endless')
    pg.keyboard.press('KeyE')
    pg.wait_for_function('window.__ddg.sim.carriers().length === 2 && window.__ddg.sim.chair.translation().y > 0.85', timeout=20000)
    pg.evaluate("() => { window.__ddg.sim.chair.applyTorqueImpulse({x:0,y:0,z:700}, true) }")
    check(until(pg, "() => window.__ddg.sim.grandma.fallen", 8), 'chair tips and Grandma falls')
    pg.wait_for_timeout(300)
    tilt = pg.evaluate("() => { const q = window.__ddg.renderer.chair.quaternion; return 2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180 / Math.PI }")
    check(tilt > 20, f'the Blender chair tilts with the physics body ({tilt:.0f}°)')
    shot(pg, 'c05_tipped')
    pg.close()

    print('# Story')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4187/index.html', 'story')
    check(pg.evaluate(INFO)['glb'], 'Story: Blender chair')
    shot(pg, 'c06_story')
    pg.close()

    print('# Fallback + comparison')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    pg.route('**/chair-*.glb', lambda route: route.abort())
    start(pg, 'http://127.0.0.1:4187/index.html', 'endless')
    i = pg.evaluate(INFO)
    check(not i['glb'] and all(c for c in pg.evaluate("() => window.__ddg.renderer.chair.children.map(c => c.visible)")), 'chair GLB blocked → procedural chair')
    shot(pg, 'c07_fallback_procedural')
    pg.close()

    print('# Mobile')
    pg = page_for(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    start(pg, 'http://127.0.0.1:4187/index.html', tap=True)
    check(pg.evaluate(INFO)['glb'], 'mobile: Blender chair')
    shot(pg, 'c08_mobile')
    pg.close()

    print('# Single-file build')
    pg = page_for(viewport={'width': 960, 'height': 540})
    start(pg, 'http://127.0.0.1:4188/index.html', 'endless')
    check(pg.evaluate(INFO)['glb'] and pg.evaluate(ALIGN) < 0.02, 'single-file build: inlined chair GLB, grips aligned')
    pg.close()

    print('# Multiplayer')
    ctx = browser.new_context(viewport={'width': 960, 'height': 540})
    ctx.add_init_script(RETURNING)
    A, B = ctx.new_page(), ctx.new_page()
    for x in (A, B): x.on('pageerror', lambda e: errors.append(str(e)))
    A.goto('http://127.0.0.1:4187/index.html?net=local')
    A.wait_for_function('window.__ddg !== undefined', timeout=60000)
    A.click('#btn-online'); A.click('#btn-create')
    A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=10000)
    code = A.inner_text('#room-code').strip().lower()
    B.goto(f'http://127.0.0.1:4187/index.html?net=local&room={code}')
    B.wait_for_function("window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2", timeout=20000)
    B.click('#btn-ready')
    A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=10000)
    A.click('#btn-start')
    B.wait_for_function("window.__ddg.match.started", timeout=10000)
    A.bring_to_front(); A.wait_for_timeout(600)
    check(A.evaluate(INFO)['glb'] and B.evaluate(INFO)['glb'], 'host and client both draw the Blender chair')
    # co-op matches start with everyone already holding a handle
    check(until(A, "() => !!window.__ddg.sim.human.handle", 10), 'host is holding a handle')
    h = A.evaluate("() => window.__ddg.sim.human.handle")
    check(until(B, f"() => window.__ddg.renderer.glbChair.grips.get('{h}').userData.state === 'held'", 10), f"client sees the host's grip {h} held in the host's colour")
    shot(B, 'c09_multiplayer_client')
    ctx.close()
    browser.close()

real = [e for e in errors if 'deliberate' not in e]
check(not real, f'no page errors {real[:3]}')
print('CHAIR E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
