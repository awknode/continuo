"""A waiting take's place and the line it stands in (VID-210), counted over the same takes.

position is the take's place on the engine's line, over every project (1 = starts next); line_total is how many takes
that line holds, so a row reads "Waiting · 3 of 12" and the place is never above the total. waiting_total keeps its
own meaning: this scope's waiting takes. Hermes reads the same rows through agent_tools.handlers_for(api). Fake engine
and temp ledger of test_routes; nothing reaches ComfyUI.
"""
import asyncio
import json
import subprocess

from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_w46_queue_video_line import LineRouteFixture, _entry

OTHER = 'prj_' + 'c' * 32


class _Line(LineRouteFixture):
    def answer(self, scope='film_owner:scratch', limit=40):
        return asyncio.run(self.api.jobs_list(self.api.JobsListRequest.model_validate(
            {'schema': 'studio.jobs-list/1', 'owner_scope': scope, 'limit': limit})))

    def two_projects(self):
        """One take runs; three of another project wait first, then two of this scope."""
        self.submit('cr-a')
        for n in (1, 2, 3):
            self.api._vq_admit(_entry(n, project_id=OTHER))
        return [self.submit(crid, seed=n)['details']['id'] for n, crid in ((2, 'cr-b'), (3, 'cr-c'))]


class TestLineTotal(_Line):
    def test_place_and_total_count_the_same_line_across_projects(self):
        mine = self.two_projects()
        waiting = [j for j in self.answer()['jobs'] if j.get('raw_state') == 'waiting']
        self.assertEqual([j['job_id'] for j in waiting], mine)
        self.assertEqual([(j['position'], j['line_total']) for j in waiting], [(4, 5), (5, 5)])
        self.assertTrue(all(j['position'] <= j['line_total'] for j in waiting))
        self.assertEqual([j['waiting_total'] for j in waiting], [2, 2])  # this scope's count, as before
        other = [j for j in self.answer(scope='film_owner:' + OTHER)['jobs'] if j.get('raw_state') == 'waiting']
        self.assertEqual([(j['position'], j['line_total']) for j in other], [(1, 5), (2, 5), (3, 5)])

    def test_the_total_drops_as_takes_leave_the_line(self):
        mine = self.two_projects()
        asyncio.run(self.api.cancel(self.api.CancelRequest(id=_entry(1)['studio_job_id'], expected_project_id=OTHER)))
        waiting = [j for j in self.answer()['jobs'] if j.get('raw_state') == 'waiting']
        self.assertEqual([(j['job_id'], j['position'], j['line_total']) for j in waiting], [(mine[0], 3, 4), (mine[1], 4, 4)])

    def test_a_cut_list_keeps_the_total(self):
        self.two_projects()
        shown = [j for j in self.answer(limit=2)['jobs'] if j.get('raw_state') == 'waiting']
        self.assertEqual([(j['position'], j['line_total']) for j in shown], [(4, 5)])


class TestHermesReadsTheTotal(_Line):
    def test_the_jobs_tool_rows_carry_the_line_total(self):
        handlers = load_tools().handlers_for(self.api)
        mine = self.two_projects()
        answer = json.loads(asyncio.run(handlers['continuo_jobs_list'](
            {'schema': 'studio.jobs-list/1', 'owner_scope': 'film_owner:scratch'})))
        self.assertTrue(answer['ok'], answer)
        waiting = {j['job_id']: j for j in answer['data']['jobs'] if j.get('raw_state') == 'waiting'}
        self.assertEqual([(waiting[i]['position'], waiting[i]['line_total'], waiting[i]['waiting_total']) for i in mine],
                         [(4, 5, 2), (5, 5, 2)])


def test_the_jobs_tool_names_both_counts():
    text = {name: description for name, _method, _path, description in load_tools().ROUTE_TOOLS}['continuo_jobs_list']
    assert 'line_total' in text and 'waiting_total' in text
    assert 'across projects' in text  # the line's length
    assert 'this scope' in text  # the scope's own count


def test_the_jobs_row_reads_waiting_place_of_total():
    result = subprocess.run(['node', 'checks/jobs-waiting-line.cjs'], capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr


# --- VID-211: a take whose cancel is not settled reads "will be cancelled", never waiting -------------------------------
from tests.backend.test_w47_r1_cancel_durable import _Crash  # noqa: E402


class _Pending(_Crash):
    def kept_while_starting(self):
        """Take 1 ended; take 2 is being sent by this live process when its cancel comes (kept, 1); take 3 waits."""
        first = self.submit('cr-p1')
        self.submit('cr-p2', seed=2)
        self.end(first['details']['id'])
        claim = self.api._vq_claim(self.api._vq_owner_token())
        job = claim['studio_job_id']
        self.api._vq_claims_here().add(job)
        self.addCleanup(self.api._vq_claims_here().discard, job)
        self.assertTrue(self.api._vq_begin_submit(job, claim))
        self.assertTrue(self.api._vq_cancel_intent(job))
        third = self.submit('cr-p3', seed=3)['details']['id']
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['cancel_requested']), ('starting', 1))
        return job, third

    def kept_after_start(self):
        """The take reached the ledger and its line row is started; the engine cancel is still pending (1)."""
        job, claim = self.claimed_second()
        self.submit_inflight(job, claim)
        self.assertTrue(self.api._vq_cancel_intent(job))
        self.assertTrue(self.api._vq_finish(job, 'started', claim=claim))
        row = self.api._vq_get(job)
        self.assertEqual((row['state'], row['cancel_requested']), ('started', 1))
        return job

    def listed(self, scope='film_owner:scratch'):
        answer = asyncio.run(self.api.jobs_list(self.api.JobsListRequest.model_validate(
            {'schema': 'studio.jobs-list/1', 'owner_scope': scope, 'limit': 40})))
        return answer, {j['job_id']: j for j in answer['jobs'] if j.get('module') == 'shoot'}

    def poll(self, job):
        return asyncio.run(self.api.poll(self.api.PollRequest(id=job, expected_project_id=None)))


class TestWillBeCancelled(_Pending):
    def test_a_take_being_started_with_a_kept_cancel_is_listed_will_be_cancelled_without_a_place(self):
        job, third = self.kept_while_starting()
        answer, rows = self.listed()
        row = rows[job]
        self.assertIs(row.get('cancel_pending'), True, row)
        self.assertEqual(row.get('reason_text'), self.api._VQ_CANCEL_PENDING_TEXT)
        self.assertIsNone(row.get('position'))
        self.assertNotIn('line_total', row)
        # it is not counted in the other takes' place or totals
        self.assertEqual((rows[third]['position'], rows[third]['line_total'], rows[third]['waiting_total']), (1, 1, 1))
        self.assertEqual(answer['waiting_total'], 1)
        self.assertEqual(answer['counts']['waiting'], 1)  # only the take behind it waits
        self.assertNotIn('cancel_pending', rows[third])

    def test_the_poll_of_that_take_says_will_be_cancelled_like_the_cancel_answer(self):
        job, third = self.kept_while_starting()
        polled = self.poll(job)
        self.assertIs(polled.get('cancel_pending'), True, polled)
        self.assertEqual(polled.get('reason_text'), self.api._VQ_CANCEL_PENDING_TEXT)
        self.assertIsNone(polled['details']['position'])
        self.assertEqual(polled['details']['id'], job)
        self.assertEqual(self.poll(third)['details']['position'], 1)  # the take behind it is next

    def test_a_started_take_whose_engine_cancel_is_pending_is_listed_and_polled_will_be_cancelled(self):
        job = self.kept_after_start()
        _answer, rows = self.listed()
        self.assertIn(rows[job]['state'], ('queued', 'running'))
        self.assertIs(rows[job].get('cancel_pending'), True, rows[job])
        self.assertEqual(rows[job].get('reason_text'), self.api._VQ_CANCEL_PENDING_TEXT)
        polled = self.poll(job)
        self.assertIs(polled.get('cancel_pending'), True, polled)
        self.assertEqual(polled.get('reason_text'), self.api._VQ_CANCEL_PENDING_TEXT)

    def test_the_mark_goes_once_the_cancel_is_settled(self):
        job = self.kept_after_start()
        self.assertFalse(self.step())  # the starter settles it on the ledger
        self.assert_cancelled_and_settled(job)
        _answer, rows = self.listed()
        self.assertEqual(rows[job]['state'], 'cancelled')
        self.assertNotIn('cancel_pending', rows[job])
        self.assertNotIn('cancel_pending', self.poll(job))

    def test_takes_without_a_cancel_carry_no_mark(self):
        a = self.submit('cr-q1')['details']['id']
        b = self.submit('cr-q2', seed=2)['details']['id']
        _answer, rows = self.listed()
        self.assertFalse(any('cancel_pending' in rows[i] for i in (a, b)))
        self.assertNotIn('cancel_pending', self.poll(a))
        self.assertNotIn('cancel_pending', self.poll(b))


class TestHermesReadsWillBeCancelled(_Pending):
    def call(self, name, args):
        return json.loads(asyncio.run(load_tools().handlers_for(self.api)[name](args)))

    def test_jobs_list_and_poll_tools_carry_the_mark_and_the_sentence(self):
        job, _third = self.kept_while_starting()
        listed = self.call('continuo_jobs_list', {'schema': 'studio.jobs-list/1', 'owner_scope': 'film_owner:scratch'})
        self.assertTrue(listed['ok'], listed)
        row = next(j for j in listed['data']['jobs'] if j['job_id'] == job)
        self.assertEqual((row.get('cancel_pending'), row.get('reason_text')), (True, self.api._VQ_CANCEL_PENDING_TEXT))
        polled = self.call('continuo_video_poll', {'id': job, 'expected_project_id': None})
        self.assertTrue(polled['ok'], polled)
        self.assertEqual((polled['data'].get('cancel_pending'), polled['data'].get('reason_text')),
                         (True, self.api._VQ_CANCEL_PENDING_TEXT))


def test_the_poll_and_jobs_tools_say_a_pending_cancel_is_not_waiting():
    texts = {name: description for name, _method, _path, description in load_tools().ROUTE_TOOLS}
    for name in ('continuo_video_poll', 'continuo_jobs_list'):
        assert 'cancel_pending' in texts[name], name
        assert 'will be cancelled' in texts[name], name
        assert 'not waiting' in texts[name], name
