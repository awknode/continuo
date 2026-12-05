"""Timeline export item 3b: FCP7 XML (xmeml 5) for Premiere Pro, and OTIO JSON (Timeline.1)."""
from __future__ import annotations

import hashlib
import json
import re
import xml.etree.ElementTree as ET
from fractions import Fraction

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlx-fcp7")
    sources = support.make_sources(FFMPEG, root / "media")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, music_sha, FFPROBE)
    plan = pkg.build_plan(support.fixture_document(music_sha=music_sha), resolver)
    package = support.submodule("export_package")
    fcp7 = package.export_package(plan, root / "exports", "fcp7", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    otio = package.export_package(plan, root / "exports", "otio", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    xml_path = next(fcp7.folder.glob("*.xml"))
    otio_path = next(otio.folder.glob("*.otio"))
    return {"pkg": pkg, "plan": plan, "package": package, "fcp7": fcp7, "otio": otio, "xml_path": xml_path,
            "xml": ET.parse(xml_path).getroot(), "otio_path": otio_path, "otio_doc": json.loads(otio_path.read_text(encoding="utf-8")),
            "sources": sources, "verify7": support.submodule("export_verify_fcp7"), "otio_mod": support.submodule("export_otio")}


def _verify7(env, path, **kw):
    return env["verify7"].verify_fcp7(path, ffprobe=FFPROBE, rate=Fraction(24), expected_storyline_clips=4, expected_music_clips=1, **kw)


def test_fcp7_package_is_verified_green(env):
    manifest = env["fcp7"].manifest
    assert manifest["kind"] == "fcp7" and manifest["format_version"] == "xmeml 5"
    report = manifest["verification"]
    assert report["ok"] is True, report["failures"]
    assert (report["storyline_clips"], report["music_clips"], report["moving_files_checked"]) == (4, 1, 4)
    names = sorted(p.name for p in env["fcp7"].folder.iterdir())
    assert names == sorted(["Cut-1.xml", "Cut-1.edl", "Cut-1-V2.edl", "Cut-1-markers.edl", "Cut-1-clips.csv", "Cut-1-markers.csv", "README.txt", "manifest.json", "media"])
    assert "Premiere Pro: File > Import..." in (env["fcp7"].folder / "README.txt").read_text(encoding="utf-8")


def test_fcp7_sequence_rate_timecode_and_tracks(env):
    root = env["xml"]
    assert root.tag == "xmeml" and root.attrib["version"] == "5"
    sequence = root.find("sequence")
    assert (sequence.findtext("rate/timebase"), sequence.findtext("rate/ntsc")) == ("24", "FALSE")
    assert sequence.findtext("duration") == "92"
    assert (sequence.findtext("timecode/string"), sequence.findtext("timecode/frame")) == ("01:00:00:00", "86400")
    fmt = sequence.find("media/video/format/samplecharacteristics")
    assert (fmt.findtext("width"), fmt.findtext("height")) == ("1280", "704")
    video = sequence.findall("media/video/track")
    audio = sequence.findall("media/audio/track")
    assert [len(t.findall("clipitem")) for t in video] == [4, 1]
    assert [len(t.findall("clipitem")) for t in audio] == [1, 1]


def test_fcp7_clipitems_carry_record_and_source_frames(env):
    v1 = env["xml"].find("sequence/media/video/track")
    rows = [(c.findtext("name"), c.findtext("start"), c.findtext("end"), c.findtext("in"), c.findtext("out"), c.findtext("duration"))
            for c in v1.findall("clipitem")]
    assert rows == [
        ("A open", "0", "30", "1", "31", "100"),       # 24 fps source, in 1; full source 100 frames = handles
        ("B fast", "30", "50", "5", "25", "60"),       # 48 fps: source frame 10 = 5 sequence frames; 120 @48 = 60
        ("Still 4:3", "56", "68", "0", "12", "12"),    # gap 50..56 is empty track time
        ("A again", "68", "92", "40", "64", "100"),
    ]
    b48 = v1.findall("clipitem")[1]
    assert b48.findtext("pproTicksIn") == str(254_016_000_000 * 10 // 48)
    file_b = b48.find("file")
    assert (file_b.findtext("rate/timebase"), file_b.findtext("duration")) == ("48", "120")
    assert file_b.findtext("pathurl").startswith("file://localhost/") and "/media/" in file_b.findtext("pathurl")
    # One file element per source; the second use of A references it by id.
    a_open, a_again = v1.findall("clipitem")[0], v1.findall("clipitem")[3]
    assert a_again.find("file").attrib["id"] == a_open.find("file").attrib["id"] and len(list(a_again.find("file"))) == 0
    overlay = env["xml"].find("sequence/media/video/track[2]/clipitem")
    assert (overlay.findtext("start"), overlay.findtext("end"), overlay.findtext("in"), overlay.findtext("out")) == ("52", "62", "3", "13")


def test_fcp7_music_and_clip_audio_and_markers(env):
    music = env["xml"].find("sequence/media/audio/track[1]/clipitem")
    assert (music.findtext("start"), music.findtext("end"), music.findtext("in"), music.findtext("out")) == ("40", "92", "24", "76")
    assert music.find("file").findtext("pathurl").endswith("/music.wav")
    voice = env["xml"].find("sequence/media/audio/track[2]/clipitem")
    assert voice.findtext("name") == "A open audio" and voice.find("file").findtext("pathurl").endswith("/take%20a24.mp4")
    markers = env["xml"].findall("sequence/marker")
    assert [(m.findtext("name"), m.findtext("in"), m.findtext("out"), m.findtext("comment")) for m in markers] == [
        ("B in", "31", "-1", ""), ('Chorus & "lift"', "64", "-1", "<check>")]


@pytest.mark.parametrize("breakage, expected", [
    (lambda t: t.replace('<xmeml version="5">', '<xmeml version="4">'), "xmeml"),
    (lambda t: t.replace("<ntsc>FALSE</ntsc>", "<ntsc>TRUE</ntsc>", 1), "ntsc"),
    (lambda t: re.sub(r"<out>31</out>", "<out>40</out>", t, count=1), "record length"),
    (lambda t: re.sub(r"<in>1</in>", "", t, count=1), "<in>"),
    (lambda t: re.sub(r"<pathurl>[^<]*media/[^<]*</pathurl>", "<pathurl>file://localhost/C:/nope/x.mp4</pathurl>", t, count=1), "missing files"),
    (lambda t: re.sub(r"<clipitem id=\"clipitem-4\">.*?</clipitem>\s*", "", t, count=1, flags=re.S), "video track 1 has 3"),
    (lambda t: t[: len(t) // 2], "parse"),
])
def test_fcp7_verifier_turns_red_for_each_gate(env, tmp_path, breakage, expected):
    broken = tmp_path / "broken.xml"
    broken.write_text(breakage(env["xml_path"].read_text(encoding="utf-8")), encoding="utf-8")
    report = _verify7(env, broken)
    assert report["ok"] is False
    assert any(expected in f for f in report["failures"]), report["failures"]


def test_fcp7_verifier_red_for_a_file_with_audio_on_a_video_track(env, tmp_path):
    text = env["xml_path"].read_text(encoding="utf-8")
    first = re.search(r"<pathurl>([^<]*media/[^<]*take-a24[^<]*)</pathurl>", text).group(1)
    url = env["pkg"].__name__ and support.submodule("export_fcp7").path_url(env["sources"]["take_a24"])
    broken = tmp_path / "audio.xml"
    broken.write_text(text.replace(first, url).replace("<duration>100</duration>", "<duration>100</duration>"), encoding="utf-8")
    report = _verify7(env, broken)
    assert report["ok"] is False and any("not a video-only remux" in f for f in report["failures"])


def test_fcp7_export_fails_closed(env, tmp_path):
    def corrupt(path):
        path.write_text(path.read_text(encoding="utf-8").replace("<timebase>24</timebase>", "<timebase>25</timebase>", 1), encoding="utf-8")
    exports = tmp_path / "exports"
    with pytest.raises(env["pkg"].ExportError) as error:
        env["package"].export_package(env["plan"], exports, "fcp7", ffmpeg=FFMPEG, ffprobe=FFPROBE, verify_hook=corrupt)
    assert error.value.code == "verify_failed" and list(exports.iterdir()) == []


def test_fcp7_refuses_a_rate_it_cannot_express(env):
    with pytest.raises(env["pkg"].ExportError):
        support.submodule("export_fcp7").timebase(Fraction(25, 2))
    assert support.submodule("export_fcp7").timebase(Fraction(24000, 1001)) == (24, True)


def test_otio_is_timeline_1_with_exact_rational_times(env):
    doc = env["otio_doc"]
    assert env["otio"].manifest["verification"]["ok"] is True, env["otio"].manifest["verification"]["failures"]
    assert doc["OTIO_SCHEMA"] == "Timeline.1" and doc["tracks"]["OTIO_SCHEMA"] == "Stack.1"
    assert doc["global_start_time"] == {"OTIO_SCHEMA": "RationalTime.1", "rate": 24.0, "value": 86400.0}
    tracks = doc["tracks"]["children"]
    assert [(t["name"], t["kind"]) for t in tracks] == [("V1", "Video"), ("V2", "Video"), ("M1", "Audio"), ("A1", "Audio")]
    v1 = tracks[0]["children"]
    assert [c["OTIO_SCHEMA"] for c in v1] == ["Clip.2", "Clip.2", "Gap.1", "Clip.2", "Clip.2"]
    b = v1[1]
    assert b["source_range"]["start_time"] == {"OTIO_SCHEMA": "RationalTime.1", "rate": 48.0, "value": 10.0}
    assert b["source_range"]["duration"] == {"OTIO_SCHEMA": "RationalTime.1", "rate": 24.0, "value": 20.0}
    ref = b["media_references"]["DEFAULT_MEDIA"]
    assert ref["OTIO_SCHEMA"] == "ExternalReference.1" and "/media/" in ref["target_url"]
    assert ref["available_range"]["duration"] == {"OTIO_SCHEMA": "RationalTime.1", "rate": 48.0, "value": 120.0}
    assert [c["OTIO_SCHEMA"] for c in tracks[1]["children"]] == ["Gap.1", "Clip.2"]
    assert tracks[1]["children"][0]["source_range"]["duration"]["value"] == 52.0
    assert tracks[2]["children"][0]["source_range"]["duration"]["value"] == 40.0
    assert [m["name"] for m in doc["tracks"]["markers"]] == ["B in", 'Chorus & "lift"']


@pytest.mark.parametrize("mutate, expected", [
    (lambda d: d.update(OTIO_SCHEMA="Timeline.2"), "Timeline.1"),
    (lambda d: d["tracks"]["children"][0]["children"].pop(), "track 1"),
    (lambda d: d["tracks"]["children"][0]["children"][0]["source_range"]["duration"].update(value=29.5), "whole-number"),
    (lambda d: d["tracks"]["children"][0]["children"][0]["media_references"]["DEFAULT_MEDIA"].update(target_url="file:///C:/nope.mp4"), "missing files"),
    (lambda d: d["tracks"]["children"][0]["children"][0]["source_range"]["start_time"].update(value=95.0), "available range"),
    (lambda d: d["tracks"]["children"][0]["children"][1].pop("media_references"), "ExternalReference"),
])
def test_otio_validator_turns_red(env, tmp_path, mutate, expected):
    doc = json.loads(json.dumps(env["otio_doc"]))
    mutate(doc)
    broken = tmp_path / "broken.otio"
    broken.write_text(json.dumps(doc), encoding="utf-8")
    report = env["otio_mod"].validate_otio(broken, rate=Fraction(24), expected_storyline_clips=4, expected_total_frames=92)
    assert report["ok"] is False
    assert any(expected in f for f in report["failures"]), report["failures"]
