"""Regression: removed takes obey the same finite replay retention as finished takes."""
from unittest import mock

from tests.backend.test_w46_queue_video_line import LineFixture, _entry


class RemovalRetentionTests(LineFixture):
    def test_removal_prunes_old_ended_rows(self):
        with mock.patch.object(self.api, "VIDEO_LINE_KEEP", 2):
            for n in range(4):
                self.api._vq_admit(_entry(n))
                self.assertTrue(self.api._vq_remove(_entry(n)["studio_job_id"]))
            self.assertIsNone(self.api._vq_get_by_request("cr-line-0"))
            self.assertIsNone(self.api._vq_get_by_request("cr-line-1"))
            self.assertEqual(self.api._vq_get_by_request("cr-line-2")["state"], "removed")
            self.assertEqual(self.api._vq_get_by_request("cr-line-3")["state"], "removed")
