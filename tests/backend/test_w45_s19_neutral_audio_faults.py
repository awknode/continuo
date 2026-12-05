"""Lane w45-s19 item 4 (cold review s5-s9 Medium): no exception class or code name in artist text.

Before: an unknown Audio error answered `Continuo's <area> code failed (<ExceptionClass>)` and a take whose start
raised was listed `The take could not be started (<ExceptionClass>)`; the page shows both. Now the page gets a neutral
sentence and a stable code; the class goes only to the agent `hint` (route refusals) and to the log (takes).
"""
from __future__ import annotations

import json
import logging
import time
from unittest import mock

from tests.backend.test_voice_routes import FFMPEG, FFPROBE, _cast, api  # noqa: F401 - shared fixture
from tests.backend.test_voice_routes import env as voice_env  # noqa: F401
from tests.backend.test_w16_mus_routes import env as music_env  # noqa: F401
from tests.backend.test_w45_s6_voice_clip_roots import fresh  # noqa: F401 - shared fixture


class OddInternalFault(Exception):
    pass


def _no_class(text: str) -> None:
    assert "OddInternalFault" not in text and "KeyError" not in text and "code failed" not in text, text


def test_unknown_voice_and_music_route_errors_are_neutral_for_the_page(fresh):  # noqa: F811
    for area, patch_name, tool in (("voice", "_voice_state_dir", "continuo_voice_state_read"),
                                   ("music", "_music_gen_state_dir", "continuo_music_gen_takes")):
        with mock.patch.object(fresh.api, patch_name, side_effect=OddInternalFault("x")):
            out = fresh.call(tool, project_ref=fresh.ref)
        assert out["http_status"] == 500, out
        error = out["data"]["error"]
        assert error["code"] == f"{area}_internal_error", error
        assert error["message"] == f"Continuo could not finish this {area} request", error
        _no_class(error["message"])
        assert "OddInternalFault" in error["hint"], error  # the agent still learns the class


def test_a_voice_take_that_could_not_start_names_no_class(voice_env, caplog):  # noqa: F811
    env = voice_env
    line, _fisher = _cast(env)
    with mock.patch.object(env.api, "_take_admit", side_effect=OddInternalFault("x")), caplog.at_level(logging.WARNING):
        out = env.call("continuo_voice_generate", project_ref=env.ref, line_id=line["id"], target_id="drama3-clone-v1", count=1, values={"seed": 50})
        assert out["ok"], out
        env.settle()
    takes = env.call("continuo_voice_takes", project_ref=env.ref, line_id=line["id"])["data"]["takes"]
    lost = [t for t in takes if t["state"] == "failed"]
    assert len(lost) == 1 and lost[0]["code"] == "take_not_started", takes
    assert lost[0]["error"] == "The take could not be started", lost
    _no_class(json.dumps(takes))
    assert "OddInternalFault" in caplog.text


def test_a_music_take_whose_worker_start_raised_names_no_class(music_env, caplog):  # noqa: F811
    env = music_env
    with mock.patch.object(env.api, "_music_gen_run_one", side_effect=OddInternalFault("x")), caplog.at_level(logging.WARNING):
        out = env.call("continuo_music_gen_generate", project_ref=env.ref, target_id="sa3-small-music-v1", values={"prompt": "Calm guitar", "length": 2, "seed": 4})
        assert out["ok"], out
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            takes = env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]
            if takes and all(t["state"] == "failed" for t in takes):
                break
            time.sleep(0.1)
    takes = env.call("continuo_music_gen_takes", project_ref=env.ref)["data"]["takes"]
    assert [t["state"] for t in takes] == ["failed"], takes
    assert takes[0]["error"] == "The take could not be started" and takes[0]["code"] == "take_failed", takes
    _no_class(json.dumps(takes))
    assert "OddInternalFault" in caplog.text
