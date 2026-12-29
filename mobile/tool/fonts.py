"""Builds the four static Mona Sans weights the app ships from the web package's variable font (SIL OFL 1.1).
Usage: python tool/fonts.py ../web/node_modules/@fontsource-variable/mona-sans/files"""
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.merge import Merger
src, out = sys.argv[1], os.path.join(os.path.dirname(__file__), "..", "assets", "fonts")
for weight in (400, 500, 600, 700):
    parts = []
    for subset in ("latin", "latin-ext"):
        font = TTFont(os.path.join(src, f"mona-sans-{subset}-wght-normal.woff2"))
        font.flavor = None
        font = instancer.instantiateVariableFont(font, {"wght": weight})
        path = os.path.join(out, f"_{subset}.ttf"); font.save(path); parts.append(path)
    merged = Merger().merge(parts)
    merged["OS/2"].usWeightClass = weight
    # The source says 320, which the phone draws as a bar across the letters being typed.
    merged["post"].underlineThickness = 50
    merged.save(os.path.join(out, f"MonaSans-{weight}.ttf"))
    for path in parts: os.remove(path)
    cmap = merged.getBestCmap()
    missing = [c for c in "ğüşöçıİĞÜŞÖÇ“”·…" if ord(c) not in cmap]
    print(weight, len(cmap), "glyphs, missing:", [hex(ord(c)) for c in missing])
