"""Grandma's house kit (env_house): living room, kitchen, hallway props. See env_common.py for conventions."""
import math

from mathutils import Vector

import ddg_shapes as sh
from env_common import lathe, V, G, box, rbox, sph, cyl, tube, quad, part, finish, legs, stripes_x

UP = Vector((0, 0, 1))  # Blender up, for lathes



def sofa_seat(root):
    p = []
    part(p, rbox("base", V(0, 0.27, 0), (1.18, 0.3, 1.2), e=0.25, seg=8, rings=4), "p_dark", "p")
    part(p, rbox("cushion", V(0, 0.52, 0.1), (1.12, 0.22, 0.98), e=0.45, seg=8, rings=5), "p_base", "p")
    part(p, rbox("back", V(0, 0.82, -0.44), (1.12, 0.76, 0.3), e=0.45, seg=8, rings=5), "p_shade", "p")
    for x in (-0.28, 0.28):
        part(p, sph(f"button{x}", V(x, 0.9, -0.28), 0.035, seg=5, rings=3), "brass")
    legs(p, (-0.48, 0.48), (-0.48, 0.48), 0.0, 0.13, r=0.04, sw="wood_dk")
    return finish(p, "sofa_seat", root)


def sofa_arm(root):
    p = []
    part(p, rbox("arm", V(0, 0.42, 0), (0.35, 0.62, 1.18), e=0.35, seg=8, rings=4), "p_dark", "p")
    part(p, cyl("roll", V(0, 0.8, -0.59), V(0, 0.8, 0.59), 0.15, sides=10), "p_shade", "p", smooth=60)
    legs(p, (0.0,), (-0.48, 0.48), 0.0, 0.13, r=0.04, sw="wood_dk")
    return finish(p, "sofa_arm", root)


def armchair(root):
    p = []
    part(p, rbox("base", V(0, 0.28, 0.02), (0.92, 0.3, 0.92), e=0.3, seg=8, rings=4), "p_dark", "p")
    part(p, rbox("cushion", V(0, 0.5, 0.08), (0.7, 0.18, 0.78), e=0.5, seg=8, rings=4), "p_base", "p")
    part(p, rbox("back", V(0, 0.8, -0.38), (0.92, 0.7, 0.24), e=0.5, seg=8, rings=5), "p_shade", "p")
    for s in (-1, 1):
        part(p, rbox(f"arm{s}", V(s * 0.46, 0.56, 0.02), (0.18, 0.3, 0.9), e=0.5, seg=6, rings=4), "p_dark", "p")
        part(p, rbox(f"wing{s}", V(s * 0.44, 0.92, -0.32), (0.16, 0.42, 0.3), e=0.5, seg=6, rings=4), "p_shade", "p")
    part(p, rbox("doily", V(0, 1.12, -0.36), (0.34, 0.06, 0.2), e=0.6, seg=6, rings=3), "lace")
    legs(p, (-0.38, 0.38), (-0.38, 0.38), 0.0, 0.14, r=0.04, sw="wood_dk")
    return finish(p, "armchair", root)


def coffee_table(root):
    p = []
    part(p, rbox("top", V(0, 0.4, 0), (1.2, 0.07, 0.7), e=0.3, seg=8, rings=3), "wood")
    part(p, rbox("shelf", V(0, 0.14, 0), (1.0, 0.04, 0.5), e=0.3, seg=6, rings=3), "wood_dk")
    legs(p, (-0.52, 0.52), (-0.27, 0.27), 0.0, 0.38, r=0.035, sw="wood_dk")
    part(p, rbox("doily", V(0, 0.445, 0), (0.5, 0.02, 0.36), e=0.6, seg=8, rings=2), "lace")
    part(p, lathe("teapot", V(0.05, 0.445, 0.02), [(0, 0.05), (0.03, 0.09), (0.08, 0.095), (0.11, 0.05), (0.12, 0.015)], sides=10), "mint")
    part(p, tube("spout", [V(0.13, 0.48, 0.02), V(0.2, 0.52, 0.02)], [0.018, 0.012], sides=5), "mint")
    part(p, box("book1", V(-0.36, 0.465, -0.05), (0.26, 0.04, 0.2)), "red")
    part(p, box("book2", V(-0.35, 0.495, -0.04), (0.22, 0.03, 0.17)), "blue")
    return finish(p, "coffee_table", root)


def side_table(root):
    p = []
    part(p, cyl("top", V(0, 0.56, 0), V(0, 0.6, 0), 0.27, sides=12), "wood")
    part(p, cyl("stem", V(0, 0.05, 0), V(0, 0.56, 0), 0.04, 0.03, sides=6), "wood_dk")
    part(p, cyl("foot", V(0, 0.0, 0), V(0, 0.06, 0), 0.18, 0.14, sides=10), "wood_dk")
    part(p, lathe("lampbase", V(0, 0.6, 0), [(0, 0.08), (0.08, 0.1), (0.2, 0.05), (0.3, 0.02)], sides=10), "mint")
    shade = lathe("shade", V(0, 0.88, 0), [(0, 0.2), (0.24, 0.12), (0.3, 0.11)], sides=12)
    part(p, shade, "glow_warm", "l")
    return finish(p, "side_table", root)


def _books(p, tag, x0, x1, y, depth, h, seed):
    cols = ["red", "blue", "yarn_y", "green", "purple", "fabric_rose", "wood_lt", "yarn_b"]
    x = x0
    i = seed
    while x < x1 - 0.06:
        w = 0.05 + (i * 37 % 5) * 0.012
        hh = h * (0.75 + (i * 53 % 4) * 0.08)
        part(p, box(f"{tag}book{i}", V(x + w / 2, y + hh / 2, 0.0), (w * 0.94, hh, depth)), cols[i % len(cols)])
        x += w
        i += 1


def bookcase(root):
    """Shelf collider module (1.1 x 1.4 x 0.8)."""
    p = []
    part(p, box("back", V(0, 0.7, -0.37), (1.1, 1.4, 0.06)), "wood_dk")
    for x in (-0.53, 0.53):
        part(p, box(f"side{x}", V(x, 0.7, 0), (0.04, 1.4, 0.8)), "wood")
    for y in (0.03, 0.48, 0.93, 1.38):
        part(p, box(f"shelf{y}", V(0, y, 0), (1.06, 0.04, 0.78)), "wood")
    for k, y in enumerate((0.05, 0.5, 0.95)):
        _books(p, f"s{k}", -0.5, 0.5, y, 0.5, 0.36, k * 7)
    return finish(p, "bookcase", root)


def bookcase_tall(root):
    p = []
    part(p, box("back", V(0, 1.1, -0.18), (1.0, 2.2, 0.04)), "wood_dk")
    for x in (-0.48, 0.48):
        part(p, box(f"side{x}", V(x, 1.1, 0), (0.04, 2.2, 0.4)), "wood")
    for y in (0.04, 0.58, 1.12, 1.66, 2.18):
        part(p, box(f"shelf{y}", V(0, y, 0), (0.96, 0.04, 0.38)), "wood")
    for k, y in enumerate((0.06, 0.6, 1.14)):
        _books(p, f"t{k}", -0.45, 0.45 if k != 1 else 0.1, y, 0.28, 0.4, k * 11 + 3)
    part(p, lathe("pot", V(0.27, 0.6, 0), [(0, 0.08), (0.12, 0.11), (0.2, 0.09)], sides=10), "mint")
    part(p, sph("yarn", V(0.25, 1.82, 0), 0.12, seg=8, rings=5), "yarn_r")
    part(p, lathe("vase", V(-0.25, 1.68, 0), [(0, 0.06), (0.12, 0.09), (0.26, 0.04), (0.3, 0.05)], sides=10), "terracotta")
    return finish(p, "bookcase_tall", root)


def picture(root, pid, rect):
    p = []
    w, h = 0.7, 0.55
    t = 0.07
    for name, c, s in (("top", V(0, h - t / 2, 0.025), (w, t, 0.05)), ("bot", V(0, t / 2, 0.025), (w, t, 0.05)),
                       ("l", V(-w / 2 + t / 2, h / 2, 0.025), (t, h - 2 * t, 0.05)), ("r", V(w / 2 - t / 2, h / 2, 0.025), (t, h - 2 * t, 0.05))):
        part(p, box(name, c, s), "p_base", "p")
    part(p, quad("art", V(0, h / 2, 0.02), w - 2 * t + 0.01, h - 2 * t + 0.01, rect), None, "s")
    part(p, box("backing", V(0, h / 2, 0.006), (w - 0.02, h - 0.02, 0.012)), "wood_dk")
    return finish(p, pid, root)


def wall_clock(root):
    p = []
    part(p, cyl("rim", V(0, 0.25, 0.0), V(0, 0.25, 0.08), 0.25, sides=16), "wood", smooth=60)
    part(p, cyl("face", V(0, 0.25, 0.07), V(0, 0.25, 0.081), 0.2, sides=16), "cream")
    part(p, box("hour", V(0.04, 0.29, 0.083), (0.03, 0.12, 0.004)), "dark")
    part(p, box("min", V(0.0, 0.33, 0.083), (0.02, 0.16, 0.004)), "dark")
    for k in range(4):
        a = k * math.pi / 2
        part(p, box(f"tick{k}", V(math.cos(a) * 0.17, 0.25 + math.sin(a) * 0.17, 0.083), (0.03, 0.03, 0.004)), "dark")
    return finish(p, "wall_clock", root)


def potted_plant(root):
    p = []
    part(p, lathe("pot", V(0, 0, 0), [(0, 0.16), (0.36, 0.22), (0.42, 0.24), (0.45, 0.2)], sides=12), "terracotta")
    part(p, cyl("soil", V(0, 0.4, 0), V(0, 0.43, 0), 0.19, sides=10), "soil")
    for k in range(7):
        a = k / 7 * math.tau
        r = 0.12 + (k % 2) * 0.06
        c = V(math.cos(a) * r, 0.68 + (k % 3) * 0.12, math.sin(a) * r)
        part(p, sph(f"leaf{k}", c, (0.14, 0.26, 0.09), seg=6, rings=4), "leaf" if k % 2 else "leaf_lt")
    part(p, sph("top", V(0, 1.02, 0), (0.12, 0.17, 0.12), seg=6, rings=4), "leaf_dk")
    return finish(p, "potted_plant", root)


def floor_lamp(root):
    p = []
    part(p, cyl("base", V(0, 0, 0), V(0, 0.05, 0), 0.18, 0.15, sides=10), "brass")
    part(p, cyl("pole", V(0, 0.05, 0), V(0, 1.42, 0), 0.025, sides=6), "brass")
    part(p, lathe("shade", V(0, 1.38, 0), [(0, 0.22), (0.3, 0.14), (0.42, 0.12)], sides=12), "glow_warm", "l")
    part(p, cyl("fringe", V(0, 1.33, 0), V(0, 1.39, 0), 0.225, sides=12, caps=False), "fabric_rose")
    return finish(p, "floor_lamp", root)


def window(root):
    p = []
    w, h = 2.2, 1.3
    part(p, box("pane", V(0, h / 2, 0.03), (1.9, 1.05, 0.02)), "glow_pane", "l")
    for name, c, s in (("top", V(0, h - 0.06, 0.06), (w, 0.12, 0.12)), ("sill", V(0, 0.06, 0.07), (w + 0.1, 0.12, 0.14)),
                       ("l", V(-w / 2 + 0.06, h / 2, 0.06), (0.12, h, 0.12)), ("r", V(w / 2 - 0.06, h / 2, 0.06), (0.12, h, 0.12)),
                       ("mull", V(0, h / 2, 0.06), (0.06, h - 0.2, 0.06)), ("bar", V(0, h / 2 + 0.05, 0.06), (w - 0.2, 0.06, 0.06))):
        part(p, box(name, c, s), "white")
    for s in (-1, 1):
        part(p, rbox(f"curtain{s}", V(s * 0.82, 0.62, 0.11), (0.38, 1.1, 0.07), e=0.4, seg=6, rings=4), "fabric_rose")
    p_size_fix = box("sillcap", V(0, 0.005, 0.07), (w + 0.1, 0.01, 0.1))
    part(p, p_size_fix, "white")
    return finish(p, "window", root)


def _cabinet(p, top_sw="cream"):
    # carcass 1.0 wide x 1.0 high x 1.6 deep; front (doors) at +Z
    part(p, box("toe", V(0, 0.05, 0.0), (0.96, 0.1, 1.5)), "dark")
    part(p, box("body", V(0, 0.52, 0.0), (0.98, 0.84, 1.56)), "p_shade", "p")
    part(p, box("top", V(0, 0.97, 0.0), (1.0, 0.06, 1.6)), top_sw)
    for s in (-1, 1):
        part(p, rbox(f"door{s}", V(s * 0.24, 0.5, 0.785), (0.44, 0.7, 0.03), e=0.3, seg=6, rings=3), "p_base", "p")
        part(p, sph(f"knob{s}", V(s * 0.06, 0.62, 0.81), 0.025, seg=5, rings=3), "brass")


def kitchen_cabinet(root):
    p = []
    _cabinet(p)
    part(p, lathe("jar", V(-0.2, 1.0, 0.3), [(0, 0.07), (0.16, 0.07), (0.2, 0.04)], sides=8), "glass")
    return finish(p, "kitchen_cabinet", root)


def kitchen_sink(root):
    p = []
    _cabinet(p)
    part(p, box("basin", V(0, 0.98, 0.15), (0.6, 0.03, 0.55)), "steel")
    part(p, box("hole", V(0, 0.995, 0.15), (0.5, 0.01, 0.45)), "metal")
    part(p, tube("tap", [V(0, 1.0, -0.3), V(0, 1.27, -0.3), V(0, 1.27, -0.12), V(0, 1.18, -0.08)], [0.03, 0.03, 0.025, 0.022], sides=6), "steel")
    return finish(p, "kitchen_sink", root)


def kitchen_stove(root):
    p = []
    _cabinet(p, top_sw="black")
    for x in (-0.22, 0.22):
        for z in (-0.15, 0.3):
            part(p, sh.torus(f"ring{x}{z}", G(x, 1.005, z), Vector((0, 0, 1)), 0.11, 0.018, seg=10, sides=4), "metal")
    part(p, box("ovenwin", V(0, 0.5, 0.79), (0.5, 0.3, 0.02)), "glow_warm", "l")
    part(p, lathe("pan", V(0.22, 1.0, 0.3), [(0, 0.1), (0.08, 0.11), (0.1, 0.105)], sides=10), "red")
    return finish(p, "kitchen_stove", root)


def fridge(root):
    p = []
    part(p, rbox("body", V(0, 1.02, 0), (1.0, 1.96, 0.9), e=0.25, seg=8, rings=6), "p_base", "p")
    part(p, box("seam", V(0, 1.38, 0.43), (0.9, 0.025, 0.06)), "p_dark", "p")
    part(p, tube("handle1", [V(0.36, 1.2, 0.46), V(0.36, 1.2, 0.49), V(0.36, 0.85, 0.49), V(0.36, 0.85, 0.46)], [0.02] * 4, sides=5), "steel")
    part(p, tube("handle2", [V(0.36, 1.75, 0.46), V(0.36, 1.75, 0.49), V(0.36, 1.5, 0.49), V(0.36, 1.5, 0.46)], [0.02] * 4, sides=5), "steel")
    for k, (x, y, c) in enumerate(((-0.25, 1.6, "yarn_r"), (-0.05, 1.7, "yarn_y"), (-0.2, 0.9, "yarn_b"), (0.05, 1.1, "yarn_g"))):
        part(p, box(f"magnet{k}", V(x, y, 0.45), (0.12, 0.09, 0.02)), c)
    part(p, box("drawing", V(-0.1, 1.25, 0.452), (0.3, 0.22, 0.008)), "white")  # a grandchild's drawing
    part(p, box("feet", V(0, 0.03, 0), (0.9, 0.06, 0.8)), "dark")
    return finish(p, "fridge", root)


def wall_cabinet(root):
    p = []
    part(p, rbox("body", V(0, 0.35, 0.0), (1.0, 0.7, 0.4), e=0.15, seg=6, rings=4), "p_shade", "p")
    for s in (-1, 1):
        part(p, rbox(f"door{s}", V(s * 0.24, 0.35, 0.19), (0.44, 0.6, 0.03), e=0.3, seg=6, rings=3), "p_base", "p")
        part(p, sph(f"knob{s}", V(s * 0.06, 0.2, 0.215), 0.022, seg=5, rings=3), "brass")
    return finish(p, "wall_cabinet", root)


def counter_clutter(root):
    p = []
    part(p, lathe("kettle", V(-0.28, 0, 0), [(0, 0.11), (0.12, 0.14), (0.22, 0.1), (0.26, 0.04)], sides=10), "red")
    part(p, tube("kspout", [V(-0.16, 0.08, 0), V(-0.08, 0.2, 0)], [0.025, 0.015], sides=5), "red")
    part(p, tube("khandle", [V(-0.36, 0.18, 0), V(-0.3, 0.32, 0), V(-0.2, 0.3, 0)], [0.015] * 3, sides=4, caps=False), "dark")
    for k, (x, sw) in enumerate(((0.02, "flower_y"), (0.16, "wood_lt"), (0.3, "cookie"))):
        part(p, lathe(f"jar{k}", V(x, 0, -0.12), [(0, 0.06), (0.2 - k * 0.02, 0.06), (0.22 - k * 0.02, 0.03)], sides=8), "glass")
        part(p, cyl(f"lid{k}", V(x, 0.2 - k * 0.02, -0.12), V(x, 0.24 - k * 0.02, -0.12), 0.055, sides=8), sw)
    part(p, lathe("cookiejar", V(0.3, 0, 0.13), [(0, 0.09), (0.16, 0.11), (0.24, 0.06), (0.3, 0.03)], sides=10), "cookie")
    part(p, cyl("utensil", V(0.08, 0, 0.12), V(0.08, 0.18, 0.12), 0.06, sides=8), "blue")
    for k in range(3):
        part(p, cyl(f"spoon{k}", V(0.06 + k * 0.02, 0.15, 0.12), V(0.04 + k * 0.03, 0.42, 0.1 + k * 0.02), 0.01, sides=4), "wood_lt")
    return finish(p, "counter_clutter", root)


def bar_stool(root):
    p = []
    part(p, cyl("seat", V(0, 0.68, 0), V(0, 0.75, 0), 0.2, sides=12), "red", smooth=60)
    part(p, cyl("pole", V(0, 0.05, 0), V(0, 0.68, 0), 0.03, sides=6), "steel")
    part(p, cyl("base", V(0, 0, 0), V(0, 0.05, 0), 0.2, 0.17, sides=10), "steel")
    part(p, sh.torus("ring", G(0, 0.28, 0), Vector((0, 0, 1)), 0.15, 0.012, seg=10, sides=4), "steel")
    return finish(p, "bar_stool", root)


def dining_table(root):
    p = []
    part(p, cyl("top", V(0, 0.7, 0), V(0, 0.75, 0), 0.45, sides=16), "wood")
    part(p, cyl("cloth", V(0, 0.751, 0), V(0, 0.755, 0), 0.32, sides=12, caps=False), "lace")
    part(p, cyl("stem", V(0, 0.06, 0), V(0, 0.7, 0), 0.06, 0.05, sides=8), "wood_dk")
    part(p, cyl("foot", V(0, 0, 0), V(0, 0.06, 0), 0.3, 0.26, sides=12), "wood_dk")
    part(p, lathe("vase", V(0, 0.755, 0), [(0, 0.04), (0.08, 0.06), (0.14, 0.03)], sides=8), "glass")
    for k in range(3):
        part(p, sph(f"bloom{k}", V(-0.03 + k * 0.03, 0.88 + k * 0.03, 0.01 * k), 0.04, seg=6, rings=4), ["flower_r", "flower_y", "flower_p"][k])
    return finish(p, "dining_table", root)


def dining_chair(root):
    p = []
    part(p, rbox("seat", V(0, 0.46, 0.02), (0.44, 0.07, 0.44), e=0.3, seg=6, rings=3), "wood")
    part(p, rbox("pad", V(0, 0.51, 0.03), (0.38, 0.05, 0.36), e=0.5, seg=6, rings=3), "p_base", "p")
    legs(p, (-0.18, 0.18), (-0.17, 0.2), 0.0, 0.45, r=0.025, sw="wood_dk")
    for x in (-0.18, 0.18):
        part(p, cyl(f"post{x}", V(x, 0.45, -0.2), V(x, 0.95, -0.22), 0.025, sides=6), "wood_dk")
    part(p, rbox("rail", V(0, 0.9, -0.22), (0.42, 0.08, 0.04), e=0.4, seg=6, rings=3), "wood")
    for x in (-0.07, 0.07):
        part(p, cyl(f"spindle{x}", V(x, 0.5, -0.21), V(x, 0.88, -0.22), 0.015, sides=4), "wood_lt")
    return finish(p, "dining_chair", root)


def knitting_basket(root):
    """Hurdle module: 1.0 m of the basket row (collider 1.0 x 0.4 x 0.5)."""
    p = []
    part(p, rbox("basket", V(0, 0.2, 0), (1.0, 0.4, 0.5), e=0.25, seg=8, rings=4), lambda c: "wicker" if c.y > 0.12 else "wicker_dk")
    part(p, rbox("rim", V(0, 0.38, 0), (1.0, 0.05, 0.5), e=0.6, seg=8, rings=2), "wicker_dk")
    for k, (x, sw) in enumerate(((-0.28, "yarn_r"), (0.02, "yarn_b"), (0.3, "yarn_y"))):
        part(p, sph(f"yarn{k}", V(x, 0.44 + (k % 2) * 0.03, (k - 1) * 0.06), 0.15, seg=7, rings=4), sw)
    part(p, cyl("needle1", V(-0.12, 0.42, -0.1), V(0.1, 0.62, 0.05), 0.01, sides=4), "steel")
    part(p, cyl("needle2", V(-0.06, 0.42, 0.08), V(0.14, 0.6, -0.06), 0.01, sides=4), "steel")
    return finish(p, "knitting_basket", root)


def door_post(root):
    p = []
    part(p, box("post", V(0, 1.5, 0), (0.24, 3.0, 0.34)), "white")
    part(p, box("plinth", V(0, 0.12, 0), (0.3, 0.24, 0.4)), "wood_lt")
    part(p, box("cap", V(0, 2.9, 0), (0.3, 0.2, 0.4)), "wood_lt")
    return finish(p, "door_post", root)


def door_lintel(root):
    p = []
    part(p, box("beam", V(0, 0.2, 0), (1.0, 0.36, 0.34)), "white")
    part(p, box("trim", V(0, 0.02, 0), (1.0, 0.04, 0.4)), "wood_lt")
    part(p, box("trim2", V(0, 0.38, 0), (1.0, 0.04, 0.4)), "wood_lt")
    return finish(p, "door_lintel", root)


def coat_rack(root):
    p = []
    part(p, rbox("board", V(0, 1.62, 0.03), (1.2, 0.16, 0.05), e=0.3, seg=6, rings=3), "wood")
    for k in range(4):
        x = -0.42 + k * 0.28
        part(p, tube(f"hook{k}", [V(x, 1.6, 0.05), V(x, 1.6, 0.13), V(x, 1.66, 0.15)], [0.015] * 3, sides=4), "brass")
    part(p, rbox("coat1", V(-0.42, 1.0, 0.16), (0.42, 1.12, 0.22), e=0.5, seg=8, rings=5), "red")
    part(p, rbox("coat2", V(0.14, 1.12, 0.15), (0.38, 0.92, 0.2), e=0.5, seg=8, rings=5), "blue")
    part(p, tube("scarf", [V(0.42, 1.62, 0.12), V(0.44, 1.3, 0.14), V(0.4, 1.0, 0.15)], [0.05, 0.05, 0.04], sides=5), "yarn_y")
    part(p, rbox("hat", V(-0.14, 1.73, 0.15), (0.3, 0.14, 0.26), e=0.5, seg=8, rings=4), "purple")
    return finish(p, "coat_rack", root)


def shoe_rack(root):
    p = []
    part(p, box("top", V(0, 0.46, 0), (1.0, 0.04, 0.35)), "wood")
    part(p, box("mid", V(0, 0.2, 0), (0.96, 0.03, 0.33)), "wood")
    for x in (-0.48, 0.48):
        part(p, box(f"end{x}", V(x, 0.24, 0), (0.04, 0.48, 0.35)), "wood_dk")
    for k, (x, sw) in enumerate(((-0.3, "fabric_rose"), (-0.15, "fabric_rose"), (0.12, "dark"), (0.28, "dark"))):
        part(p, rbox(f"shoe{k}", V(x, 0.27 if k < 2 else 0.04, 0.02), (0.11, 0.08, 0.28), e=0.5, seg=6, rings=3), sw)
    part(p, rbox("slipper1", V(-0.2, 0.52, 0.0), (0.12, 0.08, 0.27), e=0.5, seg=6, rings=3), "pink")
    part(p, rbox("slipper2", V(-0.05, 0.52, 0.02), (0.12, 0.08, 0.27), e=0.5, seg=6, rings=3), "pink")
    return finish(p, "shoe_rack", root)


def umbrella_stand(root):
    p = []
    part(p, cyl("stand", V(0, 0, 0), V(0, 0.5, 0), 0.15, 0.17, sides=10, caps=False), "brass")
    part(p, cyl("bottom", V(0, 0, 0), V(0, 0.02, 0), 0.15, sides=10), "brass")
    part(p, cyl("u1", V(-0.05, 0.05, 0), V(-0.07, 0.8, 0.02), 0.05, 0.02, sides=6), "blue")
    part(p, tube("u1h", [V(-0.07, 0.8, 0.02), V(-0.07, 0.88, 0.02), V(-0.02, 0.88, 0.02)], [0.015] * 3, sides=4, caps=False), "wood_dk")
    part(p, cyl("u2", V(0.05, 0.05, -0.03), V(0.07, 0.74, -0.04), 0.05, 0.02, sides=6), "yarn_y")
    return finish(p, "umbrella_stand", root)


def build(root):
    for fn in (sofa_seat, sofa_arm, armchair, coffee_table, side_table, bookcase, bookcase_tall, wall_clock, potted_plant,
               floor_lamp, window, kitchen_cabinet, kitchen_sink, kitchen_stove, fridge, wall_cabinet, counter_clutter,
               bar_stool, dining_table, dining_chair, knitting_basket, door_post, door_lintel, coat_rack, shoe_rack, umbrella_stand):
        fn(root)


def build_signs(root):
    for pid in ("picture_cat", "picture_sunset", "picture_fruit", "picture_portrait", "picture_bingo"):
        picture(root, pid, pid)
