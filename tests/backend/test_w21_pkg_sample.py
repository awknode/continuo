"""w21-pkg item 4 (BCK-212): Sample film, a small rights-cleared project a judge opens and exports with no model.

Reference: DaVinci Resolve / Final Cut Pro open their sample project from the start screen as a COPY. The route
POST /projects/sample/open (agent tool continuo_project_sample) copies dashboard/samples/sample_film into a new
folder, creates the project there and builds script + cut + music with the same route functions the page uses. The
test opens it, changes the cut (swap the first two shots, as a judge would) and exports an MP4 with ffmpeg only.
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
SAMPLE = repository_root() / "backend" / "film-suite" / "dashboard" / "samples" / "sample_film"


@pytest.fixture
def env(tmp_path, monkeypatch):
    api = load_repository_plugin_api()
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE)]
    for patch in patches:
        patch.start()
    handlers = load_tools().handlers_for(api)

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    yield api, call, tmp_path
    for patch in patches:
        patch.stop()


# Changed by w39-p2-sampleB: the pictures are photographic stills AI-generated with Krea 2 Turbo (no longer drawn, so no
# longer CC0): the licence string is pinned exactly instead of startswith("CC0").
LICENCE = "CC0-1.0 (script, music). Pictures: AI-generated with Krea 2 Turbo."
# The JPEG markers a shipped picture may hold (SOI, APP0/JFIF, DQT, SOF0/SOF2, DHT, DRI, SOS, EOI): no APP1-APP15 (EXIF,
# XMP, ICC, Photoshop) and no COM, so nothing that could carry a name, a path or a prompt.
JPEG_MARKERS_ALLOWED = {0xD8, 0xE0, 0xDB, 0xC0, 0xC2, 0xC4, 0xDD, 0xDA, 0xD9}


def _jpeg_markers(data: bytes) -> list[int]:
    assert data[:2] == b"\xff\xd8" and data[-2:] == b"\xff\xd9", "not a whole JPEG"
    out, i = [0xD8], 2
    while i + 4 <= len(data):
        assert data[i] == 0xFF, f"bad marker at {i}"
        out.append(data[i + 1])
        if data[i + 1] == 0xDA:
            return out + [0xD9]
        i += 2 + int.from_bytes(data[i + 2:i + 4], "big")
    raise AssertionError("no scan")


def test_sample_is_small_self_made_and_complete():
    files = [p for p in SAMPLE.rglob("*") if p.is_file() and "__pycache__" not in p.parts]
    assert sum(p.stat().st_size for p in files) < 20 * 1024 * 1024
    manifest = json.loads((SAMPLE / "sample.json").read_text(encoding="utf-8"))
    assert manifest["licence"] == LICENCE and len(manifest["shots"]) == 6
    assert all((SAMPLE / s["picture"]).is_file() and (SAMPLE / s["clip"]).is_file() for s in manifest["shots"]) and (SAMPLE / manifest["music"]).is_file()
    text = (SAMPLE / "script.fountain").read_text(encoding="utf-8")
    assert sum(line.startswith(("INT.", "EXT.")) for line in text.splitlines()) == 3


def test_each_shipped_picture_is_a_1280x720_jpeg_without_metadata():
    """w39-p2-sampleB: the six pictures are copied from catalog/sample-film-src; each is 1280x720 and carries no
    metadata block at all (Pillow sees no info but the JFIF header, the marker walk finds no APPn but APP0, no COM)."""
    from PIL import Image
    manifest = json.loads((SAMPLE / "sample.json").read_text(encoding="utf-8"))
    pictures = [SAMPLE / s["picture"] for s in manifest["shots"]]
    assert [p.name for p in pictures] == [f"shot-0{n}.jpg" for n in range(1, 7)], pictures
    assert sorted(p.name for p in (SAMPLE / "pictures").iterdir()) == [p.name for p in pictures]
    source = repository_root() / "catalog" / "sample-film-src"
    for picture in pictures:
        data = picture.read_bytes()
        assert data == (source / picture.name).read_bytes(), f"{picture.name} is not the committed source"
        markers = _jpeg_markers(data)
        assert set(markers) <= JPEG_MARKERS_ALLOWED, (picture.name, [hex(m) for m in markers])
        assert markers.count(0xE0) == 1 and b"JFIF\x00" in data[:20], picture.name
        with Image.open(picture) as img:
            assert img.format == "JPEG" and img.size == (1280, 720) and img.mode == "RGB", (picture.name, img.format, img.size, img.mode)
            assert not set(img.info) - {"jfif", "jfif_version", "jfif_unit", "jfif_density", "dpi"}, (picture.name, img.info)
            assert not img.getexif() and not img.applist[1:], (picture.name, img.applist)


def test_route_and_tool_exist():
    rows = {name: (method, path) for name, method, path, _d in load_tools().ROUTE_TOOLS}
    assert rows["continuo_project_sample"] == ("POST", "/projects/sample/open")


def test_sample_opens_as_a_copy_edits_and_exports_an_mp4(env):
    api, call, tmp = env
    parent = tmp / "Projects"
    out = call("continuo_project_sample", parent=str(parent))
    assert out["ok"], out
    data = out["data"]
    assert data["project"]["name"] == "Sample film" and data["sample"] == {"scenes": 3, "clips": 6, "music": 1, "timeline_revision": 2, "shots": 6, "storyboard": 6, "previz_cameras": 6}, data  # Changed by owner merge W-22 (BCK-214, w22-dlv): the sample seeds the plan; w39-p2-previz: every scene blocked (6 cameras)
    assert "directory" not in json.dumps(data) and str(tmp) not in json.dumps(data)
    folder = parent / "Sample film"
    # Changed by w23-first (BCK-216): the shot pictures are owned pictures of the project (Media lists each once), not
    # a second copy in the folder; the clips and the pad are still copied.
    assert (folder / "project.json").is_file() and not (folder / "pictures").exists() and (folder / "clips" / "shot-06.mp4").is_file() and (folder / "sound" / "harbour-pad.mp3").is_file()
    ref = {"project_id": data["project"]["project_id"]}
    script = call("continuo_script_read", project_ref=ref)["data"]
    assert len(script["state"]["order"]) == 3, script
    tl = call("continuo_timeline_read", project_ref=ref)["data"]
    timeline = tl["state"]["timelines"][0]
    v1 = next(t for t in timeline["tracks"] if t["id"] == "V1")["items"]
    assert [c["label"] for c in v1][:2] == ["Harbour, wide", "Ines on her suitcase"] and len(v1) == 6
    assert timeline["format"]["width"] == 1280 and timeline["rate"] == {"num": 24, "den": 1}
    # Moving clips, so Cut's viewer streams them (a folder still has no stream_url): w21-pkg bench finding.
    sources = call("continuo_timeline_read", project_ref=ref, resolve=True)["data"]["sources"]
    v1_refs = {c["source"]["ref"] for c in v1}
    assert all(s.get("stream_url", "").startswith("hermes-media://stream/") for s in sources if s["ref"] in v1_refs), sources
    assert all(c["media_info"]["frames"] == 96 for c in v1), v1
    music = [i for t in timeline["tracks"] if t["kind"] == "audio" and t.get("role") == "music" for i in t["items"]]
    assert len(music) == 1, timeline["tracks"]
    # w39-p2-sampleB: the music is exactly as long as the cut, 576 frames (24.0 s at 24 fps), as the route measures it.
    assert music[0]["media_info"]["frames"] == 576 and music[0]["duration_frames"] == 576, music
    # The judge changes the cut: the second shot goes first.
    moved = call("continuo_timeline_apply", project_ref=ref, expected_revision=tl["revision"],
                 ops=[{"op": "move", "clips": [v1[1]["id"]], "to_index": 0}])
    assert moved["ok"], moved
    tl = call("continuo_timeline_read", project_ref=ref)["data"]
    labels = [c["label"] for c in next(t for t in tl["state"]["timelines"][0]["tracks"] if t["id"] == "V1")["items"]]
    assert labels[:2] == ["Ines on her suitcase", "Harbour, wide"], labels
    started = call("continuo_timeline_export", schema="studio.timeline-export-request/1", project_ref=ref, kind="film",
                   document=tl, wait_ms=20000)
    assert started["ok"], started
    state = started["data"]
    for _ in range(60):
        if state["state"] not in {"waiting", "running"}:
            break
        state = call("continuo_timeline_export_status", job_id=state["job_id"], wait_ms=20000)["data"]
    assert state["state"] == "done", state
    mp4 = folder / state["result"]["folder"] / state["result"]["files"]["film"]
    probe = json.loads(subprocess.run([str(FFPROBE), "-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height",
                                       "-of", "json", str(mp4)], capture_output=True, text=True, check=True).stdout)
    kinds = sorted(s["codec_type"] for s in probe["streams"])
    assert kinds == ["audio", "video"], probe
    video = next(s for s in probe["streams"] if s["codec_type"] == "video")
    assert (video["width"], video["height"]) == (1280, 720)
    assert abs(float(probe["format"]["duration"]) - 6 * 96 / 24) < 0.2, probe


def test_a_second_sample_gets_the_next_free_folder_and_the_original_is_untouched(env):
    _api, call, tmp = env
    before = {p.relative_to(SAMPLE).as_posix(): p.read_bytes() for p in SAMPLE.rglob("*") if p.is_file() and "__pycache__" not in p.parts}
    first = call("continuo_project_sample", parent=str(tmp / "P"))
    second = call("continuo_project_sample", parent=str(tmp / "P"))
    assert first["ok"] and second["ok"], (first, second)
    assert first["data"]["project"]["project_id"] != second["data"]["project"]["project_id"]
    assert (tmp / "P" / "Sample film 2" / "project.json").is_file()
    after = {p.relative_to(SAMPLE).as_posix(): p.read_bytes() for p in SAMPLE.rglob("*") if p.is_file() and "__pycache__" not in p.parts}
    assert after == before
