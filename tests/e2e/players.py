"""
Browser checks for the four Blender carriers (carrier_0..3.glb + carrier_anims.glb).
Usage:  npm run build && npm run build:poki && npm run build:single && python3 tests/e2e/players.py [--shots DIR] [--video DIR]
Covers: the GLBs replace the procedural carriers for the human and every bot (solo with 1 and 3 AI);
slot = colour = character; own team material per carrier; floor markers; hands on the real handle
points while carrying, walking, sprinting, turning and in the emergency brace; grabbing and
releasing each of the four handles; sprint / jump / land / knock-down / recover clips; Story and
Endless; online multiplayer (client mirrors the host's carrier and hands) and bot replacement when a
player leaves; procedural fallback when the clips are blocked; mobile; normal, Poki and single-file
builds; draw calls / triangles with all four carriers + Grandma + chair.
"""
import functools, http.server, json, os, socketserver, sys, threading, time
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick  # not a first-time player: no tutorial (tests/e2e/firsttime.py covers it)

HERE = os.path.dirname(__file__)
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
VIDEO = sys.argv[sys.argv.index('--video') + 1] if '--video' in sys.argv else None

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.glb': 'model/gltf-binary'}

socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
def serve(folder, port):
    h = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=os.path.abspath(os.path.join(HERE, '..', '..', folder))))
    threading.Thread(target=h.serve_forever, daemon=True).start()
serve('dist', 4191)
serve('dist-poki', 4192)
serve('dist-single', 4193)

errors, ok = [], True
measures = {}
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg)
    if not cond: ok = False

def until(page, js, timeout_s=15, every_ms=120):
    # it returns the moment the state is there, so patience costs nothing; slow machines draw 2 frames a second
    timeout_s = max(timeout_s, 45)
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        page.wait_for_timeout(every_ms)
    return False

def frames(page, n):
    """Let the game draw n more frames, however long that takes on this machine."""
    page.evaluate("(n) => new Promise(done => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : done()); f() })", n)
def settled(page):
    """Wait until your character has finished turning (a teleport makes it swing round to the chair)."""
    page.evaluate("""() => new Promise(done => { const m = window.__ddg.renderer.players[0].root; let last = NaN, still = 0, k = 0;
      const f = () => { still = Math.abs(m.rotation.y - last) < 0.003 ? still + 1 : 0; last = m.rotation.y; still >= 3 || ++k > 600 ? done() : requestAnimationFrame(f) }; f() })""")

# Writes down what your character does, frame by frame and step by step, so that nothing depends on
# looking at the right moment: `clips` is every change of clip, `jumps` counts real take-offs.
WATCH = """() => { const d = window.__ddg, s = d.sim, me = s.human; if (window.__w) return; const w = window.__w = { clips: [], jumps: 0 };
  const step = s.step.bind(s); s.step = (i) => { const before = me.jumpTimer; const r = step(i); if (me.jumpTimer > before) w.jumps++; return r };
  let base, shot; const f = () => { const a = d.renderer.glbPlayers[0].animator;
    if (a.currentBase !== base) w.clips.push(base = a.currentBase);
    if (a.currentOneShot !== shot) { shot = a.currentOneShot; if (shot) w.clips.push(shot) }
    requestAnimationFrame(f) }; f() }"""
# on the ground, on their feet, able to jump, nothing playing
READY = """() => { const p = window.__ddg.sim.human, a = window.__ddg.renderer.glbPlayers[0].animator;
  return p.onGround && p.jumpTimer <= 0 && p.stun <= 0 && Math.abs(p.body.linvel().y) < 0.05 && a.currentBase === 'Idle' && !a.currentOneShot }"""
# a tap that is over before the next frame can look at the keyboard: the worst case on a slow device
SAME_FRAME_TAP = "() => { for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { code: 'Space', bubbles: true, cancelable: true })) }"
def played(page, *clips, timeout_s=30):
    """True once these clips have all played, in this order, since the log was last cleared."""
    return until(page, "() => { let i = 0; for (const c of window.__w.clips) if (c === %s[i]) i++; return i === %d }" % (json.dumps(clips), len(clips)), timeout_s, 30)
def fresh_log(page): page.evaluate("() => { window.__w.clips.length = 0; window.__w.jumps = 0 }")

FOCUS = """() => { const r = window.__ddg.renderer, s = window.__ddg.sim; const p = s.human.track.p;
  const v = { x: p.x, y: p.y, z: p.z }; const c = r.camera.position.clone().set(v.x, v.y, v.z).project(r.camera);
  return c.z < 1 ? { x: (c.x + 1) / 2 * innerWidth, y: (1 - c.y) / 2 * innerHeight } : null }"""
def shot(page, name, close=True):
    if not SHOTS: return
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))
    v = page.evaluate(FOCUS) if close else None
    if v:
        w, h = page.viewport_size['width'], page.viewport_size['height']
        x, y = max(0, min(w - 360, v['x'] - 180)), max(0, min(h - 300, v['y'] - 170))
        page.screenshot(path=os.path.join(SHOTS, name + '_close.png'), clip={'x': x, 'y': y, 'width': 360, 'height': 300})

# what the renderer shows for every player
INFO = """() => { const r = window.__ddg.renderer, s = window.__ddg.sim;
  return s.players.map((p, i) => { const g = r.glbPlayers[i], a = g && g.animator;
    return { id: p.id, glb: !!g, slot: g ? g.slot : -1, model: g ? g.inst.object.userData.assetId : null,
      parented: !!g && g.inst.object.parent === r.players[i].root, procHidden: !r.players[i].body.visible,
      team: a && a.teamMaterial ? a.teamMaterial.color.getHex() : null, color: p.color,
      base: a ? a.currentBase : null, shot: a ? a.currentOneShot : null, ik: a ? a.ikWeight : 0,
      err: a ? Math.max(...a.handError) : null, handle: p.handle, marker: r.teamMarkers[i].userData.shape,
      markerVisible: r.teamMarkers[i].visible } }) }"""
# everybody's hands have finished moving onto the handles
IK_ON = "() => window.__ddg.renderer.glbPlayers.every(g => g.animator.ikWeight > 0.95)"
# Wrist-to-grip distance from the actual bones to the handle point on the chair as drawn (the chair
# group follows the interpolated simulation pose), plus how far the physics tether is stretched.
# Hands stay on the grip within the tether's normal slack; beyond it (a carrier pulling away, heading
# for the 1.6 m rip-out) the arms are drawn at full stretch towards the handle.
SLACK = 0.3  # sim stretch (hand target -> handle, m) covered by the reach assist
HANDS = """() => { const r = window.__ddg.renderer, s = window.__ddg.sim, V = r.chair.position.constructor;
  const out = []; s.players.forEach((p, i) => { const g = r.glbPlayers[i]; if (!g || !p.handle) return;
    const l = s.handleLocal(p.handle); const h = r.chair.localToWorld(new V(l.x, 0, l.z)); let worst = 0;
    for (const side of ['L', 'R']) { const w = g.inst.object.getObjectByName('hand_' + side).getWorldPosition(new V());
      worst = Math.max(worst, w.distanceTo(h)); }
    out.push({ i, handle: p.handle, worst, err: Math.max(...g.animator.handError), ik: g.animator.ikWeight, stretch: p.stretch }); });
  return out }"""

def start(page, url, route=None, team=None, tap=False):
    page.goto(url)
    page.wait_for_function('window.__ddg !== undefined', timeout=60000)
    if route: pick(page, 'route', route)
    if team: (page.tap if tap else page.click)(f'#team-chips .chip[data-ai="{team}"]')
    (page.tap if tap else page.click)('#btn-play')
    page.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
    page.wait_for_function("window.__ddg.sim.players.every((p, i) => window.__ddg.renderer.glbPlayers[i])", timeout=20000)
    frames(page, 4)

stretched = {'frames': 0, 'beyond': 0}
def sample_hands(page, seconds, every_ms=100):
    """Worst IK error and wrist-to-grip distance over a stretch of play (frames with full IK whose
    tether is within the normal slack); frames beyond it are counted separately."""
    worst_err, worst_dist, n = 0.0, 0.0, 0
    t0 = time.time()
    while time.time() - t0 < seconds:
        for h in page.evaluate(HANDS):
            if h['ik'] <= 0.95: continue
            stretched['frames'] += 1
            if h['stretch'] > SLACK:
                stretched['beyond'] += 1
                continue
            worst_err = max(worst_err, h['err']); worst_dist = max(worst_dist, h['worst']); n += 1
        page.wait_for_timeout(every_ms)
    return worst_err, worst_dist, n

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
                                      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    def page_for(video=False, **kw):
        if video and VIDEO:
            ctx = browser.new_context(record_video_dir=VIDEO, record_video_size=kw.get('viewport', {'width': 1280, 'height': 720}), **kw)
            ctx.add_init_script(RETURNING)
            pg = ctx.new_page()
        else:
            pg = browser.new_page(**kw)
            pg.add_init_script(RETURNING)
        pg.on('pageerror', lambda e: errors.append(str(e)))
        return pg

    print('# Solo + 1 AI (Endless)')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4191/index.html', 'endless', team=1)
    info = pg.evaluate(INFO)
    check(len(info) == 2 and all(x['glb'] and x['parented'] and x['procHidden'] for x in info), 'you and the bot are Blender carriers inside the physics-driven player roots')
    check([x['model'] for x in info] == ['carrier_0', 'carrier_1'], f"slot = character: {[x['model'] for x in info]}")
    check(all(x['team'] == x['color'] for x in info), 'each carrier wears its own team colour')
    check([x['marker'] for x in info] == ['triangle', 'circle'] and all(x['markerVisible'] for x in info), 'floor markers: a shape per slot, not just colour')
    shot(pg, 'p01_duo_start')
    pg.keyboard.press('KeyE')
    check(until(pg, "() => window.__ddg.sim.carriers().length === 2", 15), 'both grab handles')
    check(until(pg, "() => window.__ddg.renderer.glbPlayers.every(g => g.animator.ikWeight > 0.95)", 5), 'hands blend onto the handles (IK on)')
    e, d, n = sample_hands(pg, 1.0)
    check(n > 0 and e < 0.03, f'standing: wrists on the grips (IK error ≤ {e * 100:.1f} cm, wrist-handle ≤ {d * 100:.1f} cm, {n} samples)')
    measures['duo_idle'] = [e, d]
    shot(pg, 'p02_duo_holding')
    pg.close()

    print('# Squad: solo + 3 AI, carrying, sprinting, turning, emergency (Endless)')
    pg = page_for(video=True, viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4191/index.html', 'endless', team=3)
    info = pg.evaluate(INFO)
    check(len(info) == 4 and [x['model'] for x in info] == ['carrier_0', 'carrier_1', 'carrier_2', 'carrier_3'], 'all four characters, in slot order')
    check(len({x['team'] for x in info}) == 4 and all(x['team'] == x['color'] for x in info), 'four different team colours, no shared team material')
    check(len({x['marker'] for x in info}) == 4, 'four different marker shapes')
    shot(pg, 'p03_squad_start')
    pg.keyboard.press('KeyE')
    check(until(pg, "() => window.__ddg.sim.carriers().length === 4", 20), 'all four holding the chair')
    until(pg, IK_ON, 20)
    e, d, n = sample_hands(pg, 1.0)
    check(n > 0 and e < 0.03, f'all four: wrists on the grips (≤ {e * 100:.1f} cm)')
    shot(pg, 'p04_squad_holding')
    stats = pg.evaluate("() => { const r = window.__ddg.renderer.renderer; return { calls: r.info.render.calls, tris: r.info.render.triangles, geos: r.info.memory.geometries, tex: r.info.memory.textures } }")
    measures['squad_render_info'] = stats
    # forward walk
    pg.keyboard.down('KeyW')
    check(until(pg, "() => window.__ddg.renderer.glbPlayers.some(g => g.animator.currentBase === 'Carry_Walk')", 5), 'carrying forward plays Carry_Walk')
    e, d, n = sample_hands(pg, 1.5)
    check(n > 0 and e < 0.03, f'walking: hands stay on the grips (≤ {e * 100:.1f} cm, wrist-handle ≤ {d * 100:.1f} cm)')
    measures['walk'] = [e, d]
    shot(pg, 'p05_carry_walk')
    # sprint + turn
    pg.keyboard.down('ShiftLeft'); pg.keyboard.down('KeyA')
    check(until(pg, "() => window.__ddg.renderer.glbPlayers.some(g => g.animator.currentBase === 'Carry_Run')", 6), 'sprinting with the chair plays Carry_Run')
    e, d, n = sample_hands(pg, 1.5)
    check(n > 0 and e < 0.03, f'sprinting + turning: hands stay on the grips (≤ {e * 100:.1f} cm)')
    measures['sprint_turn'] = [e, d]
    shot(pg, 'p06_carry_sprint_turn')
    pg.keyboard.up('KeyA'); pg.keyboard.down('KeyD')
    frames(pg, 4)
    # change direction: walk backwards
    pg.keyboard.up('KeyD'); pg.keyboard.up('ShiftLeft'); pg.keyboard.up('KeyW'); pg.keyboard.down('KeyS')
    e, d, n = sample_hands(pg, 1.2)
    check(n > 0 and e < 0.03, f'backwards / direction change: hands stay on the grips (≤ {e * 100:.1f} cm)')
    measures['backwards'] = [e, d]
    pg.keyboard.up('KeyS')
    # emergency: brace pose, hands still on the grips while the chair tilts. The countdown is held open: setting
    # only the flag leaves it at zero, and then she falls at once and this looks at a chair hitting the floor.
    pg.evaluate("""() => { const s = window.__ddg.sim; if (s.__forced) return; s.__forced = true; window.__force = {};
      const orig = s.step.bind(s); s.step = (inp) => { const r = orig(inp); const g = s.grandma;
        if (window.__force.emergency && s.phase === 'playing') { g.slip = 1; g.emergency = true; g.emergencyTimer = s.emergencyWindow } return r; } }""")
    pg.evaluate("() => { window.__force = { emergency: true }; window.__ddg.sim.chair.applyTorqueImpulse({x: 40, y: 0, z: 25}, true) }")
    check(until(pg, "() => window.__ddg.renderer.glbPlayers.some(g => g.animator.currentBase === 'Brace')", 5), 'emergency: carriers brace')
    e, d, n = sample_hands(pg, 1.0)
    tilt, phase = pg.evaluate("() => [window.__ddg.sim.tiltDeg, window.__ddg.sim.phase]")
    check(n > 0 and e < 0.03, f'brace + tilting chair ({tilt:.0f}°): hands stay on the grips (≤ {e * 100:.1f} cm)')
    check(phase == 'playing', 'the emergency was a real one: still carrying at the end of it')
    measures['brace'] = [e, d, tilt]
    shot(pg, 'p07_brace')
    # nobody saves her: she falls, the chair drops to the floor, and the hands go down with it
    pg.evaluate("() => { window.__force = {}; window.__ddg.sim.grandma.emergencyTimer = 0 }")
    check(until(pg, "() => window.__ddg.sim.phase === 'falling' && Math.abs(window.__ddg.sim.chair.linvel().y) < 0.05 && window.__ddg.sim.chair.translation().y < 0.6", 15), 'nobody saves her: the chair comes down')
    held = until(pg, "() => window.__ddg.renderer.glbPlayers.every((g, i) => !window.__ddg.sim.players[i].handle || Math.max(...g.animator.handError) < 0.03)", 3)
    check(held, 'hands are on the grips again once the chair has landed')
    frames(pg, 4)
    # checkpoint reset: everyone back on the handles
    pg.evaluate("() => window.__ddg.sim.restartFromCheckpoint()")
    until(pg, "() => window.__ddg.sim.phase === 'playing' && window.__ddg.sim.carriers().length >= 2", 20); frames(pg, 4)
    check(all(x['glb'] for x in pg.evaluate(INFO)), 'checkpoint reset keeps the Blender carriers')
    pg.close()

    print('# Each handle: grab + release (Endless, duo)')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4191/index.html', 'endless', team=1)
    for hid in ['FL', 'FR', 'RL', 'RR']:
        pg.evaluate("() => { const s = window.__ddg.sim; if (s.human.handle) s.release(s.human, 'manual') }")
        free = pg.evaluate(f"() => window.__ddg.sim.isHandleFree('{hid}')")
        if not free:  # the bot holds it: let go of the bot's handle for this check
            pg.evaluate(f"() => {{ const s = window.__ddg.sim; const b = s.players.find(p => p.handle === '{hid}'); if (b) s.release(b, 'manual') }}")
        pg.evaluate(f"() => {{ const s = window.__ddg.sim, p = s.standSpot('{hid}'); s.human.body.setTranslation(p, true); s.human.body.setLinvel({{x:0,y:0,z:0}}, true); s.human.track.p = {{...p}}; s.human.track.prevP = {{...p}} }}")
        frames(pg, 3)
        pg.keyboard.press('KeyE')
        got = until(pg, f"() => window.__ddg.sim.human.handle === '{hid}'", 4)
        grabbed = until(pg, "() => window.__ddg.renderer.glbPlayers[0].animator.ikWeight > 0.95", 3)
        settled(pg)  # the teleported model finishes turning to face the chair
        e, d, n = sample_hands(pg, 0.8)
        mine = [h for h in pg.evaluate(HANDS) if h['i'] == 0]
        check(got and grabbed and n > 0 and e < 0.03, f'{hid}: grabbed, hands on the grip (≤ {e * 100:.1f} cm)')
        measures[f'handle_{hid}'] = [e, d]
        shot(pg, f'p08_handle_{hid}')
        pg.keyboard.press('KeyE')
        released = until(pg, "() => !window.__ddg.sim.human.handle && window.__ddg.renderer.glbPlayers[0].animator.ikWeight < 0.05", 3)
        check(released, f'{hid}: released, arms back to the clips')
    pg.close()

    print('# Sprint, jump, land, knock-down, recover (Story)')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4191/index.html', 'story', team=1)
    info = pg.evaluate(INFO)
    check(all(x['glb'] for x in info), 'Story: Blender carriers')
    pg.keyboard.down('ShiftLeft'); pg.keyboard.down('KeyW')
    check(until(pg, "() => window.__ddg.renderer.glbPlayers[0].animator.currentBase === 'Run'", 5), 'sprinting plays Run')
    shot(pg, 'p09_run')
    pg.keyboard.up('ShiftLeft')
    check(until(pg, "() => window.__ddg.renderer.glbPlayers[0].animator.currentBase === 'Walk'", 5), 'walking plays Walk')
    pg.keyboard.up('KeyW')
    pg.evaluate(WATCH)
    check(until(pg, READY, 30), 'standing still, ready to jump')
    fresh_log(pg)
    pg.keyboard.press('Space')
    check(played(pg, 'Jump'), 'jump plays Jump')
    shot(pg, 'p10_jump', close=False)
    check(played(pg, 'Jump', 'Land'), 'landing plays Land')
    check(until(pg, READY, 30) and pg.evaluate("() => window.__w.jumps") == 1, 'one key press, one jump')
    fresh_log(pg)
    for _ in range(3):
        pg.evaluate(SAME_FRAME_TAP)
        until(pg, "() => window.__w.jumps > 0 && window.__ddg.sim.human.jumpTimer > 0", 5)
        until(pg, READY, 30)
    n = pg.evaluate("() => window.__w.jumps")
    check(n == 3 and played(pg, 'Jump', 'Land', 'Jump', 'Land', 'Jump', 'Land', timeout_s=1), f'three taps too quick for any frame to see: {n} jumps, each one landed')
    fresh_log(pg)
    pg.evaluate("() => { const s = window.__ddg.sim; s.knockPlayer(s.human, 1, 0) }")
    check(played(pg, 'Fall'), 'knocked into the air: Fall')
    shot(pg, 'p11_fall', close=False)
    check(played(pg, 'Fall', 'Recover'), 'gets back up: Recover')
    check(until(pg, READY, 30) and pg.evaluate("() => window.__w.jumps") == 0, 'back to Idle afterwards, without a jump nobody asked for')
    pg.close()

    print('# Fallback: shared clips blocked -> procedural carriers')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    pg.route('**/carrier_anims-*.glb', lambda route: route.abort())
    pg.goto('http://127.0.0.1:4191/index.html')
    pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    pick(pg, 'route', 'endless'); pg.click('#btn-play')
    pg.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
    frames(pg, 6)
    info = pg.evaluate(INFO)
    check(all(not x['glb'] and not x['procHidden'] for x in info), 'clips blocked → the procedural carriers stay (no half-loaded models)')
    shot(pg, 'p12_fallback_procedural')
    stats = pg.evaluate("() => { const r = window.__ddg.renderer.renderer; return { calls: r.info.render.calls, tris: r.info.render.triangles } }")
    measures['procedural_render_info'] = stats
    pg.close()

    print('# Mobile')
    pg = page_for(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    start(pg, 'http://127.0.0.1:4191/index.html', tap=True)
    check(all(x['glb'] for x in pg.evaluate(INFO)), 'mobile: Blender carriers')
    shot(pg, 'p13_mobile', close=False)
    pg.evaluate(WATCH); until(pg, READY, 30); fresh_log(pg)
    pg.evaluate("""() => { const b = document.getElementById('t-jump'); for (const type of ['touchstart', 'touchend'])
      b.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true })) }""")
    check(played(pg, 'Jump', 'Land') and until(pg, READY, 30) and pg.evaluate("() => window.__w.jumps") == 1, 'mobile: a quick tap on JUMP is one jump')
    pg.close()

    print('# Poki build (no debug hooks there: check the files load and the game runs)')
    pg = page_for(viewport={'width': 960, 'height': 540})
    pg.route('https://game-cdn.poki.com/**', lambda route: route.abort())
    loaded = {}
    pg.on('response', lambda r: loaded.__setitem__(r.url.split('/')[-1].split('-')[0], r.status) if r.url.endswith('.glb') else None)
    pg.goto('http://127.0.0.1:4192/index.html')
    pg.wait_for_selector('#btn-play', state='visible', timeout=60000)
    pg.click('#team-chips .chip[data-ai="3"]'); pg.click('#btn-play')
    want = ['carrier_0', 'carrier_1', 'carrier_2', 'carrier_3', 'carrier_anims']
    for _ in range(200):
        if all(k in loaded for k in want): break
        pg.wait_for_timeout(100)
    frames(pg, 4)
    check(all(loaded.get(k) == 200 for k in want), f'Poki build: carrier GLBs + shared clips load {loaded}')
    check(pg.is_hidden('#screen-title'), 'Poki build: game started')
    shot(pg, 'p13b_poki', close=False)
    pg.close()

    print('# Single-file build')
    for port, name in ((4193, 'single-file'),):
        pg = page_for(viewport={'width': 960, 'height': 540})
        start(pg, f'http://127.0.0.1:{port}/index.html', 'endless', team=3)
        info = pg.evaluate(INFO)
        pg.keyboard.press('KeyE')
        until(pg, "() => window.__ddg.sim.carriers().length === 4", 20)
        until(pg, IK_ON, 20)
        e, d, n = sample_hands(pg, 0.6)
        check(all(x['glb'] for x in info) and n > 0 and e < 0.03, f'{name} build: four Blender carriers, hands on the grips (≤ {e * 100:.1f} cm)')
        pg.close()

    print('# Performance (four carriers + Grandma + chair, swiftshader)')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4191/index.html', 'endless', team=3)
    pg.keyboard.press('KeyE'); until(pg, "() => window.__ddg.sim.carriers().length === 4", 20)
    perf = pg.evaluate("""() => new Promise(done => { const r = window.__ddg.renderer, a = window.__ddg.assets; const t = [];
      let last = performance.now(); let k = 0;
      const tick = () => { const now = performance.now(); t.push(now - last); last = now; if (++k < 90) requestAnimationFrame(tick);
        else { t.sort((x, y) => x - y); let mats = new Set(), tris = 0;
          r.glbPlayers.forEach(g => g && g.inst.object.traverse(o => { if (o.isMesh) { tris += o.geometry.index.count / 3;
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mats.add(m)); } }));
          done({ medianMs: t[45], p95Ms: t[85], carrierTris: tris, carrierMaterials: mats.size, calls: r.renderer.info.render.calls,
                 frameTris: r.renderer.info.render.triangles, live: a.liveCount }) } };
      requestAnimationFrame(tick) })""")
    measures['perf'] = perf
    check(perf['carrierMaterials'] <= 4 * 3, f"carrier materials: {perf['carrierMaterials']} (atlas + gloss shared, one team material each)")
    pg.close()

    print('# Online multiplayer + bot replacement')
    ctx = browser.new_context(viewport={'width': 960, 'height': 540})
    ctx.add_init_script(RETURNING)
    A, B = ctx.new_page(), ctx.new_page()
    for x in (A, B): x.on('pageerror', lambda e: errors.append(str(e)))
    A.goto('http://127.0.0.1:4191/index.html?net=local')
    A.wait_for_function('window.__ddg !== undefined', timeout=60000)
    A.click('#btn-online'); A.click('#btn-create')
    A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=10000)
    code = A.inner_text('#room-code').strip().lower()
    B.goto(f'http://127.0.0.1:4191/index.html?net=local&room={code}')
    B.wait_for_function("window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2", timeout=20000)
    B.click('#btn-ready')
    A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=10000)
    A.click('#btn-start')
    B.wait_for_function("window.__ddg.match.started", timeout=10000)
    for x in (A, B):
        x.wait_for_function("window.__ddg.sim.players.length >= 2 && window.__ddg.sim.players.every((p, i) => window.__ddg.renderer.glbPlayers[i])", timeout=20000)
    A.bring_to_front(); frames(A, 4)
    ia, ib = A.evaluate(INFO), B.evaluate(INFO)
    check([x['model'] for x in ia] == [x['model'] for x in ib], f"host and client draw the same characters {[x['model'] for x in ib]}")
    check(all(x['team'] == x['color'] for x in ib), 'client: team colours match the slots')
    check(until(B, "() => window.__ddg.sim.players.some(p => p.handle)", 10), 'client mirrors held handles')
    B.bring_to_front(); until(B, IK_ON.replace('.every(g =>', '.every((g, i) => !window.__ddg.sim.players[i].handle ||'), 20)
    e, d, n = sample_hands(B, 1.0)
    check(n > 0 and e < 0.03, f"client: remote carriers' hands on the grips (≤ {e * 100:.1f} cm) — from snapshots, no new messages")
    shot(B, 'p14_multiplayer_client')
    before = A.evaluate("() => { const r = window.__ddg.renderer; return r.glbPlayers[1] && r.glbPlayers[1].inst.object.uuid }")
    B.close()  # the client leaves: a bot takes over slot 1
    A.bring_to_front()
    left = time.time()
    taken = until(A, "() => window.__ddg.sim.players[1] && window.__ddg.sim.players[1].isAI", 45)
    # what the host believes, so that a failure on a machine we can't look into explains itself
    host = A.evaluate("() => { const m = window.__ddg.match, t = m.transport; return { role: m.role, started: m.started, slots: m.slots.map(s => s.kind), members: t.members.length, quietMs: [...t.lastSeen.values()].map(v => Math.round(performance.now() - v)), tab: document.visibilityState } }")
    check(taken, f'a bot takes over the empty slot ({time.time() - left:.1f} s; host: {json.dumps(host)})')
    frames(A, 6)
    after = A.evaluate("() => { const r = window.__ddg.renderer; return r.glbPlayers[1] && r.glbPlayers[1].inst.object.uuid }")
    info = A.evaluate(INFO)
    check(info[1]['model'] == 'carrier_1' and before == after, 'bot replacement keeps the same character model (slot 1 = Blue)')
    ctx.close()
    browser.close()

real = [e for e in errors if 'deliberate' not in e]
check(not real, f'no page errors {real[:3]}')
measures['stretched_frames'] = stretched
print('MEASURES', json.dumps(measures))
print('PLAYERS E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
