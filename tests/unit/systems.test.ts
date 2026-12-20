import { describe, it, expect } from 'vitest';
import { tiltInfo, uprightCorrection, RAD } from '../../src/chair/BalanceSystem';
import { updateGrip } from '../../src/chair/GripSystem';
import { RageSystem } from '../../src/grandma/RageSystem';
import { DialogueSystem } from '../../src/grandma/DialogueSystem';
import { EventBus } from '../../src/core/EventBus';

const axisAngle = (ax: number, ay: number, az: number, a: number) => {
  const s = Math.sin(a / 2);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(a / 2) };
};

describe('BalanceSystem', () => {
  it('level chair has zero tilt', () => {
    expect(tiltInfo({ x: 0, y: 0, z: 0, w: 1 }).tilt).toBeCloseTo(0);
  });
  it('rolling right side down slides Grandma to +X', () => {
    const t = tiltInfo(axisAngle(0, 0, 1, -0.3)); // rotate about Z: +X goes down
    expect(t.tilt * RAD).toBeCloseTo(0.3 * RAD, 3);
    expect(t.downhillX).toBeCloseTo(1, 3);
  });
  it('pitching nose down slides Grandma forward (-Z)', () => {
    const t = tiltInfo(axisAngle(1, 0, 0, -0.2)); // rotate about X: -Z goes down
    expect(t.downhillZ).toBeCloseTo(-1, 3);
  });
  it('yaw alone is not tilt', () => {
    expect(tiltInfo(axisAngle(0, 1, 0, 1.2)).tilt).toBeCloseTo(0);
  });
  it('upright correction axis undoes the tilt', () => {
    const c = uprightCorrection(axisAngle(0, 0, 1, 0.4));
    expect(c.angle).toBeCloseTo(0.4, 4);
    expect(c.az).toBeCloseTo(-1, 4); // torque about -Z brings it back
  });
});

describe('GripSystem', () => {
  it('drains under strain and recovers when calm', () => {
    let g = 1;
    for (let i = 0; i < 60; i++) g = updateGrip(g, { stretch: 1.0, sprint: true, spin: 0, stabilise: false }, 1 / 60);
    expect(g).toBeLessThan(0.5);
    const low = g;
    for (let i = 0; i < 60; i++) g = updateGrip(g, { stretch: 0.1, sprint: false, spin: 0, stabilise: true }, 1 / 60);
    expect(g).toBeGreaterThan(low + 0.5);
  });
  it('stays clamped 0..1', () => {
    expect(updateGrip(0, { stretch: 5, sprint: true, spin: 9, stabilise: false }, 1)).toBe(0);
    expect(updateGrip(1, { stretch: 0, sprint: false, spin: 0, stabilise: true }, 1)).toBe(1);
  });
});

describe('RageSystem', () => {
  it('clamps and maps stages', () => {
    const r = new RageSystem();
    r.add(500);
    expect(r.value).toBe(100);
    expect(r.stage).toBe(3);
    r.add(-60);
    expect(r.stage).toBe(1);
  });
  it('grows with tilt and calms with smooth carrying', () => {
    const r = new RageSystem();
    r.update({ tiltDeg: 32, carried: true, speed: 2 }, 1);
    expect(r.value).toBeGreaterThan(10);
    const v = r.value;
    r.update({ tiltDeg: 1, carried: true, speed: 2 }, 1);
    expect(r.value).toBeLessThan(v);
  });
  it('max rage makes the chair less steady', () => {
    const r = new RageSystem();
    expect(r.steadiness).toBe(1);
    r.add(100);
    expect(r.steadiness).toBeLessThan(1);
  });
});

describe('DialogueSystem', () => {
  it('respects per-key cooldown and the global gap', () => {
    const d = new DialogueSystem(() => 0);
    expect(d.trigger('tilt', 0)).toBeTruthy();
    expect(d.trigger('tilt', 1)).toBeNull(); // cooldown 5s
    expect(d.trigger('idle', 1)).toBeNull(); // lower priority inside the global gap
    expect(d.trigger('hitWall', 1)).toBeTruthy(); // higher priority interrupts
  });
  it('does not repeat the same line twice in a row', () => {
    const d = new DialogueSystem(() => 0);
    const a = d.trigger('hitWall', 0);
    const b = d.trigger('hitWall', 10);
    expect(a).not.toBe(b);
  });
});

describe('EventBus', () => {
  it('delivers and unsubscribes', () => {
    const bus = new EventBus<{ ping: { n: number } }>();
    let got = 0;
    const off = bus.on('ping', ({ n }) => (got += n));
    bus.emit('ping', { n: 2 });
    off();
    bus.emit('ping', { n: 5 });
    expect(got).toBe(2);
  });
});
