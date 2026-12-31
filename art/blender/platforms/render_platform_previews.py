"""
Review pictures of the three platform files: every part on its own, and the platforms put together as in the game.
  exec(open(r"<repo>/art/blender/platforms/render_platform_previews.py").read(), {"DDG_REPO": r"<repo>"})
Options in the same dict: VIEWS (list of names), ENGINE ("BLENDER_EEVEE" or "CYCLES"), RES_SCALE.
Reads the .blend files next to it; changes none of them. Unsaved work in the open file is copied to art/blender/_autosave first.
"""
import math
import os
import shutil
import sys
import tempfile

import bpy
from mathutils import Euler, Matrix, Vector

REPO = globals().get("DDG_REPO") or os.getcwd()
sys.path.insert(0, os.path.join(REPO, "art", "blender", "scripts"))
import ddg_pipeline as ddg

HERE = os.path.join(REPO, "art", "blender", "platforms")
SCALE = globals().get("RES_SCALE", 1.0)
ENGINE = globals().get("ENGINE", "BLENDER_EEVEE")
VIEWS = globals().get("VIEWS")


def G(x, y, z):
    return Vector((x, -z, y))


ddg.reset_scene(autosave_dir=os.path.join(REPO, "art", "blender", "_autosave"))
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
src = {}
for f in ("seesaw", "trampoline", "moving_bridge"):
    copy = shutil.copy(os.path.join(HERE, f"{f}.blend"), os.path.join(tempfile.mkdtemp(prefix="ddg-"), f"{f}.blend"))  # the file itself may be the open one
    with bpy.data.libraries.load(copy) as (a, b):
        b.objects = [o for o in a.objects if o != f]
    for o in b.objects:
        src[o.name] = o
scene = bpy.context.scene
scene.render.engine = ENGINE
if ENGINE == "CYCLES":
    scene.cycles.samples = 20
    scene.cycles.use_denoising = False
scene.view_settings.view_transform = "Standard"
world = bpy.data.worlds.get("preview_world") or bpy.data.worlds.new("preview_world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.86, 0.9, 0.95, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
scene.world = world
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3
sun.data.angle = 0.1
sun.rotation_euler = Euler((0.7, 0.25, 0.5))
scene.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
scene.collection.objects.link(cam)
scene.camera = cam
used = []


def flat(name, rgb):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*rgb, 1)
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    return m


def put(name, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=(1, 1, 1)):
    """Place a part, in game axes: rx tips along the route, ry turns, rz rolls."""
    o = bpy.data.objects.new(name, src[name].data)
    R = Euler((rx, -rz, ry), "XYZ").to_matrix().to_4x4()
    o.matrix_world = Matrix.Translation(G(x, y, z)) @ R @ Matrix.Diagonal((s[0], s[2], s[1], 1))
    scene.collection.objects.link(o)
    used.append(o)


def slab(x, y, z, hx, hy, hz, rgb, name):
    bpy.ops.mesh.primitive_cube_add(size=2, location=G(x, y, z))
    o = bpy.context.active_object
    o.scale = (hx, hz, hy)
    o.data.materials.append(flat(name, rgb))
    used.append(o)


def person(x, y, z, rgb):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=G(x, y + 0.77, z), segments=16, ring_count=10)
    o = bpy.context.active_object
    o.scale = (0.32, 0.32, 0.77)
    o.data.materials.append(flat("p%.2f" % rgb[0], rgb))
    used.append(o)


def team(y, z, tilt=0.0):
    for x, d, c in ((-0.55, 1.57, (0.8, 0.06, 0.04)), (0.55, -1.57, (0.05, 0.2, 0.8)), (0.55, 1.57, (0.05, 0.5, 0.1)), (-0.55, -1.57, (0.9, 0.55, 0.03))):
        person(x, y - d * tilt, z + d, c)
    slab(0, y + 1.25, z, 0.42, 0.5, 0.42, (0.6, 0.25, 0.35), "chair")


GRASS, WATER = (0.2, 0.42, 0.13), (0.07, 0.35, 0.55)


def ground(z0, z1):
    slab(0, -0.5, (z0 + z1) / 2, 9, 0.5, (z0 - z1) / 2, GRASS, "grass")


def pond(z0, z1):
    slab(0, -1.16, (z0 + z1) / 2, 9, 0.5, (z0 - z1) / 2, WATER, "water")


def plank(z, half, h, a):
    put("seesaw_plank", 0, h, z, rx=a, s=(1, 1, 2 * (half - 1)))
    put("seesaw_end", 0, h + math.sin(a) * (half - 1), z - math.cos(a) * (half - 1), rx=a)
    o = (0, h - math.sin(a) * (half - 1), z + math.cos(a) * (half - 1))
    put("seesaw_end", *o, rx=-a, ry=math.pi)
    put("seesaw_arrows", 0, h + 0.004, z, rx=a)
    put("seesaw_stand", 0, h, z)
    put("seesaw_dial", 2.75, 1.75, z)
    put("seesaw_needle", 2.75, 1.75, z, rz=a * 6)


def v_parts():
    names = sorted(src)
    for i, n in enumerate(names):
        up = {"tramp_frame": 1.75, "seesaw_dial": 1.8, "seesaw_needle": 1.0, "seesaw_stand": 0.85, "bridge_mast": 1.2, "bridge_track": 1.35, "rocker_stand": 0.65}.get(n, 0.5)
        put(n, -14 + (i % 6) * 5.6, up, -((i // 6) * -7.5) - 14)
    return (0, 34, 34), (0, 0, -2.5), 46


def v_seesaw():
    ground(8, -9)
    plank(0, 4.2, 0.69, 0.16)
    team(0.69 - 0.2, 1.3, 0.16)
    return (7.5, 5.2, 8.5), (0, 0.6, 0), 40


def v_seesaw_side():
    ground(9, -9)
    put("rocker_deck", 0, 0.55, 0, rz=0.15)
    put("rocker_stand", 0, 0.55, 0)
    put("ramp", 0, 0.28, 4.75, rx=0.165, s=(1, 1, 3.35))
    put("ramp", 0, 0.28, -4.75, rx=-0.165, s=(1, 1, 3.35))
    return (7, 5.5, 9), (0, 0.4, 0), 42


def v_trampoline():
    ground(8, 2.45)
    pond(2.45, -4.6)
    ground(-4.6, -12)
    put("ramp", 0, 0.21, 3.45, rx=0.197, s=(1, 1, 2.14))
    put("tramp_frame", 0, 0.42, 0)
    put("tramp_bed", 0, 0.42, 0, s=(1, 0.06, 1))
    for a in (-1, 1):
        for b in (-1, 1):
            put("tramp_lamp", a * 2.46, 0.42, b * 2.46)
    put("tramp_pad", 0, 0.14, -7)
    for x, z in ((-4, -1), (-4.8, -2), (4, 1), (5, -3)):
        put("duck", x, -0.66, z, ry=x)
    team(2.3, -2.6)
    return (9, 6.2, 9.5), (0, 0.6, -2), 46


def v_bridge():
    ground(9, 2.6)
    pond(2.6, -8.4)
    ground(-8.4, -13)
    for i in range(11):
        for x in (-1.6, 1.6):
            put("bridge_track", x, -0.55, 2.1 - i)
    put("bridge_deck", 0, 0.02, -2)
    for s in (-1, 1):
        put("bridge_rail", s * 2.14, 0.02, -2)
        for z in (-1.9, 1.9):
            put("bridge_wheel", s * 1.6, -0.31, -2 + z)
    put("bridge_post", -2.4, 0, 3.0)
    put("bridge_arm", -2.4, 0.45, 3.0)
    put("bridge_signal", -2.4, 0, 3.0)
    for s in (-1, 1):
        put("bridge_goal", s * 2.7, 0, -8.9, ry=0 if s > 0 else math.pi)
    put("duck", 4, -0.66, -4)
    team(0.02, -2)
    return (9, 6.5, 8), (0, 0.4, -2.6), 46


ALL = {"parts": v_parts, "seesaw": v_seesaw, "seesaw_sideways": v_seesaw_side, "trampoline": v_trampoline, "moving_bridge": v_bridge}
os.makedirs(os.path.join(HERE, "previews"), exist_ok=True)
for name, f in ALL.items():
    if VIEWS and name not in VIEWS:
        continue
    for o in used:
        bpy.data.objects.remove(o, do_unlink=True)
    used.clear()
    eye, look, fov = f()
    cam.location = G(*eye)
    cam.rotation_euler = (G(*look) - G(*eye)).to_track_quat("-Z", "Y").to_euler()
    cam.data.angle = math.radians(fov)
    scene.render.resolution_x = int((1600 if name == "parts" else 1200) * SCALE)
    scene.render.resolution_y = int((1000 if name == "parts" else 800) * SCALE)
    scene.render.filepath = os.path.join(HERE, "previews", f"{name}.png")
    bpy.ops.render.render(write_still=True)
