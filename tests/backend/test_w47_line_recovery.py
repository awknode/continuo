"""Stale recovery may not overwrite a newer claim, even by the same owner token."""
from unittest import mock

from tests.backend.test_w46_queue_video_line import LineFixture, _entry


class RecoveryRaceTests(LineFixture):
    def test_recovery_does_not_reset_a_reclaimed_generation(self):
        job = _entry(1)["studio_job_id"]
        self.api._vq_admit(_entry(1))
        with mock.patch.object(self.api.time, "time", return_value=12345.0):
            self.api._vq_claim("dead-owner")

            def ledger_has(_crid):
                self.assertTrue(self.api._vq_release(job))
                self.assertEqual(self.api._vq_claim("dead-owner")["studio_job_id"], job)
                return False

            self.assertEqual(self.api._vq_recover(ledger_has=ledger_has, alive=lambda _owner: False), [])
            self.assertEqual(self.api._vq_get(job)["state"], "starting")

    def test_a_stale_starter_cannot_release_or_finish_a_new_claim(self):
        job = _entry(2)["studio_job_id"]
        self.api._vq_admit(_entry(2))
        old = self.api._vq_claim("owner")
        self.assertTrue(self.api._vq_release(job, old))
        new = self.api._vq_claim("owner")
        self.assertFalse(self.api._vq_release(job, old))
        self.assertFalse(self.api._vq_finish(job, "failed", claim=old))
        self.assertEqual(self.api._vq_get(job)["claim_generation"], new["claim_generation"])
