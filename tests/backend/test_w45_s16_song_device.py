"""w45-s16 item 1 (AUD-065): with ComfyUI not running the song map uses the GPU; only a busy ComfyUI queue sends it to the CPU.

The ComfyUI address is faked twice: an engine that does not answer (connection refused) and one whose queue is busy.
"""
from __future__ import annotations

import importlib.util
import io
import json
import urllib.error

import pytest

from tests.backend.helpers import repository_root

SONG_MAP = repository_root() / "backend" / "film-suite" / "dashboard" / "music_core" / "song_map.py"


@pytest.fixture
def sm(monkeypatch):
    spec = importlib.util.spec_from_file_location("song_map_w45_s16", SONG_MAP)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.delenv("FILM_SUITE_SONG_DEVICE", raising=False)
    monkeypatch.setattr(module.local_data, "is_macos", lambda: False)
    monkeypatch.setattr(module._endpoint, "comfy_origin", lambda: "http://127.0.0.1:1")
    return module


class _Reply(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def _fake_engine(monkeypatch, sm, body):
    def open_(url, timeout=None):
        assert url.endswith("/queue")
        if body is None:
            raise urllib.error.URLError(ConnectionRefusedError(10061, "refused"))
        return _Reply(json.dumps(body).encode("utf-8"))
    monkeypatch.setattr(sm._endpoint._opener, "open", open_)


def test_comfyui_not_running_uses_the_gpu(sm, monkeypatch):
    _fake_engine(monkeypatch, sm, None)
    queue = sm.comfy_queue_state()
    assert queue == "unreachable"
    assert sm.choose_device(queue) == "cuda"


def test_busy_comfyui_queue_sends_it_to_the_cpu(sm, monkeypatch):
    _fake_engine(monkeypatch, sm, {"queue_running": [[0, "p"]], "queue_pending": []})
    queue = sm.comfy_queue_state()
    assert queue == "busy"
    assert sm.choose_device(queue) == "cpu"
    _fake_engine(monkeypatch, sm, {"queue_running": [], "queue_pending": [[1, "q"]]})
    assert sm.choose_device(sm.comfy_queue_state()) == "cpu"


def test_empty_queue_uses_the_gpu_and_mac_uses_metal(sm, monkeypatch):
    _fake_engine(monkeypatch, sm, {"queue_running": [], "queue_pending": []})
    assert sm.choose_device(sm.comfy_queue_state()) == "cuda"
    monkeypatch.setattr(sm.local_data, "is_macos", lambda: True)
    assert sm.choose_device("unreachable") == "mps"
    assert sm.choose_device("busy") == "cpu"
