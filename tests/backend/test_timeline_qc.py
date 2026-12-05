"""File QC of the written movie (lane w5-review item 2), through the agent tool continuo_timeline_qc.

Files made here with ffmpeg at 24 fps: a clean one, sound starting 2 and 4 frames late, a 1 s freeze
(frame 24 held for 24 frames), 0.5 s black (frames 24-35). Each must be found to +-1 frame; the clean file
has no finding. A finished film render of the session is checked by its job id (route test with a real
export in test_timeline_export_route's env would be slow; the job lookup is checked with a planted job).
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import subprocess
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api, repository_root

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
FPS = 24


def _tools():
    spec = importlib.util.spec_from_file_location("test_qc_agent_tools", repository_root() / "backend" / "film-suite" / "agent_tools.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _make(path: Path, *, offset_frames: int = 0, vf: str | None = None) -> Path:
    argv = [str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=s=320x180:r={FPS}:d=4"]
    if offset_frames:
        argv += ["-itsoffset", f"{offset_frames / FPS:.6f}"]
    argv += ["-f", "lavfi", "-i", "sine=f=440:d=3:sample_rate=48000"]
    argv += ["-vf", (vf + "," if vf else "") + "trim=end_frame=72"]
    # PCM in .mov keeps the sound's start exactly (AAC would add its own priming).
    argv += ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-af", "volume=-6dB", str(path)]
    subprocess.run(argv, check=True)
    return path


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    api = load_repository_plugin_api()
    root = tmp_path_factory.mktemp("qc")
    media = root / "approved"
    media.mkdir()
    files = {
        "clean": _make(media / "clean.mov"),
        "off2": _make(media / "off2.mov", offset_frames=2),
        "off4": _make(media / "off4.mov", offset_frames=4),
        "freeze": _make(media / "freeze.mov", vf="loop=loop=23:size=1:start=24"),
        "black": _make(media / "black.mov", vf="drawbox=enable='between(n,24,35)':color=black:t=fill"),
    }
    store = api.studio_core.RecentProjectStore(hermes_home=root / "home")
    directory = root / "project"
    directory.mkdir()
    project_id = store.create_project(directory, name="QC project", approved_roots=[str(media)])["project"]["project_id"]
    patches = [
        mock.patch.object(api, "_recent_project_store_factory", return_value=store),
        mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
        mock.patch.object(api, "FFMPEG_PATH", FFMPEG),
        mock.patch.object(api, "FFPROBE_PATH", FFPROBE),
    ]
    for patch in patches:
        patch.start()
    yield {"api": api, "tools": _tools(), "files": files, "media": media, "ref": {"project_id": project_id}}
    for patch in patches:
        patch.stop()


def _qc(env, **body):
    out = json.loads(asyncio.run(env["tools"].handlers_for(env["api"])["continuo_timeline_qc"]({"project_ref": env["ref"], **body})))
    return out


def _file(env, name):
    out = _qc(env, path=str(env["files"][name]))
    assert out["http_status"] == 200 and "error" not in out["data"], out
    return out["data"]


def test_qc_tool_is_declared_with_its_route(env):
    rows = {name: (method, path) for name, method, path, _d in env["tools"].ROUTE_TOOLS}
    assert rows["continuo_timeline_qc"] == ("POST", "/projects/timeline/qc")
    props = env["tools"].schemas_for(env["api"])["continuo_timeline_qc"]["parameters"]["properties"]
    assert {"job_id", "path", "refresh", "project_ref"} <= set(props)


def test_clean_file_has_no_finding(env):
    qc = _file(env, "clean")
    assert qc["schema"] == "studio.file-qc/1" and qc["ok"] is True and qc["findings"] == [], qc
    assert qc["offset"] == {"ms": 0.0, "frames": 0.0} and qc["fps"] == 24
    assert abs(qc["duration"]["video_s"] - 3.0) < 0.05 and abs(qc["duration"]["audio_s"] - 3.0) < 0.05
    assert qc["loudness"]["integrated_lufs"] is not None and qc["loudness"]["true_peak_dbtp"] < -1
    assert str(env["media"]) not in json.dumps(qc) and qc["thresholds"]["freeze_min_s"] == 0.5


@pytest.mark.parametrize("name, frames", [("off2", 2), ("off4", 4)])
def test_av_offset_is_found_to_one_frame(env, name, frames):
    qc = _file(env, name)
    found = [f for f in qc["findings"] if f["code"] == "av_offset"]
    assert len(found) == 1 and qc["ok"] is False, qc
    assert abs(found[0]["frames"] - frames) <= 1 and abs(qc["offset"]["frames"] - frames) <= 1
    assert abs(found[0]["ms"] - frames * 1000 / FPS) <= 1000 / FPS
    # owner fix: short, no trailing .0 ("Sound late by 2 frames (83 ms).")
    assert found[0]["message"].startswith("Sound late by ") and ".0 frame" not in found[0]["message"], found[0]["message"]


def test_one_second_freeze_is_found_with_its_time(env):
    qc = _file(env, "freeze")
    found = [f for f in qc["findings"] if f["code"] == "freeze"]
    assert len(found) == 1, qc
    # Frame 24 is held through frame 47: the first repeated frame is 24 (detector start 23-25), 1 s long.
    assert abs(found[0]["frame"] - 24) <= 1 and abs(found[0]["frames"] - 24) <= 1 and found[0]["timecode"].startswith("00:00:0")
    assert [f["code"] for f in qc["findings"]] == ["freeze"]


def test_half_second_black_is_found_with_its_time(env):
    qc = _file(env, "black")
    found = [f for f in qc["findings"] if f["code"] == "black"]
    assert len(found) == 1, qc
    assert abs(found[0]["frame"] - 24) <= 1 and abs(found[0]["frames"] - 12) <= 1 and found[0]["timecode"] == "00:00:01:00"
    assert not [f for f in qc["findings"] if f["code"] == "av_offset"]


def test_done_film_job_is_checked_by_job_id(env):
    api = env["api"]
    job_id = "tlexp_" + "a" * 32

    class Jobs:
        def get(self, jid):
            return {"job_id": jid, "state": "done", "kind": "film", "result": {"files": {"film": "clean.mov"}}} if jid == job_id else None

    state = {"jobs": Jobs(), "keys": {job_id: "k"}, "folders": {"k": env["media"]}}
    with mock.patch.dict(api._TIMELINE_EXPORT_STATE, state, clear=True):
        out = _qc(env, job_id=job_id)
        assert out["ok"] is True and out["data"]["job_id"] == job_id and out["data"]["ok"] is True and out["data"]["file"] == "clean.mov"
        missing = _qc(env, job_id="tlexp_" + "b" * 32)
        assert missing["ok"] is False and missing["data"]["error"]["code"] == "job_unknown"


def test_refusals_are_finite(env, tmp_path):
    outside = tmp_path / "x.mov"
    outside.write_bytes(b"x")
    assert _qc(env, path=str(outside))["data"]["error"]["code"] == "file_outside_roots"
    assert _qc(env)["data"]["error"]["code"] == "invalid_request"
    bad = env["media"] / "notes.txt"
    bad.write_text("not a movie")
    assert _qc(env, path=str(bad))["data"]["error"]["code"] in {"not_a_movie", "no_picture"}
