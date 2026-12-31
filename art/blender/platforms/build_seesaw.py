"""
DON'T DROP GRANDMA! — giant seesaw -> seesaw.glb (nodes are placed, stretched and turned by the game).

Spec (game axes, metres; T.platforms.seesaw and buildPlatform() in src/maps/Platforms.ts). The route runs to -Z.
  seesaw_plank   the boards, 4 m wide, one metre long along Z: the game stretches it. Origin = hinge, on the walking surface
  seesaw_end     the last metre of either end: warning stripes, rounded corners, a rubber landing pad underneath. Origin at
                 the joint, runs to -Z; the near end is the same part turned round
  seesaw_arrows  three chevrons lying on the plank, pointing to -Z
  seesaw_stand   reinforced steel support with the hinge; origin = hinge (walking surface), feet reach 0.8 m down
  seesaw_dial    balance indicator on a post beside the hinge, facing +Z; origin = the needle's pin, post reaches 1.75 m down
  seesaw_needle  its needle, pointing up; turns about Z
  rocker_deck    the platform that tips sideways, 4.8 x 6.2 m; origin = hinge, on the walking surface
  rocker_stand   its curved rocker and springs; origin as rocker_deck, reaches 0.6 m down
  ramp           4.8 m wide, one metre long along Z (stretched by the game), top at y = 0, a kerb along both sides; used by the trampolines too

Run in Blender:  exec(open(r"<repo>/art/blender/platforms/build_seesaw.py").read(), {"DDG_REPO": r"<repo>"})
"""
import importlib
import math
import os
import sys

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
for p in ("scripts", "obstacles", "platforms"):
    sys.path.insert(0, os.path.join(REPO, "art", "blender", p))
import bpy  # noqa: F401  (makes bmesh importable outside Blender)
import bmesh
import platform_common as pc

importlib.reload(pc)
from platform_common import E, G, SE, T, arrow_parts, box, chevron, plate, sh, striped, turned



def boards(kit, parts, half, z0, z1, thick, colours, gap=0.03):
    """Planks side by side along Z, with rounded long edges."""
    w = 2 * half / len(colours)
    for i, c in enumerate(colours):
        x = -half + w * (i + 0.5)
        bm = bmesh.new()
        b = min(0.035, thick / 2)
        hw = w / 2 - gap / 2
        ring = [(-hw, -thick), (hw, -thick), (hw, -b), (hw - b, 0), (-hw + b, 0), (-hw, -b)]
        rows = [[bm.verts.new(G(x + a, y, z)) for a, y in ring] for z in (z0, z1)]
        n = len(ring)
        for k in range(n):
            bm.faces.new((rows[0][k], rows[0][(k + 1) % n], rows[1][(k + 1) % n], rows[1][k]))
        bm.faces.new(rows[0])
        bm.faces.new(rows[1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        kit.add(parts, sh.bm_to_obj(bm, f"board{i}"), c, smooth=40)


def SE_BAR(name, x, z0, z1):
    """The padded kerb along a side: 0.24 m above the boards, rounded on top."""
    ring = [(-0.09, -0.12), (0.09, -0.12), (0.1, 0.12), (0.075, 0.2), (0.0, 0.24), (-0.075, 0.2), (-0.1, 0.12)]
    bm = bmesh.new()
    rows = [[bm.verts.new(G(x + a, y, z)) for a, y in ring] for z in (z0, z1)]
    n = len(ring)
    for k in range(n):
        bm.faces.new((rows[0][k], rows[0][(k + 1) % n], rows[1][(k + 1) % n], rows[1][k]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return sh.bm_to_obj(bm, name)


WOODS = ["teal", "wood", "cream", "wood", "cream", "wood", "teal"]


def build(kit, ddg):
    root = ddg.make_root("seesaw")

    p = []
    boards(kit, p, 2.0, 0.5, -0.5, 0.13, WOODS)
    for s in (-1, 1):  # steel beams under it, a padded pink kerb along each side
        kit.add(p, box(f"beam{s}", (s * 1.15, -0.165, 0), (0.09, 0.035, 0.5)), "steel_dk")
        kit.add(p, SE_BAR(f"edge{s}", s * 2.0, 0.5, -0.5), "pink", smooth=60)
    kit.finish(p, "seesaw_plank", root)

    p = []
    shape = [(-2.0, 0.0), (2.0, 0.0), (2.0, -0.72), (1.92, -0.9), (1.74, -1.0), (-1.74, -1.0), (-1.92, -0.9), (-2.0, -0.72)]
    o = plate(kit, p, shape, 0.0, 0.13, "yellow", "tip")
    pick = striped(o, (1, 0, 0.8), 0.34)
    kit.add([], o, lambda c: pick(c) if c.y > -0.05 else "yellow", smooth=20)
    kit.add(p, box("pad", (0, -0.165, -0.72), (1.85, 0.035, 0.24), 0.02, rounds=1), "rubber")
    for s in (-1, 1):
        kit.add(p, SE_BAR(f"kerb{s}", s * 2.0, 0.0, -0.8), "pink", smooth=60)
    kit.add(p, T("bumper", [(-2.0, -0.06, 0), (-2.0, -0.06, -0.72), (-1.9, -0.06, -0.93), (-1.72, -0.06, -1.02), (1.72, -0.06, -1.02), (1.9, -0.06, -0.93), (2.0, -0.06, -0.72), (2.0, -0.06, 0)], [0.075] * 8, 8), "pink")
    kit.finish(p, "seesaw_end", root)

    p = []
    for i, c in enumerate(("orange", "yellow", "orange")):
        for q in chevron(0, 0.75 - i * 0.75, 0.95, 0.5, 0.36):
            plate(kit, p, q, 0.012, 0, c, f"chev{i}")
    kit.finish(p, "seesaw_arrows", root)

    # ── the support ──
    p = []
    kit.add(p, turned("axle", (-2.25, -0.32, 0), (1, 0, 0), [(0, 0.05), (0.02, 0.15), (0.16, 0.15), (0.18, 0.1), (4.32, 0.1), (4.34, 0.15), (4.48, 0.15), (4.5, 0.05)], 14), lambda c: "chrome" if abs(c.x) < 2.05 else "brass")
    for s in (-1, 1):
        x = s * 1.7
        kit.add(p, box(f"cheek{s}", (x, -0.3, 0), (0.07, 0.17, 0.24), 0.03, rounds=1), "purple")
        for d in (-1, 1):
            kit.add(p, T(f"leg{s}{d}", [(x, -0.34, d * 0.1), (x, -0.78, d * 0.75)], [0.1, 0.1], 8), "purple")
        kit.add(p, T(f"tie{s}", [(x, -0.6, -0.48), (x, -0.6, 0.48)], [0.05, 0.05], 6), "steel")
        o = box(f"foot{s}", (x, -0.74, 0), (0.22, 0.06, 0.98), 0.03, rounds=1)
        kit.add(p, o, striped(o, (0, 0, 1), 0.28))
    kit.add(p, box("cross", (0, -0.6, 0), (1.7, 0.07, 0.07)), "purple_dk")
    kit.finish(p, "seesaw_stand", root)

    # ── the balance indicator ──
    p = []
    kit.add(p, turned("dfoot", (0, -1.75, 0), (0, 1, 0), [(0, 0.26), (0.05, 0.26), (0.1, 0.12)], 14), "rubber")
    kit.add(p, T("dpost", [(0, -1.7, -0.04), (0, -0.1, -0.04)], [0.06, 0.05], 8), "steel")
    R = 0.62
    n = 14
    bm = bmesh.new()  # half a disc, its rim, facing the players
    front = [bm.verts.new(G(math.cos(math.pi * i / n) * R, math.sin(math.pi * i / n) * R - 0.06, 0.02)) for i in range(n + 1)]
    back = [bm.verts.new(G(math.cos(math.pi * i / n) * R, math.sin(math.pi * i / n) * R - 0.06, -0.09)) for i in range(n + 1)]
    bm.faces.new(front)
    bm.faces.new(back)
    for i in range(n + 1):
        j = (i + 1) % (n + 1)
        bm.faces.new((front[i], front[j], back[j], back[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    kit.add(p, sh.bm_to_obj(bm, "dial"), "cream", smooth=30)
    for i, c in enumerate(("red", "orange", "yellow", "teal", "yellow", "orange", "red")):
        a0, a1 = math.pi * i / 7, math.pi * (i + 1) / 7
        bm = bmesh.new()
        vs = [bm.verts.new(G(math.cos(a) * r, math.sin(a) * r - 0.06, 0.028)) for r, a in ((0.36, a0), (0.56, a0), (0.575, (a0 + a1) / 2), (0.56, a1), (0.36, a1))]
        bm.faces.new(vs)
        bm.normal_update()
        f = bm.faces[:][0]
        if f.normal.y > 0:  # should face game +Z = Blender -Y
            f.normal_flip()
        kit.add(p, sh.bm_to_obj(bm, f"arc{i}"), c)
    kit.finish(p, "seesaw_dial", root)
    p = []
    bm = bmesh.new()
    a = [bm.verts.new(G(x, y, 0.07)) for x, y in ((-0.045, -0.06), (0.045, -0.06), (0.012, 0.5), (-0.012, 0.5))]
    b = [bm.verts.new(G(x, y, 0.04)) for x, y in ((-0.045, -0.06), (0.045, -0.06), (0.012, 0.5), (-0.012, 0.5))]
    bm.faces.new(a)
    bm.faces.new(b)
    for i in range(4):
        bm.faces.new((a[i], a[(i + 1) % 4], b[(i + 1) % 4], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    kit.add(p, sh.bm_to_obj(bm, "needle"), "black", smooth=20)
    kit.add(p, turned("pin", (0, 0, 0.03), (0, 0, 1), [(0, 0.08), (0.06, 0.08), (0.09, 0.04)], 10), "red")
    kit.finish(p, "seesaw_needle", root)

    # ── the platform that tips sideways ──
    p = []
    n = 10
    for i in range(n):
        z = 3.1 - 6.2 * (i + 0.5) / n
        kit.add(p, box(f"slat{i}", (0, -0.065, z), (2.3, 0.065, 0.31 - 0.015), 0.03, rounds=1), "wood" if i % 2 else "cream", smooth=40)
    for s in (-1, 1):
        o = box(f"rim{s}", (s * 2.28, 0.06, 0), (0.12, 0.18, 3.1), 0.05, rounds=1)
        kit.add(p, o, striped(o, (0.8, 0, 1), 0.36), smooth=40)
        kit.add(p, box(f"rib{s}", (s * 1.2, -0.165, 0), (0.09, 0.035, 3.0)), "steel_dk")
    for i in (0, 1):
        for q in chevron(0, 1.5 - i * 2.2, 0.9, 0.5, 0.34):
            plate(kit, p, q, 0.014, 0, "orange" if i else "yellow", f"rchev{i}")
    kit.add(p, box("middle", (0, 0.006, 0), (0.05, 0.006, 3.05)), "pink")  # the line to stay on
    kit.finish(p, "rocker_deck", root)
    p = []
    bm = bmesh.new()  # the rocker: a slice of a drum lying along Z
    n, R, W = 12, 1.35, 2.7
    prof = [(math.sin(a) * R, -0.55 + (1 - math.cos(a)) * R) for a in [(-0.72 + 1.44 * i / n) for i in range(n + 1)]]
    prof = [(x, min(y, -0.2)) for x, y in prof] + [(0.8, -0.2), (-0.8, -0.2)]
    rows = [[bm.verts.new(G(x, y, z)) for x, y in prof] for z in (W, -W)]
    m = len(prof)
    for k in range(m):
        bm.faces.new((rows[0][k], rows[0][(k + 1) % m], rows[1][(k + 1) % m], rows[1][k]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    kit.add(p, sh.bm_to_obj(bm, "rocker"), "purple", smooth=30)
    for s in (-1, 1):
        for z in (-2.3, 0, 2.3):  # springs that push it back level
            kit.add(p, T(f"spring{s}{z}", [(s * 1.85, -0.6 + 0.4 * i / 8, z) for i in range(9)], [0.13 if i % 2 else 0.085 for i in range(9)], 8), lambda c: "chrome" if math.floor(c.y * 20) % 2 else "steel")
    kit.finish(p, "rocker_stand", root)

    p = []
    kit.add(p, box("rslab", (0, -0.145, 0), (2.4, 0.125, 0.5)), "teal_dk")
    boards(kit, p, 2.16, 0.5, -0.5, 0.03, ["wood", "cream", "wood", "cream", "wood"])
    for s in (-1, 1):
        o = SE_BAR(f"redge{s}", s * 2.28, 0.5, -0.5)
        kit.add(p, o, striped(o, (0, 0, 1), 0.25), smooth=60)
    for q in chevron(0, 0.0, 0.8, 0.22, 0.2):
        plate(kit, p, [(x, z - 0.02) for x, z in q], 0.004, 0, "orange", "rch")
    kit.finish(p, "ramp", root)
    return root


if __name__ == "__main__" or "DDG_REPO" in globals():
    kit = pc.begin(REPO)
    result = pc.finish_file(kit, build(kit, pc.ddg), "seesaw", REPO)
    print(result)
