"""Lane w21-rel CUT-175 (review codex2-architecture finding 5, probe_storage.py): a timeline save has ONE commit
point, the publication of state/timeline.json. Before it a failure answers the error and nothing is saved; after
it the save answers committed (history_pending when the kept revision file or pruning failed), and the request
receipt is already durable, so a retry with the same request id returns the same result instead of a conflict.
Fault injection on the real ProjectStore publication primitives; the storage format stays (same files, same keys)."""
from __future__ import annotations

import asyncio
import importlib
import json
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def project(api, tmp_path):
    store = api.studio_core.ProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, "Commit test")
    return store, directory, created["project"]["project_id"]


def default_state(store):
    store._timeline_document()
    return importlib.import_module(store._TIMELINE_PACKAGE + ".schema").default_state()


def _fail_on(store, api, monkeypatch, name):
    """Make the publication of the file called `name` fail like a full disk (both create and replace)."""
    create, replace = store._atomic_create_file, store._atomic_replace_file

    def failing_create(*args, **kwargs):
        if Path(args[2]).name == name:
            raise api.studio_core.ProjectError("music_unavailable", "injected ENOSPC at " + name)
        return create(*args, **kwargs)

    def failing_replace(*args, **kwargs):
        if Path(args[1]).name == name:
            raise api.studio_core.ProjectError("music_unavailable", "injected ENOSPC at " + name)
        return replace(*args, **kwargs)

    monkeypatch.setattr(store, "_atomic_create_file", failing_create)
    monkeypatch.setattr(store, "_atomic_replace_file", failing_replace)


REQUEST = {"request_id": "w21_rel_request_01", "ops_sha256": "b" * 64, "answer": {"saved": True}}


def test_history_failure_after_the_commit_answers_committed_and_the_retry_replays(api, project, monkeypatch):
    store, directory, pid = project
    state = default_state(store)
    _fail_on(store, api, monkeypatch, "timeline.json.r1")
    written = store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, request=dict(REQUEST))
    monkeypatch.undo()
    assert written["revision"] == 1 and written["history_pending"] is True
    assert written["request"]["revision"] == 1 and written["request"]["answer"]["revision"] == 1
    read = store.read_timeline(directory, project_id=pid, request_id=REQUEST["request_id"])
    assert read["revision"] == 1 and read["request"] is not None and read["request"]["revision"] == 1
    # The same request again: the kept answer, nothing written twice, never timeline_conflict.
    again = store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, request=dict(REQUEST))
    assert again == {"request": read["request"]}
    assert store.read_timeline(directory, project_id=pid)["revision"] == 1


def test_the_next_save_rebuilds_the_missing_history_file(api, project, monkeypatch):
    store, directory, pid = project
    state = default_state(store)
    _fail_on(store, api, monkeypatch, "timeline.json.r1")
    store.write_timeline(directory, project_id=pid, expected_revision=0, state=state)
    monkeypatch.undo()
    assert not (directory / "state" / "timeline.json.r1").exists()
    second = store.write_timeline(directory, project_id=pid, expected_revision=1, state=state, label="next")
    assert second["revision"] == 2 and "history_pending" not in second
    rows = store.timeline_revisions(directory, project_id=pid)["revisions"]
    assert [r["revision"] for r in rows] == [2, 1]


def test_a_failure_before_the_commit_saves_nothing_and_the_retry_lands(api, project, monkeypatch):
    store, directory, pid = project
    state = default_state(store)
    _fail_on(store, api, monkeypatch, "timeline.json")
    with pytest.raises(api.studio_core.ProjectError) as failed:
        store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, request=dict(REQUEST))
    monkeypatch.undo()
    assert failed.value.code == "timeline_unavailable"
    read = store.read_timeline(directory, project_id=pid, request_id=REQUEST["request_id"])
    assert read["revision"] == 0 and read["request"] is None, "a receipt of a revision that never landed is not an answer"
    landed = store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, request=dict(REQUEST))
    assert landed["revision"] == 1 and landed["request"]["revision"] == 1


def test_a_stale_receipt_never_answers_for_another_save(api, project, monkeypatch):
    store, directory, pid = project
    state = default_state(store)
    _fail_on(store, api, monkeypatch, "timeline.json")
    with pytest.raises(api.studio_core.ProjectError):
        store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, request=dict(REQUEST))
    monkeypatch.undo()
    # Another save (no request id) lands revision 1; the failed request's receipt must not now claim it.
    store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, label="by hand")
    read = store.read_timeline(directory, project_id=pid, request_id=REQUEST["request_id"])
    assert read["revision"] == 1 and read["request"] is None
    kept = json.loads((directory / "state" / "timeline.requests.json").read_text(encoding="utf-8"))
    assert [e["request_id"] for e in kept["entries"]] == []
    assert set(kept) == {"schema", "project_id", "entries"}, "storage format unchanged"


def test_a_receipt_failure_before_the_commit_saves_nothing(api, project, monkeypatch):
    store, directory, pid = project
    state = default_state(store)
    _fail_on(store, api, monkeypatch, "timeline.requests.json")
    with pytest.raises(api.studio_core.ProjectError) as failed:
        store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, request=dict(REQUEST))
    monkeypatch.undo()
    assert failed.value.code == "timeline_unavailable"
    assert store.read_timeline(directory, project_id=pid)["revision"] == 0


def test_the_apply_route_answers_committed_with_history_pending(api, project, monkeypatch):
    store, directory, pid = project
    monkeypatch.setattr(api, "_project_store_factory", lambda: store)
    request = api.TimelineApplyRequest(project_ref={"project_id": pid, "directory": str(directory)}, expected_revision=0,
                                       ops=[{"op": "add_timeline", "name": "Cut B"}], request_id="w21_rel_route_01")
    original = store._atomic_create_file

    def failing(*args, **kwargs):
        if Path(args[2]).name.startswith("timeline.json.r"):
            raise api.studio_core.ProjectError("music_unavailable", "injected ENOSPC at history")
        return original(*args, **kwargs)

    monkeypatch.setattr(store, "_atomic_create_file", failing)
    first = asyncio.run(api.projects_timeline_apply(request))
    monkeypatch.setattr(store, "_atomic_create_file", original)
    assert first.get("revision") == 1 and first.get("replayed") is False and first.get("history_pending") is True, first
    retry = asyncio.run(api.projects_timeline_apply(request))
    assert retry.get("revision") == 1 and retry.get("replayed") is True, retry
