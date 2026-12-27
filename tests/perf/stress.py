"""
Plays the game for a long time in every way that loads and unloads things, and watches for anything that only grows.

    npm run build && npm run report:stress                 30 minutes
    python3 tests/perf/stress.py --minutes 5               a quick look
    python3 tests/perf/stress.py --minutes 60 --hardware   on this computer's graphics card (opens a window)

One round: Endless with the self-playing team, jumping ahead a few chunks, falling and retrying, a wig and a slipper
tantrum, every graphics level, Story, back to the menu; every fourth round an online game that a second window joins and
leaves. After each round it returns to the same menu, collects garbage and writes down what is still there.
A leak shows as a line that keeps climbing between the first and the last third, not as a high number.
"""
import functools, http.server, json, os, socketserver, statistics, sys, threading, time
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
MINUTES, OUT, HARDWARE = float(arg('--minutes', '30')), arg('--json'), '--hardware' in sys.argv
ROOT, PORT = os.path.abspath(arg('--root', os.path.join(HERE, '..', '..'))), int(arg('--port', '4321'))
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=os.path.join(ROOT, 'dist')))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{PORT}/index.html'
SAVE = "try { if (!localStorage.getItem('ddg.progress.v1')) localStorage.setItem('ddg.progress.v1', JSON.stringify({ tutorial: 'done', aiTeammates: 3 })) } catch (e) {}"
STATE = """() => { const d = window.__ddg, R = d.renderer, i = R.renderer.info, s = d.sim; let nodes = 0; R.scene.traverse(() => nodes++);
  return { geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs.length, 'scene objects': nodes, 'model copies': d.assets.liveCount, 'chunk groups': R.chunkGroups.size, 'vehicle models': R.movers.size,
    'cookie models': R.cookies.size, 'flags kept': R.cpFlags.size, 'lights kept': R.crossingLights.size, particles: R.effects.active, 'physics bodies': s.world.bodies.len(), 'physics colliders': s.world.colliders.len(), 'sim listeners': Object.values(s.events.handlers).reduce((a, v) => a + v.length, 0) } }"""
errors = []
with sync_playwright() as p:
    flags = ['--js-flags=--expose-gc', '--enable-precise-memory-info', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required']
    if not HARDWARE: flags += ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    chrome = os.environ.get('CHROME', '/usr/bin/google-chrome')
    b = p.chromium.launch(headless=not HARDWARE, args=flags, **({'executable_path': chrome} if os.path.exists(chrome) else {'channel': 'chrome'}))
    ctx = b.new_context(viewport={'width': 480, 'height': 270}); ctx.add_init_script(SAVE)
    def new():
        g = ctx.new_page(); g.on('pageerror', lambda e: errors.append(str(e)[:300])); g.on('console', lambda m: m.type == 'error' and errors.append(m.text[:300])); return g
    pg = new(); cdp = ctx.new_cdp_session(pg); cdp.send('Performance.enable')
    pg.goto(URL + '?autopilot&net=local'); pg.wait_for_function('window.__ddg !== undefined', timeout=60000)
    js, wait = pg.evaluate, pg.wait_for_timeout
    js("""() => { const d = window.__ddg; window.__n = { chunks: new Set(), steps: 0, frames: [], sounds: 0, most: 0 }; const st = d.sim.step.bind(d.sim); d.sim.step = (...a) => { window.__n.steps++; return st(...a) };
        const sc = d.sim.streamCourse.bind(d.sim); d.sim.streamCourse = (...a) => { const r = sc(...a); for (const k of d.sim.chunks.keys()) window.__n.chunks.add(d.sim.seed + ':' + k); return r };
        let l = 0; const f = t => { if (l && window.__n.time) window.__n.frames.push(t - l); l = t; requestAnimationFrame(f) }; requestAnimationFrame(f) }""")
    menu = lambda: js("() => { const h = document.getElementById('btn-pause-menu') || [...document.querySelectorAll('#screen-pause .btn')].at(-1); window.__ddg.hud.actions?.menu?.() ?? h?.click() }")
    log, menus, retries, rooms, t0 = [], 0, 0, 0, time.time()
    def start(course, seed):
        js("([c, seed]) => { const s = window.__ddg.sim; s.setCourse(c, seed); s.resetToMenu(); window.__ddg.hud.show('screen-title'); document.getElementById('btn-play').click() }", [course, seed]); pg.wait_for_function("window.__ddg.sim.phase !== 'ready'", timeout=20000)
    def to_menu():
        js("() => { const d = window.__ddg; if (d.sim.phase === 'playing') d.sim.pause(true); d.hud.show('screen-pause') }"); wait(80)
        pg.click('#screen-pause >> text=/menu/i'); pg.wait_for_function("window.__ddg.sim.phase === 'ready' && document.getElementById('screen-title').classList.contains('visible')", timeout=20000)
    k = 0
    while time.time() - t0 < MINUTES * 60:
        k += 1
        start('endless', 1000 + k % 7); js('() => { window.__n.frames = []; window.__n.time = true }'); wait(14000)
        frames = js('() => { window.__n.time = false; const f = window.__n.frames.sort((a, b) => a - b); return [f[f.length >> 1], f[Math.floor(f.length * 0.99)]] }')
        for n in range(1, 9): # run ahead: chunks are built and thrown away
            js("(n) => { const s = window.__ddg.sim, z = 6 - n * 24 - 3; s.streamCourse(z); let i = -1; s.level.checkpoints.forEach((c, q) => { if (c.z > z) i = q }); s.checkpointIndex = i; s.restartFromCheckpoint() }", (k % 9) * 8 + n * 2); wait(180)
        for q in ('low', 'medium', 'high', 'auto'): js("(q) => document.getElementById('quality-' + q).click()", q); wait(120)
        js("() => { const s = window.__ddg.sim; s.tantrumTimer = 3; s.popWig(); }"); wait(2500)
        for _ in range(3): js("() => { const s = window.__ddg.sim; if (s.phase === 'playing') s.dropGrandma(true) }"); wait(700); js('() => window.__ddg.sim.runOver ? window.__ddg.sim.restartLevel() : window.__ddg.sim.restartFromCheckpoint()'); retries += 1; wait(300)
        to_menu(); menus += 1
        start('story', 1); wait(3500); js("(i) => { const s = window.__ddg.sim; s.checkpointIndex = i; s.restartFromCheckpoint() }", k % 8); wait(2500); to_menu(); menus += 1
        if k % 4 == 0:
            pg.click('#btn-online'); pg.click('#btn-create'); pg.wait_for_function("document.getElementById('screen-room').classList.contains('visible')", timeout=15000); code = pg.inner_text('#room-code').strip().lower()
            g2 = new(); g2.goto(f'{URL}?net=local&room={code}'); g2.wait_for_function('window.__ddg?.match?.slots.length === 2', timeout=60000); g2.click('#btn-ready'); pg.wait_for_function("!document.getElementById('btn-start').disabled", timeout=20000); pg.click('#btn-start')
            g2.wait_for_function('window.__ddg.match.started && window.__ddg.match.snapsReceived > 20', timeout=60000); g2.close(); pg.bring_to_front(); wait(3500)
            js("() => window.__ddg.hud.show('screen-pause')"); wait(80); pg.click('#screen-pause >> text=/menu/i'); pg.wait_for_function("window.__ddg.sim.phase === 'ready' && !window.__ddg.match", timeout=20000); rooms += 1
        js("() => { const s = window.__ddg.sim; s.setAiCount(3); s.setCourse('endless', 4242); s.resetToMenu(); window.__ddg.hud.show('screen-title') }"); wait(1500)
        for _ in range(3): js('() => window.gc && window.gc()'); wait(150)
        m = {x['name']: x['value'] for x in cdp.send('Performance.getMetrics')['metrics']}
        row = {'minute': round((time.time() - t0) / 60, 1), 'heap MB': round(m['JSHeapUsedSize'] / 1048576, 1), 'page listeners': m['JSEventListeners'], 'page elements': m['Nodes'], 'sound parts': m.get('AudioHandlers', 0), 'frame ms': round(frames[0], 1), 'slow frame ms': round(frames[1], 1), **js(STATE)}
        log.append(row)
        if k == 1: print('round ' + ' | '.join(row))
        print(f'{k:3d}   ' + ' | '.join(str(v) for v in row.values()), flush=True)
    total = js('() => ({ chunks: window.__n.chunks.size, steps: window.__n.steps })'); b.close()
httpd.shutdown()
third = max(1, (len(log) - 1) // 3); first, last = log[1:1 + third] or log[:1], log[-third:]
print(f"\n{(time.time() - t0) / 60:.1f} minutes, {k} rounds: {total['chunks']} different Endless chunks, {total['steps'] / 3600:.1f} minutes of game time, {menus} trips to the menu and back, {retries} retries, {rooms} online games, {len(errors)} errors")
grew = []
for key in log[0]:
    if key == 'minute' or log[0][key] is None: continue
    a, z = statistics.mean(r[key] for r in first), statistics.mean(r[key] for r in last)
    limit = {'heap MB': max(3, a * 0.12), 'frame ms': max(6, a * 0.35), 'slow frame ms': max(30, a * 0.8)}.get(key, max(3, a * 0.05))
    bad = z - a > limit
    if bad: grew.append(key)
    print(f"  {key:18s} first third {a:9.1f}   last third {z:9.1f}   {'GREW' if bad else 'steady'}")
if errors: print('errors:', errors[:5])
if OUT:
    with open(OUT, 'w') as f: json.dump({'rounds': log, 'grew': grew, 'errors': errors, 'total': total, 'menus': menus, 'retries': retries, 'rooms': rooms, 'minutes': (time.time() - t0) / 60}, f, indent=1)
print('STRESS', 'FAIL: ' + ', '.join(grew + (['errors'] if errors else [])) if grew or errors else 'PASS')
sys.exit(1 if grew or errors else 0)
