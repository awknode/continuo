"""Speed curves and holds in OTIO and EDL (lane w7-export, item 3).

Both formats have one speed per clip. Read back from the written files:
- OTIO: a curve that is one speed over the clip is that ``LinearTimeWarp.1`` exactly, a pure hold is
  ``FreezeFrame.1``; a ramp is not in the OTIO core schema, so it is a ``LinearTimeWarp.1`` at its
  exact average speed with ``source_range`` as before (record duration, starting on source_in; a
  reversed one on its last frame), and the full key list in ``metadata["film_suite"]["speed_curve"]``
  (``exact`` false), and the package keeps a warning naming OTIO.
- EDL: M2 carries the one speed exactly (a hold 0.0); a ramp gets its average and the package keeps
  a warning naming EDL.
- The packages themselves (ffmpeg, the w6 speed fixture): an OTIO package of a ramp names OTIO and
  EDL, an FCPXML / FCP7 package only EDL (it holds the EDLs too), a film package none.
"""
from __future__ import annotations

import json
from fractions import Fraction

import pytest

from tests.backend.fixtures.timeline_export import curve_cut, support
from tests.backend.test_timeline_speed_export import FFMPEG, FFPROBE, RAMP, document, env  # noqa: F401

RATE = Fraction(24)
EXTRA = [  # a pure hold (the clip ends before the key that moves on) and a curve that is one speed
    {"id": "still", "label": "Still", "duration": 20, "source_in": 60, "keys": [curve_cut.K(0, 0), curve_cut.K(30, 100)]},
    {"id": "even", "label": "Even", "duration": 40, "source_in": 90, "keys": [curve_cut.K(0, 50, "step"), curve_cut.K(30, 50)]},
]


def _extra_items():
    out = []
    for e in EXTRA:
        out.append({"id": e["id"], "type": "clip", "duration_frames": e["duration"], "source": {"kind": "take", "ref": "take24"},
                    "source_in_frame": e["source_in"], "source_rate": {"num": 24, "den": 1}, "audio": "off", "enabled": True,
                    "label": e["label"], "note": "", "anchors": {"in": None, "out": None},
                    "retime": {"speed": {"num": 1, "den": 1}, "reverse": False, "sampling": "nearest", "curve": e["keys"]}})
    return out


@pytest.fixture(scope="module")
def cut(tmp_path_factory):
    root = tmp_path_factory.mktemp("curve-otio-edl")
    plan, remuxes = curve_cut.plan(root / "media", _extra_items())
    return {"plan": plan, "remuxes": remuxes, "root": root, "clips": {c.label: c for c in plan.storyline}}


def _average(clip) -> Fraction:
    q = clip.source_rate / RATE
    return support.submodule("model").speed_curve().position(clip.keys(), q, clip.duration) / (q * clip.duration)


def _otio(cut):
    otio = support.submodule("export_otio")
    doc = otio.build_otio(cut["plan"], cut["remuxes"], name="Curves")
    path = cut["root"] / "curves.otio"
    path.write_text(otio.dumps(doc), encoding="utf-8")
    return json.loads(path.read_text(encoding="utf-8")), path


def test_otio_one_speed_is_a_linear_time_warp_and_a_hold_a_freeze_frame(cut):
    doc, _path = _otio(cut)
    v1 = {c["name"]: c for c in doc["tracks"]["children"][0]["children"]}
    even, still = v1["Even"], v1["Still"]
    assert [e["OTIO_SCHEMA"] for e in even["effects"]] == ["LinearTimeWarp.1"] and even["effects"][0]["time_scalar"] == 0.5
    assert even["metadata"]["film_suite"]["exact"] is True
    assert [e["OTIO_SCHEMA"] for e in still["effects"]] == ["FreezeFrame.1"] and still["effects"][0]["time_scalar"] == 0.0
    assert still["source_range"]["start_time"]["value"] == 60 and still["metadata"]["film_suite"]["exact"] is True


@pytest.mark.parametrize("label", list(curve_cut.CLIPS))
def test_otio_a_ramp_is_its_average_speed_with_the_keys_in_metadata(cut, label):
    doc, _path = _otio(cut)
    clip = cut["clips"][label]
    node = {c["name"]: c for c in doc["tracks"]["children"][0]["children"]}[label]
    warp = node["effects"]
    assert [e["OTIO_SCHEMA"] for e in warp] == ["LinearTimeWarp.1"]
    sign = -1 if clip.retime.reverse else 1
    assert warp[0]["time_scalar"] == pytest.approx(sign * float(_average(clip)), abs=1e-12)
    assert node["metadata"]["film_suite"] == {"speed_curve": clip.keys(), "exact": False}
    # source_range exactly as before the lane: record duration at the cut rate, starting on source_in
    # (a reversed clip on its last frame).
    start = clip.source_in + (clip.source_frames_used(RATE) - 1 if clip.retime.reverse else 0)
    assert node["source_range"]["start_time"] == {"OTIO_SCHEMA": "RationalTime.1", "rate": float(clip.source_rate), "value": float(start)}
    assert node["source_range"]["duration"]["value"] == clip.duration and node["source_range"]["duration"]["rate"] == 24


def test_otio_validates(cut):
    _doc, path = _otio(cut)
    plan = cut["plan"]
    report = support.submodule("export_otio").validate_otio(path, rate=RATE, expected_storyline_clips=len(plan.storyline_clips),
                                                            expected_total_frames=plan.total_frames, expected_retimed=len(plan.storyline_clips))
    assert report["ok"], report["failures"]


def test_edl_m2_is_the_one_speed_or_the_ramps_average(cut):
    edl = support.submodule("export_edl")
    text = edl.build_edl(cut["plan"], cut["remuxes"], title="Curves")
    rows = [line.split() for line in text.splitlines() if line.startswith("M2")]
    by_reel_order = [float(r[2]) for r in rows]
    clips = cut["plan"].storyline
    want = []
    for clip in clips:
        q = clip.source_rate / RATE
        speed = {"Still": Fraction(0), "Even": Fraction(1, 2)}.get(clip.label, _average(clip))
        value = speed * q * 24 * (-1 if clip.retime.reverse else 1)
        want.append(round(float(value), 1))
    assert by_reel_order == want
    assert "Still" in [c.label for c in clips] and want[[c.label for c in clips].index("Still")] == 0.0
    report = edl.verify_edl(text, cut["plan"])
    assert report["ok"], report["failures"]


# --- the packages (ffmpeg) -------------------------------------------------------------------

def _ramp_plan(env):
    doc = document([("ramp", 30, 0, RAMP)])
    item = doc["state"]["timelines"][0]["tracks"][0]["items"][0]
    sc = support.submodule("model").speed_curve()
    item["duration_frames"] = sc.duration_for(RAMP["curve"], Fraction(1), 70)
    item["label"] = "Ramp"
    return env["pkg"].build_plan(doc, env["resolver"])


@pytest.mark.parametrize("kind, formats", [("otio", ["OTIO", "EDL"]), ("fcpxml", ["EDL"]), ("fcp7", ["EDL"]), ("edl", ["EDL"])])
def test_each_package_names_exactly_the_formats_it_cannot_carry(env, kind, formats):  # noqa: F811
    result = support.submodule("export_package").export_package(_ramp_plan(env), env["root"] / f"pkg-{kind}", kind,
                                                                ffmpeg=FFMPEG, ffprobe=FFPROBE)
    assert result.manifest["verification"]["ok"], result.manifest["verification"]
    notes = [w for w in result.manifest["warnings"] if "speed ramp" in w]
    assert [n.split()[0] for n in notes] == formats
    assert all("Ramp" in n and "1 clip(s)" in n and "100 %" not in n for n in notes)
    readme = (result.folder / "README.txt").read_text(encoding="utf-8")
    assert all(n in readme for n in notes)


def test_the_film_package_has_no_curve_warning(env):  # noqa: F811
    result = support.submodule("export_package").export_package(_ramp_plan(env), env["root"] / "pkg-film", "film",
                                                                ffmpeg=FFMPEG, ffprobe=FFPROBE)
    assert not [w for w in result.manifest["warnings"] if "speed ramp" in w]
