"""Speed curves and holds in FCP7 XML (lane w7-export, item 2).

The ``Time Remap`` filter of every curved fixture clip (tests/backend/fixtures/timeline_export/
curve_cut.py: ramp, hold, step, smooth, reverse, a ramp from the asset's first frame, a 48 fps clip
that ends on the asset's last frame) is read back by an independent reader: variable speed on, the
``graphdict`` keyframes (``when`` = record frame in the clipitem, ``value`` = media frame at the
sequence timebase, straight lines between keys as FCP7 draws them). The source frame it shows at
EVERY record frame must equal ``speed_curve.source_map`` (the one mapping the film follows): FCP7
can represent every ease here because ``value`` may be fractional and the graph has a key per
record frame, so a step, a smooth ramp and a hold are all exact on frames (between frames FCP7's
straight line stays within 1 source frame of the exact position). FCP7 then needs no warning.
The package verifier (export_verify_fcp7) reads the graph too and refuses a broken one.
"""
from __future__ import annotations

import xml.etree.ElementTree as ET
from fractions import Fraction
from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import curve_cut, support

RATE = Fraction(24)


def remap_of(item: ET.Element) -> dict:
    for effect in item.findall("filter/effect"):
        if effect.findtext("effectid") == "timeremap":
            params = {p.findtext("parameterid"): p for p in effect.findall("parameter")}
            graph = [(int(k.findtext("when")), Fraction(k.findtext("value"))) for k in params["graphdict"].findall("keyframe")]
            return {"variable": params["variablespeed"].findtext("value") == "1", "speed": Fraction(params["speed"].findtext("value")),
                    "reverse": params["reverse"].findtext("value") == "TRUE", "blend": params["frameblending"].findtext("value") == "TRUE",
                    "graph": graph}
    raise AssertionError("no Time Remap filter")


def value_at(graph, when: Fraction) -> Fraction:
    for (w0, v0), (w1, v1) in zip(graph, graph[1:]):
        if w0 <= when <= w1:
            return v0 + (v1 - v0) * (when - w0) / (w1 - w0)
    raise AssertionError(f"when {when} outside the graph {graph[0][0]}..{graph[-1][0]}")


def shown(value: Fraction, q: Fraction, reverse: bool) -> int:
    s = value * q  # media frames at the source's own rate
    return (-(-s.numerator // s.denominator) - 1) if reverse else s.numerator // s.denominator


@pytest.fixture(scope="module")
def written(tmp_path_factory):
    root = tmp_path_factory.mktemp("curve-fcp7")
    plan, remuxes = curve_cut.plan(root / "media")
    doc = support.submodule("export_fcp7").build_fcp7(plan, remuxes, name="Curves")
    path = root / "curves.xml"
    path.write_text(doc.text, encoding="utf-8")
    items = {i.findtext("name"): i for i in ET.fromstring(doc.text).find("sequence/media/video/track").findall("clipitem")}
    return {"plan": plan, "doc": doc, "path": path, "items": items, "clips": {c.label: c for c in plan.storyline}}


@pytest.mark.parametrize("label", list(curve_cut.CLIPS))
def test_the_graph_shows_the_mapped_source_frame_at_every_record_frame(written, label):
    clip, item = written["clips"][label], written["items"][label]
    remap = remap_of(item)
    assert remap["variable"] and remap["reverse"] == clip.retime.reverse
    q = clip.source_rate / RATE
    got = [shown(value_at(remap["graph"], Fraction(k)), q, clip.retime.reverse) for k in range(clip.duration)]
    want = curve_cut.expected(clip)
    off = [(k, g, w) for k, (g, w) in enumerate(zip(got, want)) if g != w]
    assert not off, f"{label}: {len(off)} of {clip.duration} record frames off the mapping (k, graph, mapping): {off[:8]}"
    assert [w for w, _v in remap["graph"]][0] == 0 and remap["graph"][-1][0] == clip.duration  # FCP7: 0 .. clipitem length
    assert int(item.findtext("end")) - int(item.findtext("start")) == clip.duration


@pytest.mark.parametrize("label", list(curve_cut.CLIPS))
def test_every_key_is_exact_and_in_out_span_the_graph(written, label):
    sc = support.submodule("model").speed_curve()
    clip, item = written["clips"][label], written["items"][label]
    graph = dict(remap_of(item)["graph"])
    q = clip.source_rate / RATE
    end = clip.source_in + clip.source_frames_used(RATE)
    for key in clip.keys():
        p = sc.position(clip.keys(), q, key["frame"])
        exact = ((end - p) if clip.retime.reverse else (clip.source_in + p)) / q
        assert abs(graph[key["frame"]] - exact) < Fraction(1, 10 ** 9), (label, key, graph[key["frame"]], exact)
    lo, hi = min(graph.values()), max(graph.values())
    assert int(item.findtext("in")) <= lo and hi <= int(item.findtext("out")) <= int(item.findtext("duration"))


def test_between_frames_the_straight_graph_stays_within_one_source_frame(written):
    sc = support.submodule("model").speed_curve()
    for label in ("Smooth", "Tail", "Ramp"):
        clip = written["clips"][label]
        graph, q = remap_of(written["items"][label])["graph"], clip.source_rate / RATE
        for k in range(clip.duration):
            x = k + Fraction(1, 2)
            assert abs(value_at(graph, x) * q - (clip.source_in + sc.position(clip.keys(), q, x))) <= 1, (label, x)


def test_a_hold_is_one_value_and_a_step_is_a_corner(written):
    hold = dict(remap_of(written["items"]["Hold"])["graph"])
    assert len({hold[w] for w in range(10, 23)}) == 1 and hold[10] == 130  # source 120 + P(10) = 10
    step = dict(remap_of(written["items"]["Step"])["graph"])
    slopes = [step[w + 1] - step[w] for w in range(0, 24)]
    assert set(slopes[:16]) == {Fraction(1, 2)} and set(slopes[16:24]) == {2}  # 50 % then 200 %, no jump


def test_speed_is_the_average_for_readers_without_the_graph(written):
    """Premiere imports a keyframed speed as one constant speed keeping the clip's duration and its
    average speed: that is what ``speed`` carries."""
    for label, clip in written["clips"].items():
        q = clip.source_rate / RATE
        average = support.submodule("model").speed_curve().position(clip.keys(), q, clip.duration) / (q * clip.duration)
        assert abs(remap_of(written["items"][label])["speed"] - average * 100) < Fraction(1, 10 ** 3), label  # 6 significant digits, as the constant speed is written


def test_frame_blending_follows_sampling(written):
    assert remap_of(written["items"]["Hold"])["blend"] and remap_of(written["items"]["Smooth"])["blend"]
    assert not remap_of(written["items"]["Ramp"])["blend"]


def _verify(path: Path, doc):
    return support.submodule("export_verify_fcp7").verify_fcp7(
        path, ffprobe=Path("ffprobe"), rate=RATE, expected_storyline_clips=doc.expected_storyline_clips,
        expected_music_clips=0, decode=False, expected_transitions=0, expected_retimed=doc.expected_retimed)


def test_the_package_verifier_reads_the_graph(written, tmp_path):
    report = _verify(written["path"], written["doc"])
    assert report["ok"], report["failures"]
    assert report["retimed_clips"] == len(curve_cut.CLIPS)
    # A graph that ends before the clip does is refused.
    text = written["path"].read_text(encoding="utf-8")
    item = written["items"]["Ramp"]
    last = remap_of(item)["graph"][-1]
    broken = tmp_path / "broken.xml"
    needle = f"<when>{last[0]}</when>"
    assert needle in text
    broken.write_text(text.replace(needle, f"<when>{last[0] + 40}</when>", 1), encoding="utf-8")
    bad = _verify(broken, written["doc"])
    assert not bad["ok"] and any("graphdict" in f for f in bad["failures"]), bad["failures"]
