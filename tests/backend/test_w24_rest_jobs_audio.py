"""w24-rest Jobs parity: continuo_jobs_list lists the Audio runs the Jobs popover shows (Stems, beat analysis, song map /
words, subtitles from audio) as module "music" rows with state, progress and the failure's reason; sources names music.
Base: sources image/shoot/export only (maintainer review: the HDEMUCS Stems run was in the popover, not in jobs_list)."""
from __future__ import annotations

import asyncio
import json
import time
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_timeline_qc import _tools


def test_jobs_list_lists_audio_runs():
    api = load_repository_plugin_api()
    tools = _tools()
    now = time.time()
    stems = {"stm_" + "a" * 32: {"job_id": "stm_" + "a" * 32, "digest": "d", "split": "four", "status": "running", "progress": 0.4, "stage": "separate", "stop": False, "result": None, "error": None, "started": now - 20}}
    beats = {"man_" + "b" * 32: {"job_id": "man_" + "b" * 32, "track_sha256": "x", "engine": "e", "status": "error", "progress": 0.2, "stage": "error", "stop": False, "result": None,
                                 "error": {"code": "music_engine_missing", "message": "The analysis engine is not installed"}, "started": now - 60}}
    with mock.patch.dict(api._AUDIO_STEMS_JOBS, stems, clear=True), mock.patch.dict(api._MUSIC_JOBS, beats, clear=True), \
            mock.patch.dict(api._SONG_MAP_JOBS, {}, clear=True), mock.patch.dict(api._SUBTITLES_JOBS, {}, clear=True):
        out = json.loads(asyncio.run(tools.handlers_for(api)["continuo_jobs_list"]({"schema": "studio.jobs-list/1", "owner_scope": "film_owner:scratch"})))
    data = out["data"]
    assert "sources" in data, out
    assert data["sources"].get("music") == "ok", data["sources"]
    music = {job["job_id"]: job for job in data["jobs"] if job["module"] == "music"}
    s = music["stm_" + "a" * 32]
    assert (s["label"], s["state"], s["progress"]) == ("Stems", "running", 0.4)
    b = music["man_" + "b" * 32]
    assert (b["label"], b["state"], b["reason_code"], b["error"]) == ("Beat analysis", "failed", "music_engine_missing", "The analysis engine is not installed")
    assert data["counts"]["running"] >= 1 and data["counts"]["failed"] >= 1
