"""
Browser checks for the Blender Grandma (grandma.glb).
Usage:  npm run build && npm run build:single && python3 tests/e2e/grandma.py [--shots DIR]
Covers: GLB loads and replaces the procedural Grandma; moods drive face + body clips; sneeze / wake-up
one-shots; tantrum slipper; wig pops off (bald fringe shows, flying wig uses the GLB mesh) and comes
back; a real drop (model follows the fallen body); Story + Endless; procedural fallback when the GLB
is blocked; mobile viewport; single-file build; multiplayer (client mirrors the host's Grandma).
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
serve('dist', 4185)
serve('dist-single', 4186)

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

def shot(page, name, close=True):
    """Full frame + a 3x crop around Grandma (the normal gameplay camera is far away)."""
    if not SHOTS: return
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))
    if close:
        v = page.evaluate(PROJECT)
        if v:
            w, h = page.viewport_size['width'], page.viewport_size['height']
            x, y = max(0, min(w - 240, v['x'] - 120)), max(0, min(h - 240, v['y'] - 90))
            page.screenshot(path=os.path.join(SHOTS, name + '_close.png'), clip={'x': x, 'y': y, 'width': 240, 'height': 240})

PROJECT = """() => { const r = window.__ddg.renderer; const p = r.grandmaHeadWorld.clone().project(r.camera);
  return p.z < 1 ? { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight } : null }"""
INFO = """() => { const r = window.__ddg.renderer, G = r.glbGrandma, s = window.__ddg.sim;
  return { glb: !!G, base: G ? G.animator.baseClip : null, one: G ? G.animator.oneShotClip : null,
    angry: G ? G.animator.weight('Angry') : 0, happy: G ? G.animator.weight('Happy') : 0, sleepy: G ? G.animator.weight('Sleepy') : 0,
    procVisible: r.grandma.root.visible, wig: G ? G.wig.visible : null, bald: G && G.bald ? G.bald.visible : null,
    loose: r.looseWig.visible, slipper: G && G.slipper ? G.slipper.visible : null, zzz: r.grandma.zzz.visible,
    fallen: s.grandma.fallen, mood: s.grandma.mood, phase: s.phase } }"""
# Force gameplay state after every sim step, so the renderer sees it (visual checks only)
FORCE = """() => { const s = window.__ddg.sim; if (s.__forced) return; s.__forced = true; window.__force = {};
  const orig = s.step.bind(s);
  s.step = (inp) => { const r = orig(inp); const f = window.__force;
    if (f.mood) s.grandma.mood = f.mood;
    if (f.tantrum) s.tantrumTimer = 2;
    if ('surprise' in f) s.surprises.current = f.surprise ? { kind: f.surprise, phase: 'act', timer: 1, dir: 1 } : null;
    return r; } }"""
def force(page, **kw):
    kw.setdefault('surprise', None)  # clear any forced surprise unless one is asked for
    page.evaluate("(f) => { window.__force = f }", kw)

def start(page, url, route=None):
    page.goto(url)
    page.wait_for_function('window.__ddg !== undefined', timeout=60000)
    if route: pick(page, 'route', route)
    page.click('#btn-play')
    page.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
    page.wait_for_timeout(600)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
                                      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    def page_for(**kw):
        pg = browser.new_page(**kw)
        pg.add_init_script(RETURNING)
        pg.on('pageerror', lambda e: errors.append(str(e)))
        return pg

    # ── Endless, desktop: states ──
    print('# Endless (desktop)')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4185/index.html', 'endless')
    i = pg.evaluate(INFO)
    check(i['glb'] and not i['procVisible'], 'Blender Grandma replaces the procedural one')
    check(i['base'] == 'Idle_Seated', f"calm → Idle_Seated ({i['base']})")
    check(i['bald'] is False and i['slipper'] is False, 'bald fringe and tantrum slipper start hidden')
    shot(pg, 'g01_endless_seated')
    pg.evaluate(FORCE)
    for mood, clip, key in (('HAPPY', 'Idle_Seated', 'happy'), ('CELEBRATING', 'Cheer', None), ('ANGRY', 'Angry', 'angry'), ('SCARED', 'Brace', None)):
        force(pg, mood=mood)
        good = until(pg, f"() => window.__ddg.renderer.glbGrandma.animator.baseClip === '{clip}'", 6)
        pg.wait_for_timeout(500)
        i = pg.evaluate(INFO)
        check(good, f'{mood} → {clip} ({i["base"]})')
        if key: check(i[key] > 0.8, f'{mood} face shape key {key} = {i[key]:.2f}')
        shot(pg, f'g02_{mood.lower()}')
    force(pg, surprise='sneeze')
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.animator.oneShotClip === 'Sneeze'", 6), 'sneeze surprise → Sneeze one-shot')
    pg.wait_for_timeout(300); shot(pg, 'g03_sneeze')
    force(pg, mood='SLEEPING')
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.animator.baseClip === 'Sleep'", 6), 'SLEEPING → Sleep')
    pg.wait_for_timeout(800)
    i = pg.evaluate(INFO); check(i['zzz'] and i['sleepy'] > 0.8, f"sleeping: zzz shown ({i['zzz']}), Sleepy face ({i['sleepy']:.2f})")
    shot(pg, 'g04_sleep')
    force(pg)
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.animator.oneShotClip === 'WakeUp'", 6), 'waking up → WakeUp one-shot')
    force(pg, tantrum=True)
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.slipper.visible", 6), 'tantrum → slipper in her hand')
    pg.wait_for_timeout(400); shot(pg, 'g05_tantrum')
    force(pg)
    pg.wait_for_function("window.__ddg.sim.tantrumTimer <= 0", timeout=10000)
    # wig pops off, then a player brings it back
    pg.evaluate("() => window.__ddg.sim.popWig()")
    pg.wait_for_timeout(150)  # look straight away: a bot teammate can fetch the wig within a second
    i = pg.evaluate(INFO)
    check(i['wig'] is False and i['bald'] is True and i['loose'], f"wig off: wig hidden, bald fringe shown, flying wig drawn ({i['wig']}, {i['bald']}, {i['loose']}, on={pg.evaluate('() => window.__ddg.sim.wig.on')})")
    check(pg.evaluate("() => window.__ddg.renderer.looseWig.children[0].geometry === window.__ddg.renderer.glbGrandma.wig.geometry"), 'flying wig uses the GLB wig mesh')
    shot(pg, 'g06_wig_off')
    pg.wait_for_timeout(1200)
    # walk the player onto the wig (a bot teammate may already have fetched it)
    pg.evaluate("""() => { const s = window.__ddg.sim; if (!s.wig.body) return; const w = s.wig.body.translation(); s.human.body.setTranslation({x: w.x, y: 0.8, z: w.z}, true) }""")
    check(until(pg, "() => window.__ddg.sim.wig.on", 8), 'wig rescued')
    i = pg.evaluate(INFO); check(i['wig'] and not i['bald'] and not i['loose'], 'wig back on, bald fringe hidden again')
    pg.close()

    # a real drop on a fresh run: the model follows the fallen body
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4185/index.html', 'endless')
    pg.keyboard.press('KeyE')
    pg.wait_for_function('window.__ddg.sim.carriers().length === 2 && window.__ddg.sim.chair.translation().y > 0.85', timeout=20000)
    pg.evaluate("() => { window.__ddg.sim.chair.applyTorqueImpulse({x:0,y:0,z:700}, true) }")
    check(until(pg, "() => window.__ddg.sim.grandma.fallen", 8), 'Grandma falls off the chair')
    pg.wait_for_timeout(400)
    d = pg.evaluate("""() => { const r = window.__ddg.renderer, s = window.__ddg.sim, b = s.grandma.body.translation(), o = r.glbGrandma.inst.object.position;
      return Math.hypot(o.x - b.x, o.y + 0.35 - b.y, o.z - b.z) }""")
    check(d < 0.4, f'model follows the fallen body ({d:.2f} m)')
    check(pg.evaluate(INFO)['base'] == 'Brace', 'falling → Brace')
    shot(pg, 'g07_fallen')
    pg.close()

    # ── Story ──
    print('# Story')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4185/index.html', 'story')
    i = pg.evaluate(INFO); check(i['glb'] and i['base'] == 'Idle_Seated', 'Story: Blender Grandma seated')
    shot(pg, 'g08_story')
    pg.close()

    # ── fallback: GLB blocked ──
    print('# Fallback')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    pg.route('**/*.glb', lambda route: route.abort())
    start(pg, 'http://127.0.0.1:4185/index.html', 'endless')
    i = pg.evaluate(INFO); check(not i['glb'] and i['procVisible'], 'GLB blocked → procedural Grandma')
    shot(pg, 'g09_fallback_procedural')
    pg.close()

    # ── mobile ──
    print('# Mobile')
    pg = page_for(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    pg.goto('http://127.0.0.1:4185/index.html')
    pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    pg.tap('#btn-play')
    pg.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
    pg.wait_for_timeout(800)
    i = pg.evaluate(INFO); check(i['glb'], 'mobile: Blender Grandma')
    shot(pg, 'g10_mobile')
    pg.close()

    # ── single-file build ──
    print('# Single-file build')
    pg = page_for(viewport={'width': 960, 'height': 540})
    start(pg, 'http://127.0.0.1:4186/index.html', 'endless')
    check(pg.evaluate(INFO)['glb'], 'single-file build: inlined GLB loads')
    pg.close()

    # ── multiplayer (local test network) ──
    print('# Multiplayer')
    ctx = browser.new_context(viewport={'width': 960, 'height': 540})
    ctx.add_init_script(RETURNING)
    A, B = ctx.new_page(), ctx.new_page()
    for x in (A, B): x.on('pageerror', lambda e: errors.append(str(e)))
    A.goto('http://127.0.0.1:4185/index.html?net=local')
    A.wait_for_function('window.__ddg !== undefined', timeout=60000)
    A.click('#btn-online'); A.click('#btn-create')
    A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=10000)
    code = A.inner_text('#room-code').strip().lower()
    B.goto(f'http://127.0.0.1:4185/index.html?net=local&room={code}')
    B.wait_for_function("window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2", timeout=20000)
    B.click('#btn-ready')
    A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=10000)
    A.click('#btn-start')
    B.wait_for_function("window.__ddg.match.started", timeout=10000)
    A.bring_to_front(); A.wait_for_timeout(800)
    check(A.evaluate(INFO)['glb'] and B.evaluate(INFO)['glb'], 'host and client both draw the Blender Grandma')
    A.evaluate(FORCE); force(A, mood='ANGRY')
    check(until(B, "() => window.__ddg.renderer.glbGrandma.animator.baseClip === 'Angry'", 10), "client mirrors the host's angry Grandma (mood via snapshots)")
    shot(B, 'g11_multiplayer_client')
    ctx.close()
    browser.close()

real = [e for e in errors if 'deliberate' not in e]
check(not real, f'no page errors {real[:3]}')
print('GRANDMA E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
