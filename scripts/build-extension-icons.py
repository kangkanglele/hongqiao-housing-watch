#!/usr/bin/env python3
"""Build square Chrome toolbar icons from the approved website snail logo."""
from __future__ import annotations

import base64
import io
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "site" / "brand-logo-green.svg"
OUT = ROOT / "extension" / "icons"

svg = SOURCE.read_text(encoding="utf-8")
match = re.search(r'data:image/png;base64,([A-Za-z0-9+/=]+)', svg)
if not match:
    raise SystemExit("Embedded website logo PNG was not found")

logo = Image.open(io.BytesIO(base64.b64decode(match.group(1)))).convert("RGBA")
# The approved lockup is 542x164: the snail mark occupies the left 180px.
snail = logo.crop((0, 0, min(184, logo.width), logo.height))
pixels = snail.load()
for y in range(snail.height):
    for x in range(snail.width):
        r, g, b, a = pixels[x, y]
        white = min(r, g, b)
        if white >= 250:
            pixels[x, y] = (r, g, b, 0)
        elif white > 235:
            pixels[x, y] = (r, g, b, round(a * (250 - white) / 15))

OUT.mkdir(parents=True, exist_ok=True)
for size in (16, 32, 48, 128):
    mark = snail.copy()
    mark.thumbnail((size - 2, size - 2), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(mark, ((size - mark.width) // 2, (size - mark.height) // 2))
    canvas.save(OUT / f"icon{size}.png", format="PNG", optimize=True)
print("Built Chrome toolbar icons from the website brand logo.")
