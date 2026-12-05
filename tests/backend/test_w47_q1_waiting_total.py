"""Lane w47-q1 item 3 (w47 review L3): a Jobs list cut by its limit still says how many takes wait in total.

One number in the answer (waiting_total: the scope's local takes still in the line, whatever the limit shows), read by
Hermes from continuo_jobs_list and by the page from the same answer. Fake engine; nothing reaches ComfyUI.
"""
import asyncio

from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_w46_queue_video_line import LineRouteFixture


class TestWaitingTotal(LineRouteFixture):
    def answer(self, scope='film_owner:scratch', limit=40):
        return asyncio.run(self.api.jobs_list(self.api.JobsListRequest.model_validate(
            {'schema': 'studio.jobs-list/1', 'owner_scope': scope, 'limit': limit})))

    def test_a_cut_list_still_states_the_waiting_total(self):
        a = self.submit('cr-a')
        for n, crid in enumerate(('cr-b', 'cr-c', 'cr-d'), 2):
            self.submit(crid, seed=n)
        cut = self.answer(limit=2)
        shown = [j for j in cut['jobs'] if j.get('raw_state') == 'waiting']
        self.assertEqual(len(shown), 1)  # the active take and the first waiting one fit
        self.assertEqual(cut['jobs'][0]['job_id'], a['details']['id'])
        self.assertEqual(cut['waiting_total'], 3)
        self.assertEqual([j['waiting_total'] for j in shown], [3])  # the page reads it from the waiting row too
        self.assertEqual(self.answer()['waiting_total'], 3)  # the same number when nothing is cut

    def test_the_total_counts_only_this_scope_and_drops_as_takes_leave(self):
        self.submit('cr-a')
        b = self.submit('cr-b', seed=2)
        self.submit('cr-c', seed=3)
        self.assertEqual(self.answer(scope='film_owner:prj_' + 'c' * 32)['waiting_total'], 0)
        asyncio.run(self.api.cancel(self.api.CancelRequest(id=b['details']['id'], expected_project_id=None)))
        self.assertEqual(self.answer(limit=1)['waiting_total'], 1)

    def test_no_line_means_zero(self):
        self.assertEqual(self.answer()['waiting_total'], 0)


def test_the_jobs_tool_names_the_total():
    texts = {name: description for name, _method, _path, description in load_tools().ROUTE_TOOLS}
    assert 'waiting_total' in texts['continuo_jobs_list']
