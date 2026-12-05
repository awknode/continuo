"""Speed curves and holds (lane w6-tempo, item 1): the one mapping (speed_curve.py) and its verbs.

The shared fixtures (fixtures/timeline/speed.json, hand numbers in speed_cases.py) run in
test_timeline_ops.py and in checks/timeline-ops.cjs (the JS twin); this file checks the mapping's
properties over many curves, that old documents read byte-identically, and the agent surface.
"""
from __future__ import annotations

import copy
import importlib
import importlib.util
import json
import random
import sys
from fractions import Fraction
from pathlib import Path

import pytest

from tests.backend.test_timeline_ops import ops, schema  # the timeline package loaded by path (no sys.path change)

ROOT = Path(__file__).resolve().parents[2]
sc = importlib.import_module(ops.__name__.rsplit(".", 1)[0] + ".speed_curve")


def _build_fixtures():
    """build_fixtures.py on the package under test (it imports ``timeline`` itself: give it that name)."""
    name = "film_suite_timeline_build_fixtures"
    if name in sys.modules:
        return sys.modules[name]
    package = sys.modules[ops.__name__.rsplit(".", 1)[0]]
    saved = {k: sys.modules.get(k) for k in ("timeline", "timeline.ops", "timeline.schema", "timeline.document")}
    path = ROOT / "tests" / "backend" / "fixtures" / "timeline" / "build_fixtures.py"
    source = path.read_text(encoding="utf-8").replace("sys.path.insert(0, ", "(lambda *_: None)(0, ")
    module = importlib.util.module_from_spec(importlib.util.spec_from_loader(name, loader=None))
    module.__file__ = str(path)
    try:
        sys.modules.update({"timeline": package, "timeline.ops": ops, "timeline.schema": schema,
                            "timeline.document": importlib.import_module(package.__name__ + ".document")})
        exec(compile(source, str(path), "exec"), module.__dict__)
    finally:
        for key, value in saved.items():
            if value is None:
                sys.modules.pop(key, None)
            else:
                sys.modules[key] = value
    sys.modules[name] = module
    return module


bf = _build_fixtures()

RATE = {"num": 24, "den": 1}
VERBS = ("set_speed_curve", "add_speed_key", "move_speed_key", "remove_speed_key", "add_hold", "snap_speed_key")


def _clip(state, ident="c2"):
    return next(i for t in state["timelines"][0]["tracks"] for i in t["items"] if i["id"] == ident)


def _random_keys(rng, length):
    frames = sorted(rng.sample(range(1, length), rng.randint(1, 5)))
    keys = [{"frame": 0, "percent": rng.choice([25, 50, 100, 150, 300]), "ease": rng.choice(sc.EASES)}]
    for f in frames:
        keys.append({"frame": f, "percent": rng.choice([0, 10, 50, 100, 200, 400]), "ease": rng.choice(sc.EASES)})
    if keys[-1]["percent"] == 0:
        keys[-1]["percent"] = 80
    return keys


@pytest.mark.parametrize("seed", range(40))
def test_mapping_is_monotonic_exact_at_keys_and_reads_the_source_range(seed):
    rng = random.Random(seed)
    q = rng.choice([Fraction(1), Fraction(2), Fraction(1001, 1000), Fraction(25, 24)])
    keys = _random_keys(rng, 120)
    duration = keys[-1]["frame"] + rng.randint(1, 60)
    p = [sc.position(keys, q, k) for k in range(duration + 1)]
    assert all(b >= a for a, b in zip(p, p[1:])), "the source position never runs backwards"
    shown = sc.offsets(keys, q, 0, duration)
    assert shown == [int(x.numerator // x.denominator) for x in p[:-1]]
    assert all(b - a >= 0 for a, b in zip(shown, shown[1:]))
    # At every key the position is the hand integral of the segments before it.
    for i, key in enumerate(keys):
        hand = Fraction(0)
        for a, b in zip(keys[:i], keys[1:i + 1]):
            length = b["frame"] - a["frame"]
            pa, pb = Fraction(a["percent"]), Fraction(b["percent"])
            if a["ease"] == "step" or pa == 0 or pb == 0 or pa == pb:
                hand += pa * length
            else:  # linear and smoothstep both average the two speeds over the segment
                hand += (pa + pb) / 2 * length
        assert sc.position(keys, q, key["frame"]) == hand * q / 100, (i, key)
    # The clip reads exactly ceil(P(duration)) source frames and its length is the longest that fits.
    frames = sc.source_frames(keys, q, duration)
    d = sc.duration_for(keys, q, frames)
    assert sc.position(keys, q, d) <= frames < sc.position(keys, q, d + 1)
    assert d >= duration


def test_a_hold_shows_one_source_frame_for_its_length():
    item = _clip(ops.apply_op(bf.base(), {"op": "add_hold", "clip": "c2", "frame": 24, "duration_frames": 12})[0])
    shown = sc.source_map(item, RATE)
    # Frame 24 shows source 64 as before and the hold adds 12 more of it: 13 in a row, the clip 12 longer.
    assert shown[23] == 63 and shown[24:37] == [64] * 13 and shown[37] == 65
    assert len(shown) == 132 and shown[-1] == 40 + 120 - 1


def test_constant_speed_is_the_one_key_curve():
    item = _clip(ops.apply_op(bf.base(), {"op": "set_retime", "clip": "c2", "percent": 50})[0])
    assert "curve" not in item["retime"]
    keyed = copy.deepcopy(item)
    keyed["retime"]["curve"] = [{"frame": 0, "percent": 50, "ease": "linear"}, {"frame": 100, "percent": 50, "ease": "linear"}]
    assert sc.source_map(item, RATE) == sc.source_map(keyed, RATE)
    # set_speed_curve with one speed stores the constant form (no curve), byte for byte as set_retime.
    one = ops.apply_op(bf.base(), {"op": "set_speed_curve", "clip": "c2", "keys": [{"frame": 0, "percent": 50}]})[0]
    two = ops.apply_op(bf.base(), {"op": "set_retime", "clip": "c2", "percent": 50})[0]
    assert json.dumps(one, sort_keys=True) == json.dumps(two, sort_keys=True)


def test_old_documents_read_and_write_byte_identically():
    """Every committed fixture state without a curve validates and round-trips unchanged, and a 1.1
    document's schema stays what it was (a curve is additive inside retime)."""
    fixtures = ROOT / "tests" / "backend" / "fixtures" / "timeline"
    seen = 0
    for path in sorted(fixtures.glob("*.json")):
        if path.stem == "speed":
            continue
        for state in json.loads(path.read_text(encoding="utf-8"))["states"].values():
            raw = json.dumps(state, sort_keys=True)
            try:
                schema.validate_state(state)
            except schema.TimelineError:
                continue  # the invalid suite
            assert json.dumps(state, sort_keys=True) == raw
            seen += 1
    assert seen > 40
    b = bf.base()
    assert schema.schema_of(b) == schema.SCHEMA
    slow = ops.apply_op(b, {"op": "set_retime", "clip": "c2", "percent": 50})[0]
    assert _clip(slow)["retime"] == {"speed": {"num": 1, "den": 2}, "reverse": False, "sampling": "flow"}


def test_the_export_plan_reads_the_same_mapping():
    """timeline_export.model.PlanClip.source_frame_at = speed_curve.source_map (one mapping)."""
    from tests.backend.fixtures.timeline_export import support
    pkg = support.load_package()
    model = support.submodule("model")
    state = ops.apply_op(bf.base(), {"op": "set_speed_curve", "clip": "c2",
                                     "keys": [{"frame": 0, "percent": 100}, {"frame": 30, "percent": 0},
                                              {"frame": 42, "percent": 40, "ease": "smooth"}, {"frame": 80, "percent": 250}]})[0]
    item = _clip(state)
    retime = model._retime(item["retime"], "c2")
    clip = model.PlanClip("c2", "clip", "V1", 0, item["duration_frames"], source_in=40, source_rate=Fraction(24),
                          retime=retime)
    assert [clip.source_frame_at(k, Fraction(24)) for k in range(item["duration_frames"])] == sc.source_map(item, RATE)
    assert clip.source_frames_used(Fraction(24)) == schema.clip_source_frames(item, RATE)
    del pkg


def test_the_agent_apply_tool_names_the_speed_verbs():
    text = (ROOT / "backend" / "film-suite" / "agent_tools.py").read_text(encoding="utf-8")
    row = next(line for line in text.splitlines() if '"continuo_timeline_apply"' in line)
    listed = row.split("expected_revision: ", 1)[1].split(".", 1)[0]
    for verb in VERBS:
        assert verb in [v.strip() for v in listed.split(",")], verb
        assert verb in ops.OPS
