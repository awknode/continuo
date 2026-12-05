"""Lane w8-agent item 3: each revision records what changed and why.

* write_timeline stores `changes` (from summarize(): created / removed / changed ids and their
  counts) in the envelope, and an optional `reason` (text of at most 200 characters) that the
  apply and write routes take from the request.
* /projects/timeline/revisions lists per revision: revision, updated_at, label, by, reason and
  the change counts; read with revision=N also answers reason and changes.
* Envelopes written by the base code (no changes, no reason; fixture written by 69557664's
  document.build/payload) read back exactly as before, in the list and one by one.
"""
from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

BASE = repository_root() / "tests" / "backend" / "fixtures" / "timeline_agent" / "base-envelopes.json"
BASE_PID = "prj_" + "0" * 32


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path):
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Reasons")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    yield SimpleNamespace(api=api, ref=ref, call=call, directory=directory, store=store.project_store)
    for patch in patches:
        patch.stop()


def take(n, frames=40):
    return {"source": {"kind": "take", "ref": f"t{n}"}, "source_in_frame": 1, "duration_frames": frames,
            "media_info": {"frames": 361, "width": 1280, "height": 704, "has_audio": True}}


def test_apply_with_a_reason_lists_it_with_the_counts(env):
    first = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0,
                     ops=[{"op": "append", "clip": take(1)}, {"op": "append", "clip": take(2)}, {"op": "append", "clip": take(3)}],
                     reason="Rough order from the script")
    assert first["ok"], first
    second = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1,
                      ops=[{"op": "trim", "clip": "c1", "edge": "out", "delta": -4}, {"op": "delete", "clips": ["c3"]}],
                      reason="Tighter: the third take repeats the second")
    assert second["ok"], second
    write = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=2,
                     state=env.store.read_timeline(env.directory, project_id=env.ref["project_id"])["state"], label="Save as is")
    assert write["ok"], write
    listed = env.call("continuo_timeline_revisions", project_ref=env.ref)["data"]
    rows = {row["revision"]: row for row in listed["revisions"]}
    assert set(rows) == {1, 2, 3}
    assert rows[1]["reason"] == "Rough order from the script" and rows[1]["by"] == "hermes"
    assert rows[1]["changes"] == {"created": 3, "removed": 0, "changed": 0}
    assert rows[2]["reason"] == "Tighter: the third take repeats the second"
    assert rows[2]["changes"] == {"created": 0, "removed": 1, "changed": 1}
    assert rows[3]["reason"] == "" and rows[3]["changes"] == {"created": 0, "removed": 0, "changed": 0}
    assert set(rows[2]) == {"revision", "updated_at", "label", "by", "reason", "changes"}
    one = env.call("continuo_timeline_revisions", project_ref=env.ref, revision=2)["data"]
    assert one["reason"] == "Tighter: the third take repeats the second"
    assert one["changes"] == {"created": [], "removed": ["c3"], "changed": ["c1"], "counts": {"created": 0, "removed": 1, "changed": 1}}
    envelope = json.loads((env.directory / "state" / "timeline.json.r2").read_text(encoding="utf-8"))
    assert envelope["reason"] == "Tighter: the third take repeats the second" and envelope["changes"] == one["changes"]


def test_write_takes_a_reason_and_the_reason_is_bounded(env):
    state = env.store.read_timeline(env.directory, project_id=env.ref["project_id"])
    assert state["exists"] is False
    from_route = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0,
                          ops=[{"op": "append", "clip": take(1)}], reason="x" * 201)
    assert from_route["ok"] is False
    written = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=0,
                       state=_default(env), reason="y" * 200)
    assert written["ok"], written
    assert env.call("continuo_timeline_revisions", project_ref=env.ref)["data"]["revisions"][0]["reason"] == "y" * 200
    with pytest.raises(env.api.studio_core.ProjectError):
        env.store.write_timeline(env.directory, project_id=env.ref["project_id"], expected_revision=1, state=_default(env), reason="z" * 201)


def _default(env):
    import importlib
    env.api.studio_core.ProjectStore._timeline_document()
    return importlib.import_module(env.api.studio_core.ProjectStore._TIMELINE_PACKAGE + ".schema").default_state()


def test_a_base_written_envelope_reads_back_exactly_as_before(env):
    pid = env.ref["project_id"]
    base = json.loads(BASE.read_text(encoding="utf-8"))
    state_dir = env.directory / "state"
    state_dir.mkdir(exist_ok=True)
    r1, r2 = (base[k].replace(BASE_PID, pid).encode("utf-8") for k in ("r1", "r2"))
    (state_dir / "timeline.json.r1").write_bytes(r1)
    (state_dir / "timeline.json.r2").write_bytes(r2)
    (state_dir / "timeline.json").write_bytes(r2)
    old1, old2 = json.loads(r1), json.loads(r2)
    assert "changes" not in old2 and "reason" not in old2
    listed = env.call("continuo_timeline_revisions", project_ref=env.ref)["data"]
    assert listed == {"revision": 2, "revisions": [
        {"revision": 2, "updated_at": old2["updated_at"], "label": "Hermes: split", "by": "hermes"},
        {"revision": 1, "updated_at": old1["updated_at"], "label": "append", "by": "artist"}]}
    one = env.call("continuo_timeline_revisions", project_ref=env.ref, revision=1)["data"]
    assert one == {"exists": True, "revision": 1, "updated_at": old1["updated_at"], "label": "append", "by": "artist", "state": old1["state"]}
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    assert read == {"exists": True, "revision": 2, "updated_at": old2["updated_at"], "label": "Hermes: split", "by": "hermes", "state": old2["state"]}
    # The next write on top of a base document records its changes; the old files stay as they were.
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=2, ops=[{"op": "delete", "clips": ["c2"]}], reason="Drop the tail")
    assert out["ok"], out
    assert (state_dir / "timeline.json.r2").read_bytes() == r2
    rows = env.call("continuo_timeline_revisions", project_ref=env.ref)["data"]["revisions"]
    assert rows[0]["reason"] == "Drop the tail" and rows[0]["changes"]["removed"] == 1 and "reason" not in rows[1]


def test_a_malformed_changes_or_reason_is_refused_on_read(env):
    pid = env.ref["project_id"]
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=[{"op": "append", "clip": take(1)}])
    assert out["ok"]
    path = env.directory / "state" / "timeline.json"
    good = json.loads(path.read_text(encoding="utf-8"))
    for bad in ({"reason": 7}, {"reason": "r" * 201}, {"changes": {"created": "c1"}}, {"extra": 1}):
        path.write_text(json.dumps({**good, **bad}), encoding="utf-8")
        with pytest.raises(env.api.studio_core.ProjectError) as caught:
            env.store.read_timeline(env.directory, project_id=pid)
        assert caught.value.code == "invalid_timeline", bad
