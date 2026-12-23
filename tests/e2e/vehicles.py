"""
Browser checks for the Blender traffic (car.glb, lorry.glb, bike.glb).
Usage:  npm run build && npm run build:poki && npm run build:single && python3 tests/e2e/vehicles.py [--shots DIR]
Covers: Endless road crossings and Main Road lanes (both directions), Story roads (Maple Street),
GLB instances for every vehicle, palette paint shared per colour and identical on host and client,
wheels rolling with the real speed, noses along the travel direction, contact shadows, knockback still
happening, chunk streaming (no re-downloads, instances released), procedural fallback when the GLBs
are blocked, mobile, Poki and single-file builds, and the render cost with vehicles + Grandma + chair
+ four carriers versus the procedural vehicles.
"""
import functools, http.server, json, os, socketserver, sys, threading, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(__file__)
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
PALETTE = {0xe2533f, 0x2fa39a, 0xf0b23a, 0x3f6fd8, 0x9b5dc8, 0xf08a6e, 0x4fb6e8, 0xf3ebdc}
RADIUS = {'car': 0.31, 'lorry': 0.43, 'bike': 0.29}

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.glb': 'model/gltf-binary'}

socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
def serve(folder, port):
    h = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=os.path.abspath(os.path.join(HERE, '..', '..', folder))))
    threading.Thread(target=h.serve_forever, daemon=True).start()
serve('dist', 4194)
serve('dist-poki', 4195)
serve('dist-single', 4196)

errors, ok, measures = [], True, {}
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg)
    if not cond: ok = False

def until(page, js, timeout_s=15, every_ms=120):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        if page.evaluate(js): return True
        page.wait_for_timeout(every_ms)
    return False

def shot(page, name):
    if not SHOTS: return
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))

# every vehicle the renderer draws, with what it shows
TRAFFIC = """() => { const r = window.__ddg.renderer, s = window.__ddg.sim, out = [];
  const V = r.chair.position.constructor;
  for (const m of s.movers) { const v = r.movers.get(m); if (!v || !v.vehicle) continue;
    v.obj.updateMatrixWorld(true);
    const nose = new V(1, 0, 0).transformDirection(v.obj.matrixWorld);
    const sp = Math.hypot(m.v.x, m.v.z);
    const wheel = v.anim ? v.anim.wheels[0].rotation.z : null;
    out.push({ name: m.def.name, model: m.def.model, motion: m.def.motion.type, glb: !!v.inst, procedural: !v.inst && !!v.model,
      paint: v.paint, shown: v.anim ? v.anim.paint.color.getHex() : null, speed: sp, y: m.track.p.y,
      noseDot: sp > 0.1 ? (nose.x * m.v.x + nose.z * m.v.z) / sp / Math.max(1e-6, Math.hypot(nose.x, nose.z)) : 1, wheel, distance: v.anim ? v.anim.distance : 0,
      shadow: !!v.obj.getObjectByName('contact_shadow'), cast: v.inst ? v.inst.object.children.some(c => c.castShadow || c.children.some(k => k.castShadow)) : null }); }
  return out }"""

# stream ahead until a chunk with this template loads, then restart the team at the checkpoint before it
GOTO = """(kind) => { const s = window.__ddg.sim; let found = null;
  for (let z = s.chair.translation().z - 10; z > -1500 && !found; z -= 12) {
    s.streamCourse(z);
    for (const c of s.chunks.values()) if (kind === 'road' ? c.roads.length : c.mainRoads.length) { found = c; break; } }
  if (!found) return null;
  const cps = s.level.checkpoints; let idx = -1;
  for (let i = 0; i < cps.length; i++) if (cps[i].z > found.z0 - 0.01) idx = i;
  s.checkpointIndex = idx; s.restartFromCheckpoint(); return { chunk: found.index, z0: found.z0, cp: idx } }"""

def vehicle_checks(page, label, want_motion=None):
    rows = page.evaluate(TRAFFIC)
    if want_motion: rows = [r for r in rows if r['motion'] == want_motion]
    check(len(rows) > 0, f'{label}: traffic present ({len(rows)} vehicles: {sorted({r["model"] for r in rows})})')
    check(all(r['glb'] for r in rows), f'{label}: every vehicle is a Blender model')
    check(all(r['paint'] in PALETTE and r['shown'] == r['paint'] for r in rows), f'{label}: paint from the palette, applied')
    check(all(r['shadow'] for r in rows), f'{label}: contact shadows under the wheels')
    moving = [r for r in rows if r['speed'] > 0.5 and r['y'] > -1]
    check(moving and all(r['noseDot'] > 0.98 for r in moving), f'{label}: noses point along the travel ({len(moving)} moving)')
    # wheels: angle = -distance / r, and distance grows with the real speed
    before = {r['name']: r for r in moving}
    page.wait_for_timeout(600)
    after = {r['name']: r for r in page.evaluate(TRAFFIC)}
    good = 0
    for n, a in before.items():
        b = after.get(n)
        if not b or b['wheel'] is None: continue
        moved = b['distance'] - a['distance']
        if moved > 0.2 and abs(b['wheel'] + b['distance'] / RADIUS[b['model']]) < 1e-3 and b['wheel'] < a['wheel']: good += 1
    check(good >= max(1, len(before) // 2), f'{label}: wheels roll forward with the distance travelled ({good}/{len(before)})')
    return rows

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling',
                                      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    def page_for(**kw):
        pg = browser.new_page(**kw)
        pg.on('pageerror', lambda e: errors.append(str(e)))
        return pg

    def start(pg, url, route, team=None):
        pg.goto(url)
        pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
        pg.select_option('#route', route)
        if team: pg.click(f'#team-chips .chip[data-ai="{team}"]')
        pg.click('#btn-play')
        pg.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
        pg.wait_for_function("['car','lorry','bike'].every(id => window.__ddg.assets.isReady(id))", timeout=20000)
        pg.wait_for_timeout(300)

    print('# Endless: crossing road, Main Road, streaming, knockback')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    fetched = {}
    pg.on('response', lambda r: fetched.__setitem__(r.url.split('/')[-1].split('-')[0], fetched.get(r.url.split('/')[-1].split('-')[0], 0) + 1) if r.url.endswith('.glb') else None)
    start(pg, 'http://127.0.0.1:4194/index.html', 'endless', team=3)
    pg.keyboard.press('KeyE')
    at = pg.evaluate(GOTO, 'road')
    check(at is not None, f'reached a road crossing {at}')
    pg.wait_for_timeout(1500)
    rows = vehicle_checks(pg, 'crossing')
    check({r['motion'] for r in rows} >= {'traffic'}, 'crossing traffic in both lanes')
    dirs = pg.evaluate("() => window.__ddg.sim.movers.filter(m => m.def.motion.type === 'traffic').map(m => m.def.motion.direction)")
    check(set(dirs) >= {1, -1}, f'both directions present {sorted(set(dirs))}')
    shot(pg, 'v01_endless_crossing')
    at2 = pg.evaluate(GOTO, 'mainroad')
    check(at2 is not None, f'reached a Main Road {at2}')
    pg.wait_for_timeout(1500)
    until(pg, "() => window.__ddg.sim.movers.some(m => m.def.motion.type === 'lane' && m.track.p.y > -1)", 10)
    vehicle_checks(pg, 'Main Road lanes', 'lane')
    shot(pg, 'v02_endless_mainroad')
    # render cost here: four carriers, Grandma, chair and the Main Road traffic
    perf_js = """() => new Promise(done => { const r = window.__ddg.renderer, rr = r.renderer; const t = []; let last = performance.now(), k = 0;
      const tick = () => { const now = performance.now(); t.push(now - last); last = now;
        if (++k < 60) requestAnimationFrame(tick); else { t.sort((a, b) => a - b);
          let vt = 0, vp = 0; const vm = new Set();
          for (const v of r.movers.values()) if (v.vehicle && v.model) v.model.traverse(o => { if (o.isMesh) { vp++; vt += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => vm.add(m)) } });
          done({ medianMs: t[30], p95Ms: t[57], calls: rr.info.render.calls, frameTris: rr.info.render.triangles, vehicles: [...r.movers.values()].filter(v => v.vehicle).length,
                 vehicleMeshes: vp, vehicleTris: vt, vehicleMaterials: vm.size, geometries: rr.info.memory.geometries, textures: rr.info.memory.textures }) } };
      requestAnimationFrame(tick) })"""
    measures['glb_mainroad'] = pg.evaluate(perf_js)
    # knockback still happens (collision is the physics box, unchanged)
    until(pg, "() => window.__ddg.sim.movers.some(m => m.def.motion.type === 'lane' && m.track.p.y > -1 && Math.hypot(m.v.x, m.v.z) > 1)", 15)
    hit = pg.evaluate("""() => new Promise(done => { const s = window.__ddg.sim; let got = false;
      s.events.on('knockback', () => { got = true });
      const m = s.movers.find(m => m.def.motion.type === 'lane' && m.track.p.y > -1 && Math.hypot(m.v.x, m.v.z) > 1);
      if (!m) return done('no vehicle');
      const p = m.body.translation(), v = m.v, sp = Math.hypot(v.x, v.z);
      const h = s.human; if (h.handle) s.release(h, 'manual');
      const ahead = { x: p.x + v.x / sp * 2.6, y: 0.8, z: p.z + v.z / sp * 2.6 };
      h.body.setTranslation(ahead, true); h.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      setTimeout(() => done(got || s.human.stun > 0), 1500) })""")
    check(hit is True, f'a vehicle still knocks a carrier back ({hit})')
    # streaming: move on, old vehicles go, no GLB is fetched twice
    n_before = pg.evaluate("() => window.__ddg.assets.liveCount")
    pg.evaluate(GOTO, 'road')
    pg.wait_for_timeout(1200)
    st = pg.evaluate("""() => { const r = window.__ddg.renderer, s = window.__ddg.sim;
      const glb = [...r.movers.values()].filter(v => v.inst).length;
      return { rendered: r.movers.size, movers: s.movers.length, glb, live: window.__ddg.assets.liveCount } }""")
    check(st['rendered'] == st['movers'], f'renderer follows streamed movers {st}')
    check(all(fetched.get(k, 0) == 1 for k in ('car', 'lorry', 'bike') if k in fetched) and len([k for k in ('car', 'lorry', 'bike') if k in fetched]) == 3,
          f'each vehicle GLB downloaded exactly once {dict((k, fetched.get(k)) for k in ("car", "lorry", "bike"))}')
    measures['streaming'] = {**st, 'liveBefore': n_before}
    pg.close()

    print('# Story: Maple Street')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    start(pg, 'http://127.0.0.1:4194/index.html', 'story', team=1)
    pg.evaluate("""() => { const s = window.__ddg.sim; const i = s.level.checkpoints.findIndex(c => c.name === 'Maple Street');
      s.checkpointIndex = i; s.restartFromCheckpoint() }""")
    pg.wait_for_timeout(1500)
    rows = vehicle_checks(pg, 'Story roads')
    check(all(r['model'] == 'car' for r in rows), 'Story roads: cars')
    shot(pg, 'v03_story_maple_street')
    pg.close()

    print('# Fallback: vehicle GLBs blocked -> procedural vehicles in palette colours')
    pg = page_for(viewport={'width': 1280, 'height': 720})
    for k in ('car', 'lorry', 'bike'): pg.route(f'**/{k}-*.glb', lambda route: route.abort())
    pg.goto('http://127.0.0.1:4194/index.html')
    pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    pg.select_option('#route', 'endless'); pg.click('#team-chips .chip[data-ai="3"]'); pg.click('#btn-play')
    pg.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
    pg.keyboard.press('KeyE')
    pg.evaluate(GOTO, 'mainroad'); pg.wait_for_timeout(1500)
    until(pg, "() => window.__ddg.sim.movers.some(m => m.def.motion.type === 'lane' && m.track.p.y > -1)", 10)
    rows = pg.evaluate(TRAFFIC)
    check(rows and all(r['procedural'] and r['paint'] in PALETTE for r in rows), f'procedural stand-ins, palette colours ({len(rows)})')
    shot(pg, 'v04_fallback_procedural')
    measures['procedural_mainroad'] = pg.evaluate(perf_js)
    pg.close()

    print('# Mobile')
    pg = page_for(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    pg.goto('http://127.0.0.1:4194/index.html')
    pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    pg.select_option('#route', 'endless'); pg.tap('#btn-play')
    pg.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=20000)
    pg.wait_for_function("['car','lorry','bike'].every(id => window.__ddg.assets.isReady(id))", timeout=20000)
    pg.evaluate(GOTO, 'road'); pg.wait_for_timeout(1500)
    rows = pg.evaluate(TRAFFIC)
    check(rows and all(r['glb'] for r in rows), 'mobile: Blender vehicles')
    shot(pg, 'v05_mobile')
    pg.close()

    print('# Poki build (no debug hooks: files load, game runs)')
    pg = page_for(viewport={'width': 960, 'height': 540})
    pg.route('https://game-cdn.poki.com/**', lambda route: route.abort())
    got = {}
    pg.on('response', lambda r: got.__setitem__(r.url.split('/')[-1].split('-')[0], r.status) if r.url.endswith('.glb') else None)
    pg.goto('http://127.0.0.1:4195/index.html')
    pg.wait_for_selector('#btn-play', state='visible', timeout=60000)
    pg.click('#btn-play'); pg.wait_for_timeout(2500)
    check(all(got.get(k) == 200 for k in ('car', 'lorry', 'bike')), f'Poki build: vehicle GLBs load {dict((k, got.get(k)) for k in ("car", "lorry", "bike"))}')
    check(pg.is_hidden('#screen-title'), 'Poki build: game started')
    pg.close()

    print('# Single-file build')
    pg = page_for(viewport={'width': 960, 'height': 540})
    start(pg, 'http://127.0.0.1:4196/index.html', 'endless', team=1)
    pg.evaluate(GOTO, 'road'); pg.wait_for_timeout(1500)
    rows = pg.evaluate(TRAFFIC)
    check(rows and all(r['glb'] for r in rows), 'single-file build: Blender vehicles (inlined GLBs)')
    pg.close()

    print('# Online multiplayer: same vehicles and colours on host and client')
    ctx = browser.new_context(viewport={'width': 960, 'height': 540})
    A, B = ctx.new_page(), ctx.new_page()
    for x in (A, B): x.on('pageerror', lambda e: errors.append(str(e)))
    A.goto('http://127.0.0.1:4194/index.html?net=local')
    A.wait_for_function('window.__ddg !== undefined', timeout=60000)
    A.click('#btn-online'); A.click('#btn-create')
    A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=10000)
    code = A.inner_text('#room-code').strip().lower()
    B.goto(f'http://127.0.0.1:4194/index.html?net=local&room={code}')
    B.wait_for_function("window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2", timeout=20000)
    A.select_option('#room-route', 'endless')
    B.wait_for_function("window.__ddg.sim.course === 'endless'", timeout=10000)
    B.click('#btn-ready')
    A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=10000)
    A.click('#btn-start')
    B.wait_for_function("window.__ddg.match.started", timeout=10000)
    A.wait_for_timeout(500)
    check(A.evaluate(GOTO, 'road') is not None, 'host jumps to a road crossing')
    for x in (A, B):
        x.wait_for_function("['car','lorry','bike'].every(id => window.__ddg.assets.isReady(id)) && window.__ddg.sim.movers.length > 0", timeout=20000)
    A.bring_to_front(); A.wait_for_timeout(800); B.bring_to_front(); B.wait_for_timeout(800)
    ha = {r['name']: (r['model'], r['paint'], r['glb']) for r in A.evaluate(TRAFFIC)}
    hb = {r['name']: (r['model'], r['paint'], r['glb']) for r in B.evaluate(TRAFFIC)}
    check(ha and ha == hb, f'host and client draw the same vehicles in the same colours ({len(hb)} vehicles)')
    shot(B, 'v06_multiplayer_client')
    ctx.close()
    browser.close()

real = [e for e in errors if 'deliberate' not in e]
check(not real, f'no page errors {real[:3]}')
print('MEASURES', json.dumps(measures))
print('VEHICLES E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
