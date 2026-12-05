"""Lane p13-aud item 1 (HER-001): Hermes opens a song with the project's folders, the way the page does.

Reference: the Media routes resolve with the server's list (``_request_roots(..., server_list=True)``,
``routes/media/sound_1.py``); project charter decision 4: "A request can never name its own folders": a sent list only
narrows. On 7f0fdac5 the music routes resolved WITHOUT the server list: Hermes with only ``project_ref`` was refused
("Path is outside every approved root") although the page always sends the folders.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import shutil
import subprocess
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root

_FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "C:/ffmpeg/bin/ffmpeg.exe"


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


def _tools():
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("p13_aud_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _tone(path):
    subprocess.run([_FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i", "aevalsrc='0.5*sin(2*PI*220*t)':s=22050:d=3",
                    "-ac", "1", str(path)], check=True, capture_output=True, timeout=60)


@pytest.fixture()
def env(_api, monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    home = tmp_path / "home"
    home.mkdir()
    recent = _api.studio_core.RecentProjectStore(hermes_home=home)
    patches = [
        mock.patch.object(_api, "_recent_project_store_factory", return_value=recent),
        mock.patch.object(_api, "_project_store_factory", return_value=recent.project_store),
        mock.patch.object(_api, "_image_film_root", return_value=mock.Mock()),
    ]
    for p in patches:
        p.start()
    sound = tmp_path / "sound"
    foreign = tmp_path / "Documents"
    sound.mkdir()
    foreign.mkdir()
    _tone(sound / "song.wav")
    _tone(foreign / "private.wav")
    project_dir = tmp_path / "project"
    project_dir.mkdir()
    created = asyncio.run(_api.projects_create(_api.ProjectCreateRequest(directory=str(project_dir), name="Harbour")))
    project = created["project"]
    ref = _api.ProjectReference(project_id=project["project_id"])
    meta = asyncio.run(_api.projects_metadata(_api.ProjectMetadataRequest(
        project_ref=ref, expected_revision=project["revision"], name="Harbour", approved_roots=[str(sound)])))
    assert meta.get("revision"), meta
    yield {"api": _api, "sound": sound, "foreign": foreign, "ref": ref, "pref": {"project_id": project["project_id"]}}
    for p in patches:
        p.stop()


def _hermes(api, name, args):
    return json.loads(asyncio.run(_tools().handlers_for(api)[name](args)))


def test_hermes_opens_the_projects_song_with_only_project_ref(env):
    song = str(env["sound"] / "song.wav")
    opened = _hermes(env["api"], "continuo_music_open", {"path": song, "project_ref": env["pref"]})
    assert opened["ok"] is True, opened  # base: refused "Path is outside every approved root."
    assert opened["data"]["duration"] == pytest.approx(3.0, abs=0.1)
    assert opened["data"]["peaks"]


def test_the_page_opens_the_projects_song_without_a_sent_list(env):
    api = env["api"]
    song = str(env["sound"] / "song.wav")
    for sent in ([], [str(env["foreign"]) + "-old-place"]):
        opened = asyncio.run(api.music_open(api.MusicOpenRequest(path=song, approved_roots=sent, project_ref=env["ref"])))
        assert opened.get("ok") is True, (sent, opened)
        peaks = asyncio.run(api.music_peaks(api.MusicPeaksRequest(path=song, approved_roots=sent, project_ref=env["ref"])))
        assert peaks.get("ok") is True, (sent, peaks)


def test_hermes_starts_the_analysis_with_only_project_ref(env):
    song = str(env["sound"] / "song.wav")
    started = _hermes(env["api"], "continuo_music_analyse_start", {"path": song, "project_ref": env["pref"], "engine": "librosa"})
    # base: refused before admission; new: the job is admitted (its engine result is not this test's subject)
    assert started["ok"] is True and started["data"].get("job_id"), started
    stop = _hermes(env["api"], "continuo_music_analyse_stop", {"job_id": started["data"]["job_id"]})
    assert stop["ok"] is True, stop


@pytest.mark.parametrize("caller", ["hand", "hermes"])
def test_a_song_outside_every_project_folder_is_refused_by_name(env, caller):
    api = env["api"]
    private = str(env["foreign"] / "private.wav")
    if caller == "hermes":
        for name in ("continuo_music_open", "continuo_music_analyse_start", "continuo_music_peaks"):
            refused = _hermes(api, name, {"path": private, "project_ref": env["pref"]})
            assert refused["ok"] is False and refused["data"]["reason_code"] == "folder_not_approved", (name, refused)
        named = _hermes(api, "continuo_music_open", {"path": str(env["sound"] / "song.wav"),
                                                       "approved_roots": [str(env["foreign"])], "project_ref": env["pref"]})
        assert named["ok"] is False and named["data"]["reason_code"] == "folder_not_approved", named
        return
    for sent in ([], [str(env["foreign"])]):
        refused = asyncio.run(api.music_open(api.MusicOpenRequest(path=private, approved_roots=sent, project_ref=env["ref"])))
        assert refused.get("reason_code") == "folder_not_approved", (sent, refused)
