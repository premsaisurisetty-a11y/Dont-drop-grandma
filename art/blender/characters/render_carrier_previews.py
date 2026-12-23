"""
Review renders + checks for the four carriers. Run after build_carriers.py in the same Blender session:
  exec(open(r"<repo>/art/blender/characters/render_carrier_previews.py").read(), {"DDG_REPO": r"<repo>", "VIEWS": [...]})

Views (art/blender/characters/previews/carriers/<view>.png):
  lineup_front, lineup_side, lineup_rear, lineup_34   all four standing together
  silhouette_front, silhouette_side                   flat black shapes (readability without colour)
  poses_walk, poses_run, poses_grab, poses_carry, poses_brace, poses_stumble, poses_fall
  deform          close-ups of shoulders / elbows / hips / knees in extreme poses
  carry_grandma   all four holding the real chair (chair.blend) with Grandma (grandma.blend) seated;
                  hands placed on the grips with IK constraints, chair at the game's carry height
  carry_game      the same scene from the game camera (60° vertical FOV, pitch 0.42, 6.6 m)
  checks          numbers only: shared rig orientation, weights, normals, scale, hand-to-grip error
Temporary objects are removed afterwards; the characters are returned to their rest pose.
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO = globals().get("DDG_REPO")
OUT = os.path.join(REPO, "art", "blender", "characters", "previews", "carriers")
os.makedirs(OUT, exist_ok=True)
VIEWS = globals().get("VIEWS") or ["lineup_front", "faces", "lineup_side", "lineup_rear", "lineup_34", "silhouette_front", "silhouette_side",
                                   "poses_walk", "poses_run", "poses_grab", "poses_carry", "poses_brace", "poses_stumble", "poses_fall",
                                   "deform", "carry_grandma", "carry_game", "checks"]
SCALE = globals().get("RES_SCALE", 1.0)
IDS = [f"carrier_{i}" for i in range(4)]
HANDLES = {"FL": (-0.55, -1.15), "FR": (0.55, -1.15), "RL": (-0.55, 1.15), "RR": (0.55, 1.15)}
# the game's start positions: slot -> handle (Simulation.placeAtStart order)
SLOT_HANDLE = ["RL", "FR", "RR", "FL"]
STAND = 0.42  # tuning.player.standOffset
CENTRE_Y = 0.77  # capsule centre above the floor
CARRY_Y = CENTRE_Y + 0.15  # hand target height (tuning.player.handHeight)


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


for n in ("pv_sun", "pv_fill", "pv_cam", "pv_floor"):
    if n in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)
sun = add(bpy.data.objects.new("pv_sun", bpy.data.lights.new("pv_sun", "SUN")))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(45), 0, math.radians(150))
fill = add(bpy.data.objects.new("pv_fill", bpy.data.lights.new("pv_fill", "SUN")))
fill.data.energy = 1.2
fill.rotation_euler = (math.radians(60), 0, math.radians(-30))
cam = add(bpy.data.objects.new("pv_cam", bpy.data.cameras.new("pv_cam")))
scene.camera = cam
floor_mat = bpy.data.materials.get("pv_floor") or bpy.data.materials.new("pv_floor")
floor_mat.use_nodes = True
floor_mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.82, 0.75, 0.66, 1)
bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, -CENTRE_Y))
floor = bpy.context.active_object
floor.name = "pv_floor"
floor.data.materials.append(floor_mat)
temp.append(floor)

roots = [bpy.data.objects[i] for i in IDS]
rigs = [bpy.data.objects[f"{i}_rig"] for i in IDS]
bodies = [bpy.data.objects[f"{i}_body"] for i in IDS]
anim_root = bpy.data.objects.get("carrier_anims")
if anim_root:
    anim_root.hide_render = True
    for o in anim_root.children_recursive:
        o.hide_render = True


def place_row(gap=0.85, order=(0, 1, 2, 3), yaw=0.0):
    for k, i in enumerate(order):
        roots[i].location = ((k - 1.5) * gap, 0, 0)
        roots[i].rotation_euler = (0, 0, math.radians(yaw))


def pose(rig, clip, t):
    """Show `clip` at fraction t on `rig` (None = rest)."""
    ad = rig.animation_data or rig.animation_data_create()
    if clip is None:
        ad.action = None
        for pb in rig.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
            pb.location = (0, 0, 0)
        return
    act = bpy.data.actions[clip]
    ad.action = act
    try:
        if act.slots and ad.action_slot is None:
            ad.action_slot = act.slots[0]
    except AttributeError:
        pass
    f0, f1 = act.frame_range
    scene.frame_set(int(round(f0 + (f1 - f0) * t)))


def ortho(name, yaw, scale, tz=0.0, x=0.0, pitch=5.7, res=(1400, 800)):
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    scene.render.resolution_x, scene.render.resolution_y = int(res[0] * SCALE), int(res[1] * SCALE)
    d = Vector((math.sin(math.radians(yaw)), -math.cos(math.radians(yaw)), math.tan(math.radians(pitch))))
    cam.location = Vector((x, 0, tz)) + d * 9
    cam.rotation_euler = (math.radians(90 - pitch), 0, math.radians(yaw))
    render(name)


def render(name):
    scene.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)


def all_rest():
    for r in rigs:
        pose(r, None, 0)
        for c in list(r.pose.bones):
            for con in list(c.constraints):
                c.constraints.remove(con)


results = {}

# ── lineups ──
place_row()
all_rest()
if "lineup_front" in VIEWS:
    ortho("lineup_front", 180, 3.8, 0.0)
if "faces" in VIEWS:
    ortho("faces", 180, 3.8, 0.45, res=(1800, 520))
if "lineup_rear" in VIEWS:
    ortho("lineup_rear", 0, 3.8, 0.0)
if "lineup_side" in VIEWS:
    place_row(gap=0.75)
    for r in roots:
        r.rotation_euler = (0, 0, math.radians(90))
    ortho("lineup_side", 180, 3.6, 0.0)
    for r in roots:
        r.rotation_euler = (0, 0, 0)
    place_row()
if "lineup_34" in VIEWS:
    ortho("lineup_34", 215, 3.9, 0.0, pitch=12)

if any(v.startswith("silhouette") for v in VIEWS):
    black = bpy.data.materials.get("pv_black") or bpy.data.materials.new("pv_black")
    black.use_nodes = True
    b = black.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0, 0, 0, 1)
    b.inputs["Roughness"].default_value = 1
    b.inputs["Specular IOR Level"].default_value = 0
    floor.hide_render = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
    bpy.context.view_layer.material_override = black
    if "silhouette_front" in VIEWS:
        ortho("silhouette_front", 180, 3.8, 0.0, pitch=0)
    if "silhouette_side" in VIEWS:
        place_row(gap=0.75)
        for r in roots:
            r.rotation_euler = (0, 0, math.radians(90))
        ortho("silhouette_side", 180, 3.6, 0.0, pitch=0)
        for r in roots:
            r.rotation_euler = (0, 0, 0)
        place_row()
    bpy.context.view_layer.material_override = None
    floor.hide_render = False
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.93, 0.88, 0.8, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9

# ── pose sheets: each character shows the clip at a different moment ──
POSES = {
    "poses_walk": ("Walk", [0.0, 0.25, 0.5, 0.75], 90),
    "poses_run": ("Run", [0.0, 0.25, 0.5, 0.75], 90),
    "poses_grab": ("Grab", [0.35, 0.55, 0.75, 1.0], 215),
    "poses_carry": ("Carry_Walk", [0.0, 0.25, 0.5, 0.75], 215),
    "poses_brace": ("Brace", [0.0, 0.3, 0.55, 0.8], 215),
    "poses_stumble": ("Stumble", [0.2, 0.35, 0.5, 0.65], 215),
    "poses_fall": ("Fall", [0.3, 0.6, 1.0, 1.0], 215),
}
for view, (clip, ts, yaw) in POSES.items():
    if view not in VIEWS:
        continue
    place_row(gap=0.95)
    if yaw == 90:
        for r in roots:
            r.rotation_euler = (0, 0, math.radians(90))
    for r, t in zip(rigs, ts):
        pose(r, clip, t)
    if view == "poses_fall":
        pose(rigs[3], "Recover", 0.5)
    ortho(view, 180 if yaw == 90 else yaw, 4.0, -0.05, pitch=10)
    for r in roots:
        r.rotation_euler = (0, 0, 0)
    all_rest()

if "deform" in VIEWS:
    # shoulders/elbows (arms up in the stumble), hips/knees (deep brace) on all four, close up
    place_row(gap=0.95)
    for i, r in enumerate(rigs):
        pose(r, "Stumble" if i % 2 == 0 else "Brace", 0.45 if i % 2 == 0 else 0.2)
    ortho("deform", 200, 4.0, -0.05, pitch=8, res=(1600, 800))
    all_rest()

# ── all four carrying Grandma ──
CARRY = {}


def append_from(path):
    """Append every object of an asset .blend (each holds exactly one asset)."""
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = list(src.objects)
    objs = []
    for o in dst.objects:
        if o is None:
            continue
        scene.collection.objects.link(o)
        temp.append(o)
        objs.append(o)
    return objs


def setup_carry():
    chair_objs = append_from(os.path.join(REPO, "art", "blender", "props", "chair.blend"))
    chair = next(o for o in chair_objs if o.parent is None and o.type == "EMPTY")
    gm_objs = append_from(os.path.join(REPO, "art", "blender", "characters", "grandma.blend"))
    gm = next(o for o in gm_objs if o.parent is None and o.type == "EMPTY")
    chair.location = Vector((0, 0, -CENTRE_Y + CARRY_Y))
    gm.parent = chair
    gm.location = G(0, 0.10, 0.12)
    for i, rig in enumerate(rigs):
        hid = SLOT_HANDLE[i]
        hx, hz = HANDLES[hid]
        sx, sz = hx, hz + math.copysign(STAND, hz)
        root = roots[i]
        root.location = G(sx, 0, sz)  # capsule centre: the floor is at -0.77
        face = math.atan2(-(0 - sx), -(0 - sz))  # Simulation: facing = atan2(-(c.x - p.x), -(c.z - p.z))
        root.rotation_euler = (0, 0, face)
        pose(rig, "Carry_Idle", 0.3)
        bpy.context.view_layer.update()
        grip = G(hx, CARRY_Y - CENTRE_Y, hz)  # handle point in world (Blender)
        CARRY[i] = (hid, grip)
        # IK: wrist just behind/above the grip, one hand each side of the pole
        right = Vector((math.cos(face), math.sin(face), 0))  # character's right (+X rotated by yaw)
        for s, side in ((-1, "L"), (1, "R")):
            tgt = add(bpy.data.objects.new(f"pv_ik_{i}_{side}", None))
            tgt.location = grip + right * (s * 0.055) + Vector((0, 0, 0.035))
            polet = add(bpy.data.objects.new(f"pv_pole_{i}_{side}", None))
            polet.location = root.matrix_world @ G(s * 0.5, -0.4, 0.1)
            con = rig.pose.bones[f"forearm_{side}"].constraints.new("IK")
            con.target = tgt
            con.pole_target = polet
            con.pole_angle = math.radians(-90 if s < 0 else -90)
            con.chain_count = 2
            con.use_tail = True
    bpy.context.view_layer.update()


if "carry_grandma" in VIEWS or "carry_game" in VIEWS or "checks" in VIEWS:
    setup_carry()
    errs = {}
    for i, rig in enumerate(rigs):
        _, grip = CARRY[i]
        w = []
        for side in ("L", "R"):
            pb = rig.pose.bones[f"hand_{side}"]
            wrist = rig.matrix_world @ pb.head
            w.append(round((wrist - bpy.data.objects[f"pv_ik_{i}_{side}"].location).length * 100, 2))
        errs[IDS[i]] = w
    results["ik_wrist_error_cm"] = errs
    if "carry_grandma" in VIEWS:
        cam.data.type = "PERSP"
        cam.data.lens = 40
        scene.render.resolution_x, scene.render.resolution_y = int(1500 * SCALE), int(1000 * SCALE)
        cam.location = Vector((3.4, -3.6, 1.6))
        cam.rotation_euler = (math.radians(70), 0, math.radians(43))
        render("carry_grandma")
        cam.location = Vector((-2.6, 3.2, 1.2))
        cam.rotation_euler = (math.radians(72), 0, math.radians(-140))
        render("carry_grandma_rear")
    if "carry_game" in VIEWS:
        cam.data.type = "PERSP"
        cam.data.sensor_fit = "VERTICAL"
        cam.data.angle_y = math.radians(60)
        scene.render.resolution_x, scene.render.resolution_y = int(1280 * SCALE), int(720 * SCALE)
        target = Vector((0, 0, -CENTRE_Y + CARRY_Y))
        pitch, dist = 0.42, 6.6
        cam.location = target + Vector((0, -dist * math.cos(pitch), dist * math.sin(pitch)))
        # game camera sits behind the chair (+Z game = Blender -Y) looking forward (-Z game = Blender +Y)
        cam.rotation_euler = (math.radians(90) - pitch, 0, 0)
        render("carry_game")
        cam.data.sensor_fit = "AUTO"

# ── checks ──
if "checks" in VIEWS:
    all_rest()
    ref = rigs[0].data.bones
    orient = {}
    for rig in rigs[1:]:
        worst = 0.0
        for b in ref:
            ob = rig.data.bones.get(b.name)
            if ob is None:
                worst = 999
                continue
            # rest orientation of each bone relative to its parent (what clips act on)
            def local(bb):
                m = bb.matrix_local
                return (bb.parent.matrix_local.inverted() @ m).to_quaternion() if bb.parent else m.to_quaternion()
            worst = max(worst, math.degrees(local(b).rotation_difference(local(ob)).angle))
        orient[rig.name] = round(worst, 4)
    results["rest_orientation_max_deg_vs_carrier_0"] = orient
    results["root_rest_at_origin"] = {r.name: [round(v, 4) for v in r.data.bones["root"].head_local] for r in rigs}
    wt = {}
    for body in bodies:
        me = body.data
        bad = 0
        maxinf = 0
        for v in me.vertices:
            ws = [g.weight for g in v.groups if g.weight > 0]
            maxinf = max(maxinf, len(ws))
            if not ws or abs(sum(ws) - 1) > 0.02:
                bad += 1
        bm = bmesh.new()
        bm.from_mesh(me)
        zero = sum(1 for f in bm.faces if f.calc_area() < 1e-9)
        nonman = sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
        bm.free()
        rel = body.parent.parent.matrix_world.inverted() @ body.matrix_world  # body relative to its asset root
        ident = all(abs(a - b) < 1e-5 for ra, rb in zip(rel, Matrix.Identity(4)) for a, b in zip(ra, rb))
        wt[body.name] = {"verts": len(me.vertices), "unweighted_or_unnormalised": bad, "max_influences": maxinf,
                         "zero_area_faces": zero, "non_manifold_edges": nonman,
                         "scale_applied": tuple(round(s, 4) for s in body.scale) == (1.0, 1.0, 1.0), "identity_transform": ident}
    results["mesh"] = wt

# ── clean up ──
all_rest()
for o in temp:
    if o.name in bpy.data.objects:
        bpy.data.objects.remove(o, do_unlink=True)
for i, r in enumerate(roots):
    r.location = (0, 0, 0)
    r.rotation_euler = (0, 0, 0)
scene.frame_set(1)
result = results
print("[DDG] carrier previews:", results)
