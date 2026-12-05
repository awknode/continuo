"""Lane p12-cutc (CUT-043): ducking never blocks an edit, and its notice survives a restart while its cause holds.

Charter cut, ducking: an automatic helper must never cost the artist an edit. The edit lands, the duck is skipped and
ONE named notice says why. Owner diagnosis (bench, 2a500512): the bench environments have no onnxruntime, the
``ModuleNotFoundError`` from ``speech._session`` escaped ``_timeline_reduck`` (it caught only ``SpeechError``) and the
dialogue add answered HTTP 500 with the edit lost.

* item 1 (a) the model passes the sha check (``FILM_SUITE_SPEECH_ENGINE_DIR`` = the installed Silero VAD engine, the
  real sha check runs) but importing onnxruntime raises ModuleNotFoundError: the add lands, no keys, the notice is
  ``Speech detector not installed · ducking is off`` in the answer and in the next read;
* item 1 (b) any other failure during detection (decode raising OSError / RuntimeError): the same, the notice is
  ``Speech detection failed · ducking is off``; the traceback goes to the backend log, never into the artist's text;
* item 2 the read's notice also comes from the state: after a restart (the in-memory notice cleared) with the detector
  unavailable the read still names it; with the detector available and the keys present there is no notice.
"""
from __future__ import annotations

import importlib
import logging
import os
from pathlib import Path

import pytest

from tests.backend.test_p12_cutb_ducking import REGION, VOICE_AT, _inject_speech, _material, _music, _read, _song_cut
from tests.backend.test_timeline_audio_sources import FFMPEG, TAKE, _ff, api, env, sounds  # noqa: F401

ENGINE = Path(os.environ.get("FILM_SUITE_REAL_SPEECH_ENGINE_DIR") or Path(os.environ.get("FILM_SUITE_REAL_LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "hermes" / "film-suite" / "engines" / "silero-vad")
MISSING = "Speech detector not installed · ducking is off"
FAILED = "Speech detection failed · ducking is off"


def _speech(env):
    return env.api._timeline_module("speech")


def _no_runtime(env, monkeypatch) -> None:
    """The installed model (real sha check) without an importable onnxruntime."""
    assert (ENGINE / "silero_vad.onnx").is_file(), "the installed Silero VAD engine is needed for this test (FILM_SUITE_REAL_SPEECH_ENGINE_DIR, else <LOCALAPPDATA>/hermes/film-suite/engines/silero-vad)"
    monkeypatch.setenv("FILM_SUITE_SPEECH_ENGINE_DIR", str(ENGINE))
    speech = _speech(env)
    monkeypatch.setattr(speech, "_SESSION", {})
    monkeypatch.setattr(speech, "_AVAILABLE", {}, raising=False)  # the per-process availability cache starts empty for this "process"
    real = importlib.import_module

    def fake(name, *args, **kwargs):
        if name == "onnxruntime":
            raise ModuleNotFoundError("No module named 'onnxruntime'", name="onnxruntime")
        return real(name, *args, **kwargs)

    monkeypatch.setattr(speech.importlib, "import_module", fake)


def _add_raw(env, path: Path, revision: int, at: int) -> dict:
    return env.call("continuo_timeline_audio_add", project_ref=env.ref, paths=[str(path)],
                    place={"expected_revision": revision, "role": "dialogue", "at_frame": at})


def _assert_landed(env, out: dict, rev: int, notice: str) -> None:
    assert out.get("ok") and "error" not in (out.get("data") or {}), out
    placed = out["data"]["placed"]
    assert placed["revision"] == rev + 1 and placed.get("created"), placed  # the edit landed
    assert placed["ducking"] == {"notice": notice}, placed
    read = _read(env)
    assert read["revision"] == rev + 1
    dialogue = [t for t in read["state"]["timelines"][0]["tracks"] if t["kind"] == "audio" and t["role"] == "dialogue"]
    assert any(i["id"] in placed["created"] for t in dialogue for i in t["items"]), dialogue  # the clip is placed
    assert not any(i.get("volume_keys") for i in _music(env)["items"])  # no music keys
    assert read["ducking"]["notice"] == notice, read.get("ducking")


def test_a_runtime_missing_the_edit_lands_without_keys_and_names_it(env, monkeypatch):
    material = _material(env)
    rev = _song_cut(env, material)
    _no_runtime(env, monkeypatch)
    out = _add_raw(env, material["voice2"], rev, VOICE_AT)  # no cache record: the detector would have to run
    _assert_landed(env, out, rev, MISSING)


@pytest.mark.parametrize("error", [OSError("disk gone"), RuntimeError("decoder exploded")], ids=["oserror", "runtimeerror"])
def test_b_any_other_detection_failure_lands_the_edit_and_logs_the_traceback(env, monkeypatch, caplog, error):
    material = _material(env)
    rev = _song_cut(env, material)
    speech = _speech(env)

    def broken(path, ffmpeg):
        raise error

    monkeypatch.setattr(speech, "decode", broken)
    caplog.set_level(logging.WARNING)
    out = _add_raw(env, material["voice2"], rev, VOICE_AT)
    _assert_landed(env, out, rev, FAILED)
    assert str(error) not in repr(out) and "Traceback" not in repr(out), out  # never in the artist's text
    logged = [r for r in caplog.records if r.exc_info and r.exc_info[1] is error]
    assert logged, [r.getMessage() for r in caplog.records]  # the traceback goes to the backend log


def test_item2_the_notice_survives_a_restart_while_its_cause_holds(env, monkeypatch, tmp_path):
    material = _material(env)
    rev = _song_cut(env, material)
    empty = tmp_path / "no-engine"
    empty.mkdir()
    monkeypatch.setenv("FILM_SUITE_SPEECH_ENGINE_DIR", str(empty))
    out = _add_raw(env, material["voice2"], rev, VOICE_AT)
    assert out["data"]["placed"]["ducking"] == {"notice": MISSING}, out
    env.api._TIMELINE_DUCK_NOTICE.clear()  # = an app restart
    assert _read(env)["ducking"].get("notice") == MISSING, _read(env).get("ducking")


def test_item2_no_notice_with_the_detector_available_and_the_keys_present(env, monkeypatch):
    material = _material(env)
    rev = _song_cut(env, material)
    monkeypatch.setenv("FILM_SUITE_SPEECH_ENGINE_DIR", str(ENGINE))
    _inject_speech(env, material["voice"], [REGION])
    out = _add_raw(env, material["voice"], rev, VOICE_AT)
    assert out["data"]["placed"]["revision"] == rev + 1 and "notice" not in (out["data"]["placed"].get("ducking") or {}), out
    assert any(k["auto"] for i in _music(env)["items"] for k in i.get("volume_keys") or ())
    env.api._TIMELINE_DUCK_NOTICE.clear()  # = an app restart
    assert "notice" not in _read(env)["ducking"], _read(env).get("ducking")
