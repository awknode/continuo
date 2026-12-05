"""Lane w47-r1 item 1 (cr48 H1): a cancel intent is never lost at any crash boundary.

A take whose cancel came while its submit was on its way keeps the intent in the line store. Whatever moment the
starting process dies at (after it crossed into the submit, after the ledger row was written, after the line row was
marked started, while the ledger cancel itself was under way), the next Hermes run cancels the take on the ledger and
marks the intent settled; a settle that fails stays pending and is tried again. The first two tests are the cold
review's probes (cr2) turned to assert the correct outcome. Fake engine; real temp
ledger; nothing reaches ComfyUI. A "crash" is a dead owner token plus the steps that never ran.
"""
import asyncio
import json
import time
from unittest import mock

from tests.backend.test_w46_queue_video_line import LineFixture, LineRouteFixture, _entry

DEAD = lambda _token: False  # noqa: E731 - the process that held the claim is gone


class _Crash(LineRouteFixture):
    def cancel(self, job_id):
        return asyncio.run(self.api.cancel(self.api.CancelRequest(id=job_id, expected_project_id=None)))

    def claimed_second(self):
        """Take 1 ran and ended; take 2 is claimed by a process (999999:1) that crossed into its submit."""
        first = self.submit('cr-x')
        self.submit('cr-y', seed=2)
        self.end(first['details']['id'])
        claim = self.api._vq_claim('999999:1')
        job = claim['studio_job_id']
        self.assertTrue(self.api._vq_begin_submit(job, claim))
        return job, claim

    def submit_inflight(self, job, claim):
        """The dead starter's submit: it reached the ledger under the reserved id (and the engine took it)."""
        async def run():
            token = self.api._VQ_RESERVED.set((claim['client_request_id'], job, claim))  # w47-s1: with its claim (the fence)
            try:
                request = self.api.SubmitRequest.model_validate(json.loads(claim['request_json']))
                return await self.api._v4_submit_route_before_line(request)
            finally:
                self.api._VQ_RESERVED.reset(token)
        result = asyncio.run(run())
        self.assertEqual(result['details']['id'], job)
        self.assertIn(self.ledger(job).state, ('queued', 'running'))

    def assert_cancelled_and_settled(self, job):
        self.assertEqual(self.ledger(job).state, 'cancelled')
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['cancel_requested']), ('started', 2))
        self.assertFalse(self.api._comfy_store().active_rows('comfyui-local'))


class TestRealLedgerRecovery(_Crash):
    """Probe 1, corrected: crash after the ledger insert; recovery cancels on the ledger and settles the intent."""

    def test_cancel_after_ledger_write_is_cancelled_on_the_ledger_by_recovery(self):
        job, claim = self.claimed_second()
        self.submit_inflight(job, claim)  # w47-s1: the ledger row exists, then the cancel comes (before it: never sent)
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.api._vq_recover(alive=DEAD)
        self.assert_cancelled_and_settled(job)


class TestRecoveryCancel(LineFixture):
    """Probe 2, corrected: recovery of a started row with an intent calls the ledger cancel once and settles it."""

    def test_crash_after_ledger_insert_settles_the_cancel(self):
        row, _ = self.api._vq_admit(_entry(1))
        job = row['studio_job_id']
        claim = self.api._vq_claim('999999:1')
        self.assertTrue(self.api._vq_begin_submit(job, claim))
        self.assertTrue(self.api._vq_cancel_intent(job))
        answer = {'details': {'id': job, 'status': 'cancelled'}, 'reason_code': 'cancelled'}
        with mock.patch.object(self.api, '_cancel_route_before_line', mock.AsyncMock(return_value=answer)) as cancel:
            self.assertEqual(self.api._vq_recover(ledger_has=lambda _crid: True, alive=DEAD), [job])
            cancel.assert_awaited_once()
            self.assertEqual(cancel.await_args.args[0].id, job)
            row = self.api._vq_get(job)
            self.assertEqual((row['state'], row['cancel_requested']), ('started', 2))
            self.api._vq_recover(ledger_has=lambda _crid: True, alive=DEAD)  # idempotent: nothing left to do
            cancel.assert_awaited_once()


class TestEveryBoundary(_Crash):
    def test_crash_after_begin_submit_before_the_ledger_never_runs(self):
        job, _claim = self.claimed_second()
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.api._vq_recover(alive=DEAD)  # the ledger never got the row
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['reason_code']), ('removed', 'cancelled'))
        with self.assertRaises(self.api._comfy_job_store_module.JobNotFoundError):
            self.ledger(job)
        self.assertFalse(self.step())

    def test_crash_after_finish_before_settle_is_settled_when_hermes_runs_again(self):
        job, claim = self.claimed_second()
        self.submit_inflight(job, claim)  # w47-s1: the ledger row exists, then the cancel comes (before it: never sent)
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.assertTrue(self.api._vq_finish(job, 'started', claim=claim))  # ... and the process died here
        wakes = self.wakes
        self.api._vq_on_startup()  # Hermes starts again (router startup and plugin registration both call it)
        self.assertEqual(self.wakes, wakes + 1, 'a start with an unsettled cancel must wake the starter')
        self.assertFalse(self.step())  # the step settles it; nothing is left to do afterwards
        self.assert_cancelled_and_settled(job)

    def test_crash_while_the_ledger_cancel_was_under_way_is_settled(self):
        job, claim = self.claimed_second()
        self.submit_inflight(job, claim)  # w47-s1: the ledger row exists, then the cancel comes (before it: never sent)
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.assertTrue(self.api._vq_finish(job, 'started', claim=claim))
        # The settle had begun (state 3) when its process died; nothing ever finished it.
        self.assertEqual(self.api._vq_write("UPDATE video_line SET cancel_requested = 3 WHERE studio_job_id = ?", (job,)), 1)
        self.api._vq_recover(alive=DEAD)
        self.assert_cancelled_and_settled(job)

    def test_a_failed_settle_stays_pending_and_is_tried_again(self):
        job, claim = self.claimed_second()
        self.submit_inflight(job, claim)  # w47-s1: the ledger row exists, then the cancel comes (before it: never sent)
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.assertTrue(self.api._vq_finish(job, 'started', claim=claim))
        real = self.api._cancel_route_before_line
        calls = []

        async def flaky(request):
            calls.append(request.id)
            if len(calls) == 1:
                return {'error': 'Comfy cancellation failed', 'reason_code': 'unreachable', 'details': None}
            return await real(request)
        with mock.patch.object(self.api, '_cancel_route_before_line', flaky):
            self.api._vq_recover(alive=DEAD)
            row = self.api._vq_get(job)
            self.assertEqual((row['state'], row['cancel_requested']), ('started', 1))  # still pending
            self.assertIn(self.ledger(job).state, ('queued', 'running'))
            self.assertFalse(self.step())  # a step tries it again; once it took, nothing is left to do
            self.assert_cancelled_and_settled(job)
            self.api._vq_recover(alive=DEAD)
        self.assertEqual(calls, [job, job])


class TestCancelAnswerIsTruthful(_Crash):
    def test_a_cancel_that_meets_a_hung_start_answers_will_be_cancelled_by_its_deadline(self):
        first = self.submit('cr-h1')
        second = self.submit('cr-h2', seed=2)
        self.end(first['details']['id'])
        job = second['details']['id']
        claim = self.api._vq_claim(self.api._vq_owner_token())  # a live starter of this very process ...
        self.api._vq_claims_here().add(job)
        self.addCleanup(self.api._vq_claims_here().discard, job)
        self.assertTrue(self.api._vq_begin_submit(job, claim))  # ... stuck inside its submit
        with mock.patch.object(self.api, '_VQ_CANCEL_WAIT_SECONDS', 0.3):
            started = time.monotonic()
            answer = self.cancel(job)
            self.assertLess(time.monotonic() - started, 5)
        self.assertTrue(answer.get('cancel_pending'), answer)
        self.assertIn('will be cancelled', answer.get('reason_text', ''))
        self.assertEqual(answer['details']['id'], job)
        self.assertEqual(self.api._vq_get(job)['cancel_requested'], 1)  # the intent is kept
