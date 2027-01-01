"""
Runs the browser suites and, when one fails, leaves behind what you need to see why.

    python3 tests/e2e/run.py                    all suites, in order (this is `npm run test:e2e`)
    python3 tests/e2e/run.py players endless    only these
    python3 tests/e2e/run.py --out DIR          where to put the evidence (default: test-results)
    python3 tests/e2e/run.py --repeat 5 players the same suite several times: every run must pass
    python3 tests/e2e/run.py --condition lowfps the same on a different kind of machine (conditions.py)

A failing suite never stops the others, and nothing is ever retried to turn red into green. On a failure
the suite is run once more with Playwright tracing on: that second run is evidence only and cannot change
the result. (Tracing slows the page down, so the first run is always the untraced, normal one.)

For every failure, test-results/<suite>/ gets:
  log.txt              everything the suite printed
  failures.json        each failed check: page address, game state, console messages, failed requests
  fail-01-page1.png …  what every open page looked like at that moment
  traced/              the same again, plus trace-*.zip (open with `npx playwright show-trace`)

The suites themselves are plain scripts and still run on their own; this file only watches them.
"""
import json, os, re, runpy, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
SUITES = ['smoke', 'endless', 'multiplayer', 'peerjs', 'relay', 'grandma', 'chair', 'players', 'vehicles', 'environment', 'firsttime', 'presentation', 'robust', 'machines', 'platforms']
SUITE_TIMEOUT_S = 20 * 60
SLOWER = 3  # …times that when a slower machine is asked for
MAX_CAPTURES = 10  # per run: enough to see a pattern, not enough to fill a disk
FAILED = re.compile(r'^\s*FAIL[: ]')

# What the game thinks is going on. Only game state: no saved data, no page addresses beyond the test's own.
STATE = """() => {
  const d = window.__ddg, out = { screen: [...document.querySelectorAll('.screen.visible')].map(e => e.id), hidden: document.hidden,
    size: [innerWidth, innerHeight, devicePixelRatio], cores: navigator.hardwareConcurrency, longestPause: window.__longestPause };
  if (performance.memory) out.heapMB = +(performance.memory.usedJSHeapSize / 1048576).toFixed(1);
  if (window.__events) out.events = window.__events.slice(-40); // what happened, in order (states.py)
  if (!d) return { ...out, note: 'no debug hooks on this page (Poki build, or the game has not started)' };
  const r = (v, n = 2) => typeof v === 'number' ? +v.toFixed(n) : v, xyz = p => p && [r(p.x), r(p.y), r(p.z)], s = d.sim, R = d.renderer;
  const safe = f => { try { return f() } catch (e) { return 'n/a: ' + e.message } };
  return { ...out,
    run: safe(() => ({ phase: s.phase, course: s.course, seed: s.seed, difficulty: s.difficulty, tick: s.tick, drops: s.drops, checkpoint: s.checkpointIndex, distance: r(s.distance), failMessage: s.failMessage })),
    chair: safe(() => ({ at: xyz(s.chair.translation()), speed: xyz(s.chair.linvel()), tiltDeg: r(s.tiltDeg) })),
    grandma: safe(() => ({ mood: s.grandma.mood, slip: r(s.grandma.slip), emergency: s.grandma.emergency, fallen: s.grandma.fallen })),
    players: safe(() => s.players.map((p, i) => { const a = R.glbPlayers[i] && R.glbPlayers[i].animator;
      return { id: p.id, bot: p.isAI, at: xyz(p.body.translation()), handle: p.handle, grip: r(p.grip), stretch: r(p.stretch), onGround: p.onGround, stun: r(p.stun), regrabLock: r(p.regrabLock),
        clip: a && a.currentBase, oneShot: a && a.currentOneShot, ik: a && r(a.ikWeight), handError: a && a.handError.map(e => r(e, 3)) } })),
    net: safe(() => d.match && { host: d.match.isHost(), started: d.match.started, slots: d.match.slots.map(x => x.kind), snapshots: d.match.snapsReceived, members: d.match.transport.members?.length }),
    render: safe(() => ({ calls: R.renderer.info.render.calls, triangles: R.renderer.info.render.triangles, geometries: R.renderer.info.memory.geometries, textures: R.renderer.info.memory.textures, frame: R.renderer.info.render.frame })) } }"""
# How fast this page really draws (many checks depend on it), and on what.
SPEED = """() => new Promise(done => { const t0 = performance.now(); let n = 0; const f = () => { n++; performance.now() - t0 < 500 ? requestAnimationFrame(f) : done(+(n * 1000 / (performance.now() - t0)).toFixed(1)) }; requestAnimationFrame(f); setTimeout(() => done(0), 1500) })"""

# The longest time this page did nothing at all: on a busy computer that explains more failures than anything else.
PAUSES = """(() => { let last = performance.now(); const p = window.__longestPause = { seconds: 0, endedAt: 0 };
  setInterval(() => { const now = performance.now(), s = (now - last - 250) / 1000; if (s > p.seconds) { p.seconds = +s.toFixed(1); p.endedAt = +(now / 1000).toFixed(1) } last = now }, 250) })()"""

# ── in the suite's own process ──────────────────────────────────────────────────────────────────

class Watcher:
    """Remembers every page the suite opens, and photographs them all when a check fails."""

    def __init__(self, out, trace):
        self.out, self.trace = out, trace
        self.pages, self.failures, self.started, self.traces = [], [], time.time(), 0
        os.makedirs(out, exist_ok=True)

    def page(self, page):
        if any(p['page'] is page for p in self.pages): return page
        seen = {'page': page, 'n': len(self.pages) + 1, 'console': [], 'requests': []}
        def note(kind, text):
            if len(seen['console']) < 200: seen['console'].append(f'{time.time() - self.started:.1f}s {kind}: {text[:500]}')
        page.on('console', lambda m: m.type in ('error', 'warning') and note(m.type, m.text))
        page.on('pageerror', lambda e: note('page error', str(e)))
        page.on('crash', lambda *_: note('page error', 'the page crashed'))
        page.on('requestfailed', lambda r: len(seen['requests']) < 100 and seen['requests'].append(f'{r.url.split("?")[0]} {r.failure}'))
        self.pages.append(seen)
        return page

    def context(self, ctx):
        if not getattr(ctx, '_ddg_watched', False):
            ctx._ddg_watched = True
            ctx.add_init_script(PAUSES)
        if self.trace and not getattr(ctx, '_ddg_traced', False):
            ctx._ddg_traced = True
            ctx.tracing.start(screenshots=True, snapshots=True)
        return ctx

    def end_trace(self, ctx):
        if getattr(ctx, '_ddg_traced', False):
            ctx._ddg_traced = False
            self.traces += 1
            try: ctx.tracing.stop(path=os.path.join(self.out, f'trace-{self.traces:02d}.zip'))
            except Exception as e: print(f'  (trace not saved: {str(e).splitlines()[0]})')

    def capture(self, what):
        n = len(self.failures) + 1
        entry = {'check': what, 'after_s': round(time.time() - self.started, 1), 'pages': []}
        self.failures.append(entry)
        if n > MAX_CAPTURES: return self.save()
        for p in self.pages:
            if p['page'].is_closed(): continue
            info = {'page': p['n'], 'url': p['page'].url, 'console': p['console'], 'failed_requests': p['requests']}
            for key, js in (('state', STATE), ('frames_per_second', SPEED)):
                try: info[key] = p['page'].evaluate(js)
                except Exception as e: info[key] = f'could not be read: {str(e).splitlines()[0]}'
            shot = f'fail-{n:02d}-page{p["n"]}.png'
            try:
                p['page'].screenshot(path=os.path.join(self.out, shot), timeout=20000)
                info['screenshot'] = shot
            except Exception as e: info['screenshot'] = f'not taken: {str(e).splitlines()[0]}'
            entry['pages'].append(info)
        self.save()
        if self.trace and n == 1:  # what led up to it is in the trace now; the rest would only make it huge
            for ctx in {id(c): c for c in (p['page'].context for p in self.pages if not p['page'].is_closed())}.values(): self.end_trace(ctx)
            self.trace = False

    def save(self):
        with open(os.path.join(self.out, 'failures.json'), 'w') as f: json.dump(self.failures, f, indent=1, default=str)

def watch(out, trace):
    """Hook into Playwright and print() so that the suites need no changes."""
    import builtins
    from playwright.sync_api import Browser, BrowserContext, Page
    from playwright.sync_api._context_manager import PlaywrightContextManager
    w = Watcher(out, trace)

    def after(cls, name, then):
        original = getattr(cls, name)
        setattr(cls, name, lambda self, *a, **k: then(original(self, *a, **k)))
    def before(cls, name, first):
        original = getattr(cls, name)
        def wrapped(self, *a, **k):
            first(self)
            return original(self, *a, **k)
        setattr(cls, name, wrapped)
    after(Browser, 'new_context', w.context)
    after(BrowserContext, 'new_page', w.page)
    def own_page(page):
        w.context(page.context)
        return w.page(page)
    after(Browser, 'new_page', own_page)
    before(BrowserContext, 'close', w.end_trace)
    before(Browser, 'close', lambda b: [w.end_trace(c) for c in b.contexts])
    alone = Page.close
    def close_page(self, *a, **k):
        if len(self.context.pages) <= 1: w.end_trace(self.context)
        return alone(self, *a, **k)
    Page.close = close_page

    # a check that fails prints a line starting with FAIL: that is the moment to look
    say = builtins.print
    def print_(*a, **k):
        say(*a, **k)
        line = ' '.join(str(x) for x in a)
        if FAILED.match(line): w.capture(line.strip())
    builtins.print = print_

    # a suite that stops with an error (a wait that ran out, usually) is photographed before the browser closes
    leave = PlaywrightContextManager.__exit__
    def leaving(self, *exc):
        if exc and exc[0] is not None and exc[0] is not SystemExit:
            print(f'FAIL  the suite stopped: {exc[0].__name__}: {str(exc[1]).splitlines()[0]}')
            for b in [c.browser for p in w.pages for c in [p['page'].context] if c.browser]:
                try:
                    for c in b.contexts: w.end_trace(c)
                except Exception: pass
        return leave(self, *exc)
    PlaywrightContextManager.__exit__ = leaving
    return w

def run_one(name, out, trace, condition):
    sys.path.insert(0, HERE)
    if condition:
        import conditions
        conditions.apply(condition)
    watch(out, trace)
    sys.argv = [os.path.join(HERE, f'{name}.py')]
    runpy.run_path(sys.argv[0], run_name='__main__')


# ── the runner ──────────────────────────────────────────────────────────────────────────────────

ON_GITHUB = os.environ.get('GITHUB_ACTIONS') == 'true'

def play(name, out, trace=False, condition=None):
    """Run one suite in its own process, showing and keeping its output. Returns what happened."""
    os.makedirs(out, exist_ok=True)
    t0, failed = time.time(), []
    cmd = [sys.executable, '-u', os.path.abspath(__file__), '--child', name, out] + (['--trace'] if trace else []) + (['--condition', condition] if condition else [])
    with open(os.path.join(out, 'log.txt'), 'w') as log:
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', start_new_session=True)
        import signal, threading
        def give_up():
            failed.append(f'took longer than {limit // 60} minutes and was stopped')
            os.killpg(p.pid, signal.SIGKILL)
        limit = SUITE_TIMEOUT_S * (SLOWER if condition else 1)
        timer = threading.Timer(limit, give_up)
        timer.start()
        last = []
        for line in p.stdout:
            log.write(line)
            print(line, end='', flush=True)
            if FAILED.match(line): failed.append(re.sub(r'^\s*FAIL[: ]\s*', '', line).strip())
            last = (last + [line.rstrip()])[-3:]
        code = p.wait()
        timer.cancel()
        # some suites end at once (os._exit), without tidying up: nothing they started may slow down the next one
        try: os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError: pass
    if code and not failed: failed.append('stopped with exit code %d: %s' % (code, ' / '.join(last)))
    return {'suite': name, 'passed': code == 0, 'seconds': round(time.time() - t0), 'failed': failed}

def circumstances(where):
    """One line about the pages at the first failed check: who was the host, and how long a page stood still."""
    try:
        with open(os.path.join(where, 'failures.json')) as f: first = json.load(f)[0]
        def page(p):
            s = p.get('state') if isinstance(p.get('state'), dict) else {}
            net, pause = s.get('net'), s.get('longestPause') or {}
            role = ('host' if net['host'] else 'guest') + f" ({net.get('members')} in the room)" if isinstance(net, dict) else 'not online'
            return f"page {p['page']}: {role}, longest pause {pause.get('seconds', '?')} s, {p.get('frames_per_second', '?')} pictures a second"
        return '; '.join(page(p) for p in first['pages'])
    except (OSError, ValueError, LookupError, TypeError, AttributeError): return ''

def annotate(result, where):
    """GitHub shows these on the run's summary page, so the failing check is visible without opening the log."""
    clean = lambda s: s.replace('%', '%25').replace('\r', '').replace('\n', '%0A')
    for f in result['failed'][:8]:
        print(f"::error title=Browser suite {result['suite']}::{clean(f[:400])}", flush=True)
    how = circumstances(where)
    if how: print(f"::notice title=Browser suite {result['suite']}, the pages at the first failure::{clean(how[:600])}", flush=True)

def main(argv):
    opt = lambda k, d: argv[argv.index(k) + 1] if k in argv else d
    out, repeat, condition = os.path.abspath(opt('--out', 'test-results')), int(opt('--repeat', '1')), opt('--condition', None)
    skip = {argv.index(k) + 1 for k in ('--out', '--repeat', '--condition') if k in argv}
    sys.path.insert(0, HERE)
    from conditions import CONDITIONS
    if condition and condition not in CONDITIONS: sys.exit(f"No such condition: {condition}. There are: {', '.join(CONDITIONS)}")
    names = [a for i, a in enumerate(argv) if not a.startswith('--') and i not in skip] or SUITES
    unknown = [n for n in names if n not in SUITES]
    if unknown: sys.exit(f"No such suite: {', '.join(unknown)}. There are: {', '.join(SUITES)}")
    shutil.rmtree(out, ignore_errors=True)
    results = []
    for name in names:
        for k in range(repeat):
            where = os.path.join(out, name if repeat == 1 else f'{name}-{k + 1}')
            if ON_GITHUB: print(f'::group::{name}', flush=True)
            else: print(f'\n━━ {name} ━━', flush=True)
            r = play(name, where, condition=condition)
            if not r['passed'] and repeat == 1:
                print(f'\n━━ {name} FAILED. Running it once more with tracing, for evidence only: the result above stands. ━━', flush=True)
                again = play(name, os.path.join(where, 'traced'), trace=True, condition=condition)
                r['second_run'] = 'also failed: ' + '; '.join(again['failed'][:3]) if not again['passed'] else 'passed (so the failure does not happen every time)'
            if ON_GITHUB: print('::endgroup::', flush=True)
            if r['passed']: shutil.rmtree(where, ignore_errors=True)
            else: annotate(r, where)
            results.append(r)
    lines = ['| Suite | Result | Time | What failed |', '|---|---|---|---|']
    for r in results:
        what = '<br>'.join(f.replace('|', '/')[:200] for f in r['failed'][:8]) + (f"<br>Second, traced run: {r['second_run'][:300]}" if r.get('second_run') else '')
        lines.append(f"| {r['suite']} | {'✅ pass' if r['passed'] else '❌ FAIL'} | {r['seconds']} s | {what} |")
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as f: f.write('## Browser suites\n\n' + '\n'.join(lines) + '\n')
    bad = [r for r in results if not r['passed']]
    print('\n' + '\n'.join(f"  {'pass' if r['passed'] else 'FAILED'}  {r['suite']} ({r['seconds']} s)" + ''.join(f'\n          - {f}' for f in r['failed']) + (f"\n          second, traced run: {r['second_run']}" if r.get('second_run') else '') for r in results))
    if bad:
        with open(os.path.join(out, 'summary.json'), 'w') as f: json.dump(results, f, indent=1)
        print(f"\nBROWSER SUITES FAILED: {', '.join(r['suite'] for r in bad)}. Screenshots, state and traces: {out}")
    else: print(f'\nALL {len(results)} BROWSER SUITE RUNS PASSED')
    return 1 if bad else 0

if __name__ == '__main__':
    if '--child' in sys.argv:
        i = sys.argv.index('--child')
        run_one(sys.argv[i + 1], sys.argv[i + 2], '--trace' in sys.argv, sys.argv[sys.argv.index('--condition') + 1] if '--condition' in sys.argv else None)
    else: sys.exit(main(sys.argv[1:]))
