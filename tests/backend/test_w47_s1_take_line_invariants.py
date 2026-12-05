"""Lane w47-s1: the take line's five invariants, proven (cold re-review r6: H4, H5, H6, M3).

1. A cancel intent is durable until settled (never pruned, deleted or removed while 1 or 3).
2. "Never sent" is only proven: a claim that is not live is fenced in a line-store write transaction; the ledger row of
   a line take is inserted only inside such a transaction that still sees its claim, so a fenced submit sends nothing.
3. One authority for order, fail closed: no decision -> "The take line is busy; try again", never a direct submit.
4. Nothing live blocks the line forever: a hung preparer is fenced; its late writes miss; the take is not lost.
The first three classes are the cold review's probes (cr3) asserting the CORRECT outcome.
Fake engine, real temp ledger and line store; nothing reaches ComfyUI. Clocks are injected; nothing sleeps 300 s.
"""
import asyncio
import json
import sqlite3
import threading
from unittest import mock

from tests.backend.test_w46_queue_video_line import LineFixture, LineRouteFixture, _entry

ALIVE = lambda _token: True  # noqa: E731 - the owner process still runs (hung, not gone)
DEAD = lambda _token: False  # noqa: E731


class _Line(LineRouteFixture):
    def past_deadline(self, claimed_at):
        return lambda: claimed_at + self.api._VQ_STARTING_DEADLINE_SECONDS + 1

    def second_claimed(self, owner=None, prefix='inv'):
        """Take A ran and ended; take B is claimed by ``owner`` and crossed into its submit."""
        a = self.submit(f'{prefix}-a')
        b = self.submit(f'{prefix}-b', seed=2)
        self.end(a['details']['id'])
        claim = self.api._vq_claim(owner or self.api._vq_owner_token())
        self.assertEqual(claim['studio_job_id'], b['details']['id'])
        self.assertTrue(self.api._vq_begin_submit(claim['studio_job_id'], claim))
        return claim['studio_job_id'], claim

    async def held_submit(self, job, claim):
        """The starter's own submit under its reservation (job id and claim), as _vq_step makes it."""
        token = self.api._VQ_RESERVED.set((claim['client_request_id'], job, claim))
        try:
            request = self.api.SubmitRequest.model_validate(json.loads(claim['request_json']))
            return await self.api._v4_submit_route_before_line(request)
        finally:
            self.api._VQ_RESERVED.reset(token)

    def no_ledger_row(self, job):
        with self.assertRaises(self.api._comfy_job_store_module.JobNotFoundError):
            self.ledger(job)


class TestBusyLineIsRefusedNotBypassed(_Line):
    """H6 probe, corrected (invariant 3): a real second connection holds BEGIN IMMEDIATE on the line store."""

    def test_line_lock_refuses_the_direct_submit_and_the_older_take_starts_first(self):
        a = self.submit('new-a')
        b = self.submit('new-b', seed=2)
        self.end(a['details']['id'])
        prompts = self.prompts()
        connection = sqlite3.connect(str(self.api._vq_path()), isolation_level=None)
        connection.execute('BEGIN IMMEDIATE')
        try:
            with mock.patch.object(self.api, '_VQ_BUSY_SECONDS', 0.2):
                d = self.submit('new-d', seed=4)
        finally:
            connection.execute('ROLLBACK')
            connection.close()
        self.assertEqual((d['reason_code'], d['reason_text'], d['details']), ('provider_busy', 'The take line is busy; try again', None), d)
        self.assertTrue(d['retryable'])
        self.assertEqual(self.prompts(), prompts)  # nothing was sent
        self.assertIsNone(self.api._read_client_row('new-d'))
        self.assertIsNone(self.api._vq_get_by_request('new-d'))
        self.assertEqual(self.api._vq_get(b['details']['id'])['state'], 'waiting')
        # After the release: the older take B starts first; the retried D joins the line behind it.
        again = self.submit('new-d', seed=4)
        self.assertEqual(again['details']['status'], 'waiting', again)
        self.assertTrue(self.step())
        self.assertEqual(self.ledger(b['details']['id']).client_request_id, 'new-b')
        self.no_ledger_row(again['details']['id'])

    def test_an_error_before_commit_is_refused_and_an_unreadable_ledger_too(self):
        a = self.submit('err-a')
        self.end(a['details']['id'])
        with mock.patch.object(self.api, '_vq_admit_or_start', side_effect=RuntimeError('boom')):
            d = self.submit('err-d', seed=4)
        self.assertEqual(d['reason_code'], 'provider_busy')
        self.assertIsNone(self.api._read_client_row('err-d'))
        with mock.patch.object(self.api, '_read_client_row', side_effect=sqlite3.OperationalError('locked')):
            e = self.submit('err-e', seed=5)
        self.assertEqual(e['reason_code'], 'provider_busy')
        self.assertIsNone(self.api._vq_get_by_request('err-e'))


    def test_a_busy_line_at_the_ledger_insert_gives_the_take_back_unsent(self):
        a = self.submit('seam-busy-a')
        b = self.submit('seam-busy-b', seed=2)
        self.end(a['details']['id'])
        prompts = self.prompts()
        job = b['details']['id']
        real_insert, real_release = self.api._vq_fenced_insert, self.api._vq_release
        holder = sqlite3.connect(str(self.api._vq_path()), isolation_level=None, check_same_thread=False)
        self.addCleanup(holder.close)

        def busy_insert(crid, insert):
            holder.execute('BEGIN IMMEDIATE')  # another writer holds the line store at the seam
            return real_insert(crid, insert)

        def release_after(*args, **kwargs):
            if holder.in_transaction:
                holder.execute('ROLLBACK')
            return real_release(*args, **kwargs)
        with mock.patch.object(self.api, '_vq_fenced_insert', busy_insert), \
                mock.patch.object(self.api, '_vq_release', release_after), \
                mock.patch.object(self.api, '_VQ_BUSY_SECONDS', 0.2):
            self.assertTrue(self.step())
        self.assertEqual(self.prompts(), prompts)  # nothing sent
        self.no_ledger_row(job)
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['position']), ('waiting', 1))  # given back at its place, not failed
        self.assertTrue(self.step())
        self.assertEqual(self.ledger(job).client_request_id, 'seam-busy-b')


class TestPendingCancelSurvivesPruning(_Line):
    """H5 probe, corrected (invariant 1): VIDEO_LINE_KEEP patched small; the unsettled cancel survives and is settled."""

    def test_pending_cancel_is_never_pruned_and_is_settled_after_restart(self):
        job, claim = self.second_claimed('999999:1', 'prune')
        result = asyncio.run(self.held_submit(job, claim))  # the ledger row is written ...
        self.assertEqual(result['details']['id'], job)
        self.assertTrue(self.api._vq_cancel_intent(job))  # ... a cancel comes while the take is still starting ...
        self.assertTrue(self.api._vq_finish(job, 'started', claim=claim))  # ... it is marked started; settle not yet run
        self.assertEqual(self.api._vq_get(job)['cancel_requested'], 1)
        with mock.patch.object(self.api, 'VIDEO_LINE_KEEP', 1):
            for n in (8881, 8882, 8883):  # newer ended rows, more than the bound
                self.api._vq_admit(_entry(n))
                self.assertTrue(self.api._vq_remove(_entry(n)['studio_job_id']))
            self.assertEqual(self.api._vq_get(job)['cancel_requested'], 1)  # survives every prune
            ended = self.api._vq_read("SELECT seq FROM video_line WHERE state IN ('started','failed','removed')"
                                      " AND cancel_requested NOT IN (1, 3)", ())
            self.assertLessEqual(len(ended), 1)  # the bound still holds for settled rows
            self.api._vq_recover(alive=DEAD)  # the restart: recovery settles it
        self.assertEqual(self.ledger(job).state, 'cancelled')
        self.assertEqual(self.api._vq_get(job)['cancel_requested'], 2)


class TestLiveSlowSubmitIsFenced(_Line):
    """H4 probe, corrected (invariant 2): a live starter past the deadline is fenced, not declared never sent."""

    def test_live_slow_submit_after_hung_recovery_sends_nothing_and_the_cancel_holds(self):
        job, claim = self.second_claimed(prefix='slow')
        self.assertTrue(self.api._vq_cancel_intent(job))
        prompts = self.prompts()
        self.api._vq_recover(alive=ALIVE, now=self.past_deadline(claim['claimed_at']))
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['cancel_requested'], row['claim_generation']), ('removed', 2, None))
        result = asyncio.run(self.held_submit(job, claim))  # the hung submit goes on
        self.assertTrue(result.get('fenced'), result)
        self.no_ledger_row(job)
        self.assertEqual(self.prompts(), prompts)  # provider never called
        self.api._vq_recover(alive=ALIVE)
        self.no_ledger_row(job)

    def test_a_live_slow_submit_without_cancel_is_fenced_and_the_take_starts_exactly_once(self):
        job, claim = self.second_claimed(prefix='slow2')
        prompts = self.prompts()
        self.api._vq_recover(alive=ALIVE, now=self.past_deadline(claim['claimed_at']))
        self.assertEqual(self.api._vq_get(job)['state'], 'waiting')
        self.assertTrue(asyncio.run(self.held_submit(job, claim)).get('fenced'))
        self.assertFalse(self.api._vq_finish(job, 'failed', claim=claim))  # the fenced claim writes nothing
        self.assertTrue(self.step())  # the next claimant starts it
        self.assertEqual(self.ledger(job).client_request_id, 'slow2-b')
        self.assertEqual(self.prompts(), prompts + 1)

    def test_a_submit_that_reached_the_ledger_before_the_fence_is_started_and_its_cancel_settled(self):
        job, claim = self.second_claimed(prefix='late')
        asyncio.run(self.held_submit(job, claim))  # ledger row written while the claim held
        self.assertEqual(self.api._vq_get(job)['submit_started'], 2)
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.api._vq_recover(alive=ALIVE, now=self.past_deadline(claim['claimed_at']))
        self.assertEqual(self.ledger(job).state, 'cancelled')
        self.assertEqual((self.api._vq_get(job)['state'], self.api._vq_get(job)['cancel_requested']), ('started', 2))


class TestColdProbe2Corrected(_Line):
    """cr2 probes, corrected: recovery of a cancelled take that reached the ledger
    cancels it there and settles the intent (state started, cancel 2) instead of leaving it running."""

    def test_cancel_after_ledger_write_is_cancelled_by_recovery(self):
        job, claim = self.second_claimed('999999:1', 'cr')
        asyncio.run(self.held_submit(job, claim))  # the ledger row is written, then the cancel comes, then the crash
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.api._vq_recover(alive=DEAD)
        self.assertEqual((self.api._vq_get(job)['state'], self.api._vq_get(job)['cancel_requested']), ('started', 2))
        self.assertEqual(self.ledger(job).state, 'cancelled')


    def test_a_cancel_before_the_ledger_row_is_settled_as_never_sent(self):
        job, claim = self.second_claimed('999999:1', 'cr0')
        prompts = self.prompts()
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.assertTrue(asyncio.run(self.held_submit(job, claim)).get('fenced'))
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['cancel_requested']), ('removed', 2))
        self.no_ledger_row(job)
        self.assertEqual(self.prompts(), prompts)


class TestRecoveryCancelProbeCorrected(LineFixture):
    def test_crash_after_ledger_insert_settles_the_cancel(self):
        row, _ = self.api._vq_admit(_entry(1))
        job = row['studio_job_id']
        claim = self.api._vq_claim('999999:1')
        self.assertTrue(self.api._vq_begin_submit(job, claim))
        self.assertTrue(self.api._vq_cancel_intent(job))
        answer = {'details': {'id': job, 'status': 'cancelled'}, 'reason_code': 'cancelled'}
        with mock.patch.object(self.api, '_cancel_route_before_line', mock.AsyncMock(return_value=answer)) as cancel, \
                mock.patch.object(self.api, '_read_ledger_row', side_effect=RuntimeError('no row read')):
            self.assertEqual(self.api._vq_recover(ledger_has=lambda _crid: True, alive=DEAD), [job])
            cancel.assert_awaited_once()
            row = self.api._vq_get(job)
            self.assertEqual((row['state'], row['cancel_requested']), ('started', 2))


class TestTwoPreLedgerCallersRace(_Line):
    """Two pre-ledger callers of the same claim race (the original starter and a stale twin after a fence): the fenced
    one sends nothing; the provider is called once."""

    def test_two_callers_of_one_claim_send_once(self):
        job, claim = self.second_claimed(prefix='race')
        prompts = self.prompts()
        arrived, other = [], threading.Event()
        results = []
        real = self.api._vq_fenced_insert

        def lined_up(crid, insert):
            arrived.append(crid)
            if len(arrived) == 1:
                other.wait(5)  # the first caller holds at the before-ledger seam while the second comes in
            else:
                other.set()
            return real(crid, insert)

        def run():
            try:
                results.append(asyncio.run(self.held_submit(job, claim)))
            finally:
                other.set()
        with mock.patch.object(self.api, '_vq_fenced_insert', lined_up):
            threads = [threading.Thread(target=run) for _ in range(2)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(60)
        # Whichever guard stops the second caller (the fence, or the destination lock before it), the provider is
        # called once and exactly one answer is the take's receipt.
        self.assertEqual(self.prompts(), prompts + 1, results)
        self.assertEqual(self.ledger(job).client_request_id, 'race-b')
        self.assertEqual(len(results), 2, results)
        self.assertEqual([r['details']['id'] for r in results if r.get('details')], [job], results)

    def test_two_callers_at_the_ledger_insert_seam_insert_once(self):
        """The seam itself: both callers hold the same claim and enter _vq_fenced_insert together; the first inserts
        (and marks the take ledgered), the second is fenced and inserts nothing."""
        job, claim = self.second_claimed(prefix='seam')
        inserted, inside, release, outcomes = [], threading.Event(), threading.Event(), []

        def insert():
            inserted.append(1)
            inside.set()
            release.wait(30)  # the first caller holds the line's write transaction while the second arrives
            return 'row'

        def caller():
            token = self.api._VQ_RESERVED.set((claim['client_request_id'], job, claim))
            try:
                outcomes.append(self.api._vq_fenced_insert(claim['client_request_id'], insert))
            except self.api._VQFenced:
                outcomes.append('fenced')
            finally:
                self.api._VQ_RESERVED.reset(token)
        first = threading.Thread(target=caller)
        first.start()
        self.assertTrue(inside.wait(30))
        second = threading.Thread(target=caller)
        second.start()
        second.join(0.5)
        self.assertTrue(second.is_alive())  # it waits for the first caller's transaction
        release.set()
        first.join(30)
        second.join(30)
        self.assertEqual((len(inserted), sorted(outcomes)), (1, ['fenced', 'row']))
        self.assertEqual(self.api._vq_get(job)['submit_started'], 2)

    def test_a_fence_between_the_two_callers_sends_nothing_more(self):
        job, claim = self.second_claimed(prefix='race2')
        prompts = self.prompts()
        self.api._vq_recover(alive=ALIVE, now=self.past_deadline(claim['claimed_at']))
        results = [asyncio.run(self.held_submit(job, claim)) for _ in range(2)]
        self.assertTrue(all(r.get('fenced') for r in results), results)
        self.assertEqual(self.prompts(), prompts)


class TestHungPreparer(_Line):
    """Invariant 4: a live preparer that hangs is fenced after the deadline; the next claimant prepares and starts the
    take; the fenced preparer's late writes are discarded; the take is not lost."""

    def test_hung_preparer_is_fenced_and_its_late_writes_are_discarded(self):
        a = self.submit('prep-a')
        entered, release = threading.Event(), threading.Event()
        real = self.api._vq_validated
        answers = []

        def hung(request, **kw):
            if request.client_request_id == 'prep-b' and kw.get('identity', True) and not entered.is_set():
                entered.set()
                release.wait(60)
                return None, {'error': 'late refusal', 'reason_code': 'invalid_request'}  # its late write
            return real(request, **kw)
        with mock.patch.object(self.api, '_vq_validated', hung):
            sender = threading.Thread(target=lambda: answers.append(self.submit('prep-b', seed=2)))
            sender.start()
            self.assertTrue(entered.wait(60))
            row = self.api._vq_get_by_request('prep-b')
            self.assertEqual((row['state'], row['owner'] is not None), ('waiting', True))
            self.end(a['details']['id'])
            self.assertTrue(self.step())  # within the deadline: the live preparer blocks the line (strict order)
            self.no_ledger_row(row['studio_job_id'])
            self.api._vq_recover(alive=ALIVE, now=self.past_deadline(row['claimed_at']))
            fenced = self.api._vq_get(row['studio_job_id'])
            self.assertEqual((fenced['owner'], fenced['prepared'], fenced['state']), (None, 0, 'waiting'))
            release.set()
            sender.join(60)
        self.assertEqual(self.api._vq_get(row['studio_job_id'])['state'], 'waiting')  # the late refusal missed
        self.assertEqual(answers[0]['details']['id'], row['studio_job_id'], answers)  # acknowledged, not lost
        self.assertTrue(self.step())  # the claimant prepares it again and starts it
        self.assertEqual(self.ledger(row['studio_job_id']).client_request_id, 'prep-b')
        self.assertEqual(self.api._vq_get(row['studio_job_id'])['state'], 'started')

    def test_a_dead_preparers_take_is_kept_not_deleted(self):
        a = self.submit('dprep-a')
        row, _ = self.api._vq_admit(_entry(7))
        self.api._vq_write("UPDATE video_line SET owner = '999999:1', claimed_at = 1.0, claim_generation = 'g' WHERE seq = ?",
                           (row['seq'],))
        self.api._vq_recover(alive=DEAD)
        kept = self.api._vq_get(row['studio_job_id'])
        self.assertEqual((kept['state'], kept['owner'], kept['prepared']), ('waiting', None, 0))
        self.end(a['details']['id'])
