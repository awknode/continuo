"""Lane w20-plan2, architecture review finding 3 (backend half): list changes on a shot are semantic ops.

pictures_ops / elements_ops name one item each and apply to the list as it is when the write lands, so the page can send
them again after plan_conflict without dropping a picture another writer added meanwhile (the old whole-list retry did:
final pictures [A, C] instead of [A, B, C]).
"""
from __future__ import annotations

import pytest

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

S1 = "sh-0000000a"
A, B, C = ("imgjob_" + ch * 32 for ch in "abc")


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _w(env, rev, change):  # noqa: F811
    return _d(env.call("continuo_shot_plan_write", project_ref=env.ref, expected_revision=rev, changes=[{"shot": S1, **change}]))


def test_an_op_retried_after_a_conflict_keeps_the_other_writers_picture(env):  # noqa: F811
    assert _w(env, 0, {"pictures": [{"item": A}]})["ok"]
    assert _w(env, 1, {"pictures_ops": [{"op": "add", "item": B}]})["ok"]  # another writer, meanwhile
    stale = _w(env, 1, {"pictures_ops": [{"op": "add", "item": C}]})
    assert stale["reason_code"] == "plan_conflict"
    retried = _w(env, stale["revision"], {"pictures_ops": [{"op": "add", "item": C}]})
    assert [p["item"] for p in retried["shots"][S1]["pictures"]] == [A, B, C]


def test_ops_add_remove_role_move_and_are_idempotent(env):  # noqa: F811
    out = _w(env, 0, {"pictures_ops": [{"op": "add", "item": A}, {"op": "add", "item": B, "role": "keyframe"}, {"op": "add", "item": A}]})
    assert [(p["item"], p["role"]) for p in out["shots"][S1]["pictures"]] == [(A, None), (B, "keyframe")]
    out = _w(env, 1, {"pictures_ops": [{"op": "move", "item": B, "at": 0}, {"op": "role", "item": A, "role": "previz"}, {"op": "remove", "item": C}]})
    assert [(p["item"], p["role"]) for p in out["shots"][S1]["pictures"]] == [(B, "keyframe"), (A, "previz")]
    out = _w(env, 2, {"pictures_ops": [{"op": "remove", "item": B}, {"op": "add", "item": C, "at": 0}]})
    assert [p["item"] for p in out["shots"][S1]["pictures"]] == [C, A]


@pytest.mark.parametrize("bad", [
    {"pictures_ops": []}, {"pictures_ops": [{"op": "swap", "item": A}]}, {"pictures_ops": [{"op": "add", "item": "nope"}]},
    {"pictures_ops": [{"op": "add", "item": A, "role": "hero"}]}, {"pictures_ops": [{"op": "move", "item": A, "at": -1}]},
    {"pictures": [], "pictures_ops": [{"op": "add", "item": A}]}, {"elements_ops": [{"op": "version", "key": "mara"}]},
])
def test_bad_ops_are_refused_and_store_nothing(env, bad):  # noqa: F811
    out = _w(env, 0, bad)
    assert out.get("ok") is False, out
    assert _d(env.call("continuo_shot_plan_read", project_ref=env.ref))["revision"] == 0


def test_element_ops_resolve_to_ids_and_keep_another_writers_element(env):  # noqa: F811
    els = _d(env.call("continuo_elements_write", project_ref=env.ref, expected_revision=0, changes=[{"key": "mara", "kind": "character"}, {"key": "lamp", "kind": "prop"}]))
    mara, lamp = (next(e for e in els["elements"] if e["key"] == k) for k in ("mara", "lamp"))
    assert _w(env, 0, {"elements_ops": [{"op": "add", "key": "mara"}]})["ok"]
    assert _w(env, 1, {"elements_ops": [{"op": "add", "id": lamp["id"]}]})["ok"]
    out = _w(env, 2, {"elements_ops": [{"op": "version", "key": "mara", "version": mara["versions"][0]["id"]}, {"op": "add", "key": "mara"}]})
    assert [(e["id"], e["version"]) for e in out["shots"][S1]["elements"]] == [(mara["id"], mara["versions"][0]["id"]), (lamp["id"], lamp["versions"][0]["id"])]
    out = _w(env, 3, {"elements_ops": [{"op": "remove", "key": "mara"}]})
    assert [e["id"] for e in out["shots"][S1]["elements"]] == [lamp["id"]]
    assert _w(env, 4, {"elements_ops": [{"op": "add", "key": "ghost"}]})["reason_code"] == "element_unknown"
