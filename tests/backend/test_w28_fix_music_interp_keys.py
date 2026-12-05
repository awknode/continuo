"""w28-fix item 5b (P3 HER-TXT-2): continuo_music_interpretation_write answered only "Music interpretation is invalid."
when ``value`` had the wrong keys (Hermes sent the whole artifact: schema, revision, ...). The refusal names the unknown
and the missing keys and that ``value`` is the body only (tempo, meter, downbeat, sections, lyrics). Fact form (Rule 5).
"""
from __future__ import annotations

import asyncio

import pytest

from tests.backend.helpers import load_repository_plugin_api

SHA = "a" * 64


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _write(api, value):
    request = api.MusicInterpretationWriteRequest(track_sha256=SHA, expected_revision=0, value=value)
    return asyncio.run(api.music_interpretation_write(request))


def test_unknown_and_missing_keys_are_named(api):
    answer = _write(api, {"schema": "studio.music-interpretation/1", "revision": 3, "tempo": {}, "meter": {}})
    assert answer["ok"] is False and answer["reason_code"] == "invalid_music_interpretation"
    message = answer["message"]
    assert "value is the body only: tempo, meter, downbeat, sections, lyrics" in message, message
    assert "unknown: revision, schema" in message and "missing: downbeat, lyrics, sections" in message, message


def test_a_body_with_the_right_keys_keeps_the_short_answer(api):
    answer = _write(api, {"tempo": None, "meter": None, "downbeat": None, "sections": None, "lyrics": None})
    assert answer["ok"] is False and "unknown:" not in answer.get("message", "") and "missing:" not in answer.get("message", "")
