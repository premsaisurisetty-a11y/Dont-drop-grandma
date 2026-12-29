"""
DON'T DROP GRANDMA! — conveyor belts -> conveyor.glb (nodes are placed, repeated and moved by the game).

Spec (game axes, metres; T.machines.belt and buildMachine() in src/maps/Machines.ts):
  belt_surface  one metre square of rubber, face up at y = 0, arrow pointing to -Z. Only its material matters:
                the game lays its own plane over each belt and scrolls DDG_BeltRubber with the belt's real travel
  belt_roller   steel roller 3.2 m long along X, half sunk in the ground; origin on its axis (it turns about X)
  belt_rail     side frame, one module 1.1 m long along Z, 1.0 m high, 0.3 m deep; origin on the ground; belt side = +X
  belt_sign     post with a lamp housing and a sticker; origin on the ground
  belt_arrow    big arrow plate on that post, facing +Z and pointing to +X; origin in its middle at y = 1.62. The game
                turns it about Z: up = the belt carries you on, down = back; it swings round when the belt turns
  belt_lamp     the lamp on top (flashes before the belt turns round); same origin as belt_sign

Run in Blender:  exec(open(r"<repo>/art/blender/obstacles/build_conveyor.py").read(), {"DDG_REPO": r"<repo>"})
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
from obstacle_common import E, G, SE, T, V, box, sh, striped, turned


ARROW = 1.62


def plate(kit, parts, pts, z, thick, swatch, name):
    """A flat shape (x, y) with thickness along Z."""
    bm = bmesh.new()
    a = [bm.verts.new(G(x, y, z + thick / 2)) for x, y in pts]
    b = [bm.verts.new(G(x, y, z - thick / 2)) for x, y in pts]
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        bm.faces.new((a[i], b[i], b[j], a[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return kit.add(parts, sh.bm_to_obj(bm, name), swatch, smooth=20)


def build(kit, ddg):
    root = ddg.make_root("conveyor")

    bm = bmesh.new()
    vs = [bm.verts.new(G(x, 0, z)) for x, z in ((-0.5, 0.5), (0.5, 0.5), (0.5, -0.5), (-0.5, -0.5))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("UVMap")
    for loop, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = c
    p = []
    kit.add(p, sh.bm_to_obj(bm, "rubber"), None, "b", uv=False)
    kit.finish(p, "belt_surface", root)

    p = []
    kit.add(p, turned("drum", (-1.6, 0, 0), (1, 0, 0), [(0, 0.05), (0.01, 0.1), (0.05, 0.1), (0.06, 0.115), (3.14, 0.115), (3.15, 0.1), (3.19, 0.1), (3.2, 0.05)], 12),
            lambda c: "steel" if math.floor(math.atan2(c.y, c.z) / math.tau * 6) % 2 == 0 else "steel_dk", smooth=35)
    kit.finish(p, "belt_roller", root)

    # ── side frame ──
    p = []
    L = 0.55
    kit.add(p, box("plinth", (0, 0.11, 0), (0.14, 0.11, L)), "steel_dk")
    for s in (-1, 1):
        kit.add(p, box(f"post{s}", (-0.02, 0.5, s * (L - 0.1)), (0.07, 0.34, 0.07)), "steel")
    kit.add(p, box("panel", (-0.03, 0.5, 0), (0.035, 0.27, L - 0.02)), lambda c: "teal" if c.y > 0.35 else "teal_dk")
    o = box("pad", (0, 0.89, 0), (0.15, 0.11, L), 0.04, rounds=1)
    kit.add(p, o, striped(o, (0, 0, 1), 0.275), smooth=50)
    for z in (-0.33, 0, 0.33):  # roller ends in their bearings, on the belt side
        kit.add(p, turned(f"bearing{z}", (0.13, 0.13, z), (1, 0, 0), [(0, 0.075), (0.03, 0.06)], 8), "chrome")
    kit.finish(p, "belt_rail", root)

    # ── arrow sign ──
    p = []
    kit.add(p, turned("sfoot", (0, 0, 0), (0, 1, 0), [(0, 0.24), (0.05, 0.24), (0.1, 0.12)], 14), "rubber")
    kit.add(p, T("spost", [(0, 0.05, 0), (0, 2.42, 0)], [0.055, 0.045], 8), "steel")
    kit.add(p, turned("lbase", (0, 2.4, 0), (0, 1, 0), [(0, 0.08), (0.06, 0.13), (0.09, 0.13)], 12), "steel_dk")
    kit.sticker(p, 4, (0, 0.72, 0.075), (1, 0, 0), (0, 1, 0), 0.42)
    kit.finish(p, "belt_sign", root)
    p = []
    arrow = [(-0.52, -0.13), (0.05, -0.13), (0.05, -0.32), (0.56, 0.0), (0.05, 0.32), (0.05, 0.13), (-0.52, 0.13)]
    big = [(x * 1.16 + (0.02 if x > 0 else -0.02), y * 1.32) for x, y in arrow]
    plate(kit, p, [(x, y + ARROW) for x, y in big], 0.09, 0.05, "black", "back")
    plate(kit, p, [(x, y + ARROW) for x, y in arrow], 0.12, 0.05, "yellow", "arrow")
    kit.add(p, E("pivot", (0, ARROW, 0.15), (0.05, 0.05, 0.03), 8, 5), "steel_dk")
    kit.finish(p, "belt_arrow", root, (0, ARROW, 0))
    p = []
    kit.add(p, turned("lamp", (0, 2.49, 0), (0, 1, 0), [(0, 0.11), (0.1, 0.115), (0.17, 0.08), (0.2, 0.02)], 12), "glow_amber", "l", smooth=80)
    kit.finish(p, "belt_lamp", root)
    return root


if __name__ == "__main__" or "DDG_REPO" in globals():
    kit = oc.begin(REPO, "conveyor")
    result = oc.finish_file(kit, build(kit, oc.ddg), "conveyor", REPO)
    print(result)
