"""
Generates art/blender/environment/textures/env_signs.png (1024 x 768) + env_signs.json (pixel rects).
Every sign, shop name and painting is original and fictional. Run with plain Python 3 + Pillow:
    python3 art/blender/environment/make_sign_texture.py
Fonts (OFL): Fira Sans Black, Poppins, Comic Relief, Anton. If one is missing, DejaVu is used.
"""
import json
import math
import os

from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "textures")
os.makedirs(OUT, exist_ok=True)
W, H = 1024, 768
img = Image.new("RGB", (W, H), (240, 232, 214))
d = ImageDraw.Draw(img)
FONTS = {
    "black": ["/usr/share/fonts/truetype/google-fonts/ofl/firasans/FiraSans-Black.ttf"],
    "bold": ["/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf", "/usr/share/fonts/truetype/google-fonts/Poppins-Medium.ttf"],
    "comic": ["/usr/share/fonts/truetype/google-fonts/ofl/comicrelief/ComicRelief-Bold.ttf"],
    "tall": ["/usr/share/fonts/truetype/google-fonts/ofl/anton/Anton-Regular.ttf"],
}


def font(kind, size):
    for f in FONTS[kind] + ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]:
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


RECTS = {}


def cell(name, x, y, w, h):
    RECTS[name] = [x, y, w, h]
    return x, y, w, h


def text_c(box, s, f, fill, dy=0):
    x, y, w, h = box
    bb = d.textbbox((0, 0), s, font=f)
    d.text((x + (w - (bb[2] - bb[0])) / 2 - bb[0], y + (h - (bb[3] - bb[1])) / 2 - bb[1] + dy), s, font=f, fill=fill)


def board(box, bg, border, radius=18, width=7):
    x, y, w, h = box
    d.rounded_rectangle([x + 3, y + 3, x + w - 4, y + h - 4], radius=radius, fill=bg, outline=border, width=width)


# ── Row 0: the BINGO HALL marquee (12 m x 1.5 m on the building) ──
b = cell("bingo_marquee", 0, 0, 1024, 128)
board(b, (66, 32, 72), (255, 205, 92), radius=30, width=9)
for i in range(26):  # marquee bulbs along the border
    for yy in (14, 114):
        cx = 30 + i * 37.8
        d.ellipse([cx - 6, yy - 6, cx + 6, yy + 6], fill=(255, 236, 150))
letters = "BINGO!"
cols = [(255, 96, 96), (255, 196, 64), (110, 214, 120), (86, 170, 255), (214, 120, 255), (255, 236, 150)]
f = font("black", 92)
x0 = 250
for i, ch in enumerate(letters):
    bb = d.textbbox((0, 0), ch, font=f)
    d.text((x0 + i * 92 - bb[0] + 3, 64 - (bb[3] + bb[1]) / 2 + 3), ch, font=f, fill=(30, 12, 30))
    d.text((x0 + i * 92 - bb[0], 64 - (bb[3] + bb[1]) / 2), ch, font=f, fill=cols[i])
text_c((40, 20, 200, 88), "EYES DOWN", font("tall", 34), (255, 236, 150))
text_c((800, 20, 200, 88), "SINCE 1962", font("tall", 32), (255, 236, 150))

# ── Shop signs (3.2 m x 0.8 m), 512 x 128 each ──
SHOPS = [
    ("sign_bakery", "Crumbs & Co.", "BAKERY · COOKIES · GOSSIP", (122, 62, 40), (255, 226, 170), (255, 186, 96)),
    ("sign_veg", "Mr Turnip's", "FRESH VEG · NO BAD PUNS", (46, 104, 64), (236, 248, 214), (170, 222, 120)),
    ("sign_flowers", "Petal Pushers", "FLOWERS FOR EVERY GRANNY", (152, 64, 118), (255, 226, 240), (255, 160, 200)),
    ("sign_yarn", "Knit Happens", "WOOL · NEEDLES · PATIENCE", (52, 74, 140), (224, 232, 255), (150, 180, 255)),
    ("sign_tea", "Tea & Gossip", "OPEN TILL BINGO STARTS", (120, 84, 40), (250, 238, 214), (236, 190, 110)),
]
for i, (name, title, sub, bg, fg, acc) in enumerate(SHOPS):
    x = (i % 2) * 512
    y = 128 + (i // 2) * 128
    box = cell(name, x, y, 512, 128)
    board(box, bg, acc)
    text_c((x, y + 4, 512, 78), title, font("comic", 58), fg)
    text_c((x, y + 78, 512, 40), sub, font("bold", 19), acc)

# ── Road signs ──
# Grandma crossing: a yellow diamond with a little grandma + cane silhouette (original pictogram)
box = cell("sign_grandma", 512, 384, 256, 128)
x, y = 512, 384
d.rectangle([x, y, x + 255, y + 127], fill=(40, 40, 46))
d.polygon([(x + 64, y + 6), (x + 122, y + 64), (x + 64, y + 122), (x + 6, y + 64)], fill=(255, 205, 40), outline=(30, 30, 30))
cx, cy = x + 64, y + 64
d.ellipse([cx - 9, cy - 40, cx + 9, cy - 22], fill=(30, 30, 30))  # head
d.ellipse([cx - 12, cy - 50, cx + 4, cy - 36], fill=(30, 30, 30))  # bun
d.polygon([(cx - 12, cy - 20), (cx + 12, cy - 20), (cx + 18, cy + 22), (cx - 18, cy + 22)], fill=(30, 30, 30))  # dress
d.line([(cx + 18, cy - 8), (cx + 28, cy + 30)], fill=(30, 30, 30), width=5)  # cane
d.line([(cx - 8, cy + 22), (cx - 10, cy + 40)], fill=(30, 30, 30), width=6)
d.line([(cx + 8, cy + 22), (cx + 12, cy + 40)], fill=(30, 30, 30), width=6)
d.rounded_rectangle([x + 134, y + 18, x + 250, y + 110], radius=10, fill=(255, 255, 255), outline=(30, 30, 30), width=4)
text_c((x + 134, y + 22, 116, 40), "SLOW", font("black", 36), (200, 40, 40))
text_c((x + 134, y + 62, 116, 22), "GRANNIES", font("bold", 17), (30, 30, 30))
text_c((x + 134, y + 82, 116, 22), "CROSSING", font("bold", 17), (30, 30, 30))

box = cell("sign_bingo", 768, 384, 256, 128)
x, y = 768, 384
board(box, (66, 32, 72), (255, 205, 92), radius=16, width=6)
text_c((x, y + 10, 256, 64), "BINGO", font("black", 52), (255, 205, 92))
d.polygon([(x + 60, y + 84), (x + 170, y + 84), (x + 170, y + 72), (x + 205, y + 96), (x + 170, y + 120), (x + 170, y + 108), (x + 60, y + 108)], fill=(255, 236, 150))

box = cell("sign_roadworks", 512, 512, 256, 128)
x, y = 512, 512
board(box, (255, 196, 30), (30, 30, 30), radius=12, width=7)
text_c((x, y + 8, 256, 64), "ROADWORKS", font("black", 33), (30, 30, 30))
text_c((x, y + 66, 256, 50), "mind the hole, dear", font("comic", 21), (30, 30, 30))

# ── Paintings (frame 0.7 x 0.55 -> art 4:3), 160 x 120 cells ──
def painting(name, x, y, draw):
    box = cell(name, x, y, 160, 120)
    draw(x, y)
    return box


def cat(x, y):
    d.rectangle([x, y, x + 159, y + 119], fill=(250, 214, 160))
    d.ellipse([x + 40, y + 52, x + 120, y + 112], fill=(240, 140, 60))  # body
    d.ellipse([x + 56, y + 22, x + 104, y + 66], fill=(240, 140, 60))  # head
    d.polygon([(x + 58, y + 34), (x + 62, y + 12), (x + 76, y + 26)], fill=(240, 140, 60))
    d.polygon([(x + 102, y + 34), (x + 98, y + 12), (x + 84, y + 26)], fill=(240, 140, 60))
    for ex in (70, 90):
        d.ellipse([x + ex - 4, y + 38, x + ex + 4, y + 46], fill=(40, 40, 40))
    d.arc([x + 108, y + 60, x + 150, y + 110], 200, 330, fill=(240, 140, 60), width=8)  # tail
    d.ellipse([x + 4, y + 90, x + 30, y + 116], fill=(220, 80, 110))  # yarn ball


def sunset(x, y):
    for i in range(120):
        t = i / 119
        d.line([(x, y + i), (x + 159, y + i)], fill=(int(255 - 40 * t), int(150 + 60 * t), int(110 + 90 * t)))
    d.ellipse([x + 55, y + 50, x + 105, y + 100], fill=(255, 236, 120))
    d.rectangle([x, y + 80, x + 159, y + 119], fill=(70, 120, 170))
    for i in range(5):
        d.line([(x + 50 + i * 3, y + 86 + i * 6), (x + 110 - i * 3, y + 86 + i * 6)], fill=(255, 220, 140), width=2)


def fruit(x, y):
    d.rectangle([x, y, x + 159, y + 119], fill=(70, 96, 120))
    d.ellipse([x + 30, y + 70, x + 130, y + 112], fill=(230, 220, 200))
    for (cx, cy, r, c) in [(60, 64, 18, (220, 60, 60)), (90, 60, 20, (250, 190, 50)), (76, 44, 14, (120, 200, 80)), (108, 72, 14, (160, 80, 160))]:
        d.ellipse([x + cx - r, y + cy - r, x + cx + r, y + cy + r], fill=c)


def portrait(x, y):  # a young lady with a big bun, painted long ago (who could it be?)
    d.rectangle([x, y, x + 159, y + 119], fill=(120, 170, 150))
    d.ellipse([x + 58, y + 8, x + 102, y + 40], fill=(90, 60, 40))  # bun
    d.ellipse([x + 54, y + 26, x + 106, y + 84], fill=(240, 196, 160))  # face
    d.pieslice([x + 34, y + 76, x + 126, y + 170], 180, 360, fill=(190, 70, 100))  # shoulders
    for ex in (70, 90):
        d.ellipse([x + ex - 4, y + 48, x + ex + 4, y + 56], fill=(40, 40, 40))
    d.arc([x + 70, y + 58, x + 90, y + 72], 20, 160, fill=(170, 60, 60), width=3)


def bingo(x, y):
    d.rectangle([x, y, x + 159, y + 119], fill=(255, 246, 225))
    for r in range(3):
        for c in range(5):
            bx, by = x + 8 + c * 29, y + 8 + r * 27
            d.rectangle([bx, by, bx + 26, by + 24], outline=(66, 32, 72), width=2)
            if (r * 5 + c) % 3 == 0:
                d.ellipse([bx + 3, by + 2, bx + 23, by + 22], fill=(255, 96, 160))
    text_c((x, y + 92, 160, 26), "WINNER 1987", font("bold", 15), (66, 32, 72))


for i, (name, fn) in enumerate([("picture_cat", cat), ("picture_sunset", sunset), ("picture_fruit", fruit), ("picture_portrait", portrait), ("picture_bingo", bingo)]):
    painting(name, i * 168, 642, fn)

# ── Lorry-style small banners for stalls ──
box = cell("stall_banner", 768, 512, 256, 128)
board(box, (255, 240, 214), (196, 90, 60), radius=14, width=6)
text_c((768, 520, 256, 60), "FRESH TODAY", font("black", 38), (196, 90, 60))
text_c((768, 580, 256, 40), "(yesterday's too)", font("comic", 22), (120, 80, 60))

# keep a flat white cell for plain board backs
cell("blank", 940, 660, 64, 64)
d.rectangle([940, 660, 1003, 723], fill=(244, 238, 224))

# flat colours: a 96-colour palette PNG is a third of the size and looks the same in game
img.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(os.path.join(OUT, "env_signs.png"), optimize=True)
with open(os.path.join(OUT, "env_signs.json"), "w") as fh:
    json.dump({"size": [W, H], "rects": RECTS}, fh, indent=1)
print("wrote", os.path.join(OUT, "env_signs.png"), len(RECTS), "cells")
