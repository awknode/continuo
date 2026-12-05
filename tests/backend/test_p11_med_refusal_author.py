"""Lane p11-med item 4 (HER-049): a refused /submit names its author in Jobs.

A refused submit becomes a failed job row ``refused_<hex>`` (``job_causes_1._job_refusal_note``). It carried no author
note, so ``/jobs/list`` said ``by: "artist"`` for a Hermes refusal too (live 111: ``continuo_video_submit`` with an
unknown provider/target pair). The note now records the caller (``_FILM_CALLER``, set to "hermes" by the agent tool
dispatch in ``agent_tools.py``): a Hermes refusal lists ``by: "hermes"``, a page refusal ``by: "artist"``.
"""
from __future__ import annotations

import asyncio
import contextvars
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


class RefusalAuthorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        for name, path in (("_job_causes_path", root / "job-causes.sqlite3"), ("_job_authors_path", root / "job-authors.sqlite3")):
            patch = mock.patch.object(self.api, name, return_value=path)
            patch.start()
            self.addCleanup(patch.stop)
        events = mock.patch.object(self.api.film_events, "jobs_changed", lambda *a, **k: None)
        events.start()
        self.addCleanup(events.stop)

    def submit(self, caller: str | None, provider: str, target: str, crid: str) -> dict:
        request = self.api.SubmitRequest(schema="studio.generation-request/1", provider_id=provider, target_id=target,
                                         client_request_id=crid, args={"prompt": "a small red wooden fishing boat"})

        def run() -> dict:
            if caller:
                self.api._FILM_CALLER.set(caller)
            return asyncio.run(self.api.submit(request))

        return contextvars.copy_context().run(run)

    def refused_rows(self) -> list[dict]:
        rows = [dict(row) for row in self.api._job_refusals_for_scope(None, 100)]
        self.api._job_authors_apply(rows)
        return rows

    def test_a_hermes_refusal_lists_hermes_and_a_page_refusal_the_artist(self) -> None:
        hermes = self.submit("hermes", "local-minimax-h3", "minimax-h3-t2v", "p11-med-hermes-1")
        self.assertIn("error", hermes)
        rows = self.refused_rows()
        self.assertEqual(len(rows), 1, rows)
        self.assertTrue(rows[0]["job_id"].startswith("refused_"))
        self.assertEqual(rows[0]["by"], "hermes", rows)
        page = self.submit(None, "comfyui-local", "foreign-target", "p11-med-page-1")
        self.assertEqual(page.get("reason_text"), "This provider does not offer that model")
        rows = {row["job_id"]: row for row in self.refused_rows()}
        self.assertEqual(sorted(row["by"] for row in rows.values()), ["artist", "hermes"], rows)

    def test_a_hermes_refusal_of_that_model_is_hermes_in_the_jobs_list(self) -> None:
        result = self.submit("hermes", "comfyui-local", "foreign-target", "p11-med-hermes-2")
        self.assertEqual(result.get("reason_text"), "This provider does not offer that model")
        listed = asyncio.run(self.api.jobs_list(self.api.JobsListRequest(schema="studio.jobs-list/1", owner_scope="film_owner:scratch")))
        refused = [job for job in listed["jobs"] if str(job.get("job_id", "")).startswith("refused_")]
        self.assertEqual([job["by"] for job in refused], ["hermes"], listed)


if __name__ == "__main__":
    unittest.main()
