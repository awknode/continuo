"""Lane w20-dlv items 3-4 (CUT-006, HER-047, HER-031): one render queue for the app and for Hermes.

The artist's Deliver page and Hermes' tools can run in two processes (the bench's tool driver always does); each
holds its own ``ExportJobs``. Reference: Resolve has ONE render queue per project whatever started the job [RV-RQ];
the queue store ``<project>/state/export-queue.json`` (lane p12-cut) is that one truth here. These steps run two queue
objects on one store, the way two processes do (a different owner token each; a dead owner's active job is
``app_closed``): B sees A's later jobs with their state and progress, B's Stop ends A's render as cancelled, B's
Render again and Remove reach A's jobs, numbers never collide, and A renders one job at a time across both.
"""
from __future__ import annotations

import asyncio
import json
import threading

import pytest

from tests.backend.fixtures.timeline_export import support


@pytest.fixture()
def pair(tmp_path, monkeypatch):
    module = support.submodule("export_jobs")
    store = tmp_path / "state" / "export-queue.json"
    a, b = module.ExportJobs(), module.ExportJobs()
    # Two processes: each object's owner lives (another pid) until it is marked gone.
    alive = {getattr(a, "_owner", "a"), getattr(b, "_owner", "b")}
    monkeypatch.setattr(module, "_owner_alive", lambda owner, me=None: owner in alive, raising=False)
    a.restore("prj", store)
    b.restore("prj", store)
    return module, store, a, b, alive


def _rows(jobs):
    return [(r["number"], r["state"], r["label"]) for r in jobs.queue("prj")]


def test_b_lists_a_job_started_after_b_first_looked(pair):
    _module, store, a, b, _alive = pair
    assert b.queue("prj") == []
    gate, progressed = threading.Event(), threading.Event()

    def work(report, cancelled):
        report(0.4, "rendering")
        progressed.set()
        gate.wait(20)
        return {"files": {}}

    started = a.start("k1", "film", work, label="Cut 1 · film · review", project_id="prj", request={"kind": "film"}, settings={"kind": "film"})
    assert progressed.wait(20)
    rows = b.queue("prj")
    assert [(r["job_id"], r["number"], r["state"], r["label"], r["settings"]) for r in rows] == \
        [(started["job_id"], 1, "running", "Cut 1 · film · review", {"kind": "film"})], rows
    assert rows[0]["progress"] == 0.4 and rows[0]["stage"] == "rendering"
    assert b.get(started["job_id"])["state"] == "running"
    gate.set()
    asyncio.run(a.wait(started["job_id"], 20000))
    done = asyncio.run(b.wait(started["job_id"], 20000))
    assert done["state"] == "done" and _rows(b) == [(1, "done", "Cut 1 · film · review")]


def test_numbers_never_collide_and_one_job_renders_at_a_time_across_both(pair):
    _module, _store, a, b, _alive = pair
    gate, ran, began = threading.Event(), [], threading.Event()

    def blocking(report, cancelled):
        ran.append("a")
        began.set()
        gate.wait(20)
        return {}

    first = a.start("k1", "film", blocking, label="A", project_id="prj")
    assert began.wait(20)  # A renders: B's job must wait its turn behind it
    second = b.start("k2", "edl", lambda r, c: (ran.append("b"), {})[1], label="B", project_id="prj")
    assert (first["number"], second["number"]) == (1, 2)
    rows = {r["number"]: r for r in b.queue("prj")}
    assert rows[1]["state"] == "running" and rows[2]["state"] == "waiting" and rows[2]["position"] == 1, rows
    gate.set()
    asyncio.run(a.wait(first["job_id"], 20000))
    assert asyncio.run(b.wait(second["job_id"], 20000))["state"] == "done"
    assert ran == ["a", "b"]
    assert [(n, s) for n, s, _l in _rows(a)] == [(1, "done"), (2, "done")]


def test_b_stops_a_running_render_and_a_ends_it_cancelled(pair):
    module, store, a, b, _alive = pair
    started_work = threading.Event()

    def work(report, cancelled):
        started_work.set()
        while not cancelled():
            report(0.1, "rendering")
            threading.Event().wait(0.01)
        raise module.ExportError("cancelled", "The export was cancelled.")

    job = a.start("k1", "film", work, label="Cut 1 · film · review", project_id="prj")
    assert started_work.wait(20)
    answer = b.cancel(job["job_id"])
    assert answer is not None and answer["job_id"] == job["job_id"]
    assert asyncio.run(a.wait(job["job_id"], 20000))["state"] == "cancelled"
    assert asyncio.run(b.wait(job["job_id"], 20000))["state"] == "cancelled"
    assert [r["state"] for r in json.loads(store.read_text(encoding="utf-8"))["jobs"]] == ["cancelled"]


def test_b_removes_a_waiting_job_of_a_and_it_never_runs(pair):
    _module, _store, a, b, _alive = pair
    gate, ran = threading.Event(), []
    began = threading.Event()
    first = a.start("k1", "film", lambda r, c: (began.set(), gate.wait(20), {})[2], label="A1", project_id="prj")
    assert began.wait(20)
    waiting = a.start("k2", "edl", lambda r, c: (ran.append(2), {})[1], label="A2", project_id="prj")
    assert [r["state"] for r in b.queue("prj")] == ["running", "waiting"]
    removed = b.remove(waiting["job_id"])
    assert removed is not None and removed["removed"] is True
    assert [r["label"] for r in b.queue("prj")] == ["A1"]
    gate.set()
    asyncio.run(a.wait(first["job_id"], 20000))
    assert asyncio.run(a.wait(waiting["job_id"], 20000)) is None or ran == []
    assert ran == [] and [r["label"] for r in a.queue("prj")] == ["A1"]


def test_b_reads_the_stored_request_of_a_job_of_a_and_clear_finished_clears_both(pair):
    _module, store, a, b, _alive = pair
    done = a.start("k1", "fcp7", lambda r, c: {}, label="A1", project_id="prj", request={"kind": "fcp7"})
    asyncio.run(a.wait(done["job_id"], 20000))
    assert b.request_of(done["job_id"]) == {"kind": "fcp7"}
    assert b.clear_finished("prj") == [done["job_id"]]
    assert a.queue("prj") == [] and json.loads(store.read_text(encoding="utf-8"))["jobs"] == []


def test_a_job_of_a_gone_owner_is_app_closed_for_b(pair):
    _module, _store, a, b, alive = pair
    gate = threading.Event()
    began = threading.Event()
    job = a.start("k1", "film", lambda r, c: (began.set(), gate.wait(20), {})[2], label="A1", project_id="prj")
    assert began.wait(20)
    assert b.queue("prj")[0]["state"] == "running"
    alive.discard(getattr(a, "_owner", "a"))  # the app closed while rendering
    row = b.queue("prj")[0]
    assert row["job_id"] == job["job_id"] and row["state"] == "failed" and row["error"]["code"] == "app_closed", row
    gate.set()
