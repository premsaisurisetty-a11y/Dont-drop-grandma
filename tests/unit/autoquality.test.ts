import { describe, expect, it } from 'vitest';
import { AUTO_STEPS, AutoQuality } from '../../src/rendering/AutoQuality';

/** Play for `seconds` on a device whose frame rate depends on the step; returns every step it went through. */
function play(a: AutoQuality, seconds: number, fps: (step: number, t: number) => number): number[] {
  const seen = [a.step];
  for (let t = 0; t < seconds; ) {
    const dt = 1 / fps(a.step, t);
    t += dt;
    if (a.frame(dt)) seen.push(a.step);
  }
  return seen;
}

describe('Auto graphics', () => {
  it('leaves a fast device at the best picture', () => {
    expect(play(new AutoQuality(), 300, () => 60)).toEqual([0]);
  });

  it('comes down until frames are quick enough, then stays there', () => {
    // each step makes this phone a third faster: 24, 32, 43, 57, 60
    const phone = (s: number) => Math.min(60, 24 * 1.335 ** s);
    const seen = play(new AutoQuality(), 600, phone);
    expect(seen.slice(0, 3)).toEqual([0, 1, 2]);
    expect(seen.length).toBe(3); // ten minutes without another change
  });

  it('never swings between two levels: a step up that is too slow is undone once and for all', () => {
    const seen = play(new AutoQuality(2), 1200, (s) => (s >= 2 ? 60 : 36));
    expect(seen).toEqual([2, 1, 2]); // tried it, didn't work, twenty minutes of peace
  });

  it('goes back up when things get better', () => {
    const a = new AutoQuality();
    play(a, 60, () => 20 + 10 * a.step);
    expect(a.step).toBeGreaterThan(1);
    const low = a.step;
    play(a, 200, () => 60);
    expect(a.step).toBeLessThan(low);
  });

  it('a device held at 30 frames keeps its good picture: it is not the graphics', () => {
    const a = new AutoQuality();
    const seen = play(a, 600, () => 30);
    expect(a.step).toBe(0);
    expect(seen.length).toBeLessThanOrEqual(4); // two tries down, back up, done
  });

  it('something truly slow ends at the bottom, whatever the reason', () => {
    const a = new AutoQuality();
    play(a, 120, () => 9);
    expect(a.step).toBe(AUTO_STEPS - 1);
  });

  it('one bad moment changes nothing', () => {
    expect(play(new AutoQuality(), 120, (_, t) => (t > 30 && t < 32.5 ? 30 : 60))).toEqual([0]);
  });

  it('does not judge the first seconds after a pause', () => {
    const a = new AutoQuality();
    for (let i = 0; i < 40; i++) {
      a.settle();
      expect(play(a, 3.5, () => 10)).toEqual([0]);
    }
  });

  it('starts from a remembered step, and shrugs off a damaged one', () => {
    expect(new AutoQuality(3).step).toBe(3);
    expect(new AutoQuality(99).step).toBe(AUTO_STEPS - 1);
    expect(new AutoQuality(NaN).step).toBe(0);
  });
});
