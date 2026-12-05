"""Lane w25-imgfix P0 (artist's window 22:34, Install 130): continuo_image_cancel on a running job hung 420 s and the
job stayed "Running" forever; agent.log: image_coordinator status -> RuntimeError "<asyncio.locks.Lock> is bound to
a different event loop". The page's routes and Hermes' tool dispatch run on different event loops, and the
coordinator cached one asyncio.Lock per job. Here the lock is used from two loops on two threads, as in the app:
loop A holds the job (a status poll in flight), loop B cancels, then loop A polls again. Every call must answer
within seconds, and a job whose prompt left ComfyUI settles on the next poll."""
from __future__ import annotations

import asyncio
import threading
import time

from tests.backend.test_image_coordinator import FakeCoordinatorClient, ImageProducerCoordinatorTests, _queue_item  # noqa: F401
import unittest


class _SlowPollClient(FakeCoordinatorClient):
    def __init__(self) -> None:
        super().__init__()
        self.gate = threading.Event()
        self.entered = threading.Event()
        self.slow = True

    async def history(self, prompt_id):
        if self.slow:
            self.entered.set()
            while not self.gate.is_set():
                await asyncio.sleep(0.01)
        return await super().history(prompt_id)


def _in_thread(coro_factory, timeout):
    box = {}

    def run():
        try:
            box["value"] = asyncio.run(coro_factory())
        except BaseException as exc:  # noqa: BLE001 - reported to the test
            box["error"] = exc

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(timeout)
    return thread.is_alive(), box


class CrossLoopLockTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        ImageProducerCoordinatorTests.setUpClass.__func__(cls)

    def setUp(self) -> None:
        ImageProducerCoordinatorTests.setUp(self)
        self.client = _SlowPollClient()
        self.adapter = self.adapter_module.Krea2CreateAdapter(self.client)
        self.coordinator = self.coordinator_module.ImageProducerCoordinator(self.store, self.adapter)
        self.client.slow = False
        hung, box = _in_thread(lambda: self.coordinator.submit("xloop", self.snapshot(), client_request_id="xloop"), 10)
        self.assertFalse(hung)
        self.job = box["value"]
        self.client.slow = True

    def tearDown(self) -> None:
        self.client.gate.set()
        ImageProducerCoordinatorTests.tearDown(self)

    basis = ImageProducerCoordinatorTests.basis
    snapshot = ImageProducerCoordinatorTests.snapshot
    metadata = ImageProducerCoordinatorTests.metadata

    def test_cancel_from_another_loop_answers_within_seconds_and_the_next_poll_works(self) -> None:
        job_id = self.job["image_producer_job_id"]
        self.client.queue_result = {"queue_running": [_queue_item("provider-0001", self.metadata(self.job))], "queue_pending": []}
        # Loop A (the page's route thread): a status poll holds the job.
        a_box = {}
        a = threading.Thread(target=lambda: a_box.update(v=asyncio.run(self.coordinator.status(job_id))), daemon=True)
        a.start()
        self.assertTrue(self.client.entered.wait(5))
        # Loop B (Hermes' tool dispatch): cancel while A holds it.
        started = time.monotonic()
        b = {}
        tb = threading.Thread(target=lambda: b.update(v=asyncio.run(self.coordinator.cancel(job_id))), daemon=True)
        tb.start()
        time.sleep(0.3)
        self.client.gate.set()  # A's poll finishes and releases the job while B waits
        tb.join(15)
        a.join(15)
        self.assertFalse(tb.is_alive(), "cancel from another event loop hung")
        self.assertLess(time.monotonic() - started, 15)
        self.assertIn("v", b)
        self.assertEqual(b["v"]["state"], "cancelled")
        self.assertEqual(self.client.cancel_calls, ["provider-0001"])
        # Loop A again: the next poll answers (no "bound to a different event loop").
        self.client.slow = False
        hung, box = _in_thread(lambda: self.coordinator.status(job_id), 10)
        self.assertFalse(hung)
        self.assertNotIn("error", box, repr(box.get("error")))
        self.assertEqual(box["value"]["state"], "cancelled")

    def test_a_running_job_whose_prompt_left_comfyui_settles_on_the_next_poll_from_any_loop(self) -> None:
        job_id = self.job["image_producer_job_id"]
        self.client.slow = False
        self.client.queue_result = {"queue_running": [_queue_item("provider-0001", self.metadata(self.job))], "queue_pending": []}
        hung, box = _in_thread(lambda: self.coordinator.status(job_id), 10)
        self.assertEqual(box["value"]["state"], "running")
        # ComfyUI restarted / idle: the prompt is in neither /queue nor /history.
        self.client.queue_result = {"queue_running": [], "queue_pending": []}
        hung, box = _in_thread(lambda: self.coordinator.status(job_id), 10)
        self.assertFalse(hung)
        self.assertNotIn("error", box, repr(box.get("error")))
        self.assertEqual(box["value"]["state"], "quarantined")
        self.assertEqual(box["value"]["quarantine_reason"], "job_lost")

    def test_a_submit_stuck_in_submitting_settles_instead_of_running_forever(self) -> None:
        job, _ = self.store.accept("stuck", self.snapshot("stuck prompt"), "stuck")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)  # the process died here: no prompt id was ever bound
        self.client.slow = False
        self.client.queue_result = {"queue_running": [], "queue_pending": []}
        self.client.recent_history_result = {}
        old = getattr(self.coordinator_module, "_SUBMIT_STUCK_SECONDS", None)
        self.coordinator_module._SUBMIT_STUCK_SECONDS = 0.0  # the grace has passed
        try:
            hung, box = _in_thread(lambda: self.coordinator.status(job_id), 10)
        finally:
            self.coordinator_module._SUBMIT_STUCK_SECONDS = old
        self.assertFalse(hung)
        self.assertNotIn("error", box, repr(box.get("error")))
        self.assertEqual(box["value"]["state"], "quarantined")
        self.assertEqual(len(self.client.submit_calls), 1)  # reconciled, never resubmitted
