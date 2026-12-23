"""
DON'T DROP GRANDMA! — shared shape helpers for scripted Blender assets (game axes in, Blender out).

  G(x, y, z)            game coords (y up, -z forward) -> Blender Vector (x, -z, y)
  ellipsoid / superellipsoid / tube / torus / lathe : build meshes directly (no operators)
  Atlas                 colour-swatch atlas + an optional "grain strip" region; paint() sets UVs
  join / join_ordered / smooth / apply_mods / rotate_local

Used by art/blender/props/* and characters/* build scripts (build_grandma.py has its own copies,
kept so the shipped Grandma stays byte-for-byte reproducible).
"""
import math

import bmesh
import bpy
import mathutils
from mathutils import Matrix, Vector

import ddg_pipeline as ddg


def G(x, y, z):
    return Vector((x, -z, y))


def to_game(v):
    return (v.x, v.z, -v.y)


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bm_to_obj(bm, name):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def ellipsoid(name, center, radii, seg=12, rings=8, deform=None):
    """radii in Blender axes (x width, y depth, z height). deform(dir_game, p_blender) -> p."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    for v in bm.verts:
        d = v.co.copy()
        p = Vector((d.x * radii[0], d.y * radii[1], d.z * radii[2]))
        if deform:
            p = deform(Vector((d.x, d.z, -d.y)), p)
        v.co = p + center
    return bm_to_obj(bm, name)


def superellipsoid(name, center, radii, e=0.35, seg=16, rings=10):
    """Rounded box (e -> 0 boxier, e = 1 ellipsoid). radii in Blender axes."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)

    def sp(c):
        return math.copysign(abs(c) ** e, c)

    for v in bm.verts:
        d = v.co.normalized()
        v.co = Vector((sp(d.x) * radii[0], sp(d.y) * radii[1], sp(d.z) * radii[2])) + center
    return bm_to_obj(bm, name)


def tube(name, points, radii, sides=8, caps=True, ripple=None):
    """Tube through Blender points with parallel-transport frames (no twisting).
    ripple(i, k) -> radius multiplier (e.g. spiral wraps)."""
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
        else:
            a = (prev_t.rotation_difference(t) @ a).normalized()
            a = (a - t * a.dot(t)).normalized()
        prev_t = t
        b = t.cross(a).normalized()
        ring = []
        for k in range(sides):
            ang = k / sides * math.tau
            rr = r * (ripple(i, k) if ripple else 1.0)
            ring.append(bm.verts.new(p + (a * math.cos(ang) + b * math.sin(ang)) * rr))
        rings.append(ring)
    for i in range(n - 1):
        for k in range(sides):
            k2 = (k + 1) % sides
            bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    if caps:
        for ring, tip in ((rings[0], points[0] - (points[1] - points[0]).normalized() * radii[0] * 0.35),
                          (rings[-1], points[-1] + (points[-1] - points[-2]).normalized() * radii[-1] * 0.35)):
            c = bm.verts.new(tip)
            for k in range(sides):
                bm.faces.new((ring[k], ring[(k + 1) % sides], c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to_obj(bm, name)


def lathe(name, base, axis, profile, sides=10):
    """Turned part: profile = [(distance along axis, radius), ...] from `base` along unit `axis`."""
    pts = [base + axis * d for d, _ in profile]
    return tube(name, pts, [r for _, r in profile], sides=sides)


def torus(name, center, axis, R, r, seg=16, sides=6, squash=(1, 1)):
    bm = bmesh.new()
    axis = axis.normalized()
    up = Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))
    a = axis.cross(up).normalized()
    b = axis.cross(a).normalized()
    grid = []
    for i in range(seg):
        u = i / seg * math.tau
        rc = center + (a * math.cos(u) * squash[0] + b * math.sin(u) * squash[1]) * R
        out = (rc - center).normalized()
        grid.append([bm.verts.new(rc + out * math.cos(k / sides * math.tau) * r + axis * math.sin(k / sides * math.tau) * r) for k in range(sides)])
    for i in range(seg):
        for k in range(sides):
            bm.faces.new((grid[i][k], grid[i][(k + 1) % sides], grid[(i + 1) % seg][(k + 1) % sides], grid[(i + 1) % seg][k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_to_obj(bm, name)


def rotate_local(obj, euler_deg, pivot):
    R = mathutils.Euler(tuple(math.radians(a) for a in euler_deg)).to_matrix()
    for v in obj.data.vertices:
        v.co = R @ (v.co - pivot) + pivot


def apply_mods(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    me.name = obj.name
    bpy.data.meshes.remove(old)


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


def smooth(obj, angle=60):
    ddg.smooth(obj, angle)


class Atlas:
    """
    W x H image: the top `rows` x 16 cells of 16 px are flat colour swatches; the rest (if any) is a
    horizontal "strip" (e.g. wood grain) addressed with paint_strip(). Colours are sRGB hex.
    """

    def __init__(self, name, swatches, width=256, swatch_rows=4, strip=None, strip_rows=0):
        self.names = {n: i for i, n in enumerate(swatches)}
        self.W, self.rows, self.strip_rows = width, swatch_rows, strip_rows
        self.H = swatch_rows * 16 + strip_rows
        img = bpy.data.images.new(name, self.W, self.H, alpha=False)
        px = [0.0] * (self.W * self.H * 4)

        def lin(h):
            return tuple(ddg.srgb_to_linear(((h >> s) & 255) / 255) for s in (16, 8, 0))

        for n, hexv in swatches.items():
            i = self.names[n]
            col, row = i % 16, i // 16
            c = lin(hexv)
            for yy in range(16):
                for xx in range(16):
                    k = ((self.H - 1 - (row * 16 + yy)) * self.W + col * 16 + xx) * 4
                    px[k : k + 4] = (*c, 1.0)
        if strip:  # strip(x, y) -> sRGB hex, y in [0, strip_rows)
            for y in range(strip_rows):
                for x in range(self.W):
                    c = lin(strip(x, y))
                    k = (y * self.W + x) * 4  # bottom rows of the image
                    px[k : k + 4] = (*c, 1.0)
        img.pixels.foreach_set(px)
        img.pack()
        self.image = img

    def uv(self, name):
        i = self.names[name]
        col, row = i % 16, i // 16
        return ((col + 0.5) / 16, 1 - (row * 16 + 8) / self.H)

    def strip_uv(self, u, band):
        """u in [0,1] along the strip; band in [0,1] picks the row inside the strip."""
        v = (0.5 + band * (self.strip_rows - 1)) / self.H
        return (0.02 + 0.96 * max(0.0, min(1.0, u)), v)

    def paint(self, obj, swatch):
        """swatch: name, or f(face_centre_game) -> name."""
        me = obj.data
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        uv = me.uv_layers.active.data
        for poly in me.polygons:
            s = swatch(to_game(obj.matrix_world @ poly.center)) if callable(swatch) else swatch
            for li in poly.loop_indices:
                uv[li].uv = self.uv(s)
        return obj

    def paint_strip(self, obj, a_game, b_game, band=0.5):
        """Map the strip along the segment a->b (game coords): grain runs along the part."""
        me = obj.data
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        uv = me.uv_layers.active.data
        a, b = Vector(a_game), Vector(b_game)
        ab = b - a
        L2 = max(ab.length_squared, 1e-9)
        axis = ab.normalized()
        ref = Vector((0, 1, 0)) if abs(axis.y) < 0.9 else Vector((1, 0, 0))
        e1 = axis.cross(ref).normalized()
        e2 = axis.cross(e1)
        for poly in me.polygons:
            for li in poly.loop_indices:
                p = Vector(to_game(obj.matrix_world @ me.vertices[me.loops[li].vertex_index].co))
                t = (p - a).dot(ab) / L2
                perp = p - (a + ab * t)
                ang = math.atan2(perp.dot(e2), perp.dot(e1))  # around the part: grain lines run along it
                b = min(1.0, max(0.0, band + 0.22 * math.sin(ang * 2)))
                uv[li].uv = self.strip_uv(t, b)
        return obj


def material(name, image, rough, metallic=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Linear"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    return mat
