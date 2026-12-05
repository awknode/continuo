"""Nested cuts and delete_timeline (lane w23-bins, CUT-180), imported by build_fixtures.py.

Hand numbers from nest_base(): tl_1 "Scene 1" (active) holds c1 t1 (121 f) in 1 x96 and c2 t2 (361 f) in 40 x120:
216 f. tl_2 "Film" is empty, tl_3 "Thirty" runs at 30 fps and holds c9 (30 f). The nested clip of tl_1 in tl_2 is
c10 (one past c9), 216 f long; trimmed to in 16 x100 it shows Scene 1's frames 16..115.
"""
from __future__ import annotations

import copy

R24, R30 = {"num": 24, "den": 1}, {"num": 30, "den": 1}


def nest_base(b, ops):
    state = copy.deepcopy(b)
    tl = state["timelines"][0]
    tl["name"] = "Scene 1"
    tl["tracks"][0]["items"] = [i for i in tl["tracks"][0]["items"] if i["id"] in ("c1", "c2")]
    tl["tracks"][1]["items"] = []
    tl["markers"] = []
    tl["transitions"] = []
    state, _ = ops.apply_op(state, {"op": "add_timeline", "name": "Film", "activate": False})
    state, _ = ops.apply_op(state, {"op": "add_timeline", "name": "Thirty", "rate": R30, "activate": False})
    c9 = copy.deepcopy(tl["tracks"][0]["items"][0])
    c9.update({"id": "c9", "duration_frames": 30, "source_in_frame": 0, "source_rate": R30})
    c9["media_info"]["frames"] = 30
    state["timelines"][2]["tracks"][0]["items"] = [c9]
    return state


def nest_clip(ref, frames, rate, **extra):
    return {"source": {"kind": "cut", "ref": ref}, "label": "Scene 1",
            "media_info": {"frames": frames, "width": 1280, "height": 704, "has_audio": False}, "source_rate": rate, **extra}


def nest_cases(b, ops, run, refuse):
    s = nest_base(b, ops)
    held, _ = ops.apply_op(s, {"op": "append", "timeline": "tl_2", "clip": nest_clip("tl_1", 216, R24)})
    return [
        run("a cut appended into another cut is one clip of its length", s,
            [{"op": "append", "timeline": "tl_2", "clip": nest_clip("tl_1", 216, R24)}],
            [["@result:0:created", None, ["c10"]]]),
        run("a nested cut trims like a take", s,
            [{"op": "append", "timeline": "tl_2", "clip": nest_clip("tl_1", 216, R24, source_in_frame=16, duration_frames=100)}]),
        run("a nested cut goes on V2 at a frame", held,
            [{"op": "overwrite", "timeline": "tl_2", "track": "V2", "at_frame": 24, "clip": nest_clip("tl_1", 216, R24, duration_frames=48)}]),
        run("delete_timeline removes a cut and keeps the active one", s, [{"op": "delete_timeline", "id": "tl_3"}],
            [["@result:0:removed", None, ["tl_3"]]]),
        run("delete_timeline of the active cut activates the next", s, [{"op": "delete_timeline", "id": "tl_1"}]),
        run("the outer cut can go; its nested cut stays", held, [{"op": "delete_timeline", "id": "tl_2"}]),
        run("duplicate and rename name the cut by id", s,
            [{"op": "duplicate_timeline", "source": "tl_1", "name": "Scene 1 copy", "activate": False},
             {"op": "rename_timeline", "timeline": "tl_4", "name": "Scene 1 alt"}]),
        refuse("a cut never holds itself", s, [{"op": "append", "timeline": "tl_1", "clip": nest_clip("tl_1", 216, R24)}], "nest_cycle", 0),
        refuse("a cut never holds itself through another", held, [{"op": "append", "timeline": "tl_1", "clip": nest_clip("tl_2", 216, R24)}], "nest_cycle", 0),
        refuse("a nested cut runs at the outer cut's rate", s, [{"op": "append", "timeline": "tl_2", "clip": nest_clip("tl_3", 30, R30)}], "nest_rate", 0),
        refuse("a nested cut names a cut of the document", s, [{"op": "append", "timeline": "tl_2", "clip": nest_clip("tl_9", 216, R24)}], "not_found", 0),
        refuse("the last cut stays", run("two gone", s, [{"op": "delete_timeline", "id": "tl_3"}, {"op": "delete_timeline", "id": "tl_2"}])["after"],
               [{"op": "delete_timeline", "id": "tl_1"}], "last_cut", 0),
        refuse("a cut held by another cut stays", held, [{"op": "delete_timeline", "id": "tl_1"}], "cut_in_use", 0),
        refuse("a nested cut has no own sound", s, [{"op": "append", "timeline": "tl_2", "clip": nest_clip("tl_1", 216, R24, audio="on")}], "invalid_timeline", 0),
    ]
