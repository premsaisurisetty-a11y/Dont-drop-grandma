"""Street kit (env_street): road markings, kerbs, signals, lights, signs, roadworks, underpass portal."""
import math

from mathutils import Vector

import ddg_shapes as sh
from env_common import lathe, V, G, box, rbox, sph, cyl, tube, quad, part, finish, stripes_x

UP = Vector((0, 0, 1))



def road_dash(root):
    p = []
    part(p, box("dash", V(0, 0.005, 0), (1.0, 0.01, 0.12)), "road_white")
    return finish(p, "road_dash", root)


def crossing_stripe(root):
    p = []
    part(p, box("stripe", V(0, 0.005, 0), (0.34, 0.01, 1.0)), "road_white")
    return finish(p, "crossing_stripe", root)


def kerb(root):
    p = []
    part(p, rbox("kerb", V(0, 0.075, 0), (1.96, 0.15, 0.3), e=0.2, seg=8, rings=4), "kerb")
    part(p, box("joint", V(0.99, 0.07, 0), (0.02, 0.14, 0.28)), "concrete_dk")
    return finish(p, "kerb", root)


def footpath_slab(root):
    p = []
    for i in range(2):
        for j in range(2):
            part(p, box(f"tile{i}{j}", V(-0.5 + i, 0.025, -0.375 + j * 0.75), (0.97, 0.05, 0.72)), "paving" if (i + j) % 2 else "concrete")
    return finish(p, "footpath_slab", root)


def traffic_signal(root):
    """Pole + head. The game adds the live bulb at (0, 1.66, 0.13) and drives its colour."""
    p = []
    part(p, cyl("pole", V(0, 0, 0), V(0, 1.46, 0), 0.075, 0.055, sides=8), "metal")
    part(p, rbox("head", V(0, 1.64, 0), (0.35, 0.4, 0.27), e=0.3, seg=8, rings=4), "dark")
    part(p, tube("hood", [V(-0.15, 1.82, 0.14), V(0, 1.86, 0.2), V(0.15, 1.82, 0.14)], [0.03, 0.04, 0.03], sides=5), "black")
    part(p, cyl("box", V(0, 1.0, 0.07), V(0, 1.18, 0.07), 0.07, sides=6), "yellow")  # the push button box
    part(p, cyl("button", V(0, 1.1, 0.13), V(0, 1.1, 0.16), 0.025, sides=6), "red")
    part(p, cyl("foot", V(0, 0, 0), V(0, 0.06, 0), 0.14, 0.11, sides=8), "metal")
    return finish(p, "traffic_signal", root)


def streetlight(root):
    p = []
    part(p, cyl("base", V(-0.6, 0, 0), V(-0.6, 0.35, 0), 0.16, 0.11, sides=8), "metal")
    part(p, cyl("pole", V(-0.6, 0.35, 0), V(-0.6, 4.0, 0), 0.07, 0.05, sides=8), "metal")
    part(p, tube("arm", [V(-0.6, 3.95, 0), V(-0.5, 4.25, 0), V(-0.1, 4.32, 0), V(0.55, 4.28, 0)], [0.05, 0.045, 0.04, 0.04], sides=6), "metal")
    part(p, rbox("head", V(0.6, 4.23, 0), (0.42, 0.14, 0.3), e=0.4, seg=8, rings=4), "dark")
    part(p, box("lens", V(0.6, 4.155, 0), (0.34, 0.02, 0.22)), "glow_bulb", "l")
    return finish(p, "streetlight", root)


def _sign(root, pid, rect, w, h, y_mid, posts=1, height=2.3):
    p = []
    xs = (0.0,) if posts == 1 else (-w * 0.32, w * 0.32)
    for x in xs:
        part(p, cyl(f"post{x}", V(x, 0, -0.03), V(x, height - 0.02, -0.03), 0.035, sides=6), "grey")
    part(p, box("plate", V(0, y_mid, 0), (w, h, 0.04)), "white")
    part(p, quad("face", V(0, y_mid, 0.021), w - 0.02, h - 0.02, rect), None, "s")
    if posts == 1:
        part(p, sph("cap", V(0, height - 0.02, -0.03), 0.045, seg=6, rings=3), "grey")
    return finish(p, pid, root)


def bollard(root):
    p = []
    part(p, lathe("body", V(0, 0, 0), [(0, 0.11), (0.75, 0.1), (0.85, 0.08), (0.9, 0.0)], sides=10), "dark")
    part(p, cyl("band", V(0, 0.62, 0), V(0, 0.7, 0), 0.105, sides=10, caps=False), "road_white")
    part(p, cyl("band2", V(0, 0.5, 0), V(0, 0.54, 0), 0.105, sides=10, caps=False), "yellow")
    return finish(p, "bollard", root)


def traffic_barrier(root):
    p = []
    for x in (-0.95, 0.95):
        part(p, cyl(f"post{x}", V(x, 0, 0), V(x, 0.78, 0), 0.04, sides=6), "metal")
        part(p, box(f"foot{x}", V(x, 0.02, 0), (0.12, 0.04, 0.24)), "metal")
    for y in (0.4, 0.68):
        part(p, rbox(f"rail{y}", V(0, y, 0), (2.0, 0.14, 0.06), e=0.3, seg=8, rings=3), "grey_lt")
    stripes_x(p, "refl", -0.8, 0.8, 8, 0.64, 0.72, 0.03, 0.04, ["red", "road_white"])
    return finish(p, "traffic_barrier", root)


def cone(root):
    p = []
    part(p, box("base", V(0, 0.025, 0), (0.4, 0.05, 0.4)), "orange")
    part(p, lathe("cone_body", V(0, 0.05, 0), [(0, 0.15), (0.3, 0.09), (0.55, 0.025)], sides=10),
         lambda c: "road_white" if 0.28 < c.y < 0.42 else "orange")
    return finish(p, "cone", root)


def barricade(root):
    p = []
    for s in (-1, 1):
        for z in (-0.12, 0.12):
            part(p, cyl(f"leg{s}{z}", V(s * 0.65, 0, z), V(s * 0.62, 1.0, 0), 0.03, sides=5), "grey")
    stripes_x(p, "boardA", -0.75, 0.75, 6, 0.72, 0.95, -0.02, 0.02, ["orange", "road_white"])
    stripes_x(p, "boardB", -0.75, 0.75, 6, 0.38, 0.6, -0.02, 0.02, ["road_white", "orange"])
    part(p, sph("lamp", V(0.62, 0.99, 0), 0.05, seg=6, rings=4), "yellow", "l")
    return finish(p, "barricade", root)


def underpass_portal(root):
    """Fits the underpass colliders: roof 8.4 x 0.6 x 3.2 at y 2.7-3.3, side wall 0.4 thick at x -4.15."""
    p = []
    part(p, rbox("roof", V(0, 3.0, 0), (8.4, 0.6, 3.2), e=0.12, seg=8, rings=4), "concrete")
    for s in (-1, 1):
        part(p, box(f"wall{s}", V(s * 4.15, 1.35, 0), (0.4, 2.7, 3.2)), lambda c: "concrete_dk" if c.y < 0.5 else "concrete")
        # yellow/black hazard band on both faces (the old stripe box sat at y 2.62)
        stripes_x(p, f"band{s}", -4.2, 4.2, 14, 2.54, 2.7, s * 1.6 - 0.02, s * 1.6 + 0.02, ["yellow", "black"])
    for z in (-1.0, 0.0, 1.0):
        part(p, box(f"light{z}", V(0, 2.69, z), (6.0, 0.03, 0.12)), "glow_white", "l")
    part(p, box("cap", V(0, 3.32, 0), (8.4, 0.04, 3.0)), "grass_cap" if False else "leaf")
    return finish(p, "underpass_portal", root)


def street_bin(root):
    p = []
    part(p, lathe("bin", V(0, 0, 0), [(0, 0.2), (0.75, 0.24), (0.8, 0.25)], sides=10), "green")
    part(p, lathe("lid", V(0, 0.78, 0), [(0, 0.26), (0.06, 0.24), (0.12, 0.05)], sides=10), "dark")
    part(p, box("plate", V(0, 0.5, 0.235), (0.18, 0.12, 0.02)), "yellow")
    return finish(p, "street_bin", root)


def hydrant(root):
    p = []
    part(p, lathe("body", V(0, 0, 0), [(0, 0.13), (0.06, 0.1), (0.5, 0.1), (0.56, 0.12), (0.62, 0.09), (0.7, 0.03)], sides=10), "red")
    for s in (-1, 1):
        part(p, cyl(f"nozzle{s}", V(0, 0.38, 0), V(s * 0.16, 0.38, 0), 0.05, sides=6), "red")
        part(p, cyl(f"cap{s}", V(s * 0.15, 0.38, 0), V(s * 0.175, 0.38, 0), 0.045, sides=6), "brass")
    return finish(p, "hydrant", root)


def build(root):
    for fn in (road_dash, crossing_stripe, kerb, footpath_slab, traffic_signal, streetlight, bollard, traffic_barrier, cone,
               barricade, underpass_portal, street_bin, hydrant):
        fn(root)


def build_signs(root):
    _sign(root, "sign_grandma", "sign_grandma", 0.8, 0.4, 1.95)
    _sign(root, "sign_bingo", "sign_bingo", 1.2, 0.6, 1.95, posts=2)
    _sign(root, "sign_roadworks", "sign_roadworks", 1.1, 0.64, 1.35, height=1.67)
