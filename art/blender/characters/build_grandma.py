"""
DON'T DROP GRANDMA! — the signature Grandma character (asset id "grandma").

Reproducible build: models, colours (one atlas texture), rigs, shape keys and animation clips,
validates against the game spec and exports src/assets/models/characters/grandma.glb.

Spec (game axes, metres — see docs/ASSET_MANIFEST.md):
  * pivot = seat contact point; faces game -Z (Blender +Y)
  * head centre (0, 0.873, -0.013); feet/slippers at (±0.126, -0.22, -0.44)
  * fits the chair: hips within ±0.30 m, back stays in front of the backrest (z < 0.33)
  * separate "wig" mesh on its own "wig_root" bone (flies off in game); "slipper_held" on hand_R (hidden by the game)
  * face shape keys: Happy Angry Worried Terrified Surprised Sleepy Excited Sneeze (Neutral = basis)
  * eyelids ("lids_L"/"lids_R" meshes) on bones eyelid_L / eyelid_R (blinks never fight the shape keys)
  * clips: Idle_Seated Idle_Blink Brace Cheer Angry Sneeze Sleep WakeUp (30 fps)

Run in Blender:  exec(open(r"<repo>/art/blender/characters/build_grandma.py").read(), {"DDG_REPO": r"<repo>"})
Headless:        blender -b -P art/blender/characters/build_grandma.py -- <repo>
"""
import importlib
import math
import os
import random
import sys

import bmesh
import bpy
import mathutils
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
sys.path.insert(0, os.path.join(REPO, "art", "blender", "scripts"))
import ddg_pipeline as ddg

importlib.reload(ddg)
rng = random.Random(42)

HEAD_C = (0.0, 0.873, -0.013)  # game coords


def G(x, y, z):
    """Game (x, y-up, z-forward-is-minus) -> Blender (x, -z, y)."""
    return Vector((x, -z, y))


def H(x, y, z):
    """Head-relative game coords -> Blender."""
    return G(HEAD_C[0] + x, HEAD_C[1] + y, HEAD_C[2] + z)


def to_game(v):
    return (v.x, v.z, -v.y)


# ─────────────────────────────── colour atlas ───────────────────────────────
# 256×256: top half = 16×8 swatches of 16 px, bottom half = tiling floral dress pattern.
SW = {
    "skin": 0xF5C4A5, "skin_shade": 0xDCA285, "blush": 0xE07F78, "lip": 0xB5525E, "mouth": 0x5A2330,
    "tongue": 0xD9707A, "teeth": 0xFFF6EA, "eye_white": 0xFFFBF2, "pupil": 0x2A1B1F, "highlight": 0xFFFFFF,
    "brow": 0x7B6A76, "hair": 0xE6E0E4, "hair_shade": 0xB6A9B6, "hair_deep": 0x9C8FA0, "frame": 0x4E2F5C,
    "cardigan": 0x7A4A92, "cardigan_dark": 0x5E3874, "knit": 0x9C6DB0, "button": 0xF2BE4E, "ivory": 0xFFE9CF,
    "stocking": 0xF4D9C4, "slipper": 0xF07FA6, "slipper_pom": 0xFFD3E2, "slipper_sole": 0xC9577E,
    "bag": 0x8E3F55, "bag_clasp": 0xF2BE4E, "pin": 0xE8664F, "earring": 0xF2BE4E, "nail": 0xF1B3A8, "nose_tip": 0xF2A898,
}
SW_INDEX = {name: i for i, name in enumerate(SW)}


def swatch_uv(name):
    i = SW_INDEX[name]
    col, row = i % 16, i // 16
    return ((col + 0.5) / 16, 1 - (row + 0.5) / 4)  # 256x64 atlas: 16 x 4 swatches of 16 px


DRESS_TILE = 0.16  # metres per floral tile repeat


def _lin(h):
    return tuple(ddg.srgb_to_linear(((h >> s) & 255) / 255) for s in (16, 8, 0))


def build_atlas():
    """256x64 colour swatches (16 x 4 cells of 16 px)."""
    W, Hh = 256, 64
    img = bpy.data.images.new("grandma_atlas", W, Hh, alpha=False)
    px = [0.0] * (W * Hh * 4)
    for name, hexv in SW.items():
        i = SW_INDEX[name]
        col, row = i % 16, i // 16
        c = _lin(hexv)
        for yy in range(16):
            for xx in range(16):
                k = ((Hh - 1 - (row * 16 + yy)) * W + col * 16 + xx) * 4
                px[k : k + 4] = (*c, 1.0)
    img.pixels.foreach_set(px)
    img.pack()
    return img


def build_floral():
    """128x128 seamless floral tile for the dress (dusty rose, ivory flowers, butter centres, sage leaves)."""
    size = 128
    img = bpy.data.images.new("grandma_floral", size, size, alpha=False)
    px = [0.0] * (size * size * 4)

    def put(x, y, rgb):
        i = ((y % size) * size + (x % size)) * 4
        px[i : i + 4] = (*rgb, 1.0)

    base, petal, centre, leaf = _lin(0xD9667F), _lin(0xFFF0DD), _lin(0xF5C04F), _lin(0x8DB37A)
    for y in range(size):
        for x in range(size):
            put(x, y, base)
    r2 = random.Random(5)
    flowers = [(r2.randrange(0, 128), r2.randrange(0, 128)) for _ in range(9)]
    for fx, fy in flowers:
        for a in range(5):  # 5 round petals
            ang = a / 5 * math.tau + fx
            cx, cy = fx + math.cos(ang) * 5, fy + math.sin(ang) * 5
            for yy in range(-4, 5):
                for xx in range(-4, 5):
                    if xx * xx + yy * yy <= 12:
                        put(int(cx + xx), int(cy + yy), petal)
        for yy in range(-2, 3):
            for xx in range(-2, 3):
                if xx * xx + yy * yy <= 5:
                    put(fx + xx, fy + yy, centre)
        lx, ly = fx + 9, fy - 6  # one leaf
        for t in range(-4, 5):
            for w in range(-1, 2):
                put(int(lx + t), int(ly + t * 0.5 + w), leaf)
    img.pixels.foreach_set(px)
    img.pack()
    return img


def atlas_material(name, img, rough, metallic=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Linear"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    mat.diffuse_color = (0.8, 0.6, 0.6, 1)
    return mat


# ─────────────────────────────── mesh helpers ───────────────────────────────
PARTS = []  # (object, bone set, material key)


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bm_to_obj(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def ellipsoid(name, center, radii, seg=16, rings=10, deform=None):
    """UV ellipsoid in Blender coords; deform(local_unit_dir_game, pos_blender) -> new pos."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts:
        d = v.co.copy()
        p = Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2]))
        if deform:
            p = deform(Vector((d.x, d.z, -d.y)), p)
        v.co = p + center
    return bm_to_obj(bm, name)


def tube(name, points, radii, sides=10, caps=True):
    """Smooth tube through Blender points (skin-modifier-free): rings oriented along the path."""
    bm = bmesh.new()
    rings = []
    n = len(points)
    a = None
    prev_t = None
    for i, (p, r) in enumerate(zip(points, radii)):
        t = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
        if a is None:
            up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            a = t.cross(up).normalized()
        else:  # parallel transport: rotate the previous frame by the turn between tangents
            a = (prev_t.rotation_difference(t) @ a).normalized()
            a = (a - t * a.dot(t)).normalized()
        prev_t = t
        b = t.cross(a).normalized()
        rx, ry = (r, r) if not isinstance(r, tuple) else r
        rings.append([bm.verts.new(p + a * math.cos(k / sides * math.tau) * rx + b * math.sin(k / sides * math.tau) * ry) for k in range(sides)])
    for i in range(n - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    if caps:
        ends = ((rings[0], points[0] - (points[1] - points[0]).normalized() * radii[0] * 0.6),
                (rings[-1], points[-1] + (points[-1] - points[-2]).normalized() * radii[-1] * 0.6))
        for ring, tip in ends:
            c = bm.verts.new(tip)
            for k in range(sides):
                bm.faces.new((ring[k], ring[(k + 1) % sides], c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to_obj(bm, name)


def torus(name, center, axis, R, r, seg=20, sides=6, squash=(1, 1)):
    bm = bmesh.new()
    axis = axis.normalized()
    up = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    a = axis.cross(up).normalized()
    b = axis.cross(a).normalized()
    grid = []
    for i in range(seg):
        u = i / seg * math.tau
        ring_c = center + (a * math.cos(u) * squash[0] + b * math.sin(u) * squash[1]) * R
        out = (ring_c - center).normalized()
        grid.append([bm.verts.new(ring_c + out * math.cos(k / sides * math.tau) * r + axis * math.sin(k / sides * math.tau) * r) for k in range(sides)])
    for i in range(seg):
        for k in range(sides):
            bm.faces.new((grid[i][k], grid[i][(k + 1) % sides], grid[(i + 1) % seg][(k + 1) % sides], grid[(i + 1) % seg][k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to_obj(bm, name)


def rotate_local(obj, euler_deg, pivot):
    """Rotate mesh vertices about a pivot (Blender coords) — never about the world origin."""
    R = mathutils.Euler(tuple(math.radians(a) for a in euler_deg)).to_matrix()
    for v in obj.data.vertices:
        v.co = R @ (v.co - pivot) + pivot


def subdivide(obj, levels=1):
    mod = obj.modifiers.new("subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    apply_mods(obj)


def apply_mods(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    me.name = obj.name
    bpy.data.meshes.remove(old)


def paint(obj, swatch_fn):
    """Set every face's UVs to a swatch. swatch_fn: str or f(face_center_game) -> str | ('floral', u, v)."""
    me = obj.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    uv = me.uv_layers.active.data
    flag = me.attributes.get("is_floral") or me.attributes.new("is_floral", "INT", "FACE")
    for poly in me.polygons:
        c = to_game(obj.matrix_world @ poly.center)
        s = swatch_fn(c) if callable(swatch_fn) else swatch_fn
        flag.data[poly.index].value = 1 if isinstance(s, tuple) else 0
        for li in poly.loop_indices:
            if isinstance(s, tuple):  # floral: box-projected tiling UVs (the dress texture repeats)
                vco = to_game(obj.matrix_world @ me.vertices[me.loops[li].vertex_index].co)
                nx, ny, nz = (abs(a) for a in to_game(poly.normal))
                if ny >= nx and ny >= nz:
                    u, v = vco[0], vco[2]
                elif nx >= nz:
                    u, v = vco[2], vco[1]
                else:
                    u, v = vco[0], vco[1]
                uv[li].uv = (u / DRESS_TILE, v / DRESS_TILE)
            else:
                uv[li].uv = swatch_uv(s)
    return obj


def smooth(obj, angle=55):
    ddg.smooth(obj, angle)


def part(obj, bones, gloss=False):
    PARTS.append((obj, bones, gloss))
    return obj


def join_ordered(objs, name):
    """Merge meshes in list order (stable vertex order -> shape-key compatible); deletes the sources."""
    bm = bmesh.new()
    for o in objs:
        tmp = o.data.copy()
        tmp.transform(o.matrix_world)
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)
    return bm_to_obj(bm, name)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    return o


# ─────────────────────────────── build ───────────────────────────────
ddg.reset_scene()
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
root = ddg.make_root("grandma")
atlas = build_atlas()
MAT_MATTE = atlas_material("DDG_GrandmaAtlas", atlas, 0.78)
MAT_GLOSS = atlas_material("DDG_GrandmaGloss", atlas, 0.28, 0.15)
MAT_DRESS = atlas_material("DDG_GrandmaDress", build_floral(), 0.85)

# ── head: a soft pear with jowly cheeks, a high round forehead and a flatter back ──
def head_shape(d, p):
    x, y, z = d  # game unit dir
    s = Vector(p)
    # jowls: lower half wider and fuller
    low = max(0.0, -y)
    s.x *= 1.0 + 0.16 * low - 0.04 * max(0, y)
    # flatter back, rounder front
    s.y *= 0.9 if z > 0 else 1.0
    # cheek apples (front-low-sides)
    for side in (-1, 1):
        g = math.exp(-((x - side * 0.62) ** 2 + (y + 0.28) ** 2 + (z + 0.72) ** 2) / 0.09)
        s += Vector((side * 0.012, 0.02, -0.006)) * g
    # small soft chin
    gc = math.exp(-((x) ** 2 + (y + 0.82) ** 2 + (z + 0.5) ** 2) / 0.08)
    s += Vector((0, 0.012, -0.012)) * gc
    return s


head = ellipsoid("head", H(0, 0, 0), (0.212, 0.206, 0.222), seg=18, rings=14, deform=head_shape)
smooth(head, 180)
paint(head, "skin")
head_bvh = BVHTree.FromObject(head, bpy.context.evaluated_depsgraph_get())


def surface(x, y, out=0.0):
    """Head front surface point (Blender) at head-relative game (x, y), pushed `out` along the normal."""
    o = H(x, y, -0.5)
    hit, n, *_ = head_bvh.ray_cast(o, (H(x, y, 0.2) - o).normalized())
    if hit is None:
        return H(x, y, -0.2)
    return hit + n * out


def surface_side(x_sign, y, z, out=0.0):
    o = H(x_sign * 0.6, y, z)
    hit, n, *_ = head_bvh.ray_cast(o, (H(0, y, z) - o).normalized())
    return (hit + n * out) if hit else H(x_sign * 0.21, y, z)


# nose: a round, slightly upturned "potato" nose — the character's signature
NOSE_C = surface(0, -0.04, 0.022)
nose = ellipsoid("nose", NOSE_C, (0.056, 0.052, 0.05), seg=10, rings=8,
                 deform=lambda d, p: p + Vector((0, 0.01, 0.004)) * max(0, -d[1]))
rotate_local(nose, (-12, 0, 0), NOSE_C)
smooth(nose, 180)
paint(nose, lambda c: "skin_shade" if c[1] < HEAD_C[1] - 0.08 else ("nose_tip" if c[2] < HEAD_C[2] - 0.262 else "skin"))
# ears + earrings
ears = []
for s in (-1, 1):
    ec_ = surface_side(s, -0.02, 0.0, -0.004)
    e = ellipsoid(f"ear_{s}", ec_, (0.022, 0.04, 0.056), seg=8, rings=6)
    rotate_local(e, (0, s * -10, 0), ec_)
    ears.append(paint(e, "skin"))
    ring = torus(f"earring_{s}", surface_side(s, -0.08, -0.005, 0.01), Vector((1, 0, 0)), 0.016, 0.005, seg=10, sides=3)
    ears.append(paint(ring, "earring"))
# cheeks (blush) live on the face mesh for expressions
head_skin = join([head, nose, *ears], "head_skin")
smooth(head_skin, 180)
part(head_skin, ["head"])

# eyes: big, a bit bulgy (magnified through the glasses)
EYE = {s: (s * 0.082, 0.036) for s in (-1, 1)}
EYE_R = 0.05
eye_parts = []
eye_centres = {}
for s in (-1, 1):
    ex, ey = EYE[s]
    front = surface(ex, ey)
    centre = front + G(0, 0, 0.012)  # slightly inside the head
    eye_centres[s] = centre
    ball = ellipsoid(f"eye_{s}", centre, (EYE_R, EYE_R * 0.9, EYE_R * 1.05), seg=10, rings=6)
    paint(ball, "eye_white")
    pupil = ellipsoid(f"pupil_{s}", centre + G(s * -0.004, -0.004, -EYE_R * 0.93), (0.024, 0.006, 0.027), seg=10, rings=4)
    paint(pupil, "pupil")
    hl = ellipsoid(f"hl_{s}", centre + G(s * -0.012 + 0.01, 0.012, -EYE_R * 1.0), (0.008, 0.003, 0.008), seg=6, rings=3)
    paint(hl, "highlight")
    eye_parts += [ball, pupil, hl]
eyes = join(eye_parts, "eyes")
smooth(eyes, 180)
part(eyes, ["head"], gloss=True)

# eyelids (skin shells) — rest = open; lid bones rotate them closed
lid_objs = []
for s in (-1, 1):
    c = eye_centres[s]
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=EYE_R * 1.1)
    # keep the top cap (game +Y): Blender +Z
    for v in [v for v in bm.verts if v.co.z < -EYE_R * 0.15]:
        bm.verts.remove(v)
    for v in bm.verts:
        v.co = Matrix.Rotation(math.radians(62), 3, "X") @ v.co  # rolled back over the top: open lid
        v.co += c
    lid = bm_to_obj(bm, f"lids_{'L' if s < 0 else 'R'}")
    sol = lid.modifiers.new("thick", "SOLIDIFY")
    sol.thickness = 0.006
    apply_mods(lid)
    paint(lid, "skin")
    smooth(lid, 80)
    part(lid, ["eyelid_L" if s < 0 else "eyelid_R"])
    lid_objs.append(lid)

# glasses: round, slightly oversized, plum frames
frames = []
for s in (-1, 1):
    ex, ey = EYE[s]
    ring = torus(f"frame_{s}", surface(ex, ey, 0.03), G(0, 0, -1), 0.066, 0.0085, seg=16, sides=4, squash=(1.0, 0.92))
    frames.append(ring)
    # temple arm back to the ear
    p0 = surface(s * 0.148, 0.045, 0.022)
    p1 = surface_side(s, 0.05, -0.07, 0.012)
    p2 = surface_side(s, 0.02, 0.03, 0.006)
    frames.append(tube(f"temple_{s}", [p0, p1, p2], [0.006, 0.006, 0.006], sides=4))
frames.append(tube("bridge", [surface(-0.03, 0.05, 0.034), surface(0, 0.058, 0.036), surface(0.03, 0.05, 0.034)], [0.007] * 3, sides=4))
glasses = join(frames, "glasses")
paint(glasses, "frame")
smooth(glasses, 60)
part(glasses, ["head"], gloss=True)

# ── face (expression shape keys): brows, mouth, lips, cheeks ──
FACE_PARTS = {}  # name -> list of vertex indices in the joined face mesh


def brow_points(s, up=0.0, inner=0.0, tilt_in=0.0):
    pts = []
    for i in range(5):
        u = i / 4  # 0 inner -> 1 outer
        x = s * (0.035 + u * 0.095) - s * tilt_in
        y = 0.118 + up + math.sin(u * math.pi) * 0.018 + inner * (1 - u) ** 1.5
        pts.append(surface(x, y, 0.035 + 0.004 * math.sin(u * math.pi)))
    return pts


BROW_R = [0.012, 0.018, 0.02, 0.017, 0.011]
MOUTH_C = (0.0, -0.112)


def mouth_shape(w=1.0, h=1.0, curve=0.25, open_=0.0, oy=0.0, ow=1.0):
    """Returns dict of point lists for lips and inner mouth in head coords (x, y)."""
    W, Hh = 0.052 * w, 0.010 * h + 0.034 * open_
    outline = []
    for i in range(16):
        a = i / 16 * math.tau
        u = math.cos(a)
        x = MOUTH_C[0] + u * W * (ow if math.sin(a) < 0 else 1.0)
        y = MOUTH_C[1] + oy + math.sin(a) * Hh * (1.25 if math.sin(a) < 0 else 0.8) + curve * 0.03 * (u * u - 0.35)
        outline.append((x, y))
    return outline


def mouth_mesh(name, outline, inset, depth, sw):
    bm = bmesh.new()
    cx = sum(p[0] for p in outline) / len(outline)
    cy = sum(p[1] for p in outline) / len(outline)
    ring = [bm.verts.new(surface(x, y, depth)) for x, y in outline]
    centre = bm.verts.new(surface(cx, cy, depth - inset))
    for i in range(len(ring)):
        bm.faces.new((ring[i], ring[(i + 1) % len(ring)], centre))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = bm_to_obj(bm, name)
    paint(o, sw)
    return o


def cheek_mesh(s, up=0.0, scale=1.0):
    c = surface(s * 0.118, -0.062 + up, 0.006)
    o = ellipsoid(f"cheek_{s}", c, (0.04 * scale, 0.012, 0.03 * scale), seg=8, rings=6)
    # flatten onto the face
    paint(o, "blush")
    return o


def build_face_variant(tag, brows=(0, 0, 0), mouth=None, cheek_up=0.0, cheek_scale=1.0):
    """Builds all face parts for one expression; same topology every time (shape-key compatible)."""
    up, inner, tin = brows
    objs = []
    for s in (-1, 1):
        b = tube(f"{tag}_brow_{s}", brow_points(s, up, inner, tin), BROW_R, sides=7)
        paint(b, "brow")
        objs.append(b)
    m = mouth or {}
    outline = mouth_shape(**m)
    objs.append(mouth_mesh(f"{tag}_lips", [(x * 1.0, y) for x, y in outline], 0.0, 0.004, "lip"))
    inner_outline = [(MOUTH_C[0] + (x - MOUTH_C[0]) * 0.84, MOUTH_C[1] + (y - MOUTH_C[1]) * 0.7 + 0.0) for x, y in outline]
    objs.append(mouth_mesh(f"{tag}_mouth", inner_outline, 0.004, 0.006, "mouth"))
    for s in (-1, 1):
        objs.append(cheek_mesh(s, cheek_up, cheek_scale))
    return join_ordered(objs, f"face_{tag}")


EXPRESSIONS = {
    #               brows (up, inner, tilt_in)   mouth kwargs                                              cheeks
    "Neutral":   dict(brows=(0, 0, 0), mouth=dict(w=1.0, h=1.0, curve=0.45), cheek_up=0.0),
    "Happy":     dict(brows=(0.008, 0.006, 0), mouth=dict(w=1.3, h=1.2, curve=1.6, open_=0.25), cheek_up=0.014, cheek_scale=1.15),
    "Angry":     dict(brows=(-0.008, -0.032, 0.008), mouth=dict(w=0.95, h=0.9, curve=-1.2, open_=0.3, ow=1.1), cheek_up=-0.004),
    "Worried":   dict(brows=(0.004, 0.03, 0.004), mouth=dict(w=0.8, h=0.9, curve=-0.9, open_=0.12), cheek_up=0.0),
    "Terrified": dict(brows=(0.014, 0.03, 0.004), mouth=dict(w=1.1, h=1.2, curve=-0.6, open_=1.0, ow=1.2), cheek_up=-0.006),
    "Surprised": dict(brows=(0.022, 0.008, 0), mouth=dict(w=0.55, h=1.2, curve=0.0, open_=0.75), cheek_up=0.0),
    "Sleepy":    dict(brows=(-0.012, -0.004, 0), mouth=dict(w=0.6, h=1.0, curve=0.0, open_=0.18, oy=-0.004), cheek_up=-0.004),
    "Excited":   dict(brows=(0.018, 0.008, 0), mouth=dict(w=1.35, h=1.2, curve=1.4, open_=0.9), cheek_up=0.016, cheek_scale=1.2),
    "Sneeze":    dict(brows=(-0.004, -0.024, 0.01), mouth=dict(w=1.1, h=1.0, curve=-0.3, open_=0.7, oy=-0.006), cheek_up=0.016, cheek_scale=1.1),
}
face = build_face_variant("base", **EXPRESSIONS["Neutral"])
face.name = face.data.name = "face"
smooth(face, 80)
face.shape_key_add(name="Basis", from_mix=False)
for key, spec in EXPRESSIONS.items():
    if key == "Neutral":
        continue
    v = build_face_variant(key, **spec)
    assert len(v.data.vertices) == len(face.data.vertices), key
    sk = face.shape_key_add(name=key, from_mix=False)
    for i, vert in enumerate(v.data.vertices):
        sk.data[i].co = vert.co.copy()
    bpy.data.objects.remove(v, do_unlink=True)
part(face, ["head"])

# hair that stays on when the wig flies: a fluffy horseshoe fringe + one defiant curl on top
fr = []
for i in range(11):
    a = math.radians(-120 + i * 24)  # around the back from ear to ear
    x, z = math.sin(a) * 0.205, math.cos(a) * 0.19
    fr.append(H(x * 1.02, 0.015 + 0.012 * math.cos(a * 2), z * 1.05 + 0.005))
fringe = tube("fringe", fr, [0.028, 0.034, 0.038, 0.04, 0.042, 0.043, 0.042, 0.04, 0.038, 0.034, 0.028], sides=6)
curl_pts = [H(0.0, 0.2, 0.0)]
for i in range(1, 9):
    a = i * 0.8
    curl_pts.append(H(math.cos(a) * 0.025 * (1 - i / 12), 0.205 + i * 0.008, math.sin(a) * 0.025 * (1 - i / 12) - 0.01))
curl = tube("curl", curl_pts, [0.009 - i * 0.0007 for i in range(9)], sides=5)
bald_hair = join([fringe, curl], "bald_hair")
paint(bald_hair, lambda c: "hair")
smooth(bald_hair, 180)
part(bald_hair, ["head"])

# ── wig: big silver set, swept fringe, side puffs and an oversized bun with a coral hairpin ──
def cap_shape(d, p):
    x, y, z = d
    s = Vector(p)
    s += Vector((0, 0, 0.012)) * math.sin(x * 9) * max(0, y)  # soft waves
    return s


wig_parts = [ellipsoid("wig_cap", H(0, 0.075, 0.035), (0.238, 0.226, 0.205), seg=14, rings=10, deform=cap_shape)]
for i, (x, y, z, r) in enumerate([(-0.1, 0.24, -0.112, 0.058), (0.0, 0.255, -0.12, 0.062), (0.1, 0.242, -0.11, 0.056),
                                   (-0.185, 0.14, -0.075, 0.055), (0.185, 0.14, -0.075, 0.055)]):
    wig_parts.append(ellipsoid(f"wig_curl_{i}", H(x, y, z), (r * 1.1, r * 0.95, r), seg=7, rings=5))
for s in (-1, 1):
    wig_parts.append(ellipsoid(f"wig_puff_{s}", H(s * 0.2, 0.03, 0.04), (0.07, 0.085, 0.1), seg=7, rings=5))
bun = ellipsoid("wig_bun", H(0, 0.3, 0.06), (0.135, 0.12, 0.13), seg=12, rings=8,
                deform=lambda d, p: p * (1 + 0.05 * math.sin(math.atan2(d[0], d[2]) * 6)))
wig_parts.append(bun)
for o in wig_parts:
    paint(o, "hair")
wrap = torus("wig_bun_wrap", H(0, 0.215, 0.05), G(0, 1, 0.1), 0.115, 0.03, seg=14, sides=5)
paint(wrap, "hair_shade")
wig = join([*wig_parts, wrap], "wig")
smooth(wig, 180)
pin = join([tube("pin_a", [H(-0.16, 0.35, 0.06), H(0.16, 0.25, 0.08)], [0.009, 0.009], sides=6),
            tube("pin_b", [H(-0.14, 0.24, 0.1), H(0.15, 0.36, 0.03)], [0.009, 0.009], sides=6),
            ellipsoid("pin_ball_a", H(0.165, 0.248, 0.08), (0.017, 0.017, 0.017), seg=6, rings=4),
            ellipsoid("pin_ball_b", H(0.155, 0.362, 0.03), (0.017, 0.017, 0.017), seg=6, rings=4)], "wig_pin")
paint(pin, "pin")
wig = join([wig, pin], "wig")
part(wig, ["wig_root"])

# ── body ──
def torso_shape(d, p):
    x, y, z = d
    s = Vector(p)
    s.x *= 1.0 - 0.22 * max(0, y) ** 1.5 + 0.06 * max(0, -y)  # narrow shoulders, wide hips
    s.y *= 1.0 - 0.15 * max(0, y)  # thinner at the shoulders (depth)
    s.z -= 0.03 * max(0, y)  # rounded, slightly dropped shoulders
    if z < 0:
        s.y *= 1.0 + 0.08 * max(0, 0.4 - abs(y))  # soft round tummy
    return s


torso = ellipsoid("torso", G(0, 0.37, 0.03), (0.25, 0.195, 0.285), seg=16, rings=12, deform=torso_shape)
# slight forward hunch: the upper back curves forward (game -Z = Blender +Y)
for v in torso.data.vertices:
    v.co.y += 0.05 * max(0, v.co.z - 0.45)


def torso_colour(c):
    x, y, z = c
    if z < -0.08 and y > 0.36 and abs(x) < 0.03 + (y - 0.36) * 0.55:
        return ("floral", None)  # dress showing in the V neck
    if y < 0.17:
        return "knit"  # ribbed hem
    return "cardigan"


paint(torso, torso_colour)
smooth(torso, 180)
# hem ribs (knitted look) and button band
buttons = []
for i, y in enumerate((0.28, 0.35, 0.42)):
    pt = None
    o = G(0.0, y, -0.6)
    torso_bvh = BVHTree.FromObject(torso, bpy.context.evaluated_depsgraph_get())
    hit, n, *_ = torso_bvh.ray_cast(o, Vector((0, -1, 0)))
    pt = hit + n * 0.008 if hit else G(0, y, -0.25)
    b = ellipsoid(f"button_{i}", pt, (0.018, 0.008, 0.018), seg=6, rings=3)
    paint(b, "button")
    buttons.append(b)
# collar: two rounded ivory flaps
collar = []
for s in (-1, 1):
    cc_ = G(s * 0.065, 0.585, -0.115)
    c = ellipsoid(f"collar_{s}", cc_, (0.075, 0.05, 0.016), seg=10, rings=5)
    rotate_local(c, (35, s * -14, s * -18), cc_)
    paint(c, "ivory")
    collar.append(c)
neck = tube("neck", [G(0, 0.56, 0.01), G(0, 0.72, -0.005)], [0.088, 0.082], sides=10)
paint(neck, "skin")
upper = join([torso, *buttons, *collar, neck], "body_upper")
smooth(upper, 180)
part(upper, ["hips", "spine", "chest", "neck"])

# lap / skirt over the thighs, shins in stockings, fluffy slippers
def skirt_shape(d, p):
    x, y, z = d
    s = Vector(p)
    if z < 0:  # drape over the knees
        s.z -= 0.05 * max(0, -y)  # Blender z = game y: hem hangs down at the front
    return s


skirt = ellipsoid("skirt", G(0, 0.085, -0.17), (0.27, 0.255, 0.12), seg=16, rings=10, deform=skirt_shape)
FLORAL_LAP = ("floral", None)
paint(skirt, FLORAL_LAP)
smooth(skirt, 180)
hem = []
for s in (-1, 1):
    hem.append(ellipsoid(f"knee_{s}", G(s * 0.12, 0.04, -0.36), (0.085, 0.085, 0.07), seg=6, rings=5))
for h_ in hem:
    paint(h_, FLORAL_LAP)
legs = []
for s in (-1, 1):
    shin = tube(f"shin_{s}", [G(s * 0.122, 0.02, -0.38), G(s * 0.125, -0.08, -0.4), G(s * 0.126, -0.17, -0.41)], [0.048, 0.044, 0.038], sides=8)
    paint(shin, "stocking")
    slipper = ellipsoid(f"slipper_{s}", G(s * 0.128, -0.215, -0.445), (0.068, 0.11, 0.052), seg=10, rings=8,
                        deform=lambda d, p: p + Vector((0, 0, 0.012)) * max(0, -d[2]))
    paint(slipper, lambda c: "slipper_sole" if c[1] < -0.245 else "slipper")
    pom = ellipsoid(f"pom_{s}", G(s * 0.128, -0.175, -0.515), (0.038, 0.034, 0.036), seg=6, rings=4,
                    deform=lambda d, p: p * (1 + 0.12 * math.sin(d[0] * 11) * math.sin(d[1] * 9)))
    paint(pom, "slipper_pom")
    legs += [shin, slipper, pom]
lower = join([skirt, *hem, *legs], "body_lower")
smooth(lower, 180)
part(lower, ["hips", "thigh_L", "thigh_R", "shin_L", "shin_R", "foot_L", "foot_R"])

# handbag on the lap (her pride and joy)
bag = ellipsoid("bag", G(0.0, 0.215, -0.235), (0.1, 0.045, 0.07), seg=10, rings=6,
                deform=lambda d, p: p + Vector((0, 0, -0.012)) * max(0, -d[1]))
paint(bag, "bag")
strap = torus("bag_strap", G(0.0, 0.27, -0.235), G(0, 0, 1), 0.06, 0.008, seg=10, sides=4, squash=(1.0, 0.75))
paint(strap, "bag")
clasp = ellipsoid("bag_clasp", G(0.0, 0.26, -0.282), (0.022, 0.012, 0.01), seg=6, rings=4)
paint(clasp, "bag_clasp")
handbag = join([bag, strap, clasp], "handbag")
smooth(handbag, 60)
part(handbag, ["hips"])

# arms: cardigan sleeves with knit cuffs, chunky hands resting on the handbag
ARM = {}
arm_objs = []
for s in (-1, 1):
    sh = G(s * 0.2, 0.56, 0.035)
    el = G(s * 0.27, 0.36, 0.005)
    wr = G(s * 0.16, 0.27, -0.17)
    ARM[s] = (sh, el, wr)
    sleeve = tube(f"sleeve_{s}", [sh, sh.lerp(el, 0.5) + G(s * 0.012, 0, 0), el, el.lerp(wr, 0.55), wr],
                  [0.074, 0.07, 0.064, 0.058, 0.055], sides=10)
    paint(sleeve, "cardigan")
    cuff = tube(f"cuff_{s}", [wr - (wr - el).normalized() * 0.03, wr + (wr - el).normalized() * 0.012], [0.06, 0.058], sides=10)
    paint(cuff, "knit")
    # hand: palm + thumb + 3 chunky fingers curled over the bag
    d = (wr - el).normalized()
    side = G(-s, 0, 0)
    palm_c = wr + d * 0.05
    palm = ellipsoid(f"palm_{s}", palm_c, (0.042, 0.05, 0.03), seg=8, rings=6)
    pieces = [palm]
    for k in range(3):
        base = palm_c + d * 0.035 + side * (0.024 - k * 0.024) * 1.0
        tip = base + d * 0.035 + G(0, -0.025, 0)
        pieces.append(tube(f"finger_{s}_{k}", [base, base.lerp(tip, 0.5) + G(0, 0.004, 0), tip], [0.015, 0.014, 0.012], sides=5))
    tb = palm_c + side * 0.035 + G(0, 0.01, 0)
    pieces.append(tube(f"thumb_{s}", [tb, tb + side * 0.02 + d * 0.025 + G(0, 0.012, 0)], [0.015, 0.012], sides=5))
    hand = join(pieces, f"hand_{s}")
    paint(hand, "skin")
    smooth(hand, 180)
    arm_objs += [sleeve, cuff, hand]
arms = join(arm_objs, "arms")
smooth(arms, 180)
part(arms, ["chest", "shoulder_L", "upperarm_L", "forearm_L", "hand_L", "shoulder_R", "upperarm_R", "forearm_R", "hand_R"])

# tantrum slipper (held in the right hand, hidden until the game shows it)
sh_s = ellipsoid("slipper_held_body", ARM[1][2] + G(0.03, 0.0, -0.11), (0.06, 0.11, 0.045), seg=10, rings=6)
paint(sh_s, "slipper")
sh_p = ellipsoid("slipper_held_pom", ARM[1][2] + G(0.03, 0.035, -0.19), (0.032, 0.03, 0.03), seg=6, rings=4)
paint(sh_p, "slipper_pom")
slipper_held = join([sh_s, sh_p], "slipper_held")
smooth(slipper_held, 70)
part(slipper_held, ["hand_R"])

# ─────────────────────────────── rig ───────────────────────────────
BONES = [
    # name, head(game), tail(game), parent
    ("hips", (0, 0.02, 0.05), (0, 0.18, 0.05), None),
    ("spine", (0, 0.18, 0.05), (0, 0.40, 0.045), "hips"),
    ("chest", (0, 0.40, 0.045), (0, 0.60, 0.02), "spine"),
    ("neck", (0, 0.60, 0.02), (0, 0.74, -0.005), "chest"),
    ("head", (0, 0.74, -0.005), (0, 1.02, -0.013), "neck"),
    ("wig_root", HEAD_C, (HEAD_C[0], HEAD_C[1] + 0.15, HEAD_C[2]), "head"),
]
for s, side in ((-1, "L"), (1, "R")):
    sh, el, wr = (to_game(v) for v in ARM[s])
    hand_tip = to_game(ARM[s][2] + (ARM[s][2] - ARM[s][1]).normalized() * 0.11)
    ec = to_game(eye_centres[s])
    BONES += [
        (f"eyelid_{side}", ec, (ec[0], ec[1], ec[2] - 0.05), "head"),
        (f"shoulder_{side}", (s * 0.05, 0.56, 0.03), sh, "chest"),
        (f"upperarm_{side}", sh, el, f"shoulder_{side}"),
        (f"forearm_{side}", el, wr, f"upperarm_{side}"),
        (f"hand_{side}", wr, hand_tip, f"forearm_{side}"),
        (f"thigh_{side}", (s * 0.12, 0.07, -0.02), (s * 0.122, 0.06, -0.37), "hips"),
        (f"shin_{side}", (s * 0.122, 0.06, -0.37), (s * 0.126, -0.17, -0.41), f"thigh_{side}"),
        (f"foot_{side}", (s * 0.126, -0.17, -0.41), (s * 0.128, -0.22, -0.53), f"shin_{side}"),
    ]

arm_data = bpy.data.armatures.new("grandma_rig")
rig = link(bpy.data.objects.new("grandma_rig", arm_data))
rig.parent = root
bpy.context.view_layer.objects.active = rig
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
for name, h, t, parent in BONES:
    eb = arm_data.edit_bones.new(name)
    eb.head = G(*h)
    eb.tail = G(*t)
    eb.roll = 0.0
    if parent:
        eb.parent = arm_data.edit_bones[parent]
        eb.use_connect = False
bpy.ops.object.mode_set(mode="OBJECT")
arm_data.display_type = "STICK"
for b in arm_data.bones:
    b.use_deform = True


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length


for obj, bones, gloss in PARTS:
    obj.data.materials.clear()
    obj.data.materials.append(MAT_GLOSS if gloss else MAT_MATTE)
    flag = obj.data.attributes.get("is_floral")
    if flag and any(d.value for d in flag.data):
        obj.data.materials.append(MAT_DRESS)
        for poly in obj.data.polygons:
            poly.material_index = 1 if flag.data[poly.index].value else 0
    if flag:
        obj.data.attributes.remove(flag)
    for b in bones:
        obj.vertex_groups.new(name=b)
    segs = {b: (arm_data.bones[b].head_local.copy(), arm_data.bones[b].tail_local.copy()) for b in bones}
    for v in obj.data.vertices:
        p = obj.matrix_world @ v.co
        if len(bones) == 1:
            obj.vertex_groups[bones[0]].add([v.index], 1.0, "REPLACE")
            continue
        ds = sorted(((seg_dist(p, *segs[b]), b) for b in bones))[:2]
        w = [1.0 / (d + 0.01) ** 4 for d, _ in ds]
        tot = sum(w)
        for (d, b), wi in zip(ds, w):
            if wi / tot > 0.02:
                obj.vertex_groups[b].add([v.index], wi / tot, "REPLACE")
    obj.parent = rig
    obj.matrix_parent_inverse = rig.matrix_world.inverted()
    mod = obj.modifiers.new("rig", "ARMATURE")
    mod.object = rig

# ─────────────────────────────── animation ───────────────────────────────
FPS = 30
pose = rig.pose
for pb in pose.bones:
    pb.rotation_mode = "QUATERNION"


def rot_game(bone, axis_game, deg):
    """Quaternion for `bone` = rotate by deg about an axis given in game (armature) space."""
    ax = G(*axis_game).normalized()
    R = Quaternion(ax, math.radians(deg))
    rest = arm_data.bones[bone].matrix_local.to_quaternion()
    return rest.inverted() @ R @ rest


def combine(bone, *rots):
    q = Quaternion()
    for axis, deg in rots:
        q = rot_game(bone, axis, deg) @ q
    return q


X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
ALL_BODY = [b for b in arm_data.bones.keys() if not b.startswith("eyelid_") and b != "wig_root"]


def make_action(name, frames, pose_fn, bones):
    """pose_fn(t in 0..1, frame) -> {bone: (quat, loc_game|None)}; keys only the bones the clip moves
    (intersected with `bones`), every 2 frames — sparse clips can be layered in the game."""
    act = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = act
    for f in list(range(0, frames + 1, 2)) + ([frames] if frames % 2 else []):
        t = f / frames
        p = pose_fn(t, f)
        for b in [b for b in bones if b in p]:
            pb = pose.bones[b]
            q, loc = p.get(b, (Quaternion(), None))
            pb.rotation_quaternion = q
            pb.location = (0, 0, 0)
            if loc is not None:
                rest = arm_data.bones[b].matrix_local.to_3x3()
                pb.location = rest.inverted() @ G(*loc)
            pb.keyframe_insert("rotation_quaternion", frame=f + 1)
            if loc is not None:
                pb.keyframe_insert("location", frame=f + 1)
    act.use_fake_user = True
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, act)
    strip.name = name
    track.mute = True
    rig.animation_data.action = None
    for pb in pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = (0, 0, 0)
    return act


def S(t, n=1, ph=0.0):
    return math.sin((t * n + ph) * math.tau)


def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def base_arms(s_):
    return {}


def idle(t, f):
    return {
        "spine": (combine("spine", (X, 1.2 * S(t, 2))), None),
        "chest": (combine("chest", (X, 1.5 * S(t, 2, 0.15))), None),
        "head": (combine("head", (Y, 6 * S(t, 1)), (Z, 3 * S(t, 1, 0.3)), (X, -2 + 2 * S(t, 2, 0.4))), None),
        "neck": (combine("neck", (Y, 2 * S(t, 1, 0.1))), None),
        "upperarm_L": (combine("upperarm_L", (X, 2 * S(t, 2, 0.2))), None),
        "upperarm_R": (combine("upperarm_R", (X, 2 * S(t, 2, 0.25))), None),
        "hand_R": (combine("hand_R", (X, 6 * max(0, S(t, 4)))), None),  # finger-drum on the bag
    }


def blink(t, f):
    k = math.sin(t * math.pi)
    return {"eyelid_L": (combine("eyelid_L", (X, -88 * k)), None), "eyelid_R": (combine("eyelid_R", (X, -88 * k)), None)}


def brace(t, f):
    tr = 1.5 * S(t, 8)
    p = {
        "spine": (combine("spine", (X, -6)), None),
        "chest": (combine("chest", (X, -8 + tr * 0.5)), None),
        "neck": (combine("neck", (X, 10)), None),
        "head": (combine("head", (X, 6), (Z, tr), (Y, 4 * S(t, 2))), None),
        "hips": (Quaternion(), (0, -0.005 * abs(S(t, 4)), 0)),
    }
    for s_, side in ((-1, "L"), (1, "R")):
        p[f"shoulder_{side}"] = (combine(f"shoulder_{side}", (Z, s_ * 12)), None)
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (Z, s_ * 38), (X, -12 + tr)), None)  # out to the poles
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (Z, s_ * -20), (X, 10)), None)
        p[f"hand_{side}"] = (combine(f"hand_{side}", (X, -35)), None)  # gripping
        p[f"thigh_{side}"] = (combine(f"thigh_{side}", (X, 6)), None)
        p[f"shin_{side}"] = (combine(f"shin_{side}", (X, -14 + tr)), None)  # feet tucked up
    return p


def cheer(t, f):
    w = S(t, 2)
    p = {
        "hips": (Quaternion(), (0, 0.025 * abs(S(t, 2)), 0)),
        "chest": (combine("chest", (X, 6), (Y, 5 * w)), None),
        "head": (combine("head", (X, 10), (Z, 8 * w)), None),
    }
    for s_, side in ((-1, "L"), (1, "R")):
        ph = 0 if s_ < 0 else 0.5
        p[f"shoulder_{side}"] = (combine(f"shoulder_{side}", (Z, s_ * 18)), None)
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (Z, s_ * (158 + 10 * S(t, 2, ph))), (X, -10)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (Z, s_ * (25 * S(t, 2, ph)))), None)
        p[f"hand_{side}"] = (combine(f"hand_{side}", (Y, s_ * 30 * S(t, 4, ph))), None)
        p[f"shin_{side}"] = (combine(f"shin_{side}", (X, 20 * S(t, 2, ph))), None)  # happy kicks
    return p


def angry(t, f):
    sh = S(t, 3)
    return {
        "spine": (combine("spine", (X, -5)), None),
        "chest": (combine("chest", (X, -6), (Y, 6 * sh)), None),
        "head": (combine("head", (Y, 10 * S(t, 3, 0.25)), (X, -6)), None),
        "shoulder_R": (combine("shoulder_R", (Z, 20)), None),
        "upperarm_R": (combine("upperarm_R", (Z, 150), (X, -20 + 25 * sh)), None),  # fist/slipper up and shaking
        "forearm_R": (combine("forearm_R", (X, -30 + 35 * S(t, 3, 0.2))), None),
        "hand_R": (combine("hand_R", (X, 20 * S(t, 3, 0.4))), None),
        "upperarm_L": (combine("upperarm_L", (Z, -25), (X, 10)), None),  # hand on hip
        "forearm_L": (combine("forearm_L", (Z, 40)), None),
        "shin_L": (combine("shin_L", (X, 12 * max(0, S(t, 3)))), None),  # foot stomp
    }


def sneeze(t, f):
    wind = ease(t / 0.55)  # build-up
    snap = ease((t - 0.55) / 0.08)  # ACHOO
    settle = ease((t - 0.7) / 0.3)
    back = wind * (1 - snap)
    fwd = snap * (1 - settle)
    return {
        "chest": (combine("chest", (X, 10 * back - 16 * fwd)), None),
        "neck": (combine("neck", (X, 14 * back - 18 * fwd)), None),
        "head": (combine("head", (X, 16 * back - 22 * fwd), (Y, 4 * S(t * 3, 4) * back)), None),
        "shoulder_L": (combine("shoulder_L", (Z, -10 * back)), None),
        "shoulder_R": (combine("shoulder_R", (Z, 10 * back)), None),
        "upperarm_L": (combine("upperarm_L", (X, -30 * back - 10 * fwd)), None),
        "upperarm_R": (combine("upperarm_R", (X, -30 * back - 10 * fwd)), None),
        "hips": (Quaternion(), (0, 0.02 * fwd, 0)),
    }


def sleep_pose(t, f, k=1.0):
    br = S(t, 1)
    return {
        "spine": (combine("spine", (X, -6 * k + 1.5 * br)), None),
        "chest": (combine("chest", (X, -8 * k + 2 * br)), None),
        "neck": (combine("neck", (X, -14 * k)), None),
        "head": (combine("head", (X, -16 * k), (Z, 18 * k + 2 * br)), None),
        "eyelid_L": (combine("eyelid_L", (X, -90 * k)), None),
        "eyelid_R": (combine("eyelid_R", (X, -90 * k)), None),
        "upperarm_L": (combine("upperarm_L", (Z, 4 * k)), None),
        "upperarm_R": (combine("upperarm_R", (Z, -4 * k)), None),
    }


def wake(t, f):
    k = 1 - ease(t / 0.25)
    jolt = math.exp(-((t - 0.3) / 0.08) ** 2)
    p = sleep_pose(0, 0, k)
    p["head"] = (combine("head", (X, -16 * k + 14 * jolt), (Z, 18 * k), (Y, 12 * jolt * S(t, 3))), None)
    p["shoulder_L"] = (combine("shoulder_L", (Z, -14 * jolt)), None)
    p["shoulder_R"] = (combine("shoulder_R", (Z, 14 * jolt)), None)
    p["hips"] = (Quaternion(), (0, 0.03 * jolt, 0))
    return p


LIDS = ["eyelid_L", "eyelid_R"]
make_action("Idle_Seated", 120, idle, ALL_BODY)
make_action("Idle_Blink", 8, blink, LIDS)
make_action("Brace", 30, brace, ALL_BODY)
make_action("Cheer", 36, cheer, ALL_BODY)
make_action("Angry", 30, angry, ALL_BODY)
make_action("Sneeze", 48, sneeze, ALL_BODY)
make_action("Sleep", 90, sleep_pose, ALL_BODY + LIDS)
make_action("WakeUp", 36, wake, ALL_BODY + LIDS)
bpy.context.scene.frame_set(1)

# ─────────────────────────────── validate / save / export ───────────────────────────────
report = ddg.validate(root, size_game=SIZE_GAME, tol=0.05) if "SIZE_GAME" in globals() else None
lo, hi = ddg.world_bounds(root)
size = hi - lo
tris = 0
for o in root.children_recursive:
    if o.type == "MESH":
        o.data.calc_loop_triangles()
        tris += len(o.data.loop_triangles)
out = {"size_game": [round(size.x, 3), round(size.z, 3), round(size.y, 3)],
       "min_game": [round(lo.x, 3), round(lo.z, 3), round(-hi.y, 3)],
       "max_game": [round(hi.x, 3), round(hi.z, 3), round(-lo.y, 3)],
       "triangles": tris, "meshes": [o.name for o in rig.children],
       "shape_keys": [k.name for k in face.data.shape_keys.key_blocks]}
if globals().get("DDG_EXPORT", True):
    ddg.save_blend(os.path.join(REPO, "art", "blender", "characters", "grandma.blend"))
    out["bytes"] = ddg.export_glb(root, os.path.join(REPO, "src", "assets", "models", "characters", "grandma.glb"), meshopt=True)
print("[DDG] grandma:", out)
result = out
