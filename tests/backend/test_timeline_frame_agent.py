"""Hermes frames picture clips in Cut (lane w46-d, issue #4) through the agent tool alone.

* One continuo_timeline_apply puts a slow push-in (zoom 1000 -> 1080, smooth) on every still of the cut, as the
  tool text tells an agent to; the read gives it back on each still, the document becomes studio.timeline/1.1,
  and restoring the previous revision (the artist's Undo) gives the earlier document byte for byte.
* Fill on one clip changes that clip only; the refusal on V2 names what is missing (not_framable).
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
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Slideshow")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    yield SimpleNamespace(call=call, ref=ref, directory=directory)
    for patch in patches:
        patch.stop()


def still(n):
    return {"source": {"kind": "picture", "ref": f"imgjob_{n:032d}"}, "label": f"Still {n}", "duration_frames": 72,
            "media_info": {"frames": None, "width": 1080, "height": 1920, "has_audio": False}}


def take(n):
    return {"source": {"kind": "take", "ref": f"t{n}"}, "label": f"Take {n}", "duration_frames": 48,
            "media_info": {"frames": 361, "width": 1280, "height": 704, "has_audio": False}}


def _clips(state):
    timeline = state["timelines"][0]
    return {item["id"]: item for track in timeline["tracks"] for item in track.get("items") or ()}


def _stored_schema(env):
    """The schema of the stored envelope (state/timeline.json in the project folder)."""
    found = [p for p in env.directory.rglob("timeline.json") if p.parent.name == "state"]
    assert len(found) == 1, found
    return json.loads(found[0].read_text(encoding="utf-8"))["schema"]


def _read(env):
    data = env.call("continuo_timeline_read", project_ref=env.ref, detail="full")["data"]
    return data


def test_speed_curve_refusal_reaches_hermes_without_becoming_unavailable(env):
    built = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0,
                     ops=[{"op": "append", "clip": take(2)}])
    assert built["ok"], built
    cid = next(iter(_clips(_read(env)["state"])))
    result = env.call("continuo_timeline_apply", project_ref=env.ref,
                      expected_revision=built["data"]["revision"],
                      ops=[{"op": "set_speed_curve", "clip": cid,
                            "keys": [{"frame": 0, "percent": 100, "ease": "linear"},
                                     {"frame": 1000, "percent": 200, "ease": "linear"}]}])
    assert not result["ok"]
    assert result["data"]["error"]["code"] == "speed_curve", result


def test_hermes_puts_a_slow_push_in_on_every_still_and_undo_restores_it(env):
    built = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, label="Three stills and a take",
                     ops=[{"op": "append", "clip": still(1)}, {"op": "append", "clip": take(2)},
                          {"op": "append", "clip": still(3)}, {"op": "append", "clip": still(4)}])
    assert built["ok"], built
    before = _read(env)
    stills = [cid for cid, item in _clips(before["state"]).items()
              if item["source"]["kind"] == "picture"]
    assert len(stills) == 3
    push = [{"op": "set_frame", "clip": cid, "zoom": 1000, "move": {"zoom": 1080}} for cid in stills]
    applied = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=built["data"]["revision"],
                       label="Slow push-in on every still", ops=push)
    assert applied["ok"], applied
    after = _read(env)
    state = after["state"]
    assert _stored_schema(env) == "studio.timeline/1.1"
    clips = _clips(state)
    for cid in stills:
        assert clips[cid]["frame"] == {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth"}}
    assert all("frame" not in item for item in clips.values() if item["source"]["kind"] == "take")
    # The artist's Undo is a restore of the previous revision; the agent's write leaves it intact.
    undone = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=applied["data"]["revision"],
                      label="Undo", state=before["state"])
    assert undone["ok"], undone
    again = _read(env)
    restored = again["state"]
    original = before["state"]
    assert json.dumps(restored, sort_keys=True) == json.dumps(original, sort_keys=True)
    assert _stored_schema(env) == "studio.timeline/1"


def test_fill_one_clip_and_a_v2_refusal_names_what_is_missing(env):
    built = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0,
                     ops=[{"op": "append", "clip": still(1)}, {"op": "append", "clip": still(2)},
                          {"op": "overwrite", "clip": take(3), "at_frame": 10}])
    assert built["ok"], built
    first, second = built["data"]["created"][:2]
    over = built["data"]["created"][2]
    filled = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=built["data"]["revision"],
                      label="Fill the first still", ops=[{"op": "set_frame", "clip": first, "fit": "fill"}])
    assert filled["ok"], filled
    state = _read(env)
    clips = _clips(state["state"])
    assert clips[first]["frame"] == {"fit": "fill", "zoom": 1000, "x": 0, "y": 0}
    assert "frame" not in clips[second]
    refused = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=filled["data"]["revision"],
                       label="Fill the overlay", ops=[{"op": "set_frame", "clip": over, "fit": "fill"}])
    assert refused["ok"] is False
    error = refused["data"]["error"]
    assert error["code"] == "not_framable"
    assert "V1" in error["message"]
