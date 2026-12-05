"""Range edits over IN-OUT and slide (lane w2-cutdel), imported by build_fixtures.py.

Hand numbers from base(): c1 t1 (121 f) in 1 x96 at 0 | c2 t2 (361 f) in 40 x120 at 96 |
c3 t3 (121 f) in 1 x72 at 216 | c4 t4 (361 f) in 100 x150 at 288 | c5 still x48 at 438; total 486.
V2: o1 t3 in 10 x48 at 120 attached to c2 (+24), o2 t1 in 0 x24 at 300. m1 at 96 on c2, m2 at 300 free.
New clip ids count on from c5 (c6, c7, ...), sound ids from a3 (a4, ...), gaps from g1.

lift 50-150 on V1: c1 cut at 50 (c6 = 50-96 goes), c2 cut at 150 (40+54 = 94: c7 150-216 in 94 stays),
  a gap of 100 between c1 (50) and c7; the total stays 486; o1 and m1 lose c2 and stay at 120 / 96.
extract 50-150 on V1: the same without the gap: c7 at 50, c3 at 116, total 386; free m2 300 -> 200,
  m1 (its clip gone, inside the range) -> 50; V2 not chosen: o2 stays at 300.
extract 100-130, every track: c2 96-100 (4), c7 in 74 at 100 (86); o1 cut at 130 (c8 in 20, 38 f) and its
  part 120-130 goes; c8 moves to 100 and stays on c2 (+4); o2 300 -> 270, m2 -> 270, m1 stays 96; 456.
slide c2 +10: c1 tail 121-1-96 = 24, c3 head 1: legal -1..+24; c1 106, c2 at 106 (in 40), c3 in 11 x62 at 226.
slide c4 +1000: c3 tail 121-1-72 = 48, c5 a still (one frame left): +47; c3 119, c4 at 335, c5 1.
"""
from __future__ import annotations

import copy


def cut_cases(b, a, ops, run, refuse):
    lifted = ops.apply_op(b, {"op": "lift_range", "in_frame": 50, "out_frame": 150, "tracks": ["V1"]})[0]
    linked = ops.apply_op(a, {"op": "link_sound", "clip": "c2", "track": "A2"})[0]  # a4 on A2 96-216
    locked = copy.deepcopy(b)
    locked["timelines"][0]["tracks"][1]["locked"] = True
    return [
        run("lift_range on V1 leaves a gap; the cut keeps its length", b,
            [{"op": "lift_range", "in_frame": 50, "out_frame": 150, "tracks": ["V1"]}],
            [["c1", "duration_frames", 50], ["g1", "duration_frames", 100], ["@start:c7", None, 150], ["c7", "source_in_frame", 94],
             ["c7", "duration_frames", 66], ["@total", None, 486], ["o1", "attach", None], ["@start:o1", None, 120],
             ["@marker:m1", None, 96], ["@result:0:removed", None, ["c2"]], ["@result:0:created", None, ["c7"]]]),
        run("extract_range on V1 closes the hole; free markers ripple, V2 stays", b,
            [{"op": "extract_range", "in_frame": 50, "out_frame": 150, "tracks": ["V1"]}],
            [["c1", "duration_frames", 50], ["@start:c7", None, 50], ["c7", "source_in_frame", 94], ["@start:c3", None, 116],
             ["@total", None, 386], ["@marker:m2", None, 200], ["@marker:m1", None, 50], ["@start:o2", None, 300], ["@start:o1", None, 120]]),
        run("extract_range on every track cuts V2 too and keeps an overlay on its clip", b,
            [{"op": "extract_range", "in_frame": 100, "out_frame": 130}],
            [["c2", "duration_frames", 4], ["@start:c7", None, 100], ["c7", "source_in_frame", 74], ["c7", "duration_frames", 86],
             ["@start:c8", None, 100], ["c8", "source_in_frame", 20], ["c8", "duration_frames", 38], ["c8", "attach", {"clip": "c2", "offset_frames": 4}],
             ["@start:o2", None, 270], ["@marker:m2", None, 270], ["@marker:m1", None, 96], ["@total", None, 456],
             ["@result:0:removed", None, ["o1"]], ["@result:0:created", None, ["c7", "c8"]]]),
        run("lift_range on V2 only takes the overlay part", b,
            [{"op": "lift_range", "in_frame": 290, "out_frame": 310, "tracks": ["V2"]}],
            [["@start:c6", None, 310], ["c6", "source_in_frame", 10], ["c6", "duration_frames", 14], ["@total", None, 486],
             ["@result:0:removed", None, ["o2"]]]),
        run("lift_range at the end of the cut leaves no trailing gap", b,
            [{"op": "lift_range", "in_frame": 450, "out_frame": 500, "tracks": ["V1"]}],
            [["c5", "duration_frames", 12], ["@total", None, 450]]),
        run("extract_range over a lifted gap closes it", lifted,
            [{"op": "extract_range", "in_frame": 50, "out_frame": 150, "tracks": ["V1"]}],
            [["@start:c7", None, 50], ["@total", None, 386]]),
        run("extract_range on sound tracks: cut clips keep their fades, later sounds and attached sounds ripple", a,
            [{"op": "extract_range", "in_frame": 40, "out_frame": 60}],
            [["c1", "duration_frames", 40], ["@start:c7", None, 40], ["a1", "duration_frames", 10], ["a1", "fade_in_frames", 6],
             ["a1", "fade_out_frames", 0], ["@start:a5", None, 40], ["a5", "source_in_frame", 30], ["a5", "duration_frames", 18],
             ["a5", "fade_out_frames", 8], ["@start:a2", None, 180], ["@start:a3", None, 280], ["@start:o1", None, 100],
             ["@marker:m1", None, 76], ["@total", None, 466]]),
        run("lift_range on V1 takes a linked sound with its picture", linked,
            [{"op": "lift_range", "in_frame": 100, "out_frame": 130, "tracks": ["V1"]}],
            [["c2", "duration_frames", 4], ["a4", "duration_frames", 4], ["g1", "duration_frames", 30], ["@start:c7", None, 130],
             ["@start:a6", None, 130], ["a6", "duration_frames", 86], ["@total", None, 486]]),
        run("slide +10 moves c2 right; its neighbours give and take, the length stays", b,
            [{"op": "slide", "clip": "c2", "delta": 10}],
            [["@result:0:applied", None, 10], ["c1", "duration_frames", 106], ["@start:c2", None, 106], ["c2", "source_in_frame", 40],
             ["c2", "duration_frames", 120], ["c3", "source_in_frame", 11], ["c3", "duration_frames", 62], ["@start:c3", None, 226],
             ["@start:o1", None, 130], ["@marker:m1", None, 106], ["@total", None, 486]]),
        run("slide -10 clamps to the right neighbour's one head frame", b,
            [{"op": "slide", "clip": "c2", "delta": -10}],
            [["@result:0:applied", None, -1], ["c1", "duration_frames", 95], ["c3", "source_in_frame", 0], ["c3", "duration_frames", 73], ["@total", None, 486]]),
        run("slide toward a still is bounded by the left tail and one frame of the still", b,
            [{"op": "slide", "clip": "c4", "delta": 1000}],
            [["@result:0:applied", None, 47], ["c3", "duration_frames", 119], ["@start:c4", None, 335], ["c5", "duration_frames", 1], ["@total", None, 486]]),
        refuse("a range past the end of the cut holds nothing", b, [{"op": "lift_range", "in_frame": 486, "out_frame": 500, "tracks": ["V1"]}], "nothing_in_range", 0),
        refuse("lift over a gap alone lifts nothing", lifted, [{"op": "lift_range", "in_frame": 60, "out_frame": 140, "tracks": ["V1"]}], "nothing_in_range", 0),
        refuse("a linked sound is not lifted by itself", linked, [{"op": "lift_range", "in_frame": 100, "out_frame": 130, "tracks": ["A2"]}], "nothing_in_range", 0),
        refuse("OUT must lie after IN", b, [{"op": "extract_range", "in_frame": 100, "out_frame": 100}], "invalid_op", 0),
        refuse("a named locked track refuses", locked, [{"op": "lift_range", "in_frame": 100, "out_frame": 130, "tracks": ["V2"]}], "locked", 0),
        refuse("the first clip has no left neighbour to slide against", b, [{"op": "slide", "clip": "c1", "delta": 5}], "not_adjacent", 0),
        refuse("slide is for storyline clips", b, [{"op": "slide", "clip": "o1", "delta": 5}], "invalid_op", 0),
    ]
