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
