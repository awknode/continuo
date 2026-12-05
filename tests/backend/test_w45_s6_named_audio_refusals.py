"""Lane w45-s6 item 2 (release run finding P3): voice and music refusals name their cause.

Before: _voice_error and _music_gen_error answered every error they did not know as 503 voice_unavailable "Voice is
unavailable" / music_unavailable "Music is unavailable" (the clip that could not be located, a file that could not be
read, a programming fault alike), a refusal that names nothing and claims the engine is down when it is not.
Now a domain error keeps its own code and a sentence that states it; a truly unknown error is 500 with a generic code
that says it is an internal fault of Continuo and names the error class, never an engine state.
"""
from __future__ import annotations

import json
from unittest import mock

from tests.backend.test_voice_routes import FFMPEG, FFPROBE, api  # noqa: F401 - shared fixture
from tests.backend.test_w45_s6_voice_clip_roots import fresh, stranger_voice  # noqa: F401 - shared fixture


def test_a_clip_that_cannot_be_located_is_refused_with_its_name_and_cause(fresh):  # noqa: F811
    voice, line = stranger_voice(fresh)
    refused = fresh.call("continuo_voice_generate", project_ref=fresh.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1)
    assert refused["http_status"] == 422, refused
    error = refused["data"]["error"]
    assert error == {"code": "outside_roots", "message": "The voice clip Stranger.wav cannot be read: its folder is no longer one of the project's folders"}, error
    assert str(fresh.tmp) not in json.dumps(refused)
    heard = fresh.call("continuo_voice_transcribe", project_ref=fresh.ref, voice_id=voice["id"])
    assert heard["http_status"] == 422 and heard["data"]["error"] == error, heard


def test_a_voice_file_that_cannot_be_read_names_that_not_the_engine(fresh):  # noqa: F811
    with mock.patch.object(fresh.api, "_voice_state_dir", side_effect=PermissionError(13, "denied", str(fresh.tmp / "x"))):
        out = fresh.call("continuo_voice_state_read", project_ref=fresh.ref)
    assert out["http_status"] == 503, out
    assert out["data"]["error"] == {"code": "voice_files_unavailable", "message": "A voice file of this project could not be read or written"}
    assert str(fresh.tmp) not in json.dumps(out)


def test_an_unknown_voice_error_is_an_internal_fault_never_an_engine_claim(fresh):  # noqa: F811
    with mock.patch.object(fresh.api, "_voice_state_dir", side_effect=KeyError("takes")):
        out = fresh.call("continuo_voice_state_read", project_ref=fresh.ref)
    assert out["http_status"] == 500, out
    # w45-s19 item 4: the page sentence names no exception class; the agent hint still does.
    assert out["data"]["error"] == {"code": "voice_internal_error", "message": "Continuo could not finish this voice request",
                                    "hint": "internal fault in the voice route: KeyError; see the Hermes log"}


def test_music_refusals_name_their_cause(fresh):  # noqa: F811
    ref = fresh.ref
    with mock.patch.object(fresh.api, "_music_gen_state_dir", side_effect=PermissionError(13, "denied", str(fresh.tmp / "x"))):
        out = fresh.call("continuo_music_gen_takes", project_ref=ref)
    assert out["http_status"] == 503 and out["data"]["error"] == {
        "code": "music_files_unavailable", "message": "A music file of this project could not be read or written"}, out
    with mock.patch.object(fresh.api, "_music_gen_state_dir", side_effect=KeyError("takes")):
        out = fresh.call("continuo_music_gen_takes", project_ref=ref)
    assert out["http_status"] == 500 and out["data"]["error"] == {
        "code": "music_internal_error", "message": "Continuo could not finish this music request",
        "hint": "internal fault in the music route: KeyError; see the Hermes log"}, out  # w45-s19 item 4
    assert str(fresh.tmp) not in json.dumps(out)
