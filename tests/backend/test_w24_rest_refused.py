"""Lane w24-rest (maintainer acceptance): a request refused before sending is not a job that failed.

History listed refused submits as "Generate" rows and the Jobs bar counted them as failed. A refused /submit
(job_causes_1._job_refusal_note, job_id refused_<hex>) lists with state "refused" (raw_state refused, its named
reason_code and text), never "failed", and the bar's counts never count it; Dismiss / Clear still clear it.
Reference: Resolve / Premiere render queues list only jobs that were queued; a refused add is a message.
"""
from __future__ import annotations

import asyncio
import contextvars
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


class RefusedIsNotFailedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for name, path in (("_job_causes_path", root / "job-causes.sqlite3"), ("_job_authors_path", root / "job-authors.sqlite3"),
                           ("_jobs_dismissed_path", root / "jobs-dismissed.json")):
            patch = mock.patch.object(self.api, name, return_value=path)
            patch.start()
            self.addCleanup(patch.stop)
        events = mock.patch.object(self.api.film_events, "jobs_changed", lambda *a, **k: None)
        events.start()
        self.addCleanup(events.stop)

    def submit(self, crid: str) -> dict:
        request = self.api.SubmitRequest(schema="studio.generation-request/1", provider_id="comfyui-local", target_id="foreign-target",
                                         client_request_id=crid, args={"prompt": "The old ferry leaves the pier"})
        return contextvars.copy_context().run(lambda: asyncio.run(self.api.submit(request)))

    def listed(self) -> dict:
        return asyncio.run(self.api.jobs_list(self.api.JobsListRequest(schema="studio.jobs-list/1", owner_scope="film_owner:scratch")))

    def test_a_refused_submit_lists_refused_with_its_reason_and_is_not_counted_failed(self) -> None:
        answer = self.submit("w24-rest-refused-1")
        self.assertEqual(answer.get("reason_code"), "unknown_target", answer)
        listed = self.listed()
        refused = [job for job in listed["jobs"] if str(job.get("job_id", "")).startswith("refused_")]
        self.assertEqual([(job["state"], job["raw_state"], job["reason_code"], job["error"]) for job in refused],
                         [("refused", "refused", "unknown_target", "This provider does not offer that model")], listed)
        self.assertEqual(listed["counts"]["failed"], 0, listed["counts"])

    def test_a_refused_row_is_dismissed_like_a_failure(self) -> None:
        self.submit("w24-rest-refused-2")
        job_id = next(job["job_id"] for job in self.listed()["jobs"] if job["job_id"].startswith("refused_"))
        out = asyncio.run(self.api.jobs_dismiss(self.api.JobsDismissRequest(owner_scope="film_owner:scratch", job_ids=[job_id])))
        self.assertTrue(out.get("ok"), out)
        self.assertFalse([job for job in self.listed()["jobs"] if job["job_id"] == job_id])


if __name__ == "__main__":
    unittest.main()
