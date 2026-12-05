"""Lane w46-d (issue #4): a picture clip's own framing reaches the film (frame_chain.py).

CPU ffmpeg only, pytest temp folders. Pictures: a 1080x1920 portrait still and a 960x960 square still in a
1920x1080 cut, made here with a grey body and a white mark.

* Fill on one clip: no black bars on it; the Fit clip beside it keeps its pillarbox bars.
* zoom 1500, x 250, y -100 on the square still moves its mark to the expected pixel (within one pixel).
* A smooth push-in 1000 -> 1080 over 48 frames: the film keeps 48 frames for the clip, the picture's width rises
  monotonically from the fitted width to 108 % of it (within half a pixel per frame), its frame-to-frame centre
  step departs from the ideal path by at most 0.25 px, and file_qc's freezedetect finds no held picture on it
  (the "picture holds" of the issue); the same still without a move IS reported as held.
* A range export from the middle of a push-in continues the whole clip's move (it does not restart it).
* A clip without ``frame`` gets the cut-wide chain unchanged (the golden argv tests stay as they are).
* Interchange (item 4): FCPXML writes a clip's own fit (adjust-conform fill on that clip only, DTD-valid); OTIO keeps
  the whole frame in metadata film_suite.frame; each package names, per format, the clips whose zoom, position or
  move it does not carry (FCPXML, FCP7 XML, OTIO, EDL), and a cut without framing gets no such warning.
"""
from __future__ import annotations

import importlib.util
import json
import xml.etree.ElementTree as ET
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path, repository_root

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
W, H, D = 1920, 1080, 48
GREY = 0x80


def _run(*args: str) -> None:
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=300)


def _clip(ident, ref, frame=None, duration=D):
    item = {"id": ident, "type": "clip", "duration_frames": duration, "source": {"kind": "picture", "ref": ref},
            "source_in_frame": 0, "audio": "off", "enabled": True, "label": ident, "note": ""}
    if frame is not None:
        item["frame"] = frame
    return item


def _doc(items, fit="fit"):
    tl = {"id": "tl", "name": "Frames", "rate": {"num": 24, "den": 1}, "format": {"width": W, "height": H, "fit": fit},
          "start_tc_frame": 0, "transitions": [], "markers": [],
          "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": items}]}
    return {"schema": "studio.timeline/1.1", "state": {"active": "tl", "timelines": [tl], "slots": []}}


PUSH = {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 0, "y": 0, "ease": "smooth"}}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlframe")
    media = root / "media"
    media.mkdir()
    portrait, square = media / "portrait.png", media / "square.png"
    _run("-f", "lavfi", "-i", f"color=c=0x{GREY:02x}{GREY:02x}{GREY:02x}:s=1080x1920,drawbox=x=500:y=900:w=80:h=120:c=white:t=fill",
         "-frames:v", "1", str(portrait))
    _run("-f", "lavfi", "-i", f"color=c=0x{GREY:02x}{GREY:02x}{GREY:02x}:s=960x960,drawbox=x=470:y=470:w=20:h=20:c=white:t=fill",
         "-frames:v", "1", str(square))
    resolver_module = support.submodule("resolver")
    infos = {ref: resolver_module.probe_source(FFPROBE, path) for ref, path in {"imgjob_portrait": portrait, "imgjob_square": square}.items()}
    resolver = pkg.MappingResolver(infos, {})
    export = support.submodule("export_package").export_package

    def film(doc, name):
        result = export(pkg.build_plan(doc, resolver), root / name, "film", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
        return result.folder / result.manifest["files"]["film"]["name"]

    return {"pkg": pkg, "root": root, "film": film, "resolver": resolver}


def _frames(path: Path, first: int, count: int) -> np.ndarray:
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-vf", f"select='between(n\\,{first}\\,{first + count - 1})',format=gray",
                          "-fps_mode", "passthrough", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W).astype(float)


def _count(path: Path) -> int:
    out = subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames",
                          "-of", "json", str(path)], capture_output=True, text=True, check=True).stdout
    return int(json.loads(out)["streams"][0]["nb_read_frames"])


def _mark(frame: np.ndarray) -> tuple[float, float]:
    """Centroid of the white mark (above the grey body)."""
    m = np.clip(frame - (GREY + 16), 0, None)
    ys, xs = np.nonzero(m)
    w = m[ys, xs]
    return float((xs * w).sum() / w.sum()), float((ys * w).sum() / w.sum())


def _body_width(frame: np.ndarray, row: int) -> float:
    """Width of the picture on one row, sub-pixel: the row's light over the body's level."""
    return float(frame[row].sum() / frame[row, W // 2])


def _smooth(k: int) -> float:
    t = k / (D - 1)
    return 3 * t * t - 2 * t ** 3


def test_fill_one_clip_has_no_bars_and_the_fit_clip_beside_it_keeps_them(env):
    path = env["film"](_doc([_clip("fill", "imgjob_portrait", {"fit": "fill", "zoom": 1000, "x": 0, "y": 0}, 12),
                             _clip("fit", "imgjob_portrait", None, 12)]), "fill")
    assert _count(path) == 24
    filled, fitted = _frames(path, 5, 1)[0], _frames(path, 17, 1)[0]
    assert filled[:, :8].min() > GREY - 12 and filled[:, -8:].min() > GREY - 12, "the Fill clip shows bars"
    assert fitted[:, :600].max() < 24 and fitted[:, -600:].max() < 24, "the Fit clip lost its pillarbox"


def test_zoom_and_position_move_the_picture_by_the_expected_pixels(env):
    frame = {"fit": "fill", "zoom": 1500, "x": 250, "y": -100}
    path = env["film"](_doc([_clip("z", "imgjob_square", frame, 4)]), "zoom")
    x, y = _mark(_frames(path, 2, 1)[0])
    # The mark sits at the square's centre: it lands on the frame centre shifted by x * W and y * H permille.
    assert abs(x - (W / 2 + 0.25 * W)) <= 1.0 and abs(y - (H / 2 - 0.1 * H)) <= 1.0, (x, y)
    # fill (1920 wide) times 1.5: the 20 px mark is 60 px wide
    m = _frames(path, 2, 1)[0] > GREY + 16
    assert abs(int(m.any(axis=0).sum()) - 60) <= 2


def test_a_slow_push_in_rises_smoothly_keeps_its_frames_and_holds_no_picture(env):
    path = env["film"](_doc([_clip("push", "imgjob_portrait", PUSH), _clip("hold", "imgjob_portrait", None)]), "push")
    assert _count(path) == 2 * D
    frames = _frames(path, 0, D)
    assert len(frames) == D
    widths = np.array([_body_width(f, 200) for f in frames])
    fitted = 1080 * 1080 / 1920  # 607.5, scaled to even 608
    ideal = np.array([608 * (1 + 0.08 * _smooth(k)) for k in range(D)])
    assert np.all(np.diff(widths) >= -0.05), "the zoom does not rise monotonically"
    assert np.abs(widths - ideal).max() <= 0.5, np.abs(widths - ideal).max()
    assert abs(widths[0] - fitted) <= 1 and abs(widths[-1] - fitted * 1.08) <= 1
    marks = np.array([_mark(f) for f in frames])
    assert np.abs(marks - marks[0]).max() <= 0.25, "the centred mark wanders: a push-in about the centre keeps it"
    qc = _file_qc()
    freezes, _black = qc.detect_spans(FFMPEG, path)
    seconds = [(a, b) for a, b in freezes]
    assert all(a >= (D - 1) / 24 for a, _b in seconds), f"a freeze on the push-in: {seconds}"
    assert any(a <= D / 24 + 0.1 for a, _b in seconds), f"the plain still after it is held and must be reported: {seconds}"


def test_the_centre_step_of_an_off_centre_move_departs_from_the_ideal_by_at_most_a_quarter_pixel(env):
    frame = {"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1080, "x": 100, "y": 0, "ease": "smooth"}}
    path = env["film"](_doc([_clip("pan", "imgjob_portrait", frame)]), "pan")
    marks = np.array([_mark(f) for f in _frames(path, 0, D)])
    s = 608 / 1080
    ideal = np.array([[W / 2 + _smooth(k) * 0.1 * W, H / 2 + (960 - 960) * s] for k in range(D)])
    step_error = np.abs(np.diff(marks, axis=0) - np.diff(ideal, axis=0)).max()
    assert step_error <= 0.25, step_error
    assert np.abs(marks - ideal).max() <= 1.0


def test_a_range_from_the_middle_of_a_push_in_continues_the_move(env):
    whole = env["film"](_doc([_clip("push", "imgjob_portrait", PUSH)]), "whole")
    cropper = support.submodule("export_range")
    part = cropper.crop_document(_doc([_clip("push", "imgjob_portrait", PUSH)]), 20, 30)
    piece = env["film"](part, "range")
    assert _count(piece) == 10
    a, b = _frames(whole, 20, 10), _frames(piece, 0, 10)
    assert np.abs(a - b).max() <= 2, np.abs(a - b).max()


def test_a_frame_on_v2_is_refused_by_the_export(env):
    doc = _doc([_clip("a", "imgjob_portrait", None, 12)])
    over = _clip("o", "imgjob_square", {"fit": "fill", "zoom": 1000, "x": 0, "y": 0}, 6)
    over["record_start_frame"] = 2
    doc["state"]["timelines"][0]["tracks"].append({"id": "V2", "kind": "video", "role": "overlay", "enabled": True, "locked": False, "items": [over]})
    with pytest.raises(Exception) as caught:
        env["pkg"].build_plan(doc, env["resolver"])
    assert "V1" in str(caught.value)


def test_a_clip_without_frame_keeps_the_cut_wide_chain(env):
    render = support.submodule("render_film")
    plan = env["pkg"].build_plan(_doc([_clip("a", "imgjob_portrait", None, 4)], fit="fill"), env["resolver"])
    clip = plan.storyline[0]
    assert render._picture_chain(plan, clip, pad=True) == render._fit_chain(W, H, pad=True, fit="fill")
    framed = env["pkg"].build_plan(_doc([_clip("a", "imgjob_portrait", {"fit": "stretch", "zoom": 1000, "x": 0, "y": 0}, 4)]), env["resolver"])
    assert render._picture_chain(framed, framed.storyline[0], pad=True) == render._fit_chain(W, H, pad=True, fit="stretch")


def test_the_frame_numbers_have_one_home():
    """frame_math.FITS is the schema's FITS (one fact, one place; frame_math loads without the package)."""
    root = repository_root() / "backend" / "film-suite" / "dashboard" / "timeline"
    spec = importlib.util.spec_from_file_location("w46d_frame_math", root / "frame_math.py")
    math = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(math)
    import ast
    tree = ast.parse((root / "schema.py").read_text(encoding="utf-8"))
    fits = next(ast.literal_eval(node.value) for node in tree.body if isinstance(node, ast.Assign)
                and any(getattr(target, "id", None) == "FITS" for target in node.targets))
    assert math.FITS == fits


def _file_qc():
    name = "w46d_file_qc"
    if name not in sys.modules:
        path = repository_root() / "backend" / "film-suite" / "dashboard" / "review" / "file_qc.py"
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name]


def _package(env, doc, kind):
    export = support.submodule("export_package").export_package
    return export(env["pkg"].build_plan(doc, env["resolver"]), env["root"] / f"pkg-{kind}", kind, ffmpeg=FFMPEG, ffprobe=FFPROBE)


def test_fcpxml_writes_a_clips_own_fit_and_names_the_dropped_move(env):
    doc = _doc([_clip("Filled", "imgjob_portrait", {"fit": "fill", "zoom": 1000, "x": 0, "y": 0}, 12),
                _clip("Pushed", "imgjob_portrait", PUSH, 12), _clip("Plain", "imgjob_portrait", None, 12)])
    package = _package(env, doc, "fcpxml")
    assert package.manifest["verification"]["ok"] and package.manifest["verification"]["dtd_valid"]
    root = ET.parse(package.folder / package.manifest["files"]["fcpxml"]["name"]).getroot()
    clips = {c.get("name"): c for c in root.iter() if c.tag in ("asset-clip", "video", "clip") and c.get("name") in ("Filled", "Pushed", "Plain")}
    assert set(clips) == {"Filled", "Pushed", "Plain"}, [c.tag for c in root.iter()][:40]
    conform = {name: [a.get("type") for a in c.iter("adjust-conform")] for name, c in clips.items()}
    assert conform == {"Filled": ["fill"], "Pushed": [], "Plain": []}, conform
    warnings = package.manifest.get("warnings") or []
    named = [w for w in warnings if "zoom, position or move" in w]
    assert len(named) == 2 and named[0].startswith("FCPXML ") and "Pushed" in named[0] and "Filled" not in named[0], named
    assert named[1].startswith("EDL ") and "Filled" in named[1] and "Pushed" in named[1]


def test_otio_keeps_the_frame_in_metadata(env):
    doc = _doc([_clip("Pushed", "imgjob_portrait", PUSH, 12), _clip("Plain", "imgjob_portrait", None, 12)])
    package = _package(env, doc, "otio")
    data = json.loads((package.folder / package.manifest["files"]["otio"]["name"]).read_text(encoding="utf-8"))
    found = {}

    def walk(node):
        if isinstance(node, dict):
            if node.get("OTIO_SCHEMA", "").startswith("Clip."):
                found[node.get("name")] = (node.get("metadata") or {}).get("film_suite", {}).get("frame")
            for value in node.values():
                walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)
    walk(data)
    assert found == {"Pushed": PUSH, "Plain": None}, found
    assert any(w.startswith("OTIO ") and "Pushed" in w for w in package.manifest.get("warnings") or [])


@pytest.mark.parametrize("method", ["range", "nested"])
def test_otio_move_domain_survives_piece_readback(env, method):
    from fractions import Fraction
    clip = _clip("Pushed", "imgjob_portrait", PUSH, 48)
    if method == "range":
        doc = support.submodule("export_range").crop_document(_doc([clip]), 20, 30)
    else:
        piece = support.submodule("export_nest")._piece(clip, 20, 10, Fraction(24), "nest")
        doc = _doc([piece])
    plan = env["pkg"].build_plan(doc, env["resolver"])
    otio = support.submodule("export_otio")
    data = json.loads(otio.dumps(otio.build_otio(plan, {}, name="piece")))
    meta = data["tracks"]["children"][0]["children"][0]["metadata"]["film_suite"]
    assert meta["frame"] == PUSH
    assert meta["frame_span"] == {"version": 1, "offset": 20, "whole": 48}


def test_interchange_warnings_name_fit_and_do_not_promise_an_included_movie(env):
    package_module = support.submodule("export_package")
    doc = _doc([_clip("Filled", "imgjob_portrait", {"fit": "fill", "zoom": 1000, "x": 0, "y": 0}, 12)])
    plan = env["pkg"].build_plan(doc, env["resolver"])
    # Speed-ramp warnings must not promise a movie in an interchange package either.
    assert "separately" in package_module.CURVE_NOTE.lower()
    for kind in ("fcpxml", "fcp7", "otio", "edl"):
        warnings = package_module.frame_warnings(plan, kind)
        assert warnings
        assert all("fit" in w.lower() and "separately" in w.lower() for w in warnings)
        assert all("zoom, position or move" not in w for w in warnings)
        assert all("reference movie shows" not in w.lower() for w in warnings)


def test_a_cut_without_framing_gets_no_frame_warning(env):
    package_module = support.submodule("export_package")
    plan = env["pkg"].build_plan(_doc([_clip("Plain", "imgjob_portrait", None, 12)], fit="fill"), env["resolver"])
    assert package_module.frame_warnings(plan) == []
    framed = env["pkg"].build_plan(_doc([_clip("Pushed", "imgjob_portrait", PUSH, 12)]), env["resolver"])
    assert [w.split(" ", 1)[0] for w in package_module.frame_warnings(framed)] == ["FCPXML", "FCP7", "OTIO", "EDL"]
    assert package_module.frame_warnings(framed, "film") == []


def test_a_ramped_clip_with_a_push_in_renders_through_the_mapped_pipe(env, tmp_path):
    """The speed-curve path (raw frames piped at the canvas size) keeps its frame count; with zoom 1000 on the first
    frame it shows what the same ramp without a frame shows, and on the last frame the picture is zoomed in."""
    sources = support.make_sources(FFMPEG, tmp_path / "media")
    resolver_module = support.submodule("resolver")
    resolver = env["pkg"].MappingResolver({"take_a24": resolver_module.probe_source(FFPROBE, sources["take_a24"])}, {})
    export = support.submodule("export_package").export_package
    keys = [{"frame": 0, "percent": 100, "ease": "linear"}, {"frame": 12, "percent": 50, "ease": "linear"}]

    def film(frame, name):
        clip = {"id": "r", "type": "clip", "duration_frames": 30, "source": {"kind": "take", "ref": "take_a24"}, "source_in_frame": 0,
                "source_rate": {"num": 24, "den": 1}, "audio": "off", "enabled": True, "label": "Ramp", "note": "",
                "retime": {"speed": {"num": 1, "den": 1}, "reverse": False, "sampling": "nearest", "curve": keys}}
        if frame is not None:
            clip["frame"] = frame
        result = export(env["pkg"].build_plan(_doc([clip]), resolver), tmp_path / name, "film", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
        return result.folder / result.manifest["files"]["film"]["name"]

    plain = film(None, "plain")
    pushed = film({"zoom": 1000, "x": 0, "y": 0, "move": {"zoom": 1500, "x": 0, "y": 0, "ease": "linear"}}, "pushed")
    assert _count(plain) == _count(pushed) == 30
    a, b = _frames(plain, 0, 1)[0], _frames(pushed, 0, 1)[0]
    assert np.abs(a - b).mean() < 2, np.abs(a - b).mean()
    a, b = _frames(plain, 29, 1)[0], _frames(pushed, 29, 1)[0]
    # 1280x704 fits 1920x1056: bars of 12 px top and bottom without a frame; zoomed 150 %, the picture covers them.
    assert a[:6].max() < 24 and b[:6].mean() > 24, (a[:6].max(), b[:6].mean())


def test_otio_nested_stack_contains_original_move_domain(env):
    from tests.backend.test_w23_bins_nest_export import nested_document
    doc = nested_document(_doc([_clip("Pushed", "imgjob_portrait", PUSH, 48)]), source_in=20, duration=10)
    plan = env["pkg"].build_plan(doc, env["resolver"])
    otio = support.submodule("export_otio")
    data = json.loads(otio.dumps(otio.build_otio(plan, {}, name="nested")))
    stack = data["tracks"]["children"][0]["children"][0]
    assert stack["OTIO_SCHEMA"] == "Stack.1"
    meta = stack["children"][0]["children"][0]["metadata"]["film_suite"]
    assert meta["frame"] == PUSH
    assert meta["frame_span"] == {"version": 1, "offset": 20, "whole": 48}
