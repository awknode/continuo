"""The poll answer of a waiting take carries the engine line's length beside its place (details.line_total), so the Video
page's take strip can read "Waiting · 2 of 3" from the poll alone, as the Jobs row reads it from the jobs list.

Both numbers are counted over the same takes (the engine's one line, across projects; a take whose cancel is not
settled holds no place and is not counted). The poll's total equals the jobs list's line_total for the same take, the
place is never above it, and a take without a place carries no total. Hermes reads the same answer through
agent_tools.handlers_for(api). Fake engine and temp ledger of test_routes; nothing reaches ComfyUI.
"""
import asyncio
import json

from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_w46_queue_video_line import _entry
from tests.backend.test_w49_jobs_line import OTHER, _Line, _Pending


class _Poll(_Line):
    def poll(self, job, project=None):
        return asyncio.run(self.api.poll(self.api.PollRequest(id=job, expected_project_id=project)))


class TestPollCarriesTheLineTotal(_Poll):
    def test_a_waiting_take_polls_its_place_and_the_lines_length(self):
        mine = self.two_projects()  # one runs; three of another project wait first, then these two
        details = [self.poll(job)['details'] for job in mine]
        self.assertEqual([(d['status'], d['position'], d['line_total']) for d in details], [('waiting', 4, 5), ('waiting', 5, 5)])

    def test_the_poll_total_is_the_jobs_lists_total(self):
        mine = self.two_projects()
        listed = {j['job_id']: j for j in self.answer()['jobs'] if j.get('raw_state') == 'waiting'}
        for job in mine:
            details = self.poll(job)['details']
            self.assertEqual((details['position'], details['line_total']), (listed[job]['position'], listed[job]['line_total']))

    def test_the_total_drops_as_takes_leave_the_line(self):
        mine = self.two_projects()
        asyncio.run(self.api.cancel(self.api.CancelRequest(id=_entry(1)['studio_job_id'], expected_project_id=OTHER)))
        details = self.poll(mine[0])['details']
        self.assertEqual((details['position'], details['line_total']), (3, 4))

    def test_the_submit_receipt_of_a_waiting_take_carries_it_too(self):
        self.submit('cr-a')
        receipt = self.submit('cr-b', seed=2)
        self.assertEqual((receipt['details']['status'], receipt['details']['position'], receipt['details']['line_total']), ('waiting', 1, 1))

    def test_a_take_without_a_place_has_no_total(self):
        first = self.submit('cr-a')['details']
        self.assertNotIn('line_total', self.poll(first['id'])['details'])  # it runs on the engine: no place, no total


class TestAPendingCancelHasNoTotal(_Pending):
    def test_the_take_that_will_be_cancelled_has_no_place_and_no_total_and_is_not_counted(self):
        job, third = self.kept_while_starting()
        polled = asyncio.run(self.api.poll(self.api.PollRequest(id=job, expected_project_id=None)))
        self.assertIs(polled.get('cancel_pending'), True, polled)
        self.assertIsNone(polled['details']['position'])
        self.assertNotIn('line_total', polled['details'])
        behind = asyncio.run(self.api.poll(self.api.PollRequest(id=third, expected_project_id=None)))['details']
        self.assertEqual((behind['position'], behind['line_total']), (1, 1))


class TestHermesPollsTheTotal(_Poll):
    def test_the_poll_tool_answers_the_same_total(self):
        mine = self.two_projects()
        polled = json.loads(asyncio.run(load_tools().handlers_for(self.api)['continuo_video_poll'](
            {'id': mine[1], 'expected_project_id': None})))
        self.assertTrue(polled['ok'], polled)
        self.assertEqual((polled['data']['details']['position'], polled['data']['details']['line_total']), (5, 5))


def test_the_poll_tool_names_the_line_total():
    text = {name: description for name, _method, _path, description in load_tools().ROUTE_TOOLS}['continuo_video_poll']
    assert 'line_total' in text
    assert 'across projects' in text
