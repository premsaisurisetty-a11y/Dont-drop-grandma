"""
DON'T DROP GRANDMA! — environment kits (Blender 4.2+ / 5.x).

Builds three modular kits, each one GLB whose root holds one node per prop (sizes in
src/rendering/scenery-props.json, which this script checks every prop against):

  env_house   Grandma's house: sofa modules, armchair, tables, bookcases, paintings, kitchen modules,
              fridge, dining set, knitting-basket hurdle module, door frames, hallway props
  env_street  road markings, kerbs, footpaths, signal pole, streetlight, signs, bollard, barriers,
              cones, roadworks barricade, underpass portal, bin, hydrant
  env_town    houses (tinted per instance), shopfront, Bingo Hall, fences, hedges, trees, bushes,
              flower beds, planter modules, park props, market stall modules, goods, bunting, seaside
              huts and parasols
  env_signs   everything that uses the sign/painting texture (paintings, road signs, original shop
              signs, the BINGO marquee), so that texture is downloaded once

All props share four materials (DDG_EnvAtlas, DDG_EnvPaint, DDG_EnvGlow, DDG_EnvSigns); the game
draws every prop type as one InstancedMesh per material, so repeated scenery costs one draw call.

Run in Blender:
    exec(open(r"<repo>/art/blender/environment/build_environment.py").read(), {"DDG_REPO": r"<repo>", "DDG_EXPORT": True})
Writes art/blender/environment/environment.blend and src/assets/models/environment/<kit>.glb,
then run `npm run optimize:env` (gltfpack: quantised, Meshopt-compressed, nodes and materials kept).
"""
import importlib
import os
import sys

import bpy

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
EXPORT = globals().get("DDG_EXPORT", True)
for sub in ("scripts", "environment"):
    path = os.path.join(REPO, "art", "blender", sub)
    if path not in sys.path:
        sys.path.insert(0, path)
import ddg_pipeline as ddg  # noqa: E402
import ddg_shapes as sh  # noqa: E402
import env_common  # noqa: E402
import env_house  # noqa: E402
import env_street  # noqa: E402
import env_town  # noqa: E402

for m in (ddg, sh, env_common, env_house, env_street, env_town):
    importlib.reload(m)

ddg.reset_scene(autosave_dir=os.path.join(REPO, "art", "blender", "_autosave"))
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
ddg.save_blend(os.path.join(REPO, "art", "blender", "environment", "environment.blend"))  # never keep another asset's path

env_common.setup(REPO)
KITS = {"env_house": env_house, "env_street": env_street, "env_town": env_town}
roots = {}
for kit_id, mod in KITS.items():
    roots[kit_id] = env_common.kit_root(kit_id)
    mod.build(roots[kit_id])
# every prop that uses the sign/painting texture goes into one small kit, so the texture downloads once
roots["env_signs"] = env_common.kit_root("env_signs")
for mod in KITS.values():
    mod.build_signs(roots["env_signs"])

# lay the kits out side by side in the .blend so they are easy to browse (export uses each root alone)
for i, (kit_id, root) in enumerate(roots.items()):
    kids = sorted(root.children, key=lambda o: o.name)
    x = 0.0
    for o in kids:
        w = env_common.PROPS.get(o.name, {}).get("size", [1, 1, 1])[0]
        o["browse_x"] = x + w / 2
        x += w + 1.0

report = {"inside_out": list(env_common.REPORT["inside_out"]), "size_errors": list(env_common.REPORT["size_errors"]), "kits": {}}
for kit_id, root in roots.items():
    props = sorted(o.name for o in root.children)
    tris = sum(env_common.REPORT["props"][n]["tris"] for n in props)
    report["kits"][kit_id] = {"props": len(props), "tris": tris,
                              "heaviest": sorted(((n, env_common.REPORT["props"][n]["tris"]) for n in props), key=lambda t: -t[1])[:6]}
missing = sorted(set(env_common.PROPS) - set(env_common.REPORT["props"]))
report["missing"] = missing
report["props"] = env_common.REPORT["props"]

ddg.save_blend(os.path.join(REPO, "art", "blender", "environment", "environment.blend"))
if EXPORT:
    for kit_id, root in roots.items():
        path = os.path.join(REPO, "art", "blender", "environment", "export", f"{kit_id}.glb")  # then: npm run optimize:env
        report["kits"][kit_id]["bytes"] = ddg.export_glb(root, path, meshopt=True, animations=False)
    ddg.save_blend(os.path.join(REPO, "art", "blender", "environment", "environment.blend"))
result = report
print("[DDG] environment:", {k: v for k, v in report.items() if k != "props"})
