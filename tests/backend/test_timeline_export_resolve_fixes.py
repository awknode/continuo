"""Timeline export fixes from the Resolve 21.0.3.7 (free) import proof (out/fs-tlx2/EXPORT-PROOF-RESOLVE.md).

(a) OTIO media references are native absolute paths (Resolve refuses ``file:///C:/...``), and the
    validator still reads both forms.
(b) Markers reach Resolve: FCPXML keeps its DTD-valid spine markers (Resolve's own FCPXML round trip
    keeps none), and every interchange package carries the markers in Resolve's marker EDL.
(c) Stills are copied into media/ under a name that does not end in a digit (``still_4x3.png`` is
    read as an image sequence).
(d) One CMX3600 EDL per picture track (V1 + V2), the README says what the EDL cannot carry.
(e) The film's lossless preset says it does not decode in Resolve's free edition.
"""
from __future__ import annotations

import hashlib
import json
import re
import xml.etree.ElementTree as ET
from fractions import Fraction
from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlx-resolve")
    sources = support.make_sources(FFMPEG, root / "media")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, music_sha, FFPROBE)
    plan = pkg.build_plan(support.fixture_document(music_sha=music_sha), resolver)
    package = support.submodule("export_package")
    out = {kind: package.export_package(plan, root / "exports", kind, ffmpeg=FFMPEG, ffprobe=FFPROBE)
           for kind in ("otio", "fcpxml", "fcp7", "edl")}
    return {"plan": plan, "package": package, "out": out, "sources": sources, "root": root,
            "otio_mod": support.submodule("export_otio"), "edl_mod": support.submodule("export_edl")}


def _otio_refs(doc):
    for track in doc["tracks"]["children"]:
        for item in track["children"]:
            if item["OTIO_SCHEMA"] == "Clip.2":
                yield item["media_references"]["DEFAULT_MEDIA"]["target_url"]


def test_a_otio_target_urls_are_native_absolute_paths(env):
    result = env["out"]["otio"]
    doc = json.loads(next(result.folder.glob("*.otio")).read_text(encoding="utf-8"))
    urls = list(_otio_refs(doc))
    assert urls and result.manifest["verification"]["ok"] is True
    for url in urls:
        assert not url.lower().startswith("file:") and "%" not in url and "\\" not in url, url
        assert re.match(r"^[A-Za-z]:/", url) or url.startswith("/"), url
        assert Path(url).is_file(), url
    # The clip audio still names the original file, spaces and all, unencoded.
    assert any(url.endswith("/take a24.mp4") for url in urls)


def test_a_otio_validator_reads_both_the_native_and_the_uri_form(env, tmp_path):
    otio = next(env["out"]["otio"].folder.glob("*.otio"))
    doc = json.loads(otio.read_text(encoding="utf-8"))
    fcpxml = support.submodule("export_fcpxml")
    for track in doc["tracks"]["children"]:
        for item in track["children"]:
            if item["OTIO_SCHEMA"] == "Clip.2":
                ref = item["media_references"]["DEFAULT_MEDIA"]
                ref["target_url"] = fcpxml.file_uri(Path(ref["target_url"]))
    legacy = tmp_path / "legacy.otio"
    legacy.write_text(json.dumps(doc), encoding="utf-8")
    plan = env["plan"]
    report = env["otio_mod"].validate_otio(legacy, rate=plan.rate, expected_storyline_clips=len(plan.storyline_clips),
                                           expected_total_frames=plan.total_frames)
    assert report["ok"] is True, report["failures"]
    assert env["otio_mod"].target_path("C:/a b/c.mp4") == Path("C:/a b/c.mp4")
    assert env["otio_mod"].target_path("file:///C:/a%20b/c.mp4") == Path("C:/a b/c.mp4")
    with pytest.raises(ValueError):
        env["otio_mod"].target_path("")


def test_b_fcpxml_keeps_dtd_valid_spine_markers_and_every_package_has_resolves_marker_edl(env):
    fx = env["out"]["fcpxml"]
    assert fx.manifest["verification"]["dtd_valid"] is True
    root = ET.parse(next(fx.folder.glob("*.fcpxml"))).getroot()
    spine = root.find("./library/event/project/sequence/spine")
    assert sorted(m.attrib["value"] for parent in spine for m in parent if m.tag == "marker") == sorted(["B in", 'Chorus & "lift"'])
    for kind in ("fcpxml", "fcp7", "otio", "edl"):
        folder = env["out"][kind].folder
        text = next(folder.glob("*-markers.edl")).read_bytes().decode("utf-8")
        assert text.startswith("TITLE: Cut 1\r\nFCM: NON-DROP FRAME\r\n"), kind
        # Resolve's own marker EDL (Timelines > Export > Timeline Markers to EDL): one 1-frame event per marker.
        assert "001  001      V     C        01:00:01:07 01:00:01:08 01:00:01:07 01:00:01:08  \r\n |C:ResolveColorBlue |M:B in |D:1" in text, text
        assert '|M:Chorus & "lift" |D:1' in text and "002  001" in text
        assert env["out"][kind].manifest["files"]["markers_edl"]["name"].endswith("-markers.edl")


def test_c_stills_are_copied_under_a_name_that_does_not_end_in_a_digit(env):
    for kind in ("fcpxml", "fcp7", "otio", "edl"):
        folder = env["out"][kind].folder
        stills = sorted(p.name for p in (folder / "media").iterdir() if p.suffix == ".png")
        assert len(stills) == 1, (kind, stills)
        assert re.fullmatch(r"\d{3}-still_4x3-[0-9a-f]{8}-still\.png", stills[0]), stills
        assert not re.search(r"\d\.png$", stills[0])
        assert (folder / "media" / stills[0]).read_bytes() == env["sources"]["pic_43"].read_bytes()
    fx = env["out"]["fcpxml"].folder
    text = next(fx.glob("*.fcpxml")).read_text(encoding="utf-8")
    assert "still_4x3.png" not in text and "-still.png" in text
    edl = next(p for p in fx.glob("*.edl") if not p.name.endswith(("-markers.edl", "-V2.edl"))).read_text(encoding="utf-8")
    assert "-still.png" in edl and "still_4x3.png" not in edl
    assert env["edl_mod"] is not None and env["package"].still_name(4, Path("C:/x/still 4x3.png"), "r").endswith("-still.png")


def test_d_one_edl_per_picture_track_and_the_readme_says_what_the_edl_cannot_carry(env):
    folder = env["out"]["edl"].folder
    names = sorted(p.name for p in folder.iterdir())
    assert names == sorted(["Cut-1.edl", "Cut-1-V2.edl", "Cut-1-markers.edl", "Cut-1-clips.csv", "Cut-1-markers.csv",
                            "README.txt", "manifest.json", "media"]), names
    edl = env["edl_mod"]
    v1 = edl.parse_edl_events((folder / "Cut-1.edl").read_text(encoding="utf-8"))
    v2 = edl.parse_edl_events((folder / "Cut-1-V2.edl").read_text(encoding="utf-8"))
    assert len(v1) == 5 and len(v2) == len(env["plan"].overlays) >= 1
    overlay = env["plan"].overlays[0]
    assert v2[0]["rec_in"] == "01:00:%02d:%02d" % divmod(overlay.record_start, 24)
    assert "* LOC:" not in (folder / "Cut-1-V2.edl").read_text(encoding="utf-8")
    readme = (folder / "README.txt").read_text(encoding="utf-8")
    assert "one picture track per file" in readme and "Cut-1-V2.edl = V2" in readme
    assert "EDL stills may relink to another clip" in readme and "Timeline Markers from EDL" in readme
    assert "The EDLs carry picture only; the music is not in them." in env["out"]["edl"].manifest["warnings"]


def test_e_the_lossless_film_preset_says_it_does_not_decode_in_resolve_free():
    render = support.submodule("render_film")
    assert render.RESOLVE_FREE_DECODES == {"review": True, "lossless": False}
    package = support.submodule("export_package")
    assert package.film_note("lossless") == "H.264 High 4:4:4 Predictive: does not decode in DaVinci Resolve (free)."
    assert package.film_note("review") == ""
