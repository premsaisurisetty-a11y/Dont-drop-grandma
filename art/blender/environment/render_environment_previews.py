"""
Preview renders of the environment kits, laid out exactly as the game places them.

Needs art/blender/environment/environment.blend open (build_environment.py leaves it open) and
art/blender/environment/layout.json (npm run layout:env: the game's own placements + level boxes).

Views: kit sheets (every prop of every kit) and the areas: living room, kitchen + hallway,
residential street, park, market, Bingo Hall, Main Road with traffic, an Endless stretch.
Characters/vehicles are appended from their .blend files for scale. Temporary objects are removed
afterwards; the kit file itself is not modified.

Run in Blender:
    exec(open(r"<repo>/art/blender/environment/render_environment_previews.py").read(), {"DDG_REPO": r"<repo>"})
Output: art/blender/environment/previews/*.png
"""
import json
import math
import os

import bpy
from mathutils import Vector

REPO = globals().get("DDG_REPO")
OUT = os.path.join(REPO, "art", "blender", "environment", "previews")
os.makedirs(OUT, exist_ok=True)
VIEWS = globals().get("VIEWS") or ["kits", "living_room", "kitchen_hallway", "street", "park", "market", "bingo_hall", "main_road", "endless"]
SCALE = globals().get("RES_SCALE", 0.75)
LAYOUT = json.load(open(os.path.join(REPO, "art", "blender", "environment", "layout.json")))
KITS = ["env_house", "env_street", "env_town", "env_signs"]


def lin(h):
    return tuple(((c / 255) / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4) for c in ((h >> 16) & 255, (h >> 8) & 255, h & 255))


def G(x, y, z):
    return Vector((x, -z, y))


scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.view_settings.view_transform = "Standard"
try:
    scene.eevee.taa_render_samples = 16
except Exception:
    pass
world = bpy.data.worlds.get("env_preview_world") or bpy.data.worlds.new("env_preview_world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (*lin(0xBFE3F2), 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
scene.world = world
temp = []
props = {o.name: o for k in KITS for o in (bpy.data.objects[k].children if k in bpy.data.objects else [])}
for o in props.values():
    o.hide_render = True  # the kit sources stay hidden; only duplicates render


def add(o):
    if o.name not in scene.collection.objects:
        scene.collection.objects.link(o)
    temp.append(o)
    return o


sun = add(bpy.data.objects.new("pv_sun", bpy.data.lights.new("pv_sun", "SUN")))
sun.data.energy = 3.4
sun.data.angle = math.radians(8)
sun.rotation_euler = (math.radians(45), 0, math.radians(35))
fill = add(bpy.data.objects.new("pv_fill", bpy.data.lights.new("pv_fill", "SUN")))
fill.data.energy = 0.9
fill.data.use_shadow = False
fill.rotation_euler = (math.radians(65), 0, math.radians(-140))
cam = add(bpy.data.objects.new("pv_cam", bpy.data.cameras.new("pv_cam")))
cam.data.clip_end = 400
scene.camera = cam
MATS = {}


def mat(color):
    m = MATS.get(color)
    if not m:
        m = bpy.data.materials.new(f"pv_{color:06x}")
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*lin(color), 1)
        m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
        MATS[color] = m
    return m


def cube(name, pos, half, color, rot_x=0.0):
    bpy.ops.mesh.primitive_cube_add(size=2, location=G(*pos))
    o = bpy.context.active_object
    o.name = name
    o.scale = (half[0], half[2], half[1])
    o.rotation_euler = (-rot_x, 0, 0)
    o.data.materials.append(mat(color))
    o.hide_render = False
    return add(o)


def level(boxes, roads, z_lo, z_hi):
    for b in boxes:
        z = b["pos"][2]
        if z + b["half"][2] < z_lo or z - b["half"][2] > z_hi:
            continue
        if b["kind"] in ("grass",):
            # trim the huge ground boxes to the view
            zc = max(z_lo, z - b["half"][2]), min(z_hi, z + b["half"][2])
            cube(b["name"], (b["pos"][0], b["pos"][1], (zc[0] + zc[1]) / 2), (b["half"][0], b["half"][1], (zc[1] - zc[0]) / 2), b["color"])
            continue
        cube(b["name"], b["pos"], b["half"], 0xFFFFFF if b["kind"] == "puddle" else b["color"], b.get("rotX", 0))
    for rz in roads:
        if z_lo - 4 < rz < z_hi + 4:
            cube(f"road{rz}", (0, 0.012, rz), (24, 0.012, 3.25), 0x484E5C)


def scatter(placements, z_lo, z_hi):
    n = 0
    for p in placements:
        if not (z_lo - 3 < p["z"] < z_hi + 3):
            continue
        src = props.get(p["prop"])
        if not src:
            continue
        o = src.copy()  # linked duplicate: shares the mesh
        o.parent = None
        o.location = G(p["x"], p["y"], p["z"])
        o.rotation_euler = (0, 0, p["rotY"])
        o.scale = (p["sx"], p["sz"], p["sy"])
        o.color = (*lin(p["tint"]), 1.0)
        o.hide_render = False
        add(o)
        n += 1
    return n


def append(path, filt=None):
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = [n for n in src.objects if not filt or filt(n)]
    out = []
    for o in dst.objects:
        if o is None:
            continue
        add(o)
        out.append(o)
    return out


def team(x, z, yaw=0.0):
    """Grandma on her chair with two carriers (for scale)."""
    chair = append(os.path.join(REPO, "art", "blender", "props", "chair.blend"))
    gm = append(os.path.join(REPO, "art", "blender", "characters", "grandma.blend"))
    carriers = append(os.path.join(REPO, "art", "blender", "characters", "carriers.blend"))
    chair_root = next(o for o in chair if o.parent is None and o.type == "EMPTY")
    gm_root = next(o for o in gm if o.parent is None and o.type == "EMPTY")
    chair_root.location = G(x, 0.92, z)
    chair_root.rotation_euler = (0, 0, yaw)
    gm_root.parent = chair_root
    gm_root.location = (0, 0.12, 0.10)
    k = 0
    for o in carriers:
        if o.parent is None and o.type == "EMPTY":
            if o.name.startswith("carrier_anims") or k >= 2:
                for c in [o, *o.children_recursive]:
                    c.hide_render = True
                continue
            sx = (-0.55, 0.55)[k]
            o.location = G(x + sx, 0.77, z + 1.57)
            o.rotation_euler = (0, 0, 0)
            k += 1


def traffic(items):
    """items: [(id, x, z, yaw, colour)] from vehicles.blend."""
    vroots = {}
    for o in append(os.path.join(REPO, "art", "blender", "vehicles", "vehicles.blend")):
        if o.parent is None and o.type == "EMPTY":
            vroots[o.name] = o
            o.location = (0, 0, -60)
    half_h = {"car": 0.63, "lorry": 1.15, "bike": 0.6}
    for vid, x, z, yaw, col in items:
        src = vroots.get(vid)
        if not src:
            continue
        root = src.copy()
        add(root)
        root.location = G(x, half_h[vid], z)
        root.rotation_euler = (0, 0, yaw)
        for c in src.children:
            d = c.copy()
            d.parent = root
            d.color = (*lin(col), 1)
            add(d)


def look(name, target, yaw, dist, pitch=22, lens=40, res=(1600, 900)):
    cam.data.type = "PERSP"
    cam.data.lens = lens
    scene.render.resolution_x, scene.render.resolution_y = int(res[0] * SCALE), int(res[1] * SCALE)
    t = G(*target)
    yr, pr = math.radians(yaw), math.radians(pitch)
    d = Vector((math.sin(yr) * math.cos(pr), -math.cos(yr) * math.cos(pr), math.sin(pr)))
    cam.location = t + d * dist
    cam.rotation_euler = (math.radians(90) - pr, 0, yr)
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)


def _name(o):
    try:
        return o.name
    except ReferenceError:
        return None


def clear():
    keep = []
    for o in list(temp):
        n = _name(o)
        if n is None:
            continue
        if n.startswith("pv_"):
            keep.append(o)
            continue
        bpy.data.objects.remove(o, do_unlink=True)
    temp[:] = keep


S = LAYOUT["story"]
done = []
# ── every prop of every kit, in a grid ──
if "kits" in VIEWS:
    for kit in KITS:
        kids = sorted(bpy.data.objects[kit].children, key=lambda o: o.name)
        cols = 6 if kit != "env_town" else 6
        cell = {"env_house": 2.6, "env_street": 2.6, "env_town": 8.5, "env_signs": 4.0}[kit]
        rows = math.ceil(len(kids) / cols)
        for i, src in enumerate(kids):
            if src.name in ("bingo_hall", "bingo_signage"):
                continue
            o = src.copy()
            o.parent = None
            cx, cz = (i % cols - (cols - 1) / 2) * cell, -(i // cols) * cell
            o.location = G(cx, 0, cz)
            o.rotation_euler = (0, 0, 0.35)
            o.color = (*lin([0xF6D6A8, 0x6BBF9A, 0xE2533F, 0x5FA65A, 0x3F6FD8, 0xC9657F][i % 6]), 1)
            o.hide_render = False
            add(o)
        cube("floor", (0, -0.05, -(rows - 1) * cell / 2), ((cols + 1) * cell / 2, 0.05, (rows + 1) * cell / 2), 0xE8DCC8)
        look(f"kit_{kit}", (0, 0.5, -(rows - 1) * cell / 2), 25, cell * rows * 1.25 + 6, pitch=38, lens=40, res=(1600, 1100))
        clear()
        done.append(f"kit_{kit}")
    # the Bingo Hall on its own
    for n in ("bingo_hall", "bingo_signage"):
        o = props[n].copy()
        o.parent = None
        o.location = (0, 0, 0)
        o.hide_render = False
        add(o)
    cube("floor", (0, -0.05, 4), (16, 0.05, 12), 0xD9B69A)
    look("kit_bingo_hall", (0, 4, 0), 18, 34, pitch=14, lens=40)
    clear()
    done.append("kit_bingo_hall")

# (z range, look-at target, camera yaw (0 = from the start side, looking down the course), distance, pitch, team)
AREAS = {
    "living_room": ((-30, 6), (0, 1.2, -7), 20, 15, 40, True),
    "kitchen_hallway": ((-75, -24), (0, 1.0, -44), 12, 26, 35, False),
    "street": ((-115, -74), (0, 1.0, -98), 28, 26, 26, False),
    "park": ((-160, -104), (-6, 1.0, -132), 50, 28, 28, False),
    "market": ((-215, -160), (0, 1.5, -186), 14, 30, 24, False),
    "bingo_hall": ((-232, -195), (0, 3.5, -224), 8, 26, 12, False),
}
for name, ((z_lo, z_hi), target, yaw, dist, pitch, with_team) in AREAS.items():
    if name not in VIEWS:
        continue
    level(S["boxes"], S["roads"], z_lo, z_hi)
    scatter(S["placements"], z_lo, z_hi)
    if with_team:
        team(0, -1.0)
    if name == "street":
        traffic([("car", -6, -102 + 1.58, 0, 0xE2533F), ("car", 8, -102 - 1.58, math.pi, 0x2FA39A)])
        team(0, -94)
    look(f"area_{name}", target, yaw, dist, pitch=pitch)
    clear()
    done.append(f"area_{name}")

chunks = LAYOUT["endless"]["chunks"]
if "main_road" in VIEWS:
    c = next((c for c in chunks if c["mainRoads"]), None)
    if c:
        level(c["boxes"], c["roads"], c["z1"], c["z0"])
        scatter(c["placements"], c["z1"], c["z0"])
        zt = c["mainRoads"][0][0]
        traffic([("lorry", 6.6, zt - 7, math.pi / 2, 0x3F6FD8), ("car", 2.6, zt - 12, -math.pi / 2, 0xF0B23A), ("bike", 6.6, zt - 14, math.pi / 2, 0xE2533F)])
        team(-1.5, zt - 3.5)
        look("area_main_road", (2.0, 1.0, zt - 9), 35, 24, pitch=30)
        clear()
        done.append("area_main_road")
if "endless" in VIEWS:
    a, b = chunks[2], chunks[5]
    for c in chunks[2:6]:
        level(c["boxes"], c["roads"], c["z1"], c["z0"])
        scatter(c["placements"], c["z1"], c["z0"])
    team(0, a["z0"] - 3)
    look("area_endless", (0, 1.0, a["z0"] - 18), 15, 30, pitch=24)
    clear()
    done.append("area_endless")

for o in list(temp):
    try:
        bpy.data.objects.remove(o, do_unlink=True)
    except ReferenceError:
        pass
for o in props.values():
    o.hide_render = False
result = {"rendered": done, "out": OUT}
print("[DDG] environment previews:", result)
