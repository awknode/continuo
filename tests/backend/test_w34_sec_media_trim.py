"""w34-sec item 2 (scan finding 17): continuo_media_trim never replaces an existing file, and writes only an .mp4.

The trim wrote its result with os.replace onto the caller's dest; the only guard was dest != src, so an existing clip,
an earlier take or a sidecar of any extension in an approved folder was silently replaced by a short trim. The route's
own contract says "Trim output must be a new file". Now the destination is created exclusively (an existing file is
refused and stays byte-identical) and its suffix must match the container ffmpeg writes (MP4).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import subprocess
from pathlib import Path

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.p5_prj_roots_fixture import approve_folders


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture()
def folder(api, tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    root = tmp_path / "approved"
    root.mkdir()
    subprocess.run([str(ffmpeg_path()), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    "testsrc=size=160x96:rate=24", "-frames:v", "48", "-pix_fmt", "yuv420p", "-c:v", "libx264",
                    str(root / "shot.mp4")], check=True, capture_output=True)
    approve_folders(api, root)
    return root


def _trim(api, folder, dest, caller="hermes"):
    request = api.MediaTrimRequest(src=str(folder / "shot.mp4"), start=0.0, end=0.5, dest=str(dest), approved_roots=[str(folder)])
    token = api._FILM_CALLER.set(caller)
    try:
        return asyncio.run(api.media_trim(request))
    finally:
        api._FILM_CALLER.reset(token)


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


@pytest.mark.parametrize("caller", ["hermes", "artist"])
@pytest.mark.parametrize("name, data", [("take-01.mp4", b"an earlier take"), ("shot.flux3.json", b'{"recipe": 1}')])
def test_an_existing_destination_is_refused_and_left_byte_identical(api, folder, caller, name, data):
    victim = folder / name
    victim.write_bytes(data)
    before = _digest(victim)
    answer = _trim(api, folder, victim, caller)
    assert "error" in answer and answer.get("trimmed") is not True, answer
    assert _digest(victim) == before
    assert sorted(p.name for p in folder.iterdir() if p.name.startswith(".")) == [], "a temporary file was left"


@pytest.mark.parametrize("name", ["clip.json", "clip.mov", "clip.wav", "clip"])
def test_a_destination_whose_suffix_is_not_the_container_is_refused(api, folder, name):
    answer = _trim(api, folder, folder / name)
    assert "error" in answer and answer.get("trimmed") is not True, answer
    assert not (folder / name).exists()


def test_a_trim_to_a_new_mp4_still_succeeds(api, folder):
    dest = folder / "shot-trim.mp4"
    answer = _trim(api, folder, dest)
    assert answer.get("trimmed") is True, answer
    assert dest.is_file() and dest.stat().st_size > 0
    again = _trim(api, folder, dest)
    assert "error" in again, again  # the second trim to the same name never replaces the first
    assert json.dumps(answer)  # answer stays JSON
