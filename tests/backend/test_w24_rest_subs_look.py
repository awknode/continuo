"""w24-rest subtitles look (a) (owner review of the w23 bench shots): the Social preset sat at y 72 % - it read as
mid-frame - with a thin outline that vanished over bright surf. Decision after CapCut / Submagic defaults: social
captions sit in the lower third, above the platform UI safe zone (bottom of the block at 85 % of the frame), with a
heavy black stroke (20 % of the glyph size). Proven on the rasteriser the viewer and the burn-in share: the drawn
block ends low in the frame and the outline is at least 3 px wide around a white glyph over a white frame."""
from __future__ import annotations

import numpy as np
from PIL import Image

from tests.backend.fixtures.timeline_export import support

S = support.submodule("subtitles")
RASTER = support.submodule("subtitle_raster")
R24 = {"num": 24, "den": 1}


def test_social_preset_values_are_the_decided_ones():
    st = S.PRESETS["social"]["style"]
    assert (st["y"], st["outline"], st["outline_color"], st["background_opacity"]) == (85.0, 20.0, "#000000", 0.0)
    # Film (classic) is untouched: bottom centre on a box (Netflix).
    c = S.PRESETS["classic"]["style"]
    assert (c["y"], c["outline"], c["background_opacity"]) == (92.0, 0.0, 0.6)


def test_social_caption_sits_in_the_lower_third_with_a_heavy_outline():
    track = S.default_track("social")
    cue = {"id": "st-00000001", "start": 0, "end": 24, "text": "Surf is up"}
    img = RASTER.render_state(track, cue, None, 1280, 720)
    a = np.asarray(img).astype(int)
    drawn = np.nonzero(a[:, :, 3] > 0)[0]
    top, bottom = drawn.min() / 720, drawn.max() / 720
    assert top >= 2 / 3 - 0.02 and 0.80 <= bottom <= 0.90, (top, bottom)
    # Over a white (surf) frame the black stroke must stay readable: >= 3 px of near-black around the glyphs.
    bg = Image.new("RGBA", (1280, 720), (255, 255, 255, 255))
    over = np.asarray(Image.alpha_composite(bg, img).convert("L")).astype(int)
    row = over[int((drawn.min() + drawn.max()) / 2)]
    runs, n = [], 0
    for v in row:
        if v < 40:
            n += 1
        elif n:
            runs.append(n)
            n = 0
    assert runs and max(runs) >= 3, runs
