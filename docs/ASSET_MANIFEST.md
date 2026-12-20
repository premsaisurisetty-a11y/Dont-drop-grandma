# Asset manifest

All current visuals are **placeholders built from Three.js primitives** in `src/rendering/Models.ts`. There are no external assets, textures, fonts or sounds. Everything is original.

| Asset | Placeholder | Final (Phase 5) |
|---|---|---|
| Grandma | `makeGrandma()`: spheres, cylinders, torus glasses | Blender GLB with face blendshapes for 9 moods, wig as a separate node |
| Carrying chair | `makeChair()`: matches the colliders in `Simulation.buildChair` | GLB; keep the handle tips at (±0.55, 0, ±1.2) |
| Players (4 colours) | `makePlayer()`: capsule plus googly eyes | GLB with walk, carry and stun animations |
| Toy truck | `makeTruck()` | GLB |
| Room furniture | Boxes from `maps/GrandmaHouse.ts` plus decorative children | Modular GLB kit |
| Audio | none yet | Synthesised or original recordings |
