"""Lane w39-p4-fix item 1: a keyframe's Crop / Pad (Fill / Fit) on the Video page is baked in the renderer from the
picture's pixels. Since the desktop bridge is gone the renderer reads a picture itself only inside a folder the artist
granted Continuo (ctx.files.readDataUrl, 16 MiB at most); for any other picture in the project's approved folders it
asks the plugin's own POST /media/thumb with reframe=true, which then answers up to the reframe edge (2048 px,
MAX_REFRAME_EDGE in desktop/film-suite/src/shared/util/constants.js) and never scales a picture up; without the flag
the route keeps its 384 px thumbnail cap. The 384 px thumbnail cap was the
reason a reframe from this route would have been a 384 px still.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def root(api, tmp_path, monkeypatch):
    from PIL import Image

    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    folder = tmp_path / "Stills"
    folder.mkdir()
    Image.new("RGB", (4000, 3000), (58, 127, 192)).save(folder / "wide.png")
    Image.new("RGB", (800, 600), (192, 80, 58)).save(folder / "small.png")
    return folder


def _thumb(api, path, root, size, reframe=True):
    out = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=str(path), approved_roots=[str(root)], size=size, format="data_url", reframe=reframe)))
    return getattr(out, "status_code", 200), json.loads(out.body)


def _size(data_url):
    from PIL import Image

    assert data_url.startswith("data:image/jpeg;base64,")
    with Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1]))) as picture:
        return picture.format, picture.size


def test_a_picture_answers_up_to_the_reframe_edge(api, root):
    status, body = _thumb(api, root / "wide.png", root, 2048)
    assert status == 200, body
    assert _size(body["data_url"]) == ("JPEG", (2048, 1536))


def test_the_reframe_edge_is_the_ceiling(api, root):
    status, body = _thumb(api, root / "wide.png", root, 8192)
    assert status == 200, body
    assert _size(body["data_url"]) == ("JPEG", (2048, 1536))


def test_a_small_picture_is_never_scaled_up(api, root):
    status, body = _thumb(api, root / "small.png", root, 2048)
    assert status == 200, body
    assert _size(body["data_url"]) == ("JPEG", (800, 600))


def test_thumbnail_sizes_are_unchanged(api, root):
    for size, want in ((256, (256, 192)), (384, (384, 288)), (2048, (384, 288))):
        status, body = _thumb(api, root / "wide.png", root, size, reframe=False)
        assert status == 200, body
        assert _size(body["data_url"]) == ("JPEG", want)


def test_a_picture_outside_the_approved_folders_is_still_refused(api, root, tmp_path):
    from PIL import Image

    other = tmp_path / "Elsewhere"
    other.mkdir()
    Image.new("RGB", (640, 480)).save(other / "x.png")
    status, _body = _thumb(api, other / "x.png", root, 2048)
    assert status in (403, 404)


def test_a_large_still_is_not_held_in_the_thumbnail_memory_cache(api, root):
    api.MEDIA_THUMB_CACHE.clear()
    _thumb(api, root / "wide.png", root, 2048)
    assert not any(key[3] > api.MEDIA_THUMB_MAX_SIZE for key in api.MEDIA_THUMB_CACHE)
    _thumb(api, root / "wide.png", root, 256, reframe=False)
    assert any(key[3] == 256 for key in api.MEDIA_THUMB_CACHE)
