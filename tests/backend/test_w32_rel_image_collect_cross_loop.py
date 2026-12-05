"""w32-rel item 4 (IMG-224, independent review R3): the image collector's per-job lock works across event loops.

The composition root shares one ImageResultCollector across the profile, and the page's routes and Hermes' tool
dispatch run on different event loops (threads). The collector kept one asyncio.Lock per job: the lock bound itself to
the first loop that waited on it, and the next loop raised "bound to a different event loop" (the image stayed ready,
its picture unpublished). Same fix as the coordinator in 6834063d (w25-imgfix): a threading.Lock awaited without
blocking any loop. Here two loops on two threads collect the SAME finished job at once (the desktop's status and the
agent's Jobs list), then a third loop collects again: exactly one fetch and one publication, no RuntimeError.
"""
from __future__ import annotations

import asyncio
import importlib
import sys
import threading
import types

from tests.backend.helpers import repository_root

DASH = repository_root() / "backend" / "film-suite" / "dashboard"


def _mod():
    name = "w32_rel_generation"
    if name not in sys.modules:
        pkg = types.ModuleType(name)
        pkg.__path__ = [str(DASH / "generation")]
        sys.modules[name] = pkg
    return importlib.import_module(f"{name}.image_collect")


def _service():
    mod = _mod()
    job = {"state": "ready", "provider": {"prompt_id": "p", "target_id": "t"}, "capability_manifest_sha256": "a",
           "api_graph_sha256": "b", "request_snapshot_sha256": "c", "context_basis": {}}
    entered, release = threading.Event(), threading.Event()
    counts = {"fetch": 0, "publish": 0}

    async def fetch(_reference):
        counts["fetch"] += 1
        entered.set()
        while not release.is_set():
            await asyncio.sleep(0.005)
        return b"image"

    def publish(*_a, **_k):
        counts["publish"] += 1
        job["state"] = "published"
        return dict(job)
    store = types.SimpleNamespace(get_job=lambda _id: dict(job))
    service = mod.ImageResultCollector(job_store=store, ingestor=types.SimpleNamespace(ingest_and_publish=publish), fetch=fetch)
    return service, entered, release, counts


DESC = {"filename": "x.png", "subfolder": "", "type": "temp"}


def _on_own_loop(fn):
    box: dict = {}

    def run():
        try:
            box["value"] = asyncio.run(fn())
        except BaseException as exc:  # noqa: BLE001 - reported to the test
            box["error"] = exc
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    return thread, box


def test_two_loops_collect_one_finished_job_once_and_a_third_loop_reads_it_published():
    service, entered, release, counts = _service()
    first, a = _on_own_loop(lambda: service.collect("job", DESC))
    assert entered.wait(2)
    second, b = _on_own_loop(lambda: service.collect("job", DESC))  # waits for the first loop's hold
    first.join(0.2)
    release.set()
    first.join(5)
    second.join(5)
    assert not first.is_alive() and not second.is_alive()
    assert "error" not in a and "error" not in b, (a, b)
    assert a["value"]["state"] == "published" and b["value"]["state"] == "published"
    assert counts == {"fetch": 1, "publish": 1}, counts
    third, c = _on_own_loop(lambda: service.collect("job", DESC))
    third.join(5)
    assert "error" not in c and c["value"]["state"] == "published", c
    assert counts == {"fetch": 1, "publish": 1}


def test_a_waiter_that_times_out_on_one_loop_never_poisons_the_next_loop():
    """The reviewer's probe: a contended wait cancelled by wait_for on loop B, then loop C collects."""
    service, entered, release, counts = _service()
    first, a = _on_own_loop(lambda: service.collect("job", DESC))
    assert entered.wait(2)

    async def impatient():
        try:
            await asyncio.wait_for(service.collect("job", DESC), 0.05)
        except (TimeoutError, asyncio.TimeoutError):
            return "timed out"
    waiter, b = _on_own_loop(impatient)
    waiter.join(5)
    assert b.get("value") == "timed out", b
    # Loop C asks while loop A still holds the job (the reviewer's third loop): it waits, then reads it published.
    third, c = _on_own_loop(lambda: service.collect("job", DESC))
    third.join(0.2)
    release.set()
    first.join(5)
    third.join(5)
    assert not third.is_alive(), "loop C never woke"
    assert "error" not in a and "error" not in c, (a, c)
    assert c["value"]["state"] == "published" and counts == {"fetch": 1, "publish": 1}, (c, counts)


def test_a_cancelled_holder_releases_the_job_for_the_next_collect():
    """A collect cancelled while it holds the job (its request went away) frees the job at once."""
    mod = _mod()
    job = {"state": "ready", "provider": {"prompt_id": "p", "target_id": "t"}, "capability_manifest_sha256": "a",
           "api_graph_sha256": "b", "request_snapshot_sha256": "c", "context_basis": {}}
    hang = {"on": True}

    async def fetch(_reference):
        while hang["on"]:
            await asyncio.sleep(0.005)
        return b"image"

    def publish(*_a, **_k):
        job["state"] = "published"
        return dict(job)
    service = mod.ImageResultCollector(job_store=types.SimpleNamespace(get_job=lambda _id: dict(job)),
                                       ingestor=types.SimpleNamespace(ingest_and_publish=publish), fetch=fetch)

    async def cancelled_then_again():
        task = asyncio.create_task(service.collect("job", DESC))
        await asyncio.sleep(0.05)
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        hang["on"] = False
        return await asyncio.wait_for(service.collect("job", DESC), 2)
    thread, box = _on_own_loop(cancelled_then_again)
    thread.join(5)
    assert "error" not in box and box["value"]["state"] == "published", box
