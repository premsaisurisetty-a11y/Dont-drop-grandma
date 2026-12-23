"""
Review renders + checks for the carrying chair. Run after build_chair.py in the same Blender session:
  exec(open(r"<repo>/art/blender/props/render_chair_previews.py").read(), {"DDG_REPO": r"<repo>", "VIEWS": [...]})

Views: front, rear, side, three_quarter, top (handles + collider outlines), colliders,
       grandma_seated, grandma_brace, gameplay_new, gameplay_old (game camera: 60° vertical FOV,
       yaw 0, pitch 0.42, 6.6 m), plus `checks`: triangle overlap between chair and Grandma meshes
       in her rest and Brace poses. Grandma is appended from art/blender/characters/grandma.blend at
       the game's seat point (0, 0.10, 0.12); temporary objects are removed afterwards.
"""
import math
import os

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

REPO = globals().get("DDG_REPO")
OUT = os.path.join(REPO, "art", "blender", "props", "previews", "chair")
os.makedirs(OUT, exist_ok=True)
VIEWS = globals().get("VIEWS") or ["front", "rear", "side", "three_quarter", "top", "colliders", "grandma_seated",
                                   "grandma_brace", "gameplay_new", "gameplay_old", "checks"]
RES = globals().get("RES", 720)


def G(x, y, z):
    return Vector((x, -z, y))


scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.film_transparent = False
scene.view_settings.view_transform = "Standard"
try:
    scene.eevee.taa_render_samples = 16
except Exception:
    pass
world = bpy.data.worlds.get("preview_world") or bpy.data.worlds.new("preview_world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.93, 0.88, 0.8, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
scene.world = world
temp = []


def add(o):
    scene.collection.objects.link(o)
    temp.append(o)
    return o


sun = add(bpy.data.objects.new("pv_sun", bpy.data.lights.new("pv_sun", "SUN")))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(50), 0, math.radians(35))
fill = add(bpy.data.objects.new("pv_fill", bpy.data.lights.new("pv_fill", "SUN")))
fill.data.energy = 1.0
fill.rotation_euler = (math.radians(60), 0, math.radians(-140))
cam = add(bpy.data.objects.new("pv_cam", bpy.data.cameras.new("pv_cam")))
scene.camera = cam


def flat_mat(name, rgba, emit=False):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = rgba
    if emit:
        b.inputs["Emission Color"].default_value = rgba
        b.inputs["Emission Strength"].default_value = 1.5
    return m


def box(name, half, centre, mat, wire=None):
    bpy.ops.mesh.primitive_cube_add(size=2, location=G(*centre))
    o = bpy.context.active_object
    o.name = name
    o.scale = (half[0], half[2], half[1])
    o.data.materials.append(mat)
    if wire:
        w = o.modifiers.new("wire", "WIREFRAME")
        w.thickness = wire
    temp.append(o)
    return o


COLLIDERS = [((0.04, 0.04, 1.25), (-0.55, 0, 0)), ((0.04, 0.04, 1.25), (0.55, 0, 0)), ((0.42, 0.06, 0.42), (0, 0.04, 0.1)),
             ((0.42, 0.4, 0.05), (0, 0.5, 0.5))] + [((0.04, 0.19, 0.04), (x, -0.2, z)) for x in (-0.36, 0.36) for z in (-0.26, 0.46)]
HANDLES = {"FL": (-0.55, -1.15), "FR": (0.55, -1.15), "RL": (-0.55, 1.15), "RR": (0.55, 1.15)}


def show_colliders():
    m = flat_mat("pv_collider", (0.1, 0.75, 0.3, 1), emit=True)
    return [box(f"pv_col_{i}", h, c, m, wire=0.006) for i, (h, c) in enumerate(COLLIDERS)]


def show_handles():
    m = flat_mat("pv_handle", (1, 0.2, 0.25, 1), emit=True)
    out = []
    for hid, (x, z) in HANDLES.items():
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.022, location=G(x, 0.075, z))
        o = bpy.context.active_object
        o.name = f"pv_handle_{hid}"
        o.data.materials.append(m)
        temp.append(o)
        out.append(o)
    return out


def old_chair():
    """The procedural chair (Models.makeChair) rebuilt from its boxes, for comparison."""
    wood = flat_mat("pv_old_wood", (0.35, 0.13, 0.03, 1))
    pink = flat_mat("pv_old_pink", (0.89, 0.21, 0.37, 1))
    parts = [box("pv_old_seat", (0.42, 0.06, 0.42), (0, 0.04, 0.1), wood), box("pv_old_cush", (0.39, 0.05, 0.39), (0, 0.14, 0.1), pink),
             box("pv_old_back", (0.42, 0.4, 0.05), (0, 0.5, 0.5), wood), box("pv_old_backc", (0.35, 0.3, 0.03), (0, 0.52, 0.43), pink)]
    for x in (-0.55, 0.55):
        parts.append(box(f"pv_old_pole{x}", (0.045, 0.045, 1.25), (x, 0, 0), wood))
    return parts


GRANDMA = []


def grandma():
    """Append Grandma from her .blend at the seat point (0, 0.10, 0.12)."""
    if GRANDMA:
        return GRANDMA[0]
    path = os.path.join(REPO, "art", "blender", "characters", "grandma.blend")
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = list(src.objects)
    objs = [o for o in dst.objects if o is not None]
    for o in objs:
        scene.collection.objects.link(o)
        temp.append(o)
    root = next(o for o in objs if o.name.startswith("grandma") and o.type == "EMPTY")
    root.location = G(0, 0.10, 0.12)
    for o in objs:
        if o.name.startswith("bald_hair") or o.name.startswith("slipper_held"):
            o.hide_render = True
    GRANDMA.append(root)
    bpy.context.view_layer.update()
    return root


def grandma_pose(action_name, frame):
    rig = next(o for o in temp if o.type == "ARMATURE")
    for pb in rig.pose.bones:  # back to rest before applying a clip
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
    rig.animation_data_create()
    rig.animation_data.action = bpy.data.actions.get(action_name) if action_name else None
    if action_name:
        try:
            rig.animation_data.action_slot = bpy.data.actions[action_name].slots[0]
        except Exception:
            pass
    scene.frame_set(frame)
    bpy.context.view_layer.update()


def chair_meshes():
    return [o for o in bpy.data.objects["chair"].children if o.type == "MESH"]


def set_chair_visible(v):
    for o in chair_meshes():
        o.hide_render = not v


def look(target, direction, dist, lens=60, ortho=None):
    d = Vector(direction).normalized()
    cam.location = Vector(target) + d * dist
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO" if ortho else "PERSP"
    if ortho:
        cam.data.ortho_scale = ortho
    else:
        cam.data.sensor_fit = "AUTO"
        cam.data.lens = lens


def game_camera():
    """Renderer.updateCamera at rest: target between the player (behind the rear handles) and the
    chair, yaw 0, pitch 0.42, distance 6.6, +0.6 up; 60° vertical FOV, 16:9."""
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    target = Vector(G(0, 0.1, 0.55 * 1.6))  # chair carried at ~hand height (chair-local y ≈ 0.1)
    off = Vector(G(0, math.sin(0.42) * 6.6 + 0.6, math.cos(0.42) * 6.6))
    cam.location = target + off
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "PERSP"
    cam.data.sensor_fit = "VERTICAL"
    cam.data.angle = math.radians(60)


def render(name):
    path = os.path.join(OUT, f"{name}.png")
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


def world_tree(o, dg):
    """BVH in WORLD space (BVHTree.FromObject would use object space and ignore parents' offsets)."""
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    verts = [ev.matrix_world @ v.co for v in me.vertices]
    polys = [tuple(p.vertices) for p in me.polygons]
    ev.to_mesh_clear()
    return BVHTree.FromPolygons(verts, polys)


def overlaps():
    """Triangle-level overlap between every chair mesh and every Grandma mesh (evaluated)."""
    dg = bpy.context.evaluated_depsgraph_get()
    g_objs = [o for o in temp if o.type == "MESH" and not o.hide_render and not o.name.startswith("pv_")]
    trees = {}
    for o in chair_meshes() + g_objs:
        trees[o.name] = world_tree(o, dg)
    out = {}
    for c in chair_meshes():
        for gm in g_objs:
            n = len(trees[c.name].overlap(trees[gm.name]))
            if n:
                out[f"{c.name}~{gm.name}"] = n
    return out


renders, checks = [], {}
for v in VIEWS:
    scene.render.resolution_x = scene.render.resolution_y = RES
    extra = []
    set_chair_visible(True)
    if v == "front":
        look(G(0, 0.2, 0), G(0, 0.25, -1), 6.5, lens=70)
    elif v == "rear":
        look(G(0, 0.2, 0), G(0, 0.25, 1), 6.5, lens=70)
    elif v == "side":
        look(G(0, 0.2, 0), G(1, 0.12, 0), 6.0, lens=70)
    elif v == "three_quarter":
        look(G(0, 0.15, 0), G(0.8, 0.45, -1), 6.6, lens=70)
    elif v == "top":
        extra = show_handles() + show_colliders()
        look(G(0, 0, 0), G(0, 1, 0.0001), 6, ortho=2.9)
    elif v == "colliders":
        extra = show_colliders() + show_handles()
        look(G(0, 0.15, 0), G(0.8, 0.45, -1), 6.6, lens=70)
    elif v == "grandma_seated":
        grandma()
        grandma_pose(None, 1)
        look(G(0, 0.5, 0.05), G(0.75, 0.35, -1), 4.6, lens=70)
    elif v == "grandma_brace":
        grandma()
        grandma_pose("Brace", 8)
        look(G(0, 0.5, 0.05), G(0.75, 0.35, -1), 4.6, lens=70)
    elif v in ("gameplay_new", "gameplay_old"):
        grandma()
        grandma_pose("Idle_Seated", 1)
        if v == "gameplay_old":
            set_chair_visible(False)
            extra = old_chair()
        game_camera()
    elif v == "checks":
        grandma()
        checks["rest"] = (grandma_pose(None, 1), overlaps())[1]
        for act, fr in (("Brace", 8), ("Cheer", 10), ("Angry", 6), ("Sneeze", 25), ("Sleep", 20)):
            grandma_pose(act, fr)
            checks[act] = overlaps()
        grandma_pose(None, 1)
        continue
    renders.append(render(v))
    for o in extra:
        temp.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)
    if v.startswith("grandma") or v.startswith("gameplay"):
        grandma_pose(None, 1)

set_chair_visible(True)
for o in temp:
    bpy.data.objects.remove(o, do_unlink=True)
for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.actions, bpy.data.images, bpy.data.cameras, bpy.data.lights):
    for block in list(coll):
        if block.users == 0:
            coll.remove(block)
scene.frame_set(1)
result = {"renders": renders, "checks": checks}
