"""
Generates textures/obstacle_stickers.png (512 x 256, eight 128 px stickers) and textures/belt_rubber.png (128 x 128, tiles).
Every sticker is original. Run with plain Python 3 + Pillow + fontTools:  python3 art/blender/obstacles/make_obstacle_textures.py
Font: Fredoka (OFL), the game's own typeface, from src/assets/fonts.
"""
import io
import math
import os

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(HERE, "textures")
f = TTFont(os.path.join(REPO, "src", "assets", "fonts", "fredoka-latin-wght.woff2"))
f = instantiateVariableFont(f, {"wght": 700})
f.flavor = None
buf = io.BytesIO()
f.save(buf)
INK, CREAM, YELLOW, RED, BLUE, TEAL, PINK = "#2b1840", "#fff7ea", "#ffc93c", "#e0453a", "#3f8fd8", "#2fa39a", "#ff6fa5"
K = 4  # drawn large, then scaled down


def font(size):
    return ImageFont.truetype(io.BytesIO(buf.getvalue()), int(size * K))


def fit(d, s, width, size):
    while size > 6 and d.textlength(s, font=font(size)) > width * K:
        size -= 1
    return font(size)


def sticker(lines, bg, fg=INK, edge=INK, shape="round"):
    im = Image.new("RGB", (128 * K, 128 * K), INK if shape != "round" else edge)
    d = ImageDraw.Draw(im)
    if shape == "warn":  # yellow and black border
        for i in range(-10, 20):
            d.polygon([(i * 22 * K, 0), ((i * 22 + 11) * K, 0), ((i * 22 + 11 - 128) * K, 128 * K), ((i * 22 - 128) * K, 128 * K)], fill=YELLOW)
        d.rounded_rectangle([12 * K, 12 * K, 116 * K, 116 * K], 12 * K, fill=bg)
    else:
        d.rounded_rectangle([6 * K, 6 * K, 122 * K, 122 * K], 16 * K, fill=bg)
    sizes = [s for _, s in lines]
    y = 64 - sum(sizes) * 0.5
    for text, size in lines:
        d.text((64 * K, (y + size / 2) * K), text, font=fit(d, text, 100, size), fill=fg, anchor="mm")
        y += size
    return im.resize((128, 128), Image.LANCZOS)


def dial():
    im = Image.new("RGB", (128 * K, 128 * K), CREAM)
    d = ImageDraw.Draw(im)
    # needle runs from lower left (empty) over the top to lower right (BATH)
    for a0, a1, c in ((135, 255, TEAL), (255, 335, YELLOW), (335, 405, RED)):
        d.arc([14 * K, 14 * K, 114 * K, 114 * K], a0, a1, fill=c, width=15 * K)
    for i in range(10):
        a = math.radians(135 + i * 30)
        d.line([(64 + 34 * math.cos(a)) * K, (64 + 34 * math.sin(a)) * K, (64 + 48 * math.cos(a)) * K, (64 + 48 * math.sin(a)) * K], fill=INK, width=3 * K)
    d.text((64 * K, 97 * K), "BATH", font=font(17), fill=RED, anchor="mm")
    return im.resize((128, 128), Image.LANCZOS)


cells = [
    sticker([("BONK", 40), ("ZONE", 34)], CREAM, shape="warn"),
    sticker([("MIND", 26), ("YOUR", 26), ("WIG", 40)], PINK, CREAM),
    sticker([("99% FOAM", 26), ("1% REGRET", 22)], TEAL, CREAM),
    sticker([("BATH", 38), ("TIME!", 34)], BLUE, CREAM),
    sticker([("THIS WAY", 24), ("(probably)", 18)], CREAM, shape="warn"),
    sticker([("NO", 34), ("NAPPING", 26), ("ON BELT", 20)], RED, CREAM),
    sticker([("GRANNIES", 25), ("GIVE WAY", 25)], YELLOW, INK),
    dial(),
]
sheet = Image.new("RGB", (512, 256))
for i, c in enumerate(cells):
    sheet.paste(c, ((i % 4) * 128, (i // 4) * 128))
sheet.quantize(96, dither=Image.Dither.NONE).save(os.path.join(OUT, "obstacle_stickers.png"))

# Rubber belt: tiles along V (the running direction, arrow pointing to +V = up in the picture); one tile = 1.1 m
N = 128
im = Image.new("RGB", (N * K, N * K), "#3b3e4a")
d = ImageDraw.Draw(im)
for y in range(0, N, 16):  # ribs
    d.rectangle([0, y * K, N * K, (y + 5) * K], fill="#2d303a")
    d.rectangle([0, (y + 5) * K, N * K, (y + 6) * K], fill="#4d5160")
cx = N / 2
arrow = [(cx - 44, 92), (cx, 48), (cx + 44, 92), (cx + 44, 66), (cx, 20), (cx - 44, 66)]
d.polygon([(x * K, y * K) for x, y in arrow], fill="#ffc93c")
im.resize((N, N), Image.LANCZOS).quantize(24, dither=Image.Dither.NONE).save(os.path.join(OUT, "belt_rubber.png"))
print({n: os.path.getsize(os.path.join(OUT, n)) for n in os.listdir(OUT)})
