"""
Waiting for what happens in the game, instead of for a number of milliseconds.

The game reads the keyboard, moves the simulation and draws once per picture. A machine without a graphics card may draw
only two pictures a second while the page itself has nothing to do, so a test that looks 150 ms after a key press can
look before the game has even seen it. These helpers return the moment the state is there, so patience costs nothing.
"""
import time

def until(page, js, timeout_s=60, every_ms=40):
    """True as soon as `js` (a function) returns something true; False if it never does."""
    t0 = time.time()
    while True:
        if page.evaluate(js): return True
        if time.time() - t0 > timeout_s: return False
        page.wait_for_timeout(every_ms)

def drawn(page, n=2):
    """Wait until the game has finished at least `n` whole pictures from now on (it asks for the next one first, so ours comes after it)."""
    page.evaluate("(n) => new Promise(done => { const f = () => n-- > 0 ? requestAnimationFrame(f) : done(); requestAnimationFrame(f) })", n)

# The game's own account of a run: every event as it happens, so a test can count them instead of guessing from the screen.
RECORD = """() => { if (window.__events) return; const s = window.__ddg.sim, L = window.__events = [];
  for (const type of ['failed', 'restart', 'runOver', 'course', 'wig']) s.events.on(type, e => L.push({ type, state: e.state, mode: e.mode, seed: e.seed, drops: s.drops, runOver: s.runOver, stats: type === 'runOver' ? e : undefined })) }"""
def events(page, kind):
    return page.evaluate("(k) => window.__events.filter(e => e.type === k)", kind)

def eventually(page, test, timeout_s=60, every_ms=40):
    """Like `until`, for a condition written in Python. Returns whether it came true; the check that follows still looks for itself."""
    t0 = time.time()
    while not test():
        if time.time() - t0 > timeout_s: return False
        page.wait_for_timeout(every_ms)
    return True

# Screens slide and fade in. Measure them when they have arrived: nothing with an end is still moving.
SETTLED = """() => !document.getAnimations().some(a => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity && a.effect.target?.closest?.('.screen, #loading, .menu-head'))"""

# What the graphics card still holds although it belongs to nobody: not in the scene, not part of a loaded model, not one of the parts that machines
# and platforms are put together from, and not the one shadow that all vehicles share. (three.js listens for 'dispose' on everything it has sent
# there.) All of those are kept on purpose, and which of them have been seen so far is a matter of chance: a check that counts them fails when a model
# first comes into view late. It did, on about one route in twelve.
LEFTOVERS = """() => { const d = window.__ddg, r = d.renderer, m = r.renderer.info.memory, shapes = new Set(), pictures = new Set();
  const there = (x) => x?._listeners?.dispose?.length, shape = (g) => { if (g?.isBufferGeometry && there(g)) shapes.add(g) };
  const material = (t) => { for (const v of Object.values(t ?? {})) if (v?.isTexture && there(v)) pictures.add(v) };
  const all = (o) => { shape(o.geometry); [o.material ?? []].flat().forEach(material) };
  r.scene.traverse(all); for (const { gltf } of d.assets.cache.values()) gltf.scene.traverse(all); if (window.__shadow) all(window.__shadow);
  for (const V of [r.platforms, r.machines]) { for (const l of V.parts.values()) l.forEach(all); for (const x of Object.values(V.shared ?? {})) (shape(x), material(x)); for (const x of V.digits?.values() ?? []) shape(x) }
  return [m.geometries - shapes.size, m.textures - pictures.size] }"""

def know_the_shadow(page, jump):
    """Go to the first road and remember the shadow under its vehicles, so that LEFTOVERS can tell it from a leftover when no vehicle is around."""
    road = page.evaluate("() => { const s = window.__ddg.sim; for (let i = 2; i < 200; i++) { s.streamCourse(6 - i * 24 - 3); if (s.chunks.get(i)?.templates.includes('road')) return i } return null }")
    page.evaluate(jump, road)
    return until(page, "() => !!(window.__shadow ??= window.__ddg.renderer.scene.getObjectByName('contact_shadow'))")
