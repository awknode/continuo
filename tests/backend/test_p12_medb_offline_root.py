"""Lane p12-medb (cold review of p12-med): an approved folder that is offline at open is never re-based.

Since p12-med, RecentProjectStore runs ``rebase_moved_project`` on EVERY open, and ``_infer_previous_directory``
reads the previous project folder from the stored absolute folders that no longer exist. A project that was NOT
moved, with an approved folder on an external drive that is unplugged at open (``E:/Footage``), must keep that
folder exactly as stored: Resolve relinks only what the user points at (Change Source Folder [RV-RL]); Project
charter decision 1 makes only folders INSIDE the project relative.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


@pytest.fixture()
def home(_api, tmp_path):
    api = _api
    hermes_home = tmp_path / "hermes-home"
    hermes_home.mkdir()
    (tmp_path / "la").mkdir()
    recent = api.studio_core.RecentProjectStore(hermes_home=hermes_home)
    patches = [
        mock.patch.object(api, "_recent_project_store_factory", return_value=recent),
        mock.patch.object(api, "_project_store_factory", return_value=recent.project_store),
        mock.patch.object(api, "_image_film_root", return_value=mock.Mock()),
        mock.patch.dict(os.environ, {"LOCALAPPDATA": str(tmp_path / "la")}),
    ]
    for patch in patches:
        patch.start()
    yield recent
    for patch in reversed(patches):
        patch.stop()


def _open(api, directory: Path) -> dict:
    return asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(directory))))


def _project(recent, folder: Path, external: Path, *, sound: bool) -> str:
    folder.mkdir(parents=True)
    external.mkdir(parents=True)
    created = recent.create_project(folder, "Harbour")
    roots = [str(folder)]
    if sound:
        (folder / "sound").mkdir()
        roots.append(str(folder / "sound"))
    roots.append(str(external))
    recent.project_store.write_metadata(
        folder, project_id=created["project"]["project_id"], expected_revision=created["project"]["revision"],
        name="Harbour", approved_roots=roots)
    return created["project"]["project_id"]


def _stored(folder: Path) -> list:
    return json.loads((folder / "project.json").read_text(encoding="utf-8"))["approved_roots"]


@pytest.mark.parametrize("sound", [False, True], ids=["project-only", "project-and-sound"])
def test_a_missing_external_folder_stays_as_stored(_api, home, tmp_path, sound):
    """(a) not moved; the external folder (``.../Footage``) is unplugged at open."""
    folder = tmp_path / "projects" / "Harbour"
    external = tmp_path / "external-drive" / "Footage"
    _project(home, folder, external, sound=sound)
    want = [".", "sound", str(external)] if sound else [".", str(external)]
    assert _stored(folder) == want
    shutil.rmtree(tmp_path / "external-drive")  # unplugged
    before = (folder / "project.json").read_bytes()
    _open(_api, folder)
    assert _stored(folder) == want, "an offline folder outside the project is never re-based or dropped"
    assert (folder / "project.json").read_bytes() == before, "a project that did not move is not rewritten"


def test_a_missing_external_sound_folder_is_not_mapped_onto_the_projects_sound(_api, home, tmp_path):
    """(b) the offline external folder is named ``sound`` and the project has its own ``sound/``."""
    folder = tmp_path / "projects" / "Harbour"
    external = tmp_path / "external-drive" / "Footage" / "sound"
    _project(home, folder, external, sound=True)
    want = [".", "sound", str(external)]
    assert _stored(folder) == want
    shutil.rmtree(tmp_path / "external-drive")
    before = (folder / "project.json").read_bytes()
    _open(_api, folder)
    assert _stored(folder) == want, "a missing E:/Footage/sound is not the project's own sound folder"
    assert (folder / "project.json").read_bytes() == before


def _move_to_another_machine(_api, tmp_path, folder: Path) -> tuple[Path, object]:
    moved = tmp_path / "new-place" / "Harbour"
    moved.parent.mkdir()
    shutil.copytree(folder, moved)
    shutil.rmtree(folder)
    home2 = tmp_path / "second-home"
    home2.mkdir()
    return moved, _api.studio_core.RecentProjectStore(hermes_home=home2)  # another machine: no Recent entry


def _absolute_manifest(folder: Path, roots: list[str]) -> None:
    """A pre-wave manifest: every folder absolute (written before p12-med)."""
    manifest = json.loads((folder / "project.json").read_text(encoding="utf-8"))
    manifest["approved_roots"] = roots
    (folder / "project.json").write_text(json.dumps(manifest), encoding="utf-8")


def test_a_moved_project_rebases_its_own_folders_and_keeps_an_external_one(_api, home, tmp_path):
    """(c) moved pre-wave project from another machine: its own folders re-base, the external folder stays."""
    folder = tmp_path / "old-place" / "Harbour"
    external = tmp_path / "external-drive" / "Footage"
    _project(home, folder, external, sound=True)
    _absolute_manifest(folder, [str(folder), str(folder / "sound"), str(external)])
    moved, recent2 = _move_to_another_machine(_api, tmp_path, folder)
    with mock.patch.object(_api, "_recent_project_store_factory", return_value=recent2),             mock.patch.object(_api, "_project_store_factory", return_value=recent2.project_store):
        opened = _open(_api, moved)
    assert "project" in opened, opened
    assert _stored(moved) == [".", "sound", str(external)]


def test_a_moved_project_with_an_offline_external_folder_never_loses_it(_api, home, tmp_path):
    """(c2) as (c) with the external drive unplugged: whatever the open answers, the external folder stays stored."""
    folder = tmp_path / "old-place" / "Harbour"
    external = tmp_path / "external-drive" / "Footage"
    _project(home, folder, external, sound=True)
    _absolute_manifest(folder, [str(folder), str(folder / "sound"), str(external)])
    shutil.rmtree(tmp_path / "external-drive")
    moved, recent2 = _move_to_another_machine(_api, tmp_path, folder)
    with mock.patch.object(_api, "_recent_project_store_factory", return_value=recent2),             mock.patch.object(_api, "_project_store_factory", return_value=recent2.project_store):
        _open(_api, moved)
    assert str(external) in _stored(moved), "an offline external folder is never dropped"
    assert all(os.path.normcase(str(tmp_path / "new-place")) not in os.path.normcase(r) or r in (".", "sound")
               for r in _stored(moved))


def test_a_lone_external_sound_folder_is_not_taken_for_the_projects_old_place(_api, home, tmp_path):
    """(b3) moved pre-wave project whose ONLY missing folders are its own: an unrelated offline ``.../sound`` next to
    them never decides where the project was."""
    folder = tmp_path / "old-place" / "Harbour"
    external = tmp_path / "external-drive" / "Footage" / "sound"
    _project(home, folder, external, sound=True)
    _absolute_manifest(folder, [str(folder), str(folder / "sound"), str(external)])
    shutil.rmtree(tmp_path / "external-drive")
    moved, recent2 = _move_to_another_machine(_api, tmp_path, folder)
    with mock.patch.object(_api, "_recent_project_store_factory", return_value=recent2),             mock.patch.object(_api, "_project_store_factory", return_value=recent2.project_store):
        _open(_api, moved)
    stored = _stored(moved)
    assert str(external) in stored, stored
    assert stored.count("sound") <= 1, stored


def test_a_missing_external_sound_folder_is_not_mapped_onto_an_unapproved_project_sound(_api, home, tmp_path):
    """(b2) as (b), but the project's own ``sound/`` is not an approved folder, so a re-base would not collide."""
    folder = tmp_path / "projects" / "Harbour"
    external = tmp_path / "external-drive" / "Footage" / "sound"
    _project(home, folder, external, sound=False)
    (folder / "sound").mkdir()
    want = [".", str(external)]
    assert _stored(folder) == want
    shutil.rmtree(tmp_path / "external-drive")
    before = (folder / "project.json").read_bytes()
    _open(_api, folder)
    assert _stored(folder) == want, "a missing E:/Footage/sound is never replaced by the project's sound folder"
    assert (folder / "project.json").read_bytes() == before


def test_a_missing_external_folder_is_never_replaced_by_the_project_folder(_api, home, tmp_path):
    """(a2) as (a), but the project folder itself is not approved: a re-base onto "." would widen silently."""
    folder = tmp_path / "projects" / "Harbour"
    external = tmp_path / "external-drive" / "Footage"
    _project(home, folder, external, sound=True)
    meta = home.project_store.read_project(folder)
    home.project_store.write_metadata(folder, project_id=meta["project_id"], expected_revision=meta["revision"],
                                      name="Harbour", approved_roots=[str(folder / "sound"), str(external)])
    want = ["sound", str(external)]
    assert _stored(folder) == want
    shutil.rmtree(tmp_path / "external-drive")
    before = (folder / "project.json").read_bytes()
    _open(_api, folder)
    assert _stored(folder) == want, "an offline external folder is never replaced by the project folder"
    assert (folder / "project.json").read_bytes() == before


def test_an_unmoved_pre_wave_project_keeps_two_offline_external_folders(_api, home, tmp_path):
    """(d) pre-wave manifest (all absolute) at its own place; ``E:/Footage`` and ``E:/Footage/sound`` are unplugged.
    They name each other, but the project folder itself is approved and present: the project did not move."""
    folder = tmp_path / "projects" / "Harbour"
    external = tmp_path / "external-drive" / "Footage"
    _project(home, folder, external, sound=True)
    (external / "sound").mkdir()
    roots = [str(folder), str(folder / "sound"), str(external), str(external / "sound")]
    _absolute_manifest(folder, roots)
    shutil.rmtree(tmp_path / "external-drive")
    _open(_api, folder)
    stored = _stored(folder)
    assert stored[2:] == [str(external), str(external / "sound")], stored
    assert stored[:2] in ([".", "sound"], roots[:2]), stored


def test_an_unreachable_network_folder_never_crashes_the_open(_api, home, tmp_path):
    """(e) ``os.path.realpath`` raises for an unreachable UNC share (WinError 53/1326); storing the roots must treat it
    as a folder outside the project, never answer an unhandled error."""
    folder = tmp_path / "projects" / "Harbour"
    folder.mkdir(parents=True)
    module = __import__(type(home.project_store).__module__, fromlist=["_root_to_disk"])
    unc = r"\offline-nas\footage"
    real = os.path.realpath

    def realpath(path, *args, **kwargs):
        if os.path.normcase(str(path)).startswith(os.path.normcase(unc)):
            raise OSError(53, "The network path was not found", str(path))
        return real(path, *args, **kwargs)

    with mock.patch.object(module.os.path, "realpath", realpath):
        assert module._root_to_disk(unc, folder) == unc
        assert module._root_to_disk(str(folder / "sound"), folder) == "sound"
