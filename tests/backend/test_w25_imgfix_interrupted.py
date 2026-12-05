"""Lane w25-imgfix item 2 (IMG-212): a job that died with the previous backend process (the artist's Krea run, "Failed · It did not finish", red "1 failed" for a day, pinned on top across restarts) is listed as
``interrupted`` and never counted as failed; Clear failed / Dismiss still clear it persistently. Reference: Resolve's
and Media Encoder's queues mark a job of an ended session interrupted once; a new session has no red count."""
from __future__ import annotations

import os
import tempfile
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api

SCOPE = "film_owner:prj_" + "3" * 32


def _rows(api):
    started = api._JOBS_PROCESS_STARTED
    return [
        {"module": "image", "job_id": "imgjob_" + "a" * 32, "state": "failed", "finished_at": started - 86400},  # died before
        {"module": "image", "job_id": "imgjob_" + "b" * 32, "state": "failed", "finished_at": started + 5},      # failed now
        {"module": "image", "job_id": "imgjob_" + "c" * 32, "state": "done", "finished_at": started - 90000},
        {"module": "image", "job_id": "imgjob_" + "d" * 32, "state": "failed", "finished_at": None},              # no time: failed
    ]


def test_a_failure_from_before_this_process_is_interrupted_and_not_counted():
    api = load_repository_plugin_api()
    with tempfile.TemporaryDirectory() as la, mock.patch.dict(os.environ, {"LOCALAPPDATA": la}):
        rows = _rows(api)
        counts = api._jobs_mark_dismissed(SCOPE, rows)
    assert counts == {"running": 0, "waiting": 0, "failed": 2}
    assert rows[0]["interrupted"] is True
    assert "interrupted" not in rows[1] and "interrupted" not in rows[2] and "interrupted" not in rows[3]


def test_clear_failed_clears_an_interrupted_job_persistently():
    api = load_repository_plugin_api()
    with tempfile.TemporaryDirectory() as la, mock.patch.dict(os.environ, {"LOCALAPPDATA": la}):
        api._jobs_dismissed_add(SCOPE, ["imgjob_" + "a" * 32])
        rows = _rows(api)  # a later read (a restart reads the same file)
        api._jobs_mark_dismissed(SCOPE, rows)
        assert rows[0]["dismissed"] is True
        assert api._jobs_dismissed_read(SCOPE) == {"imgjob_" + "a" * 32}
