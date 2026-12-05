"""Lane w47-q1 item 1 (w46 review #1): a cancel that meets a take while the starter is starting it is kept.

The cancel intent is written into the line store in one statement; the starter re-reads it in the same transaction in
which it crosses into the submit, so a take cancelled before that point never reaches the engine, and a take whose
submit was already on its way is cancelled on the ledger as soon as it exists. Interleavings are forced with
patched seams and asyncio events (fake engine; nothing reaches ComfyUI).
"""
import asyncio
from unittest import mock

from tests.backend.test_w46_queue_video_line import LineRouteFixture


class TestStartingCancellation(LineRouteFixture):
    def cancel(self, job_id):
        return asyncio.run(self.api.cancel(self.api.CancelRequest(id=job_id, expected_project_id=None)))

    def test_cancel_after_claim_before_submit_stops_the_take(self):
        first = self.submit('cr-cancel-a')
        waiting = self.submit('cr-cancel-b', seed=2)
        self.end(first['details']['id'])
        original_claim = self.api._vq_claim
        answers = []

        def claim_then_cancel(owner, *args, **kwargs):
            row = original_claim(owner, *args, **kwargs)
            if row:
                answers.append(self.cancel(row['studio_job_id']))
            return row

        with mock.patch.object(self.api, '_vq_claim', side_effect=claim_then_cancel):
            self.step()
        self.assertEqual(answers[0]['details']['status'], 'cancelled', answers)
        self.assertEqual(self.prompts(), 1)  # only the first take ever reached the engine
        row = self.api._vq_get(waiting['details']['id'])
        self.assertEqual((row['state'], row['reason_code']), ('removed', 'cancelled'))
        with self.assertRaises(self.api._comfy_job_store_module.JobNotFoundError):
            self.ledger(waiting['details']['id'])
        polled = asyncio.run(self.api.poll(self.api.PollRequest(id=waiting['details']['id'], expected_project_id=None)))
        self.assertEqual(polled['details']['status'], 'cancelled')

    def _race(self, job_id, submit_answer=None):
        """Hold the starter inside its submit, cancel, then let the submit finish; answers the cancel receipt."""
        original = self.api._v4_submit_route

        async def scenario():
            entered = asyncio.Event()
            proceed = asyncio.Event()

            async def delayed(request):
                entered.set()
                await proceed.wait()
                return submit_answer if submit_answer is not None else await original(request)

            with mock.patch.object(self.api, '_v4_submit_route', delayed):
                task = asyncio.create_task(self.api._vq_step())
                await asyncio.wait_for(entered.wait(), timeout=10)
                cancel_task = asyncio.create_task(self.api.cancel(self.api.CancelRequest(id=job_id, expected_project_id=None)))
                row = None
                for _ in range(500):
                    row = await asyncio.to_thread(self.api._vq_get, job_id)
                    if row.get('cancel_requested'):
                        break
                    await asyncio.sleep(.01)
                self.assertTrue(row.get('cancel_requested'), row)
                self.assertFalse(cancel_task.done())  # the receipt waits for the submit's outcome
                proceed.set()
                await asyncio.wait_for(task, timeout=30)
                return await asyncio.wait_for(cancel_task, timeout=30)

        return asyncio.run(scenario())

    def test_cancel_during_submit_reconciles_the_ledger(self):
        # w47-s1 invariant 2: a cancel that comes while the submit is on its way but before its ledger row is
        # seen by the ledger-insert fence: the take is proven never sent (removed, cancel settled), nothing reaches
        # the engine. (Before w47-s1 the submit went on and the ledger job was cancelled after it.)
        first = self.submit('cr-race-a')
        waiting = self.submit('cr-race-b', seed=2)
        self.end(first['details']['id'])
        job_id = waiting['details']['id']
        result = self._race(job_id)
        self.assertEqual(result['details']['status'], 'cancelled', result)
        row = self.api._vq_get(job_id)
        self.assertEqual((row['state'], row['cancel_requested']), ('removed', 2))
        with self.assertRaises(self.api._comfy_job_store_module.JobNotFoundError):
            self.ledger(job_id)
        self.assertEqual(self.prompts(), 1)
        self.assertFalse(self.api._comfy_store().active_rows('comfyui-local'))

    def test_cancel_after_the_ledger_row_reconciles_the_ledger(self):
        # The original meaning: the submit reached the ledger, then the cancel came; it is cancelled there.
        first = self.submit('cr-race2-a')
        waiting = self.submit('cr-race2-b', seed=2)
        self.end(first['details']['id'])
        job_id = waiting['details']['id']
        real = self.api._vq_fenced_insert
        answers = []

        def insert_then_cancel(crid, insert):
            row = real(crid, insert)
            answers.append(self.api._vq_cancel_intent(job_id))  # the cancel comes right after the ledger row
            return row
        with mock.patch.object(self.api, '_vq_fenced_insert', insert_then_cancel):
            self.assertTrue(self.step())
        self.assertEqual(answers, [True])
        self.assertEqual(self.ledger(job_id).state, 'cancelled')
        row = self.api._vq_get(job_id)
        self.assertEqual((row['state'], row['cancel_requested']), ('started', 2))  # it did reach the ledger, under its id
        self.assertFalse(self.api._comfy_store().active_rows('comfyui-local'))

    def test_cancel_during_a_submit_answered_busy_never_waits_again(self):
        first = self.submit('cr-busy-a')
        waiting = self.submit('cr-busy-b', seed=2)
        third = self.submit('cr-busy-c', seed=3)
        self.end(first['details']['id'])
        job_id = waiting['details']['id']
        busy = {'error': 'busy', 'reason_code': 'provider_busy', 'details': None}
        result = self._race(job_id, submit_answer=busy)
        self.assertEqual(result['details']['status'], 'cancelled', result)
        row = self.api._vq_get(job_id)
        self.assertEqual((row['state'], row['reason_code']), ('removed', 'cancelled'))
        self.assertTrue(self.step())
        self.assertEqual(self.ledger(third['details']['id']).client_request_id, 'cr-busy-c')
        with self.assertRaises(self.api._comfy_job_store_module.JobNotFoundError):
            self.ledger(job_id)

    def test_a_cancelled_claim_of_a_gone_starter_is_not_put_back(self):
        first = self.submit('cr-gone-a')
        waiting = self.submit('cr-gone-b', seed=2)
        self.end(first['details']['id'])
        job_id = waiting['details']['id']
        claimed = self.api._vq_claim('999999:1')  # a process claimed it, crossed into its submit, then died
        self.assertEqual(claimed['studio_job_id'], job_id)
        self.assertTrue(self.api._vq_begin_submit(job_id, claimed))
        self.assertEqual(self.cancel(job_id)['details']['status'], 'cancelled')
        self.api._vq_recover(ledger_has=lambda crid: False, alive=lambda token: False)
        row = self.api._vq_get(job_id)
        self.assertEqual((row['state'], row['reason_code']), ('removed', 'cancelled'))
        self.assertFalse(self.step())
        self.assertEqual(self.prompts(), 1)
