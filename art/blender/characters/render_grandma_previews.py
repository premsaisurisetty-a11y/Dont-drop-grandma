"""
Preview renders for Grandma (review sheet). Run after build_grandma.py in the same Blender session:
  exec(open(r"<repo>/art/blender/characters/render_grandma_previews.py").read(), {"DDG_REPO": r"<repo>", "VIEWS": [...]})
Writes PNGs to art/blender/characters/previews/. A temporary chair stand-in, built from the game's
chair collider sizes (Simulation.buildChair), is added for the seated view and removed afterwards.
"""
import math
import os

import bpy
from mathutils import Vector

REPO = globals().get("DDG_REPO")
OUT = os.path.join(REPO, "art", "blender", "characters", "previews")
os.makedirs(OUT, exist_ok=True)
VIEWS = globals().get("VIEWS") or ["front", "side", "back", "three_quarter", "seated", "no_wig", "expressions"]
RES = globals().get("RES", 720)


def G(x, y, z):
    return Vector((x, -z, y))


scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = RES
scene.render.resolution_y = RES
scene.render.film_transparent = False
try:
    scene.eevee.taa_render_samples = 16
except Exception:
    pass
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.get("preview_world") or bpy.data.worlds.new("preview_world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.96, 0.86, 0.75, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
scene.world = world

temp = []


def add(obj):
    scene.collection.objects.link(obj)
    temp.append(obj)
    return obj


sun = add(bpy.data.objects.new("pv_sun", bpy.data.lights.new("pv_sun", "SUN")))
sun.data.energy = 3.2
sun.rotation_euler = (math.radians(50), 0, math.radians(35))
fill = add(bpy.data.objects.new("pv_fill", bpy.data.lights.new("pv_fill", "SUN")))
fill.data.energy = 1.0
fill.rotation_euler = (math.radians(60), 0, math.radians(-140))
cam = add(bpy.data.objects.new("pv_cam", bpy.data.cameras.new("pv_cam")))
cam.data.lens = 85
scene.camera = cam


def chair_standin():
    """Game chair colliders, placed so Grandma's pivot sits at chair-local (0, 0.10, 0.12)."""
    mat = bpy.data.materials.get("pv_wood") or bpy.data.materials.new("pv_wood")
    mat.diffuse_color = (0.45, 0.22, 0.08, 1)
    mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.45, 0.2, 0.07, 1)
    off = (0, -0.10, -0.12)  # chair origin relative to Grandma's pivot
    boxes = [((0.04, 0.04, 1.25), (s * 0.55, 0, 0)) for s in (-1, 1)]
    boxes += [((0.42, 0.06, 0.42), (0, 0.04, 0.10)), ((0.42, 0.40, 0.05), (0, 0.50, 0.50))]
    boxes += [((0.04, 0.19, 0.04), (sx * 0.36, -0.20, sz)) for sx in (-1, 1) for sz in (-0.26, 0.46)]
    for i, (h, c) in enumerate(boxes):
        bpy.ops.mesh.primitive_cube_add(size=2, location=G(c[0] + off[0], c[1] + off[1], c[2] + off[2]))
        o = bpy.context.active_object
        o.scale = (h[0], h[2], h[1])
        o.data.materials.append(mat)
        o.name = f"pv_chair_{i}"
        temp.append(o)


def look(target, direction, dist):
    d = Vector(direction).normalized()
    cam.location = Vector(target) + d * dist
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()


def set_shape(name, value):
    face = bpy.data.objects["face"]
    for kb in face.data.shape_keys.key_blocks[1:]:
        kb.value = value if kb.name == name else 0.0


def render(name):
    path = os.path.join(OUT, f"{name}.png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


BODY_C = G(0, 0.5, -0.1)
HEAD = G(0, 0.9, -0.05)
out = []
wig = bpy.data.objects["wig"]
bald = bpy.data.objects.get("bald_hair")  # only shown when the wig is off (same rule as the game)
slip = bpy.data.objects.get("slipper_held")
if slip:
    slip.hide_render = True
set_shape("", 0)
for v in VIEWS:
    wig.hide_render = False
    if bald:
        bald.hide_render = True
    if v == "front":
        look(BODY_C, G(0, 0.12, -1), 3.9)
    elif v == "side":
        look(BODY_C, G(1, 0.12, 0), 3.9)
    elif v == "back":
        look(BODY_C, G(0, 0.15, 1), 3.9)
    elif v == "three_quarter":
        look(BODY_C, G(0.75, 0.3, -1), 4.0)
    elif v == "seated":
        chair_standin()
        look(G(0, 0.35, -0.1), G(0.9, 0.55, -1), 4.4)
    elif v == "no_wig":
        wig.hide_render = True
        if bald:
            bald.hide_render = False
        look(HEAD + G(0, 0.02, 0), G(0.6, 0.25, -1), 1.6)
    elif v.startswith("expr_"):
        set_shape(v[5:], 1.0)
        look(HEAD, G(0.0, 0.05, -1), 1.35)
    elif v.startswith("clip_"):  # clip_<Action>_<frame>: pose check for the rig
        _, act_name, frame = v.split("_", 2) if v.count("_") == 2 else (None, "_".join(v.split("_")[1:-1]), v.split("_")[-1])
        rig = bpy.data.objects["grandma_rig"]
        rig.animation_data.action = bpy.data.actions[act_name]
        try:
            rig.animation_data.action_slot = bpy.data.actions[act_name].slots[0]
        except Exception:
            pass
        scene.frame_set(int(frame))
        look(BODY_C + G(0, 0.15, 0), G(0.55, 0.25, -1), 4.4)
    elif v == "gameplay":
        chair_standin()
        look(G(0, 0.3, 0), G(0, 0.55, 1), 7.5)  # behind-and-above like the game camera
    if v == "expressions":
        continue
    out.append(render(v))
    if v.startswith("clip_"):
        bpy.data.objects["grandma_rig"].animation_data.action = None
        for pb in bpy.data.objects["grandma_rig"].pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        scene.frame_set(1)
    if v == "seated" or v == "gameplay":
        for o in [t for t in temp if t.name.startswith("pv_chair")]:
            temp.remove(o)
            bpy.data.objects.remove(o, do_unlink=True)
set_shape("", 0)
wig.hide_render = False
for o in temp:
    bpy.data.objects.remove(o, do_unlink=True)
result = {"renders": out}
