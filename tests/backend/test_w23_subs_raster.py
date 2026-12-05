"""Lane w23-subs (CUT-011): one subtitle rasteriser for the Cut viewer and the burn-in.

Reference: Resolve "Burn into video" / Premiere "Burn captions into video" render the subtitle track into the picture;
Descript / CapCut highlight the spoken word. The viewer's PNG of a state and the burn-in's frame must be the same
picture, and the burn stream must hold each state for exactly its frames.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from tests.backend.fixtures.timeline_export import support

FFMPEG = Path(__import__("os").environ.get("FFMPEG_PATH") or "ffmpeg")
S = support.submodule("subtitles")
RASTER = support.submodule("subtitle_raster")
R2997 = {"num": 30000, "den": 1001}


def _entry(preset: str) -> dict:
    words = [{"w": w, "start": 10 + 9 * i, "end": 17 + 9 * i} for i, w in enumerate("Nobody saw who cut the cable tonight".split())]
    return {"track": S.default_track(preset), "cues": S.build_cues(words, rate=R2997, rules=S.PRESETS[preset]["rules"])}


def _colour_pixels(image: Image.Image, rgb: tuple[int, int, int]) -> int:
    a = np.asarray(image.convert("RGBA")).astype(int)
    return int(((abs(a[..., 0] - rgb[0]) < 8) & (abs(a[..., 1] - rgb[1]) < 8) & (abs(a[..., 2] - rgb[2]) < 8) & (a[..., 3] > 200)).sum())


def test_classic_draws_bottom_centre_text_on_a_box():
    entry = _entry("classic")
    image = RASTER.render_state(entry["track"], entry["cues"][0], None, 640, 360)
    alpha = np.asarray(image)[..., 3]
    ys, xs = np.nonzero(alpha)
    assert ys.min() > 360 * 0.6 and ys.max() <= 360 * 0.95          # bottom, inside the frame
    assert abs((xs.min() + xs.max()) / 2 - 320) < 6                  # centred
    assert _colour_pixels(image, (255, 255, 255)) > 50               # white text


def test_social_highlights_exactly_the_active_word():
    entry = _entry("social")
    cue = entry["cues"][0]
    assert len(cue["words"]) >= 2
    first = RASTER.render_state(entry["track"], cue, 0, 640, 360)
    second = RASTER.render_state(entry["track"], cue, 1, 640, 360)
    yellow = (0xFF, 0xD6, 0x0A)
    a, b = np.asarray(first)[..., :3], np.asarray(second)[..., :3]
    ya = np.nonzero(_mask(first, yellow))[1]
    yb = np.nonzero(_mask(second, yellow))[1]
    assert ya.size > 30 and yb.size > 30
    assert ya.max() < yb.min()                                        # the highlight moves to the right word
    assert not np.array_equal(a, b)


def _mask(image, rgb):
    a = np.asarray(image.convert("RGBA")).astype(int)
    return (abs(a[..., 0] - rgb[0]) < 8) & (abs(a[..., 1] - rgb[1]) < 8) & (abs(a[..., 2] - rgb[2]) < 8) & (a[..., 3] > 200)


def test_state_key_changes_with_style_text_and_active_word():
    entry = _entry("social")
    cue = entry["cues"][0]
    k = RASTER.state_key(entry["track"], cue, 0, 640, 360)
    assert k != RASTER.state_key(entry["track"], cue, 1, 640, 360)
    assert k != RASTER.state_key(entry["track"], {**cue, "text": cue["text"] + "!"}, 0, 640, 360)
    other = {**entry["track"], "style": {**entry["track"]["style"], "highlight": "#00FF00"}}
    assert k != RASTER.state_key(other, cue, 0, 640, 360)


@pytest.mark.parametrize("preset", ["classic", "social"])
def test_burn_stream_holds_each_state_for_exactly_its_frames_at_29_97(tmp_path, preset):
    entry = _entry(preset)
    total = entry["cues"][-1]["end"] + 12
    args = RASTER.burn_inputs(entry, 320, 180, total, "30000/1001", tmp_path / "subs")
    assert args is not None
    out = subprocess.run([str(FFMPEG), "-v", "error", *args, "-filter_complex", RASTER.burn_filter(0, "30000/1001", "o"),
                          "-map", "[o]", "-frames:v", str(total), "-f", "rawvideo", "-pix_fmt", "rgba", "-"], capture_output=True, check=True, timeout=300).stdout
    size = 320 * 180 * 4
    assert len(out) == size * total
    frames = [np.frombuffer(out[i * size:(i + 1) * size], np.uint8).reshape(180, 320, 4) for i in range(total)]
    blank = np.zeros((180, 320, 4), np.uint8)
    cues = {c["id"]: c for c in entry["cues"]}
    expected = [blank] * total
    for st in S.states(entry):
        picture = np.asarray(RASTER.render_state(entry["track"], cues[st["cue"]], st["active"], 320, 180))
        for f in range(st["start"], min(st["end"], total)):
            expected[f] = picture
    for f in range(total):
        assert np.array_equal(frames[f], expected[f]), f"frame {f} differs from the viewer picture"


def test_no_cues_means_no_burn_stream(tmp_path):
    assert RASTER.burn_inputs({"track": S.default_track(), "cues": []}, 320, 180, 48, "24/1", tmp_path) is None
