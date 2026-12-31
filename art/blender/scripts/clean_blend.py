"""
Make a portable copy of a .blend: no user name, no paths of the computer it was made on.

    blender --background --factory-startup --python art/blender/scripts/clean_blend.py -- IN.blend OUT.blend [--home art/blender/props/]

Run it in the background with --factory-startup: a normal window writes its file browser's folder (C:\\Users\\<name>\\...) into every file it saves.
The original is only read. What changes: the screens (Blender's own standard ones), picture and render paths (relative to the file; pictures are
packed inside anyway), and the notes "copied from D:\\..." on copied objects. Nothing a model is made of changes; compare_blend.py checks that.
"""
import os
import sys

import bpy


def portable(path, home):
    """D:\\...\\art\\blender\\props\\previews\\a.png, in a file that lives in art/blender/props/  ->  //previews/a.png"""
    p = path.replace("\\", "/")
    if not p or p.startswith("//"):
        return path
    if home and home in p:
        return "//" + p.split(home, 1)[1]
    return "//" + os.path.basename(p) if os.path.basename(p) else "//"


def write_over(owner, field, value):
    """Blender leaves the rest of an old, longer path in the file, behind the new one. So fill the whole field first."""
    setattr(owner, field, "//" + "-" * 1000)
    setattr(owner, field, value)


def forget_origin():
    """Copied data remembers the file it came from, and Python can't erase that note. A copy doesn't have it, so the copy takes the original's place."""
    gone = 0
    for kind in ("images", "materials", "meshes", "armatures", "actions", "node_groups", "curves", "cameras", "lights", "worlds", "collections", "shape_keys", "objects"):
        data = getattr(bpy.data, kind)
        for old in [x for x in data if getattr(x, "library_weak_reference", None)]:
            if kind in ("shape_keys",):
                continue
            name, fake = old.name, old.use_fake_user
            new = old.copy()
            old.user_remap(new)
            old.name = "ddg_gone"
            new.name = name
            new.use_fake_user = fake
            data.remove(old)
            gone += 1
    return gone


def clean(src, dst, home=""):
    bpy.ops.wm.open_mainfile(filepath=src, load_ui=False)
    pictures = 0
    for i in bpy.data.images:
        if i.source == "FILE" and i.filepath:
            if not i.packed_file:
                raise RuntimeError(f"{i.name} is not packed in {src}: pack it first, or its pixels would be lost")
            for part in i.packed_files:
                write_over(part, "filepath", portable(part.filepath, home))
            write_over(i, "filepath_raw", portable(i.filepath, home))
            pictures += 1
    for s in bpy.data.scenes:
        out = s.render.filepath
        write_over(s.render, "filepath", "//previews/" if out in ("/tmp/", "/tmp\\") else portable(out, home))
    notes = forget_origin()
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 next to it
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(dst), compress=True, copy=True, relative_remap=False)
    return pictures, notes


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:]
    print("clean:", a[1], "pictures %d, notes %d" % clean(a[0], a[1], a[a.index("--home") + 1] if "--home" in a else ""))
