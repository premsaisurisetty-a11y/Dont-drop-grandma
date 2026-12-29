"""
DON'T DROP GRANDMA! — giant foam hammers -> hammer.glb (nodes are placed and moved by the game).

Spec (game axes, metres; shared numbers: T.machines.hammer in src/config/tuning.ts):
  hammer_base    the machine a hammer turns on; origin on the ground in the middle; turret joint at y = 1.0
  hammer_turret  turning cap with direction arrows; origin on the axis at the joint
  hammer_arm     padded handle along +X and the head; origin at the joint; middle of the head at x = 3.4,
                 head axis along Z (it strikes with its flat faces): radius 0.5, length 1.6
                 The same arm hangs from the gantry (turned -90 deg about Z, then 90 deg about its own length).
  hammer_gantry  frame for the swinging hammer; origin on the ground; joint at y = 4.4; posts at x = +-3.75
  foam_barrier   padded barrier, one module 1.2 m wide, 1.1 m high, 0.44 m deep; origin on the ground

Run in Blender:  exec(open(r"<repo>/art/blender/obstacles/build_hammer.py").read(), {"DDG_REPO": r"<repo>"})
"""
import importlib
import math
import os
import sys

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
for p in ("scripts", "obstacles"):
    sys.path.insert(0, os.path.join(REPO, "art", "blender", p))
import bpy  # noqa: F401
import obstacle_common as oc

importlib.reload(oc)
from obstacle_common import E, SE, T, V, box, striped, turned

REACH, R, HALF, JOINT, PIVOT = 3.4, 0.5, 0.8, 1.0, 4.4


def build(kit, ddg):
    root = ddg.make_root("hammer")

    # ── base: a chunky rounded pot on rubber feet, striped skirt, bolts, stickers ──
    p = []
    kit.add(p, turned("skirt", (0, 0.05, 0), (0, 1, 0), [(0, 0.6), (0.04, 0.62), (0.24, 0.62), (0.28, 0.59)], 24),
            lambda c: "yellow" if math.floor((math.atan2(c.z, c.x) / math.tau + c.y * 0.35) * 12) % 2 == 0 else "black")
    kit.add(p, turned("pot", (0, 0.33, 0), (0, 1, 0), [(0, 0.56), (0.05, 0.57), (0.2, 0.53), (0.33, 0.44), (0.4, 0.36), (0.42, 0.3)], 24), lambda c: "purple" if c.y < 0.62 else "purple_dk", smooth=70)
    kit.add(p, turned("neck", (0, 0.74, 0), (0, 1, 0), [(0, 0.27), (0.03, 0.29), (0.1, 0.29), (0.12, 0.25)], 16), "steel_dk")
    for k in range(4):
        a = math.tau * (k + 0.5) / 4
        kit.add(p, E(f"foot{k}", (math.cos(a) * 0.52, 0.05, math.sin(a) * 0.52), (0.13, 0.06, 0.13), 8, 5), "rubber")
    for k in range(8):
        a = math.tau * k / 8
        kit.add(p, E(f"bolt{k}", (math.cos(a) * 0.51, 0.56, math.sin(a) * 0.51), (0.045, 0.045, 0.045), 6, 4), "chrome")
    for side, cell in ((1, 0), (-1, 2)):  # towards the team, and away from it
        kit.sticker(p, cell, (0, 0.45, side * 0.585), (side, 0, 0), (0, 1, -side * 0.1), 0.34)
    kit.finish(p, "hammer_base", root)

    # ── turret: turns with the arm; a ring of arrows shows which way ──
    p = []
    kit.add(p, turned("cap", (0, JOINT - 0.13, 0), (0, 1, 0), [(0, 0.3), (0.03, 0.33), (0.2, 0.33), (0.29, 0.27), (0.34, 0.14), (0.35, 0.05)], 20), lambda c: "teal" if c.y < 1.1 else "teal_dk", smooth=60)
    kit.add(p, E("knob", (0, JOINT + 0.26, 0), (0.09, 0.08, 0.09), 10, 6), "yellow", smooth=80)
    kit.finish(p, "hammer_turret", root, (0, JOINT, 0))

    # ── arm ──
    p = []
    kit.add(p, SE("clevis", (0.4, 0, 0), (0.2, 0.17, 0.19), 0.45, 12, 8), "steel")
    kit.add(p, turned("pin", (0.36, 0, -0.25), (0, 0, 1), [(0, 0.05), (0.02, 0.07), (0.48, 0.07), (0.5, 0.05)], 10), "chrome")
    o = turned("handle", (0.55, 0, 0), (1, 0, 0), [(0, 0.1), (0.04, 0.13), (REACH - R - 0.62, 0.13), (REACH - R - 0.5, 0.13)], 10)
    kit.add(p, o, striped(o, (1, 0, 0), 0.3))
    kit.add(p, turned("collar", (REACH - R - 0.16, 0, 0), (1, 0, 0), [(0, 0.15), (0.05, 0.24), (0.2, 0.26), (0.26, 0.2)], 14), "teal")
    # the head: three fat cushions held by two straps, softly rounded faces with a cream target ring
    H = HALF
    kit.add(p, turned("head", (REACH, 0, -H), (0, 0, 1),
                      [(0, 0.2), (0.02, 0.36), (0.07, 0.45), (0.16, R), (0.4, R), (0.47, 0.46), (0.54, 0.44), (0.61, 0.46), (0.68, R),
                       (0.92, R), (0.99, 0.46), (1.06, 0.44), (1.13, 0.46), (1.2, R), (1.44, R), (1.53, 0.45), (1.58, 0.36), (1.6, 0.2)], 20),
            lambda c: "cream" if abs(c.z) > H - 0.045 else "yellow" if abs(abs(c.z) - 0.26) < 0.075 else "pink_lt" if abs(c.z) > 0.72 else "pink", smooth=50)
    for s in (-1, 1):
        kit.sticker(p, 0, (REACH, 0, s * (H + 0.004)), (s, 0, 0), (0, 1, 0), 0.27)
    kit.sticker(p, 1, (REACH + 0.1, R + 0.006, 0), (0, 0, -1), (1, 0, 0), 0.26)
    # the seam of the stuffing: a patch, because somebody hit something
    kit.add(p, SE("patch", (REACH + 0.33, 0.33, -0.54), (0.1, 0.1, 0.1), 0.5, 8, 6), "teal")
    kit.finish(p, "hammer_arm", root, (0, 0, 0))

    # ── gantry for the swinging one ──
    p = []
    for s in (-1, 1):
        o = box(f"sock{s}", (s * 3.75, 0.55, 0), (0.24, 0.55, 0.24), 0.05)
        kit.add(p, o, striped(o, (0.5, 1, 0), 0.22))
        for z in (-1, 1):
            kit.add(p, T(f"leg{s}{z}", [(s * 3.75, 0.95, z * 0.1), (s * 3.62, 4.25, z * 0.16)], [0.1, 0.085], 8), "purple")
            kit.add(p, T(f"splay{s}{z}", [(s * 3.75, 0.06, z * 0.72), (s * 3.75, 1.0, z * 0.12)], [0.09, 0.08], 8), "purple_dk")
            kit.add(p, E(f"pad{s}{z}", (s * 3.75, 0.05, z * 0.74), (0.16, 0.06, 0.16), 8, 5), "rubber")
    o = T("beam", [(-3.95, PIVOT, 0), (3.95, PIVOT, 0)], [0.17, 0.17], 10)
    kit.add(p, o, striped(o, (1, 0, 0), 0.5))
    kit.add(p, SE("housing", (0, PIVOT + 0.02, 0), (0.42, 0.3, 0.3), 0.35, 14, 8), "teal")
    kit.sticker(p, 6, (0, PIVOT + 0.03, 0.302), (1, 0, 0), (0, 1, 0), 0.36)
    kit.finish(p, "hammer_gantry", root)

    # ── padded barrier ──
    p = []
    kit.add(p, box("bfoot", (0, 0.07, 0), (0.55, 0.07, 0.22)), "rubber")
    o = box("bpad", (0, 0.52, 0), (0.6, 0.42, 0.17), 0.05, rounds=1)
    kit.add(p, o, striped(o, (1, 1, 0), 0.6 / math.sqrt(2) / 1.0), smooth=40)  # two pairs a module, so modules join up
    kit.add(p, box("bcap", (0, 1.0, 0), (0.6, 0.1, 0.2), 0.06, rounds=1), "purple", smooth=60)
    kit.finish(p, "foam_barrier", root)
    return root


if __name__ == "__main__" or "DDG_REPO" in globals():
    kit = oc.begin(REPO, "hammer")
    result = oc.finish_file(kit, build(kit, oc.ddg), "hammer", REPO)
    print(result)
