"""Lane w8-agent item 1: the short timeline read (detail "summary") and its budget.

* /projects/timeline/read takes detail "full" | "summary" (default full, byte-identical to the
  answer before this lane: a pinned sha256 of the agent tool's answer on the fixture).
* summary answers per timeline id, name, rate, length and the music lane's track id + markers
  count, per track its items as rows [id, kind, label, start, end, ref, flags?] in integer
  frames, and the revision; no resolved paths, no full refs, no media facts.
* On a real timeline document (path-stripped fixture) the summary is at most 1/5 of the full
  answer, and every item id with its frames is in it (all an apply op needs to address it).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

FIXTURE = repository_root() / "tests" / "backend" / "fixtures" / "timeline_agent" / "summary-real.json"
SAMPLE_CUT = repository_root() / "checks" / "fixtures" / "timeline" / "sample-cut.json"
STAMP = "2026-10-20T14:51:30Z"
# sha256 of the continuo_timeline_read answer (no detail) for FIXTURE written as revision 1 at
# STAMP, measured on the base code (69557664) before this lane. detail "full" must stay this.
FULL_SHA256 = "44a524fe572a598f0ebd63b493799c1e28bebef8375aa62ef8a0dfa617d71bf8"


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path):
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Summary")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for patch in patches:
        patch.start()

    def raw(name, **args):
        return asyncio.run(handlers[name](args))

    def put(state, revision=1, label="Own footage proof", by="hermes"):
        """The document as the store keeps it, at a fixed stamp (so the full answer is stable)."""
        document = store.project_store._timeline_document()
        envelope = document.build(ref["project_id"], revision, STAMP, state, label=label, by=by)
        state_dir = directory / "state"
        state_dir.mkdir(exist_ok=True)
        (state_dir / "timeline.json").write_bytes(document.payload(envelope))

    yield SimpleNamespace(api=api, ref=ref, raw=raw, put=put, call=lambda name, **a: json.loads(raw(name, **a)))
    for patch in patches:
        patch.stop()


def fixture_state(path=FIXTURE):
    return json.loads(path.read_text(encoding="utf-8"))["state"]


def frames_of(state):
    """Every item of every track: id -> (start, end) in record frames, as the full document says."""
    out = {}
    for timeline in state["timelines"]:
        for track in timeline["tracks"]:
            at = 0
            for item in track.get("items") or ():
                start = item.get("record_start_frame", at) if (track["kind"] == "audio" or track.get("role") == "overlay") else at
                at = start + item["duration_frames"]
                out[item["id"]] = (track["id"], start, at, item["type"])
    return out


def test_fixture_is_a_real_document_without_paths():
    text = FIXTURE.read_text(encoding="utf-8")
    assert ":\\\\" not in text and "/Users/" not in text and "\\\\Users" not in text
    state = fixture_state()
    assert len(frames_of(state)) >= 6


def test_full_is_the_default_and_unchanged(env):
    env.put(fixture_state())
    default = env.raw("continuo_timeline_read", project_ref=env.ref)
    assert hashlib.sha256(default.encode("utf-8")).hexdigest() == FULL_SHA256
    full = env.raw("continuo_timeline_read", project_ref=env.ref, detail="full")
    assert full == default


def test_summary_shape_and_budget_on_the_real_document(env):
    state = fixture_state()
    env.put(state)
    full = env.raw("continuo_timeline_read", project_ref=env.ref)
    short = env.raw("continuo_timeline_read", project_ref=env.ref, detail="summary")
    answer = json.loads(short)
    assert answer["ok"] is True, answer
    data = answer["data"]
    assert data["detail"] == "summary" and data["revision"] == 1 and data["exists"] is True
    assert "state" not in data and "sources" not in data
    full_bytes, short_bytes = len(full.encode("utf-8")), len(short.encode("utf-8"))
    print(f"w8-agent summary budget: full {full_bytes} B, summary {short_bytes} B ({short_bytes / full_bytes:.3f})")
    assert short_bytes * 5 <= full_bytes, (full_bytes, short_bytes)
    # No paths, no full refs, no media facts.
    for needle in ("media_info", "source_rate", "anchors", "C:", "\\\\", "file:"):
        assert needle not in short, needle
    for timeline in state["timelines"]:
        for track in timeline["tracks"]:
            for item in track.get("items") or ():
                if item["type"] == "clip":
                    assert item["source"]["ref"] not in short
    timeline = data["timelines"][0]
    assert set(timeline) == {"id", "name", "rate", "length", "music", "tracks"}
    assert timeline["id"] == "tl_1" and timeline["rate"] == {"num": 24, "den": 1}
    assert timeline["music"] == {"track": "M1", "markers": 0}
    assert timeline["length"] == max(end for _t, _s, end, _k in frames_of(state).values())


@pytest.mark.parametrize("path", [FIXTURE, SAMPLE_CUT], ids=["real", "booth"])
def test_every_item_id_and_its_frames_are_in_the_summary(env, path):
    state = fixture_state(path)
    env.put(state)
    data = env.call("continuo_timeline_read", project_ref=env.ref, detail="summary")["data"]
    rows = {}
    for timeline in data["timelines"]:
        for track in timeline["tracks"]:
            for row in track["items"]:
                assert all(type(v) is int for v in row[3:5]), row
                rows[row[0]] = (track["id"], row[3], row[4], "gap" if row[1] == "gap" else "clip")
    assert rows == {i: v for i, v in frames_of(state).items()}
    # A short ref id names one source of the document.
    shorts = {}
    for timeline in state["timelines"]:
        for track in timeline["tracks"]:
            for item in track.get("items") or ():
                if item["type"] == "clip":
                    shorts.setdefault(item["source"]["ref"], set())
    seen = {}
    for timeline in data["timelines"]:
        for track in timeline["tracks"]:
            for row in track["items"]:
                if row[1] != "gap":
                    seen.setdefault(row[5], set()).add(row[0])
    assert len(seen) == len(shorts)


def test_summary_flags_speed_and_curve(env):
    state = fixture_state(SAMPLE_CUT)
    clip = state["timelines"][0]["tracks"][0]["items"][0]
    env.put(state)
    rev = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1,
                   ops=[{"op": "set_retime", "clip": clip["id"], "percent": 50}])
    assert rev["ok"], rev
    data = env.call("continuo_timeline_read", project_ref=env.ref, detail="summary")["data"]
    first = data["timelines"][0]["tracks"][0]["items"][0]
    assert first[0] == clip["id"] and first[6] == "s"
    second = data["timelines"][0]["tracks"][0]["items"][1]
    assert len(second) == 6, "flags only when set"


def test_summary_of_a_project_without_a_timeline(env):
    data = env.call("continuo_timeline_read", project_ref=env.ref, detail="summary")["data"]
    assert data == {"detail": "summary", "exists": False, "revision": 0, "active": None, "timelines": []}


def test_detail_is_checked(env):
    out = env.call("continuo_timeline_read", project_ref=env.ref, detail="tiny")
    assert out["ok"] is False
