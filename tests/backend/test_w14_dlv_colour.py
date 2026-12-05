"""w14-dlv item 2 (CUT-061, BCK-037): the colour space comes from the source.

Reference: Apple's FCPXML 1.9 DTD, ``format colorSpace`` in the form ``<cp>-<tc>-<mc> (<name>)``
(ISO/IEC 23001-8 code points; named: Rec. 709, Rec. 2020, Rec. 2020 PQ, Rec. 2020 HLG) and ffmpeg's
``-color_primaries / -color_trc / -colorspace`` stream tags, which Resolve and Premiere read on import.
One dominant space per timeline: Rec. 2020 (with the sources' transfer) only when every moving source
says bt2020; Rec. 709 when the sources say bt709 or nothing.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
assert FFMPEG.is_file() and FFPROBE.is_file(), "ffmpeg and ffprobe are required (fail closed, never skipped)"
TAGS = {
    "hlg": ["-vf", "setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc"],
    "pq": ["-vf", "setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc"],
    "709": ["-vf", "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709"],
}


def _source(root: Path, name: str, tags: list[str]) -> Path:
    out = root / f"{name}.mp4"
    support.run(FFMPEG, "-f", "lavfi", "-i", "testsrc2=s=640x352:r=24", "-frames:v", "30", "-c:v", "libx264", "-preset", "ultrafast",
                "-qp", "0", "-pix_fmt", "yuv420p", *tags, "-an", str(out))
    return out


def _doc(refs: list[str]):
    items = [{"id": f"c{n}", "type": "clip", "duration_frames": 6, "source": {"kind": "take", "ref": ref}, "source_in_frame": 0,
              "source_rate": {"num": 24, "den": 1}, "audio": "off", "enabled": True, "label": ref, "note": ""} for n, ref in enumerate(refs)]
    tl = {"id": "tl", "name": "Colour", "rate": {"num": 24, "den": 1}, "format": {"width": 640, "height": 352, "fit": "fit"},
          "start_tc_frame": 0, "transitions": [], "markers": [],
          "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": items}]}
    return {"schema": "studio.timeline/1", "state": {"active": "tl", "timelines": [tl], "slots": []}}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    resolver_module = support.submodule("resolver")
    root = tmp_path_factory.mktemp("w14colour")
    media = root / "media"
    media.mkdir()
    paths = {"untagged": _source(media, "untagged", []), **{k: _source(media, k, v) for k, v in TAGS.items()}}
    infos = {ref: resolver_module.probe_source(FFPROBE, path) for ref, path in paths.items()}
    resolver = pkg.MappingResolver(infos, {})
    export = support.submodule("export_package").export_package
    out = {}
    for case, refs, kinds in (("709", ["untagged", "709"], ("fcpxml", "film:review", "film:prores_422hq")),
                              ("hlg", ["hlg", "hlg"], ("fcpxml", "film:review", "film:prores_422hq")),
                              ("pq", ["pq"], ("fcpxml",)),
                              ("mixed", ["hlg", "709"], ("fcpxml",))):
        plan = pkg.build_plan(_doc(refs), resolver)
        out[(case, "plan")] = plan
        for kind in kinds:
            name, _, quality = kind.partition(":")
            extra = {"quality": quality} if quality else {}
            result = export(plan, root / "out", name, ffmpeg=FFMPEG, ffprobe=FFPROBE, **extra)
            key = "film" if name == "film" else "fcpxml"
            out[(case, kind)] = result.folder / result.manifest["files"][key]["name"]
            out[(case, kind, "manifest")] = result.manifest
    return {"infos": infos, "out": out}


def _probe(path: Path) -> dict:
    raw = subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=codec_name,profile,color_primaries,color_transfer,color_space", "-of", "json", str(path)],
                         capture_output=True, text=True, check=True).stdout
    stream = json.loads(raw)["streams"][0]
    print(path.name, json.dumps(stream))
    return stream


def test_the_resolver_reads_the_source_colour(env):
    infos = env["infos"]
    assert (infos["hlg"].color_primaries, infos["hlg"].color_transfer, infos["hlg"].color_space) == ("bt2020", "arib-std-b67", "bt2020nc")
    assert (infos["untagged"].color_primaries, infos["untagged"].color_transfer, infos["untagged"].color_space) == (None, None, None)


@pytest.mark.parametrize("case,want", [("709", "1-1-1 (Rec. 709)"), ("hlg", "9-18-9 (Rec. 2020 HLG)"), ("pq", "9-16-9 (Rec. 2020 PQ)"),
                                       ("mixed", "1-1-1 (Rec. 709)")])
def test_fcpxml_sequence_colour_space_follows_the_sources(env, case, want):
    root = ET.parse(env["out"][(case, "fcpxml")]).getroot()
    seq_format = root.find(".//sequence").attrib["format"]
    fmt = next(f for f in root.iter("format") if f.attrib["id"] == seq_format)
    assert fmt.attrib["colorSpace"] == want
    assert env["out"][(case, "plan")].color.fcpxml == want


def test_each_source_format_keeps_its_own_space(env):
    root = ET.parse(env["out"][("mixed", "fcpxml")]).getroot()
    spaces = sorted({f.attrib["colorSpace"] for f in root.iter("format")})
    assert spaces == ["1-1-1 (Rec. 709)", "9-18-9 (Rec. 2020 HLG)"]


@pytest.mark.parametrize("kind", ["film:review", "film:prores_422hq"])
def test_rendered_film_is_tagged_rec709(env, kind):
    stream = _probe(env["out"][("709", kind)])
    assert (stream["color_primaries"], stream["color_transfer"], stream["color_space"]) == ("bt709", "bt709", "bt709")


@pytest.mark.parametrize("kind", ["film:review", "film:prores_422hq"])
def test_rendered_film_of_hlg_sources_is_tagged_bt2020(env, kind):
    stream = _probe(env["out"][("hlg", kind)])
    assert (stream["color_primaries"], stream["color_transfer"], stream["color_space"]) == ("bt2020", "arib-std-b67", "bt2020nc")


def test_manifest_names_the_colour_space(env):
    assert env["out"][("hlg", "film:review", "manifest")]["color"]["name"] == "Rec. 2020 HLG"
    assert env["out"][("709", "fcpxml", "manifest")]["color"]["name"] == "Rec. 709"
