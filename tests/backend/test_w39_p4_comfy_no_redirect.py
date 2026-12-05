"""Lane w39-p4-be (catalog review recommendation): no call to the ComfyUI address follows a redirect.

The probe in ``generation/comfy_endpoint.py`` already refused redirects (``_opener``); the submit / view / queue calls
in rife_comfy, music_gen/runner, voice/runner, the engines' ``/queue`` probes and the upload defaults used plain
``urllib.request.urlopen``, which follows one.  Each now opens through ``comfy_endpoint._opener``.  The behaviour is
proven against a throwaway loopback server on a free port (never 8188 / 8000) whose every path redirects to a second
path that counts its hits: a followed redirect would reach it.
"""
from __future__ import annotations

import ast
import http.server
import importlib.util
import json
import sys
import threading
import urllib.error
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "backend" / "film-suite" / "dashboard"
COMFY_FILES = ["timeline_export/rife_comfy.py", "music_gen/runner.py", "voice/runner.py", "inpaint_core/lama_engine.py",
               "music_core/beat_engine.py", "music_core/song_map.py", "scene_core/scene_engine.py",
               "generation/h3_continuation.py", "generation/h3_media.py", "generation/video_upscale.py"]


def test_no_comfy_module_opens_with_the_redirect_following_urlopen():
    found = []
    for rel in COMFY_FILES:
        tree = ast.parse((DASH / rel).read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Attribute) and node.attr == "urlopen" and ast.unparse(node.value) in {"urllib.request", "request"}:
                found.append(f"{rel}:{node.lineno}")
    assert found == []


class _Redirecting(http.server.BaseHTTPRequestHandler):
    hits: list[str] = []

    def _answer(self):
        if self.path.startswith("/landed"):
            type(self).hits.append(self.path)
            body = json.dumps({"queue_running": [[1]], "queue_pending": [], "prompt_id": "x"}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(302)
        self.send_header("Location", "/landed" + self.path)
        self.send_header("Content-Length", "0")
        self.end_headers()

    do_GET = do_POST = _answer

    def log_message(self, *args):
        pass


@pytest.fixture
def redirecting(monkeypatch):
    _Redirecting.hits = []
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Redirecting)
    port = server.server_address[1]
    assert port not in (8188, 8000) and not 47984 <= port <= 47990
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setenv("FILM_SUITE_COMFY_URL", f"http://127.0.0.1:{port}")
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.shutdown()
        server.server_close()


def _load(rel: str):
    name = "w39_p4_redirect_" + rel.replace("/", "_").removesuffix(".py")
    spec = importlib.util.spec_from_file_location(name, DASH / rel)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def test_the_fixture_server_really_redirects(redirecting):
    import urllib.request
    with urllib.request.urlopen(redirecting + "/queue", timeout=5) as response:  # the old behaviour, on purpose
        assert json.loads(response.read())["queue_running"]
    assert _Redirecting.hits == ["/landed/queue"]


@pytest.mark.parametrize("rel", ["inpaint_core/lama_engine.py", "music_core/beat_engine.py", "music_core/song_map.py",
                                 "scene_core/scene_engine.py"])
def test_queue_probe_does_not_follow_a_redirect(redirecting, rel):
    assert _load(rel).comfy_queue_state() == "unreachable"
    assert _Redirecting.hits == []


def test_rife_get_and_post_do_not_follow_a_redirect(redirecting):
    from tests.backend.fixtures.timeline_export import support
    module = support.submodule("rife_comfy")  # a package module (relative imports)
    with pytest.raises(urllib.error.HTTPError):
        module._get("/history/x", timeout=5)
    with pytest.raises(urllib.error.HTTPError):
        module._post("/prompt", {"prompt": {}}, timeout=5)
    assert _Redirecting.hits == []


@pytest.mark.parametrize("rel", ["music_gen/runner.py", "voice/runner.py"])
def test_music_and_voice_submit_and_view_do_not_follow_a_redirect(redirecting, rel):
    comfy = _load(rel).ComfyHTTP()
    with pytest.raises(urllib.error.HTTPError):
        comfy._json("POST", "/prompt", b"{}", {"Content-Type": "application/json"})
    with pytest.raises(urllib.error.HTTPError):
        comfy.view({"filename": "a.flac", "subfolder": "", "type": "output"})
    assert _Redirecting.hits == []


@pytest.mark.parametrize("rel,call", [
    ("generation/h3_media.py", lambda m: m.upload_temp(b"x", "a.png")),
    ("generation/h3_continuation.py", lambda m: m.upload_output(b"x", "a.png")),
])
def test_upload_defaults_do_not_follow_a_redirect(redirecting, rel, call):
    with pytest.raises(urllib.error.HTTPError):
        call(_load(rel))
    assert _Redirecting.hits == []
