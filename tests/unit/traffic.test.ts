import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../../src/config/difficulty';
import { TUNING as T } from '../../src/config/tuning';
import { NEIGHBORHOOD_ROADS } from '../../src/maps/Neighborhood';
import { crossingGap, moverPose } from '../../src/maps/Movers';

describe('neighborhood traffic', () => {
  it('moves opposite lanes in opposite directions and loops outside the crossing', () => {
    const road = NEIGHBORHOOD_ROADS[0]!;
    const [outgoing, returning] = road.cars;
    expect(moverPose(outgoing!, 1).v.x).toBeGreaterThan(0);
    expect(moverPose(returning!, 1).v.x).toBeLessThan(0);
    const motion = outgoing!.motion;
    if (motion.type !== 'traffic') throw new Error('Expected a road car');
    const wrap = (motion.length - motion.phase) / motion.speed;
    expect(moverPose(outgoing!, wrap - 0.01).p.x).toBeGreaterThan(20);
    expect(moverPose(outgoing!, wrap + 0.01).p.x).toBeLessThan(-20);
  });

  it.each(Object.values(DIFFICULTIES))('leaves a real crossing window on $label', (difficulty) => {
    for (const road of NEIGHBORHOOD_ROADS) {
      const samples = Array.from({ length: 250 }, (_, i) => crossingGap(road, i / 10, difficulty.traffic));
      expect(Math.min(...samples)).toBe(0);
      expect(Math.max(...samples)).toBeGreaterThanOrEqual(T.traffic.crossingSeconds);
    }
  });
});
