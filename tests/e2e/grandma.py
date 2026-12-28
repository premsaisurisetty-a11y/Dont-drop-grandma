"""
Browser checks for the Blender Grandma (grandma.glb).
Usage:  npm run build && npm run build:single && python3 tests/e2e/grandma.py [--shots DIR]
Covers: GLB loads and replaces the procedural Grandma; moods drive face + body clips; sneeze / wake-up
one-shots; tantrum slipper; wig pops off (watched picture by picture: bald fringe shows, flying wig uses the
GLB mesh, is a thing of its own) and comes back, fetched by a bot or by the player; a real drop (model follows the fallen body); Story + Endless; procedural fallback when the GLB
is blocked; mobile viewport; single-file build; multiplayer (client mirrors the host's Grandma).
"""
import functools, http.server, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick  # not a first-time player: no tutorial (tests/e2e/firsttime.py covers it)
from states import RECORD, drawn, events, until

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

# Look at the wig in every picture, right after the game has drawn it. A bot may bring it back within a second, and a slow
# machine may draw only one picture in that time: whatever was drawn while it was off is all there is to see, and all of it counts.
WATCH_WIG = """() => { if (window.__wigs) return; window.__wigs = []; const d = window.__ddg, s = d.sim, r = d.renderer, G = r.glbGrandma;
  const look = () => { requestAnimationFrame(look); const o = r.looseWig.position, c = s.chair.translation(), b = s.wig.body && s.wig.body.translation();
    window.__wigs.push({ on: s.wig.on, wig: G.wig.visible, bald: G.bald.visible, loose: r.looseWig.visible, own: !!s.wig.body && s.wig.body.handle !== s.chair.handle,
      fromHead: b ? Math.hypot(b.x - c.x, b.y - c.y - 1.1, b.z - c.z) : 0, drawnOff: b ? Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z) : 0 }) };
  requestAnimationFrame(look) }"""
def pop_wig(page):
    """Pops the wig and waits until a picture shows it off. Returns (those pictures, how it came back if it has already)."""
    for tries in range(8):
        n = page.evaluate("() => { window.__wigs.length = 0; const n = window.__events.length; window.__ddg.sim.popWig(); return n }")
        until(page, "() => window.__wigs.some(w => !w.on) || window.__ddg.sim.wig.on")
        off = [w for w in page.evaluate("() => window.__wigs") if not w['on']]
        back = [e['state'] for e in page.evaluate("(n) => window.__events.slice(n)", n) if e['type'] == 'wig' and e['state'] != 'off']
        if off: return off, back
        print(f'  (a bot had the wig back before a single picture was drawn: {back}; popping it again)')
    return [], []

def start(page, url, route=None):
    page.goto(url)
    page.wait_for_function('window.__ddg !== undefined', timeout=60000)
    if route: pick(page, 'route', route)
    page.click('#btn-play')
    until(page, "() => window.__ddg.sim.phase === 'playing' && window.__ddg.hud.current === null"); drawn(page, 3)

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
    pg.evaluate(RECORD); pg.evaluate(FORCE)
    for mood, clip, key in (('HAPPY', 'Idle_Seated', 'happy'), ('CELEBRATING', 'Cheer', None), ('ANGRY', 'Angry', 'angry'), ('SCARED', 'Brace', None)):
        force(pg, mood=mood)
        good = until(pg, f"() => window.__ddg.renderer.glbGrandma.animator.baseClip === '{clip}'")
        if key: until(pg, f"() => window.__ddg.renderer.glbGrandma.animator.weight('{key.capitalize()}') > 0.8", 20)
        i = pg.evaluate(INFO)
        check(good, f'{mood} → {clip} ({i["base"]})')
        if key: check(i[key] > 0.8, f'{mood} face shape key {key} = {i[key]:.2f}')
        drawn(pg)
        shot(pg, f'g02_{mood.lower()}')
    force(pg, surprise='sneeze')
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.animator.oneShotClip === 'Sneeze'"), 'sneeze surprise → Sneeze one-shot')
    drawn(pg); shot(pg, 'g03_sneeze')
    force(pg, mood='SLEEPING')
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.animator.baseClip === 'Sleep'"), 'SLEEPING → Sleep')
    until(pg, "() => window.__ddg.renderer.grandma.zzz.visible && window.__ddg.renderer.glbGrandma.animator.weight('Sleepy') > 0.8", 20)
    i = pg.evaluate(INFO); check(i['zzz'] and i['sleepy'] > 0.8, f"sleeping: zzz shown ({i['zzz']}), Sleepy face ({i['sleepy']:.2f})")
    shot(pg, 'g04_sleep')
    force(pg)
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.animator.oneShotClip === 'WakeUp'"), 'waking up → WakeUp one-shot')
    force(pg, tantrum=True)
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.slipper.visible"), 'tantrum → slipper in her hand')
    drawn(pg); shot(pg, 'g05_tantrum')
    force(pg)
    check(until(pg, "() => window.__ddg.sim.tantrumTimer <= 0"), 'the tantrum passes')
    # wig pops off, flies by itself, and comes back
    until(pg, "() => window.__ddg.sim.wig.on"); pg.evaluate(WATCH_WIG); drawn(pg)
    off, back = pop_wig(pg)
    i = off[0] if off else {'wig': None, 'bald': None, 'loose': None}
    check(bool(off) and all(w['wig'] is False and w['bald'] is True and w['loose'] for w in off), f"wig off: wig hidden, bald fringe shown, flying wig drawn ({i['wig']}, {i['bald']}, {i['loose']}, in all {len(off)} pictures so far)")
    check([e['state'] for e in events(pg, 'wig')].count('off') >= 1 and all(w['own'] for w in off), 'the simulation said so, and the wig has a body of its own')
    check(pg.evaluate("() => window.__ddg.renderer.looseWig.children[0].geometry === window.__ddg.renderer.glbGrandma.wig.geometry"), 'flying wig uses the GLB wig mesh')
    shot(pg, 'g06_wig_off')
    # it leaves her head, and what is drawn goes where the body goes (a bot may cut the flight short: then the next one is watched)
    far = 0
    for _ in range(8):
        until(pg, "() => window.__ddg.sim.wig.on || window.__wigs.some(w => w.fromHead > 0.5)")
        flight = [w for w in pg.evaluate("() => window.__wigs") if not w['on']]
        far = max([far] + [w['fromHead'] for w in flight])
        check(all(w['wig'] is False and w['bald'] is True and w['loose'] and w['drawnOff'] < 0.5 for w in flight), f'{len(flight)} more pictures: drawn where it flies, never on her head as well')
        if far > 0.5: break
        off, back = pop_wig(pg)
    check(far > 0.5, f'it flies off by itself ({far:.2f} m from her head)')
    # a teammate or the player brings it back
    pg.evaluate("""() => { const s = window.__ddg.sim; if (!s.wig.body) return; const w = s.wig.body.translation(); s.human.body.setTranslation({x: w.x, y: 0.8, z: w.z}, true) }""")
    check(until(pg, "() => window.__ddg.sim.wig.on"), 'wig rescued'); drawn(pg)
    i = pg.evaluate(INFO); check(i['wig'] and not i['bald'] and not i['loose'], 'wig back on, bald fringe hidden again')
    check(events(pg, 'wig')[-1]['state'] in ('back', 'rescued'), f"by {'the player' if events(pg, 'wig')[-1]['state'] == 'rescued' else 'a bot'}, not because time ran out")
    # and the player can always do it: the bots keep their distance this time
    before = pg.evaluate("() => window.__ddg.sim.wigRescues")
    pg.evaluate("""() => { const s = window.__ddg.sim; for (const p of s.players) if (p.isAI) { const t = p.body.translation(); p.body.setTranslation({ x: t.x + 3, y: t.y, z: t.z + 3 }, true) }
      s.popWig(); const w = s.wig.body.translation(); s.human.body.setTranslation({ x: w.x, y: 0.8, z: w.z }, true) }""")
    check(until(pg, f"() => window.__ddg.sim.wigRescues === {before + 1} && window.__ddg.sim.wig.on") and events(pg, 'wig')[-1]['state'] == 'rescued', 'the player fetches it: counted as a rescue'); drawn(pg)
    i = pg.evaluate(INFO); check(i['wig'] and not i['bald'] and not i['loose'], 'and it is back on her head')
    pg.close()

    # a real drop on a fresh run: the model follows the fallen body
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4185/index.html', 'endless')
    pg.keyboard.press('KeyE')
    check(until(pg, "() => window.__ddg.sim.carriers().length === 2 && window.__ddg.sim.chair.translation().y > 0.85"), 'carrying')
    pg.evaluate("() => { window.__ddg.sim.chair.applyTorqueImpulse({x:0,y:0,z:700}, true) }")
    check(until(pg, "() => window.__ddg.sim.grandma.fallen"), 'Grandma falls off the chair')
    check(until(pg, "() => window.__ddg.renderer.glbGrandma.animator.baseClip === 'Brace'"), 'falling → Brace'); drawn(pg)
    d = pg.evaluate("""() => { const r = window.__ddg.renderer, s = window.__ddg.sim, b = s.grandma.body.translation(), o = r.glbGrandma.inst.object.position;
      return Math.hypot(o.x - b.x, o.y + 0.35 - b.y, o.z - b.z) }""")
    check(d < 0.4, f'model follows the fallen body ({d:.2f} m)')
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
    until(pg, "() => window.__ddg.sim.phase === 'playing'"); drawn(pg, 3)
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
    A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=60000)
    code = A.inner_text('#room-code').strip().lower()
    B.goto(f'http://127.0.0.1:4185/index.html?net=local&room={code}')
    B.wait_for_function("window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2", timeout=60000)
    B.click('#btn-ready')
    A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=60000)
    A.click('#btn-start')
    B.wait_for_function("window.__ddg.match.started", timeout=60000)
    A.bring_to_front(); drawn(A); drawn(B)
    check(A.evaluate(INFO)['glb'] and B.evaluate(INFO)['glb'], 'host and client both draw the Blender Grandma')
    A.evaluate(FORCE); force(A, mood='ANGRY')
    check(until(B, "() => window.__ddg.renderer.glbGrandma.animator.baseClip === 'Angry'"), "client mirrors the host's angry Grandma (mood via snapshots)")
    shot(B, 'g11_multiplayer_client')
    ctx.close()
    browser.close()

real = [e for e in errors if 'deliberate' not in e]
check(not real, f'no page errors {real[:3]}')
print('GRANDMA E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
