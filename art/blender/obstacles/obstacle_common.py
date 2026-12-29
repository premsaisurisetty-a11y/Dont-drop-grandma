"""
Shared by build_hammer.py, build_conveyor.py and build_water_cannon.py: one palette, one small set of materials,
and helpers in GAME axes (x right, y up, z towards the camera; metres).

Materials (shared by all three files, so the renderer keeps one of each):
  DDG_ObstacleAtlas   matte colour swatches       DDG_ObstacleGlow     warning lamps (emissive)
  DDG_ObstacleSticker the humorous stickers       DDG_BeltRubber       the moving belt (scrolled by the game)
  DDG_Water           the stylised jet
"""
import importlib
import math
import os
import sys

import bpy  # first: as a plain Python module it is what makes bmesh and mathutils importable
import bmesh
from mathutils import Matrix, Vector

import ddg_pipeline as ddg
import ddg_shapes as sh

importlib.reload(ddg)
importlib.reload(sh)
G = sh.G


def V(x, y, z):
    return Vector((x, y, z))


SWATCHES = {
    "yellow": 0xFFC93C, "black": 0x2B2530, "pink": 0xFF5F93, "pink_dk": 0xD9437A, "pink_lt": 0xFF9DBE, "cream": 0xFFF3DC,
    "teal": 0x2FA39A, "teal_dk": 0x1F7D77, "purple": 0x6A4FB0, "purple_dk": 0x4B3785, "steel": 0xAEB6C2, "steel_dk": 0x737C8A,
    "chrome": 0xE3E7EC, "rubber": 0x3A3D46, "red": 0xE0453A, "red_dk": 0xB52F2B, "red_lt": 0xF2705F, "white": 0xFFFFFF,
    "orange": 0xFF8A2A, "brass": 0xD9B44A, "brass_dk": 0xA98530, "blue": 0x3F8FD8, "glow_red": 0xFF4A3A, "glow_amber": 0xFFB02E,
    "water": 0x4AB4EE, "water_lt": 0xA9E2FA, "water_dk": 0x3FA9E6, "wood": 0xB9824D,
}


def _exact(h):
    """sh.Atlas darkens what it is given (older assets were tuned to that); undo it so the hex values above are what you see."""
    def up(c):
        c /= 255
        return round(255 * (c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))
    return (up(h >> 16 & 255) << 16) | (up(h >> 8 & 255) << 8) | up(h & 255)


class Kit:
    """Fresh parts, atlas and materials for one build."""

    def __init__(self, repo):
        self.repo = repo
        tex = os.path.join(repo, "art", "blender", "obstacles", "textures")
        self.atlas = sh.Atlas("DDG_ObstacleAtlasImg", {k: _exact(v) for k, v in SWATCHES.items()}, width=256, swatch_rows=2)
        self.mats = {"m": sh.material("DDG_ObstacleAtlas", self.atlas.image, 0.72), "l": self._glow(), "w": self._water()}
        for key, name, file, rough in (("s", "DDG_ObstacleSticker", "obstacle_stickers.png", 0.6), ("b", "DDG_BeltRubber", "belt_rubber.png", 0.9)):
            img = bpy.data.images.load(os.path.join(tex, file))
            img.pack()
            self.mats[key] = sh.material(name, img, rough)
        self.keys = list(self.mats)
        self.inside_out = []

    def _glow(self):
        mat = sh.material("DDG_ObstacleGlow", self.atlas.image, 0.35)
        nt = mat.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        tex = next(n for n in nt.nodes if n.type == "TEX_IMAGE")
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 1.0
        return mat

    def _water(self):
        mat = sh.material("DDG_Water", self.atlas.image, 0.12)
        nt = mat.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        tex = next(n for n in nt.nodes if n.type == "TEX_IMAGE")
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 0.12
        return mat

    # ── parts ──
    def add(self, parts, obj, swatch, mat="m", smooth=55, uv=True):
        """Colour a part. swatch = name or f(face centre in game axes) -> name."""
        if uv:
            self.atlas.paint(obj, (lambda c, f=swatch: f(Vector(c))) if callable(swatch) else swatch)
        me = obj.data
        me.materials.clear()
        for k in self.keys:
            me.materials.append(self.mats[k])
        for poly in me.polygons:
            poly.material_index = self.keys.index(mat)
        sh.smooth(obj, smooth)
        bm = bmesh.new()
        bm.from_mesh(me)
        if not any(e.is_boundary for e in bm.edges):
            if bm.calc_volume(signed=True) < 0:
                self.inside_out.append(obj.name)
        bm.free()
        parts.append(obj)
        return obj

    def sticker(self, parts, index, centre, right, up, size):
        """A flat decal: cell `index` of the sticker sheet, seen from the side the normal (right x up) points to."""
        r, u = Vector(right).normalized() * size / 2, Vector(up).normalized() * size / 2
        bm = bmesh.new()
        vs = [bm.verts.new(G(*(Vector(centre) + r * a + u * b))) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        f = bm.faces.new(vs)
        uv = bm.loops.layers.uv.new("UVMap")
        cx, cy = index % 4, index // 4
        for loop, (a, b) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[uv].uv = ((cx + 0.015 + a * 0.97) / 4, 1 - (cy + 1 - 0.015 - b * 0.97) / 2)
        return self.add(parts, sh.bm_to_obj(bm, f"sticker{index}_{len(parts)}"), None, "s", uv=False, smooth=10)

    def finish(self, parts, name, parent, origin=(0, 0, 0)):
        """Join parts into one node whose origin sits at `origin` (game axes); keep only the materials it uses."""
        obj = sh.join(parts, name)
        off = G(*origin)
        for v in obj.data.vertices:
            v.co -= off
        obj.location = off
        obj.parent = parent
        used = sorted({p.material_index for p in obj.data.polygons})
        keep = [obj.data.materials[i] for i in used]
        idx = [used.index(p.material_index) for p in obj.data.polygons]
        obj.data.materials.clear()
        for m in keep:
            obj.data.materials.append(m)
        obj.data.polygons.foreach_set("material_index", idx)
        obj.data.update()
        return obj


# ── shapes in game axes ──
def E(name, c, r, seg=12, rings=8):
    return sh.ellipsoid(name, G(*c), (r[0], r[2], r[1]), seg=seg, rings=rings)


def SE(name, c, r, e=0.35, seg=14, rings=8):
    return sh.superellipsoid(name, G(*c), (r[0], r[2], r[1]), e=e, seg=seg, rings=rings)


def T(name, pts, radii, sides=10, caps=True):
    return sh.tube(name, [G(*p) for p in pts], radii, sides=sides, caps=caps)


def turned(name, base, axis, profile, sides=16):
    """Lathe with flat ends: profile = [(distance along axis, radius), ...]."""
    a = Vector(axis).normalized()
    ref = Vector((0, 1, 0)) if abs(a.y) < 0.9 else Vector((1, 0, 0))
    e1 = a.cross(ref).normalized()
    e2 = a.cross(e1)
    bm = bmesh.new()
    rings = []
    for d, r in profile:
        rings.append([bm.verts.new(G(*(Vector(base) + a * d + (e1 * math.cos(k / sides * math.tau) + e2 * math.sin(k / sides * math.tau)) * r))) for k in range(sides)])
    for i in range(len(rings) - 1):
        for k in range(sides):
            j = (k + 1) % sides
            bm.faces.new((rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return sh.bm_to_obj(bm, name)


def box(name, c, half, bevel=0.0, rounds=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    for v in bm.verts:
        v.co = Vector((v.co.x * half[0], v.co.y * half[2], v.co.z * half[1]))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=rounds, profile=0.6, affect="EDGES")
    for v in bm.verts:
        v.co += G(*c)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return sh.bm_to_obj(bm, name)


def striped(obj, along, width, a="yellow", b="black"):
    """Cuts a part where warning stripes change and returns the swatch function: stripes stay crisp on big faces.
    `along` (game axes) is the direction the stripes follow one another in; a slanted one gives diagonal stripes."""
    n = Vector(along).normalized()
    nb = G(*n)
    d = [v.co.dot(nb) for v in obj.data.vertices]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for i in range(math.floor(min(d) / width) + 1, math.ceil(max(d) / width)):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=nb * i * width, plane_no=nb, dist=1e-5)
    bm.to_mesh(obj.data)
    bm.free()
    return lambda c: a if math.floor(Vector(c).dot(n) / width) % 2 == 0 else b


def finish_file(kit, root, name, repo):
    """Checks + export. Returns a report row."""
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
    path = os.path.join(repo, "art", "blender", "obstacles", "export", f"{name}.glb")
    ddg.export_glb(root, path, animations=False)
    return {"name": name, "triangles": sum(tris.values()), "nodes": tris, "kb": round(os.path.getsize(path) / 1024, 1)}


def begin(repo, stem):
    """Own copy of unsaved work first, then an empty file."""
    ddg.reset_scene(autosave_dir=os.path.join(repo, "art", "blender", "_autosave"))
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    for m in list(bpy.data.materials):
        bpy.data.materials.remove(m)
    return Kit(repo)
