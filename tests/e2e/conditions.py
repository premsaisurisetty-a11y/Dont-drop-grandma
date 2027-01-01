"""
The same browser suite on a different kind of machine. The suite itself is not changed:

    python3 tests/e2e/run.py --condition lowfps endless grandma presentation

  slow        Chrome's own processor throttling, 4 times slower
  lowfps      pictures come 0.4 s apart and the page is idle in between: the graphics are slow, not the page. This is what
              a machine without a graphics card but with several processors does (GitHub's), and what fixed waits trip over
  contention  six other programs compete for the processors
  fast        nothing is drawn, so the page runs at 60 frames a second

lowfps and fast replace the drawing itself (a page that has lost and regained its graphics draws again: robust.py looks).
"""
import atexit, subprocess

CONDITIONS = ('slow', 'lowfps', 'contention', 'fast')
NO_DRAWING = """(() => { let d; Object.defineProperty(window, '__ddg', { configurable: true, get: () => d, set: v => { d = v; const r = v.renderer.renderer, draw = r.render; r.render = () => {}; r.domElement.addEventListener('webglcontextrestored', () => { r.render = draw }) } }) })()"""
FEW_PICTURES = """(() => { const next = window.requestAnimationFrame.bind(window); let queue = [], due = false;
  window.requestAnimationFrame = cb => { queue.push(cb); if (!due) { due = true; setTimeout(() => next(() => { const run = queue; queue = []; due = false; const t = performance.now(); for (const f of run) f(t) }), 400) } return 0 } })()"""

def apply(condition):
    """Dress every page the suite opens."""
    from playwright.sync_api import Browser, BrowserContext
    scripts = {'lowfps': [FEW_PICTURES, NO_DRAWING], 'fast': [NO_DRAWING]}.get(condition, [])
    dressed = set()
    def page(p):
        if p.context not in dressed:
            dressed.add(p.context)
            for s in scripts: p.context.add_init_script(s)
        if condition == 'slow': p.context.new_cdp_session(p).send('Emulation.setCPUThrottlingRate', {'rate': 4})
        return p
    for cls in (Browser, BrowserContext):
        original = cls.new_page
        cls.new_page = lambda self, *a, _original=original, **k: page(_original(self, *a, **k))
    if condition == 'contention':
        busy = [subprocess.Popen(['sh', '-c', 'while :; do :; done'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for _ in range(6)]  # (holding on to our output would keep run.py waiting for more)
        atexit.register(lambda: [b.kill() for b in busy])
