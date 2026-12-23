"""Town kit (env_town): houses, gardens, park, market, shop signs, Bingo Hall, seaside."""
import math

import bmesh
from mathutils import Vector

import ddg_shapes as sh
from env_common import lathe, V, G, box, rbox, sph, cyl, tube, quad, part, finish, gable_roof, stripes_x, poly_prism

UP = Vector((0, 0, 1))



def _window(p, tag, c, w=0.9, h=1.0, box_flowers=True):
    part(p, box(f"{tag}pane", V(c.x, c.y, c.z + 0.01), (w, h, 0.02)), "glass")
    for name, cc, s in (("t", V(c.x, c.y + h / 2, c.z + 0.04), (w + 0.12, 0.08, 0.08)), ("b", V(c.x, c.y - h / 2, c.z + 0.06), (w + 0.2, 0.08, 0.14)),
                        ("l", V(c.x - w / 2, c.y, c.z + 0.04), (0.08, h, 0.08)), ("r", V(c.x + w / 2, c.y, c.z + 0.04), (0.08, h, 0.08)),
                        ("m", V(c.x, c.y, c.z + 0.04), (0.05, h, 0.05))):
        part(p, box(f"{tag}{name}", cc, s), "white")
    if box_flowers:
        part(p, box(f"{tag}fbox", V(c.x, c.y - h / 2 - 0.12, c.z + 0.16), (w + 0.1, 0.2, 0.22)), "wood")
        for k in range(4):
            part(p, sph(f"{tag}fl{k}", V(c.x - w / 2 + 0.15 + k * (w - 0.3) / 3, c.y - h / 2 + 0.0, c.z + 0.16), 0.09, seg=5, rings=3),
                 ["flower_r", "flower_y", "flower_p", "flower_w"][k % 4])


def house_cottage(root):
    p = []
    part(p, rbox("walls", V(0, 1.6, 0), (5.4, 3.2, 4.4), e=0.12, seg=8, rings=4), lambda c: "p_shade" if c.y < 0.35 else "p_base", "p")
    part(p, box("plinth", V(0, 0.15, 0), (5.5, 0.3, 4.5)), "concrete_dk")
    part(p, gable_roof("roof", V(0, 3.15, 0), 5.4, 1.75, 4.4, overhang=0.3), "roof_red")
    part(p, box("chimney", V(1.6, 4.5, -0.6), (0.6, 1.1, 0.6)), "brick")
    part(p, box("chimneycap", V(1.6, 5.08, -0.6), (0.72, 0.1, 0.72)), "concrete_dk")
    part(p, rbox("door", V(0, 1.05, 2.22), (1.0, 2.0, 0.08), e=0.2, seg=6, rings=4), "wood")
    part(p, sph("knob", V(0.32, 1.0, 2.28), 0.05, seg=5, rings=3), "brass")
    part(p, box("step", V(0, 0.1, 2.5), (1.4, 0.2, 0.5)), "concrete")
    part(p, gable_roof("porch", V(0, 2.2, 2.45), 1.5, 0.45, 0.6, overhang=0.08), "roof_red")
    for x in (-1.75, 1.75):
        _window(p, f"w{x}", V(x, 1.7, 2.2))
    _window(p, "attic", V(0, 3.75, 2.23), w=0.7, h=0.55, box_flowers=False)
    return finish(p, "house_cottage", root)


def house_tall(root):
    p = []
    part(p, rbox("walls", V(0, 2.45, 0), (4.6, 4.9, 4.4), e=0.1, seg=8, rings=4), lambda c: "p_shade" if c.y < 0.35 or 2.35 < c.y < 2.55 else "p_base", "p")
    part(p, box("band", V(0, 2.45, 0), (4.7, 0.15, 4.5)), "white")
    part(p, gable_roof("roof", V(0, 4.85, 0), 4.6, 1.85, 4.4, overhang=0.3), "roof_slate")
    part(p, rbox("door", V(-1.1, 1.05, 2.22), (1.0, 2.0, 0.08), e=0.2, seg=6, rings=4), "blue")
    part(p, box("step", V(-1.1, 0.1, 2.45), (1.3, 0.2, 0.4)), "concrete")
    part(p, rbox("awning", V(-1.1, 2.25, 2.45), (1.3, 0.1, 0.5), e=0.3, seg=6, rings=3), "wood_dk")
    _window(p, "w1", V(0.9, 1.4, 2.2))
    for x in (-1.1, 0.9):
        _window(p, f"u{x}", V(x, 3.55, 2.2))
    part(p, cyl("satellite", V(1.5, 5.1, -0.2), V(1.6, 5.35, 0.1), 0.25, 0.05, sides=8), "grey_lt")  # waiting for bingo results
    return finish(p, "house_tall", root)


def shopfront(root):
    p = []
    part(p, box("walls", V(0, 2.2, -0.2), (6.0, 4.4, 3.6)), lambda c: "brick" if c.y < 0.6 else "cream")
    part(p, box("parapet", V(0, 4.5, -0.2), (6.0, 0.25, 3.6)), "white")
    part(p, box("signbg", V(0, 3.75, 1.62), (5.6, 1.0, 0.06)), "wood_dk")
    part(p, box("window", V(-0.9, 1.45, 1.61), (3.2, 1.7, 0.04)), "glow_pane", "l")
    part(p, box("sill", V(-0.9, 0.55, 1.68), (3.4, 0.12, 0.2)), "white")
    part(p, rbox("door", V(1.85, 1.1, 1.62), (1.0, 2.2, 0.06), e=0.2, seg=6, rings=4), "glass_dk")
    for x in (-2.55, 0.75):
        part(p, box(f"frame{x}", V(x, 1.45, 1.66), (0.1, 1.8, 0.1)), "white")
    # striped awning (paint stripes = shop colour, cream between)
    w = 6.0
    for i in range(10):
        x0 = -w / 2 + i * w / 10
        seg = rbox(f"awn{i}", V(x0 + w / 20, 2.92, 2.0), (w / 10, 0.1, 0.9), e=0.2, seg=4, rings=3)
        for v in seg.data.vertices:  # slope down towards the street
            g = sh.to_game(v.co)
            v.co = G(g[0], g[1] - (g[2] - 1.55) * 0.35, g[2])
        part(p, seg, "p_base" if i % 2 == 0 else "cream", "p" if i % 2 == 0 else "m")
    for k in range(10):
        part(p, sph(f"scallop{k}", V(-2.7 + k * 0.6, 2.72, 2.42), (0.3, 0.1, 0.04), seg=6, rings=3), "p_base" if k % 2 == 0 else "cream", "p" if k % 2 == 0 else "m")
    part(p, box("planter", V(-0.9, 0.25, 1.85), (2.6, 0.5, 0.3)), "wood")
    for k in range(5):
        part(p, sph(f"plant{k}", V(-2.0 + k * 0.55, 0.6, 1.85), 0.2, seg=6, rings=4), "leaf" if k % 2 else "leaf_lt")
    return finish(p, "shopfront", root)


def shop_sign(root, pid):
    p = []
    part(p, box("board", V(0, 0.4, 0.0), (3.2, 0.8, 0.1)), "wood_dk")
    part(p, quad("face", V(0, 0.4, 0.051), 3.16, 0.76, pid), None, "s")
    for x in (-1.3, 1.3):
        part(p, cyl(f"bolt{x}", V(x, 0.4, 0.05), V(x, 0.4, 0.07), 0.03, sides=6), "brass")
    return finish(p, pid, root)


def bingo_hall(root):
    """Front face at z = 0 (the old end-wall collider's face); the building goes back to z = -6, the canopy out to +2."""
    p = []
    part(p, box("hall", V(0, 3.0, -3.0), (20.0, 6.0, 6.0)), lambda c: "purple_dk" if c.y < 0.8 else "pink")
    part(p, box("cornice", V(0, 6.05, -3.0), (20.2, 0.3, 6.2)), "gold")
    part(p, box("tower", V(0, 4.3, -2.4), (9.0, 8.6, 4.8)), "cream")
    part(p, box("towercap", V(0, 8.75, -2.4), (9.3, 0.3, 5.0)), "gold")
    for k, x in enumerate((-3.0, 3.0)):
        part(p, cyl(f"finial{k}", V(x, 8.9, -0.4), V(x, 9.0, -0.4), 0.18, 0.1, sides=8), "gold")
    # BINGO marquee board (12 x 1.5 sign face = the bingo_signage prop in env_signs), bulbs glowing around it
    part(p, box("marquee", V(0, 6.8, 0.06), (12.4, 1.9, 0.12)), "purple_dk")
    for k in range(24):
        x = -6.0 + k * 0.52
        for y in (5.82, 7.78):
            part(p, sph(f"bulb{k}{y}", V(x, y, 0.13), 0.07, seg=5, rings=3), "glow_bulb", "l")
    # entrance: pillars, double doors (match the old 3.2 x 2.55 doors), curved canopy, steps
    for x in (-2.2, 2.2):
        part(p, cyl(f"pillar{x}", V(x, 0, 0.3), V(x, 3.2, 0.3), 0.22, sides=10), "white")
        part(p, cyl(f"pcap{x}", V(x, 3.1, 0.3), V(x, 3.3, 0.3), 0.3, sides=10), "gold")
    for s in (-1, 1):
        part(p, rbox(f"door{s}", V(s * 0.8, 1.3, 0.04), (1.56, 2.55, 0.08), e=0.15, seg=6, rings=4), "purple")
        part(p, box(f"doorwin{s}", V(s * 0.8, 1.8, 0.09), (0.9, 0.8, 0.02)), "glow_warm", "l")
        part(p, cyl(f"handle{s}", V(s * 0.12, 0.95, 0.09), V(s * 0.12, 1.45, 0.09), 0.03, sides=6), "gold")
    canopy = rbox("canopy", V(0, 3.4, 1.0), (6.4, 0.3, 2.0), e=0.35, seg=12, rings=4)
    part(p, canopy, "gold")
    part(p, box("canopyedge", V(0, 3.22, 1.98), (6.0, 0.1, 0.04)), "glow_bulb", "l")
    part(p, box("step1", V(0, 0.06, 0.6), (5.0, 0.12, 1.2)), "concrete")
    part(p, box("carpet", V(0, 0.125, 0.6), (2.0, 0.01, 1.2)), "red")
    # round windows along the hall (portholes: "the bingo cruise ship")
    for x in (-8.2, -5.8, 5.8, 8.2):
        part(p, cyl(f"port{x}", V(x, 3.4, 0.0), V(x, 3.4, 0.06), 0.62, sides=14), "gold")
        part(p, cyl(f"portg{x}", V(x, 3.4, 0.04), V(x, 3.4, 0.08), 0.5, sides=14), "glow_warm", "l")
    # poster frames either side of the door (their pictures are in bingo_signage)
    for x in (-3.6, 3.6):
        part(p, box(f"poster{x}", V(x, 1.7, 0.02), (1.1, 0.85, 0.04)), "gold")
    return finish(p, "bingo_hall", root)


def bingo_signage(root):
    """Everything on the Bingo Hall that uses the sign texture; placed at the bingo_hall origin."""
    p = []
    part(p, quad("bingo", V(0, 6.8, 0.125), 12.0, 1.5, "bingo_marquee"), None, "s")
    for x, r in ((-3.6, "picture_bingo"), (3.6, "picture_portrait")):
        part(p, quad(f"posterface{x}", V(x, 1.7, 0.045), 0.96, 0.72, r), None, "s")
    return finish(p, "bingo_signage", root)


def picket_fence(root):
    """2 m module, the most repeated prop in the game: thin double-sided pickets (no hidden side faces), ~54 tris."""
    p = []
    for y in (0.3, 0.68):
        part(p, box(f"rail{y}", V(0, y, -0.02), (2.0, 0.07, 0.03)), "p_shade", "p")
    bm = bmesh.new()
    for k in range(6):
        x = -0.85 + k * 0.34
        outline = [(x - 0.055, 0.02), (x + 0.055, 0.02), (x + 0.055, 0.82), (x, 0.95), (x - 0.055, 0.82)]
        front = [bm.verts.new(G(px, py, 0.03)) for px, py in outline]
        back = [bm.verts.new(G(px, py, 0.0)) for px, py in reversed(outline)]
        bm.faces.new(front)
        bm.faces.new(back)
    o = sh.bm_to_obj(bm, "pickets")
    for poly in o.data.polygons:  # front faces must point to +Z game (Blender -Y), backs to -Z
        c = poly.center
        if (c.y < -0.015 and poly.normal.y > 0) or (c.y > -0.015 and poly.normal.y < 0):
            poly.flip()
    part(p, o, "p_base", "p", smooth=10)
    return finish(p, "picket_fence", root)


def hedge(root):
    p = []
    part(p, rbox("hedge", V(0, 0.5, 0), (2.0, 1.0, 0.8), e=0.45, seg=10, rings=5), "p_base", "p", smooth=70)
    for k in range(3):
        part(p, sph(f"tuft{k}", V(-0.6 + k * 0.6, 0.9, 0.05 * (k - 1)), (0.35, 0.1, 0.3), seg=6, rings=3), "p_light", "p", smooth=70)
    return finish(p, "hedge", root)


def tree_round(root):
    p = []
    part(p, cyl("trunk", V(0, 0, 0), V(0, 2.0, 0), 0.22, 0.13, sides=7), "bark")
    part(p, tube("branch", [V(0, 1.4, 0), V(0.4, 1.9, 0.1)], [0.08, 0.05], sides=5), "bark")
    part(p, sph("crown", V(0, 2.95, 0), (1.25, 1.35, 1.25), seg=10, rings=7), "p_base", "p", smooth=70)
    part(p, sph("crown2", V(0.55, 2.55, 0.35), (0.8, 0.75, 0.75), seg=8, rings=5), "p_shade", "p", smooth=70)
    part(p, sph("crown3", V(-0.5, 2.6, -0.3), (0.85, 0.75, 0.8), seg=8, rings=5), "p_light", "p", smooth=70)
    return finish(p, "tree_round", root)


def tree_tall(root):
    p = []
    part(p, cyl("trunk", V(0, 0, 0), V(0, 1.6, 0), 0.16, 0.1, sides=6), "bark")
    part(p, sph("crown", V(0, 3.3, 0), (0.9, 1.95, 0.9), seg=10, rings=7), lambda c: "p_shade" if c.y < 2.6 else "p_base", "p", smooth=70)
    return finish(p, "tree_tall", root)


def bush(root):
    p = []
    part(p, sph("b1", V(0, 0.42, 0), (0.62, 0.45, 0.6), seg=8, rings=5), "p_base", "p", smooth=70)
    part(p, sph("b2", V(0.35, 0.3, 0.2), (0.35, 0.3, 0.35), seg=6, rings=4), "p_shade", "p", smooth=70)
    part(p, sph("b3", V(-0.35, 0.32, -0.15), (0.35, 0.32, 0.35), seg=6, rings=4), "p_light", "p", smooth=70)
    return finish(p, "bush", root)


def flower_bed(root):
    p = []
    part(p, box("edge", V(0, 0.1, 0), (2.0, 0.2, 0.9)), "brick")
    part(p, box("soil", V(0, 0.21, 0), (1.86, 0.03, 0.76)), "soil")
    cols = ["flower_r", "flower_y", "flower_p", "flower_w", "pink"]
    k = 0
    for i in range(5):
        for j in range(2):
            x, z = -0.72 + i * 0.36, -0.18 + j * 0.36 + (0.08 if i % 2 else 0)
            part(p, sph(f"leaves{k}", V(x, 0.27, z), (0.12, 0.08, 0.12), seg=4, rings=2), "leaf")
            part(p, sph(f"fl{k}", V(x, 0.37, z), 0.075, seg=5, rings=3), cols[k % len(cols)])
            k += 1
    return finish(p, "flower_bed", root)


def planter_box(root):
    p = []
    part(p, rbox("box", V(0, 0.5, 0), (1.0, 1.0, 1.0), e=0.12, seg=8, rings=4), lambda c: "wood_dk" if c.y < 0.12 or c.y > 0.9 else "wood")
    part(p, box("soil", V(0, 0.985, 0), (0.92, 0.03, 0.92)), "soil")
    return finish(p, "planter_box", root)


def planter_plants(root):
    p = []
    for k in range(3):
        part(p, sph(f"clump{k}", V(-0.32 + k * 0.32, 0.25 + (k % 2) * 0.05, 0.0), (0.24, 0.27, 0.34), seg=7, rings=4), "p_base" if k != 1 else "p_shade", "p", smooth=70)
    for k in range(4):
        part(p, sph(f"bloom{k}", V(-0.36 + k * 0.24, 0.46, 0.12 - (k % 2) * 0.24), 0.07, seg=6, rings=3), ["flower_r", "flower_y", "flower_p", "flower_w"][k])
    return finish(p, "planter_plants", root)


def bench(root):
    p = []
    for s in (-1, 1):
        part(p, poly_prism(f"leg{s}", [(-0.26, 0), (0.26, 0), (0.22, 0.45), (0.2, 0.9), (0.14, 0.9), (0.16, 0.45), (-0.2, 0.45), (-0.2, 0.05)], s * 0.7 - 0.03, s * 0.7 + 0.03), "dark")
    # the legs were built in the (z, y) plane: rotate them to face along X
    for o in p:
        for v in o.data.vertices:
            g = sh.to_game(v.co)
            v.co = G(g[2], g[1], g[0])
    for k, z in enumerate((-0.18, 0.0, 0.18)):
        part(p, box(f"slat{k}", V(0, 0.46, z), (1.6, 0.04, 0.14)), "wood")
    for k, y in enumerate((0.62, 0.78)):
        part(p, box(f"back{k}", V(0, y, -0.24), (1.6, 0.11, 0.035)), "wood")
    part(p, box("plaque", V(0, 0.71, -0.21), (0.3, 0.06, 0.01)), "brass")
    return finish(p, "bench", root)


def mailbox(root):
    p = []
    part(p, cyl("post", V(0, 0, 0), V(0, 0.9, 0), 0.045, sides=6), "wood_dk")
    part(p, rbox("box", V(0, 1.03, 0), (0.3, 0.28, 0.44), e=0.4, seg=8, rings=5), "p_base", "p")
    part(p, box("flag", V(0.17, 1.12, -0.08), (0.02, 0.16, 0.1)), "red")
    part(p, cyl("flagpole", V(0.17, 0.98, -0.12), V(0.17, 1.2, -0.12), 0.012, sides=4), "red")
    return finish(p, "mailbox", root)


def lamp_post(root):
    p = []
    part(p, lathe("base", V(0, 0, 0), [(0, 0.18), (0.25, 0.12), (0.4, 0.08)], sides=8), "dark")
    part(p, cyl("pole", V(0, 0.4, 0), V(0, 2.75, 0), 0.05, 0.04, sides=8), "dark")
    part(p, lathe("lantern", V(0, 2.75, 0), [(0, 0.08), (0.1, 0.16), (0.38, 0.14), (0.42, 0.04)], sides=6), "glow_bulb", "l")
    part(p, lathe("roof", V(0, 3.12, 0), [(0, 0.2), (0.13, 0.08), (0.18, 0.02)], sides=6), "dark")
    return finish(p, "lamp_post", root)


def fountain(root):
    p = []
    part(p, lathe("basin", V(0, 0, 0), [(0, 1.3), (0.45, 1.3), (0.5, 1.18), (0.12, 1.12)], sides=18), "concrete", smooth=60)
    part(p, cyl("water", V(0, 0.36, 0), V(0, 0.38, 0), 1.18, sides=18), "water")
    part(p, cyl("column", V(0, 0.3, 0), V(0, 1.1, 0), 0.16, 0.12, sides=10), "concrete")
    part(p, lathe("bowl", V(0, 1.05, 0), [(0, 0.12), (0.18, 0.55), (0.22, 0.5)], sides=14), "concrete")
    part(p, cyl("water2", V(0, 1.24, 0), V(0, 1.26, 0), 0.5, sides=14), "water")
    part(p, sph("spout", V(0, 1.45, 0), (0.12, 0.25, 0.12), seg=8, rings=5), "water")
    part(p, sph("duck", V(0.7, 0.42, 0.3), (0.09, 0.07, 0.07), seg=6, rings=4), "yarn_y")  # a rubber duck
    return finish(p, "fountain", root)


def picnic_table(root):
    p = []
    part(p, box("top", V(0, 0.76, 0), (1.8, 0.06, 0.8)), "wood")
    for s in (-1, 1):
        part(p, box(f"seat{s}", V(0, 0.44, s * 0.62), (1.8, 0.05, 0.26)), "wood")
        for x in (-0.7, 0.7):
            part(p, cyl(f"leg{s}{x}", V(x, 0, s * 0.7), V(x, 0.75, s * 0.12), 0.04, sides=5), "wood_dk")
    part(p, cyl("thermos", V(0.4, 0.79, 0), V(0.4, 0.99, 0), 0.05, sides=8), "red")
    return finish(p, "picnic_table", root)


def garden_gnome(root):
    p = []
    part(p, lathe("body", V(0, 0, 0), [(0, 0.12), (0.18, 0.11), (0.25, 0.07)], sides=8), "blue")
    part(p, sph("head", V(0, 0.29, 0.01), 0.07, seg=8, rings=5), "skin")
    part(p, sph("beard", V(0, 0.24, 0.05), (0.07, 0.07, 0.04), seg=6, rings=4), "beard")
    part(p, lathe("hat", V(0, 0.32, 0), [(0, 0.08), (0.12, 0.04), (0.23, 0.005)], sides=8), "p_base", "p")
    part(p, cyl("dabber", V(0.09, 0.12, 0.05), V(0.1, 0.24, 0.07), 0.02, sides=5), "pink")  # bingo dabber, of course
    return finish(p, "garden_gnome", root)


def stall_counter(root):
    p = []
    part(p, box("counter", V(0, 0.55, 0), (1.0, 1.1, 1.0)), lambda c: "wood" if c.y > 0.12 else "wood_dk")
    part(p, box("top", V(0, 1.13, 0), (1.0, 0.06, 1.0)), "wood_lt")
    for x in (-0.25, 0.25):
        part(p, box(f"plank{x}", V(x, 0.55, 0.505), (0.02, 1.0, 0.01)), "wood_dk")
    return finish(p, "stall_counter", root)


def stall_canopy(root):
    p = []
    for i in range(2):
        seg = box(f"stripe{i}", V(-0.25 + i * 0.5, 0.25, 0), (0.5, 0.06, 1.0))
        for v in seg.data.vertices:
            g = sh.to_game(v.co)
            v.co = G(g[0], g[1] + 0.2 - g[2] * 0.2, g[2])
        part(p, seg, "p_base" if i == 0 else "cream", "p" if i == 0 else "m")
        part(p, sph(f"scallop{i}", V(-0.25 + i * 0.5, 0.1, 0.48), (0.25, 0.09, 0.03), seg=6, rings=3), "p_base" if i == 0 else "cream", "p" if i == 0 else "m")
    return finish(p, "stall_canopy", root)


def stall_post(root):
    p = []
    part(p, box("post", V(0, 1.3, 0), (0.12, 2.6, 0.12)), "wood_dk")
    return finish(p, "stall_post", root)


def goods_flowers(root):
    p = []
    cols = ["flower_r", "flower_y", "flower_p", "pink", "flower_w"]
    for k in range(4):
        x = -0.5 + k * 0.33
        part(p, lathe(f"bucket{k}", V(x, 0, 0), [(0, 0.11), (0.2, 0.13)], sides=8), "steel")
        for j in range(3):
            part(p, sph(f"fl{k}{j}", V(x - 0.06 + j * 0.06, 0.26 + (j % 2) * 0.04, 0.02 * (j - 1)), 0.065, seg=6, rings=3), cols[(k + j) % 5])
    part(p, box("tag", V(0.0, 0.06, 0.36), (0.3, 0.1, 0.02)), "white")
    return finish(p, "goods_flowers", root)


def goods_cookies(root):
    p = []
    for k in range(3):
        x = -0.45 + k * 0.45
        part(p, cyl(f"plate{k}", V(x, 0, 0), V(x, 0.03, 0), 0.2, sides=12), "white")
        for j in range(4):
            a = j * math.pi / 2 + k
            part(p, cyl(f"ck{k}{j}", V(x + math.cos(a) * 0.08, 0.03 + j * 0.025, math.sin(a) * 0.08), V(x + math.cos(a) * 0.08, 0.055 + j * 0.025, math.sin(a) * 0.08), 0.07, sides=8), "cookie")
    part(p, lathe("jar", V(0.5, 0, -0.25), [(0, 0.1), (0.24, 0.1), (0.3, 0.06), (0.34, 0.04)], sides=8), "glass")
    part(p, box("sign", V(0, 0.15, 0.36), (0.36, 0.2, 0.02)), "yellow")
    return finish(p, "goods_cookies", root)


def goods_veg(root):
    p = []
    for k, (sw, r) in enumerate((("red", 0.06), ("orange", 0.055), ("leaf_lt", 0.08))):
        x = -0.45 + k * 0.45
        part(p, box(f"crate{k}", V(x, 0.08, 0), (0.4, 0.16, 0.6)), "wood_lt")
        for j in range(5):
            part(p, sph(f"v{k}{j}", V(x - 0.12 + (j % 3) * 0.12, 0.2 + (j // 3) * 0.04, -0.15 + (j % 2) * 0.3), r, seg=6, rings=4), sw)
    part(p, box("tag", V(0.0, 0.06, 0.36), (0.3, 0.1, 0.02)), "white")
    return finish(p, "goods_veg", root)


def produce_crate(root):
    p = []
    part(p, box("crate", V(0, 0.15, 0), (0.6, 0.3, 0.45)), lambda c: "wood_lt" if c.y > 0.05 else "wood_dk")
    for j in range(6):
        part(p, sph(f"apple{j}", V(-0.18 + (j % 3) * 0.18, 0.34, -0.1 + (j // 3) * 0.2), 0.08, seg=6, rings=4), "red" if j % 2 else "leaf_lt")
    return finish(p, "produce_crate", root)


def bunting(root):
    p = []
    pts = [V(-3.0 + k * 0.5, 0.6 - 0.25 * math.sin(math.pi * k / 12), 0) for k in range(13)]
    part(p, tube("string", pts, [0.012] * len(pts), sides=4, caps=False), "white")
    cols = ["yarn_r", "yarn_y", "yarn_b", "yarn_g", "pink", "flower_p"]
    for k in range(12):
        a, b = pts[k], pts[k + 1]
        m = (a + b) / 2
        part(p, poly_prism(f"flag{k}", [(a.x + 0.05, a.y - 0.01), (b.x - 0.05, b.y - 0.01), (m.x, m.y - 0.32)], -0.01, 0.01), cols[k % len(cols)])
    return finish(p, "bunting", root)


def beach_hut(root):
    p = []
    for i in range(8):
        x = -1.05 + i * 0.3
        part(p, box(f"plank{i}", V(x, 1.1, 0), (0.3, 2.2, 2.2)), "p_base" if i % 2 == 0 else "white", "p" if i % 2 == 0 else "m")
    part(p, gable_roof("roof", V(0, 2.2, 0), 2.2, 0.8, 2.2, overhang=0.1), "white")
    part(p, box("door", V(0, 0.95, 1.11), (0.9, 1.8, 0.04)), "wood")
    part(p, box("deck", V(0, 0.08, 0.1), (2.4, 0.16, 2.4)), "wood_lt")
    return finish(p, "beach_hut", root)


def parasol(root):
    p = []
    part(p, cyl("pole", V(0, 0, 0), V(0, 2.2, 0), 0.03, sides=6), "white")
    part(p, cyl("base", V(0, 0, 0), V(0, 0.08, 0), 0.25, sides=8), "concrete_dk")
    for k in range(8):
        a0, a1 = k / 8 * math.tau, (k + 1) / 8 * math.tau
        bm = bmesh.new()
        up = [bm.verts.new(G(0, 2.3, 0)), bm.verts.new(G(math.cos(a0), 1.85, math.sin(a0))), bm.verts.new(G(math.cos(a1), 1.85, math.sin(a1)))]
        dn = [bm.verts.new(G(0, 2.27, 0)), bm.verts.new(G(math.cos(a0), 1.83, math.sin(a0))), bm.verts.new(G(math.cos(a1), 1.83, math.sin(a1)))]
        bm.faces.new(up)
        bm.faces.new(list(reversed(dn)))
        for i in range(3):
            j = (i + 1) % 3
            bm.faces.new([up[i], up[j], dn[j], dn[i]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        o = sh.bm_to_obj(bm, f"panel{k}")
        part(p, o, "p_base" if k % 2 == 0 else "white", "p" if k % 2 == 0 else "m", smooth=10)
    return finish(p, "parasol", root)


def build(root):
    for fn in (house_cottage, house_tall, shopfront, bingo_hall, picket_fence, hedge, tree_round, tree_tall, bush, flower_bed,
               planter_box, planter_plants, bench, mailbox, lamp_post, fountain, picnic_table, garden_gnome, stall_counter,
               stall_canopy, stall_post, goods_flowers, goods_cookies, goods_veg, produce_crate, bunting, beach_hut, parasol):
        fn(root)


def build_signs(root):
    bingo_signage(root)
    for pid in ("sign_bakery", "sign_veg", "sign_flowers", "sign_yarn", "sign_tea"):
        shop_sign(root, pid)
