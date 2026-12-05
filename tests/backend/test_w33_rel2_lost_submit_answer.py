"""w33-rel2 item 2 (VID-169, independent review R7): a video submit whose answer is lost never hangs in "submitting".

ComfyUI accepted the prompt, but the connection dropped before Hermes stored its prompt id. Before this fix the row
stayed ``submitting`` with no provider id: an ordinary /poll returned it unchanged forever (only a manual resubmit of
the very same request ran the correlation). Now /poll does it: once the submit is no longer running here and a short
grace has passed, the provider's queue and history are searched for the row's client_request_id (read only; nothing is
sent again). Found -> the row is bound to that prompt and polls on as usual. Not found after a bounded wait -> failed,
``submission_unknown``, with a plain cause; the page's Retry then sends a new request. Reference: an idempotency key
lookup (Stripe, S3 multipart) after an ambiguous network failure: look the request up, never send it twice.

Fake ComfyUI client; no real ComfyUI.
"""
from __future__ import annotations

import time
import unittest

import tests.backend.test_routes as _routes_tests

run_async = _routes_tests.run_async
SENDING = "queued"  # w47-t1: a submit handed to ComfyUI whose prompt id is not known yet (no provider_job_id)


def _fixture():
    # The ComfyLifecycleRouteTests fixture, read through a function: a module-level TestCase name would be collected
    # (and its tests run) a second time from this file.
    return _routes_tests.ComfyLifecycleRouteTests


class LostSubmitAnswerTests(unittest.TestCase):
    # The ComfyLifecycleRouteTests fixture (fake client, temp ledger, approved temp folder), without its tests.
    setUpClass = classmethod(_fixture().setUpClass.__func__)
    setUp = _fixture().setUp
    tearDown = _fixture().tearDown
    _clear_generation_modules = staticmethod(_fixture()._clear_generation_modules)
    _reset_comfy_store = _fixture()._reset_comfy_store
    _patch_client = _fixture()._patch_client
    _v4_comfy_submit = _fixture()._v4_comfy_submit

    def _lost_submit(self, crid: str) -> str:
        """ComfyUI takes the prompt, then the connection drops before its answer reaches Hermes."""
        self.fake_client.submit_error = ConnectionResetError("connection reset by peer")
        submitted = self._v4_comfy_submit(client_request_id=crid)
        self.fake_client.submit_error = None
        self.assertIsNone(submitted["details"]["provider_job_id"], submitted)
        # w47-t1 item 1 (cr50 H7): the prompt was handed to ComfyUI, so the row left "submitting" by the one
        # compare-and-set before the POST: it is "sending" (ledger state queued, no prompt id). Was "submitting".
        self.assertEqual(self._row_state(submitted["details"]["id"]), SENDING)
        return submitted["details"]["id"]

    def _row_state(self, studio_id: str) -> str:
        """The ledger row's own state (the public receipt shows a submitting row as queued)."""
        connection = self.api._comfy_store()._connect()
        try:
            return connection.execute("SELECT state FROM studio_jobs WHERE studio_job_id = ?", (studio_id,)).fetchone()[0]
        finally:
            connection.close()

    def _age(self, studio_id: str, seconds: float) -> None:
        connection = self.api._comfy_store()._connect()
        try:
            connection.execute("UPDATE studio_jobs SET updated_at = ?, created_at = ? WHERE studio_job_id = ?",
                               (time.time() - seconds, time.time() - seconds, studio_id))
            connection.commit()
        finally:
            connection.close()

    def _poll(self, studio_id: str) -> dict:
        return run_async(self.api.poll(self.api.PollRequest(id=studio_id)))

    def _comfy_has(self, crid: str, prompt_id: str) -> None:
        self.fake_client.queue_result["queue_running"] = [
            [1, prompt_id, {}, {"studio": {"client_request_id": crid}}, []]]

    def test_a_lost_answer_is_matched_to_the_running_prompt_by_poll(self) -> None:
        studio_id = self._lost_submit("w33-vid169-found")
        self._comfy_has("w33-vid169-found", "comfy-p-lost")
        self._age(studio_id, 30)
        answer = self._poll(studio_id)
        self.assertEqual(answer["details"]["provider_job_id"], "comfy-p-lost", answer)
        self.assertIn(answer["details"]["status"], {"queued", "running"}, answer)
        self.assertEqual(len(self.fake_client.submit_bodies), 1, "the request was sent again")

    def test_a_lost_answer_not_found_fails_after_the_bounded_wait_with_a_plain_reason(self) -> None:
        studio_id = self._lost_submit("w33-vid169-gone")
        self._age(studio_id, 30)
        within = self._poll(studio_id)
        self.assertEqual(self._row_state(studio_id), SENDING, within)  # still inside the bounded wait
        self._age(studio_id, 400)
        expired = self._poll(studio_id)
        self.assertEqual(expired["details"]["status"], "failed", expired)
        self.assertEqual(expired["reason_code"], "submission_unknown", expired)
        # w47-u1 item 1c: the cause says only what is known (not listed; a late copy is stopped), no longer "lost ... not made".
        self.assertIn("did not list the take", expired.get("reason_text") or "", expired)  # a plain cause, also noted for Jobs
        self.assertEqual(len(self.fake_client.submit_bodies), 1, "the request was sent again")
        # Retry: the page sends the recorded request again under a new client_request_id; it is admitted.
        retried = self._v4_comfy_submit(client_request_id="w33-vid169-gone-retry")
        self.assertEqual(retried["details"]["provider_job_id"], "comfy-p-1", retried)
        self.assertEqual(len(self.fake_client.submit_bodies), 2)

    def test_a_submit_still_running_here_is_left_alone(self) -> None:
        """Guard: while this process's submit still owns the row, poll neither looks it up nor fails it."""
        studio_id = self._lost_submit("w33-vid169-owned")
        self._age(studio_id, 400)
        in_flight = getattr(self.api, "_V4_SUBMITS_IN_FLIGHT", set())  # absent on the base: nothing looks it up there
        in_flight.add("w33-vid169-owned")
        try:
            answer = self._poll(studio_id)
        finally:
            in_flight.discard("w33-vid169-owned")
        self.assertEqual(self._row_state(studio_id), SENDING, answer)

    def test_a_fresh_lost_answer_stays_submitting_inside_the_grace(self) -> None:
        studio_id = self._lost_submit("w33-vid169-fresh")
        calls = len(self.fake_client.calls)
        answer = self._poll(studio_id)
        self.assertEqual(self._row_state(studio_id), SENDING, answer)
        self.assertEqual(self.fake_client.calls[calls:], [], "no lookup inside the grace")


if __name__ == "__main__":
    unittest.main()
