"""Lane p7-jobs item 1 (VID-102): a job the artist (or Hermes) cancelled reads ``cancelled``, never ``failed``.

Live on install 107 the project "test" showed "Jobs · 4 failed" in red: four Image jobs the artist had stopped,
quarantined by the coordinator as ``cancel_unknown`` (the provider never confirmed the cancel). That quarantine only
exists because a cancel was asked for (``ImageProducerCoordinator.cancel``), so:

- /jobs/list lists it ``state: "cancelled"`` (``raw_state`` stays ``quarantined``, ``error`` keeps the reason);
- ``counts.failed`` never counts it;
- /jobs/dismiss (Dismiss, Clear) clears it like a failure, the hand and Hermes alike;
- any other quarantine (a cancel that was never asked for) and a plain failure stay ``failed``.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_jobs_list_route import _PROJECT_ID, _Handoff, _OWNED_CONTEXT, _Root, _Stores, StoreListRecentTests

SCOPE = "film_owner:" + _PROJECT_ID


def _tools():
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("p7_jobs_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class CancelledIsNotFailedTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        StoreListRecentTests.setUpClass.__func__(cls)
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.stores = _Stores(self.contract, self.image_store_module, self.job_store_module, self.package, Path(self.tmp.name))
        self.addCleanup(self.stores.images.close)
        self.addCleanup(self.stores.videos.close)
        self.handoff = _Handoff(self.stores.images, {_OWNED_CONTEXT})
        self.la = tempfile.TemporaryDirectory()
        self.addCleanup(self.la.cleanup)
        for patch in (
            mock.patch.object(self.api, "_IMAGE_FILM_ROOT", _Root(self.handoff)),
            mock.patch.object(self.api, "_image_film_root", return_value=_Root(self.handoff)),
            mock.patch.object(self.api, "_comfy_store", return_value=self.stores.videos),
            mock.patch.dict(os.environ, {"LOCALAPPDATA": self.la.name}),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        # The artist's four stopped Krea runs: running at ComfyUI, the cancel never confirmed.
        self.cancelled = [self._quarantined(f"k-{n}", f"krea run {n}", "cancel_unknown") for n in range(4)]
        # A quarantine nobody asked for (the output went missing) and a plain failure stay failures.
        self.lost = self._quarantined("lost", "output went missing", "output_missing")
        failed = self.stores.image("f-1", "out of memory")
        self.stores.images.transition(failed["image_producer_job_id"], "failed", reason="cancel_unknown")
        self.failed = failed["image_producer_job_id"]

    def _quarantined(self, key: str, prompt: str, reason: str) -> str:
        job_id = self.stores.image(key, prompt)["image_producer_job_id"]
        self.stores.images.mark_submitting(job_id)
        self.stores.images.record_submission_attempt(job_id)
        self.stores.images.bind_provider_prompt(job_id, "provider-" + key)
        self.stores.images.transition(job_id, "running")
        self.stores.images.quarantine(job_id, reason)
        return job_id

    def post(self, path: str, body: dict) -> dict:
        app = FastAPI()
        app.include_router(self.api.router)

        async def call() -> httpx.Response:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=body)

        response = asyncio.run(call())
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def listed(self, **extra) -> dict:
        return self.post("/jobs/list", {"schema": "studio.jobs-list/1", "owner_scope": SCOPE, **extra})

    def test_a_cancel_the_provider_never_confirmed_lists_cancelled(self) -> None:
        by_id = {job["job_id"]: job for job in self.listed()["jobs"]}
        for job_id in self.cancelled:
            row = by_id[job_id]
            self.assertEqual(row["state"], "cancelled", row)
            self.assertEqual(row["raw_state"], "quarantined")
            self.assertEqual(row["error"], "cancel_unknown")  # kept as the detail

    def test_other_quarantines_and_failures_stay_failed(self) -> None:
        by_id = {job["job_id"]: job for job in self.listed()["jobs"]}
        self.assertEqual(by_id[self.lost]["state"], "failed")
        self.assertEqual(by_id[self.failed]["state"], "failed")

    def test_counts_never_count_a_cancel_as_a_failure(self) -> None:
        self.assertEqual(self.listed()["counts"], {"running": 0, "waiting": 0, "failed": 2})

    def test_dismiss_clears_a_cancelled_job_by_hand(self) -> None:
        answer = self.post("/jobs/dismiss", {"owner_scope": SCOPE, "job_ids": [self.cancelled[0]]})
        self.assertEqual(answer["ok"], True, answer)
        self.assertNotIn(self.cancelled[0], {job["job_id"] for job in self.listed()["jobs"]})
        marked = {job["job_id"]: job for job in self.listed(include_dismissed=True)["jobs"]}
        self.assertIs(marked[self.cancelled[0]]["dismissed"], True)
        self.assertIs(marked[self.cancelled[1]]["dismissed"], False)

    def test_clear_takes_cancelled_and_failed_jobs(self) -> None:
        answer = self.post("/jobs/dismiss", {"owner_scope": SCOPE, "all_failed": True})
        self.assertEqual(sorted(answer["dismissed"]), sorted(self.cancelled + [self.lost, self.failed]))
        payload = self.listed()
        self.assertEqual(payload["jobs"], [])
        self.assertEqual(payload["counts"], {"running": 0, "waiting": 0, "failed": 0})

    def test_hermes_sees_cancelled_and_dismisses_it(self) -> None:
        tools = _tools().handlers_for(self.api)
        listed = json.loads(asyncio.run(tools["continuo_jobs_list"]({"schema": "studio.jobs-list/1", "owner_scope": SCOPE})))
        states = {job["job_id"]: job["state"] for job in listed["data"]["jobs"]}
        self.assertEqual([states[job_id] for job_id in self.cancelled], ["cancelled"] * 4)
        self.assertEqual(listed["data"]["counts"]["failed"], 2)
        done = json.loads(asyncio.run(tools["continuo_jobs_dismiss"]({"owner_scope": SCOPE, "job_ids": self.cancelled})))
        self.assertEqual(done["data"]["ok"], True, done)
        self.assertEqual(sorted(done["data"]["dismissed"]), sorted(self.cancelled))


if __name__ == "__main__":
    unittest.main()
