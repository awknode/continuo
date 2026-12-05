"""Scratch and every project are separate places - against a REAL root.

The image store is profile-wide and records no owner, so before this the
catalog of any scope listed every context, and every scope shared one working
context.  These tests open a real composition root on a temporary profile and
check what each scope can SEE, not only whether a call succeeds: the earlier
scope tests passed while every project read scratch's images.
"""
from __future__ import annotations

import secrets
import tempfile
from pathlib import Path

import pytest

from tests.backend.test_image_film_composition_root import _load_root


def _op() -> str:
    return "imgop_" + secrets.token_hex(16)


@pytest.fixture()
def world():
    _generation, studio, composition = _load_root()
    with tempfile.TemporaryDirectory() as temporary:
        base = Path(temporary)
        home = base / "hermes-home"
        composition._active_hermes_home = lambda: home
        root = composition.ImageFilmCompositionRoot.open()
        try:
            store = studio.ProjectStore(boundary=studio.PathBoundary(hermes_home=home))
            ids = []
            for name in ("a", "b"):
                directory = base / f"project-{name}"
                directory.mkdir()
                store.create_project(directory, name)
                project_id = store.read_project(directory)["project_id"]
                root.open_project(directory, expected_project_id=project_id)
                ids.append(project_id)
            yield {
                "composition": composition,
                "root": root,
                "home": home,
                "scratch": root.scratch_operations().image_states(),
                "a": root.read_cached_project_operations(ids[0]).image_states(),
                "b": root.read_cached_project_operations(ids[1]).image_states(),
            }
        finally:
            root.close()


def _ids(states) -> set[str]:
    return {context["context_id"] for context in states.enumerate_contexts()}


def test_each_scope_gets_its_own_working_context(world) -> None:
    scratch = world["scratch"].ensure_working_context(_op())["context_id"]
    a = world["a"].ensure_working_context(_op())["context_id"]
    b = world["b"].ensure_working_context(_op())["context_id"]
    assert len({scratch, a, b}) == 3, "scopes must not share one working context"
    # and each one reuses its own on the next run
    assert world["a"].ensure_working_context(_op())["context_id"] == a
    assert world["scratch"].ensure_working_context(_op())["context_id"] == scratch


def test_a_catalog_lists_only_its_own_contexts(world) -> None:
    scratch = world["scratch"].ensure_working_context(_op())["context_id"]
    a = world["a"].ensure_working_context(_op())["context_id"]
    b = world["b"].ensure_working_context(_op())["context_id"]
    assert _ids(world["scratch"]) == {scratch}
    assert _ids(world["a"]) == {a}
    assert _ids(world["b"]) == {b}


def test_a_scope_cannot_build_on_or_keep_someone_elses_work(world) -> None:
    other = world["b"].ensure_working_context(_op())
    with pytest.raises(Exception):
        world["a"].load_current_owner(other["context_id"], other["work_id"], "draft", None)
    with pytest.raises(Exception):
        world["scratch"].keep_draft_as_revision(other["context_id"], other["work_id"], "stolen", _op())
    with pytest.raises(Exception):
        world["a"].require_owned(other["context_id"])
    world["b"].require_owned(other["context_id"])  # its owner may


def test_the_owner_index_survives_a_new_root(world) -> None:
    a = world["a"].ensure_working_context(_op())["context_id"]
    scratch = world["scratch"].ensure_working_context(_op())["context_id"]
    world["root"].close()
    root = world["composition"].ImageFilmCompositionRoot.open()
    try:
        assert _ids(root.scratch_operations().image_states()) == {scratch}
        assert a not in _ids(root.scratch_operations().image_states())
    finally:
        root.close()


def test_contexts_from_before_owners_existed_go_to_scratch_only(world) -> None:
    """Everything made before this change was made in scratch (the only
    place generation worked).  It stays visible there - nothing is lost - and
    it does not leak into any project."""
    raw_store = world["root"]._image_store
    legacy = raw_store.ensure_working_context(_op())["context_id"]  # bypasses the owner index
    assert legacy in _ids(world["scratch"])
    assert legacy not in _ids(world["a"])
    assert legacy not in _ids(world["b"])
