"""
DON'T DROP GRANDMA! — the four playable carriers (asset ids "carrier_0" … "carrier_3") and their
shared animation set ("carrier_anims").

  carrier_0  Red     "The Overconfident One"  athletic V-shape, red hoodie, shorts, high-tops, swept quiff, smirk
  carrier_1  Blue    "The Overthinker"         tall and slender, blue sweater with a shirt collar, big round
                                               glasses, ginger curls, worried brows, hunched shoulders
  carrier_2  Green   "The Strong One"          stocky barrel chest, broad shoulders, green tee, cap, beard, big grin
  carrier_3  Yellow  "The Energetic One"       sporty, yellow track jacket with stripes, leggings, runners,
                                               high bouncing ponytail, open-mouthed grin

Spec (game axes, metres; see docs/ASSET_MANIFEST.md and tuning.player):
  * pivot = CAPSULE CENTRE (capsule radius 0.32, half-height 0.45): feet on y = -0.77; faces -Z (Blender +Y)
  * shared skeleton (same bone names, rest orientations, hip height and root for all four):
      root > pelvis > spine > chest > neck > head
                      chest > shoulder_L/R > upperarm_L/R > forearm_L/R > hand_L/R
             pelvis > thigh_L/R > shin_L/R > foot_L/R          (L = character's left = game -X)
    Only bone LENGTHS and shoulder/hip widths differ per character; every limb bone points the same
    way at rest (arms hang 10° out, legs straight down, feet forward), so one clip set drives all four.
    Clips move `root` (its rest is the origin) for every translation; other bones only rotate.
    carrier_3 adds one extra bone, `ponytail` (child of head), swung procedurally by the game.
  * materials: DDG_CarrierAtlas (matte), DDG_CarrierGloss (eyes, glasses), DDG_TeamColor (grey atlas;
    the game multiplies it by the player's team colour, per instance). One skinned mesh per carrier.
  * clips (30 fps, in place) in src/assets/animations/carrier_anims.glb, shared by all four:
      Idle Walk Run Jump Land Grab Release Carry_Idle Carry_Walk Carry_Run Brace Stumble Fall Recover

Run in Blender:  exec(open(r"<repo>/art/blender/characters/build_carriers.py").read(), {"DDG_REPO": r"<repo>"})
Headless:        blender -b -P art/blender/characters/build_carriers.py -- <repo>
"""
import importlib
import math
import os
import sys

import bmesh
import bpy
from mathutils import Quaternion, Vector

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
sys.path.insert(0, os.path.join(REPO, "art", "blender", "scripts"))
import ddg_pipeline as ddg
import ddg_shapes as sh

importlib.reload(ddg)
importlib.reload(sh)

G = sh.G
V = lambda x, y, z: Vector((x, y, z))  # noqa: E731  (game coords)

GROUND = -0.77
HIP_Y, KNEE_Y, ANKLE_Y = -0.17, -0.445, -0.69
ARM_ANGLE = math.radians(10)
TEAM = [0xE6463C, 0x3C7EE6, 0x3CBF5A, 0xF2C230]  # PLAYER_COLOURS in Simulation.ts

# ── per-character proportions (bone layout) ──
SPECS = [
    dict(id="carrier_0", name="Red", hip_x=0.095, chest_base=0.07, sh_y=0.205, sh_x=0.205, chest_top=0.25, neck_top=0.31,
         head_c=V(0, 0.45, -0.005), head_r=(0.172, 0.182, 0.165), ua=0.23, fa=0.22, skin="skin0", hair="hair0"),
    dict(id="carrier_1", name="Blue", hip_x=0.082, chest_base=0.08, sh_y=0.225, sh_x=0.172, chest_top=0.27, neck_top=0.365,
         head_c=V(0, 0.505, -0.035), head_r=(0.156, 0.176, 0.152), ua=0.245, fa=0.235, skin="skin1", hair="hair1"),
    dict(id="carrier_2", name="Green", hip_x=0.12, chest_base=0.05, sh_y=0.185, sh_x=0.25, chest_top=0.235, neck_top=0.27,
         head_c=V(0, 0.405, -0.005), head_r=(0.175, 0.17, 0.165), ua=0.23, fa=0.22, skin="skin2", hair="hair2"),
    dict(id="carrier_3", name="Yellow", hip_x=0.09, chest_base=0.06, sh_y=0.19, sh_x=0.182, chest_top=0.235, neck_top=0.3,
         head_c=V(0, 0.44, -0.008), head_r=(0.166, 0.176, 0.16), ua=0.225, fa=0.215, skin="skin3", hair="hair3"),
]

SWATCHES = {
    # skin, hair
    "skin0": 0xB8774F, "skin1": 0xF2CBA6, "skin2": 0x8E5838, "skin3": 0xD9A274,
    "blush0": 0xC9805A, "blush1": 0xF2A890, "blush2": 0x8F5039, "blush3": 0xE89880,
    "hair0": 0x2A1B15, "hair1": 0xC96E34, "hair2": 0x33241A, "hair3": 0x6A3A22,
    "hair0_hi": 0x4A3226, "hair1_hi": 0xE08C4C, "hair2_hi": 0x3C2A20, "hair3_hi": 0x8C5232,
    # face
    "eye": 0xFFFBF2, "pupil": 0x221D1C, "iris0": 0x5A3A22, "iris1": 0x4E7A3C, "iris2": 0x3A2618, "iris3": 0x6A4A2A,
    "mouth": 0x5A2026, "teeth": 0xFFF7EA, "tongue": 0xE0646C, "lip": 0x9A4A44, "spark": 0xFFFFFF,
    # clothes
    "shorts": 0x3A3E48, "shorts_dk": 0x2C2F37, "khaki": 0xC8B184, "khaki_dk": 0xA8915F, "work": 0x6B5440, "work_dk": 0x4E3C2E,
    "leggings": 0x30304C, "leggings_dk": 0x232338, "collar": 0xF6F3EC, "stripe": 0xFAF7F0, "zip": 0xBFC4CA,
    "sock": 0xF1EEE6, "shoe": 0xF4F1EA, "sole": 0xE2D3B6, "sole_dk": 0x3A3A42, "shoe_grey": 0x8E96A0, "lace": 0xE8E2D2,
    "boot": 0xB27A44, "boot_dk": 0x8A5A30, "frame": 0x26262E, "scrunchie": 0xE8679A, "band": 0xF4F1EA, "pink": 0xF08AB0,
    "patch": 0xF2EEE4,
}
TEAM_SWATCHES = {"t_base": 0xFFFFFF, "t_shade": 0xC4C4C4, "t_dark": 0x8A8A8A, "t_light": 0xF2F2F2}

ddg.reset_scene(autosave_dir=os.path.join(REPO, "art", "blender", "_autosave"))
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
ddg.save_blend(os.path.join(REPO, "art", "blender", "characters", "carriers.blend"))  # never keep another asset's path

ATLAS = sh.Atlas("DDG_CarrierAtlas", SWATCHES, width=256, swatch_rows=4)
TEAM_ATLAS = sh.Atlas("DDG_CarrierTeam", TEAM_SWATCHES, width=64, swatch_rows=1)
MAT_MATTE = sh.material("DDG_CarrierAtlas", ATLAS.image, 0.8)
MAT_GLOSS = sh.material("DDG_CarrierGloss", ATLAS.image, 0.25)


def team_material():
    """Grey atlas x team colour. Blender previews take the colour from the object (Object Info);
    the glTF keeps only the grey texture and the game sets material.color per player."""
    mat = bpy.data.materials.new("DDG_TeamColor")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = TEAM_ATLAS.image
    tex.interpolation = "Closest"
    info = nt.nodes.new("ShaderNodeObjectInfo")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], mix.inputs["A"])
    nt.links.new(info.outputs["Color"], mix.inputs["B"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    return mat


MAT_TEAM = team_material()
MATS = [MAT_MATTE, MAT_GLOSS, MAT_TEAM]
MAT_INDEX = {"m": 0, "g": 1, "t": 2}

# ─────────────────────────────── shape helpers (game coords) ───────────────────────────────


def tri_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)



def E(name, c, r, seg=8, rings=6, deform=None):
    """Ellipsoid at game point c, radii (x, y-up, z-depth)."""
    return sh.ellipsoid(name, G(*c), (r[0], r[2], r[1]), seg=seg, rings=rings, deform=deform)


def SE(name, c, r, e=0.4, seg=14, rings=10):
    return sh.superellipsoid(name, G(*c), (r[0], r[2], r[1]), e=e, seg=seg, rings=rings)


def T(name, pts, radii, sides=8, caps=True):
    return sh.tube(name, [G(*p) for p in pts], radii, sides=sides, caps=caps)


def squash(obj, c, axis, f):
    """Scale vertices along a game axis about game point c."""
    a = Vector(axis).normalized()
    for v in obj.data.vertices:
        q = Vector(sh.to_game(v.co))
        d = (q - c).dot(a)
        v.co = G(*(q + a * d * (f - 1)))
    return obj


def bend(obj, fn):
    """fn(game Vector) -> game Vector, applied to every vertex."""
    for v in obj.data.vertices:
        v.co = G(*fn(Vector(sh.to_game(v.co))))
    return obj


def surf(spec, x, y, inset=0.0):
    """Point on the front of the head ellipsoid (local x, y from the head centre), pushed in by inset."""
    c, (rx, ry, rz) = spec["head_c"], spec["head_r"]
    k = max(0.0, 1 - (x / rx) ** 2 - (y / ry) ** 2)
    return V(c.x + x, c.y + y, c.z - rz * math.sqrt(k) + inset)


PARTS = []  # (obj, bones)
PART_TRIS = {}
INSIDE_OUT = []  # closed parts whose normals point inwards (signed volume < 0)


def signed_volume(obj):
    """Signed volume of a closed mesh (> 0 when the normals face out); None for open meshes."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    if any(e.is_boundary for e in bm.edges):
        bm.free()
        return None
    bmesh.ops.triangulate(bm, faces=bm.faces)
    vol = sum(f.verts[0].co.dot(f.verts[1].co.cross(f.verts[2].co)) for f in bm.faces) / 6
    bm.free()
    return vol


def framed(obj, c, ax, ay, az):
    """Re-express a mesh built around the origin (game axes) in the frame (ax, ay, az) at game point c."""
    for v in obj.data.vertices:
        q = Vector(sh.to_game(v.co))
        v.co = G(*(c + ax * q.x + ay * q.y + az * q.z))
    if ax.cross(ay).dot(az) < 0:  # a mirrored frame turns the mesh inside out: flip it back
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(obj.data)
        bm.free()
    return obj


def part(obj, swatch, bones, mat="m", smooth=60):
    (TEAM_ATLAS if mat == "t" else ATLAS).paint(obj, swatch)
    me = obj.data
    me.materials.clear()
    for m in MATS:
        me.materials.append(m)
    for poly in me.polygons:
        poly.material_index = MAT_INDEX[mat]
    sh.smooth(obj, smooth)
    PARTS.append((obj, bones))
    PART_TRIS[obj.name] = tri_count(obj)
    vol = signed_volume(obj)
    if vol is not None and vol < 0:
        INSIDE_OUT.append(obj.name)
    return obj


def arm_points(spec, s):
    sh_ = V(s * spec["sh_x"], spec["sh_y"], 0)
    d = V(s * math.sin(ARM_ANGLE), -math.cos(ARM_ANGLE), 0)
    el = sh_ + d * spec["ua"]
    wr = el + d * spec["fa"]
    return sh_, el, wr, d


# ─────────────────────────────── shared body pieces ───────────────────────────────


def hand(spec, s, tag, scale=1.0, glove=None):
    """Big cartoon mitten: a rounded palm, a chunky four-finger block curled towards the palm, a thumb."""
    _, _, wr, d = arm_points(spec, s)
    n = V(-s, 0, 0)
    n = (n - d * n.dot(d)).normalized()  # palm normal (towards the body)
    f = d.cross(n).normalized()
    if f.z > 0:
        f = -f  # forward
    k = scale
    bones = [f"hand_{'L' if s < 0 else 'R'}"]
    sw = glove or spec["skin"]
    palm = framed(SE(f"palm_{tag}", V(0, 0, 0), (0.042 * k, 0.045 * k, 0.026 * k), e=0.6, seg=8, rings=5), wr + d * 0.045 * k, f, -d, n)
    # fingers: a rounded block, curled ~35 degrees towards the palm
    a = math.radians(35)
    fd = (d * math.cos(a) + n * math.sin(a)).normalized()
    fn = (n * math.cos(a) - d * math.sin(a)).normalized()
    fc = wr + d * 0.098 * k + n * 0.014 * k
    fingers = framed(SE(f"fingers_{tag}", V(0, 0, 0), (0.044 * k, 0.034 * k, 0.024 * k), e=0.55, seg=8, rings=5), fc, f, -fd, fn)
    tc = wr + d * 0.05 * k + f * 0.04 * k + n * 0.018 * k
    td = (d * 0.6 + f * 0.25 + n * 0.75).normalized()
    thumb = framed(E(f"thumb_{tag}", V(0, 0, 0), (0.016 * k, 0.03 * k, 0.017 * k), seg=7, rings=5), tc, f, -td, td.cross(f).normalized())
    return [part(o, sw, bones, smooth=80) for o in (palm, fingers, thumb)]


def arm(spec, s, tag, sleeve_to, sleeve_swatch="t_base", sleeve_mat="t", radii=(0.07, 0.062, 0.05),
        cuff=True, cuff_swatch="t_shade", skin_radii=(0.045, 0.04)):
    """Continuous sleeve (shoulder -> sleeve_to along the arm, 0..1 of the arm length) + skin forearm."""
    side = "L" if s < 0 else "R"
    sh_, el, wr, d = arm_points(spec, s)
    L = spec["ua"] + spec["fa"]
    bones = [f"shoulder_{side}", f"upperarm_{side}", f"forearm_{side}"]
    start = sh_ + V(-s * 0.012, 0.012, 0)

    def at(t):
        return sh_ + d * (L * t)

    out = []
    ts = [t for t in (0.0, 0.18, 0.36, spec["ua"] / L, 0.62, 0.8, 1.0) if t <= sleeve_to + 1e-6]
    if ts[-1] < sleeve_to:
        ts.append(sleeve_to)
    r0, r1, r2 = radii
    rad = [r0 * 1.05] + [r0 + (r2 - r0) * t for t in ts]
    sleeve = T(f"sleeve_{tag}", [start] + [at(t) for t in ts], rad, sides=9)
    out.append(part(sleeve, sleeve_swatch, bones, sleeve_mat, smooth=85))
    ball = E(f"delt_{tag}", sh_ + V(-s * 0.012, -0.004, 0.0), (r0 * 1.0, r0 * 0.95, r0 * 1.0), seg=8, rings=6)
    out.append(part(ball, sleeve_swatch, [f"shoulder_{side}", f"upperarm_{side}"], sleeve_mat, smooth=85))
    if cuff:
        ce = at(sleeve_to)
        out.append(part(T(f"cuff_{tag}", [ce - d * 0.035, ce + d * 0.005], [rad[-1] + 0.006, rad[-1] + 0.006], sides=10, caps=False),
                        cuff_swatch, bones[1:], sleeve_mat))
    if sleeve_to < 0.97:
        a0 = max(0.0, sleeve_to - 0.06)
        ts2 = [a0] + [t for t in (spec["ua"] / L, 0.62, 0.8, 0.97) if t > a0 + 0.02]
        rr = [skin_radii[0] + (skin_radii[1] - skin_radii[0]) * (t - a0) / max(1e-6, 1 - a0) for t in ts2]
        out.append(part(T(f"skinarm_{tag}", [at(t) for t in ts2], rr, sides=9), spec["skin"], bones, smooth=85))
    return out


def leg(spec, s, tag, top_swatch, top_mat, to_y, radii=(0.085, 0.07, 0.06), skin_below=True, skin_r=(0.052, 0.046),
        sock=True, hem=None):
    """Trouser/shorts leg from the hip down to to_y, skin below (if any), sock."""
    side = "L" if s < 0 else "R"
    x = s * spec["hip_x"]
    bones = ["pelvis", f"thigh_{side}", f"shin_{side}"]
    ys = [HIP_Y + 0.07, HIP_Y, -0.3, KNEE_Y, -0.56, ANKLE_Y + 0.02]
    ys = [y for y in ys if y >= to_y - 1e-6] + ([to_y] if to_y > ANKLE_Y + 0.02 else [])
    ys = sorted(set(ys), reverse=True)
    r0, r1, r2 = radii

    def rad(y):
        t = (HIP_Y + 0.07 - y) / (HIP_Y + 0.07 - (ANKLE_Y + 0.02))
        return r0 + (r2 - r0) * t if y < KNEE_Y else r0 + (r1 - r0) * (HIP_Y + 0.07 - y) / (HIP_Y + 0.07 - KNEE_Y)

    out = [part(T(f"leg_{tag}", [V(x * (0.7 if y > HIP_Y else 1), y, 0.005) for y in ys], [rad(y) for y in ys], sides=10),
                top_swatch, bones, top_mat, smooth=85)]
    if hem:
        out.append(part(T(f"hem_{tag}", [V(x, to_y + 0.03, 0.005), V(x, to_y - 0.004, 0.005)], [rad(to_y) + 0.008] * 2, sides=10, caps=False),
                        hem, bones[1:], top_mat))
    if skin_below and to_y > ANKLE_Y + 0.03:
        ys2 = [y for y in (to_y + 0.04, KNEE_Y, -0.56, ANKLE_Y + 0.03) if y <= to_y + 0.04]
        rr = [skin_r[0] + (skin_r[1] - skin_r[0]) * (to_y + 0.04 - y) / (to_y + 0.04 - ANKLE_Y) for y in ys2]
        out.append(part(T(f"shin_{tag}", [V(x, y, 0.005) for y in ys2], rr, sides=9), spec["skin"], bones, smooth=85))
    if sock:
        out.append(part(T(f"sock_{tag}", [V(x, ANKLE_Y + 0.07, 0.005), V(x, ANKLE_Y - 0.02, 0.0)], [skin_r[1] + 0.006, skin_r[1] + 0.008], sides=9, caps=False),
                        "sock", [f"shin_{side}", f"foot_{side}"]))
    return out


def sneaker(spec, s, tag, upper="shoe", sole="sole", accent=None, accent_mat="m", high=False, size=1.0, toe=None):
    side = "L" if s < 0 else "R"
    x = s * spec["hip_x"]
    k = size
    bones = [f"foot_{side}"]
    body = SE(f"shoe_{tag}", V(x, GROUND + 0.052 * k, -0.05 * k), (0.068 * k, 0.048 * k, 0.13 * k), e=0.55, seg=10, rings=6)
    # toe box lower and rounder, heel a little higher
    bend(body, lambda q: V(q.x, q.y - max(0.0, -(q.z + 0.05 * k) - 0.03) * 0.3 * (q.y > GROUND + 0.03), q.z))
    out = [part(body, upper, bones, smooth=70)]
    if toe:
        tc = E(f"toecap_{tag}", V(x, GROUND + 0.035 * k, -0.15 * k), (0.06 * k, 0.03 * k, 0.04 * k), seg=8, rings=5)
        out.append(part(tc, toe, bones))
    out.append(part(SE(f"sole_{tag}", V(x, GROUND + 0.014, -0.05 * k), (0.074 * k, 0.016, 0.137 * k), e=0.45, seg=10, rings=4),
                    sole, bones, smooth=50))
    out.append(part(T(f"laces_{tag}", [V(x, GROUND + 0.1 * k, -0.035 * k), V(x, GROUND + 0.082 * k, -0.1 * k)], [0.028 * k, 0.024 * k], sides=6),
                    "lace", bones))
    if high:
        out.append(part(T(f"collar_{tag}", [V(x, GROUND + 0.08, 0.0), V(x, GROUND + 0.17, 0.008)], [0.064 * k, 0.06 * k], sides=10, caps=False),
                        upper, [f"shin_{side}", f"foot_{side}"]))
    if accent:  # a simple side flash (original shape, no brand marks)
        o = T(f"flash_{tag}", [V(x + s * 0.066 * k, GROUND + 0.045 * k, 0.03 * k), V(x + s * 0.07 * k, GROUND + 0.07 * k, -0.04 * k),
                               V(x + s * 0.064 * k, GROUND + 0.045 * k, -0.11 * k)], [0.013, 0.017, 0.011], sides=6)
        squash(o, V(x + s * 0.07, 0, 0), (1, 0, 0), 0.35)
        out.append(part(o, accent, bones, accent_mat))
    return out


def head_base(spec, tag, jaw=1.0, chin=0.0):
    c, r = spec["head_c"], spec["head_r"]

    def shape(dg, p):  # dg = unit dir in game; p = Blender point
        x, y, z = dg
        w = 1.0 + (0.06 * jaw if y < -0.2 else 0) * (1 - abs(z))
        flat_back = 0.94 if z > 0.3 else 1.0
        return Vector((p.x * w, p.y * flat_back, p.z - (chin * 0.03 if y < -0.6 else 0)))

    head = E(f"head_{tag}", c, r, seg=14, rings=10, deform=shape)
    out = [part(head, spec["skin"], ["head"], smooth=180)]
    for s in (-1, 1):
        ear = E(f"ear_{tag}{s}", V(c.x + s * r[0] * 0.98, c.y - 0.01, c.z + 0.015), (0.03, 0.05, 0.035), seg=7, rings=5)
        out.append(part(ear, spec["skin"], ["head"]))
    nose_c = surf(spec, 0, -0.035, 0.012)
    out.append(part(E(f"nose_{tag}", nose_c, (0.035, 0.03, 0.03), seg=8, rings=5), spec["skin"], ["head"], smooth=180))
    return out


def eye(spec, tag, s, x=0.065, y=0.02, r=(0.036, 0.044), look=(0.0, 0.0), lid=0.0, pupil=0.62, iris=None, low=0.0):
    """White + pupil + highlight; lid (0..1) covers the top with a skin eyelid, low (0..1) pushes a
    smiling cheek up from below."""
    c = surf(spec, s * x, y, 0.013)
    nrm = (c - spec["head_c"]).normalized()
    out = [part(E(f"eyew_{tag}{s}", c, (r[0], r[1], 0.02), seg=10, rings=6), "eye", ["head"], "g", smooth=180)]
    pc = c + V(look[0] + s * 0.004, look[1], 0) + nrm * 0.011
    out.append(part(E(f"pupil_{tag}{s}", pc, (r[0] * pupil, r[0] * pupil * 1.1, 0.009), seg=8, rings=5), iris or "pupil", ["head"], "g", smooth=180))
    out.append(part(E(f"spark_{tag}{s}", pc + V(s * -0.006 + 0.008, 0.012, -0.006), (0.0075, 0.0075, 0.004), seg=5, rings=3), "spark", ["head"], "g"))
    if lid > 0:
        lc = c + V(0, r[1] * (1.05 - lid), 0) + nrm * 0.004
        o = E(f"lid_{tag}{s}", lc, (r[0] * 1.12, r[1] * 0.75, 0.024), seg=8, rings=6)
        bend(o, lambda q: V(q.x, max(q.y, c.y + r[1] * (0.95 - lid * 1.5)), q.z))
        out.append(part(o, spec["skin"], ["head"], smooth=180))
    if low > 0:
        lc = c + V(0, -r[1] * (1.05 - low), 0) + nrm * 0.004
        o = E(f"low_{tag}{s}", lc, (r[0] * 1.2, r[1] * 0.75, 0.024), seg=7, rings=5)
        bend(o, lambda q: V(q.x, min(q.y, c.y - r[1] * (0.95 - low * 1.5) + 0.25 * r[1] * ((q.x - c.x) / r[0]) ** 2), q.z))
        out.append(part(o, spec["skin"], ["head"], smooth=180))
    return out


def brow(spec, tag, s, x=0.065, y=0.078, inner=0.0, outer=0.0, w=0.05, th=0.012, swatch=None):
    pts = []
    for i in range(4):
        t = i / 3
        px = s * (x - w / 2 + w * t)
        py = y + inner * (1 - t) + outer * t + 0.008 * math.sin(t * math.pi)
        pts.append(surf(spec, px, py, -0.004))
    return [part(T(f"brow_{tag}{s}", pts, [th * 0.8, th, th, th * 0.7], sides=6), swatch or spec["hair"], ["head"])]


def mouth_line(spec, tag, pts_xy, th=0.009, swatch="mouth"):
    pts = [surf(spec, x, y, -0.003) for x, y in pts_xy]
    return [part(T(f"mouth_{tag}", pts, [th * 0.7] + [th] * (len(pts) - 2) + [th * 0.7], sides=6), swatch, ["head"])]


def mouth_open(spec, tag, w, h, y, smile=0.6, teeth=True, tongue=True, cy=0.0):
    """A D-shaped open grin: dark cavity, upper teeth strip and a tongue, pressed onto the face."""
    c = surf(spec, 0, y, 0.006)
    cav = E(f"mouthc_{tag}", c, (w, h, 0.022), seg=10, rings=5)
    bend(cav, lambda q: V(q.x, q.y + smile * (((q.x - c.x) / w) ** 2) * h * 0.9 if q.y > c.y else q.y + smile * 0.25 * h * ((q.x - c.x) / w) ** 2, q.z))
    out = [part(cav, "mouth", ["head"])]
    if teeth:
        tc = c + V(0, h * 0.45 + 0.004, -0.009)
        tt = E(f"teeth_{tag}", tc, (w * 0.8, h * 0.28, 0.012), seg=9, rings=4)
        bend(tt, lambda q: V(q.x, q.y + smile * (((q.x - c.x) / w) ** 2) * h * 0.9, q.z))
        out.append(part(tt, "teeth", ["head"], "g"))
    if tongue:
        out.append(part(E(f"tongue_{tag}", c + V(0, -h * 0.45, -0.012), (w * 0.55, h * 0.35, 0.012), seg=7, rings=4), "tongue", ["head"]))
    return out


def hair_cap(spec, tag, swatch, front=0.1, back=-0.12, side=0.0, grow=1.07, part_x=None, seg=14, rings=9):
    """Hair shell over the skull; vertices below the hairline are tucked inside the head."""
    c, r = spec["head_c"], spec["head_r"]
    o = E(f"haircap_{tag}", c, (r[0] * grow, r[1] * grow, r[2] * grow), seg=seg, rings=rings)

    def tuck(q):
        d = q - c
        # hairline height (relative to head centre) as a function of front/back position
        zf = max(-1.0, min(1.0, d.z / r[2]))  # -1 front .. 1 back
        line = front + (back - front) * (zf + 1) / 2
        line += side * (abs(d.x) / r[0]) ** 2 * (1 - abs(zf))
        if d.y < line * r[1]:
            return c + d * (0.93 / grow)
        return q

    bend(o, tuck)
    return [part(o, swatch, ["head"], smooth=70)]


# ─────────────────────────────── characters ───────────────────────────────


def build_red(spec):
    """Overconfident: puffed-out V torso, hoodie with a bunched hood, swept quiff, smirk, high-tops."""
    tag, out = "r", []
    c = spec["head_c"]
    torso = T("torso_r", [V(0, -0.14, 0.0), V(0, -0.06, 0.0), V(0, 0.06, -0.008), V(0, 0.17, -0.012), V(0, 0.245, 0.0)],
              [0.15, 0.148, 0.172, 0.19, 0.12], sides=14)
    squash(torso, V(0, 0, 0), (0, 0, 1), 0.68)
    bend(torso, lambda q: V(q.x * (1.0 + 0.22 * max(0.0, q.y - 0.05)), q.y, q.z - 0.025 * max(0.0, 1 - abs(q.x) / 0.15) * max(0.0, q.y) * 4 * (q.z < 0)))  # chest out
    out.append(part(torso, "t_base", ["pelvis", "spine", "chest", "shoulder_L", "shoulder_R"], "t"))
    out.append(part(T("hem_r", [V(0, -0.11, 0), V(0, -0.155, 0)], [0.158, 0.155], sides=14, caps=False), "t_shade", ["pelvis", "spine"], "t"))
    squash(out[-1], V(0, 0, 0), (0, 0, 1), 0.7)
    pocket = SE("pocket_r", V(0, -0.075, -0.108), (0.1, 0.05, 0.022), e=0.5, seg=8, rings=5)
    out.append(part(pocket, "t_shade", ["spine", "pelvis"], "t"))
    hood = sh.torus("hood_r", G(0, 0.245, 0.03), Vector((0, 0, 1)), 0.1, 0.045, seg=10, sides=5, squash=(1.1, 0.95))
    bend(hood, lambda q: V(q.x, q.y + 0.03 * max(0.0, q.z) * 8, q.z + 0.02))
    out.append(part(hood, "t_shade", ["chest", "neck"], "t"))
    for s in (-1, 1):  # drawstrings
        out.append(part(T(f"string_r{s}", [V(s * 0.035, 0.22, -0.12), V(s * 0.04, 0.15, -0.135), V(s * 0.042, 0.09, -0.132)], [0.007, 0.007, 0.009], sides=5),
                        "collar", ["chest"]))
    out.append(part(T("neck_r", [V(0, 0.2, 0.0), V(0, 0.34, -0.005)], [0.06, 0.058], sides=10), spec["skin"], ["chest", "neck", "head"]))
    # shorts
    shorts = T("shorts_r", [V(0, -0.1, 0.0), V(0, -0.2, 0.0)], [0.158, 0.162], sides=14)
    squash(shorts, V(0, 0, 0), (0, 0, 1), 0.72)
    out.append(part(shorts, "shorts", ["pelvis", "spine"]))
    for s in (-1, 1):
        t = f"r{s}"
        out += arm(spec, s, t, 1.0, radii=(0.072, 0.064, 0.052))
        out += hand(spec, s, t, scale=1.12)
        out += leg(spec, s, t, "shorts", "m", -0.36, radii=(0.092, 0.086, 0.08), skin_r=(0.056, 0.047), hem="shorts_dk")
        out += sneaker(spec, s, t, upper="shoe", sole="sole", accent="t_base", accent_mat="t", high=True, size=1.08, toe="sole")
    out += head_base(spec, tag, jaw=1.3, chin=0.6)
    out += hair_cap(spec, tag, spec["hair"], front=0.66, back=-0.35, side=0.2, grow=1.06)
    # the quiff: a big swept wave rising off the forehead and curling back
    q = T("quiff_r", [c + V(-0.1, 0.14, 0.02), c + V(-0.06, 0.22, -0.03), c + V(0.02, 0.27, -0.09), c + V(0.1, 0.26, -0.13), c + V(0.16, 0.2, -0.13)],
          [0.07, 0.085, 0.08, 0.06, 0.022], sides=10)
    squash(q, c + V(0, 0.2, -0.06), (1, -1, 0), 0.75)
    out.append(part(q, spec["hair"], ["head"], smooth=70))
    q2 = T("quiff2_r", [c + V(-0.03, 0.24, -0.09), c + V(0.04, 0.29, -0.13), c + V(0.11, 0.28, -0.16)], [0.03, 0.03, 0.01], sides=7)
    out.append(part(q2, f"{spec['hair']}_hi", ["head"], smooth=70))
    # face: half-lidded confident eyes, one cocked brow, a lopsided smirk with a dimple
    for s in (-1, 1):
        out += eye(spec, tag, s, x=0.066, y=0.02, r=(0.036, 0.04), look=(s * 0.0, 0.0), lid=0.45 if s < 0 else 0.3, iris="iris0")
    out += brow(spec, tag, -1, y=0.07, inner=-0.006, outer=0.006, th=0.014)
    out += brow(spec, tag, 1, y=0.08, inner=0.0, outer=0.02, th=0.014)  # cocked
    out += mouth_line(spec, tag, [(-0.05, -0.085), (-0.02, -0.093), (0.02, -0.09), (0.05, -0.075), (0.068, -0.058)], th=0.0095)
    out.append(part(E("dimple_r", surf(spec, 0.08, -0.07, -0.002), (0.008, 0.01, 0.006), seg=6, rings=4), "blush0", ["head"]))
    return out


def build_blue(spec):
    """Overthinker: long and thin, hunched, sweater over a shirt collar, huge round glasses, ginger curls."""
    tag, out = "b", []
    c = spec["head_c"]
    torso = T("torso_b", [V(0, -0.13, 0.0), V(0, -0.02, 0.0), V(0, 0.1, 0.006), V(0, 0.2, 0.02), V(0, 0.265, 0.025)],
              [0.135, 0.128, 0.13, 0.14, 0.095], sides=14)
    squash(torso, V(0, 0, 0), (0, 0, 1), 0.7)
    bend(torso, lambda q: V(q.x, q.y, q.z + 0.03 * max(0.0, q.y - 0.08) * 6 * (q.z > -0.02)))  # rounded, hunched back
    out.append(part(torso, "t_base", ["pelvis", "spine", "chest", "shoulder_L", "shoulder_R"], "t"))
    hem = T("hem_b", [V(0, -0.09, 0), V(0, -0.14, 0)], [0.14, 0.138], sides=14, caps=False)
    squash(hem, V(0, 0, 0), (0, 0, 1), 0.72)
    out.append(part(hem, "t_shade", ["pelvis", "spine"], "t"))
    out.append(part(T("crew_b", [V(0, 0.26, 0.01), V(0, 0.285, 0.012)], [0.075, 0.068], sides=12, caps=False), "t_shade", ["chest", "neck"], "t"))
    for s in (-1, 1):  # shirt collar points peeking out
        o = E(f"collar_b{s}", V(0, 0, 0), (0.03, 0.012, 0.04), seg=6, rings=4)
        o = framed(o, V(s * 0.04, 0.262, -0.075), V(1, 0, 0), V(-s * 0.35, 1, -0.6).normalized(), V(0, 0.6, 1).normalized())
        out.append(part(o, "collar", ["chest", "neck"]))
    out.append(part(T("neck_b", [V(0, 0.22, 0.0), V(0, 0.4, -0.03)], [0.045, 0.043], sides=10), spec["skin"], ["chest", "neck", "head"]))
    trousers = T("trousers_b", [V(0, -0.08, 0.0), V(0, -0.2, 0.0)], [0.133, 0.14], sides=14)
    squash(trousers, V(0, 0, 0), (0, 0, 1), 0.74)
    out.append(part(trousers, "khaki", ["pelvis", "spine"]))
    out.append(part(T("belt_b", [V(0, -0.085, 0), V(0, -0.11, 0)], [0.136, 0.136], sides=14, caps=False), "khaki_dk", ["pelvis", "spine"]))
    squash(out[-1], V(0, 0, 0), (0, 0, 1), 0.74)
    for s in (-1, 1):
        t = f"b{s}"
        out += arm(spec, s, t, 0.99, radii=(0.058, 0.052, 0.045))
        out += hand(spec, s, t, scale=1.02)
        out += leg(spec, s, t, "khaki", "m", ANKLE_Y + 0.02, radii=(0.07, 0.06, 0.056), skin_below=False, sock=False, hem="khaki_dk")
        out += sneaker(spec, s, t, upper="shoe_grey", sole="sole", size=1.02)
    out += head_base(spec, tag, jaw=0.4, chin=-0.3)
    out += hair_cap(spec, tag, spec["hair"], front=0.7, back=-0.25, side=0.1, grow=1.08)
    # curls: a tall, messy cloud
    clumps = [(0.0, 0.19, -0.07, 0.08), (-0.085, 0.17, -0.035, 0.07), (0.085, 0.18, -0.025, 0.072), (-0.03, 0.25, 0.0, 0.085),
              (0.055, 0.245, 0.05, 0.075), (-0.105, 0.12, 0.06, 0.07), (0.105, 0.12, 0.07, 0.068), (0.0, 0.17, 0.1, 0.08),
              (0.015, 0.31, -0.04, 0.06)]
    for i, (x, y, z, r) in enumerate(clumps):
        o = E(f"curl_b{i}", c + V(x, y, z), (r, r * 0.9, r), seg=7, rings=5)
        out.append(part(o, spec["hair"] if i % 3 else f"{spec['hair']}_hi", ["head"], smooth=80))
    # face: wide worried eyes, brows pinched up in the middle, a small wobbly mouth, freckles
    for s in (-1, 1):
        out += eye(spec, tag, s, x=0.058, y=0.02, r=(0.034, 0.042), look=(-s * 0.004, 0.004), iris="iris1", pupil=0.55)
        out += brow(spec, tag, s, x=0.06, y=0.078, inner=0.02, outer=-0.008, w=0.045, th=0.011)
        for i, (fx, fy) in enumerate(((0.088, -0.03), (0.076, -0.048))):
            out.append(part(E(f"freckle_b{s}{i}", surf(spec, s * fx, fy, -0.001), (0.0065, 0.0065, 0.004), seg=5, rings=3), "blush1", ["head"]))
    out += mouth_line(spec, tag, [(-0.028, -0.09), (-0.012, -0.084), (0.004, -0.092), (0.02, -0.085), (0.03, -0.089)], th=0.0085)
    # glasses: big round rims, bridge, arms to the ears
    for s in (-1, 1):
        ec = surf(spec, s * 0.058, 0.02, -0.012)
        rim = sh.torus(f"rim_b{s}", G(*ec), Vector((0, -1, 0)), 0.05, 0.0075, seg=12, sides=4)
        out.append(part(rim, "frame", ["head"], "g"))
        out.append(part(T(f"temple_b{s}", [ec + V(s * 0.05, 0.005, 0.005), V(c.x + s * spec["head_r"][0] * 1.0, c.y + 0.03, c.z + 0.0)], [0.006, 0.006], sides=5),
                        "frame", ["head"], "g"))
    out.append(part(T("bridge_b", [surf(spec, -0.014, 0.035, -0.02), surf(spec, 0, 0.04, -0.022), surf(spec, 0.014, 0.035, -0.02)], [0.006] * 3, sides=5),
                    "frame", ["head"], "g"))
    return out


def build_green(spec):
    """Strong: barrel chest, huge shoulders, short-sleeved tee, cap, beard, big cheerful grin, boots."""
    tag, out = "g", []
    c = spec["head_c"]
    torso = T("torso_g", [V(0, -0.14, 0.0), V(0, -0.05, -0.01), V(0, 0.06, -0.012), V(0, 0.16, -0.006), V(0, 0.23, 0.0)],
              [0.19, 0.205, 0.215, 0.22, 0.15], sides=16)
    squash(torso, V(0, 0, 0), (0, 0, 1), 0.74)
    bend(torso, lambda q: V(q.x * (1.0 + 0.3 * max(0.0, q.y - 0.08)), q.y, q.z))
    out.append(part(torso, "t_base", ["pelvis", "spine", "chest", "shoulder_L", "shoulder_R"], "t"))
    hem = T("hem_g", [V(0, -0.11, 0), V(0, -0.15, 0)], [0.198, 0.195], sides=16, caps=False)
    squash(hem, V(0, 0, 0), (0, 0, 1), 0.76)
    out.append(part(hem, "t_shade", ["pelvis", "spine"], "t"))
    out.append(part(T("crew_g", [V(0, 0.22, 0.0), V(0, 0.245, 0.0)], [0.085, 0.08], sides=12, caps=False), "t_shade", ["chest", "neck"], "t"))
    # chest patch: a plain round badge (no logo)
    o = E("badge_g", V(-0.09, 0.12, -0.155), (0.03, 0.03, 0.01), seg=7, rings=4)
    out.append(part(o, "patch", ["chest"]))
    out.append(part(T("neck_g", [V(0, 0.18, 0.0), V(0, 0.31, -0.005)], [0.075, 0.07], sides=10), spec["skin"], ["chest", "neck", "head"]))
    pants = T("pants_g", [V(0, -0.1, 0.0), V(0, -0.2, 0.0)], [0.195, 0.2], sides=16)
    squash(pants, V(0, 0, 0), (0, 0, 1), 0.76)
    out.append(part(pants, "work", ["pelvis", "spine"]))
    out.append(part(T("belt_g", [V(0, -0.1, 0), V(0, -0.125, 0)], [0.2, 0.2], sides=16, caps=False), "work_dk", ["pelvis", "spine"]))
    squash(out[-1], V(0, 0, 0), (0, 0, 1), 0.76)
    for s in (-1, 1):
        t = f"g{s}"
        out += arm(spec, s, t, 0.3, radii=(0.09, 0.085, 0.08), skin_radii=(0.07, 0.058))
        out += hand(spec, s, t, scale=1.22)
        out += leg(spec, s, t, "work", "m", ANKLE_Y + 0.05, radii=(0.1, 0.09, 0.082), skin_below=False, sock=False, hem="work_dk")
        out += sneaker(spec, s, t, upper="boot", sole="sole_dk", high=True, size=1.12)
        # cargo pocket
        o = SE(f"cargo_g{s}", V(s * (spec["hip_x"] + 0.085), -0.36, 0.0), (0.02, 0.055, 0.05), e=0.5, seg=6, rings=4)
        out.append(part(o, "work_dk", [f"thigh_{'L' if s < 0 else 'R'}"]))
    out += head_base(spec, tag, jaw=1.8, chin=0.3)
    # beard: a short, rounded chin beard + sideburns
    beard = E("beard_g", c + V(0, -0.105, -0.05), (0.165, 0.075, 0.128), seg=10, rings=6)
    bend(beard, lambda q: q if (q - c).y < -0.105 or (q - c).z > 0.03 else c + (q - c) * 0.8)
    out += hair_cap(spec, tag, spec["hair"], front=0.55, back=-0.35, side=0.0, grow=1.04, seg=12, rings=7)  # mostly under the cap
    out.append(part(beard, spec["hair"], ["head"], smooth=70))
    # cap: team-coloured crown + brim + button, hair tufts out the sides
    crown = E("crown_g", c + V(0, 0.08, 0.0), (spec["head_r"][0] * 1.08, 0.13, spec["head_r"][2] * 1.1), seg=12, rings=7)
    bend(crown, lambda q: V(q.x, max(q.y, c.y + 0.07), q.z))
    out.append(part(crown, "t_base", ["head"], "t", smooth=70))
    out.append(part(T("capband_g", [c + V(0, 0.085, 0.0), c + V(0, 0.06, 0.0)], [0.19, 0.188], sides=16, caps=False), "t_shade", ["head"], "t"))
    brim = SE("brim_g", c + V(0, 0.08, -0.2), (0.13, 0.012, 0.085), e=0.6, seg=10, rings=5)
    bend(brim, lambda q: V(q.x, q.y - 0.4 * ((q.x - c.x) ** 2), q.z))
    out.append(part(brim, "t_dark", ["head"], "t"))
    out.append(part(E("button_g", c + V(0, 0.215, 0.0), (0.02, 0.012, 0.02), seg=6, rings=3), "t_shade", ["head"], "t"))
    for s in (-1, 1):
        out.append(part(E(f"tuft_g{s}", c + V(s * 0.16, 0.04, 0.05), (0.035, 0.05, 0.06), seg=6, rings=4), spec["hair"], ["head"]))
    # face: happy squeezed eyes (arches), raised brows, rosy cheeks, a huge toothy grin
    for s in (-1, 1):
        out += eye(spec, tag, s, x=0.064, y=0.012, r=(0.032, 0.036), iris="iris2", pupil=0.6, low=0.45)
        out += brow(spec, tag, s, x=0.062, y=0.058, inner=0.004, outer=0.0, w=0.06, th=0.017)
        out.append(part(E(f"cheek_g{s}", surf(spec, s * 0.1, -0.03, 0.004), (0.03, 0.022, 0.01), seg=6, rings=4), "blush2", ["head"]))
    out += mouth_open(spec, tag, 0.072, 0.03, -0.078, smile=0.9, tongue=True)
    return out


def build_yellow(spec):
    """Energetic: track jacket with white stripes, leggings, runners, a high ponytail and a big open grin."""
    tag, out = "y", []
    c = spec["head_c"]
    torso = T("torso_y", [V(0, -0.135, 0.0), V(0, -0.05, 0.0), V(0, 0.06, -0.008), V(0, 0.16, -0.008), V(0, 0.235, 0.0)],
              [0.142, 0.132, 0.15, 0.16, 0.1], sides=14)
    squash(torso, V(0, 0, 0), (0, 0, 1), 0.7)
    out.append(part(torso, "t_base", ["pelvis", "spine", "chest", "shoulder_L", "shoulder_R"], "t"))
    hem = T("hem_y", [V(0, -0.1, 0), V(0, -0.145, 0)], [0.145, 0.143], sides=14, caps=False)
    squash(hem, V(0, 0, 0), (0, 0, 1), 0.72)
    out.append(part(hem, "t_shade", ["pelvis", "spine"], "t"))
    out.append(part(T("collar_y", [V(0, 0.215, 0.0), V(0, 0.27, 0.005)], [0.085, 0.075], sides=12, caps=False), "t_shade", ["chest", "neck"], "t"))
    out.append(part(T("zip_y", [V(0, 0.25, -0.1), V(0, 0.1, -0.113), V(0, -0.13, -0.1)], [0.008, 0.008, 0.008], sides=5), "zip", ["chest", "spine", "pelvis"]))
    for s in (-1, 1):  # shoulder-to-hem side stripes
        o = T(f"sidestripe_y{s}", [V(s * 0.148, -0.13, 0.0), V(s * 0.16, 0.05, -0.002), V(s * 0.175, 0.17, 0.0)], [0.012, 0.012, 0.012], sides=5)
        out.append(part(o, "stripe", ["pelvis", "spine", "chest"]))
    out.append(part(T("neck_y", [V(0, 0.2, 0.0), V(0, 0.33, -0.006)], [0.05, 0.048], sides=10), spec["skin"], ["chest", "neck", "head"]))
    hips = T("hips_y", [V(0, -0.1, 0.0), V(0, -0.2, 0.0)], [0.14, 0.15], sides=14)
    squash(hips, V(0, 0, 0), (0, 0, 1), 0.72)
    out.append(part(hips, "leggings", ["pelvis", "spine"]))
    for s in (-1, 1):
        t = f"y{s}"
        side = "L" if s < 0 else "R"
        out += arm(spec, s, t, 0.98, radii=(0.062, 0.056, 0.05))
        sh_, el, wr, d = arm_points(spec, s)
        out.append(part(T(f"armstripe_y{s}", [sh_ + V(s * 0.055, 0.02, 0), el + V(s * 0.055, 0, 0), wr + V(s * 0.045, 0.03, 0)], [0.011, 0.011, 0.01], sides=5),
                        "stripe", [f"shoulder_{side}", f"upperarm_{side}", f"forearm_{side}"]))
        out += hand(spec, s, t, scale=1.04)
        out += leg(spec, s, t, "leggings", "m", ANKLE_Y + 0.02, radii=(0.08, 0.06, 0.052), skin_below=False, sock=False)
        out += sneaker(spec, s, t, upper="shoe", sole="pink", accent="pink", size=1.0)
    out += head_base(spec, tag, jaw=0.5, chin=0.0)
    out += hair_cap(spec, tag, spec["hair"], front=0.7, back=-0.3, side=0.15, grow=1.07)
    # sweep of fringe and a sweatband
    fr = T("fringe_y", [c + V(-0.13, 0.11, -0.08), c + V(-0.07, 0.14, -0.115), c + V(0.0, 0.15, -0.12)], [0.03, 0.038, 0.018], sides=8)
    out.append(part(fr, spec["hair"], ["head"], smooth=70))
    # team-coloured sweatbands on both wrists instead of a headband
    for s in (-1, 1):
        _, _, wr, d = arm_points(spec, s)
        out.append(part(T(f"wband_y{s}", [wr - d * 0.05, wr - d * 0.005], [0.058, 0.058], sides=9, caps=False), "t_shade", [f"forearm_{'L' if s < 0 else 'R'}"], "t"))
    # high ponytail on its own bone
    base = c + V(0, 0.165, 0.12)
    out.append(part(sh.torus("scrunchie_y", G(*base), G(0, 0.55, 0.85) - G(0, 0, 0), 0.04, 0.018, seg=10, sides=5), "scrunchie", ["head", "ponytail"]))
    pony = T("pony_y", [base + V(0, -0.01, -0.01), base + V(0, 0.05, 0.05), base + V(0, 0.03, 0.13), base + V(0, -0.06, 0.18), base + V(0, -0.18, 0.19)],
             [0.045, 0.062, 0.058, 0.042, 0.018], sides=10)
    squash(pony, base, (1, 0, 0), 0.85)
    out.append(part(pony, spec["hair"], ["head", "ponytail"], smooth=70))
    # face: big bright eyes with lashes, raised brows, freckled cheeks, big open grin
    for s in (-1, 1):
        out += eye(spec, tag, s, x=0.062, y=0.022, r=(0.038, 0.047), look=(0.0, 0.003), iris="iris3", pupil=0.66)
        ec = surf(spec, s * 0.062, 0.022, 0.0)
        out.append(part(T(f"lash_y{s}", [ec + V(s * 0.03, 0.03, -0.004), ec + V(s * 0.045, 0.045, 0.0)], [0.006, 0.003], sides=4), spec["hair"], ["head"]))
        out += brow(spec, tag, s, x=0.064, y=0.085, inner=0.008, outer=-0.002, w=0.05, th=0.011)
        out.append(part(E(f"cheek_y{s}", surf(spec, s * 0.1, -0.035, 0.004), (0.026, 0.018, 0.01), seg=6, rings=4), "blush3", ["head"]))
    out += mouth_open(spec, tag, 0.055, 0.04, -0.09, smile=0.9, tongue=True)
    return out


BUILDERS = [build_red, build_blue, build_green, build_yellow]

# ─────────────────────────────── rig ───────────────────────────────


def bone_layout(spec, ponytail=False):
    """(name, head, tail, parent) in game coords. Same names + directions for every carrier."""
    B = [
        ("root", V(0, 0, 0), V(0, 0.12, 0), None),
        ("pelvis", V(0, HIP_Y, 0), V(0, spec["chest_base"] - 0.12, 0), "root"),
        ("spine", V(0, spec["chest_base"] - 0.12, 0), V(0, spec["chest_base"], 0), "pelvis"),
        ("chest", V(0, spec["chest_base"], 0), V(0, spec["chest_top"], 0), "spine"),
        ("neck", V(0, spec["chest_top"], 0), V(0, spec["neck_top"], 0), "chest"),
        ("head", V(0, spec["neck_top"], 0), V(0, spec["neck_top"] + 0.3, 0), "neck"),
    ]
    for s, side in ((-1, "L"), (1, "R")):
        sh_, el, wr, d = arm_points(spec, s)
        x = s * spec["hip_x"]
        B += [
            (f"shoulder_{side}", V(s * 0.05, spec["sh_y"], 0), sh_, "chest"),
            (f"upperarm_{side}", sh_, el, f"shoulder_{side}"),
            (f"forearm_{side}", el, wr, f"upperarm_{side}"),
            (f"hand_{side}", wr, wr + d * 0.11, f"forearm_{side}"),
            (f"thigh_{side}", V(x, HIP_Y, 0), V(x, KNEE_Y, 0), "pelvis"),
            (f"shin_{side}", V(x, KNEE_Y, 0), V(x, ANKLE_Y, 0), f"thigh_{side}"),
            (f"foot_{side}", V(x, ANKLE_Y, 0), V(x, GROUND + 0.02, -0.13), f"shin_{side}"),
        ]
    if ponytail:
        base = spec["head_c"] + V(0, 0.19, 0.11)
        B.append(("ponytail", base, base + V(0, -0.15, 0.2), "head"))
        B[-1] = ("ponytail", spec["head_c"] + V(0, 0.165, 0.12), spec["head_c"] + V(0, 0.0, 0.3), "head")
    return B


def make_rig(name, spec, parent, ponytail=False):
    data = bpy.data.armatures.new(name)
    rig = sh.link(bpy.data.objects.new(name, data))
    rig.parent = parent
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for bname, h, t, par in bone_layout(spec, ponytail):
        eb = data.edit_bones.new(bname)
        eb.head = G(*h)
        eb.tail = G(*t)
        eb.roll = 0.0
        if par:
            eb.parent = data.edit_bones[par]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")
    data.display_type = "STICK"
    for b in data.bones:
        b.use_deform = True
    return rig


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length


def skin(rig, parts, name):
    data = rig.data
    for obj, bones in parts:
        for b in bones:
            if b not in obj.vertex_groups:
                obj.vertex_groups.new(name=b)
        segs = {b: (data.bones[b].head_local.copy(), data.bones[b].tail_local.copy()) for b in bones}
        for v in obj.data.vertices:
            p = obj.matrix_world @ v.co
            if len(bones) == 1:
                obj.vertex_groups[bones[0]].add([v.index], 1.0, "REPLACE")
                continue
            ds = sorted((seg_dist(p, *segs[b]), b) for b in bones)[:2]
            w = [1.0 / (d + 0.012) ** 4 for d, _ in ds]
            tot = sum(w)
            for (d, b), wi in zip(ds, w):
                if wi / tot > 0.02:
                    obj.vertex_groups[b].add([v.index], wi / tot, "REPLACE")
    body = sh.join([o for o, _ in parts], name)
    body.parent = rig
    body.matrix_parent_inverse = rig.matrix_world.inverted()
    mod = body.modifiers.new("rig", "ARMATURE")
    mod.object = rig
    return body


# ─────────────────────────────── build all four ───────────────────────────────
CHAR = {}
for i, spec in enumerate(SPECS):
    PARTS.clear()
    root = ddg.make_root(spec["id"])
    root.location = (i * 0.0, 0, 0)
    rig = make_rig(f"{spec['id']}_rig", spec, root, ponytail=(i == 3))
    BUILDERS[i](spec)
    body = skin(rig, list(PARTS), f"{spec['id']}_body")
    body.color = (*ddg.hex_to_linear_rgba(TEAM[i])[:3], 1.0)  # Blender preview of the team colour
    top = sorted(PART_TRIS.items(), key=lambda kv: -kv[1])
    CHAR[spec["id"]] = dict(root=root, rig=rig, body=body, tris=tri_count(body), parts=top)
    PART_TRIS.clear()

# ─────────────────────────────── shared animation rig + clips ───────────────────────────────
anim_root = ddg.make_root("carrier_anims")
ARIG = make_rig("carrier_anim_rig", SPECS[0], anim_root)
FPS = 30
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)


def rot_game(rig, bone, axis_game, deg):
    ax = G(*axis_game).normalized()
    R = Quaternion(ax, math.radians(deg))
    rest = rig.data.bones[bone].matrix_local.to_quaternion()
    return rest.inverted() @ R @ rest


def combine(bone, *rots, rig=None):
    rig = rig or ARIG
    q = Quaternion()
    for axis, deg in rots:
        q = rot_game(rig, bone, axis, deg) @ q
    return q


ALL = [b.name for b in ARIG.data.bones]


def make_action(name, frames, pose_fn, keys=None):
    """pose_fn(t 0..1) -> {bone: (quat|None, loc_game|None)}. Every bone of the rig is keyed, so clips
    blend cleanly (unchanged channels are dropped by the exporter). Root carries all translation."""
    act = bpy.data.actions.new(name)
    ARIG.animation_data_create()
    ARIG.animation_data.action = act
    pose = ARIG.pose
    step = 1 if frames <= 24 else 2
    fr = list(range(0, frames + 1, step))
    if fr[-1] != frames:
        fr.append(frames)
    for f in fr:
        p = pose_fn(f / frames)
        for b in ALL:
            pb = pose.bones[b]
            pb.rotation_mode = "QUATERNION"
            q, loc = p.get(b, (None, None))
            pb.rotation_quaternion = q if q is not None else Quaternion()
            pb.location = (0, 0, 0)
            if loc is not None:
                rest = ARIG.data.bones[b].matrix_local.to_3x3()
                pb.location = rest.inverted() @ G(*loc)
            pb.keyframe_insert("rotation_quaternion", frame=f + 1)
            if b == "root":
                pb.keyframe_insert("location", frame=f + 1)
    act.use_fake_user = True
    track = ARIG.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 1, act)
    strip.name = name
    track.mute = True
    ARIG.animation_data.action = None
    for pb in pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = (0, 0, 0)
    return act


def S(t, n=1, ph=0.0):
    return math.sin((t * n + ph) * math.tau)


def C(t, n=1, ph=0.0):
    return math.cos((t * n + ph) * math.tau)


def ease(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def lerp(a, b, k):
    return a + (b - a) * k


LEG_LEN = 0.275 + 0.245  # thigh + shin


def stride_drop(t, amp):
    """Hips sit lowest when the legs are spread (contact) and highest when they pass: the stance leg
    swings through +-amp, so the hip drops by LEG_LEN * (1 - cos(stance angle))."""
    return -LEG_LEN * (1 - math.cos(math.radians(amp) * abs(C(t))))


def legs(p, phase, amp, knee, lift=0.0, base_knee=0.0, spread=0.0):
    """Locomotion legs. phase 0..1; left leg forward at phase 0. thigh +X swings forward."""
    for s, side, ph in ((-1, "L", 0.0), (1, "R", 0.5)):
        a = (phase + ph) * math.tau
        th = amp * math.cos(a) + base_knee * 0.5
        sw = max(0.0, math.sin(a))  # swing phase (leg travelling forward): bend the knee
        kn = -(knee * sw + base_knee)
        ft = -0.45 * amp * math.cos(a) * 0.6 - kn * 0.35 + lift * sw
        p[f"thigh_{side}"] = (combine(f"thigh_{side}", (X, th + lift * sw), (Z, s * spread)), None)
        p[f"shin_{side}"] = (combine(f"shin_{side}", (X, kn)), None)
        p[f"foot_{side}"] = (combine(f"foot_{side}", (X, ft)), None)


def arms_swing(p, phase, amp, bend_=15, out=6, fwd=0.0):
    for s, side, ph in ((-1, "L", 0.5), (1, "R", 0.0)):
        a = (phase + ph) * math.tau
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, fwd + amp * math.cos(a)), (Z, s * out)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, bend_ + 0.5 * amp * max(0.0, math.cos(a)))), None)


def carry_arms(p, wob=0.0):
    """Arms reaching forward to a handle at about chest height (the game's IK replaces this when holding)."""
    for s, side in ((-1, "L"), (1, "R")):
        p[f"shoulder_{side}"] = (combine(f"shoulder_{side}", (Y, s * 12)), None)  # shoulders forward
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, 62 + wob), (Z, -s * 10)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 18), (Z, -s * 6)), None)
        p[f"hand_{side}"] = (combine(f"hand_{side}", (X, 20)), None)


def idle(t):
    br = S(t, 1)
    p = {
        "root": (None, (0.008 * S(t, 1, 0.25), 0.004 * br, 0)),
        "pelvis": (combine("pelvis", (Z, 1.5 * S(t, 1, 0.25))), None),
        "spine": (combine("spine", (X, -1.0 * br)), None),
        "chest": (combine("chest", (X, -1.5 * br), (Z, -1.2 * S(t, 1, 0.25))), None),
        "neck": (combine("neck", (Y, 4 * S(t, 0.5))), None),
        "head": (combine("head", (Y, 8 * S(t, 0.5, 0.1)), (X, 2 * br)), None),
    }
    for s, side in ((-1, "L"), (1, "R")):
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, 3 * S(t, 1, 0.2 * s)), (Z, s * 4)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 10 + 3 * br)), None)
        p[f"thigh_{side}"] = (combine(f"thigh_{side}", (Z, s * 2)), None)
    return p


def walk(t):
    p = {"root": (None, (0, stride_drop(t, 30) + 0.012 * abs(S(t, 2)), 0)),
         "pelvis": (combine("pelvis", (Y, 7 * C(t))), None),
         "spine": (combine("spine", (X, -4)), None),
         "chest": (combine("chest", (Y, -10 * C(t)), (X, -2)), None),
         "head": (combine("head", (Y, 3 * C(t)), (X, 3)), None)}
    legs(p, t, 30, 50, base_knee=6)
    arms_swing(p, t, 28, bend_=20)
    return p


def run(t):
    p = {"root": (None, (0, stride_drop(t, 42) + drop_for(10) + 0.03 * abs(S(t, 2)), 0)),
         "pelvis": (combine("pelvis", (Y, 10 * C(t))), None),
         "spine": (combine("spine", (X, -10)), None),
         "chest": (combine("chest", (Y, -14 * C(t)), (X, -6)), None),
         "head": (combine("head", (X, 12)), None)}
    legs(p, t, 42, 85, base_knee=10, lift=8)
    for s, side, ph in ((-1, "L", 0.5), (1, "R", 0.0)):
        a = (t + ph) * math.tau
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, 10 + 50 * math.cos(a)), (Z, s * 8)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 80)), None)
    return p


def jump(t):
    k = ease(t / 0.4)
    p = {"spine": (combine("spine", (X, -6 * k)), None), "chest": (combine("chest", (X, 4 * k)), None),
         "head": (combine("head", (X, -6 * k)), None)}
    for s, side in ((-1, "L"), (1, "R")):
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, 40 * k), (Z, s * 70 * k)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 30 * k)), None)
        tuck = 1.0 if s < 0 else 0.6
        p[f"thigh_{side}"] = (combine(f"thigh_{side}", (X, 55 * k * tuck)), None)
        p[f"shin_{side}"] = (combine(f"shin_{side}", (X, -85 * k * tuck)), None)
        p[f"foot_{side}"] = (combine(f"foot_{side}", (X, 20 * k)), None)
    return p


def crouch_legs(p, d, spread=0.0):
    """Knees bend by d degrees with the feet kept flat (hips drop ~ via root)."""
    for s, side in ((-1, "L"), (1, "R")):
        p[f"thigh_{side}"] = (combine(f"thigh_{side}", (X, d), (Z, s * spread)), None)
        p[f"shin_{side}"] = (combine(f"shin_{side}", (X, -2 * d)), None)
        p[f"foot_{side}"] = (combine(f"foot_{side}", (X, d)), None)


def drop_for(d):
    """Root drop for a knee bend of d degrees (thigh 0.275 + shin 0.245, feet flat)."""
    a = math.radians(d)
    return -(0.275 + 0.245) * (1 - math.cos(a))


def land(t):
    k = math.exp(-((t - 0.25) / 0.2) ** 2) if t > 0.25 else ease(t / 0.25)
    d = 32 * k
    p = {"root": (None, (0, drop_for(d), 0)), "spine": (combine("spine", (X, -12 * k)), None),
         "chest": (combine("chest", (X, -6 * k)), None), "head": (combine("head", (X, 10 * k)), None)}
    crouch_legs(p, d)
    for s, side in ((-1, "L"), (1, "R")):
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, 25 * k), (Z, s * 35 * k)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 20 * k)), None)
    return p


def grab(t):
    k = math.sin(min(1.0, t) * math.pi) * 0.8 + 0.2 * ease(t)
    d = 18 * k
    p = {"root": (None, (0, drop_for(d), 0)), "spine": (combine("spine", (X, -18 * k)), None),
         "chest": (combine("chest", (X, -8 * k)), None), "head": (combine("head", (X, 14 * k)), None)}
    crouch_legs(p, d)
    r = ease(t / 0.6)
    for s, side in ((-1, "L"), (1, "R")):
        p[f"shoulder_{side}"] = (combine(f"shoulder_{side}", (Y, s * 12 * r)), None)
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, 75 * r), (Z, -s * 10 * r)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 15 * r)), None)
        p[f"hand_{side}"] = (combine(f"hand_{side}", (X, 25 * r)), None)
    return p


def release(t):
    k = 1 - ease(t / 0.5)
    shake = math.exp(-((t - 0.6) / 0.18) ** 2)
    p = {"spine": (combine("spine", (X, 6 * shake)), None), "head": (combine("head", (Y, 8 * shake * S(t, 4))), None)}
    for s, side in ((-1, "L"), (1, "R")):
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (X, 60 * k + 10 * shake), (Z, s * (6 + 20 * shake))), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 20 * k + 40 * shake)), None)
        p[f"hand_{side}"] = (combine(f"hand_{side}", (Z, s * 40 * shake * S(t, 5))), None)  # shake the hands out
    return p


def carry_base(p, t, n=1, strain=1.0):
    """Effort: knees bent, weight back against the load, puffing chest, head straining."""
    d = 13 * strain
    p["root"] = (None, (0.006 * S(t, n, 0.25), drop_for(d) + 0.006 * S(t, 2 * n), 0))
    p["spine"] = (combine("spine", (X, 5 * strain)), None)  # lean back against the load
    p["chest"] = (combine("chest", (X, -4 * strain - 2.5 * S(t, 2 * n)), (Z, 2.5 * S(t, n, 0.25))), None)
    p["neck"] = (combine("neck", (X, 6 * strain)), None)
    p["head"] = (combine("head", (X, -4 + 2 * S(t, 2 * n, 0.3)), (Z, 3 * S(t, n))), None)
    carry_arms(p, wob=2.5 * S(t, 2 * n, 0.1))
    return d


def carry_idle(t):
    p = {}
    d = carry_base(p, t, 1)
    crouch_legs(p, d, spread=4)
    return p


def carry_walk(t):
    p = {}
    carry_base(p, t, 1, strain=0.9)
    p["root"] = (None, (0.01 * C(t), stride_drop(t, 22) + drop_for(12) + 0.01 * abs(S(t, 2)), 0))
    p["pelvis"] = (combine("pelvis", (Y, 4 * C(t)), (Z, 3 * C(t))), None)
    legs(p, t, 22, 45, base_knee=14, spread=3)
    return p


def carry_run(t):
    p = {}
    carry_base(p, t, 1, strain=0.8)
    p["root"] = (None, (0.012 * C(t), stride_drop(t, 32) + drop_for(14) + 0.02 * abs(S(t, 2)), 0))
    p["pelvis"] = (combine("pelvis", (Y, 6 * C(t))), None)
    p["spine"] = (combine("spine", (X, -3)), None)
    legs(p, t, 32, 70, base_knee=16, lift=6, spread=3)
    return p


def brace(t):
    tr = S(t, 6)
    p = {"root": (None, (0.004 * tr, drop_for(30), 0)),
         "spine": (combine("spine", (X, 10 + 1.2 * tr)), None),
         "chest": (combine("chest", (X, -6)), None),
         "neck": (combine("neck", (X, 10)), None),
         "head": (combine("head", (X, -8), (Z, 1.5 * tr)), None)}
    crouch_legs(p, 30, spread=12)
    carry_arms(p, wob=2 * tr)
    return p


def stumble(t):
    lurch = math.sin(min(1.0, t / 0.7) * math.pi)
    p = {"root": (None, (0.03 * S(t, 1), drop_for(14 * lurch), 0)),
         "spine": (combine("spine", (X, -22 * lurch), (Z, 8 * S(t, 1.5))), None),
         "chest": (combine("chest", (X, -8 * lurch), (Y, 15 * S(t, 2))), None),
         "head": (combine("head", (X, 18 * lurch), (Y, -12 * S(t, 2))), None)}
    for s, side in ((-1, "L"), (1, "R")):  # windmill arms
        ph = 0.0 if s < 0 else 0.25
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (Z, s * (120 + 35 * S(t, 3, ph)) * lurch), (X, 35 * C(t, 3, ph) * lurch)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 35 * lurch)), None)
    # a big catching step with the right leg
    k = math.sin(min(1.0, t / 0.6) * math.pi)
    p["thigh_R"] = (combine("thigh_R", (X, 45 * k)), None)
    p["shin_R"] = (combine("shin_R", (X, -50 * k)), None)
    p["thigh_L"] = (combine("thigh_L", (X, -18 * k)), None)
    p["shin_L"] = (combine("shin_L", (X, -20 * k)), None)
    p["foot_L"] = (combine("foot_L", (X, 30 * k)), None)
    return p


FALL_TILT, FALL_DROP = 78.0, -0.6


def fall_pose(k, flail=0.0, t=0.0):
    p = {"root": (combine("root", (X, FALL_TILT * k)), (0, FALL_DROP * k + 0.08 * math.sin(k * math.pi), 0.12 * k)),
         "spine": (combine("spine", (X, -10 * k)), None),
         "head": (combine("head", (X, -20 * k), (Y, 10 * flail * S(t, 3))), None)}
    for s, side in ((-1, "L"), (1, "R")):
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (Z, s * (70 + 30 * flail * S(t, 4, 0.25 * (s + 1))) * k), (X, 30 * k)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 40 * k)), None)
        p[f"thigh_{side}"] = (combine(f"thigh_{side}", (X, (35 + 15 * flail * S(t, 4, 0.5 if s < 0 else 0)) * k), (Z, s * 10 * k)), None)
        p[f"shin_{side}"] = (combine(f"shin_{side}", (X, -45 * k)), None)
        p[f"foot_{side}"] = (combine(f"foot_{side}", (X, 20 * k)), None)
    return p


def fall(t):
    return fall_pose(ease(t / 0.75), flail=1 - ease(t), t=t)


def recover(t):
    """Up from the fall pose: roll up to sitting, push off with the hands, pop back up with a little shake."""
    k = 1 - ease(t / 0.8)
    p = fall_pose(k, 0.0, t)
    push = math.sin(min(1.0, t / 0.8) * math.pi)
    d = 40 * push
    crouch_legs(p, d)
    p["root"] = (combine("root", (X, FALL_TILT * k)), (0, FALL_DROP * k + drop_for(d) * (1 - k) + 0.08 * math.sin(k * math.pi), 0.12 * k))
    for s, side in ((-1, "L"), (1, "R")):
        p[f"upperarm_{side}"] = (combine(f"upperarm_{side}", (Z, s * 30 * push), (X, -30 * push)), None)
        p[f"forearm_{side}"] = (combine(f"forearm_{side}", (X, 20 * push)), None)
    shake = math.exp(-((t - 0.9) / 0.07) ** 2)
    p["head"] = (combine("head", (Y, 18 * shake * S(t, 6))), None)
    return p


CLIPS = [("Idle", 60, idle), ("Walk", 12, walk), ("Run", 10, run), ("Jump", 14, jump), ("Land", 10, land),
         ("Grab", 9, grab), ("Release", 12, release), ("Carry_Idle", 40, carry_idle), ("Carry_Walk", 14, carry_walk),
         ("Carry_Run", 12, carry_run), ("Brace", 24, brace), ("Stumble", 18, stumble), ("Fall", 12, fall), ("Recover", 18, recover)]
for name, frames, fn in CLIPS:
    make_action(name, frames, fn)
bpy.context.scene.frame_set(1)

# ─────────────────────────────── validate / save / export ───────────────────────────────
report = {"inside_out_parts": list(INSIDE_OUT)}
for cid, c in CHAR.items():
    lo, hi = ddg.world_bounds(c["root"])
    report[cid] = {
        "tris": c["tris"],
        "bones": len(c["rig"].data.bones),
        "min": [round(lo.x, 3), round(lo.z, 3), round(-hi.y, 3)],
        "max": [round(hi.x, 3), round(hi.z, 3), round(-lo.y, 3)],
        "materials": [m.name for m in c["body"].data.materials],
        "top_parts": c["parts"],
    }
ddg.save_blend(os.path.join(REPO, "art", "blender", "characters", "carriers.blend"))
if globals().get("DDG_EXPORT", True):
    for cid, c in CHAR.items():
        report[cid]["bytes"] = ddg.export_glb(c["root"], os.path.join(REPO, "src", "assets", "models", "characters", f"{cid}.glb"),
                                              meshopt=True, animations=False)
    report["anims_bytes"] = ddg.export_glb(anim_root, os.path.join(REPO, "src", "assets", "animations", "carrier_anims.glb"),
                                           meshopt=True, animations=True)
print("[DDG] carriers:", report)
result = report
