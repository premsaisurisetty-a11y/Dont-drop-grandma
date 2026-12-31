"""
Is the portable copy the same model? Reads two .blend files and compares everything that is in them: every property of every object, mesh
(points, faces, UVs, colours, weights, shape keys), material and node, picture (pixels), armature, action (every key), light, camera, world.

    blender --background --factory-startup --python art/blender/scripts/compare_blend.py -- OLD.blend NEW.blend

Left out on purpose: screens, and the paths that clean_blend.py rewrites.
"""
import hashlib
import sys

import bpy

KINDS = ("scenes", "collections", "objects", "meshes", "curves", "materials", "node_groups", "images", "armatures", "actions", "shape_keys", "lights", "cameras", "worlds", "textures", "texts", "libraries", "fonts", "sounds", "lattices", "metaballs", "volumes", "grease_pencils", "particles", "speakers", "masks", "movieclips", "linestyles")
SKIP = {"rna_type", "bl_rna", "original", "id_data", "library_weak_reference", "session_uid", "is_evaluated", "filepath", "filepath_raw", "filepath_from_user", "preview", "asset_data", "bindcode", "is_dirty", "has_data", "users", "pixels", "view_layers", "depsgraph", "screen", "tag"}


def value(v, depth, seen):
    if v is None or isinstance(v, (bool, int, str, bytes)):
        return v
    if isinstance(v, float):
        return v.hex()
    if isinstance(v, (set, frozenset)):
        return sorted(map(str, v))
    if isinstance(v, bpy.types.ID):
        return f"<{type(v).__name__} {v.name}>"
    if isinstance(v, bpy.types.bpy_struct):
        return struct(v, depth + 1, seen)
    if hasattr(v, "__len__") and not isinstance(v, dict):
        return [value(x, depth + 1, seen) for x in v]
    return str(v)


def struct(s, depth, seen):
    key = (s.as_pointer(), s.bl_rna.identifier)
    if key in seen or depth > 9:
        return "<again>"
    seen = seen | {key}
    out = {}
    for p in s.bl_rna.properties:
        n = p.identifier
        if n in SKIP:
            continue
        try:
            v = getattr(s, n)
        except Exception as e:  # noqa: BLE001 - a property that can't be read is the same fact in both files
            out[n] = type(e).__name__
            continue
        if p.type == "COLLECTION":
            out[n] = [value(x, depth, seen) for x in v]
        else:
            out[n] = value(v, depth, seen)
    for k in (s.keys() if hasattr(s, "keys") and isinstance(s, bpy.types.ID) else []):
        try:
            out["custom:" + k] = str(s[k].to_list() if hasattr(s[k], "to_list") else s[k])
        except Exception:  # noqa: BLE001
            pass
    return out


def read(path):
    bpy.ops.wm.open_mainfile(filepath=path, load_ui=False)
    out = {}
    for kind in KINDS:
        for x in getattr(bpy.data, kind, []):
            d = struct(x, 0, frozenset())
            if kind == "images":
                d["pixels"] = hashlib.sha256(memoryview(__import__("numpy").array(x.pixels[:], dtype="f4"))).hexdigest() if x.has_data else None
                d["packed"] = [hashlib.sha256(f.packed_file.data).hexdigest() for f in x.packed_files if f.packed_file]
                d["is packed"] = bool(x.packed_file)
            out[f"{kind}/{x.name}"] = (d, x.users)
    return out


def count(d):
    return sum(map(count, d.values())) if isinstance(d, dict) else sum(map(count, d)) if isinstance(d, list) else 1


def differ(a, b, where, out):
    if type(a) is not type(b):
        out.append((where, str(a)[:80], str(b)[:80]))
    elif isinstance(a, dict):
        for k in a.keys() | b.keys():
            differ(a.get(k), b.get(k), f"{where}.{k}", out)
    elif isinstance(a, list):
        if len(a) != len(b):
            out.append((where, f"{len(a)} items", f"{len(b)} items"))
        for i, (x, y) in enumerate(zip(a, b)):
            differ(x, y, f"{where}[{i}]", out)
    elif a != b:
        out.append((where, str(a)[:80], str(b)[:80]))


if __name__ == "__main__":
    old, new = sys.argv[sys.argv.index("--") + 1:][:2]
    a, b = read(old), read(new)
    out = []
    for k in sorted(a.keys() | b.keys()):
        if k not in b:
            out.append((k, "there", "missing (nobody used it)" if a[k][1] == 0 else "MISSING"))
        elif k not in a:
            out.append((k, "-", "new"))
        else:
            differ(a[k][0], b[k][0], k, out)
    print(f"compare: {len(a)} things, {sum(count(d) for d, _ in a.values()):,} values, {len(out)} differences")
    for line in out[:200]:
        print("compare:   ", *line)
    sys.exit(1 if out else 0)
