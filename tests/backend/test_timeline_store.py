"""Timeline store: state/timeline.json beside shoot.json, expected_revision, kept revisions, 4 MiB."""
from __future__ import annotations

import copy
import importlib
import json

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
    created = store.create_project(directory, "Cut test")
    return store, directory, created["project"]["project_id"]


def schema(store):
    store._timeline_document()
    return importlib.import_module(store._TIMELINE_PACKAGE + ".schema")


def test_missing_timeline_reads_as_revision_zero(project):
    store, directory, pid = project
    assert store.read_timeline(directory, project_id=pid) == {
        "exists": False, "revision": 0, "updated_at": None, "label": "", "by": "artist", "state": None}
    assert store.timeline_revisions(directory, project_id=pid) == {"revision": 0, "revisions": []}


def test_write_creates_own_document_and_keeps_revisions(project):
    store, directory, pid = project
    shoot_before = (directory / "state" / "shoot.json").read_bytes()
    state = schema(store).default_state()
    first = store.write_timeline(directory, project_id=pid, expected_revision=0, state=state, label="New cut")
    assert (first["revision"], first["label"], first["by"]) == (1, "New cut", "artist")
    renamed = copy.deepcopy(state)
    renamed["timelines"][0]["name"] = "Cut A"
    second = store.write_timeline(directory, project_id=pid, expected_revision=1, state=renamed, label="Hermes: rename", by="hermes")
    assert second["revision"] == 2
    assert (directory / "state" / "shoot.json").read_bytes() == shoot_before, "the shoot state is untouched"
    names = sorted(p.name for p in (directory / "state").iterdir())
    assert names == ["shoot.json", "timeline.json", "timeline.json.r1", "timeline.json.r2"]
    envelope = json.loads((directory / "state" / "timeline.json").read_text(encoding="utf-8"))
    # Lane w8-agent item 3 (replaced behaviour): a revision also records what changed and why.
    assert set(envelope) == {"schema", "project_id", "revision", "updated_at", "label", "by", "state", "changes", "reason"}
    assert envelope["reason"] == "" and envelope["changes"] == {"created": [], "removed": [], "changed": [], "counts": {"created": 0, "removed": 0, "changed": 0}}
    assert envelope["schema"] == "studio.timeline/1" and envelope["project_id"] == pid
    assert (directory / "state" / "timeline.json").read_bytes() == (directory / "state" / "timeline.json.r2").read_bytes()
    listed = store.timeline_revisions(directory, project_id=pid)
    assert [(r["revision"], r["label"], r["by"]) for r in listed["revisions"]] == [(2, "Hermes: rename", "hermes"), (1, "New cut", "artist")]
    assert store.read_timeline_revision(directory, project_id=pid, revision=1)["state"] == state


def test_stale_expected_revision_is_a_conflict(project):
    store, directory, pid = project
    state = schema(store).default_state()
    store.write_timeline(directory, project_id=pid, expected_revision=0, state=state)
    with pytest.raises(Exception) as caught:
        store.write_timeline(directory, project_id=pid, expected_revision=0, state=state)
    assert caught.value.code == "timeline_conflict"
    assert store.read_timeline(directory, project_id=pid)["revision"] == 1


def test_invariants_are_checked_on_every_write(project):
    store, directory, pid = project
    state = schema(store).default_state()
    bad = copy.deepcopy(state)
    bad["timelines"][0]["tracks"][0]["items"].append({"id": "g1", "type": "gap", "duration_frames": 0})
    with pytest.raises(Exception) as caught:
        store.write_timeline(directory, project_id=pid, expected_revision=0, state=bad)
    assert caught.value.code == "invalid_timeline"
    assert not (directory / "state" / "timeline.json").exists()


def test_four_mib_cap(project):
    store, directory, pid = project
    state = schema(store).default_state()
    timeline = state["timelines"][0]
    timeline["markers"] = [{"id": f"m{i}", "frame": i, "duration_frames": 0, "name": "x" * 200, "note": "y" * 2000,
                            "kind": "note", "color": "", "shot_id": None, "by": "artist"} for i in range(1000)]
    for n in range(2, 4):
        extra = copy.deepcopy(timeline)
        extra["id"] = f"tl_{n}"
        extra["markers"] = [dict(m, id=f"m{n}_{i}") for i, m in enumerate(timeline["markers"])]
        state["timelines"].append(extra)
    with pytest.raises(Exception) as caught:
        store.write_timeline(directory, project_id=pid, expected_revision=0, state=state)
    assert caught.value.code == "timeline_too_large"


def test_tampered_file_is_refused_not_repaired(project):
    store, directory, pid = project
    store.write_timeline(directory, project_id=pid, expected_revision=0, state=schema(store).default_state())
    path = directory / "state" / "timeline.json"
    envelope = json.loads(path.read_text(encoding="utf-8"))
    envelope["state"]["active"] = "nope"
    path.write_text(json.dumps(envelope), encoding="utf-8")
    with pytest.raises(Exception) as caught:
        store.read_timeline(directory, project_id=pid)
    assert caught.value.code == "invalid_timeline"


def test_other_project_id_is_refused(project):
    store, directory, _pid = project
    with pytest.raises(Exception) as caught:
        store.read_timeline(directory, project_id="prj_" + "0" * 32)
    assert caught.value.code in {"project_scope_mismatch", "invalid_project"}


def test_shoot_state_reads_still_work_with_a_timeline_present(project):
    store, directory, pid = project
    store.write_timeline(directory, project_id=pid, expected_revision=0, state=schema(store).default_state())
    shoot = store.read_shoot_state(directory, project_id=pid)
    assert shoot["revision"] == 1
    # Changed by w27-rows item 1 (VID-154 rest): a save of the unchanged state keeps revision 1; an edit makes 2.
    assert store.write_shoot_state(directory, project_id=pid, expected_revision=1, state=shoot["state"])["revision"] == 1
    written = store.write_shoot_state(directory, project_id=pid, expected_revision=1, state={**shoot["state"], "prompt": "edit"})
    assert written["revision"] == 2
