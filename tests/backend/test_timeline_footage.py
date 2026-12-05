"""The artist's own footage in the cut (lane fs-t4 item 1): file:<sha256> sources.

* /projects/timeline/footage/add (agent tool continuo_timeline_footage_add) confines each path to
  the project's approved folders AS THE MANIFEST HOLDS THEM, hashes once (cache by path + size +
  mtime), probes (frames, rational rate incl. 23.976 / 29.97 / 48 / 50, size, audio, codec, vfr) and
  answers by id, never by path.
* The id goes into a clip through /projects/timeline/apply like a take; the resolver fills the facts,
  read(resolve) answers it online with a stream URL and without a path.
* A moved, changed, never-added or no-longer-approved file resolves offline with its reason; the clip
  stays in the document.
* Export: a cut of 23.976 + 48 + 50 (with sound) footage, a VFR phone clip, a Shoot take and a still
  with a space and a digit in its name -> film (frame count = cut length), FCP7 and FCPXML packages
  verified; the VFR clip is conformed by frame (every frame once, constant rate) and the package says so.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
TAKE = "studio:" + "ab12cd34" * 4  # the 32-hex ledger spelling


def _ff(*args: str) -> None:
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=300)


def make_footage(folder: Path) -> dict[str, Path]:
    folder.mkdir(parents=True, exist_ok=True)
    out = {"r23976": folder / "street 23976.mp4", "r2997": folder / "r2997.mp4", "r48": folder / "r48.mp4",
           "r50": folder / "pan-50-sound.mov", "vfr": folder / "phone vfr.mp4", "still": folder / "title card 2.png"}
    x264 = ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"]
    _ff("-f", "lavfi", "-i", "testsrc2=s=640x352:r=24000/1001", "-frames:v", "48", *x264, str(out["r23976"]))
    _ff("-f", "lavfi", "-i", "testsrc2=s=640x352:r=30000/1001", "-frames:v", "60", *x264, str(out["r2997"]))
    _ff("-f", "lavfi", "-i", "testsrc2=s=640x352:r=48", "-frames:v", "96", *x264, str(out["r48"]))
    _ff("-f", "lavfi", "-i", "testsrc2=s=640x352:r=50", "-f", "lavfi", "-i", "sine=f=440:sample_rate=48000",
        "-frames:v", "100", "-t", "2", *x264, "-c:a", "aac", "-shortest", str(out["r50"]))
    # A phone-like clip: 1 s at 30 fps, then 1 s at 15 fps, variable timestamps kept.
    _ff("-f", "lavfi", "-i", "testsrc2=s=640x352:r=30:d=1", "-f", "lavfi", "-i", "testsrc2=s=640x352:r=15:d=1",
        "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-fps_mode", "vfr", *x264, str(out["vfr"]))
    _ff("-f", "lavfi", "-i", "smptehdbars=s=800x600", "-frames:v", "1", str(out["still"]))
    return out


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture(scope="module")
def footage_files(tmp_path_factory):
    return make_footage(tmp_path_factory.mktemp("footage") / "My Footage")


@pytest.fixture
def env(api, tmp_path, footage_files, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    folder = footage_files["r48"].parent
    created = store.create_project(directory, name="Own footage", approved_roots=[str(folder)])
    ref = {"project_id": created["project"]["project_id"]}
    take_file = tmp_path / "take.mp4"
    _ff("-f", "lavfi", "-i", "testsrc=s=640x352:r=24", "-frames:v", "36", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(take_file))
    take = SimpleNamespace(project_id=ref["project_id"], state="ready", published_path=str(take_file), request={})
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "_comfy_store", return_value=SimpleNamespace(get_job=lambda r: take if r == TAKE else (_ for _ in ()).throw(KeyError(r)))),
               mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    yield SimpleNamespace(api=api, ref=ref, call=call, directory=directory, folder=folder, files=footage_files,
                          store=store.project_store, tmp=tmp_path)
    for patch in patches:
        patch.stop()


def add(env, *keys):
    out = env.call("continuo_timeline_footage_add", project_ref=env.ref, paths=[str(env.files[k]) for k in keys])
    assert out["ok"], out
    return out["data"]


def test_add_answers_ids_and_exact_facts_never_paths(env):
    data = add(env, "r23976", "r2997", "r48", "r50", "vfr", "still")
    assert data["errors"] == []
    by = {Path(env.files[k]).name: f for k, f in zip(["r23976", "r2997", "r48", "r50", "vfr", "still"], data["footage"])}
    for name, fact in by.items():
        assert fact["name"] == name
        assert fact["ref"] == "file:" + hashlib.sha256((env.folder / name).read_bytes()).hexdigest()
    assert (by["street 23976.mp4"]["frames"], by["street 23976.mp4"]["rate"]) == (48, {"num": 24000, "den": 1001})
    assert (by["r2997.mp4"]["frames"], by["r2997.mp4"]["rate"]) == (60, {"num": 30000, "den": 1001})
    assert (by["r48.mp4"]["frames"], by["r48.mp4"]["rate"]) == (96, {"num": 48, "den": 1})
    assert (by["pan-50-sound.mov"]["frames"], by["pan-50-sound.mov"]["rate"], by["pan-50-sound.mov"]["has_audio"]) == (100, {"num": 50, "den": 1}, True)
    assert by["r48.mp4"]["has_audio"] is False and by["r48.mp4"]["codec"] == "h264" and by["r48.mp4"]["width"] == 640
    assert by["phone vfr.mp4"]["vfr"] is True and by["phone vfr.mp4"]["frames"] == 45 and by["r48.mp4"]["vfr"] is False
    assert by["title card 2.png"]["kind"] == "still" and by["title card 2.png"]["frames"] is None
    text = json.dumps(data)
    assert str(env.folder) not in text and env.folder.as_posix() not in text


def test_add_is_confined_to_the_manifest_folders(env, tmp_path):
    stray = tmp_path / "stray.mp4"
    stray.write_bytes(env.files["r48"].read_bytes())
    data = env.call("continuo_timeline_footage_add", project_ref=env.ref,
                    paths=[str(stray), str(env.folder / ".." / "x.mp4"), str(env.folder / "missing.mp4")])["data"]
    assert data["footage"] == [] and [e["code"] for e in data["errors"]] == ["outside_roots", "outside_roots", "file_missing"]
    # The caller cannot widen the roots: the request has no such field.
    widened = env.call("continuo_timeline_footage_add", project_ref=env.ref, paths=[str(stray)], approved_roots=[str(tmp_path)])
    assert widened["ok"] is False, widened


def test_the_content_is_hashed_once_per_path_size_and_mtime(env):
    footage = env.api._timeline_module("footage")
    calls = []
    index = footage.FootageIndex(env.tmp / "idx.json", env.ref["project_id"], probe=lambda p: footage.probe_footage(p, ffprobe=FFPROBE),
                                 hasher=lambda p: calls.append(p) or footage.sha256_file(p))
    first = index.add(env.files["r48"])
    again = index.add(env.files["r48"])
    assert first == again and len(calls) == 1
    os.utime(env.files["r48"], ns=(env.files["r48"].stat().st_atime_ns, env.files["r48"].stat().st_mtime_ns + 10_000_000))
    path, facts = index.locate(first["ref"], [str(env.folder)])
    assert path == env.files["r48"] and len(calls) == 2  # touched: hashed again once, same bytes, still online
    index.locate(first["ref"], [str(env.folder)])
    assert len(calls) == 2


def apply_append(env, ref, label, **extra):
    current = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["revision"]
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=current,
                   ops=[{"op": "append", "clip": {"source": {"kind": "media", "ref": ref}, "label": label, **extra}, "track": "V1"}])
    assert out["ok"] and "error" not in out["data"], out
    return out["data"]


def test_footage_goes_into_the_cut_like_a_take_and_resolves_online_without_a_path(env):
    added = {f["name"]: f for f in add(env, "r48", "still")["footage"]}
    apply_append(env, added["r48.mp4"]["ref"], "r48")
    apply_append(env, added["title card 2.png"]["ref"], "Title", duration_frames=72)
    read = env.call("continuo_timeline_read", project_ref=env.ref, resolve=True)["data"]
    items = read["state"]["timelines"][0]["tracks"][0]["items"]
    assert [i["duration_frames"] for i in items] == [48, 72]  # 96 frames at 48 fps = 2 s = 48 at 24
    assert items[0]["source_rate"] == {"num": 48, "den": 1} and items[0]["media_info"]["frames"] == 96
    assert items[1]["media_info"]["frames"] is None
    facts = {s["ref"]: s for s in read["sources"]}
    video, still = facts[added["r48.mp4"]["ref"]], facts[added["title card 2.png"]["ref"]]
    assert video["status"] == "online" and video["kind"] == "media" and video["stream_url"].startswith("hermes-media://stream/")
    assert still["status"] == "online" and "stream_url" not in still
    assert "path" not in video and str(env.folder) not in json.dumps({k: v for k, v in read.items() if k != "sources"})
    assert video["footage"] == {"name": "r48.mp4", "codec": "h264", "vfr": False}


def test_moved_changed_unknown_or_unapproved_footage_is_offline_with_its_reason_never_dropped(env):
    added = {f["name"]: f for f in add(env, "r2997", "r23976")["footage"]}
    apply_append(env, added["r2997.mp4"]["ref"], "a")
    apply_append(env, added["street 23976.mp4"]["ref"], "b")
    unknown = "file:" + "0" * 64
    state = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    doc = state["state"]
    clip = json.loads(json.dumps(doc["timelines"][0]["tracks"][0]["items"][0]))
    clip["id"], clip["source"]["ref"] = "c_unknown", unknown
    doc["timelines"][0]["tracks"][0]["items"].append(clip)
    env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=state["revision"], state=doc)
    # p5d-med (CUT-079): a file moved INSIDE the approved folders is relinked by its bytes
    # (test_p5d_med_relink.py); moved out of them it is file_missing.
    moved = env.tmp / "r2997-moved.mp4"
    os.replace(env.files["r2997"], moved)
    try:
        original = env.files["r23976"].read_bytes()
        env.files["r23976"].write_bytes(original[:-16] + b"\0" * 16)
        try:
            reasons = {s["ref"]: s.get("reason") for s in env.call("continuo_timeline_read", project_ref=env.ref, resolve=True)["data"]["sources"]}
            assert reasons == {added["r2997.mp4"]["ref"]: "file_missing", added["street 23976.mp4"]["ref"]: "changed", unknown: "not_found"}
        finally:
            env.files["r23976"].write_bytes(original)
    finally:
        os.replace(moved, env.files["r2997"])
    manifest = env.store.read_project(env.directory)
    env.store.write_metadata(env.directory, project_id=env.ref["project_id"], expected_revision=manifest["revision"], name=manifest["name"], approved_roots=[])
    read = env.call("continuo_timeline_read", project_ref=env.ref, resolve=True)["data"]
    assert {s["ref"]: s.get("reason") for s in read["sources"]}[added["r2997.mp4"]["ref"]] == "outside_roots"
    assert len(read["state"]["timelines"][0]["tracks"][0]["items"]) == 3  # nothing dropped
    refused = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=read["revision"],
                       ops=[{"op": "append", "clip": {"source": {"kind": "media", "ref": added["r2997.mp4"]["ref"]}, "label": "x"}, "track": "V1"}])
    error = refused.get("error") or refused["data"].get("error")
    assert error["code"] == "source_offline" and "outside_roots" in error["message"]


def test_both_take_id_spellings_resolve(env):
    resolver = env.api._timeline_module("resolver")
    # integrate/b: the local TAKE_ID_BODY duplicate was dropped at the merge with fs/h3pin (handoff tlpkg3);
    # the resolver now loads the one definition from generation/take_ids.py. Same exact pattern, checked here.
    assert resolver.TAKE_RE.pattern == "^studio:(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$"
    for ref in (TAKE, "studio:11111111-2222-3333-4444-555555555555"):
        assert resolver.TAKE_RE.fullmatch(ref)
    assert not resolver.TAKE_RE.fullmatch("studio:" + "a" * 31) and not resolver.TAKE_RE.fullmatch("studio:" + "-" * 36)


def _export(env, document, kind):
    body = {"schema": "studio.timeline-export-request/1", "project_ref": env.ref, "kind": kind, "document": document, "wait_ms": 20000}
    answer = env.call("continuo_timeline_export", **body)
    assert "state" in answer["data"], answer
    state = answer["data"]
    for _ in range(40):
        if state["state"] not in {"waiting", "running"}:
            break
        state = env.call("continuo_timeline_export_status", job_id=state["job_id"], wait_ms=20000)["data"]
    assert state["state"] == "done", json.dumps(state)[:1500]
    return state["result"], env.directory / state["result"]["folder"]


def test_a_cut_of_mixed_rate_footage_a_vfr_clip_a_take_and_a_still_exports_frame_exact(env):
    added = {f["name"]: f for f in add(env, "r23976", "r48", "r50", "vfr", "still")["footage"]}
    apply_append(env, added["street 23976.mp4"]["ref"], "Street")
    current = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["revision"]
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=current,
                   ops=[{"op": "append", "clip": {"source": {"kind": "take", "ref": TAKE}, "label": "Take"}, "track": "V1"}])
    assert out["ok"] and "error" not in out["data"], out
    apply_append(env, added["r48.mp4"]["ref"], "Fast")
    apply_append(env, added["pan-50-sound.mov"]["ref"], "Pan", audio="on")
    apply_append(env, added["phone vfr.mp4"]["ref"], "Phone")
    apply_append(env, added["title card 2.png"]["ref"], "Title", duration_frames=48)
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    items = read["state"]["timelines"][0]["tracks"][0]["items"]
    total = sum(i["duration_frames"] for i in items)
    assert [i["source"]["kind"] for i in items] == ["media", "take", "media", "media", "media", "media"]
    document = {"schema": "studio.timeline/1", "project_id": env.ref["project_id"], "revision": read["revision"], "state": read["state"]}
    film, folder = _export(env, document, "film")
    movie = folder / film["files"]["film"]
    assert support.submodule("resolver").count_frames(FFPROBE, movie) == total == film["total_frames"]
    assert any("variable frame rate" in w and "conformed by frame" in w for w in film["warnings"]), film["warnings"]
    for kind in ("fcp7", "fcpxml"):
        result, folder = _export(env, document, kind)
        assert result["verification"]["ok"] is True and result["verification"]["storyline_clips"] == 6, result
        media = sorted((folder / "media").iterdir())
        assert len(media) == 6 and any(p.name.endswith("-still.png") and " " not in p.name for p in media)
        conformed = next(p for p in media if "phone-vfr" in p.name or "phone_vfr" in p.name)
        rates = subprocess.run([str(FFPROBE), "-v", "error", "-count_packets", "-select_streams", "v:0", "-show_entries",
                                "stream=avg_frame_rate,r_frame_rate,nb_read_packets", "-of", "csv=p=0", str(conformed)],
                               capture_output=True, text=True, check=True).stdout.strip().split(",")
        assert rates[0] == rates[1] and int(rates[2]) == 45, rates  # constant rate, every recorded frame once
        assert any("conformed by frame" in w for w in result["warnings"])
        text = (folder / result["files"][kind]).read_text(encoding="utf-8")
        assert str(env.folder) not in text  # the XML names the package's own media copies
    env.exported = folder


CODE_W, CODE_H, CODE_BITS = 384, 64, 6


def _coded_frames(first: int, count: int) -> bytes:
    """Gray frames whose index n is written as stripes: bar b (64 px wide) is white when bit b of n is set."""
    import numpy as np

    frames = np.zeros((count, CODE_H, CODE_W), np.uint8)
    for k in range(count):
        for b in range(CODE_BITS):
            if (first + k) >> b & 1:
                frames[k, :, b * 64:(b + 1) * 64] = 255
    return frames.tobytes()


def _read_stripe_codes(path: Path) -> list[int]:
    import numpy as np

    proc = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-map", "0:v:0", "-fps_mode", "passthrough",
                           "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True, check=True, timeout=300)
    data = np.frombuffer(proc.stdout, np.uint8).reshape(-1, CODE_H, CODE_W)
    bars = data.reshape(len(data), CODE_H, CODE_BITS, 64).mean(axis=(1, 3))
    return [sum(1 << b for b in range(CODE_BITS) if row[b] > 127) for row in bars]


def test_a_vfr_clip_is_conformed_to_each_recorded_frame_once_in_order(tmp_path):
    """CUT-217: the conform must show recorded frame k as frame k, whatever the ffmpeg version.

    The phone-like source has 30 frames at 30 fps and then 15 at 15 fps. Each frame carries its
    index as a stripe code, so a duplicate or a dropped frame anywhere in the clip is caught, not
    only a wrong count (with only a frame cap, ffmpeg 9 kept a duplicate in the middle and lost the
    last frame)."""
    raw_a, raw_b = tmp_path / "a.gray", tmp_path / "b.gray"
    raw_a.write_bytes(_coded_frames(0, 30))
    raw_b.write_bytes(_coded_frames(30, 15))
    source = tmp_path / "phone coded.mp4"
    gray = ["-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{CODE_W}x{CODE_H}"]
    _ff(*gray, "-framerate", "30", "-i", str(raw_a), *gray, "-framerate", "15", "-i", str(raw_b),
        "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-fps_mode", "vfr",
        "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "yuv420p", str(source))
    assert _read_stripe_codes(source) == list(range(45))
    info = support.submodule("resolver").probe_source(FFPROBE, source)
    assert info.vfr is True and info.frames == 45 and info.rate == __import__("fractions").Fraction(24000, 1001)
    target = tmp_path / "conformed.mp4"
    support.submodule("export_package").conform_vfr(info, target, ffmpeg=FFMPEG, should_cancel=None)
    assert _read_stripe_codes(target) == list(range(45))
    rates = subprocess.run([str(FFPROBE), "-v", "error", "-count_packets", "-select_streams", "v:0", "-show_entries",
                            "stream=avg_frame_rate,r_frame_rate,nb_read_packets", "-of", "csv=p=0", str(target)],
                           capture_output=True, text=True, check=True).stdout.strip().split(",")
    assert rates == ["24000/1001", "24000/1001", "45"], rates


PINS = repository_root() / "checks" / "fixtures" / "timeline" / "footage-ops"


@pytest.mark.parametrize("name", ["footage-append", "footage-mixed", "footage-in-out"])
def test_the_agent_tool_places_footage_exactly_as_the_artist_did(env, name):
    """P12: the op lists the page-live section TlFoot pins (Add to cut on a folder file, a mixed
    take + footage pick, the source monitor's IN-OUT insert) give the same document through the
    agent's continuo_timeline_apply; the facts come from the route's resolver (footage lookup and
    take probe answer the pinned facts)."""
    pinned = json.loads((PINS / f"{name}.json").read_text(encoding="utf-8"))
    facts = pinned["resolve"]
    original = env.api._timeline_lookups

    def lookups(project_id):
        found = original(project_id)

        def footage(ref):
            fact = facts[ref]
            if "kind" not in fact:
                raise KeyError(ref)
            return env.files["r48"], fact

        found["footage"] = footage
        take = next((fact for ref, fact in facts.items() if ref.startswith("studio:")), None)
        if take:
            found["probe"] = lambda _path: {"frames": take["media_info"]["frames"], "rate": take["source_rate"], "width": take["media_info"]["width"],
                                            "height": take["media_info"]["height"], "has_audio": take["media_info"]["has_audio"]}
        return found

    ledger = env.api._comfy_store().get_job
    takes = {ref for ref in facts if ref.startswith("studio:")}
    job = SimpleNamespace(project_id=env.ref["project_id"], state="ready", published_path=str(env.files["r48"]), request={})
    store = SimpleNamespace(get_job=lambda ref: job if ref in takes else ledger(ref))
    with mock.patch.object(env.api, "_timeline_lookups", side_effect=lookups), mock.patch.object(env.api, "_comfy_store", return_value=store):
        seeded = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=0, state=pinned["before_state"], label="start", by="artist")
        assert seeded["ok"] and seeded["data"]["revision"] == 1, seeded
        out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=pinned["ops"])
        assert out["ok"] and "error" not in out["data"], out
        read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    assert read["by"] == "hermes"
    assert json.dumps(read["state"], sort_keys=True) == json.dumps(pinned["after"], sort_keys=True), f"{name}: the agent's document differs"


def test_an_empty_or_muted_music_lane_exports_as_no_song():
    """Every new cut has music: null (schema default); the header's mute writes enabled:false.
    Both export without a song instead of refusing (abf29c5: 'Music track M1 has no music.')."""
    model = support.submodule("model")
    resolver_module = support.submodule("resolver")
    info = resolver_module.SourceInfo(Path("x.mp4"), 48, __import__("fractions").Fraction(24), 640, 352, False)
    clip = {"id": "c_1", "type": "clip", "duration_frames": 48, "source": {"kind": "media", "ref": "file:" + "1" * 64}, "source_in_frame": 0,
            "source_rate": {"num": 24, "den": 1}, "media_info": {"frames": 48, "width": 640, "height": 352, "has_audio": False},
            "audio": "off", "enabled": True, "label": "a", "note": "", "anchors": {"in": None, "out": None}}

    class Sources:
        def resolve(self, source):
            return info

        def resolve_music(self, music):
            raise AssertionError("a muted or empty lane is never resolved")

    for lane in ({"id": "M1", "kind": "music", "enabled": True, "locked": False, "music": None},
                 {"id": "M1", "kind": "music", "enabled": False, "locked": False, "music": {"track_sha256": "b" * 64, "map_id": "c" * 64,
                  "record_start_frame": 0, "source_in_frame": 0, "duration_frames": 48, "gain_db": 0}}):
        state = {"active": "tl_1", "timelines": [{"id": "tl_1", "name": "Cut", "rate": {"num": 24, "den": 1}, "format": {"width": 640, "height": 352, "fit": "fit"},
                 "start_tc_frame": 0, "markers": [], "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": [clip]}, lane]}]}
        plan = model.build_plan({"state": state}, Sources())
        assert plan.music is None and plan.total_frames == 48
