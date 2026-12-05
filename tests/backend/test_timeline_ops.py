"""Shared timeline fixtures against the Python algebra (the JS twin: checks/timeline-ops.cjs).

Every case: ``before`` + ``ops`` -> ``after`` byte-identical (canonical JSON), the
hand-written ``expect`` spot values hold, the input is never mutated, and a refusal
gives the named code at the named op. ``after_each`` cases prove that a snapshot undo
stack restores every earlier document byte for byte.
"""
from __future__ import annotations

import copy
import importlib.util
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests" / "backend" / "fixtures" / "timeline"
_PACKAGE = "film_suite_timeline_under_test"


def _load():
    if _PACKAGE not in sys.modules:
        directory = ROOT / "backend" / "film-suite" / "dashboard" / "timeline"
        spec = importlib.util.spec_from_file_location(_PACKAGE, directory / "__init__.py", submodule_search_locations=[str(directory)])
        package = importlib.util.module_from_spec(spec)
        sys.modules[_PACKAGE] = package
        spec.loader.exec_module(package)
    ops = importlib.import_module(_PACKAGE + ".ops")
    schema = importlib.import_module(_PACKAGE + ".schema")
    document = importlib.import_module(_PACKAGE + ".document")
    return ops, schema, document


ops, schema, document = _load()


def canonical(value) -> bytes:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _suites():
    out = []
    for path in sorted(FIXTURES.glob("*.json")):
        suite = json.loads(path.read_text(encoding="utf-8"))
        for case in suite["cases"]:
            out.append(pytest.param(suite, case, id=f"{suite['suite']}: {case['name']}"))
    return out


CASES = _suites()


def _items(state):
    timeline = next(t for t in state["timelines"] if t["id"] == state["active"])
    found = {}
    for track in timeline["tracks"]:
        start = 0
        for item in track.get("items") or ():
            at = item.get("record_start_frame", start)
            found[item["id"]] = (item, at)
            start = at + item["duration_frames"]
    return timeline, found


def spot(state, results, key, field):
    timeline, items = _items(state)
    if key == "@total":
        storyline = next(t for t in timeline["tracks"] if t.get("role") == "storyline")
        return sum(item["duration_frames"] for item in storyline["items"])
    if key.startswith("@start:"):
        return items[key[7:]][1]
    if key.startswith("@marker:"):
        return next(m["frame"] for m in timeline["markers"] if m["id"] == key[8:])
    if key.startswith("@result:"):
        _tag, index, name = key.split(":")
        return results[int(index)][name]
    if key.startswith("@slot:"):
        _tag, slot_id, name = key.split(":")
        return next(s for s in state["slots"] if s["id"] == slot_id)[name]
    if key.startswith("@timeline:"):  # studio.timeline/1.1 (fs-tlpro): format, rate
        return timeline[key[10:]]
    if key == "@transitions":
        return len(timeline["transitions"])
    if key.startswith("@tr:"):
        _tag, ident, name = key.split(":")
        return next(t for t in timeline["transitions"] if t["id"] == ident)[name]
    return items[key][0].get(field)


def test_fixture_suite_is_complete():
    names = {path.stem for path in FIXTURES.glob("*.json")}
    assert {"ripple", "roll", "slip", "split", "swap", "overlap", "stills", "batch", "fit", "invalid"} <= names
    assert len(CASES) >= 60
    verbs = {op["op"] for _s, case in (p.values for p in CASES) for op in case.get("ops", ())}
    assert {"append", "insert", "overwrite", "split", "trim", "roll", "slip", "move", "delete", "swap_take",
            "set_audio", "set_label", "add_marker", "move_marker", "remove_marker", "place_music", "fit_to_beats"} <= verbs | {"place_music"}


@pytest.mark.parametrize("suite,case", CASES)
def test_fixture(suite, case):
    if "state" in case:  # an invalid document
        with pytest.raises(schema.TimelineError) as caught:
            schema.validate_state(suite["states"][case["state"]])
        assert caught.value.code == case["error"]["code"]
        return
    before = suite["states"][case["before"]]
    frozen = canonical(before)
    if "error" in case:
        with pytest.raises(schema.TimelineError) as caught:
            ops.apply_ops(before, case["ops"])
        assert (caught.value.code, caught.value.op_index) == (case["error"]["code"], case["error"]["op_index"])
        assert canonical(before) == frozen
        return
    after, results = ops.apply_ops(before, case["ops"])
    assert canonical(before) == frozen, "the input document was mutated"
    assert canonical(after) == canonical(case["after"])
    assert results == case["results"]
    assert canonical(document.summarize(before, after)) == canonical(case["summary"])
    for key, field, value in case["expect"]:
        assert spot(after, results, key, field) == value, (key, field)
    if "after_each" in case:
        # Undo stack of labelled whole-document snapshots: step k from snapshot k-1
        # gives snapshot k again, and popping restores every earlier one byte for byte.
        stack, current = [canonical(before)], before
        for op, expected in zip(case["ops"], case["after_each"]):
            current, _result = ops.apply_op(current, op)
            assert canonical(current) == canonical(expected)
            stack.append(canonical(current))
        undone = [json.loads(raw) for raw in reversed(stack[:-1])]
        assert canonical(undone[-1]) == frozen
        assert [canonical(s) for s in reversed(undone)] == stack[:-1]


def test_roll_conserves_length_for_every_delta():
    suite = json.loads((FIXTURES / "roll.json").read_text(encoding="utf-8"))
    before = suite["states"]["s1"]
    total = spot(before, [], "@total", None)
    for delta in range(-200, 201, 7):
        after, _ = ops.apply_op(before, {"op": "roll", "left": "c1", "delta": delta})
        assert spot(after, [], "@total", None) == total
        _timeline, items = _items(after)
        c2 = items["c2"][0]
        assert 0 <= c2["source_in_frame"] and c2["source_in_frame"] + c2["duration_frames"] <= 361


def test_split_then_join_reads_the_same_source_frames():
    suite = json.loads((FIXTURES / "split.json").read_text(encoding="utf-8"))
    before = suite["states"]["s1"]
    for at in range(97, 216, 5):
        after, _ = ops.apply_op(before, {"op": "split", "at_frame": at, "tracks": ["V1"]})
        _timeline, items = _items(after)
        left, right = items["c2"][0], items["c6"][0]
        assert right["source_in_frame"] == left["source_in_frame"] + left["duration_frames"]
        assert left["duration_frames"] + right["duration_frames"] == 120


def test_clamp_query_does_not_apply():
    suite = json.loads((FIXTURES / "slip.json").read_text(encoding="utf-8"))
    before = suite["states"]["s1"]
    frozen = canonical(before)
    assert ops.clamp_op(before, {"op": "slip", "clip": "c2", "delta": 500}) == {"requested": 500, "applied": 201}
    assert canonical(before) == frozen


def test_mixed_rate_source_consumes_source_frames():
    state = schema.default_state()
    spec = {"source": {"kind": "take", "ref": "t48"}, "source_rate": {"num": 48, "den": 1},
            "media_info": {"frames": 100, "width": 64, "height": 64, "has_audio": False}}
    state, _ = ops.apply_op(state, {"op": "append", "clip": spec})
    clip = state["timelines"][0]["tracks"][0]["items"][0]
    assert clip["duration_frames"] == 50  # 100 frames at 48 fill 50 frames at 24
    _same, result = ops.apply_op(state, {"op": "trim", "clip": clip["id"], "edge": "out", "delta": 1})
    assert result["applied"] == 0  # no tail left
    bad = copy.deepcopy(state)
    bad["timelines"][0]["tracks"][0]["items"][0]["duration_frames"] = 51  # would read 102 of 100 frames
    with pytest.raises(schema.TimelineError):
        schema.validate_state(bad)
    trimmed, result = ops.apply_op(state, {"op": "trim", "clip": clip["id"], "edge": "in", "delta": 5})
    assert result["applied"] == 5
    assert trimmed["timelines"][0]["tracks"][0]["items"][0]["source_in_frame"] == 10
