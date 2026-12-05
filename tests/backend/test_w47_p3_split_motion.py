"""Lane w47-p3 (#8): a split of a Cut push-in keeps the original motion.

A split keeps the ORIGINAL move and records which frames of it each half shows: ``frame.move.part {at, of}``.
Record frame k of a half draws ``value_at(start, end, ease, at + k, of)`` (and ``progress(ease, at + k, of)``),
so every frame of both halves equals the unsplit clip exactly. The evaluator here is the spec itself, written
against frame_math.value_at/progress (which are unchanged), so it is red at the base, where a split rounds a mid value.
"""
from __future__ import annotations

import copy
import importlib
import json
import os
import shutil
import subprocess
from fractions import Fraction

import pytest

from tests.backend.test_timeline_ops import _load, FIXTURES

ops, schema, _document = _load()
fm = importlib.import_module("film_suite_timeline_under_test.frame_math")
KEYS = ("zoom", "x", "y")


def spec_values(frame, k, duration):
    move = frame.get("move")
    if move is None:
        return {key: frame[key] for key in KEYS}
    part = move.get("part") or {"at": 0, "of": duration}
    return {key: fm.value_at(frame[key], move[key], move["ease"], part["at"] + k, part["of"]) for key in KEYS}


def spec_progress(frame, k, duration):
    move = frame["move"]
    part = move.get("part") or {"at": 0, "of": duration}
    return fm.progress(move["ease"], part["at"] + k, part["of"])


def _state(duration, frame):
    base = json.loads((FIXTURES / "frame.json").read_text(encoding="utf-8"))["states"]["s1"]
    state = copy.deepcopy(base)
    items = state["timelines"][0]["tracks"][0]["items"]
    still = next(i for i in items if i["id"] == "c5")
    still["duration_frames"] = duration
    still["frame"] = copy.deepcopy(frame)
    state["timelines"][0]["tracks"][0]["items"] = [still]
    state["timelines"][0]["tracks"] = [state["timelines"][0]["tracks"][0]]
    state["timelines"][0]["markers"] = []
    schema.validate_state(state)
    return state


def _clips(state):
    return [i for i in state["timelines"][0]["tracks"][0]["items"] if i["type"] == "clip"]


def _frames(state):
    out = []
    for clip in _clips(state):
        for k in range(clip["duration_frames"]):
            frame = clip.get("frame") or {"zoom": 1000, "x": 0, "y": 0}
            out.append((spec_values(frame, k, clip["duration_frames"]),
                        spec_progress(frame, k, clip["duration_frames"]) if frame.get("move") else Fraction(0)))
    return out


MOVES = [
    ("smooth push-in", {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth"}}),
    ("smooth 1000->8000 with a pan", {"zoom": 1000, "x": -300, "y": 200, "move": {"zoom": 8000, "x": 450, "y": -1000, "ease": "smooth"}}),
    ("linear pull-out", {"zoom": 2500, "x": 10, "y": 0, "move": {"zoom": 1000, "x": -10, "y": 7, "ease": "linear"}}),
]


@pytest.mark.parametrize("name,frame", MOVES, ids=[m[0] for m in MOVES])
@pytest.mark.parametrize("duration", [2, 3, 24, 48, 140])
def test_every_frame_of_every_split_equals_the_unsplit_clip(name, frame, duration):
    whole = _state(duration, frame)
    expected = _frames(whole)
    for at in sorted({1, duration // 2, duration - 1, min(duration - 1, 121)} - {0}):
        after, _ = ops.apply_op(whole, {"op": "split", "at_frame": at})
        assert _frames(after) == expected, (name, duration, at)
        left, right = _clips(after)
        assert left["frame"]["move"]["part"] == {"at": 0, "of": duration}
        assert right["frame"]["move"]["part"] == {"at": at, "of": duration}
        assert left["frame"]["zoom"] == right["frame"]["zoom"] == frame["zoom"]
        assert left["frame"]["move"]["zoom"] == right["frame"]["move"]["zoom"] == frame["move"]["zoom"]


@pytest.mark.parametrize("name,frame", MOVES, ids=[m[0] for m in MOVES])
def test_repeated_splits_compose_and_one_frame_halves_are_valid(name, frame):
    state = _state(48, frame)
    expected = _frames(state)
    for at in (30, 7, 8, 47, 1, 20, 21, 40):
        state, _ = ops.apply_op(state, {"op": "split", "at_frame": at})
        assert _frames(state) == expected, (name, at)
    parts = [(c["duration_frames"], c["frame"]["move"]["part"]) for c in _clips(state)]
    assert [p["at"] for _d, p in parts] == [0, 1, 7, 8, 20, 21, 30, 40, 47]
    assert all(p["of"] == 48 for _d, p in parts)
    assert any(d == 1 for d, _p in parts)


def test_the_validator_bounds_part_and_refuses_it_without_a_move():
    frame = {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth", "part": {"at": 0, "of": 48}}}
    assert fm.check_frame(frame, "c.frame") is None
    for part, word in (({"at": -1, "of": 48}, "whole number"), ({"at": 0.5, "of": 48}, "whole number"),
                       ({"at": 0, "of": 0}, "whole number"), ({"at": 0}, "holds at and of"), ([0, 48], "holds at and of")):
        bad = copy.deepcopy(frame)
        bad["move"]["part"] = part
        assert word in (fm.check_frame(bad, "c.frame") or ""), part
    state = _state(24, frame)
    clip = _clips(state)[0]
    clip["frame"]["move"]["part"] = {"at": 30, "of": 48}
    with pytest.raises(schema.TimelineError) as caught:
        schema.validate_state(state)
    assert "run past" in str(caught.value)
    clip["frame"]["move"]["part"] = {"at": 24, "of": 48}
    schema.validate_state(state)
    clip["frame"] = {"zoom": 1100, "x": 0, "y": 0, "part": {"at": 0, "of": 48}}
    with pytest.raises(schema.TimelineError) as caught:
        schema.validate_state(state)
    assert "has no move" in str(caught.value)


def test_editing_a_half_rebases_it_and_a_clip_without_part_is_byte_identical():
    frame = MOVES[1][1]
    whole = _state(48, frame)
    after, _ = ops.apply_op(whole, {"op": "split", "at_frame": 20})
    right = _clips(after)[1]
    first, last = spec_values(right["frame"], 0, 28), spec_values(right["frame"], 27, 28)
    edited, _ = ops.apply_op(after, {"op": "set_frame", "clip": right["id"], "x": 0})
    got = _clips(edited)[1]["frame"]
    assert "part" not in got["move"]
    assert {k: got[k] for k in KEYS} == {**first, "x": 0}
    assert {k: got["move"][k] for k in KEYS} == last
    # an unsplit clip: set_frame and the document are exactly as before (no part appears)
    plain, _ = ops.apply_op(whole, {"op": "set_frame", "clip": "c5", "zoom": 1200})
    assert "part" not in _clips(plain)[0]["frame"]["move"]


PART = FIXTURES.parent / "timeline_frame_part" / "part.json"


def test_the_shared_fixture_holds_in_python():
    cases = json.loads(PART.read_text(encoding="utf-8"))["cases"]
    assert len(cases) >= 10 and len({c["name"].split(",")[0] for c in cases}) >= 3
    for case in cases:
        state = case["before"]
        for at in case["splits"]:
            state, _ = ops.apply_op(state, {"op": "split", "at_frame": at})
        items = state["timelines"][0]["tracks"][0]["items"]
        assert [[i["duration_frames"], i["frame"]] for i in items] == case["clips"], case["name"]
        got_values, got_progress = [], []
        for item in items:
            for k in range(item["duration_frames"]):
                got_values.append([fm.values_at(item["frame"], k, item["duration_frames"])[key] for key in KEYS])
                p = fm.progress_of(item["frame"], k, item["duration_frames"])
                got_progress.append([p.numerator, p.denominator])
        assert got_values == case["values"], case["name"]
        assert got_progress == case["progress"], case["name"]
        assert [fm.rebase(i["frame"], i["duration_frames"]) for i in items] == case["rebased"], case["name"]
        for item, rebased in zip(items, case["rebased"]):  # a rebased part starts and ends where the part did
            d = item["duration_frames"]
            assert fm.values_at(rebased, 0, d) == fm.values_at(item["frame"], 0, d)
            assert fm.values_at(rebased, d - 1, d) == fm.values_at(item["frame"], d - 1, d)


def test_the_shared_fixture_holds_in_the_js_twin(tmp_path):
    node = shutil.which("node")
    assert node, "node is required for the JS twin"
    root = FIXTURES.parents[3]
    env = {**os.environ, "TMPDIR": str(tmp_path)}
    result = subprocess.run([node, str(root / "checks" / "timeline-frame-part.cjs")], capture_output=True, text=True, env=env, timeout=300)
    assert result.returncode == 0, result.stdout[-1500:] + result.stderr[-800:]
    assert "FAIL=0" in result.stdout and "FAIL:" not in result.stdout
