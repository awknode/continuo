"""w14-dlv item 3 (BCK-036): the whole Apple ProRes family as film masters.

Reference: Apple ProRes White Paper (2022): ProRes 422 Proxy, 422 LT, 422, 422 HQ, 4444, 4444 XQ,
in that order (Resolve 20 Deliver lists the same six). Encoder: FFmpeg ``prores_ks`` profiles 0-5
(the only free ProRes encoder on Windows; BCK-038 is the owner's decision). ffprobe names the
profiles Proxy, LT, Standard, HQ, 4444, XQ.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
assert FFMPEG.is_file() and FFPROBE.is_file(), "ffmpeg and ffprobe are required (fail closed, never skipped)"
FAMILY = [("prores_proxy", "Proxy"), ("prores_lt", "LT"), ("prores_422", "Standard"), ("prores_422hq", "HQ"),
          ("prores_4444", "4444"), ("prores_4444xq", "XQ")]


def _doc():
    clip = {"id": "a", "type": "clip", "duration_frames": 2, "source": {"kind": "take", "ref": "take_a24"}, "source_in_frame": 0,
            "source_rate": {"num": 24, "den": 1}, "audio": "off", "enabled": True, "label": "A", "note": ""}
    tl = {"id": "tl", "name": "ProRes", "rate": {"num": 24, "den": 1}, "format": {"width": 640, "height": 352, "fit": "fit"},
          "start_tc_frame": 0, "transitions": [], "markers": [],
          "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": [clip]}]}
    return {"schema": "studio.timeline/1", "state": {"active": "tl", "timelines": [tl], "slots": []}}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    resolver_module = support.submodule("resolver")
    root = tmp_path_factory.mktemp("w14prores")
    src = root / "a.mp4"
    support.run(FFMPEG, "-f", "lavfi", "-i", "testsrc2=s=640x352:r=24", "-frames:v", "10", "-c:v", "libx264", "-preset", "ultrafast",
                "-qp", "0", "-pix_fmt", "yuv420p", "-an", str(src))
    resolver = pkg.MappingResolver({"take_a24": resolver_module.probe_source(FFPROBE, src)}, {})
    return {"pkg": pkg, "plan": pkg.build_plan(_doc(), resolver), "root": root, "render": support.submodule("render_film")}


@pytest.mark.parametrize("quality,profile", FAMILY)
def test_each_prores_profile_renders_and_reads_back(env, quality, profile):
    out = env["root"] / f"{quality}.mov"
    result = env["render"].render_film(env["plan"], out, ffmpeg=FFMPEG, ffprobe=FFPROBE, quality=quality)
    raw = subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=codec_name,profile,pix_fmt,codec_tag_string", "-of", "json", str(out)],
                         capture_output=True, text=True, check=True).stdout
    stream = json.loads(raw)["streams"][0]
    print(quality, json.dumps(stream))
    assert (stream["codec_name"], stream["profile"]) == ("prores", profile)
    assert result.master["codec"] == "prores" and result.master["profile"] == profile
    assert out.suffix == ".mov" and env["render"].film_suffix(quality) == ".mov"


def test_the_family_is_in_apples_order_and_the_route_accepts_it():
    render = support.submodule("render_film")
    prores = [name for name in render.MASTER if name.startswith("prores_")]
    assert prores == [name for name, _ in FAMILY]
    text = (Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "dashboard" / "routes" / "projects" / "timeline_export_1.py").read_text(encoding="utf-8")
    for name, _ in FAMILY:
        assert f'"{name}"' in text, name
