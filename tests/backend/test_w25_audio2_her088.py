"""Lane w25-audio2 item 5 (P1 HER-088): Hermes reaches the Audio page's Use in Cut with a song map by tools alone.

The artist's window (Install 130, Sample film 2, sound/song-a.mp3 analysed earlier from another folder): continuo_music_open
answered analysed=true, but continuo_music_analysis said "That track could not be analysed." (a stored Beat This! entry
crashed the engine check), and continuo_use_in_cut needed song.map_id from continuo_music_map, which needed an evidence_id
no tool handed out. Reference: the Audio page itself (use-shoot-music-map.js: evidence import -> map resolve -> Use in Cut).

Here: a real song is analysed in one folder, the same bytes are copied into the project's own folder (another path), and
the chain open -> use_in_cut(path + range) -> music_map -> fit_to_beats runs on tool answers only, no id from elsewhere.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import time
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path, monkeypatch):
    assert FFMPEG.is_file(), "ffmpeg is required (FFMPEG_PATH)"
    before = {k: v for k, v in os.environ.items() if k.startswith("KMP_")}
    # The analysis engine's imports set OpenMP switches in os.environ; the fixture gives the process its env back.
    for name in ("KMP_DUPLICATE_LIB_OK", "KMP_INIT_AT_FORK"):
        monkeypatch.setenv(name, os.environ.get(name, "")) if name in os.environ else monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    monkeypatch.setenv("FILM_SUITE_BEAT_ENGINE_DIR", str(tmp_path / "no-engine"))
    old, sound = tmp_path / "bench-old", tmp_path / "Sound"
    old.mkdir()
    sound.mkdir()
    (tmp_path / "project").mkdir()
    song = old / "song-a.wav"
    # 12 s of a 120 bpm click over a tone: real audio the librosa engine analyses in a few seconds.
    subprocess.run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i",
                    "aevalsrc='0.2*sin(2*PI*110*t)+0.8*sin(2*PI*1000*t)*lt(mod(t,0.5),0.03)':s=22050:d=12",
                    "-ac", "1", str(song)], check=True, capture_output=True, timeout=60)
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    created = store.create_project(tmp_path / "project", name="Sample film 2", approved_roots=[str(old), str(sound)])
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE)]
    for patch in patches:
        patch.start()
    api._load_music_analysis()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    # The earlier analysis, from the OLD folder (the bench path of the artist's window).
    started = call("continuo_music_analyse_start", path=str(song), project_ref=ref, engine="librosa")
    assert started["ok"], started
    deadline = time.monotonic() + 120
    while True:
        status = call("continuo_music_analyse_status", job_id=started["data"]["job_id"])
        if status["data"].get("status") != "running" or time.monotonic() > deadline:
            break
        time.sleep(0.2)
    assert status["data"]["status"] == "done", status
    copy = sound / "song-a.wav"
    shutil.copyfile(song, copy)
    yield SimpleNamespace(api=api, ref=ref, call=call, copy=copy)
    for patch in patches:
        patch.stop()
    for name in ("KMP_DUPLICATE_LIB_OK", "KMP_INIT_AT_FORK"):
        os.environ.pop(name, None) if name not in before else os.environ.__setitem__(name, before[name])


def test_open_hands_out_the_map_ids_for_the_copied_song(env):
    opened = env.call("continuo_music_open", path=str(env.copy), project_ref=env.ref)
    assert opened["ok"], opened
    data = opened["data"]
    assert data["analysed"] is True
    assert isinstance(data.get("evidence_id"), str) and len(data["evidence_id"]) == 64, data.get("evidence_id")
    assert isinstance(data.get("map_id"), str) and len(data["map_id"]) == 64, data.get("map_id")
    mapped = env.call("continuo_music_map", track_sha256=data["track_sha256"], evidence_id=data["evidence_id"], project_ref=env.ref)
    assert mapped["ok"] and mapped["data"]["map"]["map_id"] == data["map_id"], mapped


def test_analysis_reads_the_stored_result_by_content_hash(env):
    with mock.patch.object(env.api.music_analysis, "analyze", side_effect=AssertionError("must not analyse again")):
        out = env.call("continuo_music_analysis", path=str(env.copy), project_ref=env.ref)
    assert out["ok"] and not out["data"].get("error"), out
    assert out["data"]["beats"], out


def test_hermes_chain_open_use_in_cut_with_range_fit_to_beats(env):
    opened = env.call("continuo_music_open", path=str(env.copy), project_ref=env.ref)["data"]
    placed = env.call("continuo_use_in_cut", project_ref=env.ref, path=str(env.copy), range={"start": 2.0, "end": 10.0})
    assert placed["ok"], placed
    op = placed["data"]["placed"]
    assert placed["data"]["use"] == "song" and op["op"] == "place_music"
    assert op["map_id"] == opened["map_id"] and op["track_sha256"] == opened["track_sha256"]
    assert (op["record_start_frame"], op["source_in_frame"], op["duration_frames"]) == (0, 48, 192)
    music_map = env.call("continuo_music_map", track_sha256=opened["track_sha256"], evidence_id=opened["evidence_id"], project_ref=env.ref)["data"]["map"]
    rev = placed["data"]["revision"]
    take = {"source": {"kind": "take", "ref": "t1"}, "source_in_frame": 0, "duration_frames": 30,
            "media_info": {"frames": 361, "width": 1280, "height": 704, "has_audio": False}}
    added = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=rev, ops=[{"op": "append", "clip": take}])["data"]
    fit = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=added["revision"],
                   ops=[{"op": "fit_to_beats", "clips": added["created"], "grid": "beat", "map": music_map}])
    assert fit["ok"], fit
    result = fit["data"]["results"][0]
    assert result["fitted"] and not result["skipped"], result


def test_a_range_on_a_song_without_analysis_is_refused_by_name(env, tmp_path):
    fresh = env.copy.with_name("other.wav")
    subprocess.run([str(FFMPEG), "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=330:d=3", str(fresh)], check=True, timeout=60)
    out = env.call("continuo_use_in_cut", project_ref=env.ref, path=str(fresh), range={"start": 0.5, "end": 2.0})
    assert out["ok"] is False and out["data"]["error"]["code"] == "song_not_analysed", out


def test_a_stored_beat_this_entry_is_checked_without_a_crash(api):
    """The artist's case: a stored Beat This! analysis; the engine check read `.get` on the requested engine name
    (None) and every continuo_music_analysis call answered "That track could not be analysed."."""
    api._load_music_analysis()
    engine = api.music_analysis
    record = {"id": engine._beat_engine.ENGINE_ID, "calibration": engine._beat_cal.CALIBRATION_VERSION}
    with mock.patch.object(engine._beat_engine, "locate", return_value=Path("beat-this")):
        assert engine._is_current_engine_entry({"engine": record}, None) is True
        assert engine._is_current_engine_entry({"engine": {**record, "calibration": "old"}}, None) is False
