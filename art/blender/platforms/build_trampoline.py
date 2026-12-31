"""
DON'T DROP GRANDMA! — giant trampoline -> trampoline.glb (nodes are placed, scaled and moved by the game).

Spec (game axes, metres; T.platforms.tramp and buildPlatform() in src/maps/Platforms.ts). The throw goes to -Z.
  tramp_frame  padded frame 5.3 m square, springs and legs; origin = middle of the bed at rest; legs reach 1.7 m down.
               The large one is the same part 1.25 times as wide
  tramp_bed    the elastic fabric as a bowl exactly one metre deep: the game squashes it (scale Y) to how far it is pressed.
               That is the compression animation, driven by the physics. Origin as tramp_frame
  tramp_lamp   warning lamp, one on every corner; lights up while the bed is being pressed. Origin on the frame
  tramp_pad    soft landing mat 5.2 x 4.8 m with a target; origin in the middle of its top
  duck         one rubber duck for the pond; origin at its water line

Run in Blender:  exec(open(r"<repo>/art/blender/platforms/build_trampoline.py").read(), {"DDG_REPO": r"<repo>"})
"""
import importlib
import math
import os
import sys

REPO = globals().get("DDG_REPO") or (sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.getcwd())
for p in ("scripts", "obstacles", "platforms"):
    sys.path.insert(0, os.path.join(REPO, "art", "blender", p))
import bpy  # noqa: F401  (makes bmesh importable outside Blender)
import bmesh
import platform_common as pc

importlib.reload(pc)
from platform_common import E, G, SE, T, arrow_parts, box, chevron, plate, sh, striped, turned


INNER = 1.98  # half width of the fabric
EDGE = 2.4  # half width of what can be stood on


def build(kit, ddg):
    root = ddg.make_root("trampoline")

    # ── frame ──
    p = []
    colours = ["pink", "yellow", "teal", "orange"]
    n = 4
    for side in range(4):
        a = side * math.pi / 2
        for i in range(n):
            u0, u1 = -EDGE + 2 * EDGE * i / n, -EDGE + 2 * EDGE * (i + 1) / n
            mid, half = (u0 + u1) / 2, (u1 - u0) / 2 - 0.012
            tall = side % 2 == 1  # left and right: stands up, so that nobody steps off sideways
            o = box(f"pad{side}{i}", (mid, 0.05 if tall else -0.05, EDGE + 0.06), (half, 0.19 if tall else 0.09, 0.15 if tall else 0.2), 0.07 if tall else 0.06, rounds=2)
            c, s = math.cos(a), math.sin(a)
            for v in o.data.vertices:  # turn about the vertical (Blender Z)
                x, y = v.co.x, v.co.y
                v.co.x, v.co.y = x * c - y * s, x * s + y * c
            kit.add(p, o, colours[(side + i) % 4], smooth=60)
    for sx in (-1, 1):
        for sz in (-1, 1):
            kit.add(p, E(f"corner{sx}{sz}", (sx * (EDGE + 0.06), -0.05, sz * (EDGE + 0.06)), (0.27, 0.13, 0.27), 12, 7), "purple", smooth=80)
            kit.add(p, T(f"leg{sx}{sz}", [(sx * (EDGE + 0.06), -0.1, sz * (EDGE + 0.06)), (sx * (EDGE + 0.1), -1.7, sz * (EDGE + 0.1))], [0.1, 0.1], 8), "steel")
    rail = [(-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1)]
    for i in range(4):
        (ax, az), (bx, bz) = rail[i], rail[i + 1]
        kit.add(p, T(f"rail{i}", [(ax * (EDGE + 0.02), -0.17, az * (EDGE + 0.02)), (bx * (EDGE + 0.02), -0.17, bz * (EDGE + 0.02))], [0.07, 0.07], 6), "steel_dk")
    m = 9
    for side in range(4):  # springs from the fabric to the frame, zigzag so they read as springs
        for i in range(m):
            u = -INNER + 0.12 + (2 * INNER - 0.24) * i / (m - 1)
            pts = []
            for k in range(6):
                d = INNER - 0.04 + 0.28 * k / 5
                w = 0.035 * (1 if k % 2 else -1) if 0 < k < 5 else 0
                x, z = [(u + w, d), (d, u + w), (u + w, -d), (-d, u + w)][side]
                pts.append((x, -0.02, z))
            kit.add(p, T(f"spring{side}{i}", pts, [0.022] * 6, 4, caps=False), "chrome", smooth=60)
    kit.finish(p, "tramp_frame", root)

    # ── fabric ──
    N = 16
    bm = bmesh.new()
    grid = []
    for i in range(N + 1):
        row = []
        for j in range(N + 1):
            x, z = -INNER + 2 * INNER * i / N, INNER - 2 * INNER * j / N
            k = max(abs(x), abs(z)) / INNER
            r = min(1.0, math.hypot(x, z) / INNER)
            e = max(k, 0.55 * r + 0.45 * k)
            y = 0.0 if e >= 1 else -(1 - max(0.0, (e - 0.72) / 0.28) ** 2 * (3 - 2 * max(0.0, (e - 0.72) / 0.28)))
            row.append(bm.verts.new(G(x, y, z)))
        grid.append(row)
    for i in range(N):
        for j in range(N):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    bm.normal_update()
    if bm.faces[:][N * N // 2].normal.z < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)

    def cloth(c):
        cell = 2 * INNER / N
        i, j = math.floor((c.x + INNER) / cell) - N // 2, math.floor((INNER - c.z) / cell) - N // 2  # -8 … 7, j grows towards -Z
        k = max(abs(i + 0.5), abs(j + 0.5))
        ai = abs(i + 0.5)
        if k > 7:
            return "yellow"
        # a fat arrow: shaft, then a head that narrows towards -Z
        if (-5 <= j < 0 and ai < 1.6) or (0 <= j < 5 and ai < 5 - j):
            return "cream"
        return "blue" if k > 5.6 else "purple"

    p = []
    kit.add(p, sh.bm_to_obj(bm, "bed"), cloth, smooth=80)
    kit.finish(p, "tramp_bed", root)

    p = []
    kit.add(p, turned("lamp", (0, 0.05, 0), (0, 1, 0), [(0, 0.12), (0.1, 0.13), (0.19, 0.09), (0.23, 0.02)], 12), "glow_amber", "l", smooth=80)
    kit.finish(p, "tramp_lamp", root)

    # ── landing mat ──
    p = []
    o = box("mat", (0, -0.12, 0), (2.6, 0.12, 2.4), 0.07, rounds=2)
    kit.add(p, o, "teal", smooth=60)
    for r0, r1, c in ((0.0, 0.62, "yellow"), (0.62, 1.2, "cream"), (1.2, 1.8, "pink")):
        k = 20
        for i in range(k):
            a, b = i / k * math.tau, (i + 1) / k * math.tau
            q = [(math.cos(a) * r1 * 1.15, math.sin(a) * r1), (math.cos(b) * r1 * 1.15, math.sin(b) * r1)]
            q += [(math.cos(b) * r0 * 1.15, math.sin(b) * r0), (math.cos(a) * r0 * 1.15, math.sin(a) * r0)] if r0 else [(0, 0)]
            plate(kit, p, q, 0.012, 0, c, f"ring{r0}{i}")
    for s in (-1, 1):
        for i in range(3):
            plate(kit, p, [(s * 2.3, 1.9 - i * 1.5), (s * 2.3, 1.1 - i * 1.5), (s * 2.42, 1.1 - i * 1.5), (s * 2.42, 1.9 - i * 1.5)], 0.012, 0, "cream", f"dash{s}{i}")
    kit.finish(p, "tramp_pad", root)

    # ── duck ──
    p = []
    kit.add(p, E("dbody", (0, 0.06, 0.03), (0.17, 0.13, 0.23), 12, 8), "yellow", smooth=80)
    kit.add(p, E("dtail", (0, 0.15, 0.23), (0.07, 0.06, 0.09), 8, 5), "yellow", smooth=80)
    kit.add(p, E("dhead", (0, 0.27, -0.13), (0.115, 0.115, 0.115), 10, 7), "yellow", smooth=80)
    kit.add(p, E("dbeak", (0, 0.25, -0.25), (0.055, 0.025, 0.065), 8, 5), "orange", smooth=80)
    for s in (-1, 1):
        kit.add(p, E(f"deye{s}", (s * 0.065, 0.3, -0.215), (0.02, 0.026, 0.02), 6, 5), "black", smooth=80)
        kit.add(p, E(f"dwing{s}", (s * 0.155, 0.09, 0.05), (0.04, 0.07, 0.13), 8, 5), "orange", smooth=80)
    kit.finish(p, "duck", root)
    return root


if __name__ == "__main__" or "DDG_REPO" in globals():
    kit = pc.begin(REPO)
    result = pc.finish_file(kit, build(kit, pc.ddg), "trampoline", REPO)
    print(result)
