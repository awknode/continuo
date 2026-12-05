"""Deliver QC names the source of its av_offset finding (lane w6-scene item 4): the scene engine's mouth measure
when it is installed and reads the take, else the streams' start times (the existing measure)."""
from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

import pytest

from tests.backend.helpers import ffmpeg_path, repository_root

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file(), reason="ffmpeg is required")


def _qc():
    spec = importlib.util.spec_from_file_location("test_scene_file_qc", repository_root() / "backend/film-suite/dashboard/review/file_qc.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module")
def movie(tmp_path_factory):
    path = tmp_path_factory.mktemp("qcsrc") / "late2.mov"
    subprocess.run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=160x90:r=24:d=2", "-itsoffset", f"{2 / 24:.6f}",
                    "-f", "lavfi", "-i", "sine=f=440:d=2:sample_rate=48000", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le",
                    str(path)], check=True)
    return path


def test_file_start_source_without_engine(movie, monkeypatch, tmp_path):
    monkeypatch.setenv("FILM_SUITE_SCENE_ENGINE_DIR", str(tmp_path / "none"))
    out = _qc().check_file(movie, ffmpeg=FFMPEG, ffprobe=FFPROBE)
    f = next(x for x in out["findings"] if x["code"] == "av_offset")
    assert f["source"] == "file_start" and out["offset_source"] == "file_start"
    assert abs(f["frames"] - 2.0) <= 0.05


def test_scene_engine_source_when_installed(movie):
    qc = _qc()
    out = qc.check_file(movie, ffmpeg=FFMPEG, ffprobe=FFPROBE, sync_measure=lambda p: {"frames": 3, "offset_only": False})
    f = next(x for x in out["findings"] if x["code"] == "av_offset")
    assert f["source"] == "scene_engine"
    assert f["frames"] == 3.0 and f["ms"] == 125.0 and out["offset_source"] == "scene_engine"
    assert f["message"] == "Sound late by 3 frames (125 ms) (scene engine, on the mouth)."


def test_engine_failure_keeps_the_file_measure(movie):
    def boom(_p):
        raise RuntimeError("x")
    out = _qc().check_file(movie, ffmpeg=FFMPEG, ffprobe=FFPROBE, sync_measure=boom)
    assert out["offset_source"] == "file_start"
