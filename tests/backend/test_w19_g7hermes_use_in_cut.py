"""Lane w19-g7hermes item 5 (CUT-071): continuo_use_in_cut, the Audio page's "Use in Cut" as one Hermes verb.

Reference: the hand button (src/audio/audio-use-in-cut.js, src/timeline/view/timeline-song.js songOps):
* an analysed song with its map: place_music at the start of the cut, IN-OUT (seconds) as source_in_frame /
  duration_frames at the cut's rate, one revision (one undo step);
* a sound file without a map: /projects/timeline/audio/add with place {role: music, at_frame: 0}.
Both through the same routes, so the document equals the one the button's calls make. Before this lane the agent
had to chain three calls no description named (the tool did not exist).
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

MAP_ID, TRACK = "a" * 64, "b" * 64
FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    sounds = tmp_path / "Sound"
    sounds.mkdir()
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Use in cut", approved_roots=[str(sounds)])
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    yield SimpleNamespace(api=api, ref=ref, call=call, sounds=sounds, store=store.project_store, directory=directory)
    for patch in patches:
        patch.stop()


def _songs(env):
    state = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]
    tracks = state["timelines"][0]["tracks"]
    return [item for track in tracks if track["kind"] == "audio" and track.get("role") == "music" for item in track["items"]]


def test_the_tool_exists_on_its_route(api):
    rows = {name: (method, path) for name, method, path, _d in load_tools().ROUTE_TOOLS}
    assert rows["continuo_use_in_cut"] == ("POST", "/projects/timeline/use-in-cut")


def test_song_range_lands_like_the_button_in_one_revision(env):
    out = env.call("continuo_use_in_cut", project_ref=env.ref,
                   song={"track_sha256": TRACK, "map_id": MAP_ID, "seconds": 264.0, "name": "song-a"},
                   range={"start": 12.5, "end": 30.25})
    assert out["ok"], out
    data = out["data"]
    assert data["use"] == "song" and data["revision"] == 1
    # songOps: 24 fps -> source_in round(12.5*24) = 300, duration floor(30.25*24) - 300 = 426, at frame 0
    assert data["placed"] == {"op": "place_music", "track_sha256": TRACK, "map_id": MAP_ID,
                              "record_start_frame": 0, "source_in_frame": 300, "duration_frames": 426}
    [song] = _songs(env)
    assert song["source"] == {"kind": "media", "ref": "file:" + TRACK} and song["map_id"] == MAP_ID
    assert (song["record_start_frame"], song["source_in_frame"], song["duration_frames"]) == (0, 300, 426)


def test_whole_song_and_a_conflict_is_refused(env):
    out = env.call("continuo_use_in_cut", project_ref=env.ref, song={"track_sha256": TRACK, "map_id": MAP_ID, "seconds": 10.0})
    assert out["ok"] and out["data"]["placed"]["duration_frames"] == 240
    stale = env.call("continuo_use_in_cut", project_ref=env.ref, expected_revision=0,
                     song={"track_sha256": TRACK, "map_id": MAP_ID, "seconds": 10.0})
    assert stale["ok"] is False and stale["data"]["error"]["code"] == "timeline_conflict"


def test_invalid_requests_are_refused_with_a_code(env):
    both = env.call("continuo_use_in_cut", project_ref=env.ref, path="x.wav",
                    song={"track_sha256": TRACK, "map_id": MAP_ID, "seconds": 10.0})
    assert both["ok"] is False and both["data"]["error"]["code"] == "use_in_cut_invalid"
    backwards = env.call("continuo_use_in_cut", project_ref=env.ref, range={"start": 5, "end": 2},
                         song={"track_sha256": TRACK, "map_id": MAP_ID, "seconds": 10.0})
    assert backwards["ok"] is False and backwards["data"]["error"]["code"] == "use_in_cut_invalid"
    assert env.call("continuo_timeline_read", project_ref=env.ref)["data"]["revision"] == 0


def test_a_sound_file_without_a_map_goes_on_the_music_track_whole(env):
    assert FFMPEG.is_file() and FFPROBE.is_file(), "ffmpeg is required (FFMPEG_PATH)"
    wav = env.sounds / "song.wav"
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    "sine=f=440:sample_rate=48000:d=2", "-ac", "2", str(wav)], check=True, timeout=120)
    out = env.call("continuo_use_in_cut", project_ref=env.ref, path=str(wav))
    assert out["ok"], out
    assert out["data"]["use"] == "file" and out["data"]["placed"]["revision"] == 1
    [clip] = _songs(env)
    assert clip["record_start_frame"] == 0 and clip["duration_frames"] == 48 and clip["source"]["ref"].startswith("file:")
    outside = env.call("continuo_use_in_cut", project_ref=env.ref, path=str(env.directory / "nope.wav"))
    assert outside["ok"] is False
