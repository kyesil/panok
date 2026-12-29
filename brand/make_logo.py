"""Draws the wordmark: "pan" and "k" as outlines of Mona Sans, the app icon standing in for the "o".
Run from the repo root after make_icons.py: python brand/make_logo.py   (needs fonttools, brotli, pillow)"""
import base64, io
from pathlib import Path
from PIL import Image
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "brand" / "logo"
FONT = ROOT / "web/node_modules/@fontsource-variable/mona-sans/files/mona-sans-latin-wght-normal.woff2"

font = instantiateVariableFont(TTFont(FONT), {"wght": 600})
em, glyphs, cmap = font["head"].unitsPerEm, font.getGlyphSet(), font.getBestCmap()
# The same measures as the Logo component on the web.
TRACK, GAP, TILE, DROP = -.03 * em, .07 * em, .86 * em, .07 * em
x, paths, bounds = 0.0, [], BoundsPen(glyphs)


def write(text: str):
    global x
    for letter in text:
        glyph = glyphs[cmap[ord(letter)]]
        pen = SVGPathPen(glyphs, ntos=lambda n: f"{n:.1f}".rstrip("0").rstrip("."))
        glyph.draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))
        glyph.draw(TransformPen(bounds, (1, 0, 0, -1, x, 0)))
        paths.append(pen.getCommands())
        x += glyph.width + TRACK


write("pan")
x += GAP
tile_x = x
x += TILE + GAP
write("k")
left, top, right, bottom = bounds.bounds
# Centred on the line box, as the browser does, then lowered a little.
ascent, descent = font["hhea"].ascent, -font["hhea"].descent
tile_y = -(ascent - descent) / 2 - TILE / 2 + DROP
top, bottom = min(top, tile_y), max(bottom, tile_y + TILE)
pad = .04 * em
box = (left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad)

icon = Image.open(ROOT / "brand/icon/icon-1024.png")
buffer = io.BytesIO()
icon.resize((512, 512), Image.LANCZOS).save(buffer, "PNG", optimize=True)
data = base64.b64encode(buffer.getvalue()).decode()

OUT.mkdir(exist_ok=True)
for name, ink in {"light": "#17211b", "dark": "#ecf1ee"}.items():
    (OUT / f"panok-{name}.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{" ".join(f"{v:.1f}" for v in box)}" role="img" aria-label="Panok">'
        f'<path fill="{ink}" d="{"".join(paths)}"/>'
        f'<image x="{tile_x:.1f}" y="{tile_y:.1f}" width="{TILE:.1f}" height="{TILE:.1f}" href="data:image/png;base64,{data}"/></svg>\n', encoding="utf-8", newline="\n")
print("viewBox", box)
