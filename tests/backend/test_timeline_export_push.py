"""Export push event (lane w4-cutdel item 6): the render queue announces every job change as
``jobs.changed`` through the suite's event channel (dashboard/film_events.py), so the frame's job chip
follows exports Hermes started from another window without polling.

Pinned: submitted on add, state when it starts and when it ends, cancelled on Stop and on remove, state
when finished jobs are cleared; scope film_owner:<project_id>; ids only (tlexp_...); a failing event
never changes or fails the queue; the default channel is film_events (its _send is the broadcast door).
"""
from __future__ import annotations

import asyncio
import threading
import time
from unittest import mock

from tests.backend.fixtures.timeline_export import support

PROJECT = "prj_" + "7" * 32
SCOPE = "film_owner:" + PROJECT


class Recorder:
    def __init__(self) -> None:
        self.calls: list[tuple[list[str], str, str | None]] = []
        self.lock = threading.Lock()

    def jobs_changed(self, job_ids, reason, owner_scope=None):
        with self.lock:
            self.calls.append((list(job_ids), reason, owner_scope))
        return True

    def of(self, job_id: str) -> list[str]:
        with self.lock:
            return [reason for ids, reason, _ in self.calls if job_id in ids]


def _jobs(events):
    return support.submodule("export_jobs").ExportJobs(events=events)


def _wait(jobs, job_id):
    return asyncio.run(jobs.wait(job_id, 20000))


def test_a_job_announces_submitted_running_and_done_in_its_project_scope():
    rec = Recorder()
    jobs = _jobs(rec)
    state = jobs.start("k1", "film", lambda progress, cancelled: {"ok": True}, label="Cut · film", project_id=PROJECT)
    assert state["job_id"].startswith("tlexp_")
    done = _wait(jobs, state["job_id"])
    time.sleep(0.05)
    assert done["state"] == "done"
    assert rec.of(state["job_id"]) == ["submitted", "state", "state"], rec.calls
    assert {scope for _, _, scope in rec.calls} == {SCOPE}
    assert all(len(ids) == 1 and ids[0] == state["job_id"] for ids, _, _ in rec.calls)


def test_stop_remove_and_clear_finished_are_announced():
    rec = Recorder()
    jobs = _jobs(rec)
    release = threading.Event()

    def slow(progress, cancelled):
        while not release.wait(0.01):
            if cancelled():
                raise support.submodule("errors").ExportError("cancelled", "The export was cancelled.")
        return {}

    first = jobs.start("a", "film", slow, project_id=PROJECT)
    second = jobs.start("b", "edl", lambda p, c: {}, project_id=PROJECT)
    time.sleep(0.2)
    jobs.remove(second["job_id"])
    assert rec.of(second["job_id"]) == ["submitted", "cancelled"], rec.calls
    jobs.cancel(first["job_id"])
    out = _wait(jobs, first["job_id"])
    time.sleep(0.05)
    assert out["state"] == "cancelled"
    assert rec.of(first["job_id"]) == ["submitted", "state", "cancelled"], rec.calls
    before = len(rec.calls)
    gone = jobs.clear_finished(PROJECT)
    assert gone == [first["job_id"]]
    assert rec.calls[before:] == [([first["job_id"]], "state", SCOPE)]
    assert jobs.clear_finished(PROJECT) == [] and len(rec.calls) == before + 1, "nothing cleared: nothing announced"


def test_a_failing_event_never_changes_the_queue():
    class Boom:
        def jobs_changed(self, *a, **k):
            raise RuntimeError("no gateway")

    jobs = _jobs(Boom())
    state = jobs.start("k", "edl", lambda p, c: {"n": 1}, project_id=PROJECT)
    assert _wait(jobs, state["job_id"])["result"] == {"n": 1}
    assert [row["job_id"] for row in jobs.queue(PROJECT)] == [state["job_id"]]


def test_the_default_channel_is_film_events_jobs_changed():
    module = support.submodule("export_jobs")
    events = module._film_events()
    assert events is not None and events.EVENTS[1] == "jobs.changed"
    sent: list[tuple[str, dict]] = []
    with mock.patch.object(events, "_send", lambda name, payload: sent.append((name, payload)) or True):
        jobs = module.ExportJobs()
        state = jobs.start("k", "fcpxml", lambda p, c: {}, project_id=PROJECT)
        _wait(jobs, state["job_id"])
        time.sleep(0.05)
    named = [payload for name, payload in sent if name == "jobs.changed"]
    assert [p["reason"] for p in named] == ["submitted", "state", "state"], sent
    assert all(p["job_ids"] == [state["job_id"]] and p["owner_scope"] == SCOPE and p["v"] == 1 for p in named)
