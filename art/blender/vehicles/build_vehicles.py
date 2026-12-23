"""
DON'T DROP GRANDMA! — traffic vehicles: "car", "lorry", "bike" (with rider).

Spec (game axes, metres; see docs/ASSET_MANIFEST.md, src/maps/Endless.ts VEHICLES and Neighborhood.ts):
  * pivot = CENTRE of the collision box; nose along +X; wheels on the ground at y = -half-height.
      car   box half-extents (1.72, 0.63, 0.85)  -> 3.44 x 1.26 x 1.70 m
      lorry box half-extents (2.60, 1.15, 1.05)  -> 5.20 x 2.30 x 2.10 m
      bike  box half-extents (0.95, 0.60, 0.35)  -> 1.90 x 1.20 x 0.70 m (rider's helmet rises above it)
    The game turns vehicles for the travel direction (and to drive along Z on Main Road lanes):
    nothing is baked in here.
  * nodes (the game animates them, visually only):
      <id>_body                      everything that rides on the suspension (bobs / pitches a little)
      <id>_wheel_front / _wheel_rear (+ lorry _wheel_rear2)  axle meshes, origin on the axle: spin about Z
      bike_rider                     origin at the hips: leans forward with speed
  * materials: DDG_VehicleAtlas (matte), DDG_VehicleGloss (glass, chrome), DDG_VehiclePaint (grey paint
    atlas x vehicle colour; the game sets the colour per vehicle), DDG_VehicleLights (emissive head-
    and tail-lights), DDG_LorryBrand (the fictional "Crumbs & Co." decal, lorry only).

Run in Blender:  exec(open(r"<repo>/art/blender/vehicles/build_vehicles.py").read(), {"DDG_REPO": r"<repo>"})
"""
import importlib
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
sys.path.insert(0, os.path.join(REPO, "art", "blender", "scripts"))
import ddg_pipeline as ddg
import ddg_shapes as sh

importlib.reload(ddg)
importlib.reload(sh)

G = sh.G
V = lambda x, y, z: Vector((x, y, z))  # noqa: E731  (game coords)

BOX = {"car": (1.72, 0.63, 0.85), "lorry": (2.6, 1.15, 1.05), "bike": (0.95, 0.6, 0.35)}
PREVIEW_PAINT = {"car": 0xE2533F, "lorry": 0x2F7DD1, "bike": 0xF0B23A}

SWATCHES = {
    "tyre": 0x2B2D34, "tyre_side": 0x3A3D46, "hub": 0xDCD8CC, "hub_dark": 0x8C9098, "nut": 0x55585F,
    "trim": 0x3A3D46, "trim_lt": 0x8E939C, "grille": 0x23252B, "interior": 0x2E3138, "chassis": 0x34373F,
    "cargo": 0xF3EEE2, "cargo_dk": 0xD9D2C2, "plate": 0xF7F1D6, "plate_txt": 0x33363E, "arch": 0x1F2126,
    "jacket": 0x2F3E66, "jacket_dk": 0x243050, "jeans": 0x3E4D6E, "glove": 0x3A2F2B, "boot": 0x2A2622,
    "skin": 0xD9A274, "seat": 0x2B2B30, "engine": 0x50545C, "mud": 0x2A2C33, "step": 0x4A4E57,
    # gloss
    "glass": 0x3F6A85, "glass_hi": 0x7FB0CC, "chrome": 0xE6E3DA, "visor": 0x1D2A3A, "mirror": 0xBFD7E2,
    # lights
    "head": 0xFFF3C4, "tail": 0xFF4040, "amber": 0xFFA436, "reverse": 0xFFFFFF,
}
PAINT_SWATCHES = {"p_base": 0xFFFFFF, "p_shade": 0xCFCFCF, "p_dark": 0xA2A2A2, "p_light": 0xF4F4F4}

ddg.reset_scene(autosave_dir=os.path.join(REPO, "art", "blender", "_autosave"))
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
ddg.save_blend(os.path.join(REPO, "art", "blender", "vehicles", "vehicles.blend"))  # never keep another asset's path

ATLAS = sh.Atlas("DDG_VehicleAtlasImg", SWATCHES, width=256, swatch_rows=3)
PAINT_ATLAS = sh.Atlas("DDG_VehiclePaintImg", PAINT_SWATCHES, width=64, swatch_rows=1)
MAT_MATTE = sh.material("DDG_VehicleAtlas", ATLAS.image, 0.75)
MAT_GLOSS = sh.material("DDG_VehicleGloss", ATLAS.image, 0.15, metallic=0.2)


def paint_material():
    """Grey atlas x vehicle colour. Previews take the colour from the object (Object Info); the glTF
    keeps the grey texture and the game sets material.color per vehicle colour."""
    mat = bpy.data.materials.new("DDG_VehiclePaint")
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
    bsdf.inputs["Roughness"].default_value = 0.32
    return mat


def lights_material():
    """Head- and tail-lights glow (emissive = the atlas colour), readable in daylight."""
    mat = bpy.data.materials.new("DDG_VehicleLights")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = ATLAS.image
    tex.interpolation = "Closest"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.0
    bsdf.inputs["Roughness"].default_value = 0.3
    return mat


def brand_material():
    img = bpy.data.images.load(os.path.join(REPO, "art", "blender", "vehicles", "textures", "lorry_brand.jpg"))
    img.pack()
    return sh.material("DDG_LorryBrand", img, 0.6)


MAT_PAINT = paint_material()
MAT_LIGHTS = lights_material()
MAT_BRAND = brand_material()
MATS = [MAT_MATTE, MAT_GLOSS, MAT_PAINT, MAT_LIGHTS, MAT_BRAND]
MI = {"m": 0, "g": 1, "p": 2, "l": 3, "b": 4}

# ─────────────────────────────── helpers (game coords) ───────────────────────────────


def E(name, c, r, seg=8, rings=6, deform=None):
    return sh.ellipsoid(name, G(*c), (r[0], r[2], r[1]), seg=seg, rings=rings, deform=deform)


def SE(name, c, r, e=0.4, seg=14, rings=8):
    return sh.superellipsoid(name, G(*c), (r[0], r[2], r[1]), e=e, seg=seg, rings=rings)


def T(name, pts, radii, sides=8, caps=True):
    return sh.tube(name, [G(*p) for p in pts], radii, sides=sides, caps=caps)


def bend(obj, fn):
    for v in obj.data.vertices:
        v.co = G(*fn(Vector(sh.to_game(v.co))))
    return obj


def tri_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


INSIDE_OUT = []
PART_TRIS = {}


def signed_volume(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    if any(e.is_boundary for e in bm.edges):
        bm.free()
        return None
    bmesh.ops.triangulate(bm, faces=bm.faces)
    vol = sum(f.verts[0].co.dot(f.verts[1].co.cross(f.verts[2].co)) for f in bm.faces) / 6
    bm.free()
    return vol


def part(parts, obj, swatch, mat="m", smooth=55):
    atlas = PAINT_ATLAS if mat == "p" else ATLAS
    if mat != "b":
        atlas.paint(obj, (lambda c, f=swatch: f(Vector(c))) if callable(swatch) else swatch)
    me = obj.data
    me.materials.clear()
    for m in MATS:
        me.materials.append(m)
    for poly in me.polygons:
        poly.material_index = MI[mat]
    sh.smooth(obj, smooth)
    PART_TRIS[obj.name] = tri_count(obj)
    vol = signed_volume(obj)
    if vol is not None and vol < 0:
        INSIDE_OUT.append(obj.name)
    parts.append(obj)
    return obj


def finish(parts, name, parent, origin=V(0, 0, 0)):
    """Join parts into one node whose origin sits at `origin` (game coords); drop unused materials."""
    obj = sh.join(parts, name)
    off = G(*origin)
    for v in obj.data.vertices:
        v.co -= off
    obj.location = off
    obj.parent = parent
    used = sorted({p.material_index for p in obj.data.polygons})
    # keep only used material slots (fewer glTF primitives = fewer draw calls)
    keep = [obj.data.materials[i] for i in used]
    remap = {old: new for new, old in enumerate(used)}
    idx = [remap[p.material_index] for p in obj.data.polygons]
    obj.data.materials.clear()  # NB: clearing slots resets every polygon's material_index to 0
    for m in keep:
        obj.data.materials.append(m)
    obj.data.polygons.foreach_set("material_index", idx)
    obj.data.update()
    return obj


def wheel(parts, tag, c, r, w, hub="hub", rim_paint=False, spokes=0):
    """A chunky toy tyre with a rounded hub cap. Axle along game Z (Blender Y)."""
    ax = Vector((0, 1, 0))  # Blender: game -Z / +Z axis
    tyre = sh.torus(f"tyre_{tag}", G(*c), ax, r - w * 0.45, w * 0.45, seg=10, sides=5, squash=(1, 1))  # outer radius = r
    grow = 1 / math.cos(math.pi / 10)  # 10-sided: push the polygon out so its flat bottom touches the road
    for v in tyre.data.vertices:  # squarer, chunkier sidewall
        d = v.co - G(*c)
        v.co = G(*c) + Vector((d.x * grow, d.y * (w * 0.5) / max(1e-6, w * 0.45), d.z * grow))
    part(parts, tyre, "tyre", smooth=70)
    s = 1 if c.z > 0 else -1
    hub_c = c + V(0, 0, s * w * 0.12)
    cap = E(f"hub_{tag}", hub_c, (r * 0.55, r * 0.55, w * 0.36), seg=8, rings=3)
    part(parts, cap, "p_light" if rim_paint else hub, "p" if rim_paint else "m", smooth=80)
    part(parts, E(f"nut_{tag}", hub_c + V(0, 0, s * w * 0.32), (r * 0.16, r * 0.16, w * 0.1), seg=6, rings=3), "nut")
    for k in range(min(spokes, 3)):
        a = k / spokes * math.tau
        p = hub_c + V(math.cos(a) * r * 0.38, math.sin(a) * r * 0.38, s * w * 0.2)
        part(parts, E(f"bolt_{tag}{k}", p, (r * 0.06, r * 0.06, w * 0.06), seg=4, rings=2), "hub_dark")


def axle(name, root, c, r, w, half_track, **kw):
    parts = []
    for s in (-1, 1):
        wheel(parts, f"{name}{s}", V(c.x, c.y, s * half_track), r, w, **kw)
    return finish(parts, name, root, origin=V(c.x, c.y, 0))


def lamp(parts, tag, c, r, kind, rim=True, depth=0.05, axis_x=1):
    """Round lamp facing +X (axis_x=1) or -X (-1) with a chrome rim."""
    o = E(f"lamp_{tag}", c, (depth, r, r), seg=10, rings=4)
    part(parts, o, kind, "l", smooth=80)
    if rim:
        o = sh.torus(f"rim_{tag}", G(*(c - V(axis_x * depth * 0.4, 0, 0))), Vector((1, 0, 0)), r, r * 0.16, seg=8, sides=4)
        part(parts, o, "chrome", "g", smooth=80)


# ─────────────────────────────── car ───────────────────────────────


def build_car(root):
    hx, hy, hz = BOX["car"]
    ground = -hy
    p = []
    R, W = 0.31, 0.24
    wy = ground + R
    # lower body: a soft, chunky tub with a slight wedge
    body = SE("car_tub", V(0.0, -0.2, 0), (1.68, 0.3, 0.83), e=0.42, seg=16, rings=8)
    bend(body, lambda q: V(q.x, q.y + 0.03 * (q.x / 1.7) if q.y > -0.2 else q.y, q.z * (1 - 0.04 * max(0.0, q.y + 0.2) / 0.3)))
    part(p, body, lambda c: "p_shade" if c.y < -0.36 else "p_base", "p")
    # wheel arches (dark) so the wheels read from the side
    for x in (-1.08, 1.08):
        for s in (-1, 1):
            a = E(f"arch_{x}{s}", V(x, wy + 0.02, s * 0.79), (0.39, 0.33, 0.06), seg=10, rings=4)
            bend(a, lambda q: V(q.x, max(q.y, wy - 0.06), q.z))
            part(p, a, "arch")
    # cabin: paint shell, a glass band all round, paint pillars and a roof cap
    cab_c = V(-0.22, 0.3, 0)
    cab = SE("car_cab", cab_c, (0.98, 0.3, 0.72), e=0.55, seg=14, rings=7)
    bend(cab, lambda q: V(q.x + (0.18 * max(0.0, q.y - 0.12) / 0.48 if q.x > cab_c.x else -0.06 * max(0.0, q.y - 0.12) / 0.48), q.y, q.z))
    part(p, cab, "p_base", "p")
    glass = SE("car_glass", cab_c + V(0.02, 0.02, 0), (0.99, 0.18, 0.735), e=0.55, seg=14, rings=5)
    bend(glass, lambda q: V(q.x + (0.18 * max(0.0, q.y - 0.12) / 0.48 if q.x > cab_c.x else -0.06 * max(0.0, q.y - 0.12) / 0.48), q.y, q.z))
    part(p, glass, lambda c: "glass_hi" if c.y > 0.38 and c.x > 0.2 else "glass", "g", smooth=70)
    roof = SE("car_roof", V(-0.3, 0.56, 0), (0.78, 0.075, 0.67), e=0.5, seg=12, rings=4)
    part(p, roof, "p_base", "p")
    for x, lean in ((0.6, -0.55), (-0.25, 0.0), (-1.05, 0.25)):  # A, B, C pillars
        for s in (-1, 1):
            part(p, T(f"pillar_{x}{s}", [V(x, 0.18, s * 0.73), V(x + lean * 0.35, 0.56, s * 0.66)], [0.045, 0.04], sides=6), "p_base", "p")
    # bumpers, grille "smile", plate
    for sx in (-1, 1):
        part(p, T(f"bumper_{sx}", [V(sx * 1.56, -0.36, -0.78), V(sx * 1.63, -0.36, -0.45), V(sx * 1.65, -0.36, 0.0), V(sx * 1.63, -0.36, 0.45), V(sx * 1.56, -0.36, 0.78)],
                  [0.08, 0.09, 0.09, 0.09, 0.08], sides=7), "trim", smooth=70)
        part(p, SE(f"plate_{sx}", V(sx * 1.69, -0.2, 0), (0.012, 0.07, 0.2), e=0.3, seg=6, rings=4), "plate")
    smile = T("grille", [V(1.63, -0.06, -0.3), V(1.66, -0.12, -0.15), V(1.67, -0.13, 0.0), V(1.66, -0.12, 0.15), V(1.63, -0.06, 0.3)],
              [0.035, 0.05, 0.055, 0.05, 0.035], sides=6)
    part(p, smile, "grille")
    # big friendly headlights ("eyes"), tail-lights, indicators
    for s in (-1, 1):
        lamp(p, f"head{s}", V(1.62, 0.0, s * 0.5), 0.15, "head")
        part(p, SE(f"tail{s}", V(-1.69, -0.06, s * 0.58), (0.04, 0.09, 0.16), e=0.4, seg=8, rings=5), "tail", "l", smooth=80)
        part(p, E(f"ind{s}", V(1.55, -0.22, s * 0.74), (0.05, 0.035, 0.05), seg=6, rings=4), "amber", "l")
        # side mirrors on little stalks
        part(p, T(f"stalk{s}", [V(0.55, 0.2, s * 0.72), V(0.5, 0.24, s * 0.84)], [0.022, 0.02], sides=5), "trim")
        mir = E(f"mirror{s}", V(0.48, 0.27, s * 0.86), (0.05, 0.07, 0.06), seg=8, rings=5)
        part(p, mir, "p_base", "p")
        part(p, E(f"mglass{s}", V(0.43, 0.27, s * 0.86), (0.012, 0.055, 0.045), seg=6, rings=4), "mirror", "g")
        # door line + handle
        part(p, T(f"door{s}", [V(0.45, -0.3, s * 0.84), V(0.45, 0.12, s * 0.79)], [0.008, 0.008], sides=4, caps=False), "trim")
        part(p, SE(f"handle{s}", V(0.1, 0.03, s * 0.82), (0.07, 0.018, 0.015), e=0.5, seg=6, rings=3), "trim_lt", "g")
    part(p, T("exhaust", [V(-1.5, -0.48, 0.45), V(-1.66, -0.49, 0.45)], [0.04, 0.042], sides=6), "chrome", "g")
    body_obj = finish(p, "car_body", root)
    # half-track 0.76: the tyre's outer face (0.88) stands proud of the tub (0.83) and the dark arch (0.85),
    # so the wheels and their spin read from the side
    wf = axle("car_wheel_front", root, V(1.08, wy, 0), R, W, 0.76, spokes=4)
    wr = axle("car_wheel_rear", root, V(-1.08, wy, 0), R, W, 0.76, spokes=4)
    return [body_obj, wf, wr]


# ─────────────────────────────── lorry ───────────────────────────────


def brand_panel(name, x0, x1, y0, y1, z, flip):
    """A thin decal quad on a cargo side, UVs = the whole brand image (read left-to-right from outside)."""
    bm = bmesh.new()
    vs = [bm.verts.new(G(x, y, z)) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    f = bm.faces.new(vs if not flip else vs[::-1])
    uv = bm.loops.layers.uv.new("UVMap")
    for loop in f.loops:
        q = Vector(sh.to_game(loop.vert.co))
        u = (q.x - x0) / (x1 - x0)
        loop[uv].uv = ((1 - u) if flip else u, (q.y - y0) / (y1 - y0))
    return sh.bm_to_obj(bm, name)


def build_lorry(root):
    hx, hy, hz = BOX["lorry"]
    ground = -hy
    p = []
    R, W = 0.43, 0.32
    wy = ground + R
    # chassis + side steps + fuel tank
    part(p, SE("chassis", V(0.0, -0.64, 0), (2.48, 0.13, 0.86), e=0.3, seg=8, rings=4), "chassis")
    for s in (-1, 1):
        part(p, SE(f"tank{s}", V(0.62, -0.66, s * 0.9), (0.38, 0.16, 0.14), e=0.6, seg=8, rings=4), "trim_lt", "g")
        part(p, SE(f"step{s}", V(1.55, -0.78, s * 0.98), (0.26, 0.04, 0.08), e=0.3, seg=8, rings=4), "step")
        for x in (-1.42, 1.75):  # mud flaps behind the wheels
            part(p, SE(f"flap{x}{s}", V(x - 0.55, -0.73, s * 0.86), (0.02, 0.22, 0.15), e=0.3, seg=4, rings=3), "mud")
    # chunky rounded cab
    cab_c = V(1.86, -0.07, 0)  # nose at x 2.52
    cab = SE("cab", cab_c, (0.66, 0.86, 1.03), e=0.42, seg=12, rings=7)
    bend(cab, lambda q: V(q.x - 0.12 * max(0.0, q.y - cab_c.y) / 0.86 if q.x > cab_c.x else q.x, q.y, q.z))  # sloped nose
    part(p, cab, lambda c: "p_shade" if c.y < -0.62 else "p_base", "p")
    part(p, SE("deflector", V(1.72, 0.85, 0), (0.58, 0.14, 0.95), e=0.45, seg=10, rings=4), "p_base", "p")
    ws = SE("windscreen", V(2.36, 0.3, 0), (0.12, 0.33, 0.9), e=0.45, seg=8, rings=4)
    bend(ws, lambda q: V(q.x - 0.1 * (q.y - 0.3) / 0.33, q.y, q.z))
    part(p, ws, lambda c: "glass_hi" if c.y > 0.45 else "glass", "g", smooth=70)
    for s in (-1, 1):
        part(p, SE(f"sidewin{s}", V(1.88, 0.3, s * 1.0), (0.38, 0.28, 0.05), e=0.45, seg=8, rings=4), "glass", "g", smooth=70)
        # big headlights, indicators, tail-lights
        lamp(p, f"lhead{s}", V(2.47, -0.42, s * 0.66), 0.16, "head")
        part(p, E(f"lind{s}", V(2.44, -0.16, s * 0.84), (0.05, 0.05, 0.07), seg=6, rings=4), "amber", "l")
        for k, (y, kind) in enumerate(((-0.55, "tail"), (-0.38, "amber"), (-0.22, "reverse"))):
            part(p, SE(f"ltail{s}{k}", V(-2.58, y, s * 0.82), (0.03, 0.07, 0.13), e=0.4, seg=8, rings=4), kind, "l", smooth=80)
        # mirrors on arms
        part(p, T(f"marm{s}", [V(2.25, 0.15, s * 0.98), V(2.32, 0.22, s * 1.05), V(2.3, 0.4, s * 1.06)], [0.025, 0.025, 0.025], sides=5), "trim")
        part(p, SE(f"mirror{s}", V(2.28, 0.42, s * 1.06), (0.05, 0.16, 0.06), e=0.5, seg=8, rings=4), "trim")
        part(p, SE(f"mglass{s}", V(2.33, 0.42, s * 1.06), (0.012, 0.13, 0.045), e=0.5, seg=6, rings=3), "mirror", "g")
    part(p, SE("lgrille", V(2.5, -0.3, 0), (0.05, 0.22, 0.4), e=0.35, seg=8, rings=5), "grille")
    for k in range(3):
        part(p, T(f"slat{k}", [V(2.54, -0.42 + k * 0.12, -0.36), V(2.54, -0.42 + k * 0.12, 0.36)], [0.018, 0.018], sides=4), "chrome", "g")
    part(p, T("lbumper", [V(2.36, -0.74, -0.98), V(2.48, -0.74, -0.7), V(2.5, -0.74, 0.0), V(2.48, -0.74, 0.7), V(2.36, -0.74, 0.98)],
              [0.1, 0.1, 0.1, 0.1, 0.1], sides=7), "trim", smooth=70)
    part(p, SE("lplate", V(2.6, -0.58, 0), (0.012, 0.08, 0.24), e=0.3, seg=6, rings=4), "plate")
    # cargo box with a paint stripe band, corner posts, rear doors and the brand decals
    cargo_c = V(-0.76, 0.24, 0)
    part(p, SE("cargo", cargo_c, (1.8, 0.88, 1.04), e=0.22, seg=12, rings=6), lambda c: "cargo_dk" if c.y > 1.05 else "cargo")
    part(p, SE("stripe", V(-0.76, -0.5, 0), (1.82, 0.12, 1.055), e=0.25, seg=12, rings=4), "p_base", "p")
    for x in (-2.56, 1.03):
        for s in (-1, 1):
            part(p, T(f"post{x}{s}", [V(x, -0.62, s * 1.035), V(x, 1.1, s * 1.035)], [0.035, 0.035], sides=5), "trim_lt", "g")
    part(p, T("doorline", [V(-2.575, -0.55, 0), V(-2.575, 1.05, 0)], [0.012, 0.012], sides=4), "trim")
    for s in (-1, 1):
        part(p, T(f"latch{s}", [V(-2.59, -0.35, s * 0.12), V(-2.59, 0.75, s * 0.12)], [0.02, 0.02], sides=5), "chrome", "g")
        part(p, brand_panel(f"brand{s}", -2.35, 0.82, -0.32, 0.82, s * 1.045, flip=(s < 0)), "", "b", smooth=10)
    body_obj = finish(p, "lorry_body", root)
    wf = axle("lorry_wheel_front", root, V(1.75, wy, 0), R, W, 0.82, spokes=0)
    wr1 = axle("lorry_wheel_rear", root, V(-1.0, wy, 0), R, W, 0.82, spokes=0)
    wr2 = axle("lorry_wheel_rear2", root, V(-1.88, wy, 0), R, W, 0.82, spokes=0)
    return [body_obj, wf, wr1, wr2]


# ─────────────────────────────── motorbike + rider ───────────────────────────────


def build_bike(root):
    hx, hy, hz = BOX["bike"]
    ground = -hy
    p = []
    R, W = 0.29, 0.13
    wy = ground + R
    fx, rx = 0.63, -0.62
    # sporty fairing + tank, tail, seat, engine, exhaust
    tank = SE("tank", V(0.12, 0.0, 0), (0.36, 0.15, 0.15), e=0.6, seg=14, rings=7)
    bend(tank, lambda q: V(q.x, q.y + 0.06 * (q.x - 0.12) / 0.36, q.z))
    part(p, tank, "p_base", "p")
    fairing = SE("fairing", V(0.48, 0.04, 0), (0.2, 0.2, 0.17), e=0.55, seg=12, rings=7)
    bend(fairing, lambda q: V(q.x + 0.08 * (q.y - 0.04) / 0.2, q.y, q.z))
    part(p, fairing, lambda c: "p_shade" if c.y < -0.05 else "p_base", "p")
    part(p, SE("screen", V(0.5, 0.25, 0), (0.06, 0.11, 0.13), e=0.6, seg=8, rings=5), "glass_hi", "g", smooth=70)
    tail = SE("tail", V(-0.5, 0.06, 0), (0.28, 0.07, 0.11), e=0.6, seg=10, rings=5)
    bend(tail, lambda q: V(q.x, q.y + 0.08 * max(0.0, -0.4 - q.x) / 0.38, q.z))
    part(p, tail, "p_base", "p")
    part(p, SE("seat", V(-0.28, 0.1, 0), (0.3, 0.045, 0.13), e=0.6, seg=10, rings=5), "seat")
    part(p, SE("engine", V(-0.02, -0.24, 0), (0.24, 0.15, 0.14), e=0.45, seg=10, rings=6), "engine")
    part(p, T("pipe", [V(0.15, -0.3, 0.12), V(-0.25, -0.38, 0.18), V(-0.7, -0.2, 0.17)], [0.035, 0.04, 0.05], sides=6), "chrome", "g")
    part(p, T("swingarm", [V(-0.05, -0.2, 0), V(rx, wy, 0.0)], [0.04, 0.035], sides=6), "trim")
    for s in (-1, 1):
        # front forks, handlebars + grips + levers, footpegs, mirrors
        part(p, T(f"fork{s}", [V(fx, wy, s * 0.08), V(0.47, 0.12, s * 0.08)], [0.025, 0.028], sides=6), "chrome", "g")
        part(p, T(f"bar{s}", [V(0.43, 0.2, 0), V(0.4, 0.23, s * 0.18), V(0.36, 0.24, s * 0.28)], [0.02, 0.02, 0.02], sides=5), "trim")
        part(p, T(f"grip{s}", [V(0.36, 0.24, s * 0.26), V(0.34, 0.245, s * 0.33)], [0.028, 0.028], sides=6), "seat")
        part(p, T(f"peg{s}", [V(-0.1, -0.3, s * 0.12), V(-0.1, -0.3, s * 0.22)], [0.018, 0.018], sides=4), "trim_lt", "g")
        part(p, T(f"mstalk{s}", [V(0.42, 0.24, s * 0.16), V(0.4, 0.36, s * 0.24)], [0.012, 0.012], sides=4), "trim")
        part(p, E(f"mhead{s}", V(0.4, 0.38, s * 0.25), (0.03, 0.035, 0.045), seg=6, rings=4), "trim")
        part(p, E(f"bind{s}", V(0.6, 0.02, s * 0.15), (0.035, 0.025, 0.03), seg=6, rings=3), "amber", "l")
    part(p, T("ffender", [V(fx + 0.22, wy + 0.08, 0), V(fx + 0.05, wy + 0.32, 0), V(fx - 0.2, wy + 0.24, 0)], [0.05, 0.06, 0.05], sides=6), "p_base", "p")
    lamp(p, "bhead", V(0.765, 0.05, 0), 0.085, "head", depth=0.04)  # sits proud of the raked fairing
    part(p, SE("btail", V(-0.78, 0.12, 0), (0.03, 0.035, 0.07), e=0.4, seg=6, rings=4), "tail", "l")
    part(p, SE("bplate", V(-0.79, -0.02, 0), (0.01, 0.055, 0.09), e=0.3, seg=6, rings=3), "plate")
    body_obj = finish(p, "bike_body", root)
    # wheels: thin, with a paint rim
    wf = []
    wheel(wf, "bf", V(fx, wy, 0), R, W, spokes=4)
    wf_obj = finish(wf, "bike_wheel_front", root, origin=V(fx, wy, 0))
    wr = []
    wheel(wr, "br", V(rx, wy, 0), R, W * 1.25, spokes=4)
    wr_obj = finish(wr, "bike_wheel_rear", root, origin=V(rx, wy, 0))
    # rider: a stylised helmeted rider, seated and leaning into the bars (origin at the hips)
    r = []
    hip = V(-0.3, 0.2, 0)
    sh_ = V(0.0, 0.58, 0)
    part(r, T("rtorso", [hip, V(-0.18, 0.4, 0), sh_], [0.15, 0.16, 0.15], sides=10), lambda c: "jacket_dk" if c.y < 0.26 else "jacket")
    part(r, T("rneck", [sh_, sh_ + V(0.06, 0.1, 0)], [0.06, 0.055], sides=6), "skin")
    head = sh_ + V(0.1, 0.21, 0)
    helmet = E("helmet", head, (0.165, 0.155, 0.15), seg=12, rings=8)
    part(r, helmet, lambda c: "p_dark" if c.y < head.y - 0.1 else "p_base", "p", smooth=80)
    visor = E("visor", head + V(0.04, -0.005, 0), (0.14, 0.07, 0.128), seg=10, rings=6)  # a clean band across the front
    part(r, visor, "visor", "g", smooth=80)
    part(r, T("hstripe", [head + V(0.02, 0.16, 0), head + V(-0.12, 0.08, 0), head + V(-0.16, -0.04, 0)], [0.025, 0.025, 0.02], sides=5), "p_dark", "p")
    for s in (-1, 1):
        shoulder = sh_ + V(-0.02, -0.03, s * 0.15)
        elbow = V(0.2, 0.36, s * 0.24)
        hand = V(0.35, 0.25, s * 0.3)
        part(r, T(f"rarm{s}", [shoulder, elbow, hand - V(0.03, -0.01, 0)], [0.06, 0.05, 0.045], sides=7), "jacket")
        part(r, E(f"rglove{s}", hand, (0.055, 0.045, 0.045), seg=7, rings=5), "glove")
        knee = V(0.1, 0.1, s * 0.2)
        ankle = V(-0.08, -0.25, s * 0.2)
        part(r, T(f"rthigh{s}", [hip + V(0, -0.03, s * 0.09), knee], [0.075, 0.065], sides=7), "jeans")
        part(r, T(f"rshin{s}", [knee, ankle], [0.06, 0.05], sides=7), "jeans")
        part(r, SE(f"rboot{s}", ankle + V(0.05, -0.04, 0), (0.1, 0.05, 0.055), e=0.5, seg=8, rings=4), "boot")
    rider = finish(r, "bike_rider", root, origin=hip)
    return [body_obj, wf_obj, wr_obj, rider]


BUILD = {"car": build_car, "lorry": build_lorry, "bike": build_bike}
VEH = {}
for vid, fn in BUILD.items():
    root = ddg.make_root(vid)
    PART_TRIS.clear()
    nodes = fn(root)
    for o in nodes:
        o.color = (*ddg.hex_to_linear_rgba(PREVIEW_PAINT[vid])[:3], 1.0)
    VEH[vid] = dict(root=root, nodes=nodes, heavy=sorted(PART_TRIS.items(), key=lambda kv: -kv[1])[:12])

# ─────────────────────────────── validate / save / export ───────────────────────────────
report = {"inside_out_parts": list(INSIDE_OUT)}
for vid, v in VEH.items():
    lo, hi = ddg.world_bounds(v["root"])
    mats = set()
    for o in v["nodes"]:
        mats |= {m.name for m in o.data.materials}
    report[vid] = {
        "tris": sum(tri_count(o) for o in v["nodes"]),
        "nodes": {o.name: tri_count(o) for o in v["nodes"]},
        "min": [round(lo.x, 3), round(lo.z, 3), round(-hi.y, 3)],
        "max": [round(hi.x, 3), round(hi.z, 3), round(-lo.y, 3)],
        "box": BOX[vid],
        "materials": sorted(mats),
        "primitives": sum(len(o.data.materials) for o in v["nodes"]),
        "heaviest": v["heavy"],
    }
ddg.save_blend(os.path.join(REPO, "art", "blender", "vehicles", "vehicles.blend"))
if globals().get("DDG_EXPORT", True):
    for vid, v in VEH.items():
        report[vid]["bytes"] = ddg.export_glb(v["root"], os.path.join(REPO, "src", "assets", "models", "vehicles", f"{vid}.glb"),
                                              meshopt=True, animations=False)
print("[DDG] vehicles:", report)
result = report
