"""
Builds obstacles.blend (all three obstacle kits side by side, shared materials) and renders the review pictures:
  exec(open(r"<repo>/art/blender/obstacles/render_obstacle_previews.py").read(), {"DDG_REPO": r"<repo>"})
Options in the same dict: VIEWS (list), ENGINE ("BLENDER_EEVEE" or "CYCLES"), RES_SCALE.

  previews/kit_hammer|kit_conveyor|kit_water_cannon.png   every module of the file
  previews/hammer_1_single … water_4_bursts.png           all thirteen gameplay variations, with the team for scale
"""
import importlib
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

REPO = globals().get("DDG_REPO") or os.getcwd()
for p in ("scripts", "obstacles"):
    sys.path.insert(0, os.path.join(REPO, "art", "blender", p))
import obstacle_common as oc

importlib.reload(oc)
OUT = os.path.join(REPO, "art", "blender", "obstacles", "previews")
os.makedirs(OUT, exist_ok=True)
SCALE = globals().get("RES_SCALE", 1.0)
ENGINE = globals().get("ENGINE", "BLENDER_EEVEE")
VIEWS = globals().get("VIEWS")
G = oc.G


def module(name):
    ns = {"DDG_LIB": True, "__name__": name}
    path = os.path.join(REPO, "art", "blender", "obstacles", f"build_{name}.py")
    code = open(path, encoding="utf-8").read().replace('REPO = globals().get("DDG_REPO")', f"REPO = {REPO!r}")
    exec(compile(code, path, "exec"), ns)
    return ns


kit = oc.begin(REPO, "obstacles")
roots = {n: module(n)["build"](kit, oc.ddg) for n in ("hammer", "conveyor", "water_cannon")}
for i, r in enumerate(roots.values()):
    r.location = (i * 12, 0, 0)
oc.ddg.save_blend(os.path.join(REPO, "art", "blender", "obstacles", "obstacles.blend"))

scene = bpy.context.scene
scene.render.engine = ENGINE
if ENGINE == "CYCLES":
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.get("preview_world") or bpy.data.worlds.new("preview_world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.86, 0.9, 0.95, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.85
scene.world = world
nodes = {o.name: o for r in roots.values() for o in r.children}
for r in roots.values():
    for o in r.children:
        o.hide_render = True
used = []


def lin(h):
    return tuple(oc.ddg.srgb_to_linear(((h >> s) & 255) / 255) for s in (16, 8, 0))


def flat(name, hexv, rough=0.9, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*lin(hexv), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Alpha"].default_value = alpha
    return m


def link(o, keep=False):
    scene.collection.objects.link(o)
    if not keep:
        used.append(o)
    return o


for n, e, rot in (("pv_sun", 3.0, (42, 0, 40)), ("pv_fill", 0.9, (60, 0, -120))):
    s = link(bpy.data.objects.new(n, bpy.data.lights.new(n, "SUN")), True)
    s.data.energy = e
    s.rotation_euler = tuple(math.radians(a) for a in rot)
cam = link(bpy.data.objects.new("pv_cam", bpy.data.cameras.new("pv_cam")), True)
scene.camera = cam


def plane(x0, x1, z0, z1, y, mat):
    me = bpy.data.meshes.new("pv_plane")
    me.from_pydata([G(x0, y, z0), G(x1, y, z0), G(x1, y, z1), G(x0, y, z1)], [], [(0, 1, 2, 3)])
    me.materials.append(mat)
    return link(bpy.data.objects.new("pv_plane", me))


def put(name, x=0, y=0, z=0, m=None, scale=(1, 1, 1)):
    """A linked copy of a node at a game position; m = extra rotation in Blender axes."""
    o = nodes[name].copy()
    o.parent = None
    o.hide_render = False
    link(o)
    o.matrix_world = Matrix.Translation(G(x, y, z)) @ (m or Matrix()) @ Matrix.Diagonal((scale[0], scale[2], scale[1], 1))
    return o


ry = lambda a: Matrix.Rotation(a, 4, "Z")  # about game +Y
rz = lambda a: Matrix.Rotation(a, 4, Vector((0, -1, 0)))  # about game +Z
rx = lambda a: Matrix.Rotation(a, 4, "X")


def clear():
    for o in used:
        bpy.data.objects.remove(o, do_unlink=True)
    used.clear()


def look(name, target, yaw, pitch, dist, lens=42, res=(1400, 860)):
    if VIEWS and name not in VIEWS:
        return
    cam.data.lens = lens
    scene.render.resolution_x, scene.render.resolution_y = int(res[0] * SCALE), int(res[1] * SCALE)
    y, p = math.radians(yaw), math.radians(pitch)
    cam.location = G(*target) + G(math.sin(y) * math.cos(p) * dist, math.sin(p) * dist, math.cos(y) * math.cos(p) * dist)
    cam.rotation_euler = (math.radians(90) - p, 0, y)
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)


# ── the team, for scale ──
TEAM = []


def load_team():
    def grab(*path):
        with bpy.data.libraries.load(os.path.join(REPO, "art", "blender", *path), link=False) as (src, dst):
            dst.objects = list(src.objects)
        out = [o for o in dst.objects if o]
        for o in out:
            scene.collection.objects.link(o)
        return out

    rootof = lambda objs: next(o for o in objs if o.parent is None and o.type == "EMPTY")
    chair, gm, people = grab("props", "chair.blend"), grab("characters", "grandma.blend"), grab("characters", "carriers.blend")
    pivot = bpy.data.objects.new("pv_team", None)
    scene.collection.objects.link(pivot)
    c = rootof(chair)
    c.parent, c.location = pivot, G(0, 0.92, 0)
    g = rootof(gm)
    g.parent, g.location = c, G(0, 0.1, 0.12)
    for o in people:
        if o.parent is None and o.type == "EMPTY":
            if o.name.startswith("carrier_anims"):
                for k in [o, *o.children_recursive]:
                    k.hide_render = True
                continue
            hx, hz = [(-0.55, 1.15), (0.55, -1.15), (0.55, 1.15), (-0.55, -1.15)][int(o.name.split("_")[1][0])]
            o.parent = pivot
            sz = hz + math.copysign(0.42, hz)
            o.location = G(hx, 0.77, sz)
            o.rotation_euler = (0, 0, math.atan2(hx, sz))
    for name in ("bald_hair", "slipper_held"):
        for o in gm:
            if o.name.startswith(name):
                o.hide_render = True
    TEAM.append(pivot)


def team(x, z):
    TEAM[0].location = G(x, 0, z)


def ground():
    plane(-14, 14, 14, -16, -0.01, flat("pv_grass", 0x86B46F))
    plane(-4.5, 4.5, 14, -16, 0.0, flat("pv_path", 0xE4BD90))


def barrier(z, side, a, b=9.0):
    n = max(1, round((b - a) / 1.2))
    w = (b - a) / n
    for i in range(n):
        put("foam_barrier", side * (a + (i + 0.5) * w), 0, z, scale=(w / 1.2, 1, 1))


def spinner(x, z, angles, open_side):
    put("hammer_base", x, 0, z)
    ring(x, z)
    put("hammer_turret", x, 1, z, ry(angles[0]))
    for a in angles:
        put("hammer_arm", x, 1, z, ry(a))
    barrier(z, open_side, 1.8)


def ring(x, z, r=3.93):
    n = 48
    red, cream = flat("pv_ring", 0xF2644F), flat("pv_ring2", 0xFFF3DC)
    for k in range(n):
        a0, a1 = math.tau * k / n, math.tau * (k + 1) / n
        me = bpy.data.meshes.new("pv_ring")
        me.from_pydata([G(x + math.cos(a) * q, 0.012, z + math.sin(a) * q) for a, q in ((a0, r - 0.2), (a1, r - 0.2), (a1, r), (a0, r))], [], [(0, 1, 2, 3)])
        me.materials.append(red if k % 2 else cream)
        link(bpy.data.objects.new("pv_ring", me))


def belt(x0, x1, z0, z1, way):
    """way: direction in game axes the arrows point to."""
    me = bpy.data.meshes.new("pv_belt")
    pts = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    me.from_pydata([G(x, 0.035, z) for x, z in pts], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name="UVMap")
    for i, (x, z) in enumerate(pts):
        along = x * way[0] + z * way[1]
        across = x * -way[1] + z * way[0]
        uv.data[i].uv = (across / 1.6, along / 1.1)
    me.materials.append(kit.mats["b"])
    link(bpy.data.objects.new("pv_belt", me))


def belt_frame(z0, z1, x=3.2):
    n = 6
    w = (z0 - z1 + 0.5) / n
    for s in (-1, 1):
        for i in range(n):
            put("belt_rail", s * (x + 0.15), 0, z0 + 0.25 - (i + 0.5) * w, ry(math.pi if s > 0 else 0), (1, 1, w / 1.1))
        barrier(z0 - 0.1, s, x + 0.3)
    for z in (z0, z1):
        for s in (-1, 1):
            put("belt_roller", s * 1.6, 0.0, z)


def sign(x, z, way):
    put("belt_sign", x, 0, z)
    put("belt_arrow", x, 1.62, z, rz(math.atan2(-way[1], way[0])))  # on = up, back = down
    put("belt_lamp", x, 0, z)


def hydrant(x, z, aim=0.0, jet=True, lamp=True, needle=-1.9):
    m = ry(0 if x < 0 else math.pi)
    put("hydrant_body", x, 0, z, m)
    put("hydrant_nozzle", x, 1.05, z, m @ ry(aim))
    v = m @ Vector(G(-0.42, 0.42, 0)).to_4d()
    put("hydrant_valve", x + v.x, 0.42, z - v.y, m)
    n = m @ Vector(G(-0.24, 1.1, 0.357)).to_4d()
    put("hydrant_needle", x + n.x, 1.1, z - n.y, m @ rz(needle))
    put("hydrant_lamp", x, 0, z, m)
    if jet:
        d = (m @ ry(aim)) @ Vector((1, 0, 0, 0))
        put("water_jet", x + d.x * 0.55, 1.05, z - d.y * 0.55, m @ ry(aim), (8.0, 1, 1))
        put("water_splash", x + d.x * 8.5, 1.05, z - d.y * 8.5, m @ ry(aim), (1.3, 1.3, 1.3))


# ── the kits ──
load_team()
TEAM[0].location = (0, 0, -60)
plane(-30, 30, 30, -30, -0.01, flat("pv_floor", 0xD8DEE8))
for i, (n, x) in enumerate((("hammer_base", -3.6), ("hammer_turret", -3.6), ("foam_barrier", -1.7))):
    put(n, x, 1 if n == "hammer_turret" else 0, 1.6)
put("hammer_arm", -0.4, 0.55, 1.9)
put("hammer_gantry", 0, 0, -3)
put("hammer_arm", 0, 4.4, -3, rz(-math.pi / 2 + 0.5) @ rx(math.pi / 2))
look("kit_hammer", (0, 1.7, 0), 18, 16, 14.5)
clear()
plane(-30, 30, 30, -30, -0.01, flat("pv_floor", 0xD8DEE8))
belt(-3.2, 0, 1.5, -1.8, (0, -1))
put("belt_roller", -1.6, 0, 1.5)
for i in range(3):
    put("belt_rail", 1.0, 0, 0.9 - i * 1.1)
sign(2.6, 0, (1, 0))
look("kit_conveyor", (0, 0.8, 0), 24, 22, 10)
clear()
plane(-30, 30, 30, -30, -0.01, flat("pv_floor", 0xD8DEE8))
hydrant(-2.4, 0, 0, jet=False)
put("water_jet", -0.6, 1.05, 0, None, (2.6, 1, 1))
put("water_splash", 2.7, 1.05, 0)
look("kit_water_cannon", (0, 0.75, 0), 20, 12, 7)
clear()

# ── the variations ──
S = 3.6
ground(); team(-0.45, 4.6); spinner(S, 0, [2.5], -1); look("hammer_1_single", (1.0, 0.9, 1.4), 24, 24, 15); clear()
ground(); team(-0.45, 4.6); spinner(S, 0, [2.35, 2.35 + math.pi], -1); look("hammer_2_double", (1.4, 0.9, 1.2), 24, 26, 16); clear()
ground(); team(0, 7.6); spinner(S, 3, [3.6], -1); spinner(-S, -4, [-1.0], 1); look("hammer_3_pair", (0, 0.8, 1.2), 22, 30, 21); clear()
ground(); team(0, 4.2)
put("hammer_gantry", 0, 0, 0)
put("hammer_arm", 0, 4.4, 0, rz(-math.pi / 2 + 0.85) @ rx(math.pi / 2))
barrier(0, -1, 4.05); barrier(0, 1, 4.05)
look("hammer_4_pendulum", (0, 1.7, 1.2), 24, 16, 16); clear()

for name, belts in (
    ("belt_1_backward", [(-3.2, 3.2, (0, 1))]), ("belt_2_forward", [(-3.2, 3.2, (0, -1))]), ("belt_3_sideways", [(-3.2, 3.2, (1, 0))]),
    ("belt_4_opposite", [(-3.2, 0, (0, 1)), (0, 3.2, (0, -1))]), ("belt_5_reversing", [(-3.2, 3.2, (0, 1))]),
):
    ground(); team(1.6 if name == "belt_4_opposite" else 0, 2.2)
    belt_frame(3.3, -3.3)
    for x0, x1, way in belts:
        belt(x0, x1, 3.3, -3.3, way)
        sx = 3.75 if x0 + x1 >= 0 else -3.75
        sign(sx, 3.9, way)
        if len(belts) == 1:
            sign(-3.75, 3.9, way)
    look(name, (0, 0.6, 0.4), 24, 30, 15); clear()

ground(); team(0, 2.9); hydrant(-4.3, 0); barrier(0, -1, 4.75); barrier(0, 1, 4.75); look("water_1_single", (0, 0.8, 1), 20, 24, 14.5); clear()
ground(); team(0, 5.0); hydrant(-4.3, 2.2, jet=False, needle=0.6); hydrant(4.3, -2.4); barrier(2.2, -1, 4.75); barrier(-2.4, 1, 4.75); look("water_2_alternating", (0, 0.8, 1.2), 20, 28, 17); clear()
ground(); team(0, 4.4); hydrant(-4.3, 0, aim=0.32); barrier(0, -1, 4.75); barrier(0, 1, 4.75); look("water_3_sweeping", (0, 0.8, 1.0), 20, 28, 16); clear()
ground(); team(0, 5.4)
for i, (s, on) in enumerate(((-1, False), (1, True), (-1, False))):
    hydrant(s * 4.3, 2.7 - i * 2.7, jet=on, needle=-1.9 if on else 1.2)
    barrier(2.7 - i * 2.7, s, 4.75)
look("water_4_bursts", (0, 0.8, 1.2), 20, 30, 17.5); clear()
result = {"previews": sorted(os.listdir(OUT))}
