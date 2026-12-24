import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { chunkStart, generateChunk } from '../../src/maps/Endless';

describe('endless checkpoints', () => {
  it('stay contiguous (index k = chunk k + 1) when a sim jumps far ahead, like a client after a host jump', async () => {
    const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 1234 });
    sim.streamCourse(chunkStart(40) - 3); // skip straight to chunk 40
    const cps = sim.level.checkpoints;
    expect(cps.length).toBeGreaterThanOrEqual(40);
    for (let k = 0; k < 40; k++) expect(cps[k]).toEqual(generateChunk(1234, k + 1).checkpoint);
    sim.checkpointIndex = 38;
    expect(() => sim.restartFromCheckpoint()).not.toThrow();
  });
});
