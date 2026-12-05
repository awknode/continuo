"""w24-rest Deliver QC (a)/(f): continuo_timeline_qc by job_id finds THAT job's film. Two finished film jobs with the
same settings (same queue key) each wrote their own timestamped package folder; this process's folder record was keyed
by settings, so the later job overwrote the earlier one's folder and QC of the earlier job answered file_missing (and
the Render queue row turned "Not checked"). Reference: Resolve's render queue keeps each job's own output path."""
from __future__ import annotations

from unittest import mock

from tests.backend.test_timeline_qc import _make, _qc, env  # noqa: F401 - module fixture


def test_two_jobs_same_settings_each_qc_their_own_file(env):  # noqa: F811
    api = env["api"]
    project_id = env["ref"]["project_id"]
    first = env["media"] / "pkg-1"
    second = env["media"] / "pkg-2"
    first.mkdir(exist_ok=True)
    second.mkdir(exist_ok=True)
    _make(first / "Film-1.mov")
    _make(second / "Film-2.mov")
    a, b = "tlexp_" + "1" * 32, "tlexp_" + "2" * 32
    rows = {a: {"job_id": a, "state": "done", "kind": "film", "result": {"folder": str(first), "files": {"film": "Film-1.mov"}}},
            b: {"job_id": b, "state": "done", "kind": "film", "result": {"folder": str(second), "files": {"film": "Film-2.mov"}}}}

    class Jobs:
        def get(self, jid):
            return rows.get(jid)

        def stored(self, jid):
            return (project_id, rows[jid]) if jid in rows else None

    # Both jobs share one settings key; the process record holds the LATER job's folder (as after job 2 finished).
    state = {"jobs": Jobs(), "keys": {a: "same", b: "same"}, "folders": {"same": str(second)}}
    with mock.patch.dict(api._TIMELINE_EXPORT_STATE, state, clear=True):
        one = _qc(env, job_id=a)
        two = _qc(env, job_id=b)
    assert one["ok"] is True and "error" not in one["data"], one
    assert one["data"]["file"] == "Film-1.mov"
    assert two["ok"] is True and two["data"]["file"] == "Film-2.mov", two
