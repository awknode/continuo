"""Agent parity of the artist's hand edits (P12, BUILD-SPEC fs-tl2 §1 R-parity and §9).

The page-live section TlEdit (checks/page-live/timeline-edit.cjs) drives the real Timeline UI
on short-film-like cut (checks/fixtures/timeline/sample-cut.json): drag a tail, roll a cut, Ctrl+drag
a slip, snap a tail to a downbeat, Q, M. Each gesture's op list and the document the twin
produced are pinned in checks/fixtures/timeline/artist-ops/*.json (the section fails when the UI
sends anything else). Here every pinned op list goes through the AGENT tool
continuo_timeline_apply (by: hermes) on the same fixture and must give the same document:
same verbs, same validation, same result for the artist and for Hermes. The artist's undo
(read the kept revision, write it back) is replayed through the agent tools too.

T2c gestures (razor, ripple delete, reorder, fit to beats, swap take, drop) start from the same
cut with Take 1 in a Shoot slot of two takes; their pins carry that start (`before_state`) and
the media facts the route's resolver adds to a take op (`resolve`). Here those facts come out of
the REAL resolver (routes/projects/timeline_1.py _timeline_enrich -> resolver.resolve_ref): the
Shoot ledger answers a ready take of this project with a file on disk, the probe answers the
pinned frames and rate.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

FIXTURES = repository_root() / "checks" / "fixtures" / "timeline"
GESTURES = sorted(p.stem for p in (FIXTURES / "artist-ops").glob("*.json"))


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path):
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="ProjectA")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    booth = json.loads((FIXTURES / "sample-cut.json").read_text(encoding="utf-8"))
    facts: dict = {}
    take_file = tmp_path / "take.mp4"
    take_file.write_bytes(b"\0")

    def get_job(ref):
        if ref not in facts:
            raise KeyError(ref)
        return SimpleNamespace(project_id=ref_id, state="ready", published_path=str(take_file), request={})

    def lookups(pid):
        found = original(pid)
        found["probe"] = lambda path: facts[current["ref"]]
        return found

    ref_id = ref["project_id"]
    current: dict = {"ref": None}
    original = api._timeline_lookups
    extra = [mock.patch.object(api, "_comfy_store", return_value=SimpleNamespace(get_job=lambda r: (current.__setitem__("ref", r), get_job(r))[1])),
             mock.patch.object(api, "_timeline_lookups", side_effect=lookups)]
    for patch in extra:
        patch.start()

    def seed(state, resolve=None):
        facts.clear()
        for take, fact in (resolve or {}).items():
            info = fact["media_info"]
            facts[take] = {"frames": info["frames"], "width": info["width"], "height": info["height"], "has_audio": info["has_audio"], "rate": fact["source_rate"]}
        seeded = call("continuo_timeline_write", project_ref=ref, expected_revision=0, state=state, label="booth", by="artist")
        assert seeded["ok"] and seeded["data"]["revision"] == 1, seeded
        return state

    yield SimpleNamespace(ref=ref, call=call, booth=booth, seed=seed)
    for patch in extra + patches:
        patch.stop()


def test_every_pinned_gesture_exists():
    # The section pins these six; a lost file would make the parity test below vacuous.
    assert set(GESTURES) >= {"trim-tail", "roll-cut", "slip-body", "trim-snap-downbeat", "q-trim", "marker",
                             "razor", "ripple-delete", "move-reorder", "fit-selection", "swap-take", "drop-insert",
                             # lane w3-cut (section TlCut): IN-OUT lift / extract, slide, paste
                             "cut-lift-range", "cut-extract-range", "cut-slide", "cut-paste",
                             # lane w46-d (section W16Cut item 5, issue #4): Fill one clip, then push in to 108 %
                             "frame-fill-push-in"}, GESTURES


@pytest.mark.parametrize("gesture", GESTURES)
def test_the_agent_tool_gives_the_document_the_artist_got(env, gesture):
    pinned = json.loads((FIXTURES / "artist-ops" / f"{gesture}.json").read_text(encoding="utf-8"))
    start = env.seed(pinned["before_state"] if pinned["before"] == "inline" else env.booth["state"], pinned.get("resolve"))
    dry = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=pinned["ops"], dry_run=True)
    assert dry["ok"] and dry["data"]["dry_run"] is True and dry["data"]["revision"] == 1
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=pinned["ops"])
    assert out["ok"], out
    assert out["data"]["revision"] == 2 and out["data"]["label"].startswith("Hermes: ") and "_" not in out["data"]["label"]  # w39-words: phrases, never op names
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    assert read["by"] == "hermes"
    assert canonical(read["state"]) == canonical(pinned["after"]), f"{gesture}: the agent's document differs from the artist's"
    # The artist's undo (Ctrl+Z) is the same two agent routes: read the kept revision, write it back.
    kept = env.call("continuo_timeline_revisions", project_ref=env.ref, revision=1)["data"]
    undone = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=2, state=kept["state"], label=f"Undo {gesture}", by="artist")
    assert undone["ok"] and undone["data"]["revision"] == 3
    assert canonical(env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]) == canonical(start)


def test_a_take_op_refuses_an_offline_take_like_the_route(env):
    # The artist's swap / drop of a take that is not this project's ready take writes nothing.
    env.seed(env.booth["state"])
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1,
                   ops=[{"op": "swap_take", "clip": "c_1", "ref": "studio:99999999-0000-4000-8000-000000000000"}])
    error = out.get("error") or out.get("data", {}).get("error")
    assert error and error["code"] == "source_offline", out
    assert env.call("continuo_timeline_read", project_ref=env.ref)["data"]["revision"] == 1


def test_a_stale_expected_revision_is_refused_like_the_artist_conflict(env):
    env.seed(env.booth["state"])
    pinned = json.loads((FIXTURES / "artist-ops" / "trim-tail.json").read_text(encoding="utf-8"))
    env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=pinned["ops"])
    refused = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=pinned["ops"])
    error = refused.get("error") or refused.get("data", {}).get("error")
    assert error and error["code"] == "timeline_conflict", refused
    assert env.call("continuo_timeline_read", project_ref=env.ref)["data"]["revision"] == 2, "a refused apply writes nothing"


def test_a_clamped_artist_delta_is_what_the_agent_stores_too(env):
    env.seed(env.booth["state"])
    # The UI sends the clamp (the twin's clampOp); the agent sending the raw request gets the same document.
    raw = [{"op": "trim", "clip": "c_1", "edge": "in", "delta": -10}]
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=raw)
    assert out["ok"] and out["data"]["results"][0]["applied"] == -3
    clamped = json.loads((FIXTURES / "sample-cut.json").read_text(encoding="utf-8"))["state"]
    clamped["timelines"][0]["tracks"][0]["items"][0]["source_in_frame"] = 0
    clamped["timelines"][0]["tracks"][0]["items"][0]["duration_frames"] = 27
    assert canonical(env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]) == canonical(clamped)
