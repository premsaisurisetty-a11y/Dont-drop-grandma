"""
Browser checks + measurements for the environment (Blender scenery kits).
Usage:  npm run build && npm run build:poki && npm run build:single && python3 tests/e2e/environment.py [--shots DIR] [--json FILE] [--measure-only]

--measure-only: no assertions about the kits, just the numbers (used for the "before" baseline).
Measures per area: draw calls, triangles per frame, live geometries/textures, JS heap, scenery
meshes/instances. Endless: a long run (80 chunks streamed in and out) to catch memory growth.
All numbers come from headless Chromium with software WebGL (SwiftShader): they compare builds
with each other, they say nothing about real phones or laptops.
"""
import functools, http.server, json, os, socketserver, sys, threading, time
from playwright.sync_api import sync_playwright
from returning import RETURNING, pick  # not a first-time player: no tutorial (tests/e2e/firsttime.py covers it)

HERE = os.path.dirname(__file__)
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
JSON_OUT = sys.argv[sys.argv.index('--json') + 1] if '--json' in sys.argv else None
MEASURE_ONLY = '--measure-only' in sys.argv
PORT = int(os.environ.get('DDG_ENV_PORT', '4197'))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.glb': 'model/gltf-binary'}

socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
def serve(folder, port):
    h = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=os.path.abspath(os.path.join(HERE, '..', '..', folder))))
    threading.Thread(target=h.serve_forever, daemon=True).start()
serve('dist', PORT)
if not MEASURE_ONLY:
    serve('dist-poki', PORT + 1)
    serve('dist-single', PORT + 2)

errors, ok, measures = [], True, {}
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg)
    if not cond: ok = False

def shot(page, name):
    if not SHOTS: return
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))

# draw calls etc. of one rendered frame (after a few frames to settle)
STATS = """() => new Promise(done => { const r = window.__ddg.renderer, rr = r.renderer; let k = 0;
  const tick = () => { if (++k < 6) return requestAnimationFrame(tick);
    let meshes = 0, inst = 0, instMeshes = 0;
    r.scene.traverse(o => { if (o.isMesh && o.visible) { meshes++; if (o.isInstancedMesh) { instMeshes++; inst += o.count } } });
    if (window.gc) window.gc();
    done({ calls: rr.info.render.calls, tris: rr.info.render.triangles, geometries: rr.info.memory.geometries, textures: rr.info.memory.textures,
           heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
           meshes, instancedMeshes: instMeshes, instances: inst,
           culled: r.cullables ? r.cullables.filter(o => !o.visible).length : null,
           scenery: r.scenery ? r.scenery.stats() : null }) };
  requestAnimationFrame(tick) })"""

# story: put the team at a checkpoint (-1 = the start) and look at it
STORY_AT = """(i) => { const s = window.__ddg.sim; s.checkpointIndex = i; s.restartFromCheckpoint(); return i < 0 ? 'Start' : s.level.checkpoints[i].name }"""

# endless: stream ahead to chunk n and restart there
ENDLESS_AT = """(n) => { const s = window.__ddg.sim; const z = 6 - n * 24 - 3; s.streamCourse(z);
  const cps = s.level.checkpoints; let idx = -1; for (let i = 0; i < cps.length; i++) if (cps[i].z > z) idx = i;
  s.checkpointIndex = idx; s.restartFromCheckpoint(); return { idx, chunks: [...s.chunks.keys()] } }"""

STORY_VIEWS = [(-1, 'living_room'), (0, 'kitchen'), (1, 'hallway'), (2, 'front_garden'), (3, 'maple_street'), (4, 'pocket_park'),
               (5, 'market_avenue'), (6, 'market_square'), (7, 'bingo_plaza')]

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True,
                                args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc', '--enable-precise-memory-info'])
    ctx = browser.new_context(viewport={'width': 1280, 'height': 720})
    ctx.add_init_script(RETURNING)
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(f'http://127.0.0.1:{PORT}/index.html')
    pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    pick(pg, 'route', 'story')
    pg.wait_for_timeout(300)
    pg.click('#btn-play')
    pg.wait_for_timeout(1200)
    # ── Story ──
    print('# Story: every area')
    story = {}
    for i, name in STORY_VIEWS:
        pg.evaluate(STORY_AT, i)
        pg.wait_for_timeout(900)
        story[name] = pg.evaluate(STATS)
        shot(pg, f'env_story_{name}')
        print(f'   {name:14s}', story[name])
    measures['story'] = story

    # ── Endless: areas + long run ──
    print('# Endless: views and a long run')
    pg.evaluate("() => { const s = window.__ddg.sim; s.setCourse('endless', 4242); s.checkpointIndex = -1; s.restartFromCheckpoint() }")
    pg.wait_for_timeout(1200)
    endless = {}
    for n in (1, 4, 9):
        pg.evaluate(ENDLESS_AT, n)
        pg.wait_for_timeout(900)
        endless[f'chunk{n}'] = pg.evaluate(STATS)
        shot(pg, f'env_endless_chunk{n}')
        print(f'   chunk {n:3d}', endless[f'chunk{n}'])
    # road crossing view
    rc = pg.evaluate("""() => { const s = window.__ddg.sim; for (let n = 2; n < 80; n++) { s.streamCourse(6 - n * 24 - 3);
        const c = s.chunks.get(n); if (c && c.roads.length) return n } return null }""")
    if rc is not None:
        pg.evaluate(ENDLESS_AT, rc)
        pg.wait_for_timeout(1600)
        endless['crossing'] = pg.evaluate(STATS)
        shot(pg, 'env_endless_crossing')
        print('   crossing', endless['crossing'])
    long = []
    for n in range(10, 131, 4):
        pg.evaluate(ENDLESS_AT, n)
        pg.wait_for_timeout(120)
        if n % 20 == 10:
            pg.wait_for_timeout(400)
            st = pg.evaluate(STATS)
            st['chunk'] = n
            long.append(st)
            print('   long run', st)
    endless['long_run'] = long
    measures['endless'] = endless
    if len(long) >= 2:
        g0, g1 = long[0]['geometries'], long[-1]['geometries']
        h0, h1 = long[0]['heapMB'], long[-1]['heapMB']
        print(f'   long run: geometries {g0} -> {g1}, heap {h0} -> {h1} MB over {long[-1]["chunk"] - long[0]["chunk"]} chunks')
        check(g1 <= g0 * 1.25 + 20, f'no geometry growth over a long Endless run ({g0} -> {g1})')
        if h0 and h1: check(h1 < h0 + 25, f'no runaway JS heap growth ({h0} -> {h1} MB)')
    ctx.close()

    if not MEASURE_ONLY:
        check(all(v['scenery'] and v['scenery']['kit'] for v in story.values()), 'Story: Blender environment kits drawn in every area')
        check(all(v['scenery'] and v['scenery']['kit'] for k, v in endless.items() if k != 'long_run'), 'Endless: Blender environment kits drawn')
        check(any((v.get('culled') or 0) > 0 for v in story.values()), 'Story: far sections are distance-culled')

        def page_for(**kw):
            pg = browser.new_page(**kw)
            pg.add_init_script(RETURNING)
            pg.on('pageerror', lambda e: errors.append(str(e)))
            return pg

        def start(pg, url, route):
            pg.goto(url)
            pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
            pick(pg, 'route', route)
            pg.wait_for_timeout(300)
            pg.click('#btn-play')
            pg.wait_for_timeout(1500)

        print('# Fallback: kits blocked -> the original procedural scenery, game still plays')
        pg = page_for(viewport={'width': 1280, 'height': 720})
        pg.route('**/env_*.glb', lambda route: route.abort())
        start(pg, f'http://127.0.0.1:{PORT}/index.html', 'story')
        pg.evaluate(STORY_AT, 3); pg.wait_for_timeout(900)
        st = pg.evaluate(STATS)
        check(st['scenery'] and not st['scenery']['kit'] and st['scenery']['instances'] == 0 and st['meshes'] > 200, f'fallback: procedural scenery ({st["meshes"]} meshes)')
        measures['fallback_maple_street'] = st
        shot(pg, 'env_fallback_procedural')
        pg.close()

        print('# Mobile viewport')
        pg = page_for(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
        start(pg, f'http://127.0.0.1:{PORT}/index.html', 'story')
        pg.evaluate(STORY_AT, 5); pg.wait_for_timeout(900)
        st = pg.evaluate(STATS)
        check(st['scenery']['kit'], 'mobile: kit scenery')
        measures['mobile_market'] = st
        shot(pg, 'env_mobile_market')
        pg.close()

        print('# Poki build (no debug hooks: files load, game runs)')
        pg = page_for(viewport={'width': 960, 'height': 540})
        pg.route('https://game-cdn.poki.com/**', lambda route: route.abort())
        got = {}
        pg.on('response', lambda r: got.__setitem__(r.url.split('/')[-1].split('-')[0], r.status) if r.url.endswith('.glb') else None)
        pg.goto(f'http://127.0.0.1:{PORT + 1}/index.html')
        pg.wait_for_selector('#btn-play', state='visible', timeout=60000)
        pg.click('#btn-play'); pg.wait_for_timeout(2500)
        kits = ('env_house', 'env_street', 'env_town', 'env_signs')
        check(all(got.get(k) == 200 for k in kits), f'Poki build: kit GLBs load {dict((k, got.get(k)) for k in kits)}')
        check(pg.is_hidden('#screen-title'), 'Poki build: game started')
        pg.close()

        print('# Single-file build')
        pg = page_for(viewport={'width': 960, 'height': 540})
        start(pg, f'http://127.0.0.1:{PORT + 2}/index.html', 'endless')
        pg.wait_for_timeout(800)
        st = pg.evaluate(STATS)
        check(st['scenery']['kit'] and st['scenery']['instances'] > 50, f'single-file build: kit scenery (inlined GLBs, {st["scenery"]["instances"]} instances)')
        pg.close()

        print('# Online multiplayer: host and client build the same Endless scenery')
        ctx = browser.new_context(viewport={'width': 960, 'height': 540})
        ctx.add_init_script(RETURNING)
        A, B = ctx.new_page(), ctx.new_page()
        for x in (A, B): x.on('pageerror', lambda e: errors.append(str(e)))
        A.goto(f'http://127.0.0.1:{PORT}/index.html?net=local')
        A.wait_for_function('window.__ddg !== undefined', timeout=60000)
        A.click('#btn-online'); A.click('#btn-create')
        A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=10000)
        code = A.inner_text('#room-code').strip().lower()
        B.goto(f'http://127.0.0.1:{PORT}/index.html?net=local&room={code}')
        B.wait_for_function("window.__ddg && window.__ddg.match && window.__ddg.match.slots.length === 2", timeout=20000)
        pick(A, 'room-route', 'endless')
        B.wait_for_function("window.__ddg.sim.course === 'endless'", timeout=10000)
        B.click('#btn-ready')
        A.wait_for_function("!document.getElementById('btn-start').disabled", timeout=10000)
        A.click('#btn-start')
        B.wait_for_function("window.__ddg.match.started", timeout=10000)
        A.wait_for_timeout(1500)
        SIG = """() => { const r = window.__ddg.renderer, out = [];
          r.scene.traverse(o => { if (o.userData.sceneryBatch && /^chunk/.test(o.name)) out.push(o.name + ':' + o.children.map(m => m.name + 'x' + m.count).sort().join(',')) });
          return { seed: window.__ddg.sim.seed, batches: out.sort() } }"""
        for x in (A, B): x.bring_to_front(); x.wait_for_timeout(600)
        sa, sb = A.evaluate(SIG), B.evaluate(SIG)
        common = sorted(set(sa['batches']) & set(sb['batches']))
        names_a = {b.split(':')[0] for b in sa['batches']}
        names_b = {b.split(':')[0] for b in sb['batches']}
        same_names = names_a & names_b
        check(sa['seed'] == sb['seed'] and len(same_names) >= 2 and len(common) == len(same_names),
              f'host and client: same seed, identical scenery in {len(common)}/{len(same_names)} shared chunks')
        shot(B, 'env_multiplayer_client')
        ctx.close()
    browser.close()

real = [e for e in errors if 'deliberate' not in e]
check(not real, f'no page errors {real[:3]}')
if JSON_OUT:
    with open(JSON_OUT, 'w') as f: json.dump(measures, f, indent=1)
print('ENVIRONMENT E2E', 'PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
