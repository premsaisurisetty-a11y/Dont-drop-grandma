"""
Performance profile of the real game in a real browser: thirteen situations, plus what a first visit downloads.

    npm run build && npm run report:perf                 table on screen
    python3 tests/perf/profile.py --json out.json        keep the numbers
    python3 tests/perf/profile.py --root DIR             profile the build in DIR/dist instead (before / after)
    python3 tests/perf/profile.py --only market,endless --size 1280x720 --quality medium
    python3 tests/perf/profile.py --hardware             use this computer's own graphics card (opens a window)

Draw calls, triangles, resource counts and JavaScript times mean the same on every machine of a kind.
FRAMES PER SECOND DO NOT: without --hardware the picture is drawn by the processor (SwiftShader), which says
nothing about a player's laptop or phone. The renderer is printed at the top, so the two can't be mixed up.
"""
import functools, gzip, http.server, json, os, socketserver, sys, threading, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
ROOT = os.path.abspath(arg('--root', os.path.join(HERE, '..', '..')))
OUT, ONLY, HARDWARE = arg('--json'), arg('--only'), '--hardware' in sys.argv
W, H = map(int, arg('--size', '1280x720').split('x'))
QUALITY, SECONDS, PORT = arg('--quality', 'medium'), float(arg('--seconds', '4')), int(arg('--port', '4311'))

class Handler(http.server.SimpleHTTPRequestHandler):
    """Serves files compressed, as real hosts do."""
    protocol_version = 'HTTP/1.1'
    cache = {}
    def log_message(self, *a): pass
    def do_GET(self):
        path = self.translate_path(self.path.split('?')[0])
        if os.path.isdir(path): path = os.path.join(path, 'index.html')
        if not os.path.isfile(path): return self.send_error(404)
        ext = os.path.splitext(path)[1]
        if path not in self.cache:
            raw = open(path, 'rb').read()
            self.cache[path] = (gzip.compress(raw, 6), True) if ext in ('.js', '.css', '.html') else (raw, False)
        body, zipped = self.cache[path]
        self.send_response(200)
        self.send_header('Content-Type', {'.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2'}.get(ext, 'application/octet-stream'))
        if zipped: self.send_header('Content-Encoding', 'gzip')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try: self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError): pass

socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Handler, directory=os.path.join(ROOT, 'dist')))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/index.html'
SAVE = "try { if (!localStorage.getItem('ddg.progress.v1')) localStorage.setItem('ddg.progress.v1', JSON.stringify({ tutorial: 'done', settings: { quality: '%s' } })) } catch (e) {}" % QUALITY

# Wraps the game's own functions with timers and counts draw calls per pass. Reads only; changes nothing.
PROBE = """() => { const d = window.__ddg, R = d.renderer, W = R.renderer, s = d.sim, info = W.info.render; if (window.__probe) return;
  const P = window.__probe = { on: false, reset() { Object.assign(P, { frames: [], ms: {}, steps: 0, shadow: 0, main: 0, face: 0, faceTris: 0, passes: 0, faces: 0, tris: 0, on: true }) } }; P.reset(); P.on = false;
  const timed = (o, k, name) => { const f = o[k]; if (!f) return; o[k] = function (...a) { if (!P.on) return f.apply(this, a); const t = performance.now(); try { return f.apply(this, a) } finally { P.ms[name] = (P.ms[name] || 0) + performance.now() - t } } };
  let inShadow = 0; const sh = W.shadowMap.render; W.shadowMap.render = function (...a) { const c = info.calls; const r = sh.apply(this, a); inShadow = info.calls - c; return r };
  const wr = W.render; W.render = function (scene, cam) { const c = info.calls, t = info.triangles, t0 = performance.now(); inShadow = 0; const r = wr.call(this, scene, cam);
    if (P.on) { const face = cam !== R.camera, n = info.calls - c; P.ms[face ? 'draw face' : 'draw main'] = (P.ms[face ? 'draw face' : 'draw main'] || 0) + performance.now() - t0;
      if (face) { P.face += n; P.faceTris += info.triangles - t; P.faces++ } else { P.shadow += inShadow; P.main += n - inShadow; P.tris += info.triangles - t; P.passes++ } } return r };
  timed(s, 'step', 'physics + rules'); timed(d.assets, 'update', 'animation mixers'); timed(R, 'animateGlbPlayer', 'carrier hands'); timed(R, 'animateGlbGrandma', 'grandma'); timed(R.stage, 'pose', 'menu cast');
  timed(R, 'syncCourse', 'course'); timed(R, 'updateCamera', 'camera'); timed(R, 'render', 'whole picture'); timed(d.hud, 'update', 'hud');
  const st = s.step; s.step = function (...a) { if (P.on) P.steps++; return st.apply(this, a) };
  let last = 0; const f = (t) => { if (P.on && last) P.frames.push(t - last); last = t; requestAnimationFrame(f) }; requestAnimationFrame(f) }"""
READ = """() => { const P = window.__probe; P.on = false; const d = window.__ddg, W = d.renderer.renderer, n = P.passes || 1, f = P.frames.slice().sort((a, b) => a - b), sum = f.reduce((a, b) => a + b, 0);
  const slow = f.slice(-Math.max(1, Math.ceil(f.length / 100))), med = f[f.length >> 1] || 0; let bones = 0, skinned = 0; d.renderer.scene.traverseVisible(o => { if (o.isSkinnedMesh) { skinned++ } if (o.isBone) bones++ });
  const r = x => +x.toFixed(2); return { frames: f.length, fps: r(1000 * f.length / sum), low1: r(1000 * slow.length / slow.reduce((a, b) => a + b, 0)), medianMs: r(med), spikes: f.filter(x => x > med * 2 + 4).length,
    calls: Math.round((P.shadow + P.main) / n + (P.faces ? P.face / P.faces : 0)), shadowCalls: Math.round(P.shadow / n), mainCalls: Math.round(P.main / n), faceCalls: P.faces ? Math.round(P.face / P.faces) : 0, faceShare: r(P.faces / n),
    tris: Math.round(P.tris / n), faceTris: P.faces ? Math.round(P.faceTris / P.faces) : 0, geometries: W.info.memory.geometries, textures: W.info.memory.textures, programs: W.info.programs.length, skinned, bones,
    heapMB: performance.memory ? r(performance.memory.usedJSHeapSize / 1048576) : null, stepsPerFrame: r(P.steps / n), stepMs: r((P.ms['physics + rules'] || 0) / (P.steps || 1)),
    msPerFrame: Object.fromEntries(Object.entries(P.ms).filter(([k]) => k !== 'physics + rules').map(([k, v]) => [k, r(v / n)])), pixelRatio: W.getPixelRatio(), phase: d.sim.phase } }"""
STORY = "(i) => { const s = window.__ddg.sim; if (s.course !== 'story') s.setCourse('story'); s.checkpointIndex = i; s.restartFromCheckpoint() }"
ENDLESS = """({ seed, chunk }) => { const s = window.__ddg.sim; if (s.course !== 'endless' || s.seed !== seed) s.setCourse('endless', seed); const z = 6 - chunk * 24 - 3; s.streamCourse(z); let idx = -1; s.level.checkpoints.forEach((c, i) => { if (c.z > z) idx = i }); s.checkpointIndex = idx; s.restartFromCheckpoint() }"""
HOLD = """() => { const s = window.__ddg.sim; if (s.__held) return; s.__held = true; const o = s.step; s.step = function (...a) { const r = o.apply(this, a), g = s.grandma; if (window.__emergency && s.phase === 'playing') { g.slip = 1; g.emergency = true; g.emergencyTimer = s.emergencyWindow } return r } }"""

def measure(pg, name, settle=1.2, seconds=SECONDS):
    pg.wait_for_timeout(int(settle * 1000))
    pg.evaluate(PROBE)
    pg.evaluate("() => { window.gc && window.gc(); window.__probe.reset() }")
    pg.wait_for_timeout(int(seconds * 1000))
    r = pg.evaluate(READ)
    print(f"{name:26s} {r['calls']:5d} {r['shadowCalls']:5d} {r['mainCalls']:5d} {r['faceCalls']:5d} {r['tris']:8d} {r['msPerFrame'].get('draw main', 0) + r['msPerFrame'].get('draw face', 0):7.2f} {r['msPerFrame'].get('whole picture', 0):7.2f} {r['stepMs']:6.2f} {r['geometries']:5d} {r['textures']:4d} {r['programs']:4d} {r['heapMB'] or 0:6.1f} {r['fps']:6.1f} {r['low1']:6.1f} {r['spikes']:4d}", flush=True)
    return r

def sizes():
    out = {}
    for folder in ('dist', 'dist-poki', 'dist-single'):
        base = os.path.join(ROOT, folder)
        if not os.path.isdir(base): continue
        kinds = {}
        for d, _, fs in os.walk(base):
            for f in fs:
                if '.vite' in d: continue
                raw = open(os.path.join(d, f), 'rb').read()
                k = os.path.splitext(f)[1][1:]
                a = kinds.setdefault(k, [0, 0, 0]); a[0] += 1; a[1] += len(raw)
                a[2] += len(gzip.compress(raw, 6)) if k in ('js', 'css', 'html', 'wasm') else len(raw)
        out[folder] = {k: {'files': v[0], 'kB': round(v[1] / 1000, 1), 'gzip_kB': round(v[2] / 1000, 1)} for k, v in kinds.items()}
        out[folder]['total'] = {'kB': round(sum(v[1] for v in kinds.values()) / 1000, 1), 'gzip_kB': round(sum(v[2] for v in kinds.values()) / 1000, 1)}
    return out

NETS = {'no limit': None, 'fast 4G (9 Mbit/s, 60 ms)': (9e6, 60), 'slow 4G (1.6 Mbit/s, 150 ms)': (1.6e6, 150)}
def startup(browser):
    out = {}
    for name, net in NETS.items():
        ctx = browser.new_context(viewport={'width': W, 'height': H}); ctx.add_init_script(SAVE)
        pg = ctx.new_page(); cdp = ctx.new_cdp_session(pg); cdp.send('Network.enable'); got = [0]
        cdp.on('Network.loadingFinished', lambda e: got.__setitem__(0, got[0] + e['encodedDataLength']))
        if net: cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': net[1], 'downloadThroughput': net[0] / 8, 'uploadThroughput': net[0] / 16})
        t0 = time.time(); pg.goto(URL, wait_until='commit')
        pg.wait_for_function("document.getElementById('load-text') !== null", timeout=120000); cover = time.time() - t0
        pg.wait_for_function("window.__ddg !== undefined && document.getElementById('screen-title').classList.contains('visible')", timeout=120000); menu = time.time() - t0
        pg.click('#btn-play'); pg.wait_for_function("window.__ddg.sim.phase === 'playing'", timeout=60000); playing = time.time() - t0
        fcp = pg.evaluate("() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null")
        out[name] = {'transferred_kB': round(got[0] / 1000), 'first_paint_s': fcp and round(fcp / 1000, 2), 'loading_screen_s': round(cover, 2), 'menu_usable_s': round(menu, 2), 'playing_s': round(playing, 2)}
        print(f'  {name:30s}', out[name], flush=True); ctx.close()
    return out

with sync_playwright() as p:
    flags = ['--js-flags=--expose-gc', '--enable-precise-memory-info', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']
    if not HARDWARE: flags += ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    chrome = os.environ.get('CHROME', '/usr/bin/google-chrome')
    browser = p.chromium.launch(headless=not HARDWARE, args=flags, **({'executable_path': chrome} if os.path.exists(chrome) else {'channel': 'chrome'}))
    result = {'size': [W, H], 'quality': QUALITY, 'sizes': sizes()}
    want = lambda n: not ONLY or any(n.startswith(o) for o in ONLY.split(','))
    if not ONLY: print('First visit'); result['startup'] = startup(browser)
    ctx = browser.new_context(viewport={'width': W, 'height': H}); ctx.add_init_script(SAVE); pg = ctx.new_page()
    pg.goto(URL); pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    result['renderer'] = pg.evaluate("() => { const g = window.__ddg.renderer.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown' }")
    print(f"\nDrawn by: {result['renderer']}{'' if HARDWARE else '   <- the processor, not a graphics card: ignore FPS as a prediction'}\n{W}x{H}, quality {QUALITY}\n")
    print(f"{'situation':26s} {'calls':>5s} {'shad':>5s} {'main':>5s} {'face':>5s} {'triangles':>8s} {'drawJS':>7s} {'picJS':>7s} {'step':>6s} {'geos':>5s} {'tex':>4s} {'prog':>4s} {'heap':>6s} {'fps':>6s} {'1%low':>6s} spikes", flush=True)
    S = result['situations'] = {}
    if want('menu'): S['menu'] = measure(pg, '1 main menu', 2)
    def play(team=1):
        pg.evaluate("() => { document.querySelector('#team-chips .chip[data-ai=\"%d\"]').click(); document.getElementById('btn-play').click() }" % team)
        pg.wait_for_function("window.__ddg.sim.phase === 'playing'"); pg.evaluate(HOLD)
    play()
    walk = lambda: pg.keyboard.down('KeyW')
    for key, name, at in (('living', '2 living room', -1), ('kitchen', '3 kitchen', 0), ('outdoor', '4 neighbourhood', 3), ('market', '5 market', 5), ('bingo', '6 bingo hall', 7)):
        if want(key): pg.evaluate(STORY, at); S[key] = measure(pg, name)
    if want('endless'): pg.evaluate(ENDLESS, {'seed': 4242, 'chunk': 6}); S['endless'] = measure(pg, '7 endless')
    if want('traffic'):
        pg.evaluate("() => { window.__ddg.sim.difficulty = 'hard' }")
        n = pg.evaluate("() => { const s = window.__ddg.sim; if (s.course !== 'endless' || s.seed !== 4242) s.setCourse('endless', 4242); for (let n = 12; n < 90; n++) { s.streamCourse(6 - n * 24 - 3); if (s.chunks.get(n)?.roads.length) return n } return 12 }")
        pg.evaluate(ENDLESS, {'seed': 4242, 'chunk': n}); S['traffic'] = measure(pg, '8 road crossing, hard'); pg.evaluate("() => { window.__ddg.sim.difficulty = 'normal' }")
    if want('four'):
        pg.evaluate("() => { const s = window.__ddg.sim; s.setAiCount(3) }"); pg.evaluate(ENDLESS, {'seed': 4242, 'chunk': 6}); walk(); S['four'] = measure(pg, '9 four carriers, walking'); pg.keyboard.up('KeyW')
    if want('emergency'): pg.evaluate(ENDLESS, {'seed': 4242, 'chunk': 6}); pg.wait_for_timeout(600); pg.evaluate("() => { window.__emergency = true }"); S['emergency'] = measure(pg, '11 emergency, four'); pg.evaluate("() => { window.__emergency = false }")
    if want('face'):
        pg.evaluate(ENDLESS, {'seed': 4242, 'chunk': 6}); pg.evaluate("() => { const h = window.__ddg.hud; h.__r = h.portraitRect; h.portraitRect = () => null }"); S['face_off'] = measure(pg, '12 face window off')
        pg.evaluate("() => { delete window.__ddg.hud.portraitRect }"); S['face_on'] = measure(pg, '12 face window on')
    # the same places on the same route with and without the machines (an older build has other obstacles there)
    if want('machines'):
        for chunk, what in ((5, 'hammer'), (7, 'belt'), (11, 'water'), (35, 'deep in a run')):
            pg.evaluate("() => { window.__ddg.sim.setAiCount(1) }"); pg.evaluate(ENDLESS, {'seed': 4242, 'chunk': chunk}); S[f'machines_{chunk}'] = measure(pg, f'13 chunk {chunk}: {what}')
    ctx.close()
    if want('multiplayer'):
        ctx = browser.new_context(viewport={'width': W, 'height': H}); ctx.add_init_script(SAVE); A, B = ctx.new_page(), ctx.new_page()
        A.goto(URL + '?net=local'); A.wait_for_function('window.__ddg !== undefined', timeout=60000); A.click('#btn-online'); A.click('#btn-create')
        A.wait_for_function("document.getElementById('screen-room').classList.contains('visible')"); B.goto(f"{URL}?net=local&room={A.inner_text('#room-code').strip().lower()}")
        B.wait_for_function("window.__ddg?.match?.slots.length === 2", timeout=30000); B.click('#btn-ready'); A.wait_for_function("!document.getElementById('btn-start').disabled"); A.click('#btn-start'); B.wait_for_function('window.__ddg.match.started')
        A.bring_to_front(); S['multiplayer_host'] = measure(A, '10 multiplayer, host', 2); B.bring_to_front(); S['multiplayer_guest'] = measure(B, '10 multiplayer, guest', 2); ctx.close()
    browser.close()
httpd.shutdown()
print('\ncalls = shad (shadow pass) + main + face (Grandma\'s window). drawJS / picJS: JavaScript ms per frame spent drawing / preparing and drawing. step: ms per 1/60 s of game.')
if OUT:
    with open(OUT, 'w') as f: json.dump(result, f, indent=1)
