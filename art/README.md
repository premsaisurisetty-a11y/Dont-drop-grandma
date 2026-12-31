# art/ — Blender sources

Source files for every model in the game. Nothing here is shipped; exported GLBs go to
`src/assets/models/`. Read `docs/ASSET_MANIFEST.md` before making an asset (art direction,
axes, pivots, exact sizes, export settings and the step-by-step workflow).

- `blender/scripts/ddg_pipeline.py` — shared palette, scene reset, validation and GLB export
- `blender/<category>/build_<id>.py` — the script that builds and exports one asset
- `blender/<category>/<id>.blend` — the saved Blender file
- `blender/obstacles/` — hammer, conveyor and water cannon: one script each, one shared `obstacles.blend`
- `blender/platforms/` — seesaw, trampoline and moving bridge: one script and one `.blend` each
- `textures/` — source images · `reference/` — our own sketches only (no downloaded images)
