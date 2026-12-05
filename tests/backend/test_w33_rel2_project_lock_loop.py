"""w33-rel2 item 1 (BCK-227, independent review R5): the project lock never blocks the event loop, and its wait is bounded.

The project routes are ``async def`` but ran the project store (file reads, fsync, and the cross-process project lock)
on the event loop. While another process (the artist's app, a Hermes tool process) held the project lock, a state
read or save froze every other route, Stop included, and waited forever. Now the whole store transaction runs in a
worker thread (never a fragment of it), and the lock wait is bounded: past it the route answers ``project_busy`` with
a plain reason. Same idea as ``_IMAGE_FILM_ROOT_LOCK_ASYNC`` (w30-fix3): never block the loop on a lock. Reference:
Resolve / Premiere keep the UI live while a project save waits and then say the project is in use.

The holder is a real second process that owns the project's named mutex.
"""
from __future__ import annotations

import asyncio
import os
import subprocess
import sys
import threading
import time
from unittest import mock

import pytest

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture
from tests.backend.test_p5d_frm_output import _project_dir, _ref

pytestmark = pytest.mark.skipif(os.name != "nt", reason="the project lock is a Windows named mutex here")

HOLDER = r"""
import ctypes, sys, time
k = ctypes.WinDLL("kernel32", use_last_error=True)
k.CreateMutexW.restype = ctypes.c_void_p
h = k.CreateMutexW(None, False, sys.argv[1])
k.WaitForSingleObject(ctypes.c_void_p(h), 0xFFFFFFFF)
print("held", flush=True)
time.sleep(float(sys.argv[2]))
k.ReleaseMutex(ctypes.c_void_p(h))
print("released", flush=True)
"""


def _lock_name(api, env):  # noqa: F811
    lock = api._project_store_factory().boundary.project_lock(_project_dir(env))
    try:
        return lock.name
    finally:
        lock.close()


def _hold(api, env, seconds):  # noqa: F811
    proc = subprocess.Popen([sys.executable, "-c", HOLDER, _lock_name(api, env), str(seconds)],
                            stdout=subprocess.PIPE, text=True)
    assert proc.stdout.readline().strip() == "held"
    return proc


def _routes(api, env):  # noqa: F811
    ref = _ref(api, env["project"])
    read = asyncio.run(api.projects_state(api.ProjectStateReadRequest(project_ref=ref)))
    return {
        "state read": lambda: api.projects_state(api.ProjectStateReadRequest(project_ref=ref)),
        "state write": lambda: api.projects_state_write(api.ProjectStateWriteRequest(
            project_ref=ref, expected_revision=read["revision"], state=dict(read["state"], durationText="7"))),
        "open recent": lambda: api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=env["project"]["project_id"])),
    }


async def _beside(coro, seconds):
    """Run ``coro`` and, beside it, a 10 ms heartbeat plus an unrelated route; answer (result, worst gap, recent answer time)."""
    api_task = asyncio.ensure_future(coro)
    worst = 0.0
    recent_time = None
    started = time.monotonic()
    last = started
    while time.monotonic() - started < seconds:
        await asyncio.sleep(0.01)
        now = time.monotonic()
        worst = max(worst, now - last)
        last = now
        if recent_time is None and now - started > 0.2:
            t0 = time.monotonic()
            await _API.projects_recent()
            recent_time = time.monotonic() - t0
    return await api_task, worst, recent_time


_API = None


@pytest.mark.parametrize("route", ["state read", "state write", "open recent"])
def test_other_routes_keep_answering_while_another_process_holds_the_project_lock(env, route):  # noqa: F811
    global _API
    api = _API = env["api"]
    call = _routes(api, env)[route]
    holder = _hold(api, env, 1.5)
    result: dict = {}

    def run():
        result["value"] = asyncio.run(_beside(call(), 1.2))

    worker = threading.Thread(target=run, daemon=True)
    worker.start()
    worker.join(timeout=20)
    holder.wait(timeout=20)
    assert not worker.is_alive(), "the route never answered"
    answer, worst, recent_time = result["value"]
    assert "error" not in answer, answer
    assert worst < 0.3, f"event loop blocked {worst:.2f} s while the lock was held"
    assert recent_time is not None and recent_time < 0.3, recent_time


def test_a_lock_held_too_long_answers_busy_with_a_plain_reason(env):  # noqa: F811
    api = env["api"]
    boundary = sys.modules[api.studio_core.__name__ + ".path_boundary"]
    ref = _ref(api, env["project"])
    read = asyncio.run(api.projects_state(api.ProjectStateReadRequest(project_ref=ref)))
    holder = _hold(api, env, 30)
    result: dict = {}

    def run():
        with mock.patch.object(boundary, "PROJECT_LOCK_WAIT_SECONDS", 0.5, create=True):
            result["value"] = asyncio.run(api.projects_state_write(api.ProjectStateWriteRequest(
                project_ref=ref, expected_revision=read["revision"], state=dict(read["state"], durationText="9"))))

    worker = threading.Thread(target=run, daemon=True)
    started = time.monotonic()
    worker.start()
    worker.join(timeout=8)
    hung = worker.is_alive()
    holder.kill()
    holder.wait(timeout=10)
    worker.join(timeout=10)
    assert not hung, "the save waited for the lock without bound"
    answer = result["value"]
    assert answer.get("error", {}).get("code") == "project_busy", answer
    assert "busy" in answer["error"]["message"].lower(), answer
    assert time.monotonic() - started < 8
    # Nothing was written: the revision is unchanged once the lock is free.
    again = asyncio.run(api.projects_state(api.ProjectStateReadRequest(project_ref=ref)))
    assert again["revision"] == read["revision"], again


def test_export_status_and_stop_do_not_block_the_loop_on_a_slow_queue_lookup(env):  # noqa: F811
    """R5's second half: Stop / status looked up the disk-backed queue (an interprocess file lock) on the loop."""
    global _API
    api = _API = env["api"]

    def slow(_job_id):
        time.sleep(0.8)
        return None

    for route, body in ((api.projects_timeline_export_status, api.TimelineExportStatusRequest(job_id="tlexp_" + "0" * 32)),
                        (api.projects_timeline_export_cancel, api.TimelineExportCancelRequest(job_id="tlexp_" + "0" * 32))):
        with mock.patch.object(api, "_timeline_export_jobs_knowing", side_effect=slow):
            answer, worst, _recent = asyncio.run(_beside(route(body), 0.6))
        assert getattr(answer, "status_code", None) == 404
        assert worst < 0.3, f"{route.__name__} blocked the loop {worst:.2f} s"
