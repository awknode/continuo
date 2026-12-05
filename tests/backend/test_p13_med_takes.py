"""Lane p13-med items 1+2 (MED-017 neighbour, VID-100): a take that lives as a file in a copied project is a take.

A project copied to another place (or opened in another home) has no ledger row for its takes; the Media column lists
the take's file as a folder file. ``/media/list`` names the take (``take_id``) when the file's own recipe sidecar
(``<stem>.flux3.json``, written next to the published take) names a ``studio:`` job id, the same evidence the
backend's project take resolution reads (feed_1.py ``_recipe_take``). Keep on that tile then writes the take's own
Media mark, exactly like Keep in the Take tab.
"""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api

TAKE = "studio:" + "c3" * 16


@pytest.fixture(scope="module")
def _module():
    return load_repository_plugin_api()


@pytest.fixture()
def api(_module, monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "_localappdata"))
    monkeypatch.setattr(_module, "MEDIA_PROBE_CACHE", {})
    return _module


def _clip(folder: Path, stem: str, job_id: str | None = None, recipe: dict | None = None) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    clip = folder / (stem + ".mp4")
    clip.write_bytes(b"\x00\x00\x00\x18ftypisom" + os.urandom(64))
    if recipe is not None or job_id is not None:
        (folder / (stem + ".flux3.json")).write_text(json.dumps(recipe if recipe is not None else {"schema": "studio.recipe/1", "job_id": job_id}), encoding="utf-8")
    return clip


def _assets(api, root: Path) -> dict[str, dict]:
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(root)])))
    return {asset["name"]: asset for asset in listed["assets"]}


def test_a_folder_clip_whose_recipe_names_a_take_is_listed_with_its_take_id(api, tmp_path):
    _clip(tmp_path / "output", "Harbour-Demo_video_free_2", TAKE)
    assets = _assets(api, tmp_path)
    assert assets["Harbour-Demo_video_free_2.mp4"]["take_id"] == TAKE


def test_a_folder_clip_without_a_recipe_has_no_take_id(api, tmp_path):
    _clip(tmp_path / "clips", "phone")
    assert "take_id" not in _assets(api, tmp_path)["phone.mp4"]


@pytest.mark.parametrize("recipe", [
    {"schema": "studio.recipe/1", "job_id": "imgjob_" + "a" * 32},   # a picture job is never a take
    {"schema": "studio.recipe/1", "job_id": "studio:../../etc"},      # not a take id
    {"schema": "studio.recipe/1"},                                     # no id
    ["studio:" + "c3" * 16],                                           # not a recipe document
])
def test_a_recipe_that_does_not_name_a_take_id_gives_none(api, tmp_path, recipe):
    _clip(tmp_path / "output", "odd", recipe=recipe)
    assert "take_id" not in _assets(api, tmp_path)["odd.mp4"]


def test_an_oversized_recipe_is_not_read(api, tmp_path):
    clip = _clip(tmp_path / "output", "big", TAKE)
    recipe = clip.with_name("big.flux3.json")
    recipe.write_text(json.dumps({"job_id": TAKE, "pad": "x" * (1 << 20)}), encoding="utf-8")
    assert "take_id" not in _assets(api, tmp_path)["big.mp4"]


def test_a_picture_never_carries_a_take_id(api, tmp_path):
    folder = tmp_path / "pictures"
    folder.mkdir()
    (folder / "still.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (folder / "still.flux3.json").write_text(json.dumps({"job_id": TAKE}), encoding="utf-8")
    assert "take_id" not in _assets(api, tmp_path)["still.png"]
