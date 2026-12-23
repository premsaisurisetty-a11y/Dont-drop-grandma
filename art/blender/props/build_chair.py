"""
DON'T DROP GRANDMA! — Grandma's carrying chair (asset id "chair").

Her favourite old armchair, bolted to two carrying poles: turned legs, rounded armrests, a plum
cushion with piping, an OPEN spindle backrest (so her shoulders, arms and hair stay visible),
wrapped grips at the four handles, and years of repairs: duct tape on the cushion, a rope-lashed
rail, a taped leg propped on a folded paper shim, a mustard patch sewn on the lumbar pad and a doily.

Spec (chair-local game axes, metres — from Simulation.buildChair / tuning.chair):
  * pivot = chair body origin on the pole axis (poles at y = 0); front (Grandma's view) = -Z
  * colliders (half extents @ centre): poles (0.04, 0.04, 1.25) @ (±0.55, 0, 0);
    seat (0.42, 0.06, 0.42) @ (0, 0.04, 0.10); backrest (0.42, 0.40, 0.05) @ (0, 0.50, 0.50);
    legs (0.04, 0.19, 0.04) @ (±0.36, -0.20, -0.26 / 0.46)
  * handles FL (-0.55, 0, -1.15)  FR (0.55, 0, -1.15)  RL (-0.55, 0, 1.15)  RR (0.55, 0, 1.15)
  * Grandma sits at (0, 0.10, 0.12)
Meshes: chair_frame, seat_cushion, backrest, armrest_L, armrest_R, pole_L, pole_R,
        grip_FL, grip_FR, grip_RL, grip_RR (grip names = handle ids in tuning.chair.handles)

Run in Blender:  exec(open(r"<repo>/art/blender/props/build_chair.py").read(), {"DDG_REPO": r"<repo>"})
Headless:        blender -b -P art/blender/props/build_chair.py -- <repo>
"""
import importlib
import math
import os
import sys

import bpy
from mathutils import Vector

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
sys.path.insert(0, os.path.join(REPO, "art", "blender", "scripts"))
import ddg_pipeline as ddg
import ddg_shapes as sh

importlib.reload(ddg)
importlib.reload(sh)
G = sh.G

HANDLES = {"FL": (-0.55, -1.15), "FR": (0.55, -1.15), "RL": (-0.55, 1.15), "RR": (0.55, 1.15)}
POLE_R = 0.04
LEG_X, LEG_Z = 0.36, (-0.26, 0.46)
SEAT_TOP = 0.10

# ── colours (sRGB) — warm wood + plum upholstery to sit next to Grandma's cardigan ──
SWATCHES = {
    "wood": 0xC08048, "wood_dark": 0x8E5A31, "wood_light": 0xD49A62,
    "plum": 0x9A4470, "plum_dark": 0x6E2A50, "piping": 0x4E1832, "stitch": 0xF0C4D6,
    "leather": 0x8B5A3C, "leather_dark": 0x5A3826, "brass": 0xE0B44A,
    "rope": 0xCDAE7A, "tape": 0xB9BDC4, "doily": 0xFFF4E2, "paper": 0xF3EBD2, "patch": 0xE2A93B,
}


def grain(x, y):
    """Wood grain strip (256 x 32): long streaks along x (= along each part), lines picked by row."""
    f = 0.5 + 0.5 * math.sin(y * 0.85 + 1.6 * math.sin(x * 0.021 + y * 0.4))
    if f > 0.93:
        return 0xA56A38
    if f > 0.8:
        return 0xB4763F
    return 0xC08048 if (y + x // 64) % 7 else 0xC88A51


ddg.reset_scene(autosave_dir=os.path.join(REPO, "art", "blender", "_autosave"))
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
root = ddg.make_root("chair")
atlas = sh.Atlas("chair_atlas", SWATCHES, width=256, swatch_rows=1, strip=grain, strip_rows=32)
MAT = sh.material("DDG_ChairAtlas", atlas.image, 0.72)
MAT_BRASS = sh.material("DDG_ChairBrass", atlas.image, 0.32, 0.65)
PARTS = []  # (obj, name)


def finish(objs, name, brass=()):
    """Join into one named mesh; faces from `brass` objects use the metal material."""
    for o in objs:
        o["is_brass"] = 1 if o in brass else 0
        o.data.materials.clear()
        o.data.materials.append(MAT)
        o.data.materials.append(MAT_BRASS)
        for p in o.data.polygons:
            p.material_index = 1 if o in brass else 0
    m = sh.join(objs, name) if len(objs) > 1 else objs[0]
    m.name = m.data.name = name
    sh.smooth(m, 50)
    m.parent = root
    PARTS.append(m)
    return m


def wood(obj, a, b, band=0.5):
    return atlas.paint_strip(obj, a, b, band)


# ── carrying poles: straight, reinforced with brass bands where the rails meet, brass end caps ──
for side, x in (("L", -0.55), ("R", 0.55)):
    pole = sh.tube(f"pole_{side}_wood", [G(x, 0, -1.235), G(x, 0, 1.235)], [POLE_R, POLE_R], sides=8)
    wood(pole, (x, 0, -1.25), (x, 0, 1.25), 0.3 if side == "L" else 0.7)
    bands = []
    for z in LEG_Z:
        b = sh.tube(f"band_{side}_{z}", [G(x, 0, z - 0.035), G(x, 0, z + 0.035)], [POLE_R + 0.006] * 2, sides=8)
        atlas.paint(b, "brass")
        bands.append(b)
    caps = []
    for z in (-1.235, 1.235):
        c = sh.ellipsoid(f"cap_{side}_{z}", G(x, 0, z), (0.047, 0.03, 0.047), seg=6, rings=4)
        atlas.paint(c, "brass")
        caps.append(c)
    finish([pole, *bands, *caps], f"pole_{side}", brass=[*bands, *caps])

# ── wrapped grips at the four handles (separate meshes: the renderer tints them per player) ──
for hid, (x, z) in HANDLES.items():
    d = 1 if z > 0 else -1
    pts = [G(x, 0, z + d * t) for t in (-0.1, -0.06, -0.02, 0.02, 0.06, 0.095)]
    grip = sh.tube(f"grip_{hid}", pts, [0.049, 0.052, 0.052, 0.052, 0.052, 0.049], sides=6,
                   ripple=lambda i, k: 1.0 + 0.07 * math.sin(k / 6 * math.tau + i * 2.1))
    atlas.paint(grip, lambda c: "leather_dark" if int((math.atan2(c[1], c[0] - x) + 3.2) * 2 + c[2] * 40) % 2 else "leather")
    finish([grip], f"grip_{hid}")

# ── frame: seat apron, turned legs, pole rails with rope lashing, a taped leg on a paper shim ──
frame = []
SEAT_FRONT = -0.19  # visual seat front: her shins hang at z ≈ -0.26 (collider front is -0.32)
for s_ in (-1, 1):
    side_rail = sh.superellipsoid(f"apron_side_{s_}", G(s_ * 0.385, 0.008, 0.1), (0.035, 0.41, 0.032), e=0.3, seg=6, rings=4)
    wood(side_rail, (s_ * 0.385, 0.008, -0.31), (s_ * 0.385, 0.008, 0.51), 0.45)
    frame.append(side_rail)
back_rail = sh.superellipsoid("apron_back", G(0, 0.008, 0.49), (0.39, 0.03, 0.032), e=0.3, seg=6, rings=4)
wood(back_rail, (-0.39, 0.008, 0.49), (0.39, 0.008, 0.49), 0.5)
frame.append(back_rail)


def front_z(x):
    t = max(0.0, min(1.0, (abs(x) - 0.19) / 0.16))
    t = t * t * (3 - 2 * t)
    return SEAT_FRONT - 0.1 * t  # -0.19 in the middle, -0.29 at the legs


front_pts = [G(x, 0.008, front_z(x)) for x in (-0.38, -0.3, -0.2, 0.0, 0.2, 0.3, 0.38)]
front_rail = sh.tube("apron_front", front_pts, [0.03] * 7, sides=5)
wood(front_rail, (-0.38, 0.008, -0.25), (0.38, 0.008, -0.25), 0.4)
frame.append(front_rail)
LEG_PROFILE = [(0.0, 0.034), (0.07, 0.028), (0.16, 0.036), (0.25, 0.026), (0.33, 0.024), (0.374, 0.031)]  # +cap = floor at -0.39
for lx in (-LEG_X, LEG_X):
    for lz in LEG_Z:
        repaired = lx > 0 and lz > 0  # rear-right: the wobbly one
        prof = [(d, r) for d, r in LEG_PROFILE] if not repaired else [(d * 0.96, r * 0.97) for d, r in LEG_PROFILE]
        leg = sh.lathe(f"leg_{lx}_{lz}", G(lx, -0.005, lz), Vector((0, 0, -1)), prof, sides=6)
        wood(leg, (lx, 0, lz), (lx, -0.39, lz), 0.2 if repaired else 0.8)
        frame.append(leg)
        if repaired:
            tape = sh.tube("leg_tape", [G(lx, -0.2, lz), G(lx, -0.16, lz)], [0.036, 0.036], sides=6, caps=False)
            atlas.paint(tape, "tape")
            shim = sh.superellipsoid("shim", G(lx + 0.004, -0.382, lz), (0.04, 0.035, 0.008), e=0.2, seg=6, rings=4)
            atlas.paint(shim, "paper")
            frame += [tape, shim]
for z in LEG_Z:
    # rear: one rail pole to pole; front: two stubs pole -> front leg (her shins hang in the middle)
    spans = [(-0.53, 0.53)] if z > 0 else [(-0.53, -0.33), (0.33, 0.53)]
    for x0, x1 in spans:
        rail = sh.tube(f"rail_{z}_{x0}", [G(x0, 0, z), G(x1, 0, z)], [0.022, 0.022], sides=5)
        wood(rail, (x0, 0, z), (x1, 0, z), 0.6)
        frame.append(rail)
rope = sh.torus("rope", G(-0.47, 0, -0.26), G(1, 0, 0), 0.03, 0.009, seg=6, sides=3)
atlas.paint(rope, "rope")
frame.append(rope)
finish(frame, "chair_frame")

# ── seat cushion: plump plum cushion with darker piping and a duct-tape X ──
CUSH_Z0, CUSH_Z1 = SEAT_FRONT, 0.465
cushion = sh.superellipsoid("cushion", G(0, 0.07, (CUSH_Z0 + CUSH_Z1) / 2), (0.385, (CUSH_Z1 - CUSH_Z0) / 2, 0.032), e=0.32, seg=10, rings=6)  # top = 0.102
atlas.paint(cushion, "plum")
ring = []
for i in range(9):
    a = i / 8 * math.tau
    cx, cz = math.cos(a), math.sin(a)
    ring.append(G(0.38 * math.copysign(abs(cx) ** 0.3, cx), 0.072,
                  (CUSH_Z0 + CUSH_Z1) / 2 + (CUSH_Z1 - CUSH_Z0) / 2 * 0.985 * math.copysign(abs(cz) ** 0.3, cz)))
piping = sh.tube("piping", ring, [0.01] * len(ring), sides=4, caps=False)
atlas.paint(piping, "piping")
tape = []
for ang in (35, -35):
    t = sh.superellipsoid(f"tape_{ang}", G(-0.27, 0.104, -0.1), (0.075, 0.022, 0.004), e=0.15, seg=4, rings=3)
    sh.rotate_local(t, (0, 0, ang), G(-0.27, 0.104, -0.1))
    atlas.paint(t, "tape")
    tape.append(t)
finish([cushion, piping, *tape], "seat_cushion")

# ── open backrest: two stiles, an arched crest rail, three turned spindles, a low lumbar pad ──
BZ = 0.5
back = []
for s in (-1, 1):
    st = sh.tube(f"stile_{s}", [G(s * 0.385, 0.05, BZ + 0.01), G(s * 0.39, 0.82, BZ - 0.005)], [0.033, 0.03], sides=6)
    wood(st, (s * 0.385, 0.05, BZ), (s * 0.39, 0.82, BZ), 0.35)
    back.append(st)
def crest_y(x):
    t = max(0.0, min(1.0, (abs(x) - 0.17) / 0.15))
    t = t * t * (3 - 2 * t)
    return 0.752 + 0.103 * t  # 0.752 in the middle (her bun clears it), 0.855 at the stiles


crest = [G(x, crest_y(x), BZ + 0.014) for x in (-0.39, -0.3, -0.2, -0.08, 0.08, 0.2, 0.3, 0.39)]
crest_o = sh.tube("crest", crest, [0.034] * 8, sides=6)
wood(crest_o, (-0.39, 0.8, BZ), (0.39, 0.8, BZ), 0.55)
back.append(crest_o)
lumbar_rail = sh.tube("lumbar_rail", [G(-0.37, 0.355, BZ), G(0.37, 0.355, BZ)], [0.022, 0.022], sides=6)
wood(lumbar_rail, (-0.37, 0.355, BZ), (0.37, 0.355, BZ), 0.15)
back.append(lumbar_rail)
for x in (-0.17, 0.0, 0.17):
    top = crest_y(x)
    sp = sh.lathe(f"spindle_{x}", G(x, 0.355, BZ + 0.008), Vector((0, 0, 1)),
                  [(0.0, 0.017), (0.12, 0.024), ((top - 0.355) * 0.6, 0.015), (top - 0.355, 0.018)], sides=4)
    wood(sp, (x, 0.355, BZ), (x, top, BZ), 0.9)
    back.append(sp)
pad = sh.superellipsoid("lumbar_pad", G(0, 0.235, BZ - 0.012), (0.345, 0.034, 0.105), e=0.35, seg=8, rings=5)
atlas.paint(pad, "plum")
back.append(pad)
patch = sh.superellipsoid("patch", G(0.13, 0.25, BZ + 0.022), (0.06, 0.004, 0.05), e=0.2, seg=4, rings=3)
atlas.paint(patch, "patch")
back.append(patch)
DOILY_X = -0.3
doily = sh.ellipsoid("doily", G(DOILY_X, crest_y(DOILY_X) + 0.002, BZ + 0.014), (0.08, 0.034, 0.012), seg=6, rings=3,
                     deform=lambda d, p: p + Vector((0, 0, -2.4 * p.y * p.y)) + Vector((0, 0, 0)) * 0)
for v in doily.data.vertices:  # scalloped edge
    ang = math.atan2(v.co.y - G(0, 0, BZ).y, v.co.x - DOILY_X)
    v.co.x = DOILY_X + (v.co.x - DOILY_X) * (1 + 0.08 * math.sin(ang * 8))
atlas.paint(doily, "doily")
back.append(doily)
finish(back, "backrest")

# ── armrests: rounded rails ending in a little scroll, on turned front posts ──
for side, s in (("L", -1), ("R", 1)):
    AH = globals().get("ARM_H", 0.35)
    arm_pts = [G(s * 0.40, AH - 0.03, 0.44), G(s * 0.405, AH, 0.15), G(s * 0.41, AH + 0.002, -0.1),
               G(s * 0.41, AH - 0.01, -0.21), G(s * 0.41, AH - 0.045, -0.235)]
    arm = sh.tube(f"arm_{side}", arm_pts, [0.03, 0.036, 0.036, 0.037, 0.03], sides=6)
    wood(arm, (s * 0.4, 0.43, 0.44), (s * 0.4, 0.43, -0.24), 0.65)
    post = sh.lathe(f"post_{side}", G(s * 0.4, 0.06, -0.19), Vector((0, 0, 1)),
                    [(0.0, 0.026), (0.1, 0.02), (0.18, 0.026), (AH - 0.07, 0.02)], sides=5)
    wood(post, (s * 0.4, 0.06, -0.19), (s * 0.4, AH, -0.19), 0.25)
    finish([arm, post], f"armrest_{side}")

bpy.context.view_layer.update()
lo, hi = ddg.world_bounds(root)
tris = 0
per = {}
for o in root.children:
    o.data.calc_loop_triangles()
    per[o.name] = len(o.data.loop_triangles)
    tris += per[o.name]
out = {"min_game": [round(lo.x, 3), round(lo.z, 3), round(-hi.y, 3)], "max_game": [round(hi.x, 3), round(hi.z, 3), round(-lo.y, 3)],
       "triangles": tris, "per_mesh": per}
# always save as chair.blend: the open file must never keep another asset's path after a reset
ddg.save_blend(os.path.join(REPO, "art", "blender", "props", "chair.blend"))
if globals().get("DDG_EXPORT", True):
    out["bytes"] = ddg.export_glb(root, os.path.join(REPO, "src", "assets", "models", "props", "chair.glb"), meshopt=True)
print("[DDG] chair:", out)
result = out
