"""fs-tlpro: retime / freeze and transitions rendered frame-exactly and carried by every interchange kind.

The cut (fixtures/timeline_export/pro_cut.py) holds a 50 % clip, a reversed clip, a freeze, a 48 fps
take and three transitions (dissolve, dip to black, dip to white starting at the cut). The expected
picture of every record frame is written by hand from the clip numbers (pro_cut.expected), never
from the export's code: a source frame is compared byte for byte (lossless film), a transition
frame against the mix of the two hand-picked source frames (A (1 - w) + B w, w = (k + 1) / (D + 1),
dips through the colour) within 2 levels.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import xml.etree.ElementTree as ET
from fractions import Fraction

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import pro_cut, support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
W, H = 1280, 704


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlpro")
    sources = support.make_sources(FFMPEG, root / "media")
    sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, sha, FFPROBE)
    plan = pkg.build_plan(pro_cut.document(), resolver)
    packages = {}
    for kind in ("film", "fcpxml", "fcp7", "otio", "edl"):
        packages[kind] = support.submodule("export_package").export_package(
            plan, root / "out", kind, ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
    return {"pkg": pkg, "root": root, "sources": sources, "plan": plan, "resolver": resolver, "packages": packages}


def _film(env):
    result = env["packages"]["film"]
    return result.folder / result.manifest["files"]["film"]["name"]


def _source_frames(env, ref: str, indices: list[int]) -> dict[int, np.ndarray]:
    """Source frames conformed to the sequence format by the fit chain (independent of the export)."""
    path = env["sources"][ref]
    wanted = sorted(set(indices))
    expr = "+".join(f"eq(n\\,{i})" for i in wanted)
    proc = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-vf",
                           f"select='{expr}',scale={W}:{H}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,"
                           f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p",
                           "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"], capture_output=True, check=True)
    size = W * H * 3 // 2
    data = np.frombuffer(proc.stdout, np.uint8).reshape(-1, size)
    return {index: data[n] for n, index in enumerate(wanted)}


def _film_frames(env) -> np.ndarray:
    proc = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(_film(env)), "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"],
                          capture_output=True, check=True)
    return np.frombuffer(proc.stdout, np.uint8).reshape(-1, W * H * 3 // 2)


def _planes_mix(kind: str, k: int, d: int, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    w = (k + 1) / (d + 1)
    a, b = a.astype(np.float64), b.astype(np.float64)
    if kind == "dissolve":
        return a * (1 - w) + b * w
    y = W * H
    colour = np.empty_like(a)
    luma = 16 if kind == "dip_black" else 235
    colour[:y], colour[y:] = luma, 128
    return a * (1 - 2 * w) + colour * 2 * w if w <= 0.5 else colour * (2 - 2 * w) + b * (2 * w - 1)


def test_film_has_exactly_the_storyline_frame_count(env):
    assert env["plan"].total_frames == 106
    assert env["packages"]["film"].manifest["files"]["film"]["frames"] == 106
    assert len(_film_frames(env)) == 106


def test_every_record_frame_shows_the_hand_computed_picture(env):
    film = _film_frames(env)
    wanted: dict[str, list[int]] = {}
    plan_rows = [pro_cut.expected(f) for f in range(106)]
    for row in plan_rows:
        refs = [row[1:3]] if row[0] == "src" else [row[4], row[5]]
        for ref, n in refs:
            wanted.setdefault(ref, []).append(n)
    sources = {ref: _source_frames(env, ref, idx) for ref, idx in wanted.items()}
    exact = mixed = 0
    for frame, row in enumerate(plan_rows):
        if row[0] == "src":
            assert np.array_equal(film[frame], sources[row[1]][row[2]]), f"record frame {frame} is not {row[1]} frame {row[2]}"
            exact += 1
        else:
            _tag, kind, k, d, (ra, na), (rb, nb) = row
            want = _planes_mix(kind, k, d, sources[ra][na], sources[rb][nb])
            diff = np.abs(film[frame].astype(np.float64) - want)
            assert diff.mean() < 1.0 and np.percentile(diff, 99.9) <= 3, f"record frame {frame} ({kind} {k}/{d}) mean {diff.mean():.2f}"
            mixed += 1
    assert (exact, mixed) == (88, 18)


def test_the_50_percent_clip_holds_each_source_frame_for_two_record_frames(env):
    film = _film_frames(env)
    for k in range(0, 26, 2):
        assert np.array_equal(film[k], film[k + 1])
        assert not np.array_equal(film[k + 1], film[k + 2])


def test_freeze_holds_one_frame(env):
    film = _film_frames(env)
    for k in range(51, 59):  # f1 body (50..58) after x1 and before x2
        assert np.array_equal(film[k], film[50])


def test_dip_to_black_passes_through_black(env):
    film = _film_frames(env)
    # x2 (59..64, D = 6): w = 3/7 at frame 61 and 4/7 at 62 are the frames nearest the colour.
    luma = [film[f][: W * H].astype(np.float64).mean() for f in range(57, 67)]
    assert min(luma[2:8]) < 16 + 0.3 * (min(luma[0], luma[-1]) - 16)


def test_manifest_names_the_retimes(env):
    rows = {row["id"]: row for row in env["packages"]["film"].manifest["clips"]}
    assert rows["r1"]["retime"] == {"speed": {"num": 1, "den": 2}, "reverse": False, "sampling": "nearest", "freeze": False}
    assert rows["r2"]["retime"]["reverse"] is True
    assert rows["f1"]["retime"]["freeze"] is True


# --- interchange: each kind writes and its verifier reads back the retimes and transitions -------

def test_fcpxml_carries_timemaps_and_transitions_and_its_verifier_passes(env):
    package = env["packages"]["fcpxml"]
    report = package.manifest["verification"]
    assert report["ok"] and report["transitions"] == 3 and report["retimed_clips"] == 3 and report["dtd_valid"]
    root = ET.parse(package.folder / package.manifest["files"]["fcpxml"]["name"]).getroot()
    spine = root.find("./library/event/project/sequence/spine")
    tags = [node.tag for node in spine]
    assert tags == ["asset-clip", "transition", "asset-clip", "asset-clip", "transition", "asset-clip", "transition", "asset-clip"]
    transitions = [node for node in spine if node.tag == "transition"]
    # x1: cut at 30, 4 before -> offset 86400 + 26 frames; x3 starts at the cut 86.
    assert [t.attrib["offset"] for t in transitions] == ["86426/24s", "86459/24s", "86486/24s"]
    assert [t.attrib["duration"] for t in transitions] == ["8/24s", "6/24s", "4/24s"]
    assert [t.attrib["name"] for t in transitions] == ["Cross Dissolve", "Dip to Black", "Dip to White"]
    maps = {node.attrib["name"]: node.find("timeMap") for node in spine if node.tag == "asset-clip"}
    assert maps["Slow"].attrib["frameSampling"] == "floor"
    assert [(p.attrib["time"], p.attrib["value"]) for p in maps["Slow"]] == [("0s", "0s"), ("25/3s", "25/6s")]
    assert [(p.attrib["time"], p.attrib["value"]) for p in maps["Back"]] == [("0s", "25/6s"), ("25/6s", "0s")]
    assert maps["Hold"] is not None and maps["Fast"] is None
    slow = next(node for node in spine if node.attrib.get("name") == "Slow")
    assert slow.attrib["start"] == "5/6s"  # in 10 at 24 fps = 5/12 s, over speed 1/2


def test_fcpxml_verifier_refuses_a_transition_without_handles(env, tmp_path):
    package = env["packages"]["fcpxml"]
    text = (package.folder / package.manifest["files"]["fcpxml"]["name"]).read_text(encoding="utf-8")
    broken = tmp_path / "x.fcpxml"
    # A transition longer than the clip after it does not lie inside its two clips.
    broken.write_text(text.replace('offset="86426/24s" duration="8/24s"', 'offset="86426/24s" duration="400s"'), encoding="utf-8")
    verify = support.submodule("export_verify").verify
    report = verify(broken, ffprobe=FFPROBE, expected_spine_clips=5, expected_music_clips=0, decode=False,
                    expected_transitions=3, expected_retimed=3)
    assert not report["ok"] and any("transition" in f for f in report["failures"])


def test_fcp7_carries_time_remap_and_transitionitems(env):
    package = env["packages"]["fcp7"]
    report = package.manifest["verification"]
    assert report["ok"] and report["transitions"] == 3 and report["retimed_clips"] == 3
    root = ET.parse(package.folder / package.manifest["files"]["fcp7"]["name"]).getroot()
    v1 = root.find("sequence/media/video/track")
    items = [(n.tag, n.findtext("start"), n.findtext("end")) for n in v1 if n.tag in ("clipitem", "transitionitem")]
    assert items == [("clipitem", "0", "30"), ("transitionitem", "26", "34"), ("clipitem", "30", "50"), ("clipitem", "50", "62"),
                     ("transitionitem", "59", "65"), ("clipitem", "62", "86"), ("transitionitem", "86", "90"), ("clipitem", "86", "106")]
    alignments = [n.findtext("alignment") for n in v1.findall("transitionitem")]
    assert alignments == ["center", "center", "start-black"]
    slow = v1.findall("clipitem")[0]
    params = {p.findtext("parameterid"): p.findtext("value") for p in slow.findall("filter/effect/parameter")}
    assert params["speed"] == "50" and params["reverse"] == "FALSE"
    assert int(slow.findtext("out")) - int(slow.findtext("in")) == 15


def test_otio_carries_time_warps_and_transitions(env):
    package = env["packages"]["otio"]
    report = package.manifest["verification"]
    assert report["ok"] and report["transitions"] == 3 and report["retimed_clips"] == 3
    doc = json.loads((package.folder / package.manifest["files"]["otio"]["name"]).read_text(encoding="utf-8"))
    v1 = doc["tracks"]["children"][0]["children"]
    assert [c["OTIO_SCHEMA"] for c in v1] == ["Clip.2", "Transition.1", "Clip.2", "Clip.2", "Transition.1", "Clip.2", "Transition.1", "Clip.2"]
    assert [c["effects"][0]["OTIO_SCHEMA"] for c in v1 if c["OTIO_SCHEMA"] == "Clip.2" and c["effects"]] == ["LinearTimeWarp.1", "LinearTimeWarp.1", "FreezeFrame.1"]
    assert v1[0]["effects"][0]["time_scalar"] == 0.5 and v1[2]["effects"][0]["time_scalar"] == -1.0
    assert v1[2]["source_range"]["start_time"]["value"] == 69.0  # reversed: starts on its last frame
    assert [(t["in_offset"]["value"], t["out_offset"]["value"]) for t in v1 if t["OTIO_SCHEMA"] == "Transition.1"] == [(4.0, 4.0), (3.0, 3.0), (0.0, 4.0)]
    # Track 1 still lasts the storyline: transitions take no time in OTIO.
    assert Fraction(report["tracks"]["V1"]) == Fraction(106, 24)


def test_edl_carries_m2_and_dissolve_events(env):
    package = env["packages"]["edl"]
    report = package.manifest["verification"]
    assert report["ok"] and report["dissolve_events"] == 5 and report["m2"] >= 3
    text = (package.folder / package.manifest["files"]["edl"]["name"]).read_text(encoding="utf-8")
    m2 = [line.split() for line in text.splitlines() if line.startswith("M2")]
    # r1 50 % (its event and its zero-length cut at the dissolve), r2 reversed 100 %, f1 freeze (event + cut).
    assert [row[2] for row in m2] == ["12.0", "12.0", "-24.0", "0.0", "0.0"]
    events = [line.split() for line in text.splitlines() if len(line.split()) >= 8 and line.split()[0].isdigit()]
    # r2 (reversed) enters with the dissolve 4 frames early: it shows 73 first (69 + 4 in its source tail).
    assert events[2][3:5] == ["D", "008"] and events[2][5] == "00:00:03:01" and events[2][7] == "01:00:01:02"
    d_lines = [line.split() for line in text.splitlines() if len(line.split()) > 4 and line.split()[3] == "D"]
    assert [row[4] for row in d_lines] == ["008", "003", "003", "002", "002"]


def test_a_cut_without_retimes_or_transitions_exports_the_1_0_bytes(env):
    """A 1.0 document's interchange text and film argv are unchanged (golden of d8bdfe8)."""
    import sys
    out = env["root"] / "golden.json"
    subprocess.run([sys.executable, str(support.HERE / "golden_no_sound.py"), str(support.REPO), str(out)], check=True)
    golden = support.golden_no_sound()
    assert json.loads(out.read_text(encoding="utf-8")) == golden
