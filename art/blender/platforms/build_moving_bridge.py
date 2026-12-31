"""
DON'T DROP GRANDMA! — moving bridge -> moving_bridge.glb (nodes are placed, repeated and moved by the game).

Spec (game axes, metres; T.platforms.ferry and buildPlatform() in src/maps/Platforms.ts). The route runs to -Z.
  bridge_deck    the platform, 4.4 x 5 m; origin = middle of the walking surface; safety stripes, a place to stand for each
                 pair of carriers and Grandma's chair, an arrow
  bridge_rail    side rail 5 m long, 0.9 m high; origin on the walking surface; the same part on both sides
  bridge_wheel   flanged wheel, radius 0.24; origin on its axle, which lies along X. The game turns it with the distance travelled
  bridge_track   one metre of rail and sleeper along Z, top of the rail at y = 0; repeated by the game
  bridge_post    gate post with the housing of the signal; origin on the ground; the gate hangs on its +X side
  bridge_arm     the gate's striped arm, 4.3 m long to +X; origin = its hinge; lifts by turning about Z
  bridge_signal  arrow-shaped lamp on that post, facing +Z and pointing to -Z (up); origin as bridge_post. Coloured by the game
  bridge_goal    flag that marks where you get off; origin on the ground
  bridge_mast    guide column of the lift, 3 m high, a toothed rack on it; origin on the ground

Run in Blender:  exec(open(r"<repo>/art/blender/platforms/build_moving_bridge.py").read(), {"DDG_REPO": r"<repo>"})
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



def build(kit, ddg):
    root = ddg.make_root("moving_bridge")
    X, Z = 2.2, 2.5

    # ── deck ──
    p = []
    kit.add(p, box("slab", (0, -0.1, 0), (X, 0.1, Z), 0.03, rounds=1), lambda c: "steel" if c.y > -0.02 else "steel_dk", smooth=30)
    for i in range(4):  # bolted plates, two greys
        for j in range(2):
            x, z = -X + 0.4 + (2 * X - 0.8) / 4 * (i + 0.5), Z - 0.55 - (2 * Z - 1.1) / 2 * (j + 0.5)
            hx, hz = (2 * X - 0.8) / 8 - 0.02, (2 * Z - 1.1) / 4 - 0.02
            plate(kit, p, [(x - hx, z + hz), (x + hx, z + hz), (x + hx, z - hz), (x - hx, z - hz)], 0.006, 0, "chrome" if (i + j) % 2 else "steel", f"plate{i}{j}")
    for s in (-1, 1):  # warning stripes where you get on and off
        o = plate(kit, p, [(-X + 0.05, s * Z), (X - 0.05, s * Z), (X - 0.05, s * (Z - 0.5)), (-X + 0.05, s * (Z - 0.5))], 0.008, 0, "yellow", f"warn{s}")
        kit.add([], o, striped(o, (1, 0, s * 0.8), 0.3), smooth=20)
    for x in (-0.55, 0.55):  # where to stand: a round mark for every carrier
        for z in (-1.57, 1.57):
            k = 14
            for i in range(k):
                a, b = i / k * math.tau, (i + 1) / k * math.tau
                plate(kit, p, [(x + math.cos(a) * 0.36, z + math.sin(a) * 0.36), (x + math.cos(b) * 0.36, z + math.sin(b) * 0.36), (x + math.cos(b) * 0.24, z + math.sin(b) * 0.24), (x + math.cos(a) * 0.24, z + math.sin(a) * 0.24)], 0.012, 0, "teal", f"mark{x}{z}{i}")
    for q in arrow_parts(0, 0, 0.8):
        plate(kit, p, q, 0.012, 0, "orange", "arrow")
    for x in (-1.5, 0, 1.5):
        kit.add(p, box(f"girder{x}", (x, -0.26, 0), (0.08, 0.07, Z - 0.15)), "purple")
    for z in (-1.9, 1.9):
        kit.add(p, box(f"axle{z}", (0, -0.3, z), (X - 0.12, 0.045, 0.06)), "steel_dk")
    kit.finish(p, "bridge_deck", root)

    p = []
    for z in (-Z + 0.12, -0.8, 0.8, Z - 0.12):
        kit.add(p, T(f"rpost{z}", [(0, -0.05, z), (0, 0.84, z)], [0.05, 0.05], 8), "purple")
    kit.add(p, T("rtop", [(0, 0.86, Z - 0.06), (0, 0.86, -Z + 0.06)], [0.075, 0.075], 8), "yellow")
    kit.add(p, T("rmid", [(0, 0.48, Z - 0.1), (0, 0.48, -Z + 0.1)], [0.04, 0.04], 6), "steel")
    o = box("rkick", (0, 0.1, 0), (0.03, 0.1, Z - 0.1))
    kit.add(p, o, striped(o, (0, 0.8, 1), 0.36))
    kit.finish(p, "bridge_rail", root)

    p = []
    kit.add(p, turned("rim", (-0.07, 0, 0), (1, 0, 0), [(0, 0.1), (0.0, 0.24), (0.1, 0.24), (0.1, 0.29), (0.14, 0.29), (0.14, 0.1)], 16), lambda c: "steel_dk" if math.hypot(c.y, c.z) > 0.2 else "red")
    for s in (-1, 1):
        for i in range(4):  # spokes in two colours, so one can see it turn
            a = i / 4 * math.tau
            x = 0.075 if s > 0 else -0.075
            c = box(f"spoke{s}{i}", (x, 0, 0.12), (0.012, 0.035, 0.09))
            for v in c.data.vertices:
                y, z = v.co.z, -v.co.y
                v.co.z, v.co.y = y * math.cos(a) - z * math.sin(a), -(y * math.sin(a) + z * math.cos(a))
            kit.add(p, c, "yellow" if i % 2 else "cream")
        kit.add(p, turned(f"hub{s}", (0.07 * s, 0, 0), (s, 0, 0), [(0, 0.07), (0.05, 0.06), (0.06, 0.02)], 10), "brass")
    kit.finish(p, "bridge_wheel", root)

    p = []
    kit.add(p, box("head", (0, -0.03, 0), (0.045, 0.03, 0.5)), "chrome")
    kit.add(p, box("web", (0, -0.11, 0), (0.018, 0.05, 0.5)), "steel_dk")
    kit.add(p, box("base", (0, -0.17, 0), (0.09, 0.015, 0.5)), "steel_dk")
    kit.add(p, box("sleeper", (0, -0.23, 0), (0.32, 0.05, 0.12), 0.02, rounds=1), "wood")
    kit.add(p, T("pile", [(0, -0.25, 0), (0, -1.3, 0)], [0.09, 0.1], 7), "wood")
    kit.finish(p, "bridge_track", root)

    # ── gate, signal ──
    p = []
    kit.add(p, turned("gfoot", (0, 0, 0), (0, 1, 0), [(0, 0.22), (0.05, 0.22), (0.09, 0.13)], 12), "rubber")
    kit.add(p, box("gbox", (0, 0.42, 0), (0.13, 0.36, 0.13), 0.04, rounds=1), "red")
    kit.add(p, T("gpost", [(0, 0.7, 0), (0, 1.75, 0)], [0.05, 0.045], 8), "steel")
    kit.add(p, box("ghead", (0, 1.98, -0.02), (0.27, 0.3, 0.05), 0.05, rounds=2), "black", smooth=60)
    kit.finish(p, "bridge_post", root)
    p = []
    o = T("arm", [(0.05, 0, 0.14), (4.3, 0, 0.14)], [0.055, 0.04], 8)
    kit.add(p, o, striped(o, (1, 0.35, 0), 0.38, "red", "white"))
    kit.add(p, turned("hinge", (0, 0, 0.1), (0, 0, 1), [(0, 0.1), (0.09, 0.1), (0.11, 0.05)], 10), "brass")
    kit.add(p, box("weight", (-0.16, 0, 0.14), (0.12, 0.09, 0.05), 0.02, rounds=1), "steel_dk")
    kit.finish(p, "bridge_arm", root)
    p = []
    bm = bmesh.new()
    for pts in (((-0.07, 1.8), (0.07, 1.8), (0.07, 2.0), (-0.07, 2.0)), ((-0.18, 2.0), (0.18, 2.0), (0.0, 2.2))):
        f = bm.faces.new([bm.verts.new(G(x, y, 0.045)) for x, y in pts])
        bm.normal_update()
        if f.normal.y > 0:
            f.normal_flip()
    kit.add(p, sh.bm_to_obj(bm, "sig"), "glow_amber", "l")
    kit.finish(p, "bridge_signal", root)

    p = []
    kit.add(p, turned("ffoot", (0, 0, 0), (0, 1, 0), [(0, 0.24), (0.06, 0.24), (0.1, 0.12)], 12), "rubber")
    kit.add(p, T("fpole", [(0, 0.05, 0), (0, 2.9, 0)], [0.055, 0.045], 8), "cream")
    kit.add(p, E("fball", (0, 2.95, 0), (0.1, 0.1, 0.1), 10, 7), "yellow", smooth=80)
    bm = bmesh.new()
    n = 6
    top = [bm.verts.new(G(1.1 * i / n, 2.82 - 0.05 * math.sin(i / n * 5), 0.1 * math.sin(i / n * 5))) for i in range(n + 1)]
    low = [bm.verts.new(G(1.1 * i / n, 2.12 - 0.05 * math.sin(i / n * 5), 0.1 * math.sin(i / n * 5))) for i in range(n + 1)]
    for i in range(n):
        bm.faces.new((top[i], top[i + 1], low[i + 1], low[i]))
    o = sh.bm_to_obj(bm, "flag")
    bm2 = bmesh.new()  # both sides
    bm2.from_mesh(o.data)
    geo = bmesh.ops.duplicate(bm2, geom=bm2.verts[:] + bm2.edges[:] + bm2.faces[:])
    bmesh.ops.reverse_faces(bm2, faces=[g for g in geo["geom"] if isinstance(g, bmesh.types.BMFace)])
    bm2.to_mesh(o.data)
    bm2.free()
    kit.add(p, o, lambda c: "teal" if math.floor(c.x / 0.367) % 2 == 0 else "yellow")
    kit.finish(p, "bridge_goal", root)

    p = []
    kit.add(p, box("mfoot", (0, -0.55, 0), (0.24, 0.65, 0.24), 0.04, rounds=1), "steel_dk")
    kit.add(p, box("mcol", (0, 1.55, 0), (0.13, 1.45, 0.13), 0.04, rounds=1), "purple")
    for i in range(9):
        kit.add(p, box(f"tooth{i}", (0, 0.3 + i * 0.3, 0.15), (0.09, 0.06, 0.035)), "chrome")
    o = box("mcap", (0, 3.06, 0), (0.19, 0.09, 0.19), 0.04, rounds=1)
    kit.add(p, o, "yellow")
    kit.finish(p, "bridge_mast", root)
    return root


if __name__ == "__main__" or "DDG_REPO" in globals():
    kit = pc.begin(REPO)
    result = pc.finish_file(kit, build(kit, pc.ddg), "moving_bridge", REPO)
    print(result)
