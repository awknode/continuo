"""w32-rel item 3 (independent review R6): the render queue never takes a lost write for a stored job.

The old store swallowed every write error (``_write``: ``except OSError: pass``) and read an unreadable queue file as an
empty queue, which the next change then wrote over. Reference: Resolve's Render Queue and Media Encoder refuse to add a
job they cannot save ("could not save the render queue") and keep a damaged queue/project file aside as a backup
instead of replacing it. Admission fails closed with a plain reason; a damaged queue file is renamed
``export-queue.json.corrupt-<stamp>`` with its bytes intact.
"""
from __future__ import annotations

import importlib
import importlib.util
import json
import sys
import threading
import types
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import repository_root

PKG_DIR = repository_root() / "backend" / "film-suite" / "dashboard" / "timeline_export"
NAME = "w32_rel_tlx_queue"
PID = "prj_" + "7" * 32


def _mod():
    if NAME not in sys.modules:
        spec = importlib.util.spec_from_file_location(NAME, PKG_DIR / "__init__.py", submodule_search_locations=[str(PKG_DIR)])
        pkg = importlib.util.module_from_spec(spec)
        sys.modules[NAME] = pkg
        spec.loader.exec_module(pkg)
    return importlib.import_module(f"{NAME}.export_jobs")


@pytest.fixture
def queue(tmp_path):
    mod = _mod()
    jobs = mod.ExportJobs(events=types.SimpleNamespace(jobs_changed=lambda *a: None))
    jobs.claim_slot("w32-rel")
    store = tmp_path / "project" / "state" / "export-queue.json"
    store.parent.mkdir(parents=True)
    release = threading.Event()
    ran: list[str] = []

    def work(_report, _cancelled):
        ran.append("ran")
        release.wait(5)
        return {"folder": "x"}
    yield mod, jobs, store, work, ran
    release.set()
    for job in list(jobs._jobs.values()):
        if job.task is not None:
            job.task.join(5)


def test_write_error_is_raised_never_swallowed(queue):
    """The reviewer's probe: os.replace raises -> _write raised before; now it raises a named error."""
    mod, jobs, store, _work, _ran = queue
    with mock.patch.object(mod.os, "replace", side_effect=PermissionError("read only")):
        with pytest.raises(mod.ExportError) as caught:
            jobs._write(store, [{"job_id": "tlexp_" + "a" * 32, "number": 1, "state": "waiting"}], 1)
    assert caught.value.code == "queue_write_failed"
    assert not store.exists() and not list(store.parent.glob("*.tmp")), list(store.parent.iterdir())


def test_admission_is_refused_with_a_plain_reason_when_the_waiting_row_cannot_be_written(queue):
    mod, jobs, store, work, ran = queue
    jobs.restore(PID, store)
    with mock.patch.object(mod.os, "replace", side_effect=PermissionError("read only")):
        with pytest.raises(mod.ExportError) as caught:
            jobs.start("key-1", "film", work, label="Cut 1 · film", project_id=PID, request={"kind": "film"})
    error = caught.value
    assert error.code == "queue_write_failed"
    assert error.message == "The render queue could not be saved. The job was not added.", error.message
    # Nothing was admitted: no job in memory, none listed, nothing runs.
    assert jobs.queue(PID) == [] and not jobs._jobs and ran == []
    # The disk works again: the same settings are admitted and stored.
    started = jobs.start("key-1", "film", work, label="Cut 1 · film", project_id=PID, request={"kind": "film"})
    saved = json.loads(store.read_text(encoding="utf-8"))
    assert [row["job_id"] for row in saved["jobs"]] == [started["job_id"]]


def test_a_damaged_queue_file_is_kept_aside_never_written_over(queue):
    mod, jobs, store, work, _ran = queue
    damaged = b'{"schema": "studio.timeline-export-queue-store/1", "jobs": [{"job_id": "tlexp_'
    store.write_bytes(damaged)
    jobs.restore(PID, store)
    jobs.start("key-2", "film", work, label="Cut 1 · film", project_id=PID, request={"kind": "film"})
    kept = sorted(store.parent.glob("export-queue.json.corrupt-*"))
    assert len(kept) == 1 and kept[0].read_bytes() == damaged, list(store.parent.iterdir())
    assert json.loads(store.read_text(encoding="utf-8"))["schema"] == mod.QUEUE_SCHEMA


def test_a_queue_file_of_another_schema_is_kept_aside_too(queue):
    mod, jobs, store, work, _ran = queue
    other = json.dumps({"schema": "studio.timeline-export-queue-store/9", "jobs": [{"job_id": "tlexp_" + "b" * 32}]}).encode()
    store.write_bytes(other)
    jobs.restore(PID, store)
    jobs.start("key-3", "film", work, label="Cut 1 · film", project_id=PID, request={"kind": "film"})
    kept = sorted(store.parent.glob("export-queue.json.corrupt-*"))
    assert len(kept) == 1 and kept[0].read_bytes() == other


def test_an_unreadable_queue_file_refuses_admission_and_stays(queue):
    """A queue file that exists but cannot be read (locked, denied) and cannot be moved aside is never replaced."""
    mod, jobs, store, work, ran = queue
    original = json.dumps({"schema": mod.QUEUE_SCHEMA, "last_number": 4, "jobs": []}).encode()
    store.write_bytes(original)
    real_read = Path.read_text

    def denied(self, *a, **k):
        if self == store:
            raise PermissionError("denied")
        return real_read(self, *a, **k)
    with mock.patch.object(Path, "read_text", denied), mock.patch.object(mod.os, "replace", side_effect=PermissionError("denied")):
        with pytest.raises(mod.ExportError) as caught:
            jobs.restore(PID, store)
            jobs.start("key-4", "film", work, label="Cut 1 · film", project_id=PID, request={"kind": "film"})
    assert caught.value.code in {"queue_unreadable", "queue_write_failed"}
    assert "render queue" in caught.value.message.lower()
    assert store.read_bytes() == original and ran == []


def test_the_export_route_answers_the_reason_and_lists_no_job(tmp_path, monkeypatch):
    """Route level, as Hermes calls it: a Sample film project, the queue file cannot be written -> the export answers
    queue_write_failed with the plain reason and the queue lists nothing."""
    from tests.backend.test_w21_pkg_sample import env as sample_env  # noqa: F401
    import tests.backend.test_w21_pkg_sample as w21
    gen = w21.env.__wrapped__(tmp_path, monkeypatch)
    api, call, tmp = next(gen)
    try:
        out = call("continuo_project_sample", parent=str(tmp / "P"))
        assert out["ok"], out
        ref = {"project_id": out["data"]["project"]["project_id"]}
        document = call("continuo_timeline_read", project_ref=ref)["data"]
        api._timeline_export_package()
        module = sys.modules[f"{api._TIMELINE_EXPORT_PACKAGE_NAME}.export_jobs"]

        class NoReplace:
            def __getattr__(self, name):
                return getattr(__import__("os"), name)

            @staticmethod
            def replace(*_a, **_k):
                raise PermissionError("read only")
        # w47-q3: the queue's replace goes through studio_core/win_io.py (its own ``os``); the same refusal is injected
        # there too, so the write still fails after the bounded sharing retry and the assertions below are unchanged.
        with mock.patch.object(module, "os", NoReplace()), mock.patch.object(module._win_io, "os", NoReplace()):
            started = call("continuo_timeline_export", schema="studio.timeline-export-request/1", project_ref=ref,
                           kind="edl", document=document, wait_ms=0)
        assert not started["ok"], started
        text = json.dumps(started)
        assert "queue_write_failed" in text and "The render queue could not be saved. The job was not added." in text, started
        listed = call("continuo_timeline_export_queue", project_ref=ref, action="list")["data"]
        assert listed["jobs"] == [], listed
    finally:
        gen.close()
