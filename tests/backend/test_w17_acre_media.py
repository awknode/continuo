"""Lane w17-acre item 3 (MED-056): a music take in Media carries its measured length like an imported song.

The Media feed (kind audio) returns settings.duration_seconds for a finished music take from the take's stored,
measured seconds (the music state written by routes/music/generate_1.py); the Media tile badge reads that field
(media-column.js) and the agent tool continuo_media_feed answers the same route, so both name the same number.
Reference: the song-a.mp3 tile ("4:24") and a Shoot clip's settings.duration_seconds.
"""
from __future__ import annotations

import asyncio
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api

_PROJECT_ID = "prj_" + "a" * 32
_SA3 = "studio:" + "1" * 8 + "-1111-4111-8111-" + "1" * 12
_YUE = "studio:" + "2" * 8 + "-2222-4222-8222-" + "2" * 12
_F1 = "studio:" + "3" * 8 + "-3333-4333-8333-" + "3" * 12
_VOICE = "studio:" + "4" * 8 + "-4444-4444-8444-" + "4" * 12


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _record(job, target, name, args, at):
    return SimpleNamespace(studio_job_id=job, state="ready", project_id=_PROJECT_ID, request={"args": args}, target_id=target,
                           completed_at=at, published_path="C:/film/output/Music/" + name, requested_basename=name, row_contract=3)


def _feed(api, rows, music_state):
    store = SimpleNamespace(list_recent=lambda **kw: rows)
    with mock.patch.object(api, "_comfy_store", return_value=store), mock.patch.object(api, "_image_media_window", return_value=([], False)), \
            mock.patch.object(api, "_media_marks_read", return_value={"items": {}}), mock.patch.object(api, "_music_gen_read", side_effect=music_state):
        return asyncio.run(api.media_feed(api.MediaFeedRequest(schema="studio.media-feed/1", owner_scope="film_owner:" + _PROJECT_ID, kind="audio")))


def test_music_takes_carry_their_measured_length(api):
    rows = [_record(_SA3, "sa3-small-music-v1", "Harbour take 1.flac", {"prompt": "dawn", "length": 12, "bpm": 96, "seed": 7}, 3000.0),
            _record(_YUE, "yue2-song-v1", "Harbour take 2.flac", {"prompt": "folk", "length": 30, "seed": 8}, 3100.0),
            _record(_F1, "foundation1-loop-v1", "Harbour take 3.flac", {"prompt": "Guitar", "bars": 4, "bpm": 100, "seed": 9}, 3200.0),
            _record(_VOICE, "voice-local", "voice take.wav", {"prompt": "Line", "seed": 4, "duration_seconds": 1.5}, 3300.0)]
    state = {"schema": "studio.music-takes/1", "takes": {
        "mtake_000000000001": {"studio_job_id": _SA3, "facts": {"seconds": 12.0}},
        "mtake_000000000002": {"studio_job_id": _YUE, "facts": {"seconds": 30.0}},
        "mtake_000000000003": {"studio_job_id": _F1, "facts": {"seconds": 9.6}},
        "mtake_000000000004": {"studio_job_id": None, "facts": {}}}}
    feed = _feed(api, rows, lambda project_id: state if project_id == _PROJECT_ID else {"takes": {}})
    by = {i["item_id"]: i for i in feed["items"]}
    assert by[_SA3]["kind"] == "audio" and by[_SA3]["settings"]["duration_seconds"] == 12.0
    assert by[_YUE]["settings"]["duration_seconds"] == 30.0
    assert by[_F1]["settings"]["duration_seconds"] == 9.6
    # A take that is not a music take keeps what its own request says.
    assert by[_VOICE]["settings"] == {"duration_seconds": 1.5, "seed": 4}
    assert by[_SA3]["settings"] == {"duration_seconds": 12.0, "seed": 7}


def test_music_length_is_omitted_when_not_measured(api):
    rows = [_record(_SA3, "sa3-small-music-v1", "Harbour take 1.flac", {"prompt": "dawn", "seed": 7}, 3000.0)]
    feed = _feed(api, rows, lambda project_id: {"schema": "studio.music-takes/1", "takes": {"m": {"studio_job_id": _SA3, "facts": {"seconds": None}}}})
    assert "duration_seconds" not in feed["items"][0]["settings"]

    def broken(project_id):
        raise ValueError("unreadable")
    feed = _feed(api, rows, broken)
    assert feed["items"][0]["settings"] == {"seed": 7}
