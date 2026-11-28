# make-icons.py — draws the app icons (the green "1354" tile) as PNG files
# for the phone home screen. Run once: python scripts/make-icons.py
# "maskable" = extra margin, because Android may crop icons into a circle.
from PIL import Image, ImageDraw, ImageFont

BG = (2, 6, 23)          # slate-950, the app background
TILE = (6, 78, 59)       # dark emerald tile
EDGE = (16, 185, 129)    # emerald-500 border
TEXT = (52, 211, 153)    # emerald-400 "1354"
FONT = 'C:/Windows/Fonts/arialbd.ttf'

def icon(size, path, margin=0.10, full_bleed=False):
    img = Image.new('RGB', (size, size), BG)
    d = ImageDraw.Draw(img)
    m = int(size * margin)
    box = [m, m, size - m, size - m]
    if full_bleed:  # maskable: tile fills the square, text kept in the safe centre
        d.rectangle([0, 0, size, size], fill=TILE)
    else:
        d.rounded_rectangle(box, radius=int(size * 0.18), fill=TILE, outline=EDGE, width=max(2, size // 64))
    font = ImageFont.truetype(FONT, int(size * (0.24 if full_bleed else 0.27)))
    w = d.textlength('1354', font=font)
    asc, desc = font.getmetrics()
    d.text(((size - w) / 2, (size - asc - desc) / 2 + size * 0.01), '1354', font=font, fill=TEXT)
    img.save(path)

icon(192, 'public/icon-192.png')
icon(512, 'public/icon-512.png')
icon(512, 'public/icon-maskable-512.png', full_bleed=True)
icon(180, 'public/apple-touch-icon.png', margin=0.0)
print('icons written')
