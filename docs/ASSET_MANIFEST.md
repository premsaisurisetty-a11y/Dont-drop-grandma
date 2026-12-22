# Asset manifest

The five characters are original stylized 3D models built in `src/rendering/Models.ts`. Static parts are batched by material. Scenery and props use procedural geometry, and audio is synthesized in the browser.

| Asset | In-game model | Possible future asset work |
|---|---|---|
| Grandma | Seated character with a knitted cardigan, floral skirt, sculpted silver bun, glasses, animated face, and removable wig | Optional Blender export for reuse across platforms |
| Carrying chair | `makeChair()`: matches the colliders in `Simulation.buildChair` | GLB; keep the handle tips at (±0.55, 0, ±1.2) |
| Players (4 colours) | Red varsity jacket, blue beanie, green overalls, and yellow hoodie. Animated steps and hand placement at the chair. | Optional Blender export for reuse across platforms |
| Toy truck, sliding doors, lamp, beach balls | `makeTruck()`, `makeDoor()`, `makeLamp()`, `makeBall()` | GLBs |
| Cookie, loose wig, slipper | `makeCookie()`, `makeLooseWig()`, slipper in `makeGrandma()` | GLBs |
| Room furniture | Boxes from `maps/GrandmaHouse.ts` plus decorative children | Modular GLB kit |
| Audio | Synthesised at runtime (`audio/AudioManager.ts`) | Optional: original voice recordings for Grandma |
