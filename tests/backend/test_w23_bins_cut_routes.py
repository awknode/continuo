"""Lane w23-bins (CUT-180): cuts as items through Hermes' own tools (the routes the page uses).

continuo_timeline_read detail "cuts" answers Media's facts of every cut; continuo_timeline_apply nests a cut by
{source: {kind: 'cut', ref}} alone (the route fills media_info / source_rate from the document) and deletes a cut
with delete_timeline; refusals carry their reason code.
"""
from __future__ import annotations

from tests.backend.test_timeline_routes import api, env, take  # noqa: F401  (fixtures)


def _apply(env, rev, ops):
    return env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=rev, ops=ops)


def test_hermes_lists_opens_duplicates_renames_nests_and_deletes_cuts(env):
    assert _apply(env, 0, [{"op": "append", "clip": take(1)}, {"op": "append", "clip": take(2)}])["data"]["revision"] == 1
    assert _apply(env, 1, [{"op": "rename_timeline", "timeline": "tl_1", "name": "Scene 1"},
                           {"op": "add_timeline", "name": "Film", "activate": False}])["data"]["revision"] == 2
    cuts = env.call("continuo_timeline_read", project_ref=env.ref, detail="cuts")["data"]
    assert cuts["detail"] == "cuts" and cuts["revision"] == 2 and cuts["active"] == "tl_1"
    assert [(c["id"], c["name"], c["frames"], c["active"]) for c in cuts["cuts"]] == [("tl_1", "Scene 1", 80, True), ("tl_2", "Film", 0, False)]
    assert cuts["cuts"][0]["poster"] == {"kind": "take", "ref": "t1"} and cuts["cuts"][0]["seconds"] == 3.333
    nested = _apply(env, 2, [{"op": "append", "timeline": "tl_2", "clip": {"source": {"kind": "cut", "ref": "tl_1"}, "label": "Scene 1"}},
                             {"op": "set_active", "id": "tl_2"}])["data"]
    assert nested["revision"] == 3 and nested["placed_refs"] == []
    full = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    [clip] = full["state"]["timelines"][1]["tracks"][0]["items"]
    assert clip["source"] == {"kind": "cut", "ref": "tl_1"} and clip["duration_frames"] == 80
    assert clip["media_info"] == {"frames": 80, "width": 1280, "height": 704, "has_audio": False}
    assert full["exists"] is True and full["revision"] == 3
    cuts = env.call("continuo_timeline_read", project_ref=env.ref, detail="cuts")["data"]["cuts"]
    assert cuts[0]["nested_in"] == ["tl_2"] and cuts[1]["nests"] == ["tl_1"] and cuts[1]["active"] is True
    refused = _apply(env, 3, [{"op": "delete_timeline", "id": "tl_1"}])
    assert refused["data"]["error"]["code"] == "cut_in_use" if "data" in refused else refused["error"]["code"] == "cut_in_use"
    cycle = _apply(env, 3, [{"op": "append", "timeline": "tl_1", "clip": {"source": {"kind": "cut", "ref": "tl_2"}}}])
    body = cycle.get("data", cycle)
    assert (body.get("error") or {}).get("code") == "nest_cycle" or (cycle.get("error") or {}).get("code") == "nest_cycle", cycle
    dup = _apply(env, 3, [{"op": "duplicate_timeline", "source": "tl_1", "name": "Scene 1 copy", "activate": False},
                          {"op": "delete_timeline", "id": "tl_2"}])["data"]
    assert dup["revision"] == 4
    cuts = env.call("continuo_timeline_read", project_ref=env.ref, detail="cuts")["data"]
    assert [c["name"] for c in cuts["cuts"]] == ["Scene 1", "Scene 1 copy"] and cuts["active"] == "tl_3"  # the active Film went: the next cut
