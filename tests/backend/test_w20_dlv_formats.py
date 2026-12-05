"""Lane w20-dlv item 1 (CUT-003): every Format of Deliver's dropdown renders a real file that opens.

The Deliver page sends one body per Format (deliver-formats.js FORMATS): MP4 (film, review), Film master MOV
(film, a ProRes codec), FCPXML 1.9, FCP 7 XML, OpenTimelineIO, EDL. Each is rendered once through the agent tool
(the page's route) and its primary file is opened: movies with ffprobe (duration, frame count, audio stream),
timeline files by parsing them, and every take copy in media/ with ffprobe.
"""
from __future__ import annotations

import copy
import json
import subprocess
import xml.etree.ElementTree as ET

import pytest

from tests.backend.test_timeline_export_route import FFMPEG, FFPROBE, _call, _finish, env  # noqa: F401  (module fixture)


# The fixture cut (cut-mixed.json) is 92 frames at 24 fps.
FRAMES, FPS = 92, 24


def _probe(path):
    out = subprocess.run([str(FFPROBE), "-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", str(path)],
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def _render(env, fmt):
    body = copy.deepcopy(env["body"])
    body["document"]["state"]["timelines"][0]["name"] = f"Format {fmt}"
    if fmt == "mp4":
        body.update(kind="film", quality="review", loudness={"target_lufs": -14, "ceiling_dbtp": -1.0, "lra_lu": 11})
    elif fmt == "mov":
        body.update(kind="film", quality="prores_422hq", loudness={"target_lufs": -14, "ceiling_dbtp": -1.0, "lra_lu": 11})
    else:
        body.update(kind=fmt)
    state = _finish(env, _call(env, "continuo_timeline_export", body)["data"])
    assert state["state"] == "done", (fmt, state)
    folder = env["directory"] / state["result"]["folder"]
    return state, folder


@pytest.mark.parametrize("fmt,suffix,vcodec", [("mp4", ".mp4", "h264"), ("mov", ".mov", "prores")])
def test_each_movie_format_writes_a_movie_with_picture_and_sound(env, fmt, suffix, vcodec):
    state, folder = _render(env, fmt)
    film = folder / state["result"]["files"]["film"]
    assert film.is_file() and film.suffix == suffix, film
    info = _probe(film)
    video = [s for s in info["streams"] if s["codec_type"] == "video"]
    audio = [s for s in info["streams"] if s["codec_type"] == "audio"]
    assert len(video) == 1 and video[0]["codec_name"] == vcodec, video
    assert int(video[0]["nb_read_frames"]) == FRAMES, video[0]
    assert video[0]["duration"] == f"{FRAMES / FPS:.6f}", video[0]  # ffprobe's 6 decimals: frame-exact
    assert len(audio) == 1 and int(audio[0]["sample_rate"]) == 48000, audio
    assert round(float(audio[0]["duration"]) * FPS) == FRAMES, audio[0]  # the sound ends on the picture's last frame


def _timeline_file(state, folder, key):
    files = state["result"]["files"]
    assert key in files, (key, files)
    path = folder / files[key]
    assert path.is_file() and path.stat().st_size > 0, path
    return path


def _media_takes_open(folder):
    media = sorted(p for p in (folder / "media").iterdir() if p.suffix.lower() in {".mp4", ".mov"})
    assert media, "media/ holds no take"
    for take in media:
        streams = _probe(take)["streams"]
        assert [s["codec_type"] for s in streams] == ["video"], (take.name, streams)  # picture only
        assert int(streams[0]["nb_read_frames"]) > 0


def test_fcpxml_opens_as_fcpxml_1_9_with_the_whole_sequence(env):
    state, folder = _render(env, "fcpxml")
    root = ET.parse(_timeline_file(state, folder, "fcpxml")).getroot()
    assert root.tag == "fcpxml" and root.get("version") == "1.9"
    seq = root.find(".//sequence")
    assert seq is not None and seq.get("duration") == f"{FRAMES}/{FPS}s", seq.attrib
    _media_takes_open(folder)


def test_fcp7_opens_as_xmeml_with_the_whole_sequence(env):
    state, folder = _render(env, "fcp7")
    root = ET.parse(_timeline_file(state, folder, "fcp7")).getroot()
    assert root.tag == "xmeml"
    assert int(root.find(".//sequence/duration").text) == FRAMES
    _media_takes_open(folder)


def test_otio_opens_as_a_timeline_of_the_whole_cut(env):
    state, folder = _render(env, "otio")
    doc = json.loads(_timeline_file(state, folder, "otio").read_text(encoding="utf-8"))
    assert doc["OTIO_SCHEMA"].startswith("Timeline."), doc["OTIO_SCHEMA"]
    video = [t for t in doc["tracks"]["children"] if t["kind"] == "Video"]
    ends = []
    for track in video:
        total = sum(int(round(c["source_range"]["duration"]["value"])) for c in track["children"] if c.get("source_range"))
        ends.append(total)
    assert max(ends) == FRAMES, ends  # V1 (clips + gap) spans the whole cut
    _media_takes_open(folder)


def test_edl_opens_as_cmx3600_events(env):
    state, folder = _render(env, "edl")
    text = _timeline_file(state, folder, "edl").read_text(encoding="utf-8")
    assert text.startswith("TITLE:") and "FCM: NON-DROP FRAME" in text
    events = [line for line in text.splitlines() if line[:3].isdigit()]
    assert events, text
    _media_takes_open(folder)
