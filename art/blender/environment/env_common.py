"""
Shared helpers for the environment kits (house, street, town). Imported by build_environment.py.

Conventions (docs/ASSET_MANIFEST.md):
  * game coordinates in, Blender out (sh.G); 1 unit = 1 m; props are modelled at the origin:
    origin = ground centre of the footprint, front faces game +Z (Blender -Y) unless the prop table says otherwise.
  * four shared materials for every kit:
      DDG_EnvAtlas  matte swatch atlas (256 x 64)
      DDG_EnvPaint  grey/white paint atlas x instance colour (the game tints it per instance)
      DDG_EnvGlow   the atlas as emission (windows, bulbs, lamp shades)
      DDG_EnvSigns  textures/env_signs.png (shop signs, BINGO marquee, road signs, paintings)
"""
import json
import math
import os

import bmesh
import bpy
from mathutils import Vector

import ddg_pipeline as ddg
import ddg_shapes as sh

G = sh.G
V = lambda x, y, z: Vector((x, y, z))  # noqa: E731

SWATCHES = {
    "wood": 0xB07A4A, "wood_dk": 0x7A5233, "wood_lt": 0xD9A86C, "fabric_rose": 0xC9657F, "lace": 0xF6EEDC,
    "cream": 0xF3E7CF, "white": 0xF7F4EC, "brass": 0xD9A740, "dark": 0x2E3138, "grey": 0x8E939C,
    "grey_lt": 0xC9CCD2, "metal": 0x6B717C, "glass": 0x9FD2EA, "glass_dk": 0x5C8FB0, "leaf": 0x4E9466,
    "leaf_dk": 0x3A7550, "leaf_lt": 0x7CBF6A, "bark": 0x87684B, "soil": 0x6B4A33, "terracotta": 0xC9704A,
    "brick": 0xB8573F, "roof_red": 0xB24A3A, "roof_slate": 0x4F5B6E, "concrete": 0xC8C3B8, "concrete_dk": 0x9A958B,
    "asphalt": 0x3C4049, "paving": 0xD9CDB8, "kerb": 0xE3DED2, "road_white": 0xF4F1E6, "road_yellow": 0xEAB75A,
    "orange": 0xFF7A1A, "red": 0xD94040, "yellow": 0xFFC52E, "green": 0x3FAE5A, "blue": 0x3F6FD8,
    "purple": 0x6A3A78, "purple_dk": 0x42283D, "gold": 0xF5C56B, "pink": 0xF29BB8, "sky": 0x8FD0F0,
    "water": 0x6EC3E6, "flower_r": 0xE84A5F, "flower_y": 0xFFD23F, "flower_p": 0xB07CE8, "flower_w": 0xFFF6E8,
    "yarn_r": 0xE74C3C, "yarn_b": 0x3498DB, "yarn_y": 0xF1C40F, "yarn_g": 0x2ECC71, "wicker": 0xC99A5B,
    "wicker_dk": 0x9E7240, "cookie": 0xD9A05B, "choc": 0x5A3A28, "skin": 0xF0C29E, "beard": 0xF4F1EA,
    "black": 0x23252B, "rubber": 0x2B2D34, "mint": 0x9FD8C4, "steel": 0xB9BEC6,
    # used with DDG_EnvGlow (emission = colour)
    "glow_warm": 0xFFE7A8, "glow_white": 0xFFF8E6, "glow_pane": 0xD6F0FF, "glow_bulb": 0xFFF1B0,
}
PAINT_SWATCHES = {"p_base": 0xFFFFFF, "p_light": 0xF2F2F2, "p_shade": 0xD2D2D2, "p_dark": 0xA6A6A6}

ATLAS = None
PAINT_ATLAS = None
MATS = []
MI = {"m": 0, "p": 1, "l": 2, "s": 3}
SIGNS = {}
PROPS = {}
REPORT = {"props": {}, "inside_out": [], "size_errors": []}


def setup(repo):
    """Create the atlases and the four kit materials (call once per build, after reset_scene)."""
    global ATLAS, PAINT_ATLAS, MATS, SIGNS, PROPS
    ATLAS = sh.Atlas("DDG_EnvAtlasImg", SWATCHES, width=256, swatch_rows=4)
    PAINT_ATLAS = sh.Atlas("DDG_EnvPaintImg", PAINT_SWATCHES, width=64, swatch_rows=1)
    matte = sh.material("DDG_EnvAtlas", ATLAS.image, 0.82)
    for n in matte.node_tree.nodes:
        if n.bl_idname == "ShaderNodeTexImage":
            n.interpolation = "Closest"
    MATS = [matte, _paint_material(), _glow_material(), _signs_material(repo)]
    with open(os.path.join(repo, "art", "blender", "environment", "textures", "env_signs.json")) as fh:
        SIGNS = json.load(fh)
    with open(os.path.join(repo, "src", "rendering", "scenery-props.json")) as fh:
        PROPS = {k: v for k, v in json.load(fh).items() if not k.startswith("_")}
    REPORT["props"].clear()
    REPORT["inside_out"].clear()
    REPORT["size_errors"].clear()


def _paint_material():
    mat = bpy.data.materials.new("DDG_EnvPaint")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = PAINT_ATLAS.image
    tex.interpolation = "Closest"
    info = nt.nodes.new("ShaderNodeObjectInfo")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], mix.inputs["A"])
    nt.links.new(info.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.7
    return mat


def _glow_material():
    mat = bpy.data.materials.new("DDG_EnvGlow")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = ATLAS.image
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.8
    return mat


def _signs_material(repo):
    img = bpy.data.images.load(os.path.join(repo, "art", "blender", "environment", "textures", "env_signs.png"))
    img.pack()
    return sh.material("DDG_EnvSigns", img, 0.7)


# ─────────────────────────────── shapes (game coords) ───────────────────────────────


def box(name, c, size):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[2], v.co.z * size[1])) + G(*c)
    return sh.bm_to_obj(bm, name)


def rbox(name, c, size, e=0.3, seg=8, rings=6):
    """Rounded box; size = full extents (x, y, z) in game metres."""
    return sh.superellipsoid(name, G(*c), (size[0] / 2, size[2] / 2, size[1] / 2), e=e, seg=seg, rings=rings)


def sph(name, c, r, seg=8, rings=6):
    r = (r, r, r) if isinstance(r, (int, float)) else r
    return sh.ellipsoid(name, G(*c), (r[0], r[2], r[1]), seg=seg, rings=rings)


def cyl(name, a, b, r0, r1=None, sides=8, caps=True):
    """Straight (tapered) cylinder from a to b with FLAT caps (sh.tube's caps are pointed)."""
    A, B = G(*a), G(*b)
    axis = B - A
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=sides, radius1=r0, radius2=r0 if r1 is None else r1, depth=axis.length)
    rot = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=rot, verts=bm.verts)
    mid = (A + B) / 2
    for v in bm.verts:
        v.co += mid
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return sh.bm_to_obj(bm, name)


def lathe(name, c, profile, sides=10):
    """Turned part around the game Y axis from c: profile = [(height, radius), ...]; FLAT caps at both ends."""
    bm = bmesh.new()
    rings = []
    for h, r in profile:
        rings.append([bm.verts.new(G(c.x + math.cos(k / sides * math.tau) * r, c.y + h, c.z + math.sin(k / sides * math.tau) * r)) for k in range(sides)])
    for i in range(len(rings) - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    for ring, (h, r) in ((rings[0], profile[0]), (rings[-1], profile[-1])):
        if r > 1e-4:
            bm.faces.new(ring)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return sh.bm_to_obj(bm, name)


def tube(name, pts, radii, sides=6, caps=True):
    return sh.tube(name, [G(*p) for p in pts], radii, sides=sides, caps=caps)


def poly_prism(name, pts_xy, z0, z1):
    """Extrude a polygon given in the game XY plane (x, y) from game z0 to z1 (closed, capped)."""
    bm = bmesh.new()
    a = [bm.verts.new(G(x, y, z0)) for x, y in pts_xy]
    b = [bm.verts.new(G(x, y, z1)) for x, y in pts_xy]
    n = len(pts_xy)
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([a[i], a[j], b[j], b[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return sh.bm_to_obj(bm, name)


def gable_roof(name, c, w, h, d, overhang=0.3):
    """A pitched roof (ridge along game X) sitting on y = c.y; w along X, d along Z."""
    hw, hd = w / 2 + overhang, d / 2 + overhang
    pts = [(-hd, 0), (hd, 0), (0, h)]  # profile in (z, y)
    bm = bmesh.new()
    left = [bm.verts.new(G(c.x - hw, c.y + y, c.z + z)) for z, y in pts]
    right = [bm.verts.new(G(c.x + hw, c.y + y, c.z + z)) for z, y in pts]
    bm.faces.new(left)
    bm.faces.new(list(reversed(right)))
    for i in range(3):
        j = (i + 1) % 3
        bm.faces.new([left[i], left[j], right[j], right[i]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return sh.bm_to_obj(bm, name)


def quad(name, c, w, h, rect=None, facing=1):
    """A sign face (w x h) centred at c, facing game +Z (facing=1) or -Z. rect = env_signs cell name."""
    bm = bmesh.new()
    s = facing
    vs = [bm.verts.new(G(c.x + dx * s, c.y + dy, c.z)) for dx, dy in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("UVMap")
    if rect:
        X, Y, RW, RH = SIGNS["rects"][rect]
        TW, TH = SIGNS["size"]
        inset = 2
        u0, u1 = (X + inset) / TW, (X + RW - inset) / TW
        v0, v1 = 1 - (Y + RH - inset) / TH, 1 - (Y + inset) / TH
        for loop, (u, v) in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
            loop[uv].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = sh.bm_to_obj(bm, name)
    # make sure the face points the right way (+Z game = -Y Blender for facing 1)
    n = o.data.polygons[0].normal
    if (facing > 0 and n.y > 0) or (facing < 0 and n.y < 0):
        o.data.flip_normals()
    return o


def tri_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def _signed_volume(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    if any(e.is_boundary for e in bm.edges):
        bm.free()
        return None
    bmesh.ops.triangulate(bm, faces=bm.faces)
    vol = sum(f.verts[0].co.dot(f.verts[1].co.cross(f.verts[2].co)) for f in bm.faces) / 6
    bm.free()
    return vol


def part(parts, obj, swatch, mat="m", smooth=40):
    """Paint (atlas swatch / callable(face centre game) -> swatch) and assign one of the kit materials."""
    if mat in ("m", "l"):
        ATLAS.paint(obj, (lambda c, f=swatch: f(Vector(c))) if callable(swatch) else swatch)
    elif mat == "p":
        PAINT_ATLAS.paint(obj, (lambda c, f=swatch: f(Vector(c))) if callable(swatch) else swatch)
    me = obj.data
    me.materials.clear()
    for m in MATS:
        me.materials.append(m)
    for poly in me.polygons:
        poly.material_index = MI[mat]
    sh.smooth(obj, smooth)
    vol = _signed_volume(obj)
    if vol is not None and vol < 0:
        REPORT["inside_out"].append(obj.name)
    parts.append(obj)
    return obj


def finish(parts, prop_id, parent):
    """Join the parts into the prop node, drop unused material slots, check the size against the table."""
    obj = sh.join(parts, prop_id)
    obj.parent = parent
    used = sorted({p.material_index for p in obj.data.polygons})
    keep = [obj.data.materials[i] for i in used]
    remap = {old: new for new, old in enumerate(used)}
    idx = [remap[p.material_index] for p in obj.data.polygons]
    obj.data.materials.clear()  # clearing slots resets every polygon's material_index: restore it below
    for m in keep:
        obj.data.materials.append(m)
    obj.data.polygons.foreach_set("material_index", idx)
    obj.data.update()
    xs, ys, zs = [], [], []
    for v in obj.data.vertices:
        g = sh.to_game(v.co)
        xs.append(g[0]); ys.append(g[1]); zs.append(g[2])
    size = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    want = PROPS.get(prop_id, {}).get("size")
    info = {"tris": tri_count(obj), "size": [round(s, 3) for s in size], "min": [round(min(xs), 3), round(min(ys), 3), round(min(zs), 3)],
            "mats": [m.name for m in keep]}
    REPORT["props"][prop_id] = info
    if want is None:
        REPORT["size_errors"].append(f"{prop_id}: not in scenery-props.json")
    elif any(abs(a - b) > max(0.04, 0.04 * b) for a, b in zip(size, want)):
        REPORT["size_errors"].append(f"{prop_id}: size {info['size']} != {want}")
    return obj


def kit_root(kit_id):
    return ddg.make_root(kit_id)


# small helpers used by several props
def legs(parts, xs, zs, y0, y1, r=0.035, sw="wood_dk", taper=0.7, sides=6):
    for x in xs:
        for z in zs:
            part(parts, cyl(f"leg{x}{z}", V(x, y0, z), V(x, y1, z), r, r * taper, sides=sides), sw)


def stripes_x(parts, name, x0, x1, n, y0, y1, z0, z1, swatches, mat="m"):
    """n boxes side by side along X alternating swatches (awnings, barricade boards)."""
    w = (x1 - x0) / n
    for i in range(n):
        part(parts, box(f"{name}{i}", V(x0 + (i + 0.5) * w, (y0 + y1) / 2, (z0 + z1) / 2), (w, y1 - y0, z1 - z0)),
             swatches[i % len(swatches)], mat if not isinstance(mat, (list, tuple)) else mat[i % len(mat)])
