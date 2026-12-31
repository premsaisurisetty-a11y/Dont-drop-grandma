"""
Shared by build_seesaw.py, build_trampoline.py and build_moving_bridge.py. Same palette, materials and helpers as the
obstacles (art/blender/obstacles/obstacle_common.py), without the sticker and belt textures these do not use.

Materials: DDG_ObstacleAtlas (matte colours) and DDG_ObstacleGlow (lamps). One small texture for everything.
"""
import importlib
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__)) if "__file__" in globals() else None
import bpy
import bmesh
from mathutils import Vector

import obstacle_common as oc

importlib.reload(oc)
from obstacle_common import E, G, SE, T, V, box, ddg, sh, striped, turned  # noqa: F401


class PlatformKit(oc.Kit):
    def __init__(self, repo):
        self.repo = repo
        self.atlas = sh.Atlas("DDG_ObstacleAtlasImg", {k: oc._exact(v) for k, v in oc.SWATCHES.items()}, width=256, swatch_rows=2)
        self.mats = {"m": sh.material("DDG_ObstacleAtlas", self.atlas.image, 0.72), "l": self._glow()}
        self.keys = list(self.mats)
        self.inside_out = []


def plate(kit, parts, pts, y, thick, swatch, name, smooth=20):
    """A flat shape on the floor: pts are (x, z) corners, its top at height y."""
    bm = bmesh.new()
    a = [bm.verts.new(G(x, y, z)) for x, z in pts]
    if thick <= 0:
        f = bm.faces.new(a)
        bm.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
    else:
        b = [bm.verts.new(G(x, y - thick, z)) for x, z in pts]
        bm.faces.new(a)
        bm.faces.new(b[::-1])
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            bm.faces.new((a[i], b[i], b[j], a[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return kit.add(parts, sh.bm_to_obj(bm, name), swatch, smooth=smooth)


def chevron(cx, cz, w, h, t):
    """A fat V pointing to -Z (the way the route goes)."""
    return [
        [(cx - w, cz + h), (cx - w, cz + h - t), (cx, cz - t), (cx, cz)],
        [(cx, cz), (cx, cz - t), (cx + w, cz + h - t), (cx + w, cz + h)],
    ]


def big_arrow(cx, cz, s):
    """A fat arrow pointing to -Z, about 2 s long."""
    return [(cx - 0.32 * s, cz + s), (cx - 0.32 * s, cz - 0.05 * s), (cx - 0.8 * s, cz - 0.05 * s), (cx, cz - s), (cx + 0.8 * s, cz - 0.05 * s), (cx + 0.32 * s, cz - 0.05 * s), (cx + 0.32 * s, cz + s)]


def arrow_parts(cx, cz, s):
    """The same as two convex pieces."""
    return [
        [(cx - 0.32 * s, cz + s), (cx - 0.32 * s, cz - 0.05 * s), (cx + 0.32 * s, cz - 0.05 * s), (cx + 0.32 * s, cz + s)],
        [(cx - 0.8 * s, cz - 0.05 * s), (cx, cz - s), (cx + 0.8 * s, cz - 0.05 * s)],
    ]


def finish_file(kit, root, name, repo):
    if kit.inside_out:
        raise RuntimeError(f"inside-out parts: {kit.inside_out}")
    tris = {}
    for o in root.children_recursive:
        if o.type != "MESH":
            continue
        if any(abs(s - 1) > 1e-4 for s in o.scale):
            raise RuntimeError(f"{o.name}: unapplied scale")
        o.data.calc_loop_triangles()
        tris[o.name] = len(o.data.loop_triangles)
    path = os.path.join(repo, "art", "blender", "platforms", "export", f"{name}.glb")
    ddg.export_glb(root, path, animations=False)
    ddg.save_blend(os.path.join(repo, "art", "blender", "platforms", f"{name}.blend"))
    return {"name": name, "triangles": sum(tris.values()), "nodes": tris, "kb": round(os.path.getsize(path) / 1024, 1)}


def begin(repo):
    """A copy of unsaved work first, then an empty file."""
    ddg.reset_scene(autosave_dir=os.path.join(repo, "art", "blender", "_autosave"))
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    return PlatformKit(repo)
