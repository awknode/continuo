"""Lane p5-prj (HER-012): music routes take approved folders from the server, never from the request."""
from __future__ import annotations

from tests.backend.test_p5_prj_media_roots import _api, _hermes, env  # noqa: F401 - shared fixture

import pytest


@pytest.mark.parametrize("name", ["continuo_music_open", "continuo_music_analysis", "continuo_music_peaks"])
def test_hermes_music_tools_refuse_a_foreign_folder(env, name):  # noqa: F811
    song = env["private"] / "song.wav"
    song.write_bytes(b"RIFF")
    answer = _hermes(env["api"], name, {"path": str(song), "approved_roots": [str(env["private"])]})
    assert answer["ok"] is False
    assert answer["data"]["reason_code"] == "folder_not_approved"


def test_hermes_song_map_read_refuses_a_foreign_folder(env):  # noqa: F811
    song = env["private"] / "song.wav"
    song.write_bytes(b"RIFF")
    answer = _hermes(env["api"], "continuo_song_map_read", {"song": str(song), "approved_roots": [str(env["private"])]})
    assert answer["ok"] is False and answer["data"]["reason_code"] == "folder_not_approved"
    start = _hermes(env["api"], "continuo_song_map_start", {"song": str(song), "approved_roots": [str(env["private"])]})
    assert start["ok"] is False and start["data"]["reason_code"] == "folder_not_approved"
