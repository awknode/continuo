"""Lane p13-prjb finding 2 (cold review p13-prj Important 2): absolute-root projects and moved copies open offline.

Contract (p13-prjb-task.md, 1 + 2): a project whose manifest stores ABSOLUTE folders (the artist's Harbour Demo does,
including the project's own folder) plus an unplugged ``Z:/missing`` opens; a moved copy with an offline folder opens
too; while any folder is offline the open never rewrites project.json; every project file stays byte-identical.
Reference: DaVinci Resolve opens a project whose volume is missing and shows that media Offline; it relinks later.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api

MISSING = "Z:/missing"


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


@pytest.fixture()
def home(_api, tmp_path):
    hermes_home = tmp_path / "hermes-home"
    hermes_home.mkdir()
    (tmp_path / "la").mkdir()
    recent = _api.studio_core.RecentProjectStore(hermes_home=hermes_home)
    patches = [
        mock.patch.object(_api, "_recent_project_store_factory", return_value=recent),
        mock.patch.object(_api, "_project_store_factory", return_value=recent.project_store),
        mock.patch.object(_api, "_image_film_root", return_value=mock.Mock()),
        mock.patch.dict(os.environ, {"LOCALAPPDATA": str(tmp_path / "la")}),
    ]
    for patch in patches:
        patch.start()
    yield recent
    for patch in reversed(patches):
        patch.stop()


def _snapshot(folder: Path) -> dict[str, str]:
    return {str(p.relative_to(folder)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(folder.rglob("*")) if p.is_file()}


def _store_roots(folder: Path, roots: list[str]) -> None:
    for name in ("project.json",):
        path = folder / name
        value = json.loads(path.read_text(encoding="utf-8"))
        value["approved_roots"] = roots
        path.write_text(json.dumps(value, indent=2), encoding="utf-8")
    shoot = folder / "state" / "shoot.json"
    value = json.loads(shoot.read_text(encoding="utf-8"))
    value["state"]["approvedRoots"] = roots
    shoot.write_text(json.dumps(value, indent=2), encoding="utf-8")


def _made(recent, folder: Path) -> str:
    if os.path.exists("Z:/"):
        pytest.fail("this machine has a Z: drive; the fixture needs an unmounted letter")
    folder.mkdir(parents=True)
    created = recent.create_project(folder, "Harbour Demo")
    (folder / "sound").mkdir()
    return created["project"]["project_id"]


def _offline(opened) -> list[str]:
    return [f["path"] for f in opened.get("folders", []) if f.get("state") == "offline"]


def test_absolute_roots_with_the_projects_own_folder_and_an_unplugged_drive_open(_api, home, tmp_path):
    folder = tmp_path / "Videos" / "Continuo" / "Harbour Demo"
    pid = _made(home, folder)
    _store_roots(folder, [str(folder), str(folder / "sound"), MISSING])  # stored by a pre-p12 version
    before = _snapshot(folder)
    opened = asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    assert "project" in opened and opened["project"]["project_id"] == pid, opened
    assert _offline(opened) == [MISSING], opened.get("folders")
    assert _snapshot(folder) == before
    again = asyncio.run(_api.projects_open_recent(_api.ProjectOpenRecentRequest(project_id=pid)))
    assert "project" in again and _offline(again) == [MISSING], again
    assert _snapshot(folder) == before


def test_a_moved_copy_with_an_unplugged_drive_opens_and_rewrites_nothing(_api, home, tmp_path):
    old = tmp_path / "old" / "Harbour Demo"
    folder = tmp_path / "new" / "Harbour Demo"
    pid = _made(home, folder)
    stored = [str(old), str(old / "sound"), MISSING]  # the copy still names the place it was copied from
    _store_roots(folder, stored)
    before = _snapshot(folder)
    opened = asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    assert "project" in opened and opened["project"]["project_id"] == pid, opened
    assert MISSING in _offline(opened), opened.get("folders")
    assert _snapshot(folder) == before
    assert json.loads((folder / "project.json").read_text(encoding="utf-8"))["approved_roots"] == stored


def test_a_moved_copy_with_every_folder_reachable_still_rebases(_api, home, tmp_path):
    # the p12-med behaviour stays when nothing is offline: project.json names the new place.
    old = tmp_path / "old" / "Harbour Demo"
    folder = tmp_path / "new" / "Harbour Demo"
    pid = _made(home, folder)
    _store_roots(folder, [str(old), str(old / "sound")])
    opened = asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    assert "project" in opened and opened["project"]["project_id"] == pid, opened
    assert _offline(opened) == [], opened.get("folders")
    assert json.loads((folder / "project.json").read_text(encoding="utf-8"))["approved_roots"] == [".", "sound"]
