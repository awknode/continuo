"""Lane w23-bins (CUT-180): cuts as items: delete_timeline, nested cuts (kind 'cut'), the cuts list.

Reference: Resolve Media Pool timelines / nested timelines, Premiere nested sequences.
"""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
# Owner merge W-23: load the timeline package by path like test_timeline_ops (no sys.path change; a dashboard
# entry on sys.path broke test_route_loader / test_music_routes in the full suite).
from tests.backend.test_timeline_ops import document, ops, schema  # noqa: E402
import importlib  # noqa: E402
nest = importlib.import_module(ops.__name__.rsplit(".", 1)[0] + ".nest")

RATE = {"num": 24, "den": 1}


def take(ident, frames=48, duration=None, source_in=0):
    return {"id": ident, "type": "clip", "duration_frames": duration or frames - source_in,
            "source": {"kind": "take", "ref": "studio:take_" + ident}, "source_in_frame": source_in, "source_rate": RATE,
            "media_info": {"frames": frames, "width": 1280, "height": 704, "has_audio": False},
            "audio": "off", "enabled": True, "label": ident, "note": "", "anchors": {"in": None, "out": None}}


def two_cuts():
    """tl_1 'Scene 1': c1 48 f + c2 24 f (72 f). tl_2 'Film': empty."""
    state = schema.default_state()
    state["timelines"][0]["name"] = "Scene 1"
    state["timelines"][0]["tracks"][0]["items"] = [take("c1"), take("c2", 24)]
    state, _ = ops.apply_op(state, {"op": "add_timeline", "name": "Film", "activate": False})
    return state


def nested(state, inner="tl_1", outer="tl_2", source_in=0, duration=None):
    info, rate = nest.media_info(state, inner)
    clip = {"source": {"kind": "cut", "ref": inner}, "media_info": info, "source_rate": rate, "label": "Scene 1",
            "source_in_frame": source_in}
    if duration:
        clip["duration_frames"] = duration
    return ops.apply_op(state, {"op": "append", "timeline": outer, "clip": clip})


def test_nest_places_one_clip_of_the_inner_cuts_length():
    state, result = nested(two_cuts())
    film = state["timelines"][1]
    [clip] = film["tracks"][0]["items"]
    assert clip["source"] == {"kind": "cut", "ref": "tl_1"}
    assert clip["duration_frames"] == 72 and clip["media_info"]["frames"] == 72
    assert result["created"] == [clip["id"]]
    assert schema.uses_1_1(state)  # a nest needs studio.timeline/1.1


def test_nest_is_trimmable_like_a_clip():
    state, _ = nested(two_cuts(), source_in=10, duration=30)
    clip = state["timelines"][1]["tracks"][0]["items"][0]
    assert (clip["source_in_frame"], clip["duration_frames"]) == (10, 30)
    state, _ = ops.apply_op(state, {"op": "trim", "timeline": "tl_2", "clip": clip["id"], "edge": "out", "delta": 32})
    assert state["timelines"][1]["tracks"][0]["items"][0]["duration_frames"] == 62  # 10 + 62 = 72, the inner end


def test_a_cut_cannot_hold_itself():
    state = two_cuts()
    with pytest.raises(schema.TimelineError) as exc:
        nest.media_info(state, "tl_1", state["timelines"][0])
    assert exc.value.code == "nest_cycle"
    state, _ = nested(state)  # Film holds Scene 1
    info, rate = nest.media_info(state, "tl_2")
    with pytest.raises(schema.TimelineError) as exc:
        ops.apply_op(state, {"op": "append", "timeline": "tl_1", "clip": {"source": {"kind": "cut", "ref": "tl_2"}, "media_info": info, "source_rate": rate}})
    assert exc.value.code == "nest_cycle"


def test_nest_rate_and_unknown_and_empty_are_refused():
    state = two_cuts()
    state, _ = ops.apply_op(state, {"op": "add_timeline", "name": "Thirty", "rate": {"num": 30, "den": 1}, "activate": False})
    with pytest.raises(schema.TimelineError) as exc:
        nest.media_info(state, "tl_2")
    assert exc.value.code == "nest_empty"
    state["timelines"][2]["tracks"][0]["items"] = [take("c9", 30)]
    state["timelines"][2]["tracks"][0]["items"][0]["source_rate"] = {"num": 30, "den": 1}
    with pytest.raises(schema.TimelineError) as exc:
        nested(state, inner="tl_3")
    assert exc.value.code == "nest_rate"
    with pytest.raises(schema.TimelineError) as exc:
        nest.media_info(state, "tl_404")
    assert exc.value.code == "not_found"


def test_nested_cut_keeps_its_length_when_the_inner_cut_shrinks():
    # Resolve: "editing an original timeline does nothing to change the duration of nested instances".
    state, _ = nested(two_cuts())
    state, _ = ops.apply_op(state, {"op": "delete", "timeline": "tl_1", "clips": ["c2"]})
    assert nest.timeline_length(state["timelines"][0]) == 48
    assert state["timelines"][1]["tracks"][0]["items"][0]["duration_frames"] == 72
    schema.validate_state(state)


def test_delete_timeline_moves_active_and_refuses_last_and_in_use():
    state = two_cuts()
    state, result = ops.apply_op(state, {"op": "delete_timeline", "id": "tl_1"})
    assert result == {"op": "delete_timeline", "removed": ["tl_1"]}
    assert [t["id"] for t in state["timelines"]] == ["tl_2"] and state["active"] == "tl_2"
    with pytest.raises(schema.TimelineError) as exc:
        ops.apply_op(state, {"op": "delete_timeline", "id": "tl_2"})
    assert exc.value.code == "last_cut"
    state, _ = nested(two_cuts())
    with pytest.raises(schema.TimelineError) as exc:
        ops.apply_op(state, {"op": "delete_timeline", "id": "tl_1"})
    assert exc.value.code == "cut_in_use"
    state, _ = ops.apply_op(state, {"op": "delete_timeline", "id": "tl_2"})  # the outer cut goes; Scene 1 stays
    assert [t["id"] for t in state["timelines"]] == ["tl_1"]


def test_duplicate_and_rename_by_id_as_media_does():
    state = two_cuts()
    state, _ = ops.apply_op(state, {"op": "duplicate_timeline", "source": "tl_1", "name": "Scene 1 copy", "activate": False})
    state, _ = ops.apply_op(state, {"op": "rename_timeline", "timeline": "tl_3", "name": "Scene 1 alt"})
    assert [t["name"] for t in state["timelines"]] == ["Scene 1", "Film", "Scene 1 alt"]
    assert state["active"] == "tl_1"


def test_cuts_list_has_medias_facts():
    state, _ = nested(two_cuts())
    cuts = nest.cuts_list(state)
    assert [c["id"] for c in cuts] == ["tl_1", "tl_2"]
    scene, film = cuts
    assert scene["name"] == "Scene 1" and scene["active"] is True and scene["frames"] == 72 and scene["seconds"] == 3.0
    assert (scene["width"], scene["height"], scene["rate"], scene["clips"]) == (1280, 704, RATE, 2)
    assert scene["poster"] == {"kind": "take", "ref": "studio:take_c1"}
    assert scene["nested_in"] == ["tl_2"] and film["nests"] == ["tl_1"]
    # A cut that opens with a nest shows the nested cut's first frame (Resolve's timeline thumbnail); an empty cut none.
    assert film["poster"] == {"kind": "take", "ref": "studio:take_c1"}
    state["timelines"].append({**copy.deepcopy(state["timelines"][1]), "id": "tl_9", "name": "Empty", "tracks": [{**t, "items": []} for t in state["timelines"][1]["tracks"]]})
    assert nest.cuts_list(state)[-1]["poster"] is None


def test_refs_of_never_lists_a_nested_cut():
    state, _ = nested(two_cuts())
    assert set(document.refs_of(state)) == {"studio:take_c1", "studio:take_c2"}


def test_a_nest_has_no_speed_and_no_own_sound():
    state, _ = nested(two_cuts())
    bad = copy.deepcopy(state)
    bad["timelines"][1]["tracks"][0]["items"][0]["audio"] = "on"
    with pytest.raises(schema.TimelineError):
        schema.validate_state(bad)
