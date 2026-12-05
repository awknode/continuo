"""fs-tlpro: the sequence format (size, fit | fill | stretch, rate) reaches the film and every interchange kind.

A 1280x704 source in a 1920x1080 cut: fit letterboxes (black bars top and bottom, the picture
1920 wide), fill crops (no bars: the picture fills 1080 high, cut at the sides), stretch scales to
1920x1080 exactly. The expected pixels come from an independent ffmpeg scale of the source frame.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import xml.etree.ElementTree as ET

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
W, H = 1920, 1080


def _doc(fit: str, rate=(24, 1)):
    clip = {"id": "a", "type": "clip", "duration_frames": 12, "source": {"kind": "take", "ref": "take_a24"}, "source_in_frame": 5,
            "source_rate": {"num": 24, "den": 1}, "audio": "off", "enabled": True, "label": "A", "note": ""}
    tl = {"id": "tl", "name": f"Format {fit}", "rate": {"num": rate[0], "den": rate[1]}, "format": {"width": W, "height": H, "fit": fit},
          "start_tc_frame": 0, "transitions": [], "markers": [],
          "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": [clip]}]}
    return {"schema": "studio.timeline/1.1" if fit == "stretch" else "studio.timeline/1", "state": {"active": "tl", "timelines": [tl], "slots": []}}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlfmt")
    sources = support.make_sources(FFMPEG, root / "media")
    sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, sha, FFPROBE)
    out = {}
    export = support.submodule("export_package").export_package
    for fit in ("fit", "fill", "stretch"):
        plan = pkg.build_plan(_doc(fit), resolver)
        out[fit] = export(plan, root / "out", "film", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
    plan = pkg.build_plan(_doc("fill"), resolver)
    for kind in ("fcpxml", "fcp7", "otio"):
        out[kind] = export(plan, root / "out", kind, ffmpeg=FFMPEG, ffprobe=FFPROBE)
    plan = pkg.build_plan(_doc("stretch"), resolver)
    out["fcpxml_stretch"] = export(plan, root / "out", "fcpxml", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    return {"root": root, "sources": sources, "out": out, "pkg": pkg, "resolver": resolver}


def _frame(path, index: int) -> np.ndarray:
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-vf", f"select='eq(n\\,{index})'", "-fps_mode", "passthrough",
                          "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8)


def _reference(env, chain: str) -> np.ndarray:
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(env["sources"]["take_a24"]), "-vf",
                          f"select='eq(n\\,8)',{chain},setsar=1,format=yuv420p", "-fps_mode", "passthrough", "-frames:v", "1",
                          "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8)


def _film(env, fit):
    result = env["out"][fit]
    return result.folder / result.manifest["files"]["film"]["name"]


@pytest.mark.parametrize("fit", ["fit", "fill", "stretch"])
def test_film_renders_at_the_sequence_format(env, fit):
    out = subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries",
                          "stream=width,height,nb_read_frames,r_frame_rate", "-of", "json", str(_film(env, fit))],
                         capture_output=True, text=True, check=True).stdout
    stream = json.loads(out)["streams"][0]
    assert (stream["width"], stream["height"], stream["nb_read_frames"], stream["r_frame_rate"]) == (W, H, "12", "24/1")
    assert env["out"][fit].manifest["format"] == {"width": W, "height": H, "fit": fit}


@pytest.mark.parametrize("fit,chain", [
    ("fit", f"scale={W}:{H}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=black"),
    ("fill", f"scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos,crop={W}:{H}:(iw-ow)/2:(ih-oh)/2"),
    ("stretch", f"scale={W}:{H}:flags=lanczos"),
])
def test_each_fit_shows_the_source_frame_scaled_that_way(env, fit, chain):
    # Record frame 3 shows source frame 5 + 3 = 8.
    assert np.array_equal(_frame(_film(env, fit), 3), _reference(env, chain))


def test_fit_has_bars_and_fill_has_none(env):
    fit = _frame(_film(env, "fit"), 3)[: W * H].reshape(H, W)
    fill = _frame(_film(env, "fill"), 3)[: W * H].reshape(H, W)
    assert fit[:12].max() <= 17 and fit[-12:].max() <= 17  # 1280x704 -> 1920x1056: 12 px bars
    assert fit[12:14].mean() > 30 and fit[-14:-12].mean() > 30
    assert fill[:12].mean() > 30 and fill[-12:].mean() > 30


def test_interchange_carries_the_format_and_the_fill(env):
    fcpxml = env["out"]["fcpxml"]
    root = ET.parse(fcpxml.folder / fcpxml.manifest["files"]["fcpxml"]["name"]).getroot()
    sequence = root.find("./library/event/project/sequence")
    fmt = next(f for f in root.findall("./resources/format") if f.attrib["id"] == sequence.attrib["format"])
    assert (fmt.attrib["width"], fmt.attrib["height"], fmt.attrib["frameDuration"]) == ("1920", "1080", "1/24s")
    assert sequence.find("spine/asset-clip/adjust-conform").attrib["type"] == "fill"
    fcp7 = env["out"]["fcp7"]
    xml = ET.parse(fcp7.folder / fcp7.manifest["files"]["fcp7"]["name"]).getroot()
    chars = xml.find("sequence/media/video/format/samplecharacteristics")
    assert (chars.findtext("width"), chars.findtext("height")) == ("1920", "1080")
    otio = env["out"]["otio"]
    doc = json.loads((otio.folder / otio.manifest["files"]["otio"]["name"]).read_text(encoding="utf-8"))
    assert (doc["metadata"]["studio"]["width"], doc["metadata"]["studio"]["height"]) == (1920, 1080)


def test_stretch_in_fcpxml_is_fit_plus_a_non_uniform_scale(env):
    package = env["out"]["fcpxml_stretch"]
    root = ET.parse(package.folder / package.manifest["files"]["fcpxml"]["name"]).getroot()
    clip = root.find("./library/event/project/sequence/spine/asset-clip")
    # 1280x704 fits 1920x1056; stretch to 1080 high = 1080/1056 vertically.
    assert clip.find("adjust-conform") is None
    assert clip.find("adjust-transform").attrib["scale"] == "1 1.02273"
    assert package.manifest["verification"]["ok"] and package.manifest["verification"]["dtd_valid"]


@pytest.mark.parametrize("rate,timebase,ntsc", [((24000, 1001), "24", "TRUE"), ((25, 1), "25", "FALSE"), ((30000, 1001), "30", "TRUE"),
                                                ((48, 1), "48", "FALSE"), ((50, 1), "50", "FALSE"), ((60, 1), "60", "FALSE")])
def test_every_offered_rate_exports(env, rate, timebase, ntsc, tmp_path):
    doc = _doc("fit", rate)
    doc["state"]["timelines"][0]["tracks"][0]["items"][0]["source_rate"] = {"num": 24, "den": 1}
    plan = env["pkg"].build_plan(doc, env["resolver"])
    result = support.submodule("export_package").export_package(plan, tmp_path, "fcp7", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    xml = ET.parse(result.folder / result.manifest["files"]["fcp7"]["name"]).getroot()
    rate_node = xml.find("sequence/rate")
    assert (rate_node.findtext("timebase"), rate_node.findtext("ntsc")) == (timebase, ntsc)
    assert result.manifest["rate"] == {"num": rate[0], "den": rate[1]}
