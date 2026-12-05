"""Lane w45-s6 item 1 (release run finding P1): a clip voice of a project without approved folders speaks.

/voice/import copies a clip into <project>/media/Voice/References when the project has no approved folder
(voice_1.py _voice_import_home). Generate and transcribe located the clip only inside the manifest's approved
folders, so every clip voice of a fresh project refused (FootageError outside_roots -> 503 voice_unavailable).
The folders a project may read are one list (_request_roots with the project, as the image import reads them since
w45-s1 MED-107): the manifest folders plus the project's own media/ and output/. A clip whose file lies in a folder
nobody approved is still refused, for Hermes too, and the refusal names the cause.
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_voice_routes import FFMPEG, FFPROBE, FakeEngine, api  # noqa: F401 - shared fixture

pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")


def _ff(*args):
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=300)


@pytest.fixture
def fresh(api, tmp_path, monkeypatch):  # noqa: F811
    """A project created the way the page creates one today: no approved folder at all."""
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Fresh", approved_roots=[])
    ref = {"project_id": created["project"]["project_id"]}
    refs = tmp_path / "stimmen"
    refs.mkdir()
    _ff("-f", "lavfi", "-i", "sine=f=220:sample_rate=48000:d=6", "-ac", "2", str(refs / "Fisher_Ref.wav"))
    jobs = api._comfy_job_store_module.JobStore(tmp_path / "gen.sqlite3")
    engine = FakeEngine(tmp_path)
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "_comfy_store", return_value=jobs),
               mock.patch.object(api, "_voice_comfy", return_value=engine),
               mock.patch.object(api, "_image_media_window", return_value=([], False)),
               mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    def settle():
        for _ in range(3):
            for thread in list(api._VOICE_THREADS):
                thread.join(120)

    yield SimpleNamespace(api=api, ref=ref, call=call, refs=refs, engine=engine, jobs=jobs, settle=settle, tmp=tmp_path,
                          directory=directory)
    for patch in patches:
        patch.stop()
    jobs.close()


def _bind(env, voice, words="The tide's turning."):
    state = env.call("continuo_voice_state_read", project_ref=env.ref)["data"]
    voice = {**voice, "words": words}
    line = {"id": "line_0123456789ab", "character": "Fisher", "text": "The gulls know first.", "direction": ""}
    others = [v for v in state["voices"] if v["id"] != voice["id"]]
    body = {"voices": [*others, voice], "characters": {"Fisher": voice["id"]}, "lines": [line], "takes": state["takes"]}
    written = env.call("continuo_voice_state_write", project_ref=env.ref, expected_revision=state["revision"], state=body)
    assert written["ok"], written
    return line


def test_a_clip_imported_into_a_fresh_project_speaks_and_transcribes(fresh):
    out = fresh.call("continuo_voice_import", project_ref=fresh.ref, paths=[str(fresh.refs / "Fisher_Ref.wav")],
                     source_roots=[str(fresh.refs)])
    assert out["ok"], out
    (voice,) = out["data"]["voices"]
    copied = fresh.directory / "media" / "Voice" / "References" / "Fisher_Ref.wav"
    assert copied.is_file()  # where the import puts it in a project without approved folders
    line = _bind(fresh, {k: voice[k] for k in ("id", "name", "source", "clip", "description", "seed", "profile")})
    spoken = fresh.call("continuo_voice_generate", project_ref=fresh.ref, line_id=line["id"], target_id="drama3-clone-v1",
                        count=1, values={"seed": 3})
    assert spoken["ok"] and spoken["http_status"] == 200, spoken
    fresh.settle()
    takes = fresh.call("continuo_voice_takes", project_ref=fresh.ref, line_id=line["id"])["data"]["takes"]
    assert [t["state"] for t in takes] == ["ready"], takes
    assert [kind for kind, _ in fresh.engine.calls] == ["upload", "queue", "submit"]
    with mock.patch.object(fresh.api._voice_asr_module, "transcribe", return_value={"text": "The tide is turning", "language": "en"}):
        heard = fresh.call("continuo_voice_transcribe", project_ref=fresh.ref, voice_id=voice["id"])
    assert heard["ok"] and heard["data"]["words"] == "The tide is turning", heard


def stranger_voice(env):
    """A clip whose file lies in a folder the project never approved (a voice state written by hand or an older copy)."""
    outside = env.tmp / "never-approved"
    outside.mkdir()
    _ff("-f", "lavfi", "-i", "sine=f=440:sample_rate=48000:d=3", "-ac", "1", str(outside / "Stranger.wav"))
    entry = env.api._timeline_audio_index(env.ref["project_id"]).add(outside / "Stranger.wav")
    voice = {"id": "voice_0123456789ab", "name": "Stranger", "source": "clip",
             "clip": {"ref": entry["ref"], "name": "Stranger.wav", "in": 0.0, "out": None}, "description": "", "seed": None, "profile": {}}
    return voice, _bind(env, voice)


def test_a_clip_in_a_folder_nobody_approved_is_still_refused_for_hermes(fresh):
    voice, line = stranger_voice(fresh)
    refused = fresh.call("continuo_voice_generate", project_ref=fresh.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1)
    assert refused["ok"] is False, refused
    assert fresh.engine.calls == [] and fresh.jobs.list_recent(project_id=fresh.ref["project_id"]) == []
    heard = fresh.call("continuo_voice_transcribe", project_ref=fresh.ref, voice_id=voice["id"])
    assert heard["ok"] is False, heard
