"""Lane p11-med item 1 (MED-053): a folder file has a path-free ref.

Clicking a folder picture in the Media column published its PATH as ``media.selected``; the bridge refused the
whole state and Hermes read "No Continuo page is connected". ``/media/list`` now gives every asset a ``ref`` =
``folder:`` + 32 hex of sha256(normcase(path) | size | mtime_ns) (no file read), and the bridge accepts that form
in ``media.selected`` and in ``media_select``; a path is still refused.
"""
from __future__ import annotations

import asyncio
import hashlib
import os
import re
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api

FOLDER_REF = re.compile(r"^folder:[0-9a-f]{32}$")


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _state(selected):
    return {
        "schema": "studio.suite-ui-state/1", "page": "image", "screen": "page", "project": None, "surface_visible": True, "script": None,
        "media": {"visible": True, "bin": "all", "types": ["image"], "query": "", "sort": "newest", "min_rating": 0, "count": 1, "total": 1, "selected": selected},
    }


def _list(api, root: Path, monkeypatch, tmp_path) -> dict:
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "_la"))
    return asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(root)])))


def test_state_with_a_folder_ref_is_accepted_and_a_path_still_refused(api):
    bridge = api.suite_bridge
    ref = "folder:" + "a1" * 16
    assert bridge.validate_state(_state(ref))["media"]["selected"] == ref
    for bad in ("C:/Users/artist/pictures/live107-kf0.png", "folder:" + "a" * 31, "folder:" + "A" * 32, "folder:../x", "file:" + "a" * 32):
        with pytest.raises(bridge.SuiteBridgeError):
            bridge.validate_state(_state(bad))


def test_media_select_accepts_a_folder_ref_and_refuses_a_path(api):
    bridge = api.suite_bridge
    ref = "folder:" + "0f" * 16
    assert bridge.validate_action("media_select", {"id": ref}) == {"id": ref}
    with pytest.raises(bridge.SuiteBridgeError) as refused:
        bridge.validate_action("media_select", {"id": "D:/demo-project/pictures/still 1.png"})
    assert "folder:" in str(refused.value)


def test_media_list_gives_each_asset_a_stable_ref_that_changes_with_the_file(api, monkeypatch, tmp_path):
    root = tmp_path / "pictures"
    root.mkdir()
    picture = root / "live107-kf0.png"
    picture.write_bytes(b"x" * 10)
    os.utime(picture, (1_700_000_000, 1_700_000_000))
    first = _list(api, root, monkeypatch, tmp_path)["assets"]
    second = _list(api, root, monkeypatch, tmp_path)["assets"]
    assert len(first) == 1 and FOLDER_REF.fullmatch(first[0]["ref"]), first
    assert first[0]["ref"] == second[0]["ref"]
    stat = picture.stat()
    want = hashlib.sha256(f"{os.path.normcase(str(picture))}|{stat.st_size}|{stat.st_mtime_ns}".encode("utf-8")).hexdigest()[:32]
    assert first[0]["ref"] == "folder:" + want
    assert str(tmp_path) not in first[0]["ref"]
    picture.write_bytes(b"y" * 11)
    os.utime(picture, (1_700_000_100, 1_700_000_100))
    third = _list(api, root, monkeypatch, tmp_path)["assets"]
    assert FOLDER_REF.fullmatch(third[0]["ref"]) and third[0]["ref"] != first[0]["ref"]
