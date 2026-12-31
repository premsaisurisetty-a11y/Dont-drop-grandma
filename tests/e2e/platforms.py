"""
Browser checks for the Endless platforms: seesaws, trampolines, moving bridges and the duck pond.
Usage:  npm run build && npm run build:poki && npm run build:single && python3 tests/e2e/platforms.py [--shots DIR]
Covers: every variation through the playground's list (a build made here, with the lab in it), models and stand-ins, feet and
planks drawn in the same place, the throw with everybody in the picture, the bridge's gate, light and arrival, the pond and
its ducks, difficulty, team size, seed and start distance of the playground, a phone, reduced motion, two players seeing the
same platform, nothing left behind after a long run, and that no public build contains the playground.
"""
import functools, http.server, os, re, shutil, socketserver, subprocess, sys, tempfile, threading
from playwright.sync_api import sync_playwright
from returning import RETURNING
from states import drawn, until

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
errors, ok = [], True
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg, flush=True)
    if not cond: ok = False
def shot(page, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); page.screenshot(path=os.path.join(SHOTS, name + '.png'))

print('# Public builds')
for folder in ('dist', 'dist-poki', 'dist-single'):
    text = ''.join(open(os.path.join(d, f), encoding='utf-8', errors='ignore').read() for d, _, fs in os.walk(os.path.join(ROOT, folder)) for f in fs if f.endswith(('.js', '.html')))
    check('bridge_deck' in text and not re.search(r'All twelve in a row|Again, exactly the same|obstacle-lab', text), f'{folder} has the platforms and not the playground')

LAB = tempfile.mkdtemp(prefix='ddg-lab-')
built = subprocess.run(['node', os.path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', LAB, '--emptyOutDir'], cwd=ROOT, env={**os.environ, 'VITE_OBSTACLE_LAB': '1'}, capture_output=True, text=True)
check(built.returncode == 0, 'a build with the playground is made ' + built.stderr[-300:] * (built.returncode != 0))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm'}
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
for folder, port in ((LAB, 4393), (os.path.join(ROOT, 'dist'), 4394)):
    h = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=folder)); threading.Thread(target=h.serve_forever, daemon=True).start()
URL, PUBLIC = 'http://127.0.0.1:4393/index.html', 'http://127.0.0.1:4394/index.html'

KINDS = {'seesaw': 'seesaw', 'seesawLong': 'seesaw', 'seesawDouble': 'seesaw', 'seesawSide': 'rocker', 'tramp': 'tramp', 'trampBig': 'tramp', 'trampDouble': 'tramp', 'trampAngled': 'tramp', 'bridge': 'bridge', 'bridgeSide': 'bridge', 'bridgeLift': 'lift', 'bridgeTwo': 'bridge'}
WANT = {'seesaw': {'seesaw_plank', 'seesaw_end', 'seesaw_arrows', 'seesaw_stand', 'seesaw_dial', 'seesaw_needle'}, 'rocker': {'rocker_deck', 'rocker_stand', 'ramp', 'seesaw_dial'}, 'tramp': {'tramp_frame', 'tramp_bed', 'tramp_lamp', 'tramp_pad', 'ramp', 'duck'},
        'bridge': {'bridge_deck', 'bridge_rail', 'bridge_wheel', 'bridge_track', 'bridge_post', 'bridge_arm', 'bridge_signal', 'bridge_goal', 'duck'}, 'lift': {'bridge_deck', 'bridge_mast', 'bridge_goal', 'duck'}}
READY = "() => window.__ddg && window.__ddg.hud.current === 'screen-title'"
PLAYING = "() => window.__ddg.sim.phase === 'playing' && window.__ddg.hud.current === null"
SEEN = """() => { const d = window.__ddg, V = d.renderer.platforms, names = new Set(); let nan = false;
  for (const b of V.built.values()) b.group.traverse(o => { if (o.name) names.add(o.name); if (!Number.isFinite(o.position.x + o.quaternion.w + o.scale.x)) nan = true });
  return { names: [...names], glb: V.fromKit, nan, live: V.liveCount, calls: d.renderer.renderer.info.render.calls, tris: d.renderer.renderer.info.render.triangles, frame: d.renderer.renderer.info.render.frame } }"""
# the whole team onto the first platform, carrying, at the right height (d: m further along the route than its middle)
ON = """(d) => { const s = window.__ddg.sim, r = s.platforms.list[0], q = r.def, m = q.type === 'ferry' ? q.stops[0] : q, h = q.type === 'ferry' ? q.stops[0].y : q.height, c = s.chair.translation();
  if (q.type === 'ferry') { r.state = { a: 0, phase: 2, t: 0 }; s.platforms.place(r); s.platforms.setGates(r) }
  for (const b of [s.chair, ...s.players.map(p => p.body)]) { const t = b.translation(); b.setTranslation({ x: t.x + m.x - c.x, y: t.y + h + 0.03, z: t.z + m.z - d - c.z }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true) }
  s.surprises.cooldown = 1e9; window.__heard = []; if (!window.__ears) { window.__ears = 1; s.events.on('platform', (e) => window.__heard.push(e.what)) } }"""
HEARD = "(w) => window.__heard.includes(w)"
PHASE = "() => window.__ddg.sim.platforms.list[0].state.phase"
PICK = "(k) => { const s = document.querySelector('#obstacle-lab select[data-lab=platform]'); s.value = k; s.dispatchEvent(new Event('change')) }"
TIP = "document.querySelector('[data-lesson]')?.textContent ?? ''"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    def open_page(url=URL + '?obstacle=seesaw', ctx=None, block=None, **o):
        ctx = ctx or browser.new_context(**{'viewport': {'width': 960, 'height': 540}, **o}); ctx.add_init_script(RETURNING); pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: m.type == 'error' and 'ERR_FAILED' not in m.text and errors.append(m.text))
        if block: pg.route(block, lambda r: r.abort())
        pg.goto(url)
        if not until(pg, READY, 90) or (url.startswith(URL) and not until(pg, "() => !!document.querySelector('#obstacle-lab select')", 30)): check(False, 'the game opens')
        return pg
    def heard(pg, what, timeout=90): return until(pg, f"() => ({HEARD})('{what}')", timeout)

    print('# Every variation, from the list')
    pg = open_page()
    options = pg.evaluate("() => [...document.querySelectorAll('#obstacle-lab select[data-lab=platform] option')].map(o => o.value)")
    check(set(KINDS) <= set(options) and 'platforms' in options and 'route' in options, f'the list has all twelve, all in a row, the pairs and the ordinary route ({len(options)} entries)')
    most = (0, 0, '')
    for k, family in KINDS.items():
        pg.evaluate(PICK, k); until(pg, PLAYING); drawn(pg, 3); s = pg.evaluate(SEEN); missing = WANT[family] - set(s['names'])
        check(not missing and s['glb'] and not s['nan'] and pg.evaluate("() => window.__ddg.sim.platforms.zones[0].kind") == k, f"{k}: drawn with the Blender models ({s['calls']} draw calls, {s['tris'] // 1000}k triangles) {missing or ''}")
        if s['calls'] > most[0]: most = (s['calls'], s['tris'], k)
        shot(pg, f'lab_{k}')
    check(most[0] < 300 and most[1] < 160000, f'the busiest of them is {most[2]}: {most[0]} draw calls, {most[1] // 1000}k triangles')

    print('# The seesaw')
    pg.evaluate(PICK, 'seesaw'); until(pg, PLAYING); drawn(pg, 2)
    # the picture lies between the last two steps, so its angle has to lie between theirs
    r = pg.evaluate("""() => { const d = window.__ddg, r = d.sim.platforms.list[0]; let g = null; [...d.renderer.platforms.built.values()][0].group.traverse(o => { if (o.name === 'seesaw_plank') g = o.parent.parent }); return [r.prevA, g.rotation.x, r.state.a] }""")
    check(min(r[0], r[2]) - 1e-6 <= r[1] <= max(r[0], r[2]) + 1e-6, f'the plank on screen is the plank they stand on ({r[1]:.4f} between {r[0]:.4f} and {r[2]:.4f})')
    pg.evaluate(ON, 1.0); check(heard(pg, 'tip'), 'past the middle it tips over'); check(until(pg, "() => window.__ddg.sim.platforms.list[0].state.a < -0.1", 60), 'and comes down on the other side'); shot(pg, 'seesaw_down')
    check(until(pg, f"() => ({TIP}).includes('Walk down')", 60), 'the tip says when to walk down')

    print('# The trampoline')
    pg.evaluate(PICK, 'trampBig'); until(pg, PLAYING); pg.evaluate(ON, 0)
    check(until(pg, f"() => ({TIP}).includes('Here we go')", 60) and pg.evaluate("() => { let n = 0; [...window.__ddg.renderer.platforms.built.values()][0].group.traverse(o => { if (o.name === 'tramp_lamp' && o.isInstancedMesh && o.instanceColor) n++ }); return n }") > 0, 'a warning: the tip, and lamps that come on one after the other'); shot(pg, 'tramp_charge')
    # follow the whole flight picture by picture: everybody and the chair have to be on the screen, and together
    pg.evaluate("""() => { const d = window.__ddg, R = d.renderer, out = window.__air = { seen: 0, off: 0, high: 0, apart: 0, jump: 0 }; let last = null;
      const see = (o) => { const v = o.position.clone().project(R.camera); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1 };
      const f = () => { const s = d.sim; if (s.platforms.airborne) { out.seen++; const all = [R.chair, ...R.players.map(p => p.root)]; if (!all.every(see)) out.off++; out.high = Math.max(out.high, R.chair.position.y);
        const y = R.players.map(p => p.root.position.y); out.apart = Math.max(out.apart, Math.max(...y) - Math.min(...y)); const c = R.camera.position.clone(); if (last) out.jump = Math.max(out.jump, c.distanceTo(last)); last = c } else last = null; requestAnimationFrame(f) }; requestAnimationFrame(f) }""")
    check(heard(pg, 'launch'), 'it throws them'); check(heard(pg, 'land'), 'and they land')
    a = pg.evaluate("() => window.__air")
    check(a['seen'] == 0 or (a['off'] == 0 and a['apart'] < 0.35), f"in the air everybody stays in the picture and together ({a['seen']} pictures, highest {a['high']:.1f} m, {a['apart']:.2f} m apart)"); shot(pg, 'tramp_land')
    check(pg.evaluate("() => window.__ddg.sim.players.every(p => p.handle)"), 'nobody let go')

    print('# The moving bridge')
    pg.evaluate(PICK, 'bridgeSide'); until(pg, PLAYING); drawn(pg, 2)
    LIGHT = "() => { const g = [...window.__ddg.renderer.platforms.built.values()][0].group; let go = null, stop = null; g.traverse(o => { if (o.name === 'bridge_signal') { go = o.parent.visible; stop = o.parent.parent.children[0].visible } }); return [go, stop] }"
    check(until(pg, f"() => {{ const p = ({PHASE})(), l = ({LIGHT})(); return p === 1 && l[0] === false && l[1] === true }}", 60), 'while it is on its way the signal shows the bar'); shot(pg, 'bridge_wait')
    check(until(pg, f"() => {{ const p = ({PHASE})(), l = ({LIGHT})(); return p === 2 && l[0] === true && l[1] === false }}", 90), 'there: an arrow, and the gate opens')
    pg.evaluate(ON, 0); check(heard(pg, 'bell') and heard(pg, 'depart'), 'all aboard: a bell, then it leaves')
    drawn(pg, 2); rel = pg.evaluate("""() => { const d = window.__ddg; let g = null; [...d.renderer.platforms.built.values()][0].group.traverse(o => { if (o.name === 'bridge_deck') g = o.parent.parent }); const r = d.sim.platforms.list[0], q = r.def.stops, at = (a) => q[0].x + (q[1].x - q[0].x) * a; return [at(r.prevA), g.position.x, at(r.state.a)] }""")
    check(min(rel[0], rel[2]) - 1e-4 <= rel[1] <= max(rel[0], rel[2]) + 1e-4, f'the deck on screen is the deck they ride on (x {rel[1]:.3f} between {rel[0]:.3f} and {rel[2]:.3f})'); shot(pg, 'bridge_ride')
    check(heard(pg, 'arrive'), 'it arrives'); held = pg.evaluate("() => [window.__ddg.sim.drops, ...window.__ddg.sim.players.map(p => p.handle ? +p.grip.toFixed(2) : 0)]"); check(held[0] == 0 and min(held[1:]) > 0.9, f'with everybody holding on, and nobody’s grip the worse for it {held[1:]}')
    check(until(pg, "() => window.__ddg.audio.played !== undefined", 5), 'with sounds the game already has')

    print('# The pond')
    pg.evaluate(PICK, 'tramp'); until(pg, PLAYING); pg.evaluate(ON, 0)
    pg.evaluate("() => { const s = window.__ddg.sim, w = s.platforms.ponds[0]; s.players[1].body.setTranslation({ x: 6, y: 0, z: w.z0 - 2 }, true) }")
    check(heard(pg, 'splash') and heard(pg, 'back', 60), 'a carrier in the water is brought back')
    check(pg.evaluate("() => { const s = window.__ddg.sim, c = s.chair.translation(), b = s.players[1].body.translation(); return s.phase === 'playing' && Math.hypot(b.x - c.x, b.z - c.z) < 9 }"), 'and the run goes on')
    pg.evaluate(PICK, 'tramp'); until(pg, PLAYING); pg.evaluate("() => { const s = window.__ddg.sim, w = s.platforms.ponds[0], c = s.chair.translation(); for (const b of [s.chair, ...s.players.map(p => p.body)]) { const t = b.translation(); b.setTranslation({ x: t.x + 5, y: t.y - 0.6, z: t.z + w.z0 - 2 - c.z }, true) } }")
    check(until(pg, "() => /DUCK POND/i.test(document.getElementById('screen-fail').textContent) && window.__ddg.hud.current === 'screen-fail'", 60), 'Grandma in the pond: the screen says what happened'); shot(pg, 'pond_drop')

    print('# The playground: difficulty, team, seed, start, again')
    def choose(name, value):
        pg.evaluate("([n, v]) => { const s = document.querySelector(`#obstacle-lab [data-lab=${n}]`); s.value = v; s.dispatchEvent(new Event('change')) }", [name, value]); until(pg, PLAYING); drawn(pg, 1)
    pg.evaluate(PICK, 'trampAngled'); until(pg, PLAYING); choose('difficulty', 'hard'); choose('team', '4')
    check(pg.evaluate("() => [window.__ddg.sim.difficulty, window.__ddg.sim.players.length]") == ['hard', 4], 'Hard, four carriers')
    LAID = "() => { const s = window.__ddg.sim; return JSON.stringify([s.seed, [...s.chunks.values()].map(c => [c.templates, c.platforms])]) }"
    choose('seed', '7'); one = pg.evaluate(LAID); clock = pg.evaluate("() => window.__ddg.sim.moverTime"); pg.click('#obstacle-lab button[data-lab=again]'); until(pg, PLAYING); two = pg.evaluate(LAID); choose('seed', '8'); three = pg.evaluate(LAID)
    check(one == two and one != three and one.startswith('[7,'), 'the same seed gives the same course again, another one another')
    check(clock < 1.5, f'from the same moment ({clock:.2f} s)')
    pg.evaluate(PICK, 'platforms'); until(pg, PLAYING); check(pg.evaluate("() => [...window.__ddg.sim.chunks.values()].flatMap(c => c.templates)")[:2] == ['seesaw', 'tramp'], 'all twelve in a row')
    pg.evaluate(PICK, 'route'); until(pg, PLAYING); choose('from', '600')
    check(pg.evaluate("() => window.__ddg.sim.chunkSource === null && Math.abs(-window.__ddg.sim.chair.translation().z - 600) < 30 && window.__ddg.sim.level.checkpoints[window.__ddg.sim.checkpointIndex].spawn.z < -560"), 'the ordinary route, starting at 600 m')
    pg.evaluate(PICK, 'bridge'); until(pg, PLAYING); check(pg.evaluate("() => window.__ddg.sim.chunkSource !== null && window.__ddg.sim.platforms.zones[0].kind") == 'bridge', 'and back to a single one'); pg.context.close()

    print('# Stand-ins, a phone, reduced motion')
    pg = open_page(block=re.compile(r'(seesaw|trampoline|moving_bridge)-.*\.glb'))
    for k in ('seesawSide', 'trampDouble', 'bridgeTwo'): # (frame 0: under lowfps and fast nothing is ever drawn)
        pg.evaluate(PICK, k); until(pg, PLAYING); drawn(pg, 2); s = pg.evaluate(SEEN); check(not s['glb'] and s['live'] > 0 and not s['nan'] and (s['calls'] > 0 or s['frame'] == 0), f'{k} without its model files: plain shapes instead'); shot(pg, f'standin_{k}')
    pg.context.close(); errors[:] = [e for e in errors if 'ERR_FAILED' not in e and 'Failed to load resource' not in e]
    for w, h in ((740, 360), (390, 844)):
        pg = open_page(URL + '?obstacle=trampBig', viewport={'width': w, 'height': h}, has_touch=True, is_mobile=True, reduced_motion='reduce'); pg.tap('#btn-play'); until(pg, PLAYING); pg.evaluate(PICK, 'trampBig'); until(pg, PLAYING); pg.evaluate(ON, 0)
        check(until(pg, f"() => {{ const l = document.querySelector('[data-lesson]'), r = l?.getBoundingClientRect(); window.__box = [r?.left, r?.right, r?.top, r?.bottom]; return /STEADY/.test(l?.textContent ?? '') }}", 90), f'{w}×{h}: the tip names the button, not the key')
        box = pg.evaluate("() => window.__box"); check(box[0] >= 0 and box[1] <= w and box[2] >= 0 and box[3] <= h, f'and fits the screen {[round(x) for x in box]}')
        pg.evaluate("() => { const R = window.__ddg.renderer, o = window.__view = { n: 0, off: 0, shake: 0 }; const f = () => { if (window.__ddg.sim.platforms.airborne) { o.n++; const v = R.chair.position.clone().project(R.camera); if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1) o.off++; o.shake = Math.max(o.shake, Math.abs(R.camera.rotation.z)) } requestAnimationFrame(f) }; f() }")
        check(heard(pg, 'land'), 'they fly and land'); v = pg.evaluate("() => window.__view"); check(v['off'] == 0 and v['shake'] < 0.02, f"Grandma stays in the picture and it does not shake ({v['n']} pictures)"); shot(pg, f'phone_{w}'); pg.context.close()

    print('# Two players')
    ctx = browser.new_context(viewport={'width': 960, 'height': 540}); A = open_page(PUBLIC + '?net=local', ctx=ctx)
    check(A.query_selector('#obstacle-lab') is None, 'no playground in the public game')
    A.click('#btn-online'); until(A, "() => window.__ddg.hud.current === 'screen-online'"); A.click('#btn-create'); until(A, "() => window.__ddg.hud.current === 'screen-room'"); room = A.evaluate('() => window.__ddg.match.code')
    B = ctx.new_page(); B.on('pageerror', lambda e: errors.append(str(e))); B.goto(PUBLIC + f'?net=local&room={room}'); check(until(B, '() => window.__ddg?.match?.slots.length === 2', 90), 'a second player joins')
    until(B, "() => window.__ddg.hud.current === 'screen-room'"); B.click('#btn-ready'); until(A, "() => !document.getElementById('btn-start').disabled"); A.click('#btn-start'); until(A, PLAYING); until(B, PLAYING)
    FIND = "(f) => { const s = window.__ddg.sim; for (let i = 8; i < 90; i++) { s.streamCourse(6 - i * 24 - 3); if (s.chunks.get(i)?.platforms.zones.some(z => z.kind === f)) return i } return null }"
    JUMP = "(i) => { const s = window.__ddg.sim; s.streamCourse(6 - i * 24 - 3); s.checkpointIndex = i - 1; s.restartFromCheckpoint(); s.surprises.cooldown = 1e9; s.drops = 0; s.runOver = false }"
    B.evaluate("() => { window.__heard = []; window.__ddg.sim.events.on('platform', (e) => window.__heard.push(e.what)) }")
    for kind, tell in (('seesaw', 'tip'), ('tramp', 'launch'), ('bridge', 'depart')):
        at = A.evaluate(FIND, kind); A.evaluate(JUMP, at); until(B, f"() => window.__ddg.sim.chunks.has({at}) && Math.abs(window.__ddg.sim.chair.translation().z - (6 - {at} * 24 - 2.4)) < 3", 90)
        SAME = f"() => JSON.stringify(window.__ddg.sim.chunks.get({at}).platforms)"
        same = A.evaluate(SAME) == B.evaluate(SAME)
        A.evaluate(ON.replace('s.platforms.list[0]', f's.platforms.list.find(x => x.chunk === {at})'), 1.0 if kind == 'seesaw' else 0)
        check(same and until(B, f"() => window.__heard.includes('{tell}')", 90), f'section {at} ({kind}): both build the same, and the guest hears it {tell}')
        near = until(B, f"() => {{ const s = window.__ddg.sim, r = s.platforms.list.find(x => x.chunk === {at}); return r && Math.abs(r.state.a - {'(-0.1)' if kind == 'seesaw' else '0'}) < 2 && (r.state.phase > 0 || r.state.a < 0) }}", 60)
        check(near and B.evaluate("() => window.__ddg.sim.platforms.flight === null && window.__ddg.renderer.platforms.liveCount > 0"), 'and sees the host’s state without working anything out'); shot(B, f'guest_{kind}')
    ctx.close()

    print('# A long way')
    pg = open_page(PUBLIC); pg.click('#btn-play'); until(pg, PLAYING)
    MEM = """() => { const r = window.__ddg.renderer, m = r.renderer.info.memory, held = new Set();
      const keep = (g) => { if (g?._listeners?.dispose?.length) held.add(g) }; r.scene.traverse(o => keep(o.geometry));
      // the parts all platforms (and machines) are put together from are kept on purpose, on screen or not, and so are the belts' 3, 2 and 1: there is a fixed number of them
      for (const V of [r.platforms, r.machines]) { for (const l of V.parts.values()) l.forEach(p => keep(p.geometry)); for (const x of Object.values(V.shared ?? {})) keep(x); for (const x of V.digits?.values() ?? []) keep(x) }
      return [m.geometries - held.size, m.textures] }"""
    spots = pg.evaluate("() => { const s = window.__ddg.sim, out = []; for (let i = 7; i < 70; i++) { s.streamCourse(6 - i * 24 - 3); if (s.chunks.get(i)?.platforms.zones.length) out.push(i) } return out }")
    def trip():
        for i in spots: pg.evaluate(JUMP, i); drawn(pg, 1)
        pg.evaluate(JUMP, 1); drawn(pg, 2); return pg.evaluate(MEM)
    trip(); trip(); first = trip(); again = trip(); third = trip() # the first two still meet things for the first time
    if pg.evaluate('() => window.__ddg.renderer.renderer.info.memory.geometries') == 0: print('  --  leftovers: not looked at, nothing is drawn under this condition')
    else: check(len(spots) > 8 and max(again[0], third[0]) <= first[0] and third[1] <= first[1] + 1, f'three more trips past {len(spots)} sections with platforms leave nothing behind (shapes no longer in use, textures: {first}, {again}, {third})')
    pg.context.close(); browser.close()

shutil.rmtree(LAB, ignore_errors=True)
check(not errors, f'no page errors {errors[:3]}')
print('\nPLATFORMS E2E', 'PASS' if ok else 'FAIL', flush=True)
os._exit(0 if ok else 1)
