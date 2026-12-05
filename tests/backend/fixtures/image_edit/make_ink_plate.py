"""Draws ink-plate-800x600.png: a synthetic flat black/white ink plate for the line-art Replace tests.

    python tests/backend/fixtures/image_edit/make_ink_plate.py [out.png]

PIL only, deterministic (fixed shapes, no randomness). A print test chart: ink 0 on paper 255, plus the antialias of
a 4x supersampled drawing reduced with a box filter. Geometry only (frame, bars, dots, rules, rings); no figure,
no letters, no marks. The blank disc in the lower row is where the tests select (ellipse 315,376-455,506).
The PNG carries no text or EXIF chunks.
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw

W, H, K = 800, 600, 4  # size and supersampling factor
INK, PAPER = 0, 255
CX, CY = 385, 441      # centre of the test selection


def _s(*v: float) -> list[int]:
    return [round(x * K) for x in v]


def draw() -> Image.Image:
    im = Image.new("L", (W * K, H * K), PAPER)
    d = ImageDraw.Draw(im)
    # frame
    d.rectangle(_s(24, 24, 776, 576), outline=INK, width=6 * K)
    # upper row (y 56-298): bars that halve in width, then a dot screen that grows row by row
    x = 56.0
    for width in (48, 48, 24, 24, 12, 12, 12, 12):
        d.rectangle(_s(x, 56, x + width, 298), fill=INK)
        x += 2 * width
    for row in range(6):
        for col in range(7):
            cx, cy, r = 479 + col * 250 / 6, 61 + row * 44.4, 5 + row * 2
            d.ellipse(_s(cx - r, cy - r, cx + r, cy + r), fill=INK)
    # lower row (y 338-544, centred on the selection): two columns of discs, horizontal rules with the blank disc of
    # the selection inside two rings, vertical rules
    for k in range(5):
        for cx in (70, 130):
            cy = 352 + k * 44.5
            d.ellipse(_s(cx - 14, cy - 14, cx + 14, cy + 14), fill=INK)
    for y in range(338, 544, 25):
        d.rectangle(_s(176, y, 594, y + 6), fill=INK)
    d.ellipse(_s(CX - 96, CY - 96, CX + 96, CY + 96), fill=PAPER)
    d.ellipse(_s(CX - 90, CY - 90, CX + 90, CY + 90), outline=INK, width=8 * K)
    d.ellipse(_s(CX - 77, CY - 77, CX + 77, CY + 77), outline=INK, width=3 * K)
    for x in range(626, 744, 16):
        d.rectangle(_s(x, 338, x + 6, 544), fill=INK)
    return im.resize((W, H), Image.Resampling.BOX).convert("RGB")


def main(argv: list[str]) -> int:
    out = Path(argv[0]) if argv else Path(__file__).with_name("ink-plate-800x600.png")
    draw().save(out, format="PNG", optimize=False, compress_level=9)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
