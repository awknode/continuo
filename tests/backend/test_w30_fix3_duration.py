"""Lane w30-fix3 item 4 (P2 VID-165 + VID-167): Sample film 9, Video Frames with Duration 3 s (left from Extend): the page said
"This sound cannot be used here" because /generation/sound/check mapped the duration error to the sound sentence. Now a
duration outside H3 Frames' 4-15 s is reported as a Duration problem with its range (problem_field duration_seconds),
the same for Hermes' continuo_h3_sound_check; a real sound problem keeps its sound sentence."""
from __future__ import annotations

import asyncio
import json

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _check(api, args):
    handlers = load_tools().handlers_for(api)
    return json.loads(asyncio.run(handlers["continuo_h3_sound_check"]({"target_id": "minimax-h3-frames-v1", "args": args})))


@pytest.mark.parametrize("seconds", [3, 16])
def test_a_duration_out_of_range_is_a_duration_problem_with_its_range(api, seconds):
    out = _check(api, {"duration_seconds": seconds, "sound_track": {"source": "C:/x/pad.mp3"}})
    data = out["data"]
    assert data["problem"] == "Duration must be a whole number from 4 to 15 s", data
    assert data.get("problem_field") == "duration_seconds" and data.get("duration_range") == {"min": 4, "max": 15}, data
    assert "sound" not in data["problem"].lower()


def test_a_sound_problem_keeps_its_sound_sentence(api):
    out = _check(api, {"duration_seconds": 5, "sound_track": {"source": "C:/x/pad.mp3", "start": 4.0, "end": 2.0}})
    data = out["data"]
    assert data["problem"] and "duration" not in data["problem"].lower(), data
    assert "problem_field" not in data
