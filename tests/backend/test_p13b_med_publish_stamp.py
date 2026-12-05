"""Lane p13b-med item 1 (MED-017): the backend writes a project take's recipe sidecar at publication.

Reference: ComfyUI writes provenance into the saved file on the server at save time (nodes.py SaveImage: PngInfo
"prompt"/"workflow"), never the client. Before this lane only the Video page wrote the sidecar (use-shoot-jobs.js ->
POST /recipe/stamp), so a take Hermes made with no Video page open was published without one and a copied project
could not tell which take the file is. Now ``_v4_deliver_ready`` writes the same studio.recipe/1 sidecar right after
``finalize_ready_receipt``, from the job's stored request only. The page's later stamp with the same job id stays
idempotent; a stamp naming another job is still refused.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.p5_prj_roots_fixture import approve_for_test

_PROJECT_ID = "prj_" + "5" * 32
_TAKE = "studio:" + "5e" * 16
_OTHER = "studio:" + "6f" * 16
_FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "C:/ffmpeg/bin/ffmpeg.exe"
_ARGS = {"prompt": "the harbour at dawn", "duration_seconds": 5, "seed": 41, "aspect_ratio": "16:9 (Widescreen)",
         "megapixels": 0.5}


class _Ops:
    """The private-operation surface ``_v4_deliver_ready`` drives, publishing one prepared file."""

    def __init__(self, clip: Path) -> None:
        self.clip = clip
        self.events: list[str] = []

    def open_delivery(self, operation):
        self.events.append("open_delivery")
        return "delivery"

    def open_sink(self, delivery):
        return SimpleNamespace()

    def mark_downloaded(self, delivery, digest):
        self.events.append("mark_downloaded")

    def publish_or_adopt(self, delivery, digest):
        self.events.append("publish")
        data = self.clip.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        return SimpleNamespace(published_identity=sha, output_sha256=sha, output_bytes=len(data))

    def finalize_ready_receipt(self, operation, published, row):
        self.events.append("finalize")
        return operation

    def abort_delivery(self, delivery):
        self.events.append("abort")

    def load_for_job(self, row):
        return row.studio_job_id

    def saved_path_for_receipt(self, op):
        return str(self.clip)


class PublicationStampTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        approve_for_test(self, self.api, self.tmp.name)
        self.dir = Path(self.tmp.name)
        env = mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.dir / "la")})
        env.start()
        self.addCleanup(env.stop)
        home = self.dir / "home"
        home.mkdir()
        patch = mock.patch.object(self.api, "_active_hermes_home", return_value=home)
        patch.start()
        self.addCleanup(patch.stop)
        self.store = self.api._comfy_job_store_module.JobStore(self.dir / "ledger" / "generation-jobs.sqlite3")
        self.addCleanup(self.store.close)
        self.output = self.dir / "project" / "output"

    # -- helpers ------------------------------------------------------------------------------

    def clip(self, name: str = "Harbour-Demo_video_free_1.mp4") -> Path:
        self.output.mkdir(parents=True, exist_ok=True)
        target = self.output / name
        subprocess.run([_FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x36:d=0.5",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(target)], check=True, capture_output=True, timeout=60)
        return target

    def submitted(self, job_id: str, project_id: str | None) -> None:
        """A V4 row exactly as managed submit stores it (request_json = the canonical request), bound to its prompt."""
        request_json = json.dumps({"schema": "studio.generation-request/1", "client_request_id": "hermes-" + job_id[-8:],
                                   "provider_id": "comfyui-local", "target_id": "minimax-h3-frames-v1", "args": _ARGS,
                                   "approved_roots": []}, sort_keys=True, separators=(",", ":"))
        self.store.create_or_get_v4(
            studio_job_id=job_id, client_request_id="hermes-" + job_id[-8:], provider_id="comfyui-local",
            target_id="minimax-h3-frames-v1", project_id=project_id, request_json=request_json,
            request_hash=hashlib.sha256(request_json.encode()).hexdigest(), destination_identity="b" * 64,
            requested_basename="Harbour-Demo_video_free_1.mp4",
        )
        self.store.bind_provider_job(studio_job_id=job_id, provider_job_id=job_id[-4:] + "-prompt", expected_project_id=project_id)

    def publish(self, job_id: str, clip: Path, project_id: str | None = _PROJECT_ID):
        """Hermes' take reaches publication with no page call: the backend's own delivery path."""
        self.submitted(job_id, project_id)
        row = SimpleNamespace(studio_job_id=job_id, project_id=project_id)  # the poll's row; the ledger's comes back
        ops = _Ops(clip)
        with mock.patch.object(self.api, "_private_ops", return_value=ops), \
                mock.patch.object(self.api, "_comfy_store", return_value=self.store), \
                mock.patch.object(self.api._comfy_provider_module, "comfy_stream_output_v4",
                                  new=mock.AsyncMock(return_value="digest")), \
                mock.patch.object(self.api._comfy_client_module, "ComfyUIClient", return_value=object()):
            updated = asyncio.run(self.api._v4_deliver_ready(row, "operation", {"filename": "x.mp4"}, "comfyui-local"))
        return updated, ops

    def post(self, path: str, body: dict) -> dict:
        app = FastAPI()
        app.include_router(self.api.router)

        async def call() -> httpx.Response:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=body)

        return asyncio.run(call()).json()

    def page_stamp(self, clip: Path, job_id: str) -> dict:
        entry = {"mode": "text_to_video", "args": dict(_ARGS), "providerId": "comfyui-local",
                 "targetId": "minimax-h3-frames-v1", "clientRequestId": "page-1", "folder": "", "saveTo": "",
                 "filename": "Harbour-Demo_video_free_1.mp4"}
        with mock.patch.object(self.api, "_private_ops", return_value=_Ops(clip)), \
                mock.patch.object(self.api, "_comfy_store", return_value=self.store):
            return self.post("/recipe/stamp", {"path": str(clip), "recipe": entry, "approved_roots": [str(self.output)],
                                               "job_id": job_id})

    # -- tests --------------------------------------------------------------------------------

    def test_a_project_take_published_with_no_page_call_has_its_sidecar(self) -> None:
        clip = self.clip()
        before = clip.read_bytes()
        updated, ops = self.publish(_TAKE, clip)
        self.assertEqual(updated.state, "ready")
        self.assertEqual(ops.events, ["open_delivery", "mark_downloaded", "publish", "finalize"])
        self.assertEqual(clip.read_bytes(), before, "the published bytes stay what the private record verifies")
        sidecar_path = clip.with_suffix(".flux3.json")
        self.assertTrue(sidecar_path.is_file(), "the backend wrote the sidecar at publication")
        sidecar = json.loads(sidecar_path.read_text(encoding="utf-8"))
        self.assertEqual((sidecar["schema"], sidecar["job_id"], sidecar["provider_job_id"]),
                         ("studio.recipe/1", _TAKE, _TAKE[-4:] + "-prompt"))
        self.assertEqual((sidecar["provider_id"], sidecar["target_id"]), ("comfyui-local", "minimax-h3-frames-v1"))
        self.assertEqual((sidecar["prompt"], sidecar["seed"], sidecar["duration_seconds"]), ("the harbour at dawn", 41, 5))
        self.assertEqual(sidecar["source_media_sha256"], hashlib.sha256(before).hexdigest())
        self.assertEqual(sidecar["published_file_sha256"], hashlib.sha256(before).hexdigest())
        self.assertEqual(sidecar["asset_identity"], "Harbour-Demo_video_free_1.mp4")
        self.assertNotIn("shot", sidecar, "the stored request names no shot: never invented")
        self.assertNotIn("take", sidecar, "the stored request names no take number: never invented")
        self.assertIsNone(sidecar["parent"])
        self.assertNotIn(str(self.dir), json.dumps(sidecar), "no local path in the recipe")

    def test_media_list_names_the_published_take(self) -> None:
        clip = self.clip()
        self.publish(_TAKE, clip)
        listed = self.post("/media/list", {"approved_roots": [str(self.dir / "project")]})
        assets = {asset["name"]: asset for asset in listed["assets"]}
        self.assertEqual(assets[clip.name].get("take_id"), _TAKE)

    def test_the_page_stamp_after_publication_is_idempotent_and_changes_no_byte(self) -> None:
        clip = self.clip()
        self.publish(_TAKE, clip)
        sidecar_path = clip.with_suffix(".flux3.json")
        sidecar_before = sidecar_path.read_bytes()
        clip_before = clip.read_bytes()
        answer = self.page_stamp(clip, _TAKE)
        self.assertEqual(answer.get("stamped"), True, answer)
        self.assertEqual(sidecar_path.read_bytes(), sidecar_before, "the page stamp leaves the backend's sidecar as written")
        self.assertEqual(clip.read_bytes(), clip_before)

    def test_a_stamp_for_another_job_on_the_published_file_is_still_refused(self) -> None:
        clip = self.clip()
        self.publish(_TAKE, clip)
        sidecar_before = clip.with_suffix(".flux3.json").read_bytes()
        other = self.clip("other.mp4")
        self.submitted(_OTHER, _PROJECT_ID)
        sha = hashlib.sha256(other.read_bytes()).hexdigest()
        self.store.complete_v4_delivery(studio_job_id=_OTHER, expected_project_id=_PROJECT_ID, published_identity=sha,
                                        output_sha256=sha, output_bytes=other.stat().st_size)
        refused = self.page_stamp(clip, _OTHER)  # the other job's own file is other.mp4, not this clip
        self.assertFalse(refused.get("stamped", False), refused)
        self.assertEqual(clip.with_suffix(".flux3.json").read_bytes(), sidecar_before)

    def test_a_take_with_no_project_gets_no_sidecar_at_publication(self) -> None:
        clip = self.clip()
        updated, _ = self.publish(_TAKE, clip, project_id=None)
        self.assertEqual(updated.state, "ready")
        self.assertFalse(clip.with_suffix(".flux3.json").exists(), "outside a project the page's stamp stays the only writer")

    def test_a_sidecar_of_another_take_is_kept_and_publication_still_succeeds(self) -> None:
        clip = self.clip()
        foreign = {"schema": "studio.recipe/1", "job_id": _OTHER}
        clip.with_suffix(".flux3.json").write_text(json.dumps(foreign), encoding="utf-8")
        updated, ops = self.publish(_TAKE, clip)
        self.assertEqual(updated.state, "ready", "a stamp that cannot be written never fails the take")
        self.assertEqual(ops.events[-1], "finalize")
        self.assertEqual(json.loads(clip.with_suffix(".flux3.json").read_text(encoding="utf-8")), foreign)


if __name__ == "__main__":
    unittest.main()
