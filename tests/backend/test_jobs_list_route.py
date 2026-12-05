"""Read-only jobs listing for the Film Suite page's shared Jobs panel.

``POST /jobs/list`` returns one normalized array over BOTH ledgers - the
profile-wide Image producer ledger (filtered to contexts the caller's owner
scope owns) and the Shoot/video generation ledger (filtered to the project).
It never polls a provider, never writes, and never leaks local paths.
"""
from __future__ import annotations

import asyncio
import importlib
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root


_PACKAGE_NAME = "jobs_list_test_generation"
_PROJECT_ID = "prj_" + "9" * 32
_OWNED_CONTEXT = "imgctx_" + "1" * 32
_FOREIGN_CONTEXT = "imgctx_" + "8" * 32


def _load_package() -> ModuleType:
    generation_dir = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME, generation_dir / "__init__.py", submodule_search_locations=[str(generation_dir)]
    )
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return package


def _basis(context_id: str) -> dict[str, object]:
    return {
        "context_id": context_id,
        "work_id": "imgwork_" + "2" * 32,
        "basis_kind": "saved_revision",
        "revision_id": "imgrev_" + "3" * 32,
        "draft_generation": None,
        "basis_content_sha256": "9" * 64,
    }


class _Stores:
    """Real ledgers in a temp dir, seeded with a mix of states."""

    def __init__(self, contract, image_store_module, job_store_module, package, tmp: Path) -> None:
        self.contract = contract
        self.images = image_store_module.ImageProducerJobStore(tmp / "image.sqlite3")
        self.clock = [1_000.0]
        self.videos = job_store_module.JobStore(tmp / "gen.sqlite3", clock=lambda: self.clock[0])
        self.package = package

    def image(self, key: str, prompt: str, context_id: str = _OWNED_CONTEXT) -> dict:
        snapshot = self.contract.build_snapshot(
            prompt, 7, 16, 16, _basis(context_id),
            {"mode": "current", "owner_token": "owner-token", "expected_revision": 0},
        )
        job, _ = self.images.accept(key, snapshot, client_request_id=key)
        return job

    def video(self, key: str, prompt: str, project_id: str | None = _PROJECT_ID, state: str = "queued"):
        request = self.package.GenerationRequest(
            client_request_id=key, provider_id="comfyui-local", target_id="minimax-h3-t2v",
            args={"duration_seconds": 5, "prompt": prompt, "seed": 1},
            save_to=r"C:\renders\take.mp4", approved_roots=[r"C:\renders"], project_id=project_id,
        )
        return self.videos.create_or_get_job(
            request, connection_id="local-loopback", frozen_destination=r"C:\renders",
            requested_basename="take.mp4", state=state,
        )


class StoreListRecentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")
        cls.image_store_module = importlib.import_module(f"{_PACKAGE_NAME}.image_job_store")
        cls.job_store_module = importlib.import_module(f"{_PACKAGE_NAME}.job_store")

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.stores = _Stores(self.contract, self.image_store_module, self.job_store_module, self.package, Path(self.tmp.name))
        self.addCleanup(self.stores.images.close)
        self.addCleanup(self.stores.videos.close)

    def test_image_list_recent_is_newest_first_bounded_and_read_only(self) -> None:
        first = self.stores.image("op-1", "first prompt")
        second = self.stores.image("op-2", "second prompt")
        self.stores.images.transition(second["image_producer_job_id"], "failed", reason="comfy-out-of-vram")
        before = self.stores.images.count_jobs()
        rows = self.stores.images.list_recent(limit=10)
        self.assertEqual([row["image_producer_job_id"] for row in rows],
                         [second["image_producer_job_id"], first["image_producer_job_id"]])
        self.assertEqual(rows[0]["state"], "failed")
        self.assertEqual(rows[0]["failure_reason"], "comfy-out-of-vram")
        self.assertEqual(len(self.stores.images.list_recent(limit=1)), 1)
        self.assertEqual(self.stores.images.count_jobs(), before)

    def test_video_list_recent_filters_by_project_and_is_newest_first(self) -> None:
        self.stores.video("c-1", "project clip one", state="ready")
        self.stores.clock[0] = 1_010.0
        self.stores.video("c-2", "other project", project_id="prj_" + "7" * 32, state="failed")
        self.stores.clock[0] = 1_020.0
        self.stores.video("c-3", "project clip two", state="running")
        rows = self.stores.videos.list_recent(project_id=_PROJECT_ID, limit=10)
        self.assertEqual([row.client_request_id for row in rows], ["c-3", "c-1"])
        self.assertEqual(rows[0].created_at, 1_020.0)
        scratch = self.stores.videos.list_recent(project_id=None, limit=10)
        self.assertEqual(scratch, [])


class _Handoff:
    def __init__(self, jobs, owned: set[str]) -> None:
        self._jobs = jobs
        self._owned = owned
        self.coordinator_calls = 0

    def producer_jobs(self):
        return self._jobs

    def producer_coordinator(self):  # the list route must never reconcile
        self.coordinator_calls += 1
        raise AssertionError("jobs/list must not reach the provider coordinator")

    def image_states(self):
        owned = self._owned

        class _States:
            def require_owned(self, context_id):
                if context_id not in owned:
                    raise ValueError("context-not-owned")
                return context_id

        return _States()


class _Root:
    def __init__(self, handoff) -> None:
        self.handoff = handoff

    def _require_open(self) -> None:
        return None

    def scratch_operations(self):
        return self.handoff

    def read_cached_project_operations(self, expected_project_id: str):
        if expected_project_id != _PROJECT_ID:
            raise RuntimeError("project_unavailable")
        return self.handoff


class JobsListRouteTests(StoreListRecentTests):
    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        super().setUp()
        self.handoff = _Handoff(self.stores.images, {_OWNED_CONTEXT})
        patches = [
            mock.patch.object(self.api, "_IMAGE_FILM_ROOT", _Root(self.handoff)),
            mock.patch.object(self.api, "_image_film_root", return_value=_Root(self.handoff)),
            mock.patch.object(self.api, "_comfy_store", return_value=self.stores.videos),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def post(self, body: dict) -> httpx.Response:
        app = FastAPI()
        app.include_router(self.api.router)

        async def call() -> httpx.Response:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                return await client.post("/jobs/list", json=body)

        return asyncio.run(call())

    def body(self, **over) -> dict:
        body = {"schema": "studio.jobs-list/1", "owner_scope": "film_owner:" + _PROJECT_ID}
        body.update(over)
        return body

    def test_reads_the_image_ledger_once_per_call(self) -> None:
        # Perf regression guard: reconcile, collect and listing used to read
        # the ledger three times per call (each list_recent validates every row).
        self.stores.image("op-1", "one")
        self.stores.image("op-2", "two")
        calls = []
        original = self.stores.images.list_recent

        def counting(*args, **kwargs):
            calls.append(kwargs.get("limit"))
            return original(*args, **kwargs)

        with mock.patch.object(self.stores.images, "list_recent", side_effect=counting):
            response = self.post(self.body())
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len([j for j in response.json()["jobs"] if j["module"] == "image"]), 2)
        self.assertEqual(len(calls), 1, calls)

    def test_lists_image_and_video_jobs_normalized_with_owner_filter(self) -> None:
        running = self.stores.image("op-1", "Lighthouse on the cliff at night, " + "x" * 200)
        failed = self.stores.image("op-2", "apple slow turn")
        self.stores.images.transition(failed["image_producer_job_id"], "failed", reason="ComfyUI: out of VRAM")
        self.stores.image("op-3", "someone else's picture", context_id=_FOREIGN_CONTEXT)
        self.stores.video("c-1", "The diver turns to camera", state="running")
        self.stores.video("c-2", "not this project", project_id="prj_" + "7" * 32, state="ready")

        response = self.post(self.body())
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["schema"], "studio.jobs-list/1")
        jobs = payload["jobs"]
        by_id = {job["job_id"]: job for job in jobs}
        image_ids = {job["job_id"] for job in jobs if job["module"] == "image"}
        self.assertEqual(image_ids, {running["image_producer_job_id"], failed["image_producer_job_id"]},
                         "a job on a context the scope does not own must not be listed")
        self.assertEqual(sum(1 for job in jobs if job["module"] == "shoot"), 1)
        image_run = by_id[running["image_producer_job_id"]]
        self.assertEqual(image_run["module"], "image")
        self.assertEqual(image_run["state"], "queued")
        self.assertEqual(image_run["raw_state"], "accepted")
        self.assertTrue(image_run["label"].startswith("Lighthouse on the cliff"))
        self.assertLessEqual(len(image_run["label"]), 120)
        # The ledger now stamps times (WP1); started_at stays None until ComfyUI accepts.
        self.assertIsInstance(image_run["created_at"], float)
        self.assertIsNone(image_run["started_at"])
        image_failed = by_id[failed["image_producer_job_id"]]
        self.assertEqual(image_failed["state"], "failed")
        self.assertEqual(image_failed["error"], "ComfyUI: out of VRAM")
        video = next(job for job in jobs if job["module"] == "shoot")
        self.assertEqual(video["state"], "running")
        self.assertEqual(video["label"], "The diver turns to camera")
        self.assertIsInstance(video["created_at"], (int, float))
        self.assertEqual(set(video), {"module", "job_id", "state", "raw_state", "label", "target_id",
                                      "created_at", "started_at", "finished_at", "error", "by",
                                      "dismissed", "result_name", "reason_code", "workflow_label"})  # lane w14-shell: "<runs on> · <workflow>"  # lane p12-shl: the failure's code  # lane p6-name: the result file name  # lane p5c-frm: dismissed failures are marked
        text = json.dumps(payload)
        self.assertNotIn("renders", text, "no local path may leave the backend")
        self.assertNotIn("owner-token", text)
        # Changed by w20-dlv (GEM-056): the Deliver render queue is a source too; still the exact set, and this project
        # has no render job, so no export row.
        # Changed by w24-rest (Jobs parity): the Audio runs are a source too (module music); still the exact set, and no
        # Audio run is in this process's tables, so no music row.
        self.assertEqual(payload["sources"], {"image": "ok", "shoot": "ok", "export": "ok", "music": "ok"})
        self.assertEqual([job for job in jobs if job["module"] == "export"], [])
        self.assertEqual([job for job in jobs if job["module"] == "music"], [])
        self.assertEqual(self.handoff.coordinator_calls, 0)

    def test_state_mapping_covers_done_and_cancelled(self) -> None:
        self.stores.video("c-1", "ready clip", state="ready")
        self.stores.video("c-2", "cancelled clip", state="cancelled")
        self.stores.video("c-3", "moderated clip", state="moderated")
        states = {job["label"]: job["state"] for job in self.post(self.body()).json()["jobs"]}
        self.assertEqual(states, {"ready clip": "done", "cancelled clip": "cancelled", "moderated clip": "failed"})

    def test_rendered_image_waiting_for_pickup_is_not_listed_as_running(self) -> None:
        # ComfyUI finished ("ready") but the picture was never brought home:
        # nothing is rendering, so the panel must not count it as active.
        job = self.stores.image("img-ready", "rendered, never collected")
        job_id = job["image_producer_job_id"]
        self.stores.images.mark_submitting(job_id)
        self.stores.images.record_submission_attempt(job_id)
        self.stores.images.bind_provider_prompt(job_id, "provider-img-ready")
        self.stores.images.transition(job_id, "running")
        self.stores.images.transition(job_id, "ready")
        listed = {row["label"]: row for row in self.post(self.body()).json()["jobs"]}
        row = listed["rendered, never collected"]
        self.assertNotIn(row["state"], {"running", "queued"})
        self.assertEqual(row["raw_state"], "ready")

    def test_one_unavailable_source_does_not_hide_the_other(self) -> None:
        self.stores.video("c-1", "clip")
        with mock.patch.object(self.api, "_IMAGE_FILM_ROOT", None):
            payload = self.post(self.body()).json()
        self.assertEqual(payload["sources"]["image"], "unavailable")
        self.assertEqual(payload["sources"]["shoot"], "ok")
        self.assertEqual([job["label"] for job in payload["jobs"]], ["clip"])

    def test_scratch_scope_lists_projectless_video_jobs(self) -> None:
        self.stores.video("c-1", "scratch clip", project_id=None, state="ready")
        self.stores.video("c-2", "project clip", state="ready")
        payload = self.post(self.body(owner_scope="film_owner:scratch")).json()
        self.assertEqual([job["label"] for job in payload["jobs"] if job["module"] == "shoot"], ["scratch clip"])

    def test_rejects_malformed_requests(self) -> None:
        for bad in (
            self.body(schema="studio.jobs-list/2"),
            self.body(owner_scope="film_owner:../x"),
            {**self.body(), "directory": "C:/x"},
            self.body(limit=0),
            self.body(limit=1000),
        ):
            with self.subTest(bad=bad):
                response = self.post(bad)
                self.assertIn(response.status_code, (400, 422))


    # lane w5-backend item 1: who sent a job. The submit paths note the caller (agent tool = hermes,
    # page = artist) per new job id; /jobs/list answers it as ``by``; a job without a note reads artist.
    def test_rows_carry_who_sent_them(self) -> None:
        with mock.patch.object(self.api, "_job_authors_path", return_value=Path(self.tmp.name) / "authors.sqlite3"):
            mine = self.stores.image("op-a", "artist picture")
            agents = self.stores.image("op-h", "hermes picture")
            old = self.stores.image("op-o", "picture from before the notes")
            take = self.stores.video("c-h", "hermes take", state="running")
            self.api._announce_image_jobs([(mine["image_producer_job_id"], None, "accepted")], "film_owner:" + _PROJECT_ID)
            token = self.api._FILM_CALLER.set("hermes")
            try:
                self.api._announce_image_jobs([(agents["image_producer_job_id"], None, "accepted")], "film_owner:" + _PROJECT_ID)
                self.api._announce_shoot_job({"details": {"id": take.studio_job_id, "status": "queued", "project_id": _PROJECT_ID}}, submitted=True)
                # A replay of the artist's job inside a Hermes call never takes it over (first note wins).
                self.api._announce_image_jobs([(mine["image_producer_job_id"], None, "accepted")], "film_owner:" + _PROJECT_ID)
            finally:
                self.api._FILM_CALLER.reset(token)
            jobs = {job["label"]: job for job in self.post(self.body()).json()["jobs"]}
        self.assertEqual(jobs["artist picture"]["by"], "artist")
        self.assertEqual(jobs["hermes picture"]["by"], "hermes")
        self.assertEqual(jobs["hermes take"]["by"], "hermes")
        self.assertEqual(jobs["picture from before the notes"]["by"], "artist")
        del old

    def test_an_agent_tool_call_runs_the_route_as_hermes(self) -> None:
        tools = importlib.import_module("tests.backend.helpers")  # noqa: F841 - same loader as the route tests
        spec = importlib.util.spec_from_file_location("w5_agent_tools", repository_root() / "backend" / "film-suite" / "agent_tools.py")
        agent_tools = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(agent_tools)
        seen: list[str] = []
        with mock.patch.object(self.api, "_job_authors_apply", side_effect=lambda jobs: seen.append(self.api._film_caller())):
            asyncio.run(agent_tools.handlers_for(self.api)["continuo_jobs_list"](self.body()))
            self.post(self.body())
        self.assertEqual(seen, ["hermes", "artist"])
        self.assertEqual(self.api._film_caller(), "artist")

if __name__ == "__main__":
    unittest.main()
