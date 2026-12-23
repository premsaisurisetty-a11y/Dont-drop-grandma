import { describe, it, expect } from 'vitest';
import { generateChunk } from '../../src/maps/Endless';
import { moverPose } from '../../src/maps/Movers';
import { laneDip, laneRampPose, UNDERPASS_DEPTH, VEHICLE_BOX } from '../../src/rendering/VehicleVisuals';
import { chunkTrenches, cutOpenings, type Trench } from '../../src/rendering/Underpass';
import type { MoverDef } from '../../src/maps/GrandmaHouse';

type Lane = Extract<MoverDef['motion'], { type: 'lane' }>;

function mainRoadChunks(n = 3) {
  const out = [];
  for (let i = 0; i < 400 && out.length < n; i++) {
    const c = generateChunk(42, i);
    if (c.mainRoads.length) out.push(c);
  }
  return out;
}

describe('Main Road underpass visuals', () => {
  const chunks = mainRoadChunks();
  const lanes = chunks.flatMap((c) => c.movers).filter((m) => m.motion.type === 'lane');

  it('finds main road chunks with lane traffic', () => {
    expect(chunks.length).toBeGreaterThan(0);
    expect(lanes.length).toBeGreaterThan(0);
  });

  it('laneDip matches the simulated vehicle height exactly (visual only, same curve)', () => {
    for (const def of lanes) {
      const m = def.motion as Lane;
      for (let t = 0; t < 30; t += 0.37) {
        const { p } = moverPose(def, t);
        if (p.y <= -5) continue; // parked
        expect(m.y + laneDip(m, p.z)).toBeCloseTo(p.y, 5);
      }
    }
  });

  it('ramp pose is continuous, bounded and pitched only near the portals', () => {
    for (const def of lanes.slice(0, 6)) {
      const m = def.motion as Lane;
      const half = VEHICLE_BOX[def.model as 'car']?.[2] ?? 2;
      let prev = laneRampPose(m, m.zStart, half);
      const n = 400;
      for (let i = 1; i <= n; i++) {
        const z = m.zStart + ((m.zEnd - m.zStart) * i) / n;
        const pose = laneRampPose(m, z, half);
        expect(Math.abs(pose.y - prev.y)).toBeLessThan(0.15);
        expect(pose.y).toBeLessThanOrEqual(m.y + 1e-9);
        expect(pose.y).toBeGreaterThanOrEqual(m.y - UNDERPASS_DEPTH - 1e-9);
        expect(Math.abs(pose.pitch)).toBeLessThanOrEqual(0.6 + 1e-9);
        prev = pose;
      }
      const mid = laneRampPose(m, (m.zStart + m.zEnd) / 2, half);
      expect(mid.y).toBeCloseTo(m.y, 6);
      expect(mid.pitch).toBeCloseTo(0, 6);
    }
  });

  it('every underpass portal gets a trench, and cut-outs cover the ground minus the holes', () => {
    for (const c of chunks) {
      const tr = chunkTrenches(c);
      expect(tr.length).toBe(2 * c.mainRoads.length);
      const holes: Trench[] = tr.map((t) => t.trench);
      for (const h of holes) {
        expect(h.x1).toBeGreaterThan(h.x0);
        expect(Math.abs(h.zOuter - h.zInner)).toBeGreaterThan(1);
      }
      for (const b of c.boxes) {
        const parts = cutOpenings(b, holes);
        if (parts.length === 1 && parts[0] === b) continue;
        const area = (x: { half: readonly number[] }) => 4 * x.half[0]! * x.half[2]!;
        let hole = 0;
        for (const h of holes) {
          const ox = Math.max(0, Math.min(b.pos[0] + b.half[0], h.x1) - Math.max(b.pos[0] - b.half[0], h.x0));
          const zl = Math.min(h.zInner, h.zOuter), zh = Math.max(h.zInner, h.zOuter);
          const oz = Math.max(0, Math.min(b.pos[2] + b.half[2], zh) - Math.max(b.pos[2] - b.half[2], zl));
          hole += ox * oz;
        }
        const covered = parts.reduce((s, p) => s + area(p as never), 0);
        expect(covered).toBeCloseTo(area(b as never) - hole, 3);
        for (const p of parts) {
          for (const h of holes) {
            const zl = Math.min(h.zInner, h.zOuter), zh = Math.max(h.zInner, h.zOuter);
            const ox = Math.min(p.pos[0] + p.half[0], h.x1) - Math.max(p.pos[0] - p.half[0], h.x0);
            const oz = Math.min(p.pos[2] + p.half[2], zh) - Math.max(p.pos[2] - p.half[2], zl);
            expect(ox > 1e-6 && oz > 1e-6).toBe(false);
          }
        }
      }
    }
  });
});
