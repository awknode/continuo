"""w22-dlv item 1 (CUT-178): one render extent for Deliver, the film, its sound and the interchange.

Reference: DaVinci Resolve Deliver. "Entire timeline" renders from the first frame to the end of the last item on ANY
track; where no picture is left it renders black and the sound plays on. A custom In/Out cannot pass the timeline end.
Base 042e516f: the sample with its last clip trimmed by 22 f (the judge's exact UI edit) rendered 554 f / 23.083 s
with the pad cut, while Deliver showed 24 s 00 f; an explicit range 0-576 also gave 554 f.
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

import pytest

from tests.backend.test_w21_pkg_sample import FFPROBE, env  # noqa: F401 - the shared sample fixture


def _trimmed_sample(call, tmp: Path):
    out = call("continuo_project_sample", parent=str(tmp / "Projects"))
    assert out["ok"], out
    ref = {"project_id": out["data"]["project"]["project_id"]}
    tl = call("continuo_timeline_read", project_ref=ref)["data"]
    v1 = next(t for t in tl["state"]["timelines"][0]["tracks"] if t["id"] == "V1")["items"]
    # The judge's edit (trim-requests.json): Cut, last clip, out edge -22 f.
    trimmed = call("continuo_timeline_apply", project_ref=ref, expected_revision=tl["revision"],
                   ops=[{"op": "trim", "clip": v1[-1]["id"], "edge": "out", "delta": -22}], label="Trim Ferry leaves end -22 f")
    assert trimmed["ok"] and trimmed["data"]["results"][0]["applied"] == -22, trimmed
    return ref, call("continuo_timeline_read", project_ref=ref)["data"], tmp / "Projects" / "Sample film"


def _export(call, ref, document, kind, **extra):
    args = {"schema": "studio.timeline-export-request/1", "project_ref": ref, "kind": kind, "document": document,
            "wait_ms": 20000, **extra}
    started = call("continuo_timeline_export", **args)
    if not started["ok"]:
        return started
    state = started["data"]
    while state["state"] in {"waiting", "running"}:
        state = call("continuo_timeline_export_status", job_id=state["job_id"], wait_ms=20000)["data"]
    return state


def _probe(mp4: Path) -> dict:
    return json.loads(subprocess.run([str(FFPROBE), "-v", "error", "-count_frames", "-show_entries",
                                      "stream=codec_type,nb_read_frames,duration:format=duration", "-of", "json", str(mp4)],
                                     capture_output=True, text=True, check=True).stdout)


def _film_extent(folder: Path, state: dict) -> tuple[int, float, float]:
    assert state["state"] == "done", state
    probe = _probe(folder / state["result"]["folder"] / state["result"]["files"]["film"])
    video = next(s for s in probe["streams"] if s["codec_type"] == "video")
    audio = next(s for s in probe["streams"] if s["codec_type"] == "audio")
    return int(video["nb_read_frames"]), float(video["duration"]), float(audio["duration"])


def test_entire_timeline_renders_the_black_tail_with_the_sound(env):  # noqa: F811
    _api, call, tmp = env
    ref, document, folder = _trimmed_sample(call, tmp)
    state = _export(call, ref, document, "film")
    frames, video_s, audio_s = _film_extent(folder, state)
    assert frames == 576 and video_s == pytest.approx(24.0, abs=1e-6), (frames, video_s)
    # AAC priming may add up to one 1024-sample packet at 48 kHz; the pad must not end at the picture (23.083 s).
    assert 24.0 <= audio_s <= 24.0 + 1024 / 48000, audio_s
    assert state["result"]["total_frames"] == 576, state["result"]


def test_an_explicit_range_over_the_tail_renders_its_full_length(env):  # noqa: F811
    _api, call, tmp = env
    ref, document, folder = _trimmed_sample(call, tmp)
    state = _export(call, ref, document, "film", range={"in_frame": 0, "out_frame": 576})
    frames, video_s, _audio = _film_extent(folder, state)
    assert frames == 576 and video_s == pytest.approx(24.0, abs=1e-6), (frames, video_s)
    late = _export(call, ref, document, "film", range={"in_frame": 500, "out_frame": 576})
    assert _film_extent(folder, late)[0] == 76


def test_a_range_past_the_timeline_end_is_refused_not_shortened(env):  # noqa: F811
    _api, call, tmp = env
    ref, document, _folder = _trimmed_sample(call, tmp)
    refused = _export(call, ref, document, "film", range={"in_frame": 0, "out_frame": 600})
    assert not refused["ok"] and refused["data"]["error"]["code"] == "range_past_end", refused
    assert refused["data"]["error"]["message"] == "The range ends at 600 f, the timeline at 576 f.", refused
    # The preflight (Deliver's Check before render) names the same refusal, so the button blocks before a job starts.
    check = call("continuo_timeline_export_check", project_ref=ref, document=document, range={"in_frame": 0, "out_frame": 600})["data"]
    assert not check["ok"] and check["items"][0]["code"] == "range_past_end", check


def test_fcpxml_and_edl_carry_the_same_extent(env):  # noqa: F811
    _api, call, tmp = env
    ref, document, folder = _trimmed_sample(call, tmp)
    fcpxml = _export(call, ref, document, "fcpxml")
    assert fcpxml["state"] == "done", fcpxml
    xml = (folder / fcpxml["result"]["folder"] / fcpxml["result"]["files"]["fcpxml"]).read_text(encoding="utf-8")
    sequence = re.search(r"<sequence[^>]*\bduration=\"([0-9]+)/([0-9]+)s\"", xml)
    assert sequence and int(sequence.group(1)) * 24 // int(sequence.group(2)) == 576, sequence and sequence.group(0)
    edl = _export(call, ref, document, "edl")
    assert edl["state"] == "done", edl
    text = (folder / edl["result"]["folder"] / edl["result"]["files"]["edl"]).read_text(encoding="utf-8")
    outs = re.findall(r"^\d{3}\s+\S+\s+V\s+C\s+\S+\s+\S+\s+\S+\s+(\d\d:\d\d:\d\d:\d\d)\s*$", text, re.M)
    h, m, s, f = (int(x) for x in outs[-1].split(":"))
    assert ((h * 3600 + m * 60 + s) * 24 + f) - 3600 * 24 == 576, outs
