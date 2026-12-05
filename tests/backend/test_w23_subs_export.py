"""Lane w23-subs (CUT-011): Deliver carries the cut's subtitles.

Reference (a design study): Resolve Deliver > Subtitle Settings (separate file SRT/WebVTT, or burn into
video), Premiere Export (sidecar .srt / burn captions), FCPXML 1.9 `caption` elements (iTT role). Every package with
subtitles writes <name>.srt and <name>.vtt, frame-exact against the cut; FCPXML carries DTD-valid captions; a film
with burn-in shows exactly the rasteriser's picture on exactly the cue's frames and nothing elsewhere.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import xml.etree.ElementTree as ET
from fractions import Fraction

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
S = support.submodule("subtitles")
RASTER = support.submodule("subtitle_raster")
R24 = {"num": 24, "den": 1}


def _entry(preset: str) -> dict:
    # Two sentences inside the fixture cut (92 frames at 24 fps): words every 6 frames, a pause between.
    first = [{"w": w, "start": 4 + 6 * i, "end": 9 + 6 * i} for i, w in enumerate("The ferry log is gone.".split())]
    second = [{"w": w, "start": 56 + 6 * i, "end": 61 + 6 * i} for i, w in enumerate("Nobody saw it.".split())]
    entry = {"track": S.default_track(preset), "cues": []}
    entry["cues"] = S.build_cues(first + second, rate=R24, rules=entry["track"]["rules"], limit_end=92)
    return entry


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("w23-subs-export")
    sources = support.make_sources(FFMPEG, root / "media")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, music_sha, FFPROBE)
    document = support.fixture_document(music_sha=music_sha)
    plan = lambda: pkg.build_plan(document, resolver)  # noqa: E731 - a fresh plan per package
    return {"pkg": pkg, "root": root, "plan": plan, "exporter": support.submodule("export_package")}


def _export(env, kind, name, **kw):
    return env["exporter"].export_package(env["plan"](), env["root"] / name, kind, ffmpeg=FFMPEG, ffprobe=FFPROBE, **kw)


@pytest.mark.parametrize("kind", ["fcpxml", "fcp7", "otio", "edl", "film"])
def test_every_package_with_subtitles_writes_frame_exact_srt_and_vtt(env, kind):
    entry = _entry("classic")
    result = _export(env, kind, f"side-{kind}", subtitles=entry, **({"quality": "review"} if kind == "film" else {}))
    files = result.manifest["files"]
    assert {"subtitles_srt", "subtitles_vtt"} <= set(files), sorted(files)
    srt = (result.folder / files["subtitles_srt"]["name"]).read_text(encoding="utf-8")
    vtt = (result.folder / files["subtitles_vtt"]["name"]).read_text(encoding="utf-8")
    parsed = S.parse_srt(srt)
    assert len(parsed) == len(entry["cues"]) >= 2
    for (a, b, text), cue in zip(parsed, entry["cues"]):
        # Frame-exact: the stamp maps back to the cue's own frame at 24 fps.
        assert (S.frame_of_ms(a, R24), S.frame_of_ms(b, R24)) == (cue["start"], cue["end"])
        assert text == S.display_text(cue["text"], entry["track"]["rules"])
    assert vtt.startswith("WEBVTT\n\n")
    assert vtt.count(" --> ") == len(entry["cues"])
    assert result.manifest["subtitles"] == {"cues": len(entry["cues"]), "burned_in": False, "fcpxml_captions": kind == "fcpxml", "preset": "classic"}
    on_disk = json.loads((result.folder / "manifest.json").read_text(encoding="utf-8"))
    assert on_disk["subtitles"]["cues"] == len(entry["cues"])


def test_a_package_without_subtitles_is_unchanged(env):
    result = _export(env, "fcp7", "none-fcp7")
    assert not any(k.startswith("subtitles_") for k in result.manifest["files"]) and "subtitles" not in result.manifest
    assert not list(result.folder.glob("*.srt"))


def test_fcpxml_carries_dtd_valid_itt_captions_at_the_cue_times(env):
    entry = _entry("classic")
    result = _export(env, "fcpxml", "cap-fcpxml", subtitles=entry)
    assert result.manifest["verification"]["ok"] is True and result.manifest["verification"]["dtd_valid"] is True
    root = ET.parse(next(result.folder.glob("*.fcpxml"))).getroot()
    sequence = root.find(".//sequence")
    spine = sequence.find("spine")
    t = support.submodule("timebase").parse_fcpx_time
    head = t(sequence.attrib.get("tcStart", "0s"))  # the spine counts from the sequence's start timecode
    captions = []
    for item in spine:
        # A connected item's offset is in its parent's local time, which starts at the parent's start.
        for cap in item.findall("caption"):
            captions.append((t(item.attrib["offset"]) - head + t(cap.attrib["offset"]) - t(item.attrib.get("start", "0s")), t(cap.attrib["duration"]), cap))
    assert len(captions) == len(entry["cues"])
    for (record, dur, cap), cue in zip(sorted(captions, key=lambda c: c[0]), entry["cues"]):
        assert record == Fraction(cue["start"], 24) and dur == Fraction(cue["end"] - cue["start"], 24)
        assert cap.attrib["role"].startswith("iTT?captionFormat=ITT.") and cap.attrib["lane"] == "2"
        assert "".join(cap.find("text").itertext()) == S.display_text(cue["text"], entry["track"]["rules"])
        assert cap.find("text-style-def") is not None


def _frames_rgb(path, count):
    out = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-map", "0:v:0", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"],
                         capture_output=True, check=True, timeout=600).stdout
    size = len(out) // count
    assert size * count == len(out)
    return [out[i * size:(i + 1) * size] for i in range(count)]


def test_burned_in_film_shows_the_viewer_picture_on_exactly_the_cue_frames(env, tmp_path):
    entry = _entry("social")
    plain = _export(env, "film", "film-plain", quality="lossless")
    burned = _export(env, "film", "film-burn", quality="lossless", subtitles=entry, burn_subtitles=True)
    assert burned.manifest["subtitles"]["burned_in"] is True
    total = burned.manifest["total_frames"]
    a = _frames_rgb(plain.folder / plain.manifest["files"]["film"]["name"], total)
    b = _frames_rgb(burned.folder / burned.manifest["files"]["film"]["name"], total)
    shown = {f for st in S.states(entry) for f in range(st["start"], min(st["end"], total))}
    assert shown and len(shown) < total
    for f in range(total):
        if f in shown:
            assert a[f] != b[f], f"frame {f}: the subtitle is missing"
        else:
            assert a[f] == b[f], f"frame {f}: a subtitle shows where none is"
    # Exactly the rasteriser's picture: the plain frame with the state's PNG laid over it gives the burned frame.
    cues = {c["id"]: c for c in entry["cues"]}
    plan = env["plan"]()
    for st in S.states(entry)[:3]:
        f = st["start"]
        png = tmp_path / f"state-{f}.png"
        RASTER.render_state(entry["track"], cues[st["cue"]], st["active"], plan.width, plan.height).save(png)
        film = plain.folder / plain.manifest["files"]["film"]["name"]
        expected = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(film), "-i", str(png), "-filter_complex",
                                   # The PNG to the film's Rec. 709 limited-range 4:2:0 (the fixture cut is Rec. 709), spelled out here.
                                   f"[0:v:0]select='eq(n\\,{f})'[v];[1:v]format=rgba,scale=out_color_matrix=bt709:out_range=tv:"
                                   f"flags=bilinear+accurate_rnd+full_chroma_int,format=yuva420p[s];[v][s]overlay=x=0:y=0:format=yuv420,format=yuv420p[o]", "-map", "[o]",
                                   "-fps_mode", "passthrough", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"],
                                  capture_output=True, check=True, timeout=300).stdout
        assert expected == b[f], f"frame {f}: the burned picture is not the viewer's picture"
