"""Lane p13-prj item 3 (PRJ-019, BCK-002 neighbour, PRJ-004): a project whose approved drive is unplugged opens.

Reference: DaVinci Resolve opens the project and shows media on a missing volume as Offline (relink later);
Premiere "Link Media" on demand. p12-medb data-safety rule: never re-base or drop an approval. The fixture
project's manifest names ``Z:/missing`` (a drive letter that is not mounted): the open answers the project, the
folder is reported offline (``folders`` with ``state``), and project.json keeps every byte.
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


def _project_naming_missing_drive(recent, folder: Path) -> tuple[str, bytes]:
    if os.path.exists("Z:/"):
        pytest.fail("this machine has a Z: drive; the fixture needs an unmounted letter")
    folder.mkdir(parents=True)
    created = recent.create_project(folder, "Harbour")
    (folder / "sound").mkdir()
    manifest_path = folder / "project.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["approved_roots"] = [".", "sound", MISSING]  # approved by hand while the drive was plugged in
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return created["project"]["project_id"], manifest_path.read_bytes()


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_open_folder_with_an_unplugged_drive_opens_and_marks_it_offline(_api, home, tmp_path):
    folder = tmp_path / "Videos" / "Continuo" / "Harbour"
    pid, before = _project_naming_missing_drive(home, folder)
    sha = _sha(folder / "project.json")
    opened = asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    assert "project" in opened and opened["project"]["project_id"] == pid, opened
    offline = [f for f in opened.get("folders", []) if f.get("state") == "offline"]
    assert [f["path"] for f in offline] == [MISSING], opened.get("folders")
    assert {f["state"] for f in opened["folders"] if f["path"] != MISSING} == {"online"}
    assert _sha(folder / "project.json") == sha and (folder / "project.json").read_bytes() == before


def test_open_recent_with_an_unplugged_drive_opens_and_rewrites_nothing(_api, home, tmp_path):
    folder = tmp_path / "Videos" / "Continuo" / "Harbour"
    pid, before = _project_naming_missing_drive(home, folder)
    asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    opened = asyncio.run(_api.projects_open_recent(_api.ProjectOpenRecentRequest(project_id=pid)))
    assert "project" in opened and opened["project"]["project_id"] == pid, opened
    assert [f["path"] for f in opened.get("folders", []) if f.get("state") == "offline"] == [MISSING]
    assert (folder / "project.json").read_bytes() == before
    # The approval is still there, verbatim, for when the drive comes back.
    assert MISSING in json.loads((folder / "project.json").read_text(encoding="utf-8"))["approved_roots"]


def test_project_state_names_the_offline_folder_for_hermes_and_media(_api, home, tmp_path):
    folder = tmp_path / "Videos" / "Continuo" / "Harbour"
    pid, before = _project_naming_missing_drive(home, folder)
    asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    state = asyncio.run(_api.projects_state(_api.ProjectStateReadRequest(project_ref=_api.ProjectReference(project_id=pid))))
    assert MISSING in state.get("approved_roots", []), state
    assert state.get("offline_roots") == [MISSING], state
    assert (folder / "project.json").read_bytes() == before
