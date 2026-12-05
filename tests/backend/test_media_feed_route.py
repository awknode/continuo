"""Read-only media feed for the Film Suite page's shared Media screen.

``POST /media/feed`` returns one list over the Image producer ledger
(published results the caller's owner scope owns, kept or not, with the
recorded prompt and render spec) and the Shoot/video ledger (finished clips
of the project). ``POST /media/feed/poster`` returns one JPEG frame of an
owned finished clip. Neither route writes, polls a provider, or lets a local
path leave the backend; each source degrades on its own.
"""
from __future__ import annotations

import asyncio
import copy
import importlib
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_jobs_list_route import (
    _FOREIGN_CONTEXT,
    _OWNED_CONTEXT,
    _PACKAGE_NAME,
    _PROJECT_ID,
    _Root,
    _Stores,
    _load_package,
)

_SCHEMA = "studio.media-feed/1"
_SPEC = {
    "schema": "studio.krea2-render-spec/1", "profile": "turbo", "steps": 8, "cfg": 1.5,
    "sampler": "euler", "scheduler": "simple", "negative": "", "seed": 7, "width": 16, "height": 16,
    "batch_size": 1, "loras": [],
}


class _Handoff:
    def __init__(self, jobs, owned: set[str], contexts: list | None = None, reader=None) -> None:
        self._jobs = jobs
        self._owned = owned
        self._contexts = contexts if contexts is not None else []  # shared: keep() appends later
        self._reader = reader
        self.coordinator_calls = 0

    def producer_jobs(self):
        return self._jobs

    def producer_coordinator(self):
        self.coordinator_calls += 1
        raise AssertionError("media/feed must not reach the provider coordinator")

    def result_services(self):
        if self._reader is None:
            raise RuntimeError("no reader in this test")
        return object(), self._reader

    def image_states(self):
        owned = self._owned
        contexts = self._contexts

        class _States:
            def require_owned(self, context_id):
                if context_id not in owned:
                    raise ValueError("context-not-owned")
                return context_id

            def enumerate_contexts(self):
                return copy.deepcopy(contexts)

        return _States()


class MediaFeedRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")
        cls.image_store_module = importlib.import_module(f"{_PACKAGE_NAME}.image_job_store")
        cls.job_store_module = importlib.import_module(f"{_PACKAGE_NAME}.job_store")
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.stores = _Stores(self.contract, self.image_store_module, self.job_store_module, self.package, Path(self.tmp.name))
        self.addCleanup(self.stores.images.close)
        self.addCleanup(self.stores.videos.close)
        self.contexts: list = []
        self.reader = None
        self.install()

    def install(self) -> None:
        self.handoff = _Handoff(self.stores.images, {_OWNED_CONTEXT}, self.contexts, self.reader)
        for patch in (
            mock.patch.object(self.api, "_IMAGE_FILM_ROOT", _Root(self.handoff)),
            mock.patch.object(self.api, "_image_film_root", return_value=_Root(self.handoff)),
            mock.patch.object(self.api, "_comfy_store", return_value=self.stores.videos),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    # -- helpers ---------------------------------------------------------------

    def published(self, key: str, prompt: str, context_id: str = _OWNED_CONTEXT, digest: str = "e") -> dict:
        snapshot = self.contract.build_snapshot(
            prompt, 7, 16, 16,
            {"context_id": context_id, "work_id": "imgwork_" + "2" * 32, "basis_kind": "saved_revision",
             "revision_id": "imgrev_" + "3" * 32, "draft_generation": None, "basis_content_sha256": "9" * 64},
            {"mode": "current", "owner_token": "owner-token", "expected_revision": 0},
            render_spec=dict(_SPEC),
        )
        job, _ = self.stores.images.accept(key, snapshot, client_request_id=key)
        job_id = job["image_producer_job_id"]
        store = self.stores.images
        store.mark_submitting(job_id)
        store.record_submission_attempt(job_id)
        store.bind_provider_prompt(job_id, "provider-" + key)
        store.transition(job_id, "running")
        store.transition(job_id, "ready")
        sha = digest * 64
        output = {"format": "png", "mime_type": "image/png", "byte_size": 79, "width": 16, "height": 16,
                  "pixel_count": 256, "sha256": sha, "chunks": 3}
        current = store.get_job(job_id)
        evidence = {
            "provider_id": self.contract.PROVIDER_ID, "provider_prompt_id": current["provider"]["prompt_id"],
            "target_id": self.contract.TARGET_ID, "capability_manifest_sha256": current["capability_manifest_sha256"],
            "api_graph_sha256": current["api_graph_sha256"], "request_snapshot_sha256": current["request_snapshot_sha256"],
            "context_basis": copy.deepcopy(current["context_basis"]), "result_sha256": sha,
        }
        store.record_ingested(job_id, pending_output=output, result_evidence=evidence)
        artifact = {"material_id": "imgmat_" + digest * 32, "artifact_sha256": sha, "byte_size": 79, "width": 16,
                    "height": 16, "format": "png", "mime_type": "image/png", "artifact_version": 1}
        return store.record_published(job_id, artifact=artifact, publication_path=f"materials/{sha}.png")

    def keep(self, job: dict, name: str, saved_at: str = "2026-09-27T10:00:00Z") -> None:
        material = "imgmat_" + "4" * 32
        self.contexts.append({"context_id": _OWNED_CONTEXT, "state": {"works": [{
            "work_id": "imgwork_" + "5" * 32, "name": name,
            "saved_revisions": [{
                "revision_id": "imgrev_" + "6" * 32, "parent_revision_id": None, "saved_at": saved_at,
                "selected_artifact": material,
                "content": {"intent": job["request_snapshot"]["artist_input"]["prompt"], "alternatives": [
                    {"origin": "generated", "material_id": material, "producer_job_id": job["image_producer_job_id"],
                     "width": 16, "height": 16}]},
            }],
        }]}})

    def post(self, path: str, body: dict) -> httpx.Response:
        app = FastAPI()
        app.include_router(self.api.router)

        async def call() -> httpx.Response:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                return await client.post(path, json=body)

        return asyncio.run(call())

    def feed(self, **over) -> dict:
        body = {"schema": _SCHEMA, "owner_scope": "film_owner:" + _PROJECT_ID}
        body.update(over)
        response = self.post("/media/feed", body)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    # -- feed ------------------------------------------------------------------

    def test_lists_owned_published_images_kept_and_unkept_with_recorded_settings(self) -> None:
        kept = self.published("op-kept", "a kept apple on linen", digest="a")
        loose = self.published("op-loose", "a vary take, cfg 1.5", digest="b")
        self.published("op-foreign", "someone else's picture", context_id=_FOREIGN_CONTEXT, digest="c")
        self.stores.image("op-running", "still rendering")
        self.keep(kept, "Kept apple")

        payload = self.feed()
        self.assertEqual(payload["schema"], _SCHEMA)
        images = {item["item_id"]: item for item in payload["items"] if item["kind"] == "image"}
        self.assertEqual(set(images), {kept["image_producer_job_id"], loose["image_producer_job_id"]},
                         "only this scope's published results; no foreign, no unfinished run")
        k = images[kept["image_producer_job_id"]]
        self.assertTrue(k["kept"])
        self.assertEqual(k["kept_name"], "Kept apple")
        self.assertEqual(k["label"], "Kept apple")
        self.assertIsInstance(k["kept_at"], float)
        u = images[loose["image_producer_job_id"]]
        self.assertFalse(u["kept"])
        self.assertIsNone(u["kept_name"])
        self.assertEqual(u["prompt"], "a vary take, cfg 1.5")
        self.assertEqual(u["render_spec"]["cfg"], 1.5)
        self.assertEqual(u["render_spec"]["profile"], "turbo")
        self.assertEqual((u["width"], u["height"]), (16, 16))
        self.assertEqual(u["module"], "image")
        self.assertEqual(payload["sources"], {"image": "ok", "shoot": "ok"})
        self.assertNotIn("audio", payload["sources"], "no audio source exists; the feed must not pretend one")
        text = json.dumps(payload)
        for secret in ("owner-token", "materials/", "publication_path", "C:\\\\"):
            self.assertNotIn(secret, text)
        self.assertEqual(self.handoff.coordinator_calls, 0)

    def test_generative_edit_crops_are_not_pictures_of_their_own(self) -> None:
        # Live: every Fill/Replace/Remove result showed up under Recent as its raw crop.
        picture = self.published("op-picture", "a spoon on sand", digest="a")
        edit = self.published("op-edit", "Fill the grey area with a beach at dusk.", digest="b")
        real = self.stores.images.list_recent

        def list_recent(*args, **kwargs):
            rows = real(*args, **kwargs)
            for row in rows:
                if row["image_producer_job_id"] == edit["image_producer_job_id"]:
                    row["request_snapshot"] = {**row["request_snapshot"], "operation": "edit"}
            return rows

        with mock.patch.object(self.stores.images, "list_recent", side_effect=list_recent):
            payload = self.feed()
        ids = {item["item_id"] for item in payload["items"] if item["kind"] == "image"}
        self.assertEqual(ids, {picture["image_producer_job_id"]})

    def test_image_times_come_from_the_published_material_when_readable(self) -> None:
        job = self.published("op-timed", "timed picture", digest="d")
        root = Path(self.tmp.name) / "image-materials"
        (root / "materials").mkdir(parents=True)
        material = root / job["publication_path"]
        material.write_bytes(b"png")
        os.utime(material, (1_700_000_000, 1_700_000_000))
        self.reader = SimpleNamespace(material_root=root)
        self.install()
        item = next(i for i in self.feed()["items"] if i["kind"] == "image")
        self.assertEqual(item["finished_at"], 1_700_000_000.0)
        self.assertNotIn(str(root), json.dumps(self.feed()))

    def test_lists_only_finished_project_clips_with_path_free_settings(self) -> None:
        self.stores.clock[0] = 2_000.0
        ready = self.stores.video("c-1", "The diver turns to camera", state="ready")
        self.stores.video("c-2", "still running", state="running")
        self.stores.video("c-3", "failed clip", state="failed")
        self.stores.video("c-4", "other project", project_id="prj_" + "7" * 32, state="ready")
        payload = self.feed()
        videos = [item for item in payload["items"] if item["kind"] == "video"]
        self.assertEqual([v["item_id"] for v in videos], [ready.studio_job_id])
        clip = videos[0]
        self.assertEqual(clip["module"], "shoot")
        self.assertEqual(clip["prompt"], "The diver turns to camera")
        self.assertEqual(clip["settings"], {"duration_seconds": 5, "seed": 1})
        self.assertEqual(clip["target_id"], "minimax-h3-t2v")
        self.assertEqual(clip["finished_at"], 2_000.0)
        text = json.dumps(payload)
        self.assertNotIn("renders", text, "no local path may leave the backend")
        self.assertNotIn("take.mp4", text)

    def test_items_are_newest_first_across_sources(self) -> None:
        self.stores.clock[0] = 1_000.0
        older = self.stores.video("c-old", "older clip", state="ready")
        self.stores.clock[0] = 3_000.0
        newer = self.stores.video("c-new", "newer clip", state="ready")
        job = self.published("op-mid", "middle picture", digest="f")
        root = Path(self.tmp.name) / "image-materials"
        (root / "materials").mkdir(parents=True)
        (root / job["publication_path"]).write_bytes(b"png")
        os.utime(root / job["publication_path"], (2_000, 2_000))
        self.reader = SimpleNamespace(material_root=root)
        self.install()
        order = [item["item_id"] for item in self.feed()["items"]]
        self.assertEqual(order, [newer.studio_job_id, job["image_producer_job_id"], older.studio_job_id])

    def test_one_unavailable_source_does_not_hide_the_other(self) -> None:
        self.stores.video("c-1", "clip", state="ready")
        with mock.patch.object(self.api, "_IMAGE_FILM_ROOT", None):
            payload = self.feed()
        self.assertEqual(payload["sources"], {"image": "unavailable", "shoot": "ok"})
        self.assertEqual([item["prompt"] for item in payload["items"]], ["clip"])
        self.published("op-1", "picture", digest="a")
        with mock.patch.object(self.api, "_comfy_store", side_effect=RuntimeError("ledger down")):
            payload = self.feed()
        self.assertEqual(payload["sources"], {"image": "ok", "shoot": "unavailable"})
        self.assertEqual([item["kind"] for item in payload["items"]], ["image"])

    def test_recent_project_not_yet_opened_lists_its_pictures(self) -> None:
        # Start screen after a restart: "test" showed "2 items" (its clips) because
        # its pictures were only readable once the project was opened in this session.
        self.published("op-1", "picture", digest="a")
        self.stores.video("c-1", "clip", state="ready")
        handoff = self.handoff

        class _Unopened(_Root):
            def read_cached_project_operations(self, expected_project_id):
                raise RuntimeError("project_unavailable")  # nothing opened in this session

            def read_project_media(self, expected_project_id):
                assert expected_project_id == _PROJECT_ID
                return handoff

        recent = SimpleNamespace(_read_entries=lambda: ([{"project_id": _PROJECT_ID, "name": "test", "directory": "x"}], None))
        with mock.patch.object(self.api, "_IMAGE_FILM_ROOT", None), \
                mock.patch.object(self.api, "_image_film_root", return_value=_Unopened(handoff)), \
                mock.patch.object(self.api, "_recent_project_store_factory", return_value=recent):
            payload = self.feed()
        self.assertEqual(payload["sources"], {"image": "ok", "shoot": "ok"})
        self.assertEqual(payload["total"], 2)
        self.assertEqual(sorted(item["kind"] for item in payload["items"]), ["image", "video"])
        self.assertEqual(handoff.coordinator_calls, 0)
        # The tile's cover picture loads through the same read-only view.
        picture_id = next(item["item_id"] for item in payload["items"] if item["kind"] == "image")
        with mock.patch.object(self.api, "_IMAGE_FILM_ROOT", None), \
                mock.patch.object(self.api, "_image_film_root", return_value=_Unopened(handoff)), \
                mock.patch.object(self.api, "_recent_project_store_factory", return_value=recent):
            picture = self.post("/projects/image-producer/picture", {
                "schema": "studio.image-producer-operation/1", "kind": "image_producer_picture",
                "owner_scope": "film_owner:" + _PROJECT_ID, "image_producer_job_id": picture_id}).json()
        self.assertNotIn((picture.get("error") or {}).get("code"), {"project_unavailable", "image_film_unavailable"}, picture)
        # A project that is not in the recent list still needs to be opened first.
        not_recent = SimpleNamespace(_read_entries=lambda: ([], None))
        with mock.patch.object(self.api, "_IMAGE_FILM_ROOT", None), \
                mock.patch.object(self.api, "_image_film_root", return_value=_Unopened(handoff)), \
                mock.patch.object(self.api, "_recent_project_store_factory", return_value=not_recent):
            self.assertEqual(self.feed()["sources"]["image"], "unavailable")

    def test_items_carry_their_bin_and_the_feed_answers_exact_bin_counts(self) -> None:
        # lane w5-backend item 4: the column's bin counts come from the feed, over the whole window,
        # the same on every page (a paged column used to count only what it had loaded).
        kept = self.published("op-kept", "kept pier", digest="a")
        self.keep(kept, "Kept pier")
        loose = [self.published(f"op-l{i}", f"loose {i}", digest=d) for i, d in enumerate("bcd")]
        marks = {"exists": True, "revision": 1, "updated_at": None, "items": {loose[0]["image_producer_job_id"]: {"rejected": True}}}
        patch = mock.patch.object(self.api, "_media_marks_read", return_value=marks)
        patch.start()
        self.addCleanup(patch.stop)
        self.stores.image("op-run", "still rendering")
        once = self.stores.image("op-f1", "failed once, sent again")
        self.stores.images.transition(once["image_producer_job_id"], "failed", reason="comfy-out-of-vram")
        self.stores.image("op-f2", "failed once, sent again")  # the retry (same request)
        alone = self.stores.image("op-f3", "failed for good")
        self.stores.images.transition(alone["image_producer_job_id"], "failed", reason="comfy-out-of-vram")
        want = {"all": 3, "kept": 1, "imported": 0, "rejected": 1, "running": 2, "failed": 1}
        pages = [self.feed(limit=1), self.feed(limit=1, kind="video"), self.feed(limit=500, query="pier")]
        for page in pages:
            self.assertEqual(page["bin_counts"], want, page["bin_counts"])
        self.assertEqual(len(pages[0]["items"]), 1)
        everything = {i["item_id"]: i["bin"] for i in self.feed(include_rejected=True)["items"]}
        self.assertEqual(everything[kept["image_producer_job_id"]], "kept")
        self.assertEqual(everything[loose[0]["image_producer_job_id"]], "rejected")
        self.assertIsNone(everything[loose[1]["image_producer_job_id"]])

    def test_items_say_who_made_them_hermes_or_the_artist(self) -> None:
        # w36-media (GEM-231): the Media tile shows Hermes' mark like every other surface with Hermes' work; the feed
        # carries the job's author note (job_authors), "artist" when no note exists.
        root = Path(self.tmp.name)
        patch = mock.patch.object(self.api, "_job_authors_path", return_value=root / "job-authors.sqlite3")
        patch.start()
        self.addCleanup(patch.stop)
        mine = self.published("op-mine", "artist pier", digest="a")
        his = self.published("op-his", "hermes pier", digest="b")
        self.api._job_authors_note([his["image_producer_job_id"]], "hermes")
        by = {i["item_id"]: i.get("by") for i in self.feed()["items"]}
        self.assertEqual(by[his["image_producer_job_id"]], "hermes", by)
        self.assertEqual(by[mine["image_producer_job_id"]], "artist", by)

    def test_rejects_malformed_requests(self) -> None:
        for bad in (
            {"schema": "studio.media-feed/2", "owner_scope": "film_owner:scratch"},
            {"schema": _SCHEMA, "owner_scope": "film_owner:../x"},
            {"schema": _SCHEMA, "owner_scope": "film_owner:scratch", "approved_roots": ["C:/x"]},
            {"schema": _SCHEMA, "owner_scope": "film_owner:scratch", "limit": 0},
            {"schema": _SCHEMA, "owner_scope": "film_owner:scratch", "limit": 1000},
        ):
            with self.subTest(bad=bad):
                self.assertIn(self.post("/media/feed", bad).status_code, (400, 422))

    # -- poster ----------------------------------------------------------------

    def poster(self, studio_job_id: str, scope: str = "film_owner:" + _PROJECT_ID) -> httpx.Response:
        return self.post("/media/feed/poster", {"schema": _SCHEMA, "kind": "media_feed_poster",
                                                "owner_scope": scope, "studio_job_id": studio_job_id})

    def test_poster_returns_a_jpeg_of_an_owned_finished_clip_without_its_path(self) -> None:
        record = SimpleNamespace(studio_job_id="studio:" + "1" * 8 + "-1111-1111-1111-" + "1" * 12, project_id=_PROJECT_ID,
                                 row_contract=3, state="ready", published_path=r"C:\renders\take.mp4", request={})
        fake = SimpleNamespace(get_job=lambda job_id: record if job_id == record.studio_job_id else (_ for _ in ()).throw(KeyError(job_id)))
        seen = []

        def frame(path, width):
            seen.append((str(path), width))
            return b"\xff\xd8jpeg"

        with mock.patch.object(self.api, "_comfy_store", return_value=fake), \
                mock.patch.object(self.api, "_video_poster_jpeg", side_effect=frame):
            ok = self.poster(record.studio_job_id)
            other_scope = self.poster(record.studio_job_id, scope="film_owner:prj_" + "7" * 32)
            unknown = self.poster("studio:" + "2" * 8 + "-2222-2222-2222-" + "2" * 12)
        body = ok.json()
        self.assertEqual(body["mime_type"], "image/jpeg")
        self.assertEqual(body["data_base64"], "/9hqcGVn")
        self.assertEqual(seen, [(r"C:\renders\take.mp4", 320)])
        self.assertNotIn("renders", ok.text)
        self.assertEqual(other_scope.status_code, 404, "a clip of another project answers like an unknown one")
        self.assertEqual(unknown.status_code, 404)
        self.assertNotIn("renders", other_scope.text)

    def test_poster_of_an_unfinished_clip_is_not_ready(self) -> None:
        record = SimpleNamespace(studio_job_id="studio:" + "3" * 8 + "-3333-3333-3333-" + "3" * 12, project_id=_PROJECT_ID,
                                 row_contract=3, state="running", published_path=None, request={})
        fake = SimpleNamespace(get_job=lambda job_id: record)
        with mock.patch.object(self.api, "_comfy_store", return_value=fake), \
                mock.patch.object(self.api, "_video_poster_jpeg", side_effect=AssertionError("must not run ffmpeg")):
            body = self.poster(record.studio_job_id).json()
        self.assertEqual(body["error"]["code"], "poster_not_ready")


if __name__ == "__main__":
    unittest.main()
