"""Media knows sound files (lane fs-msnd).

``POST /media/list`` lists wav, mp3, flac, opus, ogg, oga, m4a and aac as kind ``audio`` (the
timeline's own AUDIO_SUFFIXES, one list), each with its header facts (duration, samples, rate,
channels, codec) and its mark id ``file:<sha256>`` (the id /projects/timeline/audio/add gives it),
read once and cached per (path, mtime, size) within the listing's own sound budget. A broken file
is listed with a plain ``probe_error``. ``POST /media/probe`` answers the same facts for one sound
file; ``POST /media/peaks`` a small waveform. ``/media/feed`` filters kind ``audio`` and lists a
finished generated sound (a take whose file is a sound file) as kind ``audio``. Marks key a sound
file by its ``file:<sha256>``. Every route is an agent tool with the same answer.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import subprocess
import time
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.p5_prj_roots_fixture import approve_folders
from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
needs_ffmpeg = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
SOUND_SUFFIXES = {".wav", ".mp3", ".flac", ".opus", ".ogg", ".oga", ".m4a", ".aac"}


def _ff(*args: str) -> None:
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=300)


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture()
def clean(api, monkeypatch, tmp_path, tmp_path_factory):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "_la"))
    monkeypatch.setattr(api, "MEDIA_PROBE_CACHE", {})
    monkeypatch.setattr(api, "MEDIA_PEAKS_CACHE", api.collections.OrderedDict(), raising=False)
    monkeypatch.setattr(api, "FFMPEG_PATH", FFMPEG)
    monkeypatch.setattr(api, "FFPROBE_PATH", FFPROBE)
    # Changed by w24-rest (flaky under suite load): the listing reads sound facts within a wall-clock budget (1.5 s); under
    # load ~10 ffprobe runs overran it and a different test found sounds unread each run. Only the budget test is about
    # time and sets its own budget; every other test reads all its files, whatever the machine's load (count cap stays).
    monkeypatch.setattr(api, "MEDIA_LIST_SOUND_PROBE_BUDGET_S", float("inf"))
    # The module-wide sound files live under the session temp folder: the artist approved it.
    approve_folders(api, tmp_path, tmp_path_factory.getbasetemp())
    return api


@pytest.fixture(scope="module")
def sounds(tmp_path_factory):
    """Edge cases: stereo 48 kHz wav, mono 44.1 kHz wav, a VBR mp3, flac, opus, ogg, m4a, aac,
    a 0-byte wav, a header-only wav (0 samples) and a renamed text file."""
    if not FFMPEG.is_file():
        pytest.skip("ffmpeg is required")
    folder = tmp_path_factory.mktemp("snd") / "Sounds"
    folder.mkdir()
    out = {
        "stereo48": folder / "stereo 48k.wav", "mono44": folder / "mono 44k.wav", "vbr": folder / "vbr.mp3",
        "flac": folder / "room.flac", "opus": folder / "whoosh.opus", "ogg": folder / "door.ogg",
        "m4a": folder / "song.m4a", "aac": folder / "hit.aac",
    }
    _ff("-f", "lavfi", "-i", "sine=f=1000:sample_rate=48000:d=2", "-ac", "2", "-c:a", "pcm_s16le", str(out["stereo48"]))
    _ff("-f", "lavfi", "-i", "sine=f=440:sample_rate=44100:d=1.5", "-ac", "1", "-c:a", "pcm_s16le", str(out["mono44"]))
    _ff("-f", "lavfi", "-i", "anoisesrc=d=3:c=pink:r=44100:a=0.3", "-c:a", "libmp3lame", "-q:a", "4", str(out["vbr"]))
    _ff("-i", str(out["stereo48"]), str(out["flac"]))
    _ff("-i", str(out["stereo48"]), "-c:a", "libopus", str(out["opus"]))
    _ff("-i", str(out["stereo48"]), "-c:a", "libvorbis", str(out["ogg"]))
    _ff("-i", str(out["stereo48"]), "-c:a", "aac", str(out["m4a"]))
    _ff("-i", str(out["stereo48"]), "-c:a", "aac", "-f", "adts", str(out["aac"]))
    (folder / "empty.wav").write_bytes(b"")
    out["empty"] = folder / "empty.wav"
    _ff("-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "0", "-c:a", "pcm_s16le", str(folder / "zero.wav"))
    out["zero"] = folder / "zero.wav"
    (folder / "notes.mp3").write_text("this is not a sound file\n", encoding="utf-8")
    out["fake"] = folder / "notes.mp3"
    return out


def _list(api, *roots: Path) -> dict:
    return asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(r) for r in roots])))


def _by_name(result: dict) -> dict:
    return {asset["name"]: asset for asset in result["assets"]}


# ------------------------------------------------------------------- one list


def test_media_and_audio_add_share_one_suffix_set(api):
    footage = api._timeline_module("footage")
    audio = {suffix for suffix, kind in api.MEDIA_EXTENSIONS.items() if kind == "audio"}
    assert audio == set(footage.AUDIO_SUFFIXES) == SOUND_SUFFIXES
    assert {s for s, k in api.MEDIA_EXTENSIONS.items() if k != "audio"} == {".png", ".jpg", ".jpeg", ".webp", ".mp4"}


# --------------------------------------------------------------- probe edges


@needs_ffmpeg
def test_listing_gives_every_sound_kind_audio_with_facts_and_its_mark_id(clean, sounds):
    api = clean
    result = _list(api, sounds["stereo48"].parent)
    assets = _by_name(result)
    for key in ("stereo48", "mono44", "vbr", "flac", "opus", "ogg", "m4a", "aac"):
        asset = assets[sounds[key].name]
        assert asset["kind"] == "audio", asset
        assert asset["duration"] > 0 and asset["samples"] > 0 and asset["sample_rate"] in (44100, 48000), asset
        assert asset["item_id"] == "file:" + hashlib.sha256(sounds[key].read_bytes()).hexdigest()
        assert "probe_error" not in asset
    stereo, mono = assets["stereo 48k.wav"], assets["mono 44k.wav"]
    assert (stereo["channels"], stereo["sample_rate"], stereo["samples"], stereo["codec"]) == (2, 48000, 96000, "pcm_s16le")
    assert (mono["channels"], mono["sample_rate"], mono["samples"]) == (1, 44100, 66150)
    assert abs(stereo["duration"] - 2.0) < 1e-3 and abs(mono["duration"] - 1.5) < 1e-3
    assert abs(assets["vbr.mp3"]["duration"] - 3.0) < 0.1 and assets["vbr.mp3"]["codec"] == "mp3"
    assert result["summary"]["sounds_unread"] == 0 and result["errors"] == []


@needs_ffmpeg
def test_broken_sound_files_are_listed_with_a_readable_reason(clean, sounds):
    assets = _by_name(_list(clean, sounds["stereo48"].parent))
    assert assets["empty.wav"]["kind"] == "audio" and assets["empty.wav"]["probe_error"] == "The file is empty."
    assert assets["notes.mp3"]["probe_error"] == "No sound could be read from this file."
    assert assets["zero.wav"]["probe_error"] == "No sound could be read from this file."
    for name in ("empty.wav", "notes.mp3", "zero.wav"):
        assert "duration" not in assets[name] and "item_id" not in assets[name]


@needs_ffmpeg
def test_sound_facts_are_read_once_per_file_version(clean, sounds, monkeypatch, tmp_path):
    api = clean
    root = tmp_path / "once"
    root.mkdir()
    target = root / "line.wav"
    target.write_bytes(sounds["mono44"].read_bytes())
    calls = []
    real = api._media_sound_header
    monkeypatch.setattr(api, "_media_sound_header", lambda p: (calls.append(str(p)), real(p))[1])
    first, second = _list(api, root), _list(api, root)
    assert len(calls) == 1 and first["assets"] == second["assets"]
    os.utime(target, (time.time() + 5, time.time() + 5))
    _list(api, root)
    assert len(calls) == 2, "a touched file is read again"


# ------------------------------------------------------------------- bounds


def test_sound_probing_has_its_own_budget_and_the_rest_is_listed_unread(clean, monkeypatch, tmp_path):
    api = clean
    root = tmp_path / "many"
    root.mkdir()
    now = time.time()
    for i in range(12):
        path = root / f"s{i:02d}.wav"
        path.write_bytes(b"RIFF")
        os.utime(path, (now - i, now - i))
    seen = []
    monkeypatch.setattr(api, "MEDIA_LIST_SOUND_PROBE_MAX", 5)
    monkeypatch.setattr(api, "_media_sound_facts", lambda p: (seen.append(p.name), {"duration": 1.0, "samples": 48000, "sample_rate": 48000, "channels": 1, "codec": "pcm_s16le"})[1])
    result = _list(api, root)
    assert seen == [f"s{i:02d}.wav" for i in range(5)], "the newest files are read first"
    assert result["summary"]["sounds_unread"] == 7
    assert len(result["assets"]) == 12 and all(a["kind"] == "audio" for a in result["assets"])
    unread = [a for a in result["assets"] if "duration" not in a]
    assert len(unread) == 7 and all("probe_error" not in a for a in unread)


def test_sound_time_budget_holds(clean, monkeypatch, tmp_path):
    api = clean
    root = tmp_path / "slow"
    root.mkdir()
    for i in range(6):
        (root / f"s{i}.flac").write_bytes(b"fLaC")

    def slow(path):
        time.sleep(0.15)
        return {"duration": 1.0, "samples": 1, "sample_rate": 48000, "channels": 1, "codec": "flac"}

    monkeypatch.setattr(api, "MEDIA_LIST_SOUND_PROBE_BUDGET_S", 0.2)
    monkeypatch.setattr(api, "_media_sound_facts", slow)
    started = time.monotonic()
    result = _list(api, root)
    assert time.monotonic() - started < 1.0
    assert 1 <= 6 - result["summary"]["sounds_unread"] <= 2


def test_existing_file_cap_holds_with_sound_in_the_mix(clean, monkeypatch, tmp_path):
    api = clean
    root = tmp_path / "mix"
    root.mkdir()
    now = time.time()
    for i in range(30):
        path = root / (f"p{i}.png" if i % 3 == 0 else f"c{i}.mp4" if i % 3 == 1 else f"s{i}.wav")
        path.write_bytes(b"x")
        os.utime(path, (now - i, now - i))
    monkeypatch.setattr(api, "MEDIA_LIST_MAX_FILES", 10)
    monkeypatch.setattr(api, "_media_sound_facts", lambda p: {"probe_error": "No sound could be read from this file."})
    monkeypatch.setattr(api, "probe_media", lambda p: (_ for _ in ()).throw(AssertionError("videos are never probed while listing")))
    result = _list(api, root)
    assert len(result["assets"]) == 10 and result["summary"]["truncated_reason"] == "file_cap"
    assert {a["kind"] for a in result["assets"]} == {"image", "video", "audio"}


# --------------------------------------------------------------- one file


@needs_ffmpeg
def test_probe_route_answers_sound_facts_confined(clean, sounds, tmp_path):
    api = clean
    root = sounds["stereo48"].parent
    good = asyncio.run(api.media_probe(api.MediaProbeRequest(path=str(sounds["stereo48"]), approved_roots=[str(root)])))
    assert good["kind"] == "audio" and good["samples"] == 96000 and good["channels"] == 2 and good["duration"] == 2.0
    bad = asyncio.run(api.media_probe(api.MediaProbeRequest(path=str(sounds["fake"]), approved_roots=[str(root)])))
    assert bad == {"error": "Media probe failed: No sound could be read from this file."}
    outside = asyncio.run(api.media_probe(api.MediaProbeRequest(path=str(sounds["stereo48"]), approved_roots=[str(tmp_path)])))
    assert "error" in outside


@needs_ffmpeg
def test_peaks_route_is_a_small_waveform_cached_and_path_free(clean, sounds, monkeypatch, tmp_path):
    api = clean
    root = sounds["stereo48"].parent
    request = api.MediaPeaksRequest(path=str(sounds["mono44"]), approved_roots=[str(root)], buckets=50)
    first = asyncio.run(api.media_peaks(request))
    assert first["buckets"] == 50 and len(first["peaks"]) == 50 and first["samples"] == 66150 and first["channels"] == 1
    assert all(-1.0 <= lo <= hi <= 1.0 for lo, hi in first["peaks"])
    # lavfi sine is 1/8 full scale: every bucket of a 1.5 s tone holds its whole swing.
    assert all(abs(hi - 0.125) < 0.005 and abs(lo + 0.125) < 0.005 for lo, hi in first["peaks"]), first["peaks"][:3]
    assert first["item_id"] == "file:" + hashlib.sha256(sounds["mono44"].read_bytes()).hexdigest()
    assert str(root) not in json.dumps(first)
    monkeypatch.setattr(api, "_timeline_peaks_decode", lambda p: (_ for _ in ()).throw(AssertionError("cached")))
    assert asyncio.run(api.media_peaks(request)) == first
    picture = tmp_path / "pic.png"
    picture.write_bytes(b"x")
    refused = asyncio.run(api.media_peaks(api.MediaPeaksRequest(path=str(picture), approved_roots=[str(tmp_path)])))
    assert refused["error"].endswith("Only sound files have a waveform here.")


# --------------------------------------------------- generated sound in the feed


_SOUND_TAKE = "studio:" + "5" * 8 + "-5555-4555-8555-" + "5" * 12


@needs_ffmpeg
def test_a_generated_sound_is_a_media_item_of_kind_audio_like_a_take(clean, sounds, tmp_path):
    """The contract the voice lane produces: a ready ledger row whose file is a sound file."""
    api = clean
    from tests.backend.test_jobs_list_route import _PROJECT_ID
    voice = tmp_path / "voice take 1.wav"
    voice.write_bytes(sounds["mono44"].read_bytes())
    video = SimpleNamespace(studio_job_id="studio:" + "6" * 8 + "-6666-4666-8666-" + "6" * 12, state="ready", project_id=_PROJECT_ID,
                            request={"args": {"prompt": "Night bus, rain"}}, target_id="minimax-h3-t2v", completed_at=2000.0,
                            published_path=str(tmp_path / "take.mp4"), requested_basename="take.mp4")
    sound = SimpleNamespace(studio_job_id=_SOUND_TAKE, state="ready", project_id=_PROJECT_ID,
                            request={"args": {"prompt": "Sk: We missed the last bus.", "seed": 4, "duration_seconds": 1.5}},
                            target_id="voice-local", completed_at=3000.0, published_path=str(voice), requested_basename="voice take 1.wav", row_contract=3)
    store = SimpleNamespace(list_recent=lambda **kw: [sound, video], get_job=lambda job_id: sound if job_id == _SOUND_TAKE else (_ for _ in ()).throw(KeyError(job_id)))
    with mock.patch.object(api, "_comfy_store", return_value=store), mock.patch.object(api, "_image_media_window", return_value=([], False)), \
            mock.patch.object(api, "_media_marks_read", return_value={"items": {_SOUND_TAKE: {"rating": 4, "kept": True, "kept_at": 3100.0}}}):
        scope = "film_owner:" + _PROJECT_ID
        feed = asyncio.run(api.media_feed(api.MediaFeedRequest(schema="studio.media-feed/1", owner_scope=scope)))
        only = asyncio.run(api.media_feed(api.MediaFeedRequest(schema="studio.media-feed/1", owner_scope=scope, kind="audio")))
        kept = asyncio.run(api.media_feed(api.MediaFeedRequest(schema="studio.media-feed/1", owner_scope=scope, mark="kept")))
        peaks = asyncio.run(api.media_peaks(api.MediaPeaksRequest(owner_scope=scope, studio_job_id=_SOUND_TAKE, buckets=16)))
        foreign = asyncio.run(api.media_peaks(api.MediaPeaksRequest(owner_scope="film_owner:prj_" + "7" * 32, studio_job_id=_SOUND_TAKE)))
    item = next(i for i in feed["items"] if i["item_id"] == _SOUND_TAKE)
    assert item["kind"] == "audio" and item["module"] == "shoot" and item["prompt"] == "Sk: We missed the last bus."
    assert item["settings"] == {"duration_seconds": 1.5, "seed": 4} and item["has_file"] is True
    assert item["kept"] is True and item["rating"] == 4
    assert feed["counts"]["audio"] == 1 and feed["counts"]["video"] == 1
    assert [i["item_id"] for i in only["items"]] == [_SOUND_TAKE]
    assert [i["item_id"] for i in kept["items"]] == [_SOUND_TAKE], "the Kept filter includes sound"
    assert peaks["buckets"] == 16 and peaks["samples"] == 66150
    assert foreign["error"].endswith("That sound is not in this project.")
    assert str(tmp_path) not in json.dumps([feed, peaks])


# --------------------------------------------------------------------- marks


def test_marks_key_a_sound_file_by_its_content_id(api, tmp_path):
    ref = "file:" + "ab" * 32
    with mock.patch.object(api, "_active_hermes_home", return_value=tmp_path):
        request = api.MediaMarksWriteRequest(schema="studio.media-marks/1", owner_scope="film_owner:scratch", expected_revision=0,
                                             changes=[{"item_id": ref, "rating": 3, "kept": True, "tags": ["rain"]}])
        out = api._media_marks_write(request)
        read = api._media_marks_read("film_owner:scratch")
    assert out["items"][ref]["rating"] == 3 and out["items"][ref]["kept"] is True and out["items"][ref]["tags"] == ["rain"]
    assert read["items"] == out["items"]
    with pytest.raises(Exception):
        api.MediaMarkChange(item_id="file:" + "ab" * 31)


# -------------------------------------------------------------- agent parity


@needs_ffmpeg
def test_agent_tools_answer_exactly_the_routes(clean, sounds):
    api = clean
    tools = load_tools()
    names = {name for name, *_ in tools.ROUTE_TOOLS}
    assert {"continuo_media_list", "continuo_media_probe", "continuo_media_peaks", "continuo_media_feed"} <= names
    handlers = tools.handlers_for(api)
    root = str(sounds["stereo48"].parent)

    def call(name, **args):
        out = json.loads(asyncio.run(handlers[name](args)))
        assert out["ok"], out
        return out["data"]

    listed = call("continuo_media_list", approved_roots=[root])
    assert listed == _list(api, Path(root))
    assert {a["kind"] for a in listed["assets"]} == {"audio"}
    peaks = call("continuo_media_peaks", path=str(sounds["stereo48"]), approved_roots=[root], buckets=24)
    assert peaks == asyncio.run(api.media_peaks(api.MediaPeaksRequest(path=str(sounds["stereo48"]), approved_roots=[root], buckets=24)))
    described = dict((name, text) for name, _m, _p, text in tools.ROUTE_TOOLS)
    assert "kind audio" in described["continuo_media_list"] and "audio" in described["continuo_media_feed"]


@needs_ffmpeg
def test_a_real_ledger_job_output_with_a_sound_file_is_a_sound_item_with_its_recipe(clean, sounds, tmp_path):
    """The voice lane's contract, on the REAL JobStore (no GPU, no ComfyUI): a ledger row of the project
    whose published file (publication lease release) is a sound file in its frozen destination lists in
    /media/feed as kind audio with the take's settings, its waveform comes from /media/peaks by the take
    id, and its recipe is read from the file's sidecar by /recipe/read (the recipe link of a video take)."""
    api = clean
    from tests.backend.test_jobs_list_route import _PACKAGE_NAME, _PROJECT_ID, _load_package
    package = _load_package()
    job_store = __import__("importlib").import_module(f"{_PACKAGE_NAME}.job_store")
    out = tmp_path / "voices"
    out.mkdir()
    store = job_store.JobStore(tmp_path / "gen.sqlite3", clock=lambda: 5000.0)
    try:
        request = package.GenerationRequest(client_request_id="voice-1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
                                            args={"prompt": "Sk: We missed the last bus.", "seed": 4, "duration_seconds": 1.5},
                                            save_to=str(out / "voice take 1.wav"), approved_roots=[str(out)], project_id=_PROJECT_ID)
        record = store.create_or_get_job(request, connection_id="local-loopback", frozen_destination=str(out), requested_basename="voice take 1.wav")
        store.set_output_identity(record.studio_job_id, {"filename": "voice take 1.wav"})
        store.transition(record.studio_job_id, "ready")
        lease = store.acquire_publication_lease(record.studio_job_id, "voice-owner", now=5000.0, lease_seconds=60)
        wav = out / "voice take 1.wav"
        wav.write_bytes(sounds["mono44"].read_bytes())
        published = store.release_publication_lease(record.studio_job_id, lease.owner_id, lease.token, now=5001.0, published_path=str(wav),
                                                    source_media_sha256="a" * 64, published_file_sha256="b" * 64)
        # The recipe as /recipe/stamp writes it for a take (the same envelope builder), next to the sound file.
        entry = {"prompt": "Sk: We missed the last bus.", "seed": 4, "providerId": "comfyui-local", "targetId": "minimax-h3-t2v"}
        api.write_recipe_sidecar(wav, api._recipe_envelope(entry, job_id=record.studio_job_id, approved_roots=[str(out)]))
        scope = "film_owner:" + _PROJECT_ID
        with mock.patch.object(api, "_comfy_store", return_value=store), mock.patch.object(api, "_image_media_window", return_value=([], False)),                 mock.patch.object(api, "_media_marks_read", return_value={"items": {}}):
            feed = asyncio.run(api.media_feed(api.MediaFeedRequest(schema="studio.media-feed/1", owner_scope=scope, kind="audio")))
            peaks = asyncio.run(api.media_peaks(api.MediaPeaksRequest(owner_scope=scope, studio_job_id=record.studio_job_id, buckets=24)))
        read = asyncio.run(api.recipe_read(api.RecipeReadRequest(path=published.published_path, approved_roots=[str(out)])))
    finally:
        store.close()
    assert [i["item_id"] for i in feed["items"]] == [record.studio_job_id]
    item = feed["items"][0]
    assert (item["kind"], item["module"], item["has_file"], item["settings"]) == ("audio", "shoot", True, {"duration_seconds": 1.5, "seed": 4})
    assert peaks.get("samples") == 66150 and peaks.get("buckets") == 24, peaks
    assert (read.get("recipe") or {}).get("job_id") == record.studio_job_id and read["recipe"]["entry"]["prompt"] == "Sk: We missed the last bus.", read
    assert str(out) not in json.dumps([feed, peaks])
