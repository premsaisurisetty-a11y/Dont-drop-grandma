"""
Browser checks for the Endless machines: foam hammers, conveyor belts, water cannons.
Usage:  npm run build && npm run build:poki && npm run build:single && python3 tests/e2e/machines.py [--shots DIR]
Covers: every variation and tested combination through the obstacle lab (a build made here, with the lab in it), models and
stand-ins, the machine drawn where the physics has it, the warnings, a hit, the tips on a computer and a phone, reduced
motion, two players seeing the same thing at the same moment, nothing left behind after a long run, and that none of the
public builds contains the lab.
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
    check('foam_barrier' in text and not re.search(r'obstacle-lab|OBSTACLE LAB|ObstacleLab|High chaos|Toys A', text), f'{folder} has the machines and neither the obstacle lab nor the other presets')

LAB = tempfile.mkdtemp(prefix='ddg-lab-')
built = subprocess.run(['node', os.path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', LAB, '--emptyOutDir'], cwd=ROOT, env={**os.environ, 'VITE_OBSTACLE_LAB': '1'}, capture_output=True, text=True)
check(built.returncode == 0, 'a build with the lab is made ' + built.stderr[-300:] * (built.returncode != 0))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm'}
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
for folder, port in ((LAB, 4391), (os.path.join(ROOT, 'dist'), 4392)):
    h = socketserver.ThreadingTCPServer(('127.0.0.1', port), functools.partial(Quiet, directory=folder)); threading.Thread(target=h.serve_forever, daemon=True).start()
URL, PUBLIC = 'http://127.0.0.1:4391/index.html', 'http://127.0.0.1:4392/index.html'

SINGLE = ['hammer', 'hammer2', 'hammerPair', 'hammerSwing', 'beltBack', 'beltForward', 'beltSide', 'beltSplit', 'beltReverse', 'jet', 'jetAlternate', 'jetSweep', 'jetBursts']
COMBOS = ['hammerSwing+hurdle', 'hurdle+hammerSwing', 'hammerSwing+jet', 'jet+hurdle', 'beltBack+hurdle', 'jet+beltBack', 'hammer2+hurdle', 'hammer+milk', 'jet+ramp']
READY = "() => window.__ddg && window.__ddg.hud.current === 'screen-title'"
PLAYING = "() => window.__ddg.sim.phase === 'playing' && window.__ddg.hud.current === null"
# to the checkpoint in front of the first machine, everybody holding on
THERE = "() => { const s = window.__ddg.sim; s.checkpointIndex = 0; s.restartFromCheckpoint(); s.surprises.cooldown = 1e9; }"
# the team right at the line where one waits
LINE = "(d) => { const s = window.__ddg.sim, z = s.machines.zones[0], c = s.chair.translation(), dx = z.x - c.x, dz = z.z0 + d - c.z; for (const b of [s.chair, ...s.players.map(p => p.body)]) { const t = b.translation(); b.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, true) } }"
# what is on screen, next to what the physics works with at the same moment
SEEN = """() => { const d = window.__ddg, s = d.sim, V = d.renderer.machines, g = [...V.built.values()].map(b => b.group); const names = new Set(), glb = V.fromKit; let nan = false;
  for (const q of g) q.traverse(o => { if (o.name) names.add(o.name); if (!Number.isFinite(o.position.x + o.quaternion.w + o.scale.x)) nan = true });
  return { names: [...names], glb, nan, hammers: s.machines.hammers.length, belts: s.machines.belts.length, cannons: s.machines.cannons.length, live: V.liveCount, calls: d.renderer.renderer.info.render.calls, tris: d.renderer.renderer.info.render.triangles } }"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), headless=True, args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'])
    def open_page(url=URL + '?obstacle', ctx=None, block=None, **o):
        ctx = ctx or browser.new_context(**{'viewport': {'width': 960, 'height': 540}, **o}); ctx.add_init_script(RETURNING); pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e))); pg.on('console', lambda m: m.type == 'error' and 'ERR_FAILED' not in m.text and errors.append(m.text))
        if block: pg.route(block, lambda r: r.abort())
        pg.goto(url); check(until(pg, READY, 90), 'the game opens') if not until(pg, READY, 90) else None
        return pg

    print('# Every variation')
    pg = open_page()
    check(pg.locator('#obstacle-lab button[data-lab]').count() == len(SINGLE) + len(COMBOS) + 2 + 4 + 5 + 1, 'the lab lists all 13 variations, 9 combinations, 2 speeds, 3 presets and the course, the truck and balls in 3 versions, and “again”')
    WANT = {'hammer': {'hammer_base', 'hammer_turret', 'hammer_arm', 'foam_barrier'}, 'swing': {'hammer_gantry', 'hammer_arm'}, 'belt': {'belt_roller', 'belt_rail', 'belt_sign', 'belt_arrow', 'belt_lamp'}, 'jet': {'hydrant_body', 'hydrant_nozzle', 'hydrant_valve', 'hydrant_needle', 'hydrant_lamp', 'water_jet', 'water_splash'}}
    most = (0, 0, '')
    for k in SINGLE + COMBOS:
        pg.click(f'#obstacle-lab button[data-lab="{k}"]'); until(pg, PLAYING); pg.evaluate(THERE); pg.evaluate(LINE, 0.4); drawn(pg, 3)
        s = pg.evaluate(SEEN); need = set().union(*[WANT[f] for f in WANT if (f in k and f != 'hammer') or (f == 'hammer' and re.search(r'hammer(2|Pair|\+|$)', k)) or (f == 'swing' and 'Swing' in k)])
        missing = need - set(s['names'])
        check(not missing and s['glb'] and not s['nan'], f"{k}: drawn with the Blender models ({s['calls']} draw calls, {s['tris'] // 1000}k triangles) {missing or ''}")
        if s['calls'] > most[0]: most = (s['calls'], s['tris'], k)
        shot(pg, f'lab_{k}')
    check(most[0] < 300 and most[1] < 160000, f'the busiest of them is {most[2]}: {most[0]} draw calls, {most[1] // 1000}k triangles')

    print('# Drawn where the physics has it')
    pg.click('#obstacle-lab button[data-lab="hammer2"]'); until(pg, PLAYING); pg.evaluate(THERE); drawn(pg, 2)
    # the picture lies between the last two steps of the clock, so its angle has to lie between theirs
    r = pg.evaluate("""() => { const d = window.__ddg, s = d.sim, h = s.machines.hammers[0], g = [...d.renderer.machines.built.values()][0].group; let turn = null; g.traverse(o => { if (o.name === 'hammer_turret' && o.parent.name !== o.name) turn = o.parent });
      const at = (t) => h.phase + h.omega * s.machineScale * t; return [at(s.prevMoverTime), turn.rotation.y, at(s.moverTime)] }""")
    check(min(r[0], r[2]) - 1e-6 <= r[1] <= max(r[0], r[2]) + 1e-6, f'the hammer on screen is the hammer that hits ({r[1]:.3f} between {r[0]:.3f} and {r[2]:.3f})')
    pg.click('#obstacle-lab button[data-lab="beltBack"]'); until(pg, PLAYING); pg.evaluate(THERE); drawn(pg, 2)
    offset = "() => { let y = null; [...window.__ddg.renderer.machines.built.values()][0].group.traverse(o => { const m = o.material && o.material.map; if (m && m.repeat && o.geometry.type === 'PlaneGeometry') y = m.offset.y }); return y }"
    a = pg.evaluate(offset); drawn(pg, 3); check(a is not None and pg.evaluate(offset) != a, 'the belt’s rubber moves')

    print('# What happens to the team')
    pg.evaluate("() => { const s = window.__ddg.sim; window.__felt = []; for (const e of ['knockback', 'bonk', 'nearMiss', 'dialogue']) s.events.on(e, (x) => window.__felt.push(e === 'dialogue' ? x.key : e)) }")
    pg.click('#obstacle-lab button[data-lab="hammer"]'); until(pg, PLAYING); pg.evaluate(THERE)
    until(pg, "() => window.__ddg.sim.realTime > window.__ddg.sim.dialogue.busyUntil") # she finishes one sentence before she starts another
    pg.evaluate("() => (window.__felt.length = 0)"); pg.evaluate(LINE, -3.6)
    check(until(pg, "() => window.__felt.some(e => ['knockback', 'bonk', 'hammerHit'].includes(e))", 90), 'standing in a hammer’s way gets the team hit'); shot(pg, 'hit_hammer')
    check(until(pg, "() => window.__felt.includes('hammerHit')", 30), 'and Grandma says so')
    pg.click('#obstacle-lab button[data-lab="jet"]'); until(pg, PLAYING); pg.evaluate(THERE); pg.evaluate(LINE, -3.7)
    check(until(pg, "() => window.__ddg.sim.machineForces.waterThreat(window.__ddg.sim.chair.translation().z)", 60), 'pressure builds')
    check(until(pg, "() => (document.querySelector('[data-lesson]')?.textContent ?? '').includes('Brace before the water hits!')", 60), 'the tip says to brace'); shot(pg, 'warn_water')
    check(until(pg, "() => window.__ddg.renderer.effects.active > 0 && [...window.__ddg.renderer.machines.built.values()][0].group.children.some(o => o.visible && o.children.some(c => c.name === 'water_jet'))", 60), 'the jet comes, with drops'); shot(pg, 'hit_water')
    pg.context.close()

    print('# Toy truck and beach balls')
    pg = open_page()
    TOYS = "() => { const l = window.__ddg.renderer.toys.live[0]; if (!l) return null; const m = l.arrows.instanceMatrix.array, n = [...Array(l.arrows.count).keys()].filter(i => Math.abs(m[i * 16]) + Math.abs(m[i * 16 + 2]) > 0.01).length; return { shown: l.group.visible, arrows: n } }"
    for k, words in (('truck', 'Wait at the line for the toy truck to pass'), ('balls', 'Wait at the line for the balls to cross')):
        pg.click(f'#obstacle-lab button[data-lab="{k}"]'); until(pg, PLAYING)
        AT_LINE = "() => { const s = window.__ddg.sim, z = s.toyZones[0], c = s.chair.translation(), dz = z.wait - c.z; for (const b of [s.chair, ...s.players.map(p => p.body)]) { const t = b.translation(); b.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true) } for (const p of s.players) p.grip = 1; s.surprises.cooldown = 1e9 }"
        pg.evaluate(AT_LINE); drawn(pg, 2)
        check(until(pg, f"() => {{ const t = ({TOYS})(); return t && t.shown && t.arrows > 0 }}", 30), f'{k}: the lane is painted and arrows run ahead of the toy')
        check(until(pg, f"() => (document.querySelector('[data-lesson]')?.textContent ?? '').includes('{words}')", 60), f'{k}: the tip says to wait at the line'); shot(pg, f'line_{k}')
        check(until(pg, "() => (document.querySelector('[data-lesson]')?.textContent ?? '').includes('Now!')", 60), f'{k}: …and then when to go')
        pg.evaluate("() => { const s = window.__ddg.sim; window.__toy = []; s.toyForces.biggest = 0; if (!window.__toys) { window.__toys = 1; s.events.on('toy', (e) => window.__toy.push(e.power)) } }")
        pg.evaluate("() => { const s = window.__ddg.sim, dz = s.toyZones[0].lanes[0] - s.chair.translation().z; for (const b of [s.chair, ...s.players.map(p => p.body)]) { const t = b.translation(); b.setTranslation({ x: t.x, y: t.y, z: t.z + dz }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true) } }")
        check(until(pg, "() => window.__toy.some((p) => p >= 0.5)", 60), f'{k}: standing in the lane gets the team hit')
        top = "() => { const d = window.__ddg; return Math.max(...[...d.renderer.movers].filter(([m]) => m.def.toy).map(([, r]) => r.obj.position.y)) }"
        check(until(pg, f"() => ({top})() > 1.2", 30), f'{k}: and the toy leaps over them'); shot(pg, f'leap_{k}')
        biggest = pg.evaluate("() => window.__ddg.sim.toyForces.biggest"); check(0 < biggest <= {'truck': 420, 'balls': 230}[k] + 0.001, f'{k}: the thump stayed within its limit ({biggest:.0f} N·s)')
    pg.keyboard.press('4'); until(pg, PLAYING); drawn(pg, 2)
    check(pg.evaluate("() => { const s = window.__ddg.sim; return !s.toys.bounded && s.toyPace.ball === 1 && !s.movers.find(m => m.def.toy).collider.isSensor() }") and not pg.evaluate(TOYS)['shown'], 'version A is the old one: solid, one speed, no marks')
    pg.keyboard.press('6'); until(pg, PLAYING); pg.context.close()

    print('# Stand-ins, reduced motion, phone')
    pg = open_page(URL + '?obstacle=jetAlternate', block=re.compile(r'(hammer|conveyor|water_cannon)-.*\.glb')); pg.click('#btn-play'); until(pg, PLAYING)
    for k in ('jetAlternate', 'hammerSwing', 'beltSplit'):
        pg.click(f'#obstacle-lab button[data-lab="{k}"]'); until(pg, PLAYING); pg.evaluate(THERE); drawn(pg, 2); s = pg.evaluate(SEEN); check(not s['glb'] and s['live'] > 0 and not s['nan'], f'{k} without its model files: plain shapes instead')
        shot(pg, f'standin_{k}')
    pg.context.close(); errors[:] = [e for e in errors if 'ERR_FAILED' not in e and 'Failed to load resource' not in e]
    pg = open_page(URL + '?obstacle=jet', viewport={'width': 740, 'height': 360}, has_touch=True, is_mobile=True, reduced_motion='reduce'); pg.tap('#btn-play'); until(pg, PLAYING); pg.evaluate(THERE); pg.evaluate(LINE, -1.2)
    # look and measure in the same moment: the tip goes away again when the water stops
    check(until(pg, "() => { const l = document.querySelector('[data-lesson]'), r = l?.getBoundingClientRect(); window.__box = [r?.left, r?.right, r?.top, r?.bottom]; return /Brace before the water hits!.*STEADY/.test(l?.textContent ?? '') }", 90), 'on a phone the tip names the button, not the key')
    box = pg.evaluate("() => window.__box"); check(box[0] >= 0 and box[1] <= 740 and box[2] >= 0 and box[3] <= 360, f'and fits the screen {[round(x) for x in box]}')
    check(until(pg, "() => window.__ddg.sim.machines.cannons.length > 0 && window.__ddg.renderer.effects.active === 0", 30), 'reduced motion: no flying drops'); shot(pg, 'phone_water'); pg.context.close()

    print('# A, B and C on the same course')
    pg = open_page(URL + '?obstacle=course&impact=current'); pg.click('#btn-play'); until(pg, PLAYING)
    LAID = "() => { const s = window.__ddg.sim; return JSON.stringify([s.seed, s.machines, [...s.chunks.values()].map(c => c.templates)]) }"
    laid, clock, hits = [], [], []
    for i, k in enumerate(('current', 'enhanced', 'chaos')):
        (pg.click(f'#obstacle-lab button[data-lab="impact {k}"]') if i else pg.keyboard.press('1')); until(pg, PLAYING)
        clock.append(pg.evaluate("() => window.__ddg.sim.moverTime")); laid.append(pg.evaluate(LAID)); hits.append(pg.evaluate("() => window.__ddg.sim.impact.hammer.direct.speed"))
    check(len(set(laid)) == 1 and 'hammer' in laid[0], 'the three presets get the same course, machine for machine')
    check(max(clock) < 1.5, f'and start at the same moment of the clock ({[round(c, 2) for c in clock]} s)')
    check(hits[0] < hits[1] < hits[2], f'only the impact differs (a square hit: {hits} m/s)')
    # everything at once: the star, the stars round the head, the splash, the shiver
    drawn(pg, 2); pg.evaluate("() => { const s = window.__ddg.sim; s.step = () => {}; s.players[1].stumble = 1; s.events.emit('knockback', { playerId: 1 }); s.events.emit('soaked', { playerId: -1 }); s.events.emit('soaked', { playerId: 0 }) }"); 
    fx = pg.evaluate("() => { const f = window.__ddg.renderer.effects; return [f.water.count, f.pows.some(p => p.t > 0)] }"); drawn(pg, 1)
    check(fx[0] > 20 and fx[1] and pg.evaluate("() => window.__ddg.renderer.effects.dizzy.visible"), f'a knock and a soaking: a star, dizzy stars and {fx[0]} drops of water'); shot(pg, 'knock_and_soak')
    check(pg.evaluate("() => window.__ddg.renderer.glbGrandma.animator.shivering"), 'and Grandma shivers')
    pg.context.close()

    # "BONK!" and Grandma's remark about it come in the same moment: both have to be readable
    for w, h, touch in ((960, 540, False), (844, 390, True), (390, 844, True)):
        pg = open_page(URL + '?obstacle=hammer', viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch); (pg.tap if touch else pg.click)('#btn-play'); until(pg, PLAYING); pg.evaluate(THERE); drawn(pg, 2)
        pg.evaluate("() => { const s = window.__ddg.sim; s.step = () => {}; s.events.emit('knockback', { playerId: s.localIndex }); s.grandma.line = 'My chiropractor charges for that!'; s.grandma.lineTimer = 99; window.__ddg.hud.toastTimer = 99 }")
        drawn(pg, 3); until(pg, "() => !document.getElementById('toast').getAnimations().length")
        r = pg.evaluate("""() => { const box = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round) }; const t = document.getElementById('toast'), p = document.getElementById('prompt'), s = document.getElementById('speech');
          return { word: box(t.querySelector('span')), bubble: box(s), shown: s.classList.contains('visible') && t.classList.contains('visible'), tip: p.classList.contains('visible') ? box(p) : null } }""")
        apart = lambda a, b: a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1]
        check(r['shown'] and apart(r['word'], r['bubble']) and (not r['tip'] or apart(r['word'], r['tip'])) and r['word'][1] >= 0 and r['word'][3] <= h, f"{w}×{h}: BONK! and Grandma's words are apart ({r['word']}, {r['bubble']}, tip {r['tip']})")
        shot(pg, f'bonk_{w}x{h}'); pg.context.close()

    print('# The public game')
    ctx = browser.new_context(viewport={'width': 960, 'height': 540}); A = open_page(PUBLIC + '?net=local&obstacle=jet', ctx=ctx)
    check(A.query_selector('#obstacle-lab') is None and A.evaluate("() => window.__ddg.sim.chunkSource === null"), '?obstacle does nothing there')
    A.click('#btn-online'); until(A, "() => window.__ddg.hud.current === 'screen-online'"); A.click('#btn-create'); until(A, "() => window.__ddg.hud.current === 'screen-room'"); room = A.evaluate('() => window.__ddg.match.code')
    B = ctx.new_page(); B.on('pageerror', lambda e: errors.append(str(e))); B.goto(PUBLIC + f'?net=local&room={room}'); check(until(B, '() => window.__ddg?.match?.slots.length === 2', 90), 'a second player joins')
    until(B, "() => window.__ddg.hud.current === 'screen-room'"); B.click('#btn-ready'); until(A, "() => !document.getElementById('btn-start').disabled"); A.click('#btn-start'); until(A, PLAYING); until(B, PLAYING)
    JUMP = "(i) => { const s = window.__ddg.sim; s.streamCourse(6 - i * 24 - 3); s.checkpointIndex = i - 1; s.restartFromCheckpoint(); s.surprises.cooldown = 1e9; s.drops = 0 }"
    for chunk in (5, 7, 11):
        A.evaluate(JUMP, chunk); jumped = A.evaluate("() => window.__ddg.sim.moverTime"); ALL = "() => JSON.stringify(window.__ddg.sim.machines)"
        # guests show a moment a little in the past, and with few pictures that moment can slip back a tenth of a second:
        # once it is clearly after the jump, the guest has to have exactly the host's machines, to the last number
        until(B, f"() => window.__ddg.sim.prevMoverTime > {jumped} + 0.3", 90); drawn(B, 1)
        same = A.evaluate("() => window.__ddg.sim.machines.zones.length") > 0 and A.evaluate(ALL) == B.evaluate(ALL)
        t = [B.evaluate("() => window.__ddg.sim.moverTime"), A.evaluate("() => window.__ddg.sim.moverTime"), B.evaluate("() => window.__ddg.sim.moverTime")]
        check(same and B.evaluate("() => window.__ddg.renderer.machines.liveCount") > 0 and t[0] - 0.2 <= t[1], f"chunk {chunk} ({A.evaluate('() => window.__ddg.sim.machines.zones[0].kind')}): both build the same machine and follow one clock (host {t[1]:.1f} s, guest {t[0]:.1f}–{t[2]:.1f} s)")
    # the toys as well: same lanes, same pace, and the same place at the guest's own moment of the clock
    toy = A.evaluate("() => { const s = window.__ddg.sim; for (let i = 5; i < 90; i++) { const c = s.chunks.get(i) ?? null; if (c?.toys.length) return i } return null }")
    if toy is None: toy = A.evaluate("() => { const s = window.__ddg.sim; for (let i = 2; i < 200; i++) { s.streamCourse(6 - i * 24 - 3); if (s.chunks.get(i)?.toys.length) return i } return null }")
    A.evaluate(JUMP, toy); jumped = A.evaluate("() => window.__ddg.sim.moverTime"); until(B, f"() => window.__ddg.sim.prevMoverTime > {jumped} + 0.3", 90); drawn(B, 1)
    LANES = "() => { const s = window.__ddg.sim; return JSON.stringify([s.toyZones, s.toyPace, s.movers.filter(m => m.def.toy).map(m => m.def)]) }"
    check(A.evaluate("() => window.__ddg.sim.toyZones.length") > 0 and A.evaluate(LANES) == B.evaluate(LANES) and B.evaluate("() => window.__ddg.renderer.toys.live.length") > 0, f'chunk {toy}: both have the same toys in the same lanes at the same pace')
    shot(B, 'two_players_guest'); ctx.close()

    print('# A long way')
    pg = open_page(PUBLIC); pg.click('#btn-play'); until(pg, PLAYING)
    # shapes the graphics card still holds although nothing in the scene uses them (three.js listens for 'dispose' on every shape it has
    # sent there). The plain total depends on what the camera happened to see, so it can't tell a leak from a look to the side.
    MEM = """() => { const r = window.__ddg.renderer, m = r.renderer.info.memory, held = new Set();
      r.scene.traverse(o => { if (o.geometry && o.geometry._listeners?.dispose?.length) held.add(o.geometry) });
      // the belts' 3, 2 and 1 are kept on purpose, on screen or not: three shapes, whenever they are first shown
      for (const g of r.machines.digits?.values() ?? []) if (g._listeners?.dispose?.length) held.add(g); return [m.geometries - held.size, m.textures] }"""
    def trip():
        for i in range(20, 60, 2): pg.evaluate(JUMP, i); drawn(pg, 1)
        pg.evaluate(JUMP, 1); drawn(pg, 2); return pg.evaluate(MEM)
    trip(); first = trip(); again = trip(); third = trip() # the first one still meets things for the first time
    if pg.evaluate('() => window.__ddg.renderer.renderer.info.memory.geometries') == 0: print('  --  leftovers: not looked at, nothing is drawn under this condition')
    else: check(max(again[0], third[0]) <= first[0] and third[1] <= first[1] + 1, f'three more trips past 60 chunks of machines leave nothing behind (shapes no longer in use, textures: {first}, {again}, {third})')
    pg.context.close(); browser.close()

shutil.rmtree(LAB, ignore_errors=True)
check(not errors, f'no page errors {errors[:3]}')
print('\nMACHINES E2E', 'PASS' if ok else 'FAIL', flush=True)
os._exit(0 if ok else 1)
