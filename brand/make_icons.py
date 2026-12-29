"""Cuts every icon size from brand/source/icon-astra.png. Run from the repo root: python brand/make_icons.py"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "web" / "public"
SOURCE = Image.open(ROOT / "brand" / "source" / "icon-astra.png").convert("RGB")


def squircle(size: int, exponent: float = 5.0) -> Image.Image:
    """iOS-like continuous corner, drawn four times larger and reduced."""
    big = size * 4
    half = big / 2
    points = []
    for step in range(720):
        import math
        a = math.radians(step / 2)
        c, s = math.cos(a), math.sin(a)
        points.append((half + half * math.copysign(abs(c) ** (2 / exponent), c), half + half * math.copysign(abs(s) ** (2 / exponent), s)))
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).polygon(points, fill=255)
    return mask.resize((size, size), Image.LANCZOS)


def art(size: int) -> Image.Image:
    return SOURCE.resize((size, size), Image.LANCZOS)


def tile(size: int) -> Image.Image:
    image = art(size).convert("RGBA")
    image.putalpha(squircle(size))
    return image


if __name__ == "__main__":
    PUBLIC.mkdir(parents=True, exist_ok=True)
    (ROOT / "brand" / "icon").mkdir(exist_ok=True)
    art(1024).save(ROOT / "brand" / "icon" / "icon-1024-square.png", optimize=True)
    tile(1024).save(ROOT / "brand" / "icon" / "icon-1024.png", optimize=True)
    for size in (192, 512):
        tile(size).save(PUBLIC / f"icon-{size}.png", optimize=True)
    art(512).save(PUBLIC / "icon-maskable-512.png", optimize=True)
    art(180).save(PUBLIC / "apple-touch-icon.png", optimize=True)
    tile(128).save(PUBLIC / "mark.png", optimize=True)
    app = ROOT / "mobile" / "assets" / "brand"
    if app.exists():
        tile(192).save(app / "icon.png", optimize=True)
        tile(128).save(app / "mark.png", optimize=True)
    store = ROOT / "store" / "shots"
    if store.exists():
        art(512).save(store / "play" / "icon.png", optimize=True)
        art(512).save(store / "upload" / "panok-icon-square.png", optimize=True)
        tile(512).save(store / "upload" / "panok-icon.png", optimize=True)
    tile(48).save(PUBLIC / "favicon.png", optimize=True)
    tile(64).save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])

    # ---- phones: launcher icons for Android, the full set for iOS ----
    import json
    import numpy as np
    res = ROOT / "mobile" / "android" / "app" / "src" / "main" / "res"
    if res.exists():
        # An adaptive icon shows the middle 72 of 108 units; what lies outside only appears while it moves, so the glass runs on there in one tone.
        full = art(1024)
        wide = Image.new("RGB", (1536, 1536), tuple(int(v) for v in np.median(np.asarray(full)[60:964, 40:120].reshape(-1, 3), axis=0)))
        wide.paste(full, (256, 256))
        for name, scale in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
            tile(round(48 * scale)).save(res / f"mipmap-{name}" / "ic_launcher.png", optimize=True)
            wide.resize((round(108 * scale),) * 2, Image.LANCZOS).save(res / f"mipmap-{name}" / "ic_launcher_foreground.png", optimize=True)
        icons = ROOT / "mobile" / "ios" / "Runner" / "Assets.xcassets" / "AppIcon.appiconset"
        for entry in json.loads((icons / "Contents.json").read_text())["images"]:
            side = round(float(entry["size"].split("x")[0]) * int(entry["scale"][0]))
            art(side).save(icons / entry["filename"], optimize=True)
