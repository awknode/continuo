"""Lane w47-r1 item 3 (cr48 take line): a hung starter does not hold the line for ever.

A take left 'starting' by an owner that still runs but has not progressed for longer than the submit deadline (the
existing bound on an unanswered submit, V4_LOST_SUBMIT_LIMIT_SECONDS) is treated by recovery as the take of a dead
owner: back at its place when it never reached the ledger, started when it did. Within the deadline a live owner keeps
its take. The clock is injected; nothing sleeps and nothing reaches ComfyUI.
"""
from tests.backend.test_w46_queue_video_line import LineFixture, _entry

ALIVE = lambda _token: True  # noqa: E731 - the owner process still runs (hung, not gone)


class HungStarterTests(LineFixture):
    def claim_hung(self, n):
        self.api._vq_admit(_entry(n))
        claim = self.api._vq_claim('777777:1')
        self.assertEqual(claim['studio_job_id'], _entry(n)['studio_job_id'])
        return claim

    def test_the_deadline_is_the_existing_submit_bound(self):
        self.assertEqual(self.api._VQ_STARTING_DEADLINE_SECONDS, self.api.V4_LOST_SUBMIT_LIMIT_SECONDS)

    def test_a_live_owner_within_the_deadline_keeps_its_take(self):
        claim = self.claim_hung(1)
        limit = self.api.V4_LOST_SUBMIT_LIMIT_SECONDS
        moved = self.api._vq_recover(ledger_has=lambda _crid: False, alive=ALIVE,
                                     now=lambda: claim['claimed_at'] + limit - 1)
        self.assertEqual(moved, [])
        self.assertEqual(self.api._vq_get(claim['studio_job_id'])['state'], 'starting')

    def test_a_hung_owner_past_the_deadline_loses_a_take_that_never_reached_the_ledger(self):
        claim = self.claim_hung(1)
        self.api._vq_admit(_entry(2))
        limit = self.api.V4_LOST_SUBMIT_LIMIT_SECONDS
        moved = self.api._vq_recover(ledger_has=lambda _crid: False, alive=ALIVE,
                                     now=lambda: claim['claimed_at'] + limit + 1)
        self.assertEqual(moved, [claim['studio_job_id']])
        row = self.api._vq_get(claim['studio_job_id'])
        self.assertEqual((row['state'], row['position'], row['owner']), ('waiting', 1, None))
        # The hung starter, should it wake up, can no longer finish or release what it lost.
        self.assertFalse(self.api._vq_finish(claim['studio_job_id'], 'failed', claim=claim))
        self.assertFalse(self.api._vq_begin_submit(claim['studio_job_id'], claim))
        self.assertEqual(self.api._vq_claim('666666:1')['studio_job_id'], claim['studio_job_id'])

    def test_a_hung_owner_past_the_deadline_whose_take_reached_the_ledger_is_started(self):
        claim = self.claim_hung(3)
        limit = self.api.V4_LOST_SUBMIT_LIMIT_SECONDS
        moved = self.api._vq_recover(ledger_has=lambda crid: crid == 'cr-line-3', alive=ALIVE,
                                     now=lambda: claim['claimed_at'] + limit + 1)
        self.assertEqual(moved, [claim['studio_job_id']])
        self.assertEqual(self.api._vq_get(claim['studio_job_id'])['state'], 'started')
