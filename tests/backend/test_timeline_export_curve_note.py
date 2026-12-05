"""Speed curves in the package warnings (lanes w6-tempo, w7-export).

SPEC CHANGE (lane w7-export): until w7 every curved clip was named once with "the NLE files write
them at 100 %". Now FCPXML (timeMap) and FCP7 XML (Time Remap graph) carry every curve exactly
(test_timeline_export_curve_fcpxml / _fcp7), so ``curve_warnings`` names exactly the formats that
cannot carry a clip's curve: OTIO and EDL, which have one speed per clip. A curve that IS one speed
over the clip (or a pure hold) is exact there too and is named by no format. A package names only
the formats it writes (every non-film package also holds the EDLs). As strict as before: the count,
the names in, the names out, and now the format and its reason per warning.
"""
from fractions import Fraction
from types import SimpleNamespace

import pytest

from tests.backend.fixtures.timeline_export import support


def _model():
    support.load_package()
    return support.submodule("export_package"), support.submodule("model")


def _plan(retimes, durations=None):
    model = support.submodule("model")
    clips = [model.PlanClip(f"c_{i}", "clip", "V1", 0, (durations or {}).get(i, 24), source_rate=Fraction(24), label=f"Take {i}", retime=r)
             for i, r in enumerate(retimes, 1)]
    return SimpleNamespace(storyline=clips, overlays=[], rate=Fraction(24))


def _curve(*keys, reverse=False):
    model = support.submodule("model")
    return model.PlanRetime(speed=Fraction(1), reverse=reverse, sampling="flow",
                            curve=tuple({"frame": f, "percent": p, "ease": e} for f, p, e in keys))


RAMP = ((0, 100, "linear"), (12, 25, "linear"))


def test_a_ramp_is_named_by_otio_and_edl_only():
    exporter, model = _model()
    constant = model.PlanRetime(speed=Fraction(1, 2), reverse=False, sampling="flow")
    notes = exporter.curve_warnings(_plan([_curve(*RAMP), constant, None]))
    assert len(notes) == 2
    otio, edl = notes
    assert otio.startswith("OTIO cannot carry a speed ramp") and "one speed per clip" in otio and "custom metadata" in otio
    assert "LinearTimeWarp" not in otio and "film_suite.speed_curve" not in otio
    assert edl.startswith("EDL cannot carry a speed ramp") and "M2" in edl
    for note in notes:
        assert "1 clip(s)" in note and "Take 1" in note and "Take 2" not in note and "Take 3" not in note
        assert "average speed" in note and "FCPXML and FCP7 XML carry the ramp exactly" in note
        assert "100 %" not in note  # nothing is written at 100 % any more
    assert not any(note.startswith(("FCPXML", "FCP7")) for note in notes)


def test_a_package_names_only_the_formats_it_writes():
    exporter, _model_ = _model()
    plan = _plan([_curve(*RAMP)])
    assert [n.split()[0] for n in exporter.curve_warnings(plan, "otio")] == ["OTIO", "EDL"]
    for kind in ("fcpxml", "fcp7", "edl"):
        assert [n.split()[0] for n in exporter.curve_warnings(plan, kind)] == ["EDL"], kind
    assert exporter.curve_warnings(plan, "film") == []


@pytest.mark.parametrize("keys", [
    ((0, 0, "linear"), (10, 0, "linear"), (24, 0, "linear")),  # never valid as a document, but a run of holds is one speed
    ((0, 50, "step"), (12, 50, "linear")),  # two keys, one speed
    ((0, 300, "step"), (30, 50, "linear")),  # the clip ends before the step: one speed over the clip
], ids=["holds", "one-speed", "ends-before-the-ramp"])
def test_a_curve_that_is_one_speed_over_the_clip_is_named_by_no_format(keys):
    exporter, _model_ = _model()
    assert exporter.curve_warnings(_plan([_curve(*keys)])) == []


def test_a_hold_and_a_step_change_are_ramps_for_one_speed_formats():
    exporter, _model_ = _model()
    hold = _curve((0, 100, "linear"), (6, 0, "linear"), (12, 100, "linear"))
    step = _curve((0, 50, "step"), (12, 200, "linear"))
    notes = exporter.curve_warnings(_plan([hold, step]))
    assert len(notes) == 2 and all("2 clip(s)" in n and "Take 1, Take 2" in n for n in notes)


def test_no_curve_no_note():
    exporter, model = _model()
    constant = model.PlanRetime(speed=Fraction(2), reverse=False, sampling="nearest")
    assert exporter.curve_warnings(_plan([constant, None])) == []
