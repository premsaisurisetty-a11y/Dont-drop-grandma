"""
DON'T DROP GRANDMA! — malfunctioning hydrants -> water_cannon.glb (nodes are placed and moved by the game).

Spec (game axes, metres; T.machines.water in src/config/tuning.ts): everything sprays towards +X.
  hydrant_body    fat red hydrant with a worried face of bolts, pressure gauge and sticker; origin on the ground
  hydrant_nozzle  oversized turning nozzle; origin on the axis at y = 1.05 (it turns about Y); mouth at x = 0.62
  hydrant_valve   hand wheel on the back; origin on its axle (it spins about X while pressure builds)
  hydrant_needle  gauge needle; origin in the middle of the dial, pointing up (it turns about Z)
  hydrant_lamp    warning lamp on top; origin on the ground like the body
  water_jet       the jet: 1 m long along +X, about 0.4 m in radius at the far end; origin at the mouth;
                  the game stretches it to T.machines.water.reach and rolls it about X
  water_splash    crown of drops where it lands; origin in the middle, facing -X

Run in Blender:  exec(open(r"<repo>/art/blender/obstacles/build_water_cannon.py").read(), {"DDG_REPO": r"<repo>"})
"""
import importlib
import math
import os
import sys

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
for p in ("scripts", "obstacles"):
    sys.path.insert(0, os.path.join(REPO, "art", "blender", p))
import bpy  # noqa: F401  (makes bmesh importable outside Blender)
import bmesh
import obstacle_common as oc

importlib.reload(oc)
from obstacle_common import E, G, SE, T, V, box, sh, turned

AIM = 1.05


def build(kit, ddg):
    root = ddg.make_root("water_cannon")

    # ── hydrant ──
    p = []
    kit.add(p, turned("flange", (0, 0, 0), (0, 1, 0), [(0, 0.36), (0.02, 0.38), (0.09, 0.38), (0.12, 0.34)], 18), "red_dk")
    for k in range(6):
        a = math.tau * (k + 0.5) / 6
        kit.add(p, turned(f"nut{k}", (math.cos(a) * 0.33, 0.1, math.sin(a) * 0.33), (0, 1, 0), [(0, 0.045), (0.05, 0.045), (0.06, 0.03)], 6), "brass")
    kit.add(p, turned("barrel", (0, 0.11, 0), (0, 1, 0), [(0, 0.27), (0.06, 0.3), (0.3, 0.33), (0.48, 0.3), (0.55, 0.27)], 18), lambda c: "red_lt" if c.y > 0.52 else "red", smooth=70)
    kit.add(p, turned("belt1", (0, 0.62, 0), (0, 1, 0), [(0, 0.29), (0.03, 0.34), (0.1, 0.34), (0.13, 0.29)], 18), "red_dk")
    kit.add(p, turned("neck", (0, 0.72, 0), (0, 1, 0), [(0, 0.25), (0.06, 0.23), (0.14, 0.2)], 16), "brass_dk")
    for s in (-1, 1):  # side caps, like ears
        kit.add(p, turned(f"ear{s}", (0, 0.42, s * 0.27), (0, 0, s), [(0, 0.13), (0.08, 0.13), (0.1, 0.16), (0.17, 0.16), (0.2, 0.1)], 12), lambda c, s=s: "brass" if abs(c.z) > 0.36 else "red_dk")
        kit.add(p, E(f"earnut{s}", (0, 0.42, s * 0.49), (0.05, 0.05, 0.04), 6, 4), "brass_dk")
    # a worried face on the spraying side: two bolt eyes, raised brows, a small mouth
    for s in (-1, 1):
        kit.add(p, E(f"eye{s}", (0.3, 0.5, s * 0.105), (0.05, 0.075, 0.07), 10, 6), "cream", smooth=80)
        kit.add(p, E(f"pupil{s}", (0.342, 0.485, s * 0.095), (0.02, 0.036, 0.032), 8, 5), "black", smooth=80)
        kit.add(p, T(f"brow{s}", [(0.3, 0.605, s * 0.05), (0.27, 0.585, s * 0.17)], [0.018, 0.014], 6), "black")
    kit.add(p, E("mouth", (0.318, 0.335, 0), (0.025, 0.035, 0.05), 8, 5), "black", smooth=80)
    # gauge on a pipe, facing the team (+Z)
    kit.add(p, T("gpipe", [(-0.18, 0.62, 0.2), (-0.24, 0.8, 0.27), (-0.24, 0.95, 0.27)], [0.035, 0.035, 0.035], 8), "brass_dk")
    kit.add(p, turned("gcase", (-0.24, 1.1, 0.22), (0, 0, 1), [(0, 0.15), (0.03, 0.19), (0.09, 0.2), (0.12, 0.18)], 18), "brass")
    kit.sticker(p, 7, (-0.24, 1.1, 0.346), (1, 0, 0), (0, 1, 0), 0.25)
    kit.finish(p, "hydrant_body", root)

    # ── nozzle: a fat brass trumpet, far too big for the job ──
    p = []
    kit.add(p, turned("collar", (0, AIM - 0.2, 0), (0, 1, 0), [(0, 0.22), (0.04, 0.25), (0.3, 0.25), (0.38, 0.17)], 16), "steel")
    kit.add(p, turned("tube", (0.05, AIM, 0), (1, 0, 0), [(0, 0.16), (0.12, 0.18), (0.2, 0.16), (0.36, 0.17), (0.48, 0.25), (0.55, 0.29), (0.57, 0.27), (0.5, 0.2), (0.42, 0.13), (0.41, 0.02)], 18),
            lambda c: "black" if c.x > 0.4 and math.hypot(c.y - AIM, c.z) < 0.2 else "yellow" if 0.2 < c.x < 0.3 else "brass", smooth=60)
    kit.add(p, box("strap", (0.12, AIM + 0.19, 0), (0.12, 0.025, 0.05), 0.01), "steel_dk")
    kit.finish(p, "hydrant_nozzle", root, (0, AIM, 0))

    # ── valve wheel ──
    p = []
    VX, VY = -0.42, 0.42
    kit.add(p, sh.torus("rim", G(VX, VY, 0), G(1, 0, 0), 0.17, 0.028, 16, 6), "blue")
    for k in range(2):
        a = math.pi * k / 2 + 0.4
        d = V(0, math.cos(a) * 0.17, math.sin(a) * 0.17)
        kit.add(p, T(f"spoke{k}", [V(VX, VY, 0) - d, V(VX, VY, 0) + d], [0.018, 0.018], 6), "blue")
    kit.add(p, turned("stem", (-0.28, VY, 0), (-1, 0, 0), [(0, 0.05), (0.14, 0.05), (0.17, 0.035)], 8), "steel")
    kit.finish(p, "hydrant_valve", root, (VX, VY, 0))

    p = []
    kit.add(p, T("needle", [(-0.24, 1.07, 0.357), (-0.24, 1.19, 0.357)], [0.014, 0.005], 5), "red")
    kit.add(p, E("hub", (-0.24, 1.1, 0.357), (0.022, 0.022, 0.012), 8, 4), "black")
    kit.finish(p, "hydrant_needle", root, (-0.24, 1.1, 0.357))

    p = []
    kit.add(p, turned("lamp", (0, AIM + 0.19, 0), (0, 1, 0), [(0, 0.12), (0.03, 0.13), (0.1, 0.13), (0.19, 0.08), (0.22, 0.02)], 14), "glow_red", "l", smooth=80)
    kit.finish(p, "hydrant_lamp", root)

    # ── the jet: a twisted, scalloped rope of water with a pale core, open towards the splash ──
    def rope(name, r0, r1, lobes, depth, twist, rings, sides, swatch):
        bm = bmesh.new()
        grid = []
        for i in range(rings + 1):
            u = i / rings
            r = r0 + (r1 - r0) * u ** 0.8
            row = []
            for k in range(sides):
                a = math.tau * k / sides
                rr = r * (1 + depth * math.sin(lobes * a + twist * u) + 0.05 * math.sin(u * 19 + a))
                row.append(bm.verts.new(G(u, math.cos(a) * rr, math.sin(a) * rr)))
            grid.append(row)
        for i in range(rings):
            for k in range(sides):
                j = (k + 1) % sides
                bm.faces.new((grid[i][k], grid[i][j], grid[i + 1][j], grid[i + 1][k]))
        bm.faces.new(grid[0])
        bm.faces.new(grid[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return sh.bm_to_obj(bm, name)

    p = []
    kit.add(p, rope("outer", 0.17, 0.4, 4, 0.16, 9.0, 12, 14, None), lambda c: "water_lt" if (math.atan2(c.y, c.z) * 2 / math.pi + c.x * 2.86) % 2 < 0.8 else "water", "w", smooth=80)
    kit.finish(p, "water_jet", root)

    p = []
    for k in range(9):
        a = math.tau * k / 9
        out = 0.42 + 0.1 * (k % 3)
        c, s = math.cos(a), math.sin(a)
        kit.add(p, T(f"tongue{k}", [(0, c * 0.12, s * 0.12), (-0.12, c * out * 0.7, s * out * 0.7), (-0.34 - 0.06 * (k % 2), c * out, s * out)], [0.13, 0.1, 0.035], 6), "water_lt" if k % 2 else "water", "w", smooth=80)
    kit.add(p, E("puddle", (0, 0, 0), (0.12, 0.36, 0.36), 12, 6), "white", "w", smooth=80)
    kit.finish(p, "water_splash", root)
    return root


if __name__ == "__main__" or "DDG_REPO" in globals():
    kit = oc.begin(REPO, "water_cannon")
    result = oc.finish_file(kit, build(kit, oc.ddg), "water_cannon", REPO)
    print(result)
