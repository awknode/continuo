"""A full line must not hide the take already running."""
import asyncio

from unittest import mock

from tests.backend.test_w46_queue_video_line import LineRouteFixture, _entry


class ActiveJobVisibilityTests(LineRouteFixture):
    def test_active_take_visible_with_full_waiting_line(self):
        active = self.submit("active")['details']['id']
        for n in range(200):
            self.api._vq_admit(_entry(n))
        for limit in (1, 200):
            response = asyncio.run(self.api.jobs_list(self.api.JobsListRequest.model_validate(
                {"schema": "studio.jobs-list/1", "owner_scope": "film_owner:scratch", "limit": limit})))
            jobs = response['jobs']
            self.assertEqual(len(jobs), limit)
            self.assertEqual(jobs[0]['job_id'], active)
            self.assertEqual([job['job_id'] for job in jobs[1:]],
                             [_entry(n)['studio_job_id'] for n in range(limit - 1)])
        # The running row can be older than the ledger's bounded recent window.
        with mock.patch.object(self.api, '_video_jobs_for_scope_before_line', return_value=[]):
            jobs = self.api._video_jobs_for_scope(None, 200)
        self.assertIn(active, [job['job_id'] for job in jobs])
