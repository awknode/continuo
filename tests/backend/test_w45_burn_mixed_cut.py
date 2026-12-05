"""CUT-207 (GitHub issue #3): burned-in subtitles and V2 overlays on a cut that mixes stills and clips.

Reported on macOS / ffmpeg 9.0.2 and reproduced here on ffmpeg 7.1.1: segments made from stills carried no colour
tags while segments made from tagged clips (smpte170m) did. At every switch ffmpeg re-initialised the film's filter
graph, which restarted every frame counter in it (the burn stream's ``setpts=N``, the overlay's ``between(n, ...)``),
so cues landed on wrong frames. The film must not depend on such a counter, and every segment carries the same
picture parameters. Each case renders a short mixed cut through render_film and reads every frame back.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")

W, H = 320, 180
# The issue's clip tags: smpte170m primaries and matrix, bt709 transfer.
CLIP_TAGS = "setparams=color_primaries=smpte170m:color_trc=bt709:colorspace=smpte170m"
# Still, clip, still, clip, still, clip: a parameter switch every 12 frames.
ORDER = [("pic_a", 12), ("clip_a", 12), ("pic_b", 12), ("clip_b", 12), ("pic_a", 12), ("clip_a", 12)]
# Cues before, across and after the switches (at 12, 24, 36, 48, 60), widths far apart.
SPANS = [(2, 9), (10, 15), (20, 30), (37, 46), (50, 58), (64, 71)]
TEXTS = ["WW", "WWWWWW", "WWWWWWWWWW", "WWWWWWWWWWWWWW", "WWWWWWWWWWWWWWWWWW", "WWWWWWWWWWWWWWWWWWWWWW"]
OVERLAY = (30, 12)  # record start, frames: across the switch at 36


@pytest.fixture(scope="module")
def cut(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("w45-mixed")
    media = root / "media"
    media.mkdir()
    for name in ("clip_a", "clip_b"):
        support.run(FFMPEG, "-f", "lavfi", "-i", "testsrc=s=640x360:r=24", "-frames:v", "48", "-vf", f"format=yuv420p,{CLIP_TAGS}",
                    "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", str(media / f"{name}.mp4"))
    for name, colour in (("pic_a", "0x405060"), ("pic_ov", "0x00FF00")):
        size = "320x240" if name == "pic_ov" else "640x360"
        support.run(FFMPEG, "-f", "lavfi", "-i", f"color=c={colour}:s={size}", "-frames:v", "1", str(media / f"{name}.png"))
    # A JPEG still decodes as full range (yuvj420p): a second parameter switch of its own.
    support.run(FFMPEG, "-f", "lavfi", "-i", "color=c=0x806040:s=640x360", "-frames:v", "1", str(media / "pic_b.jpg"))
    resolver = support.submodule("resolver")
    files = {"clip_a": "clip_a.mp4", "clip_b": "clip_b.mp4", "pic_a": "pic_a.png", "pic_b": "pic_b.jpg", "pic_ov": "pic_ov.png"}
    infos = {ref: resolver.probe_source(FFPROBE, media / name) for ref, name in files.items()}
    assert infos["clip_a"].color_primaries == "smpte170m" and infos["pic_a"].color_primaries is None
    return {"pkg": pkg, "root": root, "infos": infos, "render": support.submodule("render_film"),
            "S": support.submodule("subtitles"), "RASTER": support.submodule("subtitle_raster")}


def _item(index: int, ref: str, frames: int, **extra) -> dict:
    still = ref.startswith("pic")
    item = {"id": f"c{index}", "type": "clip", "duration_frames": frames, "source": {"kind": "picture" if still else "take", "ref": ref},
            "source_in_frame": 0 if still else 2 + index, "audio": "off", "enabled": True, "label": ref, "note": "", **extra}
    if not still:
        item["source_rate"] = {"num": 24, "den": 1}
    return item


def _plan(cut, overlay: bool = False):
    tracks = [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False,
               "items": [_item(i, ref, n) for i, (ref, n) in enumerate(ORDER)]}]
    if overlay:
        tracks.append({"id": "V2", "kind": "video", "role": "overlay", "enabled": True, "locked": False,
                       "items": [_item(9, "pic_ov", OVERLAY[1], record_start_frame=OVERLAY[0])]})
    document = {"schema": "studio.timeline/1", "project_id": "prj_00000000000000000000000000000001", "revision": 1,
                "updated_at": "2026-11-16T00:00:00Z", "state": {"active": "tl_01", "timelines": [{
                    "id": "tl_01", "name": "Mixed", "rate": {"num": 24, "den": 1}, "format": {"width": W, "height": H, "fit": "fit"},
                    "start_tc_frame": 0, "tracks": tracks, "transitions": [], "markers": []}]}}
    return cut["pkg"].build_plan(document, cut["pkg"].MappingResolver(cut["infos"], {}))


def _gray(path: Path) -> np.ndarray:
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "rawvideo",
                          "-pix_fmt", "gray", "-"], capture_output=True, check=True, timeout=300).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(int)


def test_each_cue_is_burned_on_exactly_its_frames(cut):
    S, RASTER, render = cut["S"], cut["RASTER"], cut["render"]
    plan = _plan(cut)
    track = S.default_track("classic")
    track["style"] = {**track["style"], "background_opacity": 1.0}
    cues = [{"id": f"st-{k:08x}", "start": a, "end": b, "text": text, "words": [], "edited": True, "by": "artist"}
            for k, ((a, b), text) in enumerate(zip(SPANS, TEXTS))]
    assert all(S._check_cue(c) is None for c in cues)
    plain, burned = cut["root"] / "plain.mp4", cut["root"] / "burned.mp4"
    render.render_film(plan, plain, ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
    render.render_film(plan, burned, ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless", subtitles={"track": track, "cues": cues})
    widths = []
    for cue in cues:
        cols = np.nonzero(np.asarray(RASTER.render_state(track, cue, None, W, H))[..., 3].any(axis=0))[0]
        widths.append(int(cols.max() - cols.min() + 1))
    assert all(b - a > 10 for a, b in zip(widths, widths[1:])), widths
    a, b = _gray(plain), _gray(burned)
    total = plan.total_frames
    assert len(a) == len(b) == total == 72
    expected = [-1] * total
    for k, (start, end) in enumerate(SPANS):
        expected[start:end] = [k] * (end - start)
    got = []
    for f in range(total):
        cols = np.nonzero((np.abs(b[f] - a[f]) > 12).any(axis=0))[0]
        got.append(-1 if cols.size == 0 else min(range(len(widths)), key=lambda k: abs(widths[k] - (cols.max() - cols.min() + 1))))
    wrong = [(f, expected[f], got[f]) for f in range(total) if got[f] != expected[f]]
    assert not wrong, f"(frame, expected cue, burned cue): {wrong}"


def test_segments_that_differ_fail_closed_and_name_the_difference(cut, tmp_path):
    from tests.backend.fixtures.timeline_export import support as _s
    render = cut["render"]
    a, b = tmp_path / "s0000.mkv", tmp_path / "s0001.mkv"
    _s.run(FFMPEG, "-f", "lavfi", "-i", f"color=black:s={W}x{H}:r=24", "-frames:v", "2", "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv420p", str(a))
    _s.run(FFMPEG, "-f", "lavfi", "-i", f"color=black:s={W}x{H}:r=24", "-frames:v", "2", "-vf", CLIP_TAGS,
           "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv420p", str(b))
    render.check_segment_parameters(FFPROBE, [a, a])
    with pytest.raises(support.submodule("errors").ExportError) as raised:
        render.check_segment_parameters(FFPROBE, [a, b])
    assert raised.value.code == "render_mismatch"
    assert "s0001.mkv" in str(raised.value) and "color_primaries" in str(raised.value)


def test_v2_overlay_sits_on_exactly_its_record_frames(cut):
    plan = _plan(cut, overlay=True)
    film = cut["root"] / "overlay.mp4"
    cut["render"].render_film(plan, film, ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(film), "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "rawvideo",
                          "-pix_fmt", "rgb24", "-"], capture_output=True, check=True, timeout=300).stdout
    frames = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(int)
    green = [bool(fr[H // 2, W // 2, 1] > 200 and fr[H // 2, W // 2, 0] < 60 and fr[H // 2, W // 2, 2] < 60) for fr in frames]
    start, length = OVERLAY
    assert [f for f, g in enumerate(green) if g] == list(range(start, start + length))


def test_still_clip_and_gap_segments_carry_the_same_picture_parameters(cut):
    render = cut["render"]
    plan = _plan(cut)
    entries = "stream=pix_fmt,sample_aspect_ratio,r_frame_rate,time_base,color_range,color_space,color_transfer,color_primaries"
    gap = type(plan.storyline[0])  # PlanClip
    pieces = [plan.storyline[0], plan.storyline[1], plan.storyline[2]]  # PNG still, tagged clip, full-range JPEG still
    seen = []
    for index, clip in enumerate(pieces):
        out = cut["root"] / f"seg{index}.mkv"
        subprocess.run(render._segment_command(FFMPEG, clip, plan, out, pad=True), check=True, capture_output=True, timeout=300)
        probe = subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-show_entries", entries, "-of", "json", str(out)],
                               capture_output=True, text=True, check=True).stdout
        seen.append(json.loads(probe)["streams"][0])
    black = cut["root"] / "gap.mkv"
    from dataclasses import replace
    subprocess.run(render._segment_command(FFMPEG, replace(plan.storyline[0], kind="gap", info=None), plan, black, pad=True),
                   check=True, capture_output=True, timeout=300)
    probe = subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-show_entries", entries, "-of", "json", str(black)],
                           capture_output=True, text=True, check=True).stdout
    seen.append(json.loads(probe)["streams"][0])
    assert gap is not None
    assert all(s == seen[0] for s in seen), seen
    assert seen[0]["pix_fmt"] == "yuv420p" and seen[0]["color_range"] == "tv"
    assert seen[0].get("color_primaries") == plan.color.primaries and seen[0].get("color_space") == plan.color.matrix
