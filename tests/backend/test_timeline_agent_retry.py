"""Lane w8-agent item 4: a retried apply after a timeout does not edit twice.

* apply takes an optional request_id ([A-Za-z0-9_-]{8,64}). The store keeps the last 200
  (request_id, ops sha256, resulting revision, answer) per project in state/timeline.requests.json,
  durable across a restart.
* A repeat with the same request_id and the same ops answers the stored answer with replayed=true
  and writes nothing, even when its expected_revision is stale by now. The same id with other ops
  is refused with request_id_reused (document.ERRORS, with an agent hint). No request_id: today.
"""
from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path):
    home = tmp_path / "home"
    directory = tmp_path / "project"
    directory.mkdir()
    holder = SimpleNamespace(store=api.studio_core.RecentProjectStore(hermes_home=home))
    created = holder.store.create_project(directory, name="Retry")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", side_effect=lambda: holder.store),
               mock.patch.object(api, "_project_store_factory", side_effect=lambda: holder.store.project_store)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    def restart():
        """A fresh store object (the process restarted): nothing is remembered in memory."""
        holder.store = api.studio_core.RecentProjectStore(hermes_home=home)

    def files():
        return sorted(p.name for p in (directory / "state").iterdir())

    yield SimpleNamespace(api=api, ref=ref, call=call, restart=restart, files=files, directory=directory, holder=holder)
    for patch in patches:
        patch.stop()


def take(n, frames=40):
    return {"source": {"kind": "take", "ref": f"t{n}"}, "source_in_frame": 1, "duration_frames": frames,
            "media_info": {"frames": 361, "width": 1280, "height": 704, "has_audio": True}}


def seed(env):
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0,
                   ops=[{"op": "append", "clip": take(1)}, {"op": "append", "clip": take(2)}])
    assert out["ok"] and out["data"]["revision"] == 1
    return 1


def revision(env):
    return env.call("continuo_timeline_read", project_ref=env.ref, detail="summary")["data"]["revision"]


@pytest.mark.parametrize("restart", [False, True], ids=["same-process", "after-restart"])
def test_a_retry_after_a_lost_answer_replays_and_writes_nothing(env, restart):
    n = seed(env)
    ops = [{"op": "trim", "clip": "c1", "edge": "out", "delta": -6}]
    first = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n, ops=ops, request_id="agent-trim-0001")
    assert first["ok"], first
    assert first["data"]["revision"] == n + 1 and first["data"]["replayed"] is False
    # The answer was lost (timeout). The agent retries the same call: old expected_revision, same id.
    files = env.files()
    state_before = (env.directory / "state" / "timeline.json").read_bytes()
    if restart:
        env.restart()
    again = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n, ops=ops, request_id="agent-trim-0001")
    assert again["ok"], again
    assert again["data"]["replayed"] is True
    assert {k: v for k, v in again["data"].items() if k != "replayed"} == {k: v for k, v in first["data"].items() if k != "replayed"}
    assert revision(env) == n + 1
    assert env.files() == files, "no revision file was added"
    assert (env.directory / "state" / "timeline.json").read_bytes() == state_before
    trims = [c for c in env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]["timelines"][0]["tracks"][0]["items"] if c["id"] == "c1"]
    assert trims[0]["duration_frames"] == 34, "trimmed once, not twice"


def test_the_same_id_with_other_ops_is_refused(env):
    n = seed(env)
    first = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n,
                     ops=[{"op": "trim", "clip": "c1", "edge": "out", "delta": -6}], request_id="agent-trim-0002")
    assert first["ok"]
    other = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n + 1,
                     ops=[{"op": "trim", "clip": "c1", "edge": "out", "delta": -2}], request_id="agent-trim-0002")
    assert other["ok"] is False
    error = other["data"]["error"]
    assert error["code"] == "request_id_reused" and error["retryable"] is False and "request_id" in error["next"]
    assert revision(env) == n + 1


def test_without_a_request_id_a_stale_retry_conflicts_as_today(env):
    n = seed(env)
    ops = [{"op": "trim", "clip": "c1", "edge": "out", "delta": -6}]
    first = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n, ops=ops)
    assert first["ok"] and "replayed" not in first["data"] and "request_id" not in first["data"]
    again = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n, ops=ops)
    assert again["ok"] is False and again["data"]["error"]["code"] == "timeline_conflict"
    assert "timeline.requests.json" not in env.files()


def test_dry_runs_and_refusals_are_not_remembered(env):
    n = seed(env)
    ops = [{"op": "trim", "clip": "c1", "edge": "out", "delta": -6}]
    dry = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n, ops=ops, request_id="agent-dry-00001", dry_run=True)
    assert dry["ok"] and dry["data"]["dry_run"] is True
    bad = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n,
                   ops=[{"op": "trim", "clip": "nope", "edge": "out", "delta": -6}], request_id="agent-bad-00001")
    assert bad["ok"] is False
    real = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n, ops=ops, request_id="agent-dry-00001")
    assert real["ok"] and real["data"]["replayed"] is False and real["data"]["revision"] == n + 1
    fixed = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n + 1,
                     ops=[{"op": "trim", "clip": "c2", "edge": "out", "delta": -1}], request_id="agent-bad-00001")
    assert fixed["ok"] and fixed["data"]["replayed"] is False


@pytest.mark.parametrize("bad", ["short", "x" * 65, "has space1", "bad/slash1"])
def test_the_request_id_shape_is_checked(env, bad):
    seed(env)
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1,
                   ops=[{"op": "set_label", "clip": "c1", "label": "A"}], request_id=bad)
    assert out["ok"] is False


def test_the_ledger_keeps_the_last_200(env, api):
    n = seed(env)
    store = env.holder.store.project_store
    for i in range(203):
        out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n + i,
                       ops=[{"op": "set_label", "clip": "c1", "label": f"L{i}"}], request_id=f"agent-label-{i:04d}")
        assert out["ok"], out
    ledger = json.loads((env.directory / "state" / "timeline.requests.json").read_text(encoding="utf-8"))
    ids = [entry["request_id"] for entry in ledger["entries"]]
    assert len(ids) == 200 and ids[0] == "agent-label-0003" and ids[-1] == "agent-label-0202"
    # The oldest ones are forgotten: their id is new again (and stale, so it conflicts as today).
    gone = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n,
                    ops=[{"op": "set_label", "clip": "c1", "label": "L0"}], request_id="agent-label-0000")
    assert gone["ok"] is False and gone["data"]["error"]["code"] == "timeline_conflict"
    kept = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=n + 3,
                    ops=[{"op": "set_label", "clip": "c1", "label": "L3"}], request_id="agent-label-0003")
    assert kept["ok"] and kept["data"]["replayed"] is True and kept["data"]["revision"] == n + 4
    assert store is not None
