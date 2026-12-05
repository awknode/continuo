"""Lane p5-prj item 1: the one server-side resolver of approved folders (studio_core/approved_roots.py).

A request may narrow the server's list, never widen it; Hermes naming a foreign folder is refused with
folder_not_approved; the Loose-work list is created once from the artist's first request and never by Hermes.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

from tests.backend.helpers import repository_root


def _module():
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "studio_core" / "approved_roots.py"
    spec = importlib.util.spec_from_file_location("p5_prj_approved_roots_under_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def mod():
    return _module()


@pytest.fixture()
def tree(tmp_path):
    for name in ("approved/sub", "other", "private", "cache"):
        (tmp_path / name).mkdir(parents=True)
    return tmp_path


def _resolve(mod, tree, requested, *, caller="artist", project=None, projects=(), loose=None):
    loose = loose or mod.LooseWorkFolders(tree / "state" / mod.LOOSE_FILE_NAME)
    return mod.effective_roots(
        requested, project, caller,
        project_roots=lambda ref: list(project or ()),
        known_project_roots=lambda: list(projects),
        loose=loose, owned_roots=[str(tree / "cache")],
    )


def test_request_may_narrow_but_never_widen_a_project_list(mod, tree):
    approved = str(tree / "approved")
    kept, dropped = _resolve(mod, tree, [str(tree / "approved" / "sub"), str(tree / "private")], project=[approved])
    assert kept == [str(tree / "approved" / "sub")]
    assert dropped == [str(tree / "private")]


def test_hermes_naming_a_foreign_folder_is_refused_with_its_reason(mod, tree):
    with pytest.raises(mod.FolderNotApproved) as caught:
        _resolve(mod, tree, [str(tree / "private")], caller="hermes", project=[str(tree / "approved")])
    assert caught.value.reason_code == "folder_not_approved"
    assert str(caught.value) == "Folder not approved."


def test_hermes_cannot_seed_or_extend_the_loose_work_list(mod, tree):
    loose = mod.LooseWorkFolders(tree / "state" / mod.LOOSE_FILE_NAME)
    with pytest.raises(mod.FolderNotApproved):
        _resolve(mod, tree, [str(tree / "private")], caller="hermes", loose=loose)
    assert loose.exists() is False
    loose.write([str(tree / "approved")], expected_revision=0)
    with pytest.raises(mod.FolderNotApproved):
        _resolve(mod, tree, [str(tree / "approved"), str(tree / "private")], caller="hermes", loose=loose)
    assert loose.read()["approved_roots"] == [str(tree / "approved")]


def test_artist_first_request_seeds_loose_work_once_then_only_narrows(mod, tree, caplog):
    loose = mod.LooseWorkFolders(tree / "state" / mod.LOOSE_FILE_NAME)
    with caplog.at_level("INFO", logger="film_suite.approved_roots"):
        kept, dropped = _resolve(mod, tree, [str(tree / "approved")], loose=loose)
    assert kept == [str(tree / "approved")] and dropped == []
    assert json.loads(loose.path.read_text(encoding="utf-8"))["approved_roots"] == [str(tree / "approved")]
    assert any("Loose-work approved folders created" in r.getMessage() for r in caplog.records)
    kept, dropped = _resolve(mod, tree, [str(tree / "approved"), str(tree / "other")], loose=loose)
    assert kept == [str(tree / "approved")] and dropped == [str(tree / "other")]
    assert loose.read()["approved_roots"] == [str(tree / "approved")]


def test_folders_of_known_projects_do_not_seed_loose_work(mod, tree):
    # p5b-prj: without project_ref only the Loose-work list counts, so a project's folder is dropped here.
    loose = mod.LooseWorkFolders(tree / "state" / mod.LOOSE_FILE_NAME)
    kept, dropped = _resolve(mod, tree, [str(tree / "approved")], projects=[str(tree / "approved")], loose=loose)
    assert kept == [] and dropped == [str(tree / "approved")]
    assert loose.read()["approved_roots"] == []


def test_backend_owned_cache_stays_allowed(mod, tree):
    kept, dropped = _resolve(mod, tree, [str(tree / "cache")], caller="hermes", project=[str(tree / "approved")])
    assert kept == [str(tree / "cache")] and dropped == []


def test_unc_and_non_text_roots_are_dropped(mod, tree):
    kept, dropped = _resolve(mod, tree, ["\\\\server\\share", 7], project=[str(tree / "approved")])
    assert kept == [] and len(dropped) == 2


def test_path_under_a_dropped_root_is_refused_for_the_artist(mod, tree):
    kept, dropped = _resolve(mod, tree, [str(tree / "private")], project=[str(tree / "approved")])
    assert mod.path_refused(str(tree / "private" / "a.mp4"), kept, dropped) is True
    assert mod.path_refused(str(tree / "approved" / "a.mp4"), [str(tree / "approved")], dropped) is False


def test_unreadable_loose_list_approves_nothing(mod, tree):
    loose = mod.LooseWorkFolders(tree / "state" / mod.LOOSE_FILE_NAME)
    loose.path.parent.mkdir(parents=True)
    loose.path.write_text("{not json", encoding="utf-8")
    kept, dropped = _resolve(mod, tree, [str(tree / "approved")], loose=loose)
    assert kept == [] and dropped == [str(tree / "approved")]


def test_loose_write_is_compare_and_set(mod, tree):
    loose = mod.LooseWorkFolders(tree / "state" / mod.LOOSE_FILE_NAME)
    assert loose.write([str(tree / "approved")], expected_revision=0)["revision"] == 1
    with pytest.raises(mod.LooseConflict):
        loose.write([], expected_revision=0)
