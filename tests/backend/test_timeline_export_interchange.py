"""Timeline export item 2: FCPXML 1.9 for Resolve with an in-export verifier, EDL fallback."""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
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
    root = tmp_path_factory.mktemp("tlx-interchange")
    sources = support.make_sources(FFMPEG, root / "media")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, music_sha, FFPROBE)
    document = support.fixture_document(music_sha=music_sha)
    plan = pkg.build_plan(document, resolver)
    package = support.submodule("export_package")
    result = package.export_package(plan, root / "exports", "fcpxml", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    folder = result.folder
    fcpxml = next(folder.glob("*.fcpxml"))
    return {"pkg": pkg, "root": root, "sources": sources, "plan": plan, "result": result, "folder": folder,
            "fcpxml": fcpxml, "xml": ET.parse(fcpxml).getroot(), "package": package, "resolver": resolver,
            "document": document, "verify": support.submodule("export_verify")}


def _src(asset: ET.Element) -> str:
    """FCPXML 1.9: the file lives in the asset's media-rep, never in an asset src attribute."""
    assert "src" not in asset.attrib, asset.attrib
    reps = asset.findall("media-rep")
    assert len(reps) == 1 and reps[0].attrib["kind"] == "original-media", [r.attrib for r in reps]
    return reps[0].attrib["src"]


def _t(text: str) -> Fraction:
    return support.submodule("timebase").parse_fcpx_time(text)


def test_fixture_exports_and_verifier_is_green(env):
    manifest = env["result"].manifest
    assert manifest["verification"]["ok"] is True, manifest["verification"]["failures"]
    assert manifest["verification"]["primary_spine_clips"] == 4
    assert manifest["verification"]["music_clips"] == 1
    assert manifest["verification"]["moving_assets_checked"] == 3
    on_disk = json.loads((env["folder"] / "manifest.json").read_text(encoding="utf-8"))
    assert on_disk["schema"] == "studio.timeline-export/1" and on_disk["kind"] == "fcpxml"
    for entry in on_disk["files"].values():
        path = env["folder"] / entry["name"]
        assert hashlib.sha256(path.read_bytes()).hexdigest() == entry["sha256"]
    names = sorted(p.name for p in env["folder"].iterdir())
    stem = env["fcpxml"].stem
    assert names == sorted([f"{stem}.fcpxml", f"{stem}.edl", f"{stem}-V2.edl", f"{stem}-markers.edl", f"{stem}-clips.csv", f"{stem}-markers.csv", "README.txt", "manifest.json", "media"])
    assert not [p for p in env["folder"].parent.iterdir() if p.name.startswith(".")]  # no partial left behind


def test_fcpxml_is_version_1_9_with_timeline_format_and_start_timecode(env):
    root = env["xml"]
    assert root.tag == "fcpxml" and root.attrib["version"] == "1.9"
    sequence = root.find("./library/event/project/sequence")
    fmt = root.find(f"./resources/format[@id='{sequence.attrib['format']}']")
    assert (fmt.attrib["width"], fmt.attrib["height"], fmt.attrib["frameDuration"]) == ("1280", "704", "1/24s")
    assert sequence.attrib["tcStart"] == "86400/24s"  # start_tc_frame 86400 at 24 fps = 01:00:00:00
    assert _t(sequence.attrib["duration"]) == Fraction(92, 24)
    first = sequence.find("spine")[0]
    assert first.attrib["offset"] == "86400/24s"


def test_every_moving_asset_has_explicit_rational_duration_and_points_to_a_video_only_remux(env):
    root = env["xml"]
    verify = env["verify"]
    moving = [a for a in root.findall("./resources/asset") if a.attrib.get("hasVideo") == "1" and _src(a).endswith(".mp4")]
    assert len(moving) == 3
    for asset in moving:
        assert asset.attrib["start"] == "0s"
        assert re.fullmatch(r"\d+(/\d+)?s", asset.attrib["duration"]), asset.attrib["duration"]
        path = verify.uri_to_path(_src(asset))
        assert path.parent.name == "media" and path.is_file()
        frames = support.submodule("resolver").count_frames(FFPROBE, path)
        fmt = root.find(f"./resources/format[@id='{asset.attrib['format']}']")
        assert _t(asset.attrib["duration"]) == frames * _t(fmt.attrib["frameDuration"])
        streams = subprocess.run([str(FFPROBE), "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", str(path)],
                                 capture_output=True, text=True, check=True).stdout.split()
        assert streams == ["video"]
    by_name = {verify.uri_to_path(_src(a)).name: a for a in moving}
    b48 = next(a for n, a in by_name.items() if "b48" in n)
    assert b48.attrib["duration"] == "120/48s"  # 120 frames at 48 fps, full length: all handles kept
    fmt48 = root.find(f"./resources/format[@id='{b48.attrib['format']}']")
    assert fmt48.attrib["frameDuration"] == "1/48s"


def test_remux_is_a_stream_copy_of_every_source_frame(env):
    """Video-only remux keeps the full source (handles): decoded frames are byte-identical."""
    verify = env["verify"]
    for asset in env["xml"].findall("./resources/asset"):
        if asset.attrib.get("hasVideo") != "1" or not _src(asset).endswith(".mp4"):
            continue
        remux = verify.uri_to_path(_src(asset))
        source = next(p for ref, p in env["sources"].items() if p.stem.replace(" ", "-") in remux.stem)
        a = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(source), "-map", "0:v:0", "-f", "md5", "-"], capture_output=True, text=True, check=True).stdout
        b = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(remux), "-map", "0:v:0", "-f", "md5", "-"], capture_output=True, text=True, check=True).stdout
        assert a == b and a.startswith("MD5=")


def test_spine_is_the_storyline_with_gap_and_source_ranges(env):
    spine = env["xml"].find("./library/event/project/sequence/spine")
    tags = [(node.tag, node.attrib.get("name")) for node in spine]
    assert tags == [("asset-clip", "A open"), ("asset-clip", "B fast"), ("gap", "Gap"), ("asset-clip", "Still 4:3"), ("asset-clip", "A again")]
    a1, b1, gap, still, a2 = spine
    assert (a1.attrib["start"], a1.attrib["duration"]) == ("1/24s", "30/24s")    # source_in 1 @24, 30 frames
    assert (b1.attrib["start"], b1.attrib["duration"]) == ("10/48s", "20/24s")  # source_in 10 @48, 20 timeline frames
    assert _t(b1.attrib["offset"]) == 3600 + Fraction(30, 24)
    assert _t(gap.attrib["offset"]) == 3600 + Fraction(50, 24) and gap.attrib["duration"] == "6/24s"
    assert still.attrib["start"] == "0s" and still.attrib["duration"] == "12/24s"
    assert a2.attrib["start"] == "40/24s"
    still_asset = env["xml"].find(f"./resources/asset[@id='{still.attrib['ref']}']")
    assert "duration" not in still_asset.attrib and _src(still_asset).endswith(".png")
    assert a1.attrib["ref"] == a2.attrib["ref"]                                  # one asset per unique source


def test_v2_is_a_connected_clip_on_lane_1_and_music_its_own_lane(env):
    spine = env["xml"].find("./library/event/project/sequence/spine")
    connected = [(parent.attrib.get("name"), child) for parent in spine for child in parent if child.tag == "asset-clip"]
    overlay = [c for p, c in connected if c.attrib.get("lane") == "1"]
    music = [c for p, c in connected if c.attrib.get("audioRole") == "music"]
    clip_audio = [(p, c) for p, c in connected if c.attrib.get("lane") == "-2"]
    assert len(overlay) == 1 and len(music) == 1
    # Overlay record 52 lies in the gap (record 50..56): local time of the gap = its offset + 2 frames.
    parent = next(p for p in spine if any(c is overlay[0] for c in p))
    assert parent.tag == "gap"
    assert _t(overlay[0].attrib["offset"]) == 3600 + Fraction(52, 24)
    assert overlay[0].attrib["start"] == "3/24s" and overlay[0].attrib["duration"] == "10/24s"
    # Music: record 40 lies in c_b1 (record 30..50, source_in 10 @48): local = 10/48 + 10/24 s.
    music_parent = next(p for p in spine if any(c is music[0] for c in p))
    assert music_parent.attrib["name"] == "B fast"
    assert _t(music[0].attrib["offset"]) == Fraction(10, 48) + Fraction(10, 24)
    assert music[0].attrib["lane"] == "-1" and music[0].attrib["start"] == "24/24s" and music[0].attrib["duration"] == "52/24s"
    music_asset = env["xml"].find(f"./resources/asset[@id='{music[0].attrib['ref']}']")
    assert music_asset.attrib["hasVideo"] == "0" and _src(music_asset).endswith("music.wav") and music_asset.attrib.get("duration")
    # Clip audio only for c_a1 (audio on), from the original file (the remux has none).
    assert [p for p, _c in clip_audio] == ["A open"]
    assert clip_audio[0][1].attrib["srcEnable"] == "audio"
    assert env["verify"].uri_to_path(_src(env["xml"].find(f"./resources/asset[@id='{clip_audio[0][1].attrib['ref']}']"))).name == "take a24.mp4"


def test_markers_attach_to_the_covering_spine_clip_and_escape(env):
    spine = env["xml"].find("./library/event/project/sequence/spine")
    markers = {m.attrib["value"]: (parent, m) for parent in spine for m in parent if m.tag == "marker"}
    parent, m1 = markers["B in"]
    assert parent.attrib["name"] == "B fast" and _t(m1.attrib["start"]) == Fraction(10, 48) + Fraction(1, 24)
    parent, m2 = markers['Chorus & "lift"']
    assert parent.attrib["name"] == "Still 4:3" and m2.attrib["note"] == "<check>"
    assert _t(m2.attrib["start"]) == Fraction(64 - 56, 24)


def test_names_are_collision_safe(env, tmp_path):
    """Two different sources with the same file name get two remuxes and two asset names."""
    other = tmp_path / "other"
    other.mkdir()
    twin = other / env["sources"]["take_a24"].name
    twin.write_bytes(env["sources"]["take_a24"].read_bytes())
    resolver_module = support.submodule("resolver")
    infos = {ref: resolver_module.probe_source(FFPROBE, p) for ref, p in env["sources"].items() if ref != "music"}
    infos["take_twin"] = resolver_module.probe_source(FFPROBE, twin)
    resolver = env["pkg"].MappingResolver(infos, {k: v for k, v in env["resolver"]._music.items()})

    def use_twin(timeline):
        timeline["tracks"][0]["items"][4]["source"]["ref"] = "take_twin"
    plan = env["pkg"].build_plan(support.mutate(env["document"], use_twin), resolver)
    result = env["package"].export_package(plan, tmp_path / "exports", "fcpxml", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    root = ET.parse(next(result.folder.glob("*.fcpxml"))).getroot()
    moving = [a for a in root.findall("./resources/asset") if a.attrib.get("hasVideo") == "1" and _src(a).endswith(".mp4")]
    assert len(moving) == 4
    assert len({_src(a) for a in moving}) == 4 and len({a.attrib["name"].lower() for a in root.findall("./resources/asset")}) == len(root.findall("./resources/asset"))
    assert len([p for p in (result.folder / "media").iterdir() if p.suffix == ".mp4"]) == 4  # + the still copy


def test_broken_fixture_missing_duration_is_red(env, tmp_path):
    remux = next(p for p in (env["folder"] / "media").iterdir() if p.suffix == ".mp4")
    text = (Path(support.HERE) / "broken-missing-duration.fcpxml").read_text(encoding="utf-8")
    broken = tmp_path / "broken.fcpxml"
    broken.write_text(text.replace("{MOVING_URI}", support.submodule("export_fcpxml").file_uri(remux)), encoding="utf-8")
    report = env["verify"].verify(broken, ffprobe=FFPROBE, expected_spine_clips=1, expected_music_clips=0)
    assert report["ok"] is False
    assert report["durationless_video_assets"] == [str(remux)]
    assert any("without duration" in failure for failure in report["failures"])


@pytest.mark.parametrize("breakage, expected", [
    (lambda t: t.replace('version="1.9"', 'version="1.13"', 1), "version"),
    (lambda t: re.sub(r'(<asset [^>]*start="0s") duration="[^"]+"(?= hasVideo="1" hasAudio="0")', r"\1", t, count=1), "without duration"),
    (lambda t: re.sub(r'duration="(\d+)/(\d+)s"', lambda m: f'duration="{int(m.group(1)) / int(m.group(2)):.4f}s"', t, count=1), "decimal"),
    (lambda t: re.sub(r'src="file:///[^"]*media/[^"]+"', 'src="file:///C:/does/not/exist.mp4"', t, count=1), "missing files"),
    (lambda t: re.sub(r"\n\s*<asset-clip [^>]*name=\"A again\"[^>]*/>", "", t, count=1), "spine"),
    (lambda t: t.replace('audioRole="music"', 'audioRole="effects"'), "music clips"),
    (lambda t: t[: len(t) // 2], "parse"),
])
def test_verifier_turns_red_for_each_gate(env, tmp_path, breakage, expected):
    text = env["fcpxml"].read_text(encoding="utf-8")
    broken = tmp_path / "broken.fcpxml"
    broken.write_text(breakage(text), encoding="utf-8")
    report = env["verify"].verify(broken, ffprobe=FFPROBE, expected_spine_clips=4, expected_music_clips=1)
    assert report["ok"] is False
    assert any(expected in failure for failure in report["failures"]), report["failures"]


def test_verifier_red_for_a_one_frame_remux_and_for_a_remux_with_audio(env, tmp_path):
    text = env["fcpxml"].read_text(encoding="utf-8")
    one = tmp_path / "one.mp4"
    support.run(FFMPEG, "-f", "lavfi", "-i", "testsrc2=s=1280x704:r=24", "-frames:v", "1", "-c:v", "libx264", "-an", str(one))
    file_uri = support.submodule("export_fcpxml").file_uri
    first_src = re.search(r'src="(file:///[^"]*media/[^"]+)"', text).group(1)
    broken = tmp_path / "one.fcpxml"
    broken.write_text(text.replace(first_src, file_uri(one)), encoding="utf-8")
    report = env["verify"].verify(broken, ffprobe=FFPROBE, expected_spine_clips=4, expected_music_clips=1)
    assert report["ok"] is False and report["nonmoving_assets"] == [{"path": str(one), "decoded_frames": 1}]
    with_audio = tmp_path / "with-audio.fcpxml"
    with_audio.write_text(text.replace(first_src, file_uri(env["sources"]["take_a24"])), encoding="utf-8")
    report = env["verify"].verify(with_audio, ffprobe=FFPROBE, expected_spine_clips=4, expected_music_clips=1)
    assert report["ok"] is False and any("not a video-only remux" in f for f in report["failures"])


def test_export_fails_closed_when_the_verifier_fails(env, tmp_path):
    """A broken FCPXML inside the export: no package folder, no partial folder, verify_failed with the report."""
    def corrupt(path: Path) -> None:
        path.write_text(re.sub(r'(<asset [^>]*start="0s") duration="[^"]+"(?= hasVideo="1" hasAudio="0")', r"\1", path.read_text(encoding="utf-8"), count=1), encoding="utf-8")

    exports = tmp_path / "exports"
    with pytest.raises(env["pkg"].ExportError) as error:
        env["package"].export_package(env["plan"], exports, "fcpxml", ffmpeg=FFMPEG, ffprobe=FFPROBE, verify_hook=corrupt)
    assert error.value.code == "verify_failed"
    assert error.value.details["ok"] is False
    assert list(exports.iterdir()) == []


def test_edl_is_cmx3600_for_v1_with_clip_names_and_source_files(env):
    edl_module = support.submodule("export_edl")
    text = (env["folder"] / "Cut-1.edl").read_bytes().decode("utf-8")
    assert text.startswith("TITLE: Cut 1\r\nFCM: NON-DROP FRAME\r\n")
    events = edl_module.parse_edl_events(text)
    assert [e["num"] for e in events] == ["001", "002", "003", "004", "005"]
    assert [(e["rec_in"], e["rec_out"]) for e in events] == [
        ("01:00:00:00", "01:00:01:06"), ("01:00:01:06", "01:00:02:02"), ("01:00:02:02", "01:00:02:08"),
        ("01:00:02:08", "01:00:02:20"), ("01:00:02:20", "01:00:03:20")]
    assert (events[0]["src_in"], events[0]["src_out"]) == ("00:00:00:01", "00:00:01:07")
    assert events[2]["reel"] == "BL"
    assert (events[4]["src_in"], events[4]["src_out"]) == ("00:00:01:16", "00:00:02:16")
    assert events[0]["reel"] == events[4]["reel"] and events[0]["reel"] != events[1]["reel"]
    assert all(len(e["reel"]) <= 8 for e in events)
    blocks = text.split("\r\n\r\n")
    a1 = next(b for b in blocks if b.startswith("001"))
    remux = next(p for p in (env["folder"] / "media").iterdir() if "take-a24" in p.name)
    assert f"* FROM CLIP NAME: {remux.name}" in a1 and f"* SOURCE FILE: {remux}" in a1
    assert "* LOC: 01:00:01:07 BLUE    B in" in text


def test_edl_kind_writes_edl_package_without_fcpxml(env, tmp_path):
    result = env["package"].export_package(env["plan"], tmp_path / "exports", "edl", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    names = sorted(p.name for p in result.folder.iterdir())
    assert not any(n.endswith(".fcpxml") for n in names) and any(n.endswith(".edl") for n in names)
    assert result.manifest["verification"] is None
    assert "The EDLs carry picture only; the music is not in them." in result.manifest["warnings"]


def test_csvs_list_cuts_and_markers(env):
    clips = next(env["folder"].glob("*-clips.csv")).read_text(encoding="utf-8-sig").splitlines()
    assert clips[0].startswith("id,track,type,record_in,record_out")
    assert clips[2].startswith("c_b1,V1,clip,30,50,01:00:01:06,01:00:02:02,20,take_b48,")
    markers = next(env["folder"].glob("*-markers.csv")).read_text(encoding="utf-8-sig").splitlines()
    assert markers[1] == "m1,31,01:00:01:07,1.292,0,B in,"


def test_file_uri_round_trips_windows_paths_with_spaces(env):
    fcpxml_module = support.submodule("export_fcpxml")
    path = env["sources"]["take_a24"]
    uri = fcpxml_module.file_uri(path)
    assert uri.startswith("file:///") and "%20" in uri and " " not in uri
    assert env["verify"].uri_to_path(uri) == path.resolve()


def test_every_asset_names_its_file_in_one_media_rep(env):
    """X2: FCPXML 1.9 declares <!ELEMENT asset (media-rep+, metadata?)> and no src on asset (video, still, audio)."""
    assets = env["xml"].findall("./resources/asset")
    assert len(assets) == 6  # 3 moving remuxes, 1 still, clip audio, music
    kinds = set()
    for asset in assets:
        path = env["verify"].uri_to_path(_src(asset))
        kinds.add(path.suffix)
        assert [child.tag for child in asset] == ["media-rep"]
    assert kinds == {".mp4", ".png", ".wav"}
    assert env["result"].manifest["verification"]["dtd_valid"] is True


@pytest.mark.parametrize("breakage, expected", [
    (lambda t: re.sub(r'<asset ([^>]*)>\s*<media-rep kind="original-media" src="([^"]+)"/>\s*</asset>', r'<asset \1 src="\2"/>', t, count=1),
     "carries src"),
    (lambda t: re.sub(r'(<asset [^>]*>\s*)<media-rep [^>]*/>', r"\1", t, count=1), "has no <media-rep>"),
    (lambda t: t.replace('kind="original-media"', 'kind="master"', 1), "is not original-media"),
    (lambda t: re.sub(r'(<asset [^>]*format=")r\d+"', r'\1r999"', t, count=1), "names no resource"),
    (lambda t: re.sub(r'(<asset-clip ref=")r\d+"', r'\1r998"', t, count=1), "names no resource"),
    (lambda t: re.sub(r'(<format id=")r(\d+)"(.*?)(<format id=")r\d+"', r'\1r\2"\3\4r\2"', t, count=1, flags=re.S), "ID twice"),
])
def test_verifier_fails_closed_on_fcpxml_1_9_structure(env, tmp_path, breakage, expected):
    text = env["fcpxml"].read_text(encoding="utf-8")
    broken_text = breakage(text)
    assert broken_text != text
    broken = tmp_path / "broken.fcpxml"
    broken.write_text(broken_text, encoding="utf-8")
    report = env["verify"].verify(broken, ffprobe=FFPROBE, expected_spine_clips=4, expected_music_clips=1, decode=False)
    assert report["ok"] is False and report["dtd_valid"] is False
    assert any(expected in failure for failure in report["failures"]), report["failures"]


def test_resolve_written_fcpxml_passes_the_structure_gate():
    """Control: the artist's own Resolve re-export (media-rep, DTD-valid). Never copied into the repo."""
    booth = Path(os.environ.get("FILM_SUITE_RESOLVE_FCPXML") or "")
    if not os.environ.get("FILM_SUITE_RESOLVE_FCPXML") or not booth.is_file():
        pytest.skip("set FILM_SUITE_RESOLVE_FCPXML to a Resolve-written FCPXML export")
    verify = support.submodule("export_verify")
    assert verify._structure_failures(ET.parse(booth).getroot()) == []
