"""Lane p5d-med item 3 (MED-045, REV-15): POST /media/thumb answers clips and sounds, not only pictures.

* A clip: one frame at 10 % of its length, scaled to the requested thumb size (long edge), JPEG; cached on disk
  under the state root, so a second read (also from a fresh process cache) runs no ffmpeg.
* A sound: a waveform JPEG from peaks the backend already holds (after /media/peaks); without them 404, never a decode
  inside the thumb request.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json
import subprocess
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api

FFMPEG = ffmpeg_path()
pytestmark = pytest.mark.skipif(not FFMPEG.is_file(), reason="ffmpeg is required")


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    root = tmp_path / "My Footage"
    root.mkdir()
    clip, song = root / "pan 2.mp4", root / "song.wav"
    run = lambda *a: subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *a], check=True, timeout=120)
    run("-f", "lavfi", "-i", "testsrc2=s=640x360:r=24", "-frames:v", "48", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(clip))
    run("-f", "lavfi", "-i", "sine=f=440:sample_rate=48000:d=1", "-c:a", "pcm_s16le", str(song))
    return api, root, clip, song


def _thumb(api, path, root, size=160):
    out = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=str(path), approved_roots=[str(root)], size=size, format="data_url")))
    return getattr(out, "status_code", 200), json.loads(out.body)


def _size(data_url):
    from PIL import Image
    assert data_url.startswith("data:image/jpeg;base64,")
    with Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1]))) as picture:
        return picture.format, picture.size


def test_a_clip_answers_a_poster_frame_of_the_thumb_size_cached_on_disk(env):
    api, root, clip, _song = env
    status, body = _thumb(api, clip, root)
    assert status == 200, body
    assert _size(body["data_url"]) == ("JPEG", (160, 90))
    real_run = subprocess.run
    calls = []
    with mock.patch.object(subprocess, "run", side_effect=lambda *a, **k: calls.append(a) or real_run(*a, **k)):
        again_status, again = _thumb(api, clip, root)
    assert again_status == 200 and again["data_url"] == body["data_url"]
    assert calls == []  # served from the disk cache: no ffprobe, no ffmpeg


def test_a_sound_answers_a_waveform_only_from_stored_peaks(env):
    api, root, _clip, song = env
    status, body = _thumb(api, song, root)
    assert status == 404 and body["error"] == "thumbnail unavailable"
    peaks = asyncio.run(api.media_peaks(api.MediaPeaksRequest(path=str(song), approved_roots=[str(root)], buckets=200)))
    assert peaks.get("peaks"), peaks
    status, body = _thumb(api, song, root)
    assert status == 200, body
    assert _size(body["data_url"]) == ("JPEG", (160, 100))
