"""
DON'T DROP GRANDMA! — shared Blender helpers for building and exporting game assets.

Run inside Blender (Blender MCP, the Scripting tab, or `blender -b -P script.py`).
Asset scripts do:  import ddg_pipeline as ddg  (after adding this folder to sys.path).

Conventions (see docs/ASSET_MANIFEST.md):
  * 1 Blender unit = 1 metre, scene unit scale 1.0.
  * Blender is Z-up. The glTF exporter converts to Three.js Y-up:
        Blender (x, y, z)  ->  Three.js (x, z, -y)
    so  Blender +Z = game up,  Blender +Y = game forward (-Z),  Blender +X = game +X.
  * Characters, Grandma and the chair face Blender +Y (game forward, -Z).
    Vehicles point their nose along Blender +X (game +X), matching the traffic code.
  * Every asset has ONE root object named exactly like its asset id. The root sits at the
    origin with identity transform; its origin is the asset's pivot (see the spec table).
  * Transforms of all meshes are applied (scale 1, rotation 0) before export.
  * Materials come from the shared palette below (prefix DDG_) and are reused, never duplicated.
"""
import math
import os
import subprocess
import sys
import bpy
import mathutils

# ── Shared palette (sRGB hex, same values the game uses) ───────────────────────────────
PALETTE = {
    "DDG_CookieDough": (0xD9A05B, 0.95),
    "DDG_CookieDoughDark": (0xB97B3E, 0.95),
    "DDG_Chocolate": (0x4A2A14, 0.6),
    "DDG_Wood": (0xA0632E, 0.6),
    "DDG_Brass": (0xD9B44A, 0.35),
    "DDG_Cushion": (0xF27FA5, 0.9),
    "DDG_GrandmaCardigan": (0x74488B, 0.8),
    "DDG_Skin": (0xD99B74, 0.7),
    "DDG_Rubber": (0x272A34, 0.8),
    "DDG_Glass": (0x41647A, 0.22),
    "DDG_Asphalt": (0x3C4049, 0.9),
    "DDG_Paving": (0xCFC6B5, 0.9),
    "DDG_HazardOrange": (0xFF6D1A, 0.6),
    "DDG_White": (0xF4F1E6, 0.6),
}
METALLIC = {"DDG_Brass": 0.6}


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(h):
    r, g, b = ((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


def material(name):
    """Get or create a shared palette material (Principled BSDF only — exports cleanly to glTF)."""
    mat = bpy.data.materials.get(name)
    if mat is None:
        color, rough = PALETTE[name]
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(color)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = METALLIC.get(name, 0.0)
        mat.diffuse_color = hex_to_linear_rgba(color)  # viewport colour
    return mat


def protect_unsaved(autosave_dir=None):
    """
    Never lose work: if the open file has unsaved changes, save a copy to
    <autosave_dir>/<name>_<time>.blend (original untouched), or — without autosave_dir — save it in
    place when it has a path. Returns the path saved to, or None.
    """
    import time
    if not bpy.data.is_dirty:
        return None
    if autosave_dir:  # keep a copy and leave the original file untouched
        os.makedirs(autosave_dir, exist_ok=True)
        stem = os.path.splitext(os.path.basename(bpy.data.filepath))[0] if bpy.data.filepath else "unsaved"
        path = os.path.join(autosave_dir, time.strftime(f"{stem}_%Y%m%d_%H%M%S.blend"))
        bpy.ops.wm.save_as_mainfile(filepath=path, copy=True)
        return path
    if bpy.data.filepath:
        bpy.ops.wm.save_mainfile()
        return bpy.data.filepath
    raise RuntimeError("The open Blender file has unsaved changes; save it first (or pass autosave_dir).")


def reset_scene(autosave_dir=None):
    """
    Saves unsaved work first (protect_unsaved), then empties the open file.
    Empty the open file, metric units, 30 fps (game animation rate).
    (Deliberately not read_factory_settings: that would also unload add-ons such as Blender MCP.)
    Asset scripts build a fresh file and save it as their own .blend.
    """
    protect_unsaved(autosave_dir)
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    # the file is rebuilt from scratch, so drop all old data (keeps names stable: no ".001")
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.actions, bpy.data.cameras, bpy.data.lights, bpy.data.images, bpy.data.armatures):
        for block in list(coll):
            coll.remove(block, do_unlink=True)
    s = bpy.context.scene
    s.unit_settings.system = "METRIC"
    s.unit_settings.scale_length = 1.0
    s.unit_settings.length_unit = "METERS"
    s.render.fps = 30
    s.frame_start = 1


def make_root(asset_id):
    """The asset's single root: an empty at the origin, named exactly like the asset id."""
    root = bpy.data.objects.new(asset_id, None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.25
    bpy.context.scene.collection.objects.link(root)
    return root


def apply_transforms(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        if o.type == "MESH":
            o.select_set(True)
    if bpy.context.selected_objects:
        bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.select_all(action="DESELECT")


def smooth(obj, angle_deg=40):
    """Smooth shading with crisp edges above angle_deg (controlled stylised look)."""
    for p in obj.data.polygons:
        p.use_smooth = True
    try:
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle_deg))
        obj.select_set(False)
    except Exception:
        pass  # older Blender: plain smooth is fine


def world_bounds(root):
    """Axis-aligned bounds of every mesh under root, in Blender coordinates."""
    lo = mathutils.Vector((1e9, 1e9, 1e9))
    hi = mathutils.Vector((-1e9, -1e9, -1e9))
    for o in [root, *root.children_recursive]:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ mathutils.Vector(c)
            lo = mathutils.Vector(map(min, lo, w))
            hi = mathutils.Vector(map(max, hi, w))
    return lo, hi


def validate(root, size_game, tol=0.03, center_game=None):
    """
    Check the asset against its spec. size_game / center_game are in GAME (Three.js) axes
    (x, y-up, z), the same numbers as docs/ASSET_MANIFEST.md. Raises on failure.
    """
    problems = []
    if root.location.length > 1e-6 or any(abs(a) > 1e-6 for a in root.rotation_euler) or any(abs(s - 1) > 1e-6 for s in root.scale):
        problems.append("root must sit at the origin with identity transform")
    for o in root.children_recursive:
        if o.type == "MESH" and any(abs(s - 1) > 1e-4 for s in o.scale):
            problems.append(f"{o.name}: unapplied scale {tuple(o.scale)}")
        if o.type == "MESH" and o.data.materials and any(m is None or not m.name.startswith("DDG_") for m in o.data.materials):
            problems.append(f"{o.name}: use shared DDG_ materials")
    lo, hi = world_bounds(root)
    size_b = hi - lo
    size = (size_b.x, size_b.z, size_b.y)  # Blender -> game axes (sizes are sign-free)
    for axis, got, want in zip("xyz", size, size_game):
        if abs(got - want) > tol:
            problems.append(f"size {axis}: {got:.3f} m, spec {want:.3f} m")
    if center_game is not None:
        c = (lo + hi) / 2
        got_c = (c.x, c.z, -c.y)
        for axis, got, want in zip("xyz", got_c, center_game):
            if abs(got - want) > tol:
                problems.append(f"centre {axis}: {got:.3f} m, spec {want:.3f} m")
    tris = 0
    for o in root.children_recursive:
        if o.type == "MESH":
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
    if problems:
        raise RuntimeError("Asset validation failed:\n  " + "\n  ".join(problems))
    return {"size": [round(v, 4) for v in size], "triangles": tris}


def export_glb(root, path, meshopt=False, frame_step=1, animations=True):
    """
    Export root + children as an optimised GLB (Y-up, applied modifiers, animations, no cameras/lights).
    meshopt=True writes EXT_meshopt_compression (the game's loader decodes it) — use it for skinned
    characters, which are otherwise large. animations=False leaves clips out (characters whose clips live
    in a shared animation-only GLB, e.g. the carriers). Animation channels that never change are left out, so a clip
    only carries the bones it really moves (clips can then be layered, e.g. a blink over an idle).
    """
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in [root, *root.children_recursive]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,  # apply modifiers
        export_yup=True,  # Blender Z-up -> glTF/Three.js Y-up
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials="EXPORT",
        export_image_format="AUTO",
        export_vertex_color="MATERIAL",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_animations=animations,
        export_animation_mode="ACTIONS",
        export_force_sampling=True,
        export_frame_step=frame_step,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_skins=True,
        export_morph=True,
        export_def_bones=True,
        export_shared_accessors=True,
        export_draco_mesh_compression_enable=False,  # the game loader supports Meshopt; Draco would need decoder files
        export_meshopt_compression_enable=meshopt,
        export_meshopt_extension="EXT_meshopt_compression",
    )
    return os.path.getsize(path)


def save_blend(path):
    """
    Save the scene, without anything about this computer. A Blender window writes its file browser's folder (with the Windows user name)
    into every file, so a second Blender in the background makes a clean copy, which then takes the file's place.
    """
    path = os.path.abspath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=path)
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "clean_blend.py")
    blender = [bpy.app.binary_path, "--background", "--factory-startup", "--python-exit-code", "1", "--python"] if bpy.app.binary_path else [sys.executable]
    home = "/".join(path.replace("\\", "/").split("/")[-4:-1]) + "/"  # art/blender/<category>/
    tidy = path + ".clean.tmp"
    done = subprocess.run([*blender, script, "--", path, tidy, "--home", home], capture_output=True, text=True, errors="replace")
    if done.returncode or not os.path.exists(tidy):
        raise RuntimeError("Saved, but NOT cleaned: don't commit " + path + "\n" + (done.stdout + done.stderr)[-1500:])
    os.replace(tidy, path)
