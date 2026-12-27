"""
Does the game work in browsers other than Chrome? Real Firefox (Gecko) and real WebKit, the engine inside Safari.

    npm run build && python3 tests/e2e/browsers.py              every browser found on this computer
    python3 tests/e2e/browsers.py firefox webkit edge chrome    only these (one that is missing is reported, not skipped quietly)

Needs `pip install selenium`, and per browser: Firefox (its driver is fetched by selenium, or set GECKODRIVER / FIREFOX);
WebKit on Linux: `apt install webkit2gtk-driver xvfb`; Edge or Chrome on a normal computer.
WebKit here is WebKitGTK: the same engine family as Safari, but NOT Safari on an iPhone or a Mac. Those need real
devices (docs/DEVICE_TESTING.md). Not part of `npm run verify`, because most computers don't have all of these.
"""
import functools, http.server, os, shutil, socketserver, subprocess, sys, threading, time
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.action_chains import ActionChains

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'dist')
SHOTS = sys.argv[sys.argv.index('--shots') + 1] if '--shots' in sys.argv else None
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}
socketserver.ThreadingTCPServer.allow_reuse_address = True
socketserver.ThreadingTCPServer.daemon_threads = True
httpd = socketserver.ThreadingTCPServer(('127.0.0.1', 4351), functools.partial(Quiet, directory=os.path.abspath(ROOT)))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
URL = 'http://127.0.0.1:4351/index.html'

def firefox():
    o = webdriver.FirefoxOptions()
    if not os.environ.get('DISPLAY') and sys.platform.startswith('linux'): o.add_argument('-headless') # without a screen Firefox may have no WebGL: use xvfb-run
    if os.environ.get('FIREFOX'): o.binary_location = os.environ['FIREFOX']
    o.set_preference('webgl.force-enabled', True); o.set_preference('webgl.disabled', False)
    s = webdriver.FirefoxService(executable_path=os.environ['GECKODRIVER']) if os.environ.get('GECKODRIVER') else None
    return webdriver.Firefox(options=o, **({'service': s} if s else {}))
def webkit():
    from selenium.webdriver.webkitgtk.options import Options
    from selenium.webdriver.webkitgtk.service import Service
    mini = next((p for p in ('/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', '/usr/lib/x86_64-linux-gnu/webkitgtk-6.0/MiniBrowser') if os.path.exists(p)), None)
    if not mini or not shutil.which('WebKitWebDriver'): raise RuntimeError('WebKitGTK is not installed')
    o = Options(); o.binary_location = mini; o.add_argument('--automation')
    return webdriver.WebKitGTK(options=o, service=Service(shutil.which('WebKitWebDriver')))
def edge():
    o = webdriver.EdgeOptions(); o.add_argument('--headless=new'); return webdriver.Edge(options=o)
def chrome():
    o = webdriver.ChromeOptions(); o.add_argument('--headless=new'); [o.add_argument(a) for a in ('--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader')]
    return webdriver.Chrome(options=o)
BROWSERS = {'firefox': firefox, 'webkit': webkit, 'edge': edge, 'chrome': chrome}

ok = True
def check(cond, msg):
    global ok
    print(('  ok  ' if cond else 'FAIL  ') + msg, flush=True)
    ok = ok and bool(cond)
def until(d, js, seconds=30):
    t0 = time.time()
    while time.time() - t0 < seconds:
        if d.execute_script('try { return !!(%s) } catch (e) { return false }' % js): return True
        time.sleep(0.15)
    return False
def key(d, kind, code, name): # a real keydown / keyup pair as the page sees it
    d.execute_script("document.body.dispatchEvent(new KeyboardEvent(arguments[0], { code: arguments[1], key: arguments[2], bubbles: true, cancelable: true }))", kind, code, name)

def play(name, d):
    d.set_window_size(1000, 640)
    d.get(URL)
    d.execute_script("localStorage.setItem('ddg.progress.v1', JSON.stringify({ tutorial: 'done' }))"); d.refresh()
    print(f"# {name} {d.capabilities.get('browserVersion')}  {d.execute_script('return navigator.userAgent')}", flush=True)
    check(until(d, "window.__ddg && document.getElementById('screen-title').classList.contains('visible')", 60), 'starts and reaches the menu')
    print('      drawn by', d.execute_script("const g = window.__ddg.renderer.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)"))
    states = d.execute_script("const a = window.__ddg.assets; return ['grandma','chair','cookie','carrier_0','carrier_1','carrier_2','carrier_3','carrier_anims','car','lorry','bike','env_house','env_street','env_town','env_signs'].filter(i => a.statusOf(i) !== 'ready')")
    check(states == [], f'all fifteen Blender models loaded {states or ""}')
    check(until(d, "[...document.fonts].some(f => f.family.includes('Fredoka') && f.status === 'loaded')", 5), 'the typeface loaded')
    check(until(d, "(() => { const r = window.__ddg.renderer; r.render(1, 0); const g = r.renderer.getContext(), w = g.drawingBufferWidth, p = new Uint8Array(4 * w); g.readPixels(0, g.drawingBufferHeight >> 1, w, 1, g.RGBA, g.UNSIGNED_BYTE, p); return new Set(p).size > 30 })()", 10), 'it draws a picture')
    d.find_element(By.ID, 'btn-play').click()
    check(until(d, "window.__ddg.sim.phase === 'playing'", 20), 'the game starts')
    check(until(d, "window.__ddg.audio.ctx?.state === 'running' || window.__ddg.audio.context?.state === 'running' || Object.values(window.__ddg.audio).some(v => v && v.state === 'running' && v.destination)", 5), 'sound is allowed after the first click')
    key(d, 'keydown', 'KeyE', 'e'); key(d, 'keyup', 'KeyE', 'e')
    check(until(d, "window.__ddg.sim.human.handle && window.__ddg.sim.carriers().length === 2", 30), 'E grabs the chair, the bot joins')
    z0 = d.execute_script('return window.__ddg.sim.chair.translation().z'); key(d, 'keydown', 'KeyW', 'w')
    check(until(d, f"window.__ddg.sim.chair.translation().z < {z0} - 1.5", 40), 'W carries her forward'); key(d, 'keyup', 'KeyW', 'w')
    speed = d.execute_async_script("const done = arguments[arguments.length - 1]; let n = 0; const t = performance.now(); const f = () => { n++; performance.now() - t < 3000 ? requestAnimationFrame(f) : done(n * 1000 / (performance.now() - t)) }; f()")
    print(f'      {speed:.0f} frames a second (drawn by the processor here: not a prediction)')
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); d.save_screenshot(os.path.join(SHOTS, f'browser_{name}.png'))
    d.set_window_size(700, 560)
    check(until(d, "(() => { const c = document.getElementById('game'), r = window.__ddg.renderer; return Math.abs(r.camera.aspect - innerWidth / innerHeight) < 0.01 && Math.abs(c.width - innerWidth * r.renderer.getPixelRatio()) < 3 })()", 10), 'resizing the window resizes the picture')
    key(d, 'keydown', 'Escape', 'Escape'); key(d, 'keyup', 'Escape', 'Escape')
    check(until(d, "window.__ddg.sim.phase === 'paused' && document.getElementById('screen-pause').classList.contains('visible')", 10), 'Escape pauses')
    d.execute_script("const e = window.__ddg.renderer.renderer.getContext().getExtension('WEBGL_lose_context'); window.__lose = e; e && e.loseContext()")
    if d.execute_script('return !!window.__lose'):
        shown = until(d, "getComputedStyle(document.getElementById('picture-lost')).display !== 'none'", 10); d.execute_script('window.__lose.restoreContext()')
        check(shown and until(d, "!document.body.classList.contains('no-picture')", 10), 'losing the graphics says so, and getting them back clears it')
        check(until(d, "(() => { const r = window.__ddg.renderer; r.render(1, 0); const g = r.renderer.getContext(), w = g.drawingBufferWidth, p = new Uint8Array(4 * w); g.readPixels(0, g.drawingBufferHeight >> 1, w, 1, g.RGBA, g.UNSIGNED_BYTE, p); return new Set(p).size > 30 })()", 15), 'and the picture is back')
    d.execute_script("window.__ddg.progress.data.settings.sensitivity = 1.7; window.__ddg.progress.save()"); d.refresh(); until(d, 'window.__ddg', 60)
    check(d.execute_script('return window.__ddg.progress.data.settings.sensitivity') == 1.7, 'settings survive a reload')
    # two windows of this browser play together on this computer
    d.get(URL + '?net=local'); until(d, 'window.__ddg', 60); d.find_element(By.ID, 'btn-online').click(); d.find_element(By.ID, 'btn-create').click()
    check(until(d, "document.getElementById('screen-room').classList.contains('visible')", 15), 'an online room opens')
    code, host = d.execute_script("return document.getElementById('room-code').textContent.trim().toLowerCase()"), d.current_window_handle
    try:
        d.switch_to.new_window('window'); d.get(f'{URL}?net=local&room={code}')
        check(until(d, 'window.__ddg.match && window.__ddg.match.slots.length === 2', 40), 'a second player joins with the link')
        d.execute_script("document.getElementById('btn-ready').click()"); d.switch_to.window(host); until(d, "!document.getElementById('btn-start').disabled", 15); d.execute_script("document.getElementById('btn-start').click()")
        guest = [h for h in d.window_handles if h != host][0]; d.switch_to.window(guest)
        check(until(d, 'window.__ddg.match.started && window.__ddg.match.snapsReceived > 5', 30), 'and both see the same game')
        d.close(); d.switch_to.window(host)
    except Exception as e: check(False, f'two windows: {str(e).splitlines()[0][:160]}')
    check(not d.execute_script("return !!document.getElementById('error-toast')"), 'nothing broke along the way')

names = [a for a in sys.argv[1:] if a in BROWSERS]
tested, missing = [], []
for name in names or list(BROWSERS):
    try: driver = BROWSERS[name]()
    except Exception as e:
        missing.append(name); print(f'# {name}: NOT TESTED, it could not be started here ({str(e).splitlines()[0][:140]})', flush=True)
        if name in names: ok = False
        continue
    try: play(name, driver); tested.append(name)
    except Exception as e: check(False, f'{name} stopped: {type(e).__name__} {str(e).splitlines()[0][:200]}')
    finally:
        try: driver.quit()
        except Exception: pass
print(f"\nTested: {', '.join(tested) or 'none'}. Not tested: {', '.join(missing) or 'none'}.\nBROWSERS", 'PASS' if ok and tested else 'FAIL')
sys.exit(0 if ok and tested else 1)
