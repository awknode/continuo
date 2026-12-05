"""w27-rows item 4 (P2 AUD-151): export packages are not loose project sounds.

Maintainer check on Install 132: after two Deliver / Hermes exports, Sample film 9's Audio Media column listed
dialogue.wav, effects.wav, mix.wav, music.wav twice (0:08 and 0:24) from output/<package>/audio/. Reference: Resolve
adds a render to the Media Pool as one clip (its output file), never the render's intermediate files. A Deliver
package (manifest.json schema studio.timeline-export/1) lists its film only; a sound folder of the project still lists.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture()
def api(monkeypatch, tmp_path):
    module = load_repository_plugin_api()
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "_la"))
    monkeypatch.setattr(module, "MEDIA_PROBE_CACHE", {})
    return module


def _package(root: Path, name: str) -> None:
    folder = root / "output" / name
    (folder / "audio").mkdir(parents=True)
    (folder / "manifest.json").write_text(json.dumps({"schema": "studio.timeline-export/1", "kind": "film"}, indent=2), encoding="utf-8")
    (folder / f"{name}.mp4").write_bytes(b"film")
    for stem in ("dialogue", "effects", "mix", "music"):
        (folder / "audio" / f"{stem}.wav").write_bytes(b"RIFF")
    (folder / "media").mkdir()
    (folder / "media" / "shot-01.png").write_bytes(b"png")


def test_two_export_packages_list_their_films_only(api, tmp_path):
    root = tmp_path / "Sample film 9"
    (root / "sound").mkdir(parents=True)
    (root / "sound" / "harbour-pad.mp3").write_bytes(b"ID3")
    _package(root, "Sample-film-film-20261108-081500")
    _package(root, "Sample-film-film-20261108-082400")
    # The project folder and its output folder (Deliver's destination, approved like any folder the artist picks):
    # the stems are then two levels below a root, inside the listing depth.
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(root), str(root / "output")])))
    names = sorted(a["name"] for a in listed["assets"])
    assert names == ["Sample-film-film-20261108-081500.mp4", "Sample-film-film-20261108-082400.mp4", "harbour-pad.mp3"], names


def test_a_folder_with_another_manifest_lists_as_before(api, tmp_path):
    root = tmp_path / "Footage"
    (root / "day1").mkdir(parents=True)
    (root / "day1" / "manifest.json").write_text('{"schema": "camera-card/1"}', encoding="utf-8")
    (root / "day1" / "take.wav").write_bytes(b"RIFF")
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(root)])))
    assert [a["name"] for a in listed["assets"]] == ["take.wav"]
