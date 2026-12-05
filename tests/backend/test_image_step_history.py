"""R2d: a take's diffusion step history is kept and persisted.

- hub: every step frame of a watched prompt is kept (bounded: <= 64 frames
  evenly spaced with first/last, <= 12 MB per take) and survives completion
  until it is persisted; expiry and the watch cap never drop a pending one.
- store: one folder per take in plugin-data, atomic write-once, bounded with
  LRU eviction, path-safe.
- route: GET /image/steps (stats + frame list, step=N bytes), ownership 404,
  host query keys ignored, 422 for bad own keys; published takes persist.
"""
from __future__ import annotations

import asyncio
import base64
import json
import os
import secrets
import tempfile
import time
import unittest
from pathlib import Path

from tests.backend import test_comfyui_preview as base
from tests.backend.test_kj_live_preview import kj_init, kj_step, _jpeg_b64

SCRATCH = "film_owner:scratch"


def _job_id() -> str:
    return "imgjob_" + secrets.token_hex(16)


def _feed(hub, prompt_id: str, total: int, *, size=(48, 32)) -> None:
    hub._current = prompt_id
    hub.handle(kj_init(total))
    for step in range(1, total + 1):
        hub.handle(kj_step(step, total))


class HubHistoryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.mod = base._module()
        self.now = [0.0]
        self.hub = self.mod.PreviewHub("ws://unused", clock=lambda: self.now[0])

    def test_every_step_is_kept_and_survives_completion(self) -> None:
        self.hub.watch("p1")
        _feed(self.hub, "p1", 8)
        self.hub.handle(json.dumps({"type": "execution_success", "data": {"prompt_id": "p1"}}))
        live = self.hub.live("p1")
        self.assertIsNone(live["image_b64"])  # the live picture goes ...
        history = self.hub.history("p1")  # ... the step history stays
        self.assertEqual([f["step"] for f in history["frames"]], list(range(9)))
        self.assertEqual((history["total"], len(history["sigmas"]), len(history["deltas"]), history["done"]), (8, 9, 8, True))
        self.assertEqual(history["frames"][3]["sigma"], 1.0 - 2 / 8)

    def test_long_takes_keep_64_evenly_spaced_with_first_and_last(self) -> None:
        keep = self.mod.history_keep_steps(200)
        self.assertEqual(len(keep), 64)
        self.assertIn(0, keep); self.assertIn(200, keep)
        self.hub.watch("p2")
        self.hub._current = "p2"
        self.hub.handle(kj_init(200))
        for step in range(1, 201):
            self.hub.handle(kj_step(step, 200))
        steps = [f["step"] for f in self.hub.history("p2")["frames"]]
        self.assertEqual(len(steps), 64)
        self.assertEqual((steps[0], steps[-1]), (0, 200))
        gaps = {b - a for a, b in zip(steps, steps[1:])}
        self.assertLessEqual(max(gaps) - min(gaps), 1)

    def test_take_bytes_are_bounded(self) -> None:
        big = base64.b64encode(os.urandom(400_000)).decode("ascii")
        self.hub.watch("p3")
        self.hub._current = "p3"
        for step in range(0, 41):
            self.hub.handle(json.dumps({"type": "kj_preview_override", "data": {"node_id": "500", "step": step, "total": 40, "image": big, "w": 8, "h": 8}}))
        entry = self.hub._entries["p3"]
        self.assertLessEqual(entry.history_bytes, self.mod.HISTORY_MAX_BYTES)
        steps = sorted(entry.history)
        self.assertEqual((steps[0], steps[-1]), (0, 40))

    def test_pending_history_outlives_expiry_and_watch_cap_until_persisted(self) -> None:
        self.hub.watch("keep")
        _feed(self.hub, "keep", 4)
        self.hub.handle(json.dumps({"type": "execution_success", "data": {"prompt_id": "keep"}}))
        self.now[0] += self.mod.EXPIRE_SECONDS + 5
        for i in range(self.mod.MAX_WATCHED + 3):
            self.hub.watch(f"other-{i}")
        self.assertIsNotNone(self.hub.history("keep"), "pending history must not be dropped before it is persisted")
        self.hub.mark_persisted("keep")
        self.assertIsNone(self.hub.history("keep"))
        self.hub.handle(kj_step(1, 4))  # nothing is recorded after persistence
        self.assertEqual(self.hub._entries["keep"].history_bytes, 0)
        self.now[0] += self.mod.EXPIRE_SECONDS + 5
        self.hub.watch("late")
        self.assertNotIn("keep", self.hub._entries)


class StoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.mod = base._module()
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "image-step-history"

    def history(self, steps=8, size=(48, 32)):
        hub = self.mod.PreviewHub("ws://unused")
        hub.watch("p")
        _feed(hub, "p", steps)
        return hub.history("p")

    def test_save_is_atomic_write_once_and_readable(self) -> None:
        store = self.mod.StepHistoryStore(self.root)
        job = _job_id()
        self.assertTrue(store.save(job, self.history()))
        self.assertFalse(store.save(job, self.history()))  # write-once
        names = sorted(p.name for p in (self.root / job).iterdir())
        self.assertEqual(names, [f"s{i:04d}.jpg" for i in range(9)] + ["steps.json"])
        self.assertEqual([p.name for p in self.root.iterdir() if p.name.startswith(".tmp-")], [])
        meta = store.read(job)
        self.assertEqual((meta["schema"], meta["total"], len(meta["frames"])), ("studio.image-step-history/1", 8, 9))
        data, mime = store.frame(job, 5)
        self.assertEqual((data[:2], mime), (b"\xff\xd8", "image/jpeg"))
        self.assertIsNone(store.frame(job, 99))

    def test_a_failed_write_leaves_no_take(self) -> None:
        store = self.mod.StepHistoryStore(self.root)
        job = _job_id()
        original = self.mod.json.dump
        self.mod.json.dump = lambda *a, **k: (_ for _ in ()).throw(OSError("disk full"))
        try:
            with self.assertRaises(OSError):
                store.save(job, self.history())
        finally:
            self.mod.json.dump = original
        self.assertFalse((self.root / job).exists())
        self.assertEqual(list(self.root.iterdir()), [])

    def test_store_is_bounded_with_lru_eviction(self) -> None:
        one = self.history()
        store = self.mod.StepHistoryStore(self.root)
        a, b, c, d = (_job_id() for _ in range(4))
        store.save(a, one)
        size = sum(p.stat().st_size for p in (self.root / a).iterdir())  # frames + steps.json on disk
        store.max_bytes = int(size * 3.5)
        for job in (b, c):
            store.save(job, one)
            time.sleep(0.02)
        past = time.time() - 100
        for i, job in enumerate((a, b, c)):
            os.utime(self.root / job / "steps.json", (past + i, past + i))
        store.read(a)  # a is used again: b is now the least recently used
        store.save(d, one)
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), sorted([a, c, d]))

    def test_invalid_ids_never_touch_the_disk(self) -> None:
        store = self.mod.StepHistoryStore(self.root)
        for bad in ("../x", "imgjob_" + "g" * 32, "C:/x"):
            with self.assertRaises(ValueError):
                store.save(bad, self.history())
            self.assertIsNone(store.read(bad))
        self.assertFalse(self.root.exists())


class StepsRouteTests(base.PreviewRouteTests):
    """GET /image/steps on the real route."""

    def get(self, params: dict):
        import httpx

        async def call():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://t", timeout=30) as c:
                return await c.get("/image/steps", params=params)
        return asyncio.run(call())

    def test_memory_then_persisted_on_publish_with_frames_and_ownership(self) -> None:
        job_id, prompt_id = self.submit()
        self.hub.watch(prompt_id)
        none = self.get({"job": job_id, "scope": SCRATCH, "profile": "default"})
        self.assertEqual(none.status_code, 200)
        self.assertEqual((none.json()["source"], none.json()["frames"]), ("none", []))
        _feed(self.hub, prompt_id, 8)
        mem = self.get({"job": job_id, "scope": SCRATCH, "profile": "default", "extra": "1"}).json()
        self.assertEqual((mem["source"], len(mem["frames"]), mem["total"]), ("memory", 9, 8))
        self.assertNotIn("image_b64", mem["frames"][0])
        one = self.get({"job": job_id, "scope": SCRATCH, "step": "3"}).json()
        self.assertEqual((one["frame"]["step"], one["frame"]["mime"]), (3, "image/jpeg"))
        # The ledger publishes the take: the next read persists it and frees the hub.
        jobs = self.api._image_operations_handoff(self.root, SCRATCH).producer_jobs()
        job = jobs.get_job(job_id)
        published = {**job, "state": "published"}
        self.assertTrue(asyncio.run(self.api._image_steps_persist(published)))
        self.assertIsNone(self.hub.history(prompt_id))
        store = self.api._image_step_store()
        self.assertTrue(store.has(job_id))
        self.assertTrue(str(store.root).replace("\\", "/").endswith("plugin-data/film-suite/image-step-history"))
        stored = self.get({"job": job_id, "scope": SCRATCH, "profile": "default"}).json()
        self.assertEqual((stored["source"], len(stored["frames"]), len(stored["sigmas"]), len(stored["deltas"]), len(stored["step_times"])), ("stored", 9, 9, 8, 8))
        frame = self.get({"job": job_id, "scope": SCRATCH, "step": "8"}).json()["frame"]
        self.assertEqual(base64.b64decode(frame["image_b64"])[:2], b"\xff\xd8")
        self.assertEqual(self.get({"job": job_id, "scope": SCRATCH, "step": "42"}).status_code, 404)
        # foreign scope and unknown job answer the same 404; bad own keys are 422
        self.assertEqual(self.get({"job": job_id, "scope": self.project_scope}).status_code, 404)
        self.assertEqual(self.get({"job": "imgjob_" + "0" * 32, "scope": SCRATCH}).status_code, 404)
        for bad in ({"job": "nope"}, {"job": job_id, "scope": "film_owner:other"}, {"job": job_id, "step": "-1"}, {"job": job_id, "step": "12345"}):
            self.assertEqual(self.get(bad).status_code, 422, bad)

    def test_unpublished_jobs_are_not_persisted(self) -> None:
        job_id, prompt_id = self.submit()
        self.hub.watch(prompt_id)
        _feed(self.hub, prompt_id, 4)
        job = self.api._image_operations_handoff(self.root, SCRATCH).producer_jobs().get_job(job_id)
        self.assertFalse(asyncio.run(self.api._image_steps_persist(job)))
        self.assertIsNotNone(self.hub.history(prompt_id))


for _name in [n for n in dir(base.PreviewRouteTests) if n.startswith("test_")]:
    setattr(StepsRouteTests, _name, None)

if __name__ == "__main__":
    unittest.main()
