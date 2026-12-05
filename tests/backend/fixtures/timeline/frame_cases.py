"""Per-clip framing (lane w46-d, issue #4), imported by build_fixtures.py.

Hand numbers from base(): c1 t1 in 1 x96 at 0 | c2 t2 in 40 x120 at 96 | c3 at 216 | c4 at 288 | c5 still x48 at 438.

push-in on c5 (48 f): zoom 1000 -> 1080 smooth. Split at record 462 = clip frame 24 of 48 (lane w47-p3, #8): both parts
  keep 1000 -> 1080 and say which frames of it they show: left part {at 0, of 48}, right part {at 24, of 48}.
  Split the right part again at 470 (= its frame 8): {at 24, of 48} (8 f) and {at 32, of 48} (16 f).
  Trim the right part's in edge by +4: its first frame is 4 frames further into the move, {at 28, of 48}.
  set_frame x 100 on the right part {at 24, of 48} rebases it: start = value on move frame 24 = 1041
  (80 * 53568 / 103823 = 41.277 -> 1041), end = frame 47 = 1080, part dropped.
linear push-in 1000 -> 1100 on c2 (120 f), split at 156 = frame 60: parts {at 0, of 120} (60 f), {at 60, of 120} (60 f).
"""
from __future__ import annotations


def frame_cases(b, ops, schema, run, refuse, invalid):
    import copy
    push = {"op": "set_frame", "clip": "c5", "zoom": 1000, "move": {"zoom": 1080}}
    pushed = ops.apply_op(b, push)[0]
    lin = ops.apply_op(b, {"op": "set_frame", "clip": "c2", "move": {"zoom": 1100, "ease": "linear"}})[0]
    filled = ops.apply_op(b, {"op": "set_frame", "clip": "c5", "fit": "fill"})[0]
    bad_v2 = copy.deepcopy(b)
    bad_v2["timelines"][0]["tracks"][1]["items"][0]["frame"] = {"zoom": 1000, "x": 0, "y": 0, "fit": "fill"}
    bad_zoom = copy.deepcopy(b)
    bad_zoom["timelines"][0]["tracks"][0]["items"][4]["frame"] = {"zoom": 900, "x": 0, "y": 0}
    bad_ease = copy.deepcopy(b)
    bad_ease["timelines"][0]["tracks"][0]["items"][4]["frame"] = {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1100, "x": 0, "y": 0, "ease": "step"}}
    bad_part_alone = copy.deepcopy(b)
    bad_part_alone["timelines"][0]["tracks"][0]["items"][4]["frame"] = {"zoom": 1100, "x": 0, "y": 0, "part": {"at": 0, "of": 48}}
    bad_part_past = copy.deepcopy(b)  # c5 runs 48 frames: from move frame 1 of 48 it runs past the move
    bad_part_past["timelines"][0]["tracks"][0]["items"][4]["frame"] = {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 1, "of": 48}}}
    bad_part_float = copy.deepcopy(b)
    bad_part_float["timelines"][0]["tracks"][0]["items"][4]["frame"] = {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 0.5, "of": 96}}}
    locked = copy.deepcopy(b)
    locked["timelines"][0]["tracks"][0]["locked"] = True
    inner = ops.apply_op(b, {"op": "duplicate_timeline", "name": "Inner", "source": "tl_1", "activate": False})[0]
    nested = ops.apply_op(inner, {"op": "append", "clip": {
        "source": {"kind": "cut", "ref": "tl_2"}, "label": "Inner", "duration_frames": 24, "source_rate": {"num": 24, "den": 1},
        "media_info": {"frames": 486, "width": 1280, "height": 704, "has_audio": False}}})
    return [
        run("fill one still: only that clip changes", b, [{"op": "set_frame", "clip": "c5", "fit": "fill"}],
            [["c5", "frame", {"fit": "fill", "zoom": 1000, "x": 0, "y": 0}], ["c4", "frame", None],
             ["@timeline:format", None, {"width": 1280, "height": 704, "fit": "fit"}],
             ["@result:0:frame", None, {"fit": "fill", "zoom": 1000, "x": 0, "y": 0}]]),
        run("a slow push-in on a still: 100 -> 108 % smooth over the clip", b, [push],
            [["c5", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth"}}],
             ["@total", None, 486]]),
        run("zoom and position without a move", b, [{"op": "set_frame", "clip": "c1", "zoom": 1250, "x": -200, "y": 100}],
            [["c1", "frame", {"zoom": 1250, "x": -200, "y": 100}]]),
        run("the cut's fit back (fit null) on a plain frame removes it", filled, [{"op": "set_frame", "clip": "c5", "fit": None}],
            [["c5", "frame", None]]),
        run("move null keeps the start values", pushed, [{"op": "set_frame", "clip": "c5", "move": None, "zoom": 1200}],
            [["c5", "frame", {"zoom": 1200, "x": 0, "y": 0}]]),
        run("a move that goes nowhere is no move", b, [{"op": "set_frame", "clip": "c5", "move": {"zoom": 1000}}],
            [["c5", "frame", None]]),
        run("split mid-move: both parts keep the original move and name their frames of it", pushed, [{"op": "split", "at_frame": 462}],
            [["c5", "duration_frames", 24], ["c6", "duration_frames", 24],
             ["c5", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 0, "of": 48}}}],
             ["c6", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 24, "of": 48}}}]], steps=True),
        run("a split of a split composes: the part of the part", pushed, [{"op": "split", "at_frame": 462}, {"op": "split", "at_frame": 470}],
            [["c6", "duration_frames", 8], ["c7", "duration_frames", 16],
             ["c6", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 24, "of": 48}}}],
             ["c7", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 32, "of": 48}}}]], steps=True),
        run("a one-frame part is valid", pushed, [{"op": "split", "at_frame": 485}],
            [["c6", "duration_frames", 1], ["c6", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 47, "of": 48}}}]]),
        run("trimming a part's in edge moves its first frame into the move", pushed,
            [{"op": "split", "at_frame": 462}, {"op": "trim", "clip": "c6", "edge": "in", "delta": 4}],
            [["c6", "duration_frames", 20], ["c6", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 28, "of": 48}}}]]),
        run("setting x on a part rebases it onto its own first and last frame", pushed,
            [{"op": "split", "at_frame": 462}, {"op": "set_frame", "clip": "c6", "x": 100}],
            [["c6", "frame", {"zoom": 1041, "x": 100, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth"}}],
             ["c5", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 0, "of": 48}}}]]),
        run("a fit change on a part keeps the part", pushed,
            [{"op": "split", "at_frame": 462}, {"op": "set_frame", "clip": "c6", "fit": "fill"}],
            [["c6", "frame", {"fit": "fill", "zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 24, "of": 48}}}]]),
        run("linear split keeps the original move on both parts", lin, [{"op": "split", "at_frame": 156, "tracks": ["V1"]}],
            [["c2", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1100, "x": 0, "y": 0, "ease": "linear", "part": {"at": 0, "of": 120}}}],
             ["c6", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1100, "x": 0, "y": 0, "ease": "linear", "part": {"at": 60, "of": 120}}}]]),
        run("a trim keeps the move over the whole clip", lin, [{"op": "trim", "clip": "c2", "edge": "out", "delta": -20}],
            [["c2", "duration_frames", 100], ["c2", "frame", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1100, "x": 0, "y": 0, "ease": "linear"}}]]),
        run("an agent batch: a push-in on every still and one framed take", b,
            [push, {"op": "set_frame", "clip": "c4", "fit": "fill", "zoom": 1100, "x": 50}],
            [["c4", "frame", {"fit": "fill", "zoom": 1100, "x": 50, "y": 0}]]),
        refuse("V2 has no frame (picture-in-picture comes later)", b, [{"op": "set_frame", "clip": "o1", "fit": "fill"}], "not_framable", 0),
        refuse("a nested cut keeps its own clips' framing", nested[0], [{"op": "set_frame", "clip": nested[1]["created"][0], "fit": "fill"}], "not_framable", 0),
        refuse("zoom below 1000 permille is refused", b, [{"op": "set_frame", "clip": "c5", "zoom": 900}], "invalid_op", 0),
        refuse("x past the frame is refused", b, [{"op": "set_frame", "clip": "c5", "x": 1001}], "invalid_op", 0),
        refuse("fit is fit, fill, stretch or null", b, [{"op": "set_frame", "clip": "c5", "fit": "crop"}], "invalid_op", 0),
        refuse("ease is linear or smooth", b, [{"op": "set_frame", "clip": "c5", "move": {"zoom": 1100, "ease": "step"}}], "invalid_op", 0),
        refuse("set_frame names something to set", b, [{"op": "set_frame", "clip": "c5"}], "invalid_op", 0),
        refuse("a locked V1 refuses framing", locked, [{"op": "set_frame", "clip": "c5", "zoom": 1100}], "locked", 0),
        invalid("a frame on V2 is no document", bad_v2, "invalid_timeline"),
        invalid("a zoom under 1000 is no document", bad_zoom, "invalid_timeline"),
        invalid("a move ease other than linear|smooth is no document", bad_ease, "invalid_timeline"),
        invalid("a part without a move is no document", bad_part_alone, "invalid_timeline"),
        invalid("a part that runs past its move is no document", bad_part_past, "invalid_timeline"),
        invalid("a part's at is a whole number", bad_part_float, "invalid_timeline"),
    ]
