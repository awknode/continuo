"""Lane w36-audio item 2: a generated sound's tile opens in Audio Edit as its file.

A music or voice take is a Results tile (a studio: take id) in Audio's Media column; Audio Edit opens files. /media/list
names the take a sound file belongs to (``take_id``, from the take's own recipe sidecar ``<stem>.flux3.json``, the same
evidence a folder clip uses, p13-med), so a click on the take's tile opens that file as the editor's source.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api

TAKE = "studio:" + "36" * 16
_FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "C:/ffmpeg/bin/ffmpeg.exe"


@pytest.fixture(scope="module")
def _module():
    return load_repository_plugin_api()


@pytest.fixture()
def api(_module, monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "_localappdata"))
    monkeypatch.setattr(_module, "MEDIA_PROBE_CACHE", {})
    return _module


def _sound(folder: Path, name: str, job_id: str | None = None) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    subprocess.run([_FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc='0.4*sin(2*PI*330*t)':s=22050:d=1", "-ac", "1", str(path)],
                   check=True, capture_output=True, timeout=60)
    if job_id is not None:
        path.with_suffix(".flux3.json").write_text(json.dumps({"schema": "studio.recipe/1", "job_id": job_id}), encoding="utf-8")
    return path


def _assets(api, root: Path) -> dict[str, dict]:
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(root)])))
    return {asset["name"]: asset for asset in listed["assets"]}


def test_a_generated_sound_is_listed_with_its_take_id(api, tmp_path):
    _sound(tmp_path / "output" / "Music", "Sample-film-10_audio_free_2.flac", TAKE)
    assert _assets(api, tmp_path)["Sample-film-10_audio_free_2.flac"].get("take_id") == TAKE


def test_a_folder_sound_without_a_recipe_has_no_take_id(api, tmp_path):
    _sound(tmp_path / "sound", "harbour-pad.wav")
    assert "take_id" not in _assets(api, tmp_path)["harbour-pad.wav"]
