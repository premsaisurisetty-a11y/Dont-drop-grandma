"""
Test prop: the collectible cookie.  (DON'T DROP GRANDMA! asset pipeline check)

Spec (game axes, see docs/ASSET_MANIFEST.md):
  * asset id "cookie", pivot = centre of the cookie
  * disc Ø 0.44 m, 0.07 m thick (+ chips), flat faces towards game ±Z (Blender ∓Y)
  * front (chips) faces game +Z = Blender -Y, like the procedural makeCookie()
  * animation "Idle": 3 s loop (90 frames @ 30 fps) — one full spin about the vertical axis
    and two soft bobs of ±0.08 m. The renderer plays it instead of its procedural spin.

Run from Blender:
  import sys; sys.path.insert(0, r"<repo>/art/blender/scripts"); exec(open(r"<repo>/art/blender/props/build_cookie.py").read())
or headless:  blender -b -P art/blender/props/build_cookie.py -- <repo>
"""
import math
import os
import random
import sys

import bpy
import bmesh

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
sys.path.insert(0, os.path.join(REPO, "art", "blender", "scripts"))
import importlib
import ddg_pipeline as ddg

importlib.reload(ddg)

RADIUS = 0.22
THICK = 0.07
rng = random.Random(7)  # deterministic: same cookie every export

ddg.reset_scene()
root = ddg.make_root("cookie")

# Spinning pivot: the Idle animation moves this node, the root stays put for the game.
spin = bpy.data.objects.new("cookie_spin", None)
spin.empty_display_size = 0.15
bpy.context.scene.collection.objects.link(spin)
spin.parent = root

# ── dough: a slightly wobbly, bevelled disc (low poly, 18 sides) ──
mesh = bpy.data.meshes.new("cookie_dough")
bm = bmesh.new()
sides = 18
top, bottom = [], []
for i in range(sides):
    a = i / sides * math.tau
    r = RADIUS * (1 + rng.uniform(-0.035, 0.02))
    x, z = math.cos(a) * r, math.sin(a) * r
    top.append(bm.verts.new((x, -THICK / 2, z)))  # front face (Blender -Y = game +Z)
    bottom.append(bm.verts.new((x, THICK / 2, z)))
bm.faces.new(top[::-1])
bm.faces.new(bottom)
for i in range(sides):
    j = (i + 1) % sides
    bm.faces.new((top[i], top[j], bottom[j], bottom[i]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(mesh)
bm.free()
dough = bpy.data.objects.new("cookie_dough", mesh)
bpy.context.scene.collection.objects.link(dough)
dough.parent = spin
mesh.materials.append(ddg.material("DDG_CookieDough"))
bev = dough.modifiers.new("bevel", "BEVEL")
bev.width = 0.016
bev.segments = 2
bev.limit_method = "ANGLE"
ddg.smooth(dough, 50)

# ── chocolate chips: flattened low-poly blobs on both faces ──
chips = []
spots = [(0.08, 0.06), (-0.07, 0.09), (-0.05, -0.08), (0.1, -0.06), (0.0, 0.0), (-0.13, -0.01), (0.03, 0.14)]
for k, (x, z) in enumerate(spots):
    for face in (-1, 1):
        if face == 1 and k % 2:  # fewer chips on the back
            continue
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.03, location=(x, face * (THICK / 2 + 0.004), z))
        c = bpy.context.active_object
        c.scale = (1.0, 0.45, 0.85 + rng.uniform(-0.15, 0.15))
        c.rotation_euler = (0, rng.uniform(0, math.pi), 0)
        chips.append(c)
ddg.apply_transforms(chips)
bpy.ops.object.select_all(action="DESELECT")
for c in chips:
    c.select_set(True)
bpy.context.view_layer.objects.active = chips[0]
bpy.ops.object.join()
choc = bpy.context.active_object
choc.name = choc.data.name = "cookie_chips"
bpy.context.scene.cursor.location = (0, 0, 0)
bpy.ops.object.origin_set(type="ORIGIN_CURSOR")  # chips pivot = cookie centre (clean node, no offset)
choc.data.materials.clear()
choc.data.materials.append(ddg.material("DDG_Chocolate"))
choc.parent = spin
choc.matrix_parent_inverse.identity()
ddg.smooth(choc, 85)  # soft round blobs

# ── Idle animation on the spin pivot (Blender Z = game up) ──
spin.animation_data_create()
action = bpy.data.actions.new("Idle")
spin.animation_data.action = action
FRAMES = 90
for f in range(0, FRAMES + 1, 3):
    t = f / FRAMES
    spin.rotation_euler = (0, 0, t * math.tau)
    spin.location = (0, 0, math.sin(t * 2 * math.tau) * 0.08)
    spin.keyframe_insert("rotation_euler", index=2, frame=f + 1)
    spin.keyframe_insert("location", index=2, frame=f + 1)
spin.rotation_euler = (0, 0, 0)
spin.location = (0, 0, 0)
bpy.context.scene.frame_end = FRAMES + 1
try:
    fcurves = action.fcurves
except AttributeError:  # Blender 5 layered actions
    fcurves = [fc for layer in action.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]
for fc in fcurves:
    for kp in fc.keyframe_points:
        kp.interpolation = "LINEAR"
# keep the action exported even when not active
spin.animation_data.action = action
bpy.context.scene.frame_set(1)

report = ddg.validate(root, size_game=(0.44, 0.44, THICK + 0.019), tol=0.03, center_game=(0, 0, 0))
ddg.save_blend(os.path.join(REPO, "art", "blender", "props", "cookie.blend"))
glb = os.path.join(REPO, "src", "assets", "models", "props", "cookie.glb")
report["bytes"] = ddg.export_glb(root, glb)
report["glb"] = glb
print("[DDG] cookie exported:", report)
result = report
