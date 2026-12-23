"""
Review renders for the traffic vehicles. Run after build_vehicles.py in the same Blender session:
  exec(open(r"<repo>/art/blender/vehicles/render_vehicle_previews.py").read(), {"DDG_REPO": r"<repo>"})

Views (art/blender/vehicles/previews/<view>.png):
  <id>_front, <id>_rear, <id>_side, <id>_34, <id>_34rear   for car, lorry, bike
  lineup          all three together (3/4)
  colours         the paint palette on cars, lorries and bikes (linked duplicates: no new geometry)
  rider           motorbike + rider close-up
  scale           vehicles next to Grandma in her chair and the four carriers (appended from their .blend)
  collider        each vehicle with its collision box as a wireframe (how well it reads as the hitbox)
Temporary objects are removed afterwards.
"""
import math
import os

import bpy
from mathutils import Vector

REPO = globals().get("DDG_REPO")
OUT = os.path.join(REPO, "art", "blender", "vehicles", "previews")
os.makedirs(OUT, exist_ok=True)
VIEWS = globals().get("VIEWS") or ["each", "lineup", "colours", "rider", "scale", "collider"]
SCALE = globals().get("RES_SCALE", 1.0)
IDS = ["car", "lorry", "bike"]
BOX = {"car": (1.72, 0.63, 0.85), "lorry": (2.6, 1.15, 1.05), "bike": (0.95, 0.6, 0.35)}
PALETTE = [0xE2533F, 0x2FA39A, 0xF0B23A, 0x3F6FD8, 0x9B5DC8, 0xF08A6E, 0x4FB6E8, 0xF3EBDC]


def lin(h):
    return tuple(((c / 255) / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4) for c in ((h >> 16) & 255, (h >> 8) & 255, h & 255))


scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.view_settings.view_transform = "Standard"
try:
    scene.eevee.taa_render_samples = 16
except Exception:
    pass
world = bpy.data.worlds.get("preview_world") or bpy.data.worlds.new("preview_world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.86, 0.9, 0.95, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
scene.world = world
temp = []


def add(o):
    scene.collection.objects.link(o)
    temp.append(o)
    return o


sun = add(bpy.data.objects.new("pv_sun", bpy.data.lights.new("pv_sun", "SUN")))
sun.data.energy = 3.2
sun.rotation_euler = (math.radians(42), 0, math.radians(140))
fill = add(bpy.data.objects.new("pv_fill", bpy.data.lights.new("pv_fill", "SUN")))
fill.data.energy = 1.1
fill.rotation_euler = (math.radians(60), 0, math.radians(-40))
cam = add(bpy.data.objects.new("pv_cam", bpy.data.cameras.new("pv_cam")))
scene.camera = cam
road = bpy.data.materials.get("pv_road") or bpy.data.materials.new("pv_road")
road.use_nodes = True
road.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*lin(0x484E5C), 1)  # game asphalt
bpy.ops.mesh.primitive_plane_add(size=140, location=(0, 0, 0))
floor = bpy.context.active_object
floor.name = "pv_floor"
floor.data.materials.append(road)
temp.append(floor)

roots = {i: bpy.data.objects[i] for i in IDS}


def ground(vid):
    return BOX[vid][1]  # pivot is the box centre: lift so the wheels touch z = 0


def place(vid, x=0.0, y=0.0, yaw=0.0):
    r = roots[vid]
    r.location = (x, y, ground(vid))
    r.rotation_euler = (0, 0, math.radians(yaw))


def hide_all():
    for vid in IDS:
        roots[vid].location = (0, 0, -50)


def look(name, target, yaw, dist, pitch=14, lens=55, res=(1400, 900), ortho=None):
    if ortho:
        cam.data.type = "ORTHO"
        cam.data.ortho_scale = ortho
    else:
        cam.data.type = "PERSP"
        cam.data.lens = lens
    scene.render.resolution_x, scene.render.resolution_y = int(res[0] * SCALE), int(res[1] * SCALE)
    yr, pr = math.radians(yaw), math.radians(pitch)
    d = Vector((math.sin(yr) * math.cos(pr), -math.cos(yr) * math.cos(pr), math.sin(pr)))
    cam.location = Vector(target) + d * dist
    cam.rotation_euler = (math.radians(90) - pr, 0, yr)
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)


def colour(objs, hexv):
    for o in objs:
        o.color = (*lin(hexv), 1.0)


def meshes(root):
    return [o for o in root.children_recursive if o.type == "MESH"]


hide_all()
if "each" in VIEWS:
    for vid in IDS:
        hide_all()
        place(vid)
        hx, hy, hz = BOX[vid]
        tz = hy * (1.25 if vid == "bike" else 1.0)
        size = max(hx, hy * 1.4) * 2.6
        # the vehicle's nose is game +X = Blender +X
        look(f"{vid}_side", (0, 0, tz), 0, 20, pitch=4, ortho=size)
        look(f"{vid}_front", (0, 0, tz), 90, 20, pitch=6, ortho=size * 0.85)
        look(f"{vid}_rear", (0, 0, tz), -90, 20, pitch=6, ortho=size * 0.85)
        look(f"{vid}_34", (0, 0, tz), 125, 20, pitch=18, ortho=size * 1.05)
        look(f"{vid}_34rear", (0, 0, tz), -55, 20, pitch=18, ortho=size * 1.05)

if "lineup" in VIEWS:
    hide_all()
    place("lorry", -0.5, 2.6, 0)
    place("car", 0.0, -0.4, 0)
    place("bike", 0.4, -2.6, 0)
    look("lineup", (0, 0, 0.9), 128, 26, pitch=16, ortho=9.5, res=(1600, 1000))

if "colours" in VIEWS:
    hide_all()
    dups = []
    rows = {"bike": 4.6, "car": 0.0, "lorry": -4.8}  # camera sits on the +y side: small things in front
    for k, hexv in enumerate(PALETTE):
        for vid in IDS:
            src = roots[vid]
            # linked duplicates share mesh data: only the object colour (paint preview) differs
            new_root = src.copy()
            add(new_root)
            for child in src.children:
                c = child.copy()
                add(c)
                c.parent = new_root
                dups.append(c)
            new_root.location = (k * 5.8, rows[vid], ground(vid))
            colour([c for c in temp if c.parent == new_root], hexv)
            dups.append(new_root)
    look("colours", (20.3, 0, 1.0), 196, 60, pitch=30, ortho=30, res=(1800, 1000))
    for o in dups:  # remove now so they don't leak into later views
        if o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    temp[:] = [o for o in temp if o not in dups]

if "rider" in VIEWS:
    hide_all()
    place("bike")
    look("rider", (0.1, 0, 0.95), 120, 6, pitch=10, lens=70, res=(1200, 1000))

if "scale" in VIEWS:
    hide_all()
    appended = []

    def append_all(path):
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = list(src.objects)
        out = []
        for o in dst.objects:
            if o is None:
                continue
            scene.collection.objects.link(o)
            temp.append(o)
            out.append(o)
        return out

    chair = append_all(os.path.join(REPO, "art", "blender", "props", "chair.blend"))
    gm = append_all(os.path.join(REPO, "art", "blender", "characters", "grandma.blend"))
    carriers = append_all(os.path.join(REPO, "art", "blender", "characters", "carriers.blend"))
    chair_root = next(o for o in chair if o.parent is None and o.type == "EMPTY")
    gm_root = next(o for o in gm if o.parent is None and o.type == "EMPTY")
    chair_root.location = (0, 0, 0.92)  # carried: handles at hand height
    gm_root.parent = chair_root
    gm_root.location = (0, -0.12, 0.10)
    for o in carriers:
        if o.parent is None and o.type == "EMPTY":
            if o.name.startswith("carrier_anims"):
                for c in [o, *o.children_recursive]:
                    c.hide_render = True
                continue
            i = int(o.name.split("_")[1][0])
            hx, hz = [(-0.55, 1.15), (0.55, -1.15), (0.55, 1.15), (-0.55, -1.15)][i]
            sx, sz = hx, hz + math.copysign(0.42, hz)
            o.location = (sx, -sz, 0.77)
            o.rotation_euler = (0, 0, math.atan2(-(0 - sx), -(0 - sz)))
    # traffic lined up behind them on the road
    place("lorry", -5.6, 3.2, 0)
    place("car", 0.0, 3.2, 0)
    place("bike", 3.8, 3.2, 0)
    look("scale", (-0.6, 1.4, 0.9), 200, 30, pitch=12, ortho=13, res=(1800, 900))
    look("scale_34", (-0.6, 1.4, 0.9), 230, 30, pitch=22, ortho=13, res=(1800, 1000))
    gone = {id(o) for o in chair + gm + carriers}
    for o in chair + gm + carriers:  # keep the collider view clean
        try:
            bpy.data.objects.remove(o, do_unlink=True)
        except ReferenceError:
            pass
    temp[:] = [o for o in temp if id(o) not in gone]

if "collider" in VIEWS:
    hide_all()
    wire = bpy.data.materials.get("pv_wire") or bpy.data.materials.new("pv_wire")
    wire.use_nodes = True
    wire.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.1, 1.0, 0.3, 1)
    xs = {"lorry": -5.2, "car": 0.3, "bike": 4.4}
    for vid in IDS:
        place(vid, xs[vid], 0, 0)
        hx, hy, hz = BOX[vid]
        bpy.ops.mesh.primitive_cube_add(size=1, location=(xs[vid], 0, hy))
        c = bpy.context.active_object
        c.scale = (hx * 2, hz * 2, hy * 2)
        m = c.modifiers.new("w", "WIREFRAME")
        m.thickness = 0.03
        c.data.materials.append(wire)
        temp.append(c)
    look("collider", (-0.3, 0, 0.9), 150, 30, pitch=14, ortho=12.5, res=(1800, 900))

# clean up
for o in temp:
    try:
        bpy.data.objects.remove(o, do_unlink=True)
    except ReferenceError:
        pass
for vid in IDS:
    roots[vid].location = (0, 0, 0)
    roots[vid].rotation_euler = (0, 0, 0)
result = {"views": VIEWS, "out": OUT}
print("[DDG] vehicle previews:", result)
