import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LET_GO_HOLD, TouchInput } from '../../src/input/TouchInput';

/**
 * The LET GO button, with a clock and frames placed by hand: a tap keeps hold, a long press lets go. In a browser the order in which a finger's
 * "up", the timer and the next picture are handled is luck; here every order gets its turn.
 */
class FakeElement extends EventTarget {
  classList = { add() {}, remove() {}, toggle() {} };
  style = {};
  innerHTML = '';
}

describe('LET GO on a touch screen', () => {
  let els: Map<string, FakeElement>;
  let frames: (() => void)[];
  const frame = () => frames.splice(0).forEach((f) => f());
  const finger = (kind: 'touchstart' | 'touchend' | 'touchcancel') => els.get('t-grab')!.dispatchEvent(new Event(kind, { cancelable: true }));

  beforeEach(() => {
    vi.useFakeTimers();
    els = new Map();
    frames = [];
    const el = (id: string) => els.get(id) ?? els.set(id, new FakeElement()).get(id)!;
    vi.stubGlobal('window', Object.assign(new EventTarget(), { ontouchstart: null, innerWidth: 390, innerHeight: 844, setTimeout }));
    vi.stubGlobal('document', Object.assign(new EventTarget(), { getElementById: el, body: new FakeElement(), hidden: false }));
    vi.stubGlobal('navigator', { platform: '', maxTouchPoints: 5 });
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const holding = () => {
    const t = new TouchInput(() => {});
    t.setCarrying(true);
    return t;
  };

  it('keeps hold for every press shorter than the limit, lets go once for every longer one', () => {
    for (const ms of [0, 16, 60, 120, 200, LET_GO_HOLD - 1, LET_GO_HOLD + 1, 400, 1500]) {
      const t = holding();
      finger('touchstart');
      vi.advanceTimersByTime(ms);
      frame();
      finger('touchend');
      vi.advanceTimersByTime(1000);
      frame();
      expect(t.consumeGrab(), `${ms} ms`).toBe(ms > LET_GO_HOLD);
      expect(t.consumeGrab(), `${ms} ms, a second time`).toBe(false);
    }
  });

  it('a short tap on a page that stood still keeps hold, even when the timer is handled before the finger', () => {
    for (const up of ['touchend', 'touchcancel'] as const) {
      const t = holding();
      finger('touchstart');
      vi.advanceTimersByTime(450); // the page was busy; the finger has long been lifted, but nobody has told us yet
      finger(up);
      frame();
      expect(t.consumeGrab(), up).toBe(false);
    }
  });

  it('is long enough for a thumb and short enough to be found', () => {
    expect(LET_GO_HOLD).toBeGreaterThanOrEqual(200);
    expect(LET_GO_HOLD).toBeLessThanOrEqual(500);
  });

  it('switching away while holding the button does not let go', () => {
    const t = holding();
    finger('touchstart');
    vi.advanceTimersByTime(200);
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(1000);
    frame();
    expect(t.consumeGrab()).toBe(false);
  });
});
