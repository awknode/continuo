"""Lane p5c-frm item 1 (FRM-015/016, frame charter decision 3, as amended): a failed job stays until the
artist dismisses it; Hermes has the same verb.

- POST /jobs/dismiss {owner_scope, job_ids | all_failed} stores the ids per owner scope (small JSON, atomic, bounded).
- /jobs/list leaves a dismissed row out (include_dismissed: true lists it marked ``dismissed: true``); its
  ``counts`` never count it again.
- A running or waiting job cannot be dismissed: reason ``job_running``, for the hand and for Hermes alike.
- continuo_jobs_dismiss is the agent tool on the same route.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import tempfile
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import repository_root
import unittest

from tests.backend.test_jobs_list_route import _PROJECT_ID, _Handoff, _OWNED_CONTEXT, _Root, _Stores, StoreListRecentTests
from tests.backend.helpers import load_repository_plugin_api

SCOPE = "film_owner:" + _PROJECT_ID


def _tools():
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("p5c_frm_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class JobsDismissTests(unittest.TestCase):
    # The real ledgers of test_jobs_list_route (not its tests: only its fixture).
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
        patches = [
            mock.patch.object(self.api, "_IMAGE_FILM_ROOT", _Root(self.handoff)),
            mock.patch.object(self.api, "_image_film_root", return_value=_Root(self.handoff)),
            mock.patch.object(self.api, "_comfy_store", return_value=self.stores.videos),
            mock.patch.dict(os.environ, {"LOCALAPPDATA": self.la.name}),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        self.failed = []
        for key in ("f-1", "f-2", "f-3"):
            job = self.stores.image(key, "failed " + key)
            self.stores.images.transition(job["image_producer_job_id"], "failed", reason="comfy-out-of-vram")
            self.failed.append(job["image_producer_job_id"])
        self.waiting = self.stores.image("q-1", "still waiting")["image_producer_job_id"]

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

    def hermes(self, name: str, args: dict) -> dict:
        return json.loads(asyncio.run(_tools().handlers_for(self.api)[name](args)))

    def test_list_counts_failed_before_any_dismiss(self) -> None:
        payload = self.listed()
        self.assertEqual(payload["counts"], {"running": 0, "waiting": 1, "failed": 3})
        self.assertTrue(all(job.get("dismissed") is False for job in payload["jobs"]))

    def test_dismiss_one_failed_job_by_hand(self) -> None:
        answer = self.post("/jobs/dismiss", {"owner_scope": SCOPE, "job_ids": [self.failed[0]]})
        self.assertEqual(answer["ok"], True)
        self.assertEqual(answer["dismissed"], [self.failed[0]])
        payload = self.listed()
        # The page's list (no flag) no longer has the row; asked for, it is there and marked.
        self.assertNotIn(self.failed[0], {job["job_id"] for job in payload["jobs"]})
        by_id = {job["job_id"]: job for job in self.listed(include_dismissed=True)["jobs"]}
        self.assertIs(by_id[self.failed[0]]["dismissed"], True)
        self.assertIs(by_id[self.failed[1]]["dismissed"], False)
        self.assertEqual(payload["counts"]["failed"], 2)
        # Stored per owner scope as a small JSON under the state root (survives a backend restart).
        stored = list(Path(self.la.name).rglob("jobs-dismissed*.json"))
        self.assertEqual(len(stored), 1, stored)
        self.assertIn(self.failed[0], json.loads(stored[0].read_text(encoding="utf-8"))["job_ids"])

    def test_clear_failed_dismisses_every_failure_and_keeps_the_waiting_job(self) -> None:
        answer = self.post("/jobs/dismiss", {"owner_scope": SCOPE, "all_failed": True})
        self.assertEqual(answer["ok"], True)
        self.assertEqual(sorted(answer["dismissed"]), sorted(self.failed))
        payload = self.listed()
        self.assertEqual(payload["counts"], {"running": 0, "waiting": 1, "failed": 0})
        self.assertFalse([job for job in payload["jobs"] if job["state"] == "failed"])
        waiting = next(job for job in payload["jobs"] if job["job_id"] == self.waiting)
        self.assertIs(waiting["dismissed"], False)

    def test_a_waiting_or_running_job_is_refused_job_running(self) -> None:
        answer = self.post("/jobs/dismiss", {"owner_scope": SCOPE, "job_ids": [self.waiting]})
        self.assertEqual(answer["ok"], False)
        self.assertEqual(answer["reason_code"], "job_running")
        self.assertEqual(self.listed()["counts"]["waiting"], 1)

    def test_an_unknown_job_is_refused_job_not_found(self) -> None:
        answer = self.post("/jobs/dismiss", {"owner_scope": SCOPE, "job_ids": ["imgjob_" + "0" * 32]})
        self.assertEqual(answer["ok"], False)
        self.assertEqual(answer["reason_code"], "job_not_found")

    def test_neither_ids_nor_all_failed_is_invalid(self) -> None:
        answer = self.post("/jobs/dismiss", {"owner_scope": SCOPE})
        self.assertEqual(answer["ok"], False)
        self.assertEqual(answer["reason_code"], "invalid_request")

    def test_hermes_has_the_same_verb_and_the_same_refusal(self) -> None:
        refused = self.hermes("continuo_jobs_dismiss", {"owner_scope": SCOPE, "job_ids": [self.waiting]})
        self.assertEqual(refused["data"]["reason_code"], "job_running")
        done = self.hermes("continuo_jobs_dismiss", {"owner_scope": SCOPE, "job_ids": [self.failed[2]]})
        self.assertEqual(done["data"]["ok"], True)
        listed = self.hermes("continuo_jobs_list", {"schema": "studio.jobs-list/1", "owner_scope": SCOPE})
        self.assertEqual(listed["data"]["counts"]["failed"], 2)

    def test_the_store_is_bounded(self) -> None:
        many = ["imgjob_%032x" % n for n in range(self.api._JOBS_DISMISSED_MAX + 50)]
        self.api._jobs_dismissed_add(SCOPE, many)
        kept = self.api._jobs_dismissed_read(SCOPE)
        self.assertEqual(len(kept), self.api._JOBS_DISMISSED_MAX)
        self.assertIn(many[-1], kept)
        self.assertNotIn(many[0], kept)

    def test_scopes_are_separate(self) -> None:
        self.post("/jobs/dismiss", {"owner_scope": SCOPE, "all_failed": True})
        self.assertEqual(self.api._jobs_dismissed_read("film_owner:scratch"), set())
