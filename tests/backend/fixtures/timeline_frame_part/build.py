"""Write the move.part fixture (lane w47-p3, #8): curves x splits, the frames both twins must draw.

    python tests/backend/fixtures/timeline_frame_part/build.py

Each case: one V1 still with a move, split at the listed record frames in order. ``clips`` is the resulting
[duration, frame] list, ``rebased`` each part as a move of its own (frame_math.rebase: what the inspector
shows and set_frame starts from), ``values`` the [zoom, x, y] of every record frame and ``progress`` the exact share
[numerator, denominator] of the move on it. ``values`` and ``progress`` are the UNSPLIT clip's (frame_math.value_at
and progress over the whole move), so the fixture says: a split changes no frame. The Python test
(tests/backend/test_w47_p3_split_motion.py) and the Node check (checks/timeline-frame-part.cjs) both assert it.
"""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[3] / "backend" / "film-suite" / "dashboard"))

from timeline import frame_math, ops, schema  # noqa: E402

CURVES = [
    ("smooth push-in 100 -> 108 %", 48, {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth"}},
     [[24], [24, 32], [1, 47], [7, 8, 30, 47, 1, 20, 21, 40]]),
    ("smooth 100 -> 800 % with a pan", 140, {"zoom": 1000, "x": -300, "y": 200, "move": {"zoom": 8000, "x": 450, "y": -1000, "ease": "smooth"}},
     [[121], [70, 121, 139], [3, 5, 9, 17, 33, 65, 129]]),
    ("linear pull-out with a drift", 37, {"zoom": 2500, "x": 10, "y": 0, "move": {"zoom": 1000, "x": -10, "y": 7, "ease": "linear"}},
     [[18], [1, 2, 3, 36], [12, 24, 6, 30]]),
    ("smooth over two frames", 2, {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1500, "x": 0, "y": 0, "ease": "smooth"}}, [[1]]),
]


def before(duration, frame):
    state = schema.default_state()
    state["timelines"][0]["tracks"][0]["items"] = [{
        "id": "c1", "type": "clip", "duration_frames": duration, "source": {"kind": "picture", "ref": "imgjob_" + "1" * 32},
        "source_in_frame": 0, "source_rate": {"num": 24, "den": 1}, "media_info": {"frames": None, "width": 1280, "height": 704, "has_audio": False},
        "audio": "off", "enabled": True, "label": "", "note": "", "anchors": {"in": None, "out": None}, "frame": copy.deepcopy(frame)}]
    schema.validate_state(state)
    return state


def main():
    cases = []
    for name, duration, frame, splits in CURVES:
        state = before(duration, frame)
        move = frame["move"]
        values = [[frame_math.value_at(frame[k], move[k], move["ease"], i, duration) for k in ("zoom", "x", "y")] for i in range(duration)]
        progress = [[p.numerator, p.denominator] for p in (frame_math.progress(move["ease"], i, duration) for i in range(duration))]
        for points in splits:
            after = state
            for at in points:
                after, _ = ops.apply_op(after, {"op": "split", "at_frame": at})
            items = after["timelines"][0]["tracks"][0]["items"]
            clips = [[c["duration_frames"], c["frame"]] for c in items]
            # what the inspector shows and set_frame starts from: each part as its own move (frame_math.rebase)
            rebased = [frame_math.rebase(c["frame"], c["duration_frames"]) for c in items]
            cases.append({"name": f"{name}, split at {points}", "before": state, "splits": points, "clips": clips,
                          "values": values, "progress": progress, "rebased": rebased})
    out = HERE / "part.json"
    out.write_text("{\n \"cases\": [\n" + ",\n".join("  " + json.dumps(c, separators=(",", ":")) for c in cases) + "\n ]\n}\n",
                   encoding="utf-8", newline="\n")
    print(out.name, len(cases))


if __name__ == "__main__":
    main()
