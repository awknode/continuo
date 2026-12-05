"""Local Shoot take ids reach the poster, the marks, the timeline and the recipe stamp.

The ledger mints two take-id spellings: V4 submits (local Comfy H3, GMI) write
``studio:<32 hex>``, Contract-3 rows ``studio:<dashed uuid>``. Before this lane
the poster request, the media marks and the timeline resolver accepted only the
dashed form (a real H3 take got a black poster and could not be kept), and the
readers used ``JobStore.get_job``, which refuses every Contract-4 row and has no
file path for it. A V4 take's file is the one its private operation record
published; the stamp writes its recipe into that file's sidecar only, so the
record's sha256 still verifies, and needs no approved root for a folder the
backend chose itself (Downloads, when no project and no output folder is set).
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

from tests.backend.p5_prj_roots_fixture import approve_for_test
from tests.backend.helpers import load_repository_plugin_api

_PROJECT_ID = "prj_" + "9" * 32
_UNDASHED = "studio:" + "17af1a6ee4de4c8480751c28c5fb1f7a"
_DASHED = "studio:17af1a6e-e4de-4c84-8075-1c28c5fb1f7a"
_FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "C:/ffmpeg/bin/ffmpeg.exe"


class _Ops:
    """The private-operation surface the readers use: one published file per V4 row."""

    def __init__(self, files: dict[str, Path]) -> None:
        self.files = files
        self.calls: list[str] = []

    def load_for_job(self, row):
        self.calls.append(row.studio_job_id)
        return row.studio_job_id

    def saved_path_for_receipt(self, op):
        return str(self.files[op])


class TakeIdTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        approve_for_test(self, self.api, self.tmp.name)  # lane p5-prj: the artist approved the test folder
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

    # -- helpers ------------------------------------------------------------------------------

    def post(self, path: str, body: dict) -> httpx.Response:
        app = FastAPI()
        app.include_router(self.api.router)

        async def call() -> httpx.Response:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=body)

        return asyncio.run(call())

    def clip(self, folder: Path, name: str = "video-1.mp4") -> Path:
        folder.mkdir(parents=True, exist_ok=True)
        target = folder / name
        subprocess.run([_FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x36:d=0.5",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(target)], check=True, capture_output=True, timeout=60)
        return target

    def v4_take(self, studio_job_id: str, clip: Path, project_id: str | None = None, ready: bool = True):
        request_json = json.dumps({"args": {"prompt": "the cabin at night", "duration_seconds": 5, "seed": 3}}, separators=(",", ":"))
        row = self.store.create_or_get_v4(
            studio_job_id=studio_job_id, client_request_id="client-" + studio_job_id[-8:], provider_id="comfyui-local",
            target_id="minimax-h3-frames-v1", project_id=project_id, request_json=request_json,
            request_hash=hashlib.sha256(request_json.encode()).hexdigest(), destination_identity="b" * 64,
            requested_basename="video.mp4",
        )
        self.assertEqual(row.row_contract, 4)
        self.store.bind_provider_job(studio_job_id=studio_job_id, provider_job_id="00c569a4-prompt", expected_project_id=project_id)
        if ready:
            sha = hashlib.sha256(clip.read_bytes()).hexdigest()
            row = self.store.complete_v4_delivery(studio_job_id=studio_job_id, expected_project_id=project_id,
                                                  published_identity=sha, output_sha256=sha, output_bytes=clip.stat().st_size)
        return row

    def patched(self, ops: _Ops):
        return (mock.patch.object(self.api, "_comfy_store", return_value=self.store),
                mock.patch.object(self.api, "_private_ops", return_value=ops))

    # -- the one definition --------------------------------------------------------------------

    def test_one_definition_accepts_both_ledger_spellings_and_nothing_looser(self) -> None:
        take_ids = self.api._take_ids_module
        for good in (_UNDASHED, _DASHED, "studio:" + "0" * 32):
            self.assertTrue(take_ids.STUDIO_JOB_ID_RE.fullmatch(good), good)
        for bad in ("studio:" + "-" * 36, "studio:" + "a" * 36, "studio:" + "a" * 31, "studio:" + "A" * 32,
                    "studio:17af1a6e-e4de-4c84-8075-1c28c5fb1f7", "studio:17af1a6ee4de-4c84-8075-1c28c5fb1f7a-",
                    "studio:v4-ready", "imgjob_" + "a" * 32, " " + _UNDASHED):
            self.assertIsNone(take_ids.STUDIO_JOB_ID_RE.fullmatch(bad), bad)
        resolver = self.api._timeline_module("resolver")
        self.assertEqual(resolver.TAKE_RE.pattern, take_ids.STUDIO_JOB_ID_PATTERN, "the timeline uses the same definition")

    # -- B1: poster ----------------------------------------------------------------------------

    def poster(self, studio_job_id: str, scope: str = "film_owner:scratch") -> httpx.Response:
        return self.post("/media/feed/poster", {"schema": "studio.media-feed/1", "kind": "media_feed_poster",
                                                "owner_scope": scope, "studio_job_id": studio_job_id})

    def test_poster_of_a_local_v4_take_with_an_undashed_id(self) -> None:
        clip = self.clip(self.dir / "Downloads")
        self.v4_take(_UNDASHED, clip)
        ops = _Ops({_UNDASHED: clip})
        seen = []
        p1, p2 = self.patched(ops)
        with p1, p2, mock.patch.object(self.api, "_video_poster_jpeg", side_effect=lambda path, width: seen.append(path) or b"\xff\xd8jpeg"):
            ok = self.poster(_UNDASHED)
            foreign = self.poster(_UNDASHED, scope="film_owner:" + _PROJECT_ID)
            unknown = self.poster("studio:" + "2" * 32)
        self.assertEqual(ok.status_code, 200, ok.text)
        self.assertEqual(ok.json()["data_base64"], "/9hqcGVn")
        self.assertEqual(seen, [str(clip)])
        self.assertNotIn("Downloads", ok.text)
        self.assertEqual((foreign.status_code, foreign.json()["error"]["code"]), (404, "media_not_found"))
        self.assertEqual((unknown.status_code, unknown.json()["error"]["code"]), (404, "media_not_found"))

    def test_poster_of_an_unfinished_v4_take_is_not_ready_and_a_bad_id_is_refused(self) -> None:
        self.v4_take("studio:" + "3" * 32, self.dir / "none.mp4", ready=False)
        p1, p2 = self.patched(_Ops({}))
        with p1, p2, mock.patch.object(self.api, "_video_poster_jpeg", side_effect=AssertionError("must not run ffmpeg")):
            waiting = self.poster("studio:" + "3" * 32)
            loose = self.poster("studio:" + "-" * 36)
        self.assertEqual(waiting.json()["error"]["code"], "poster_not_ready")
        self.assertIn(loose.status_code, (400, 422))

    def test_poster_when_the_v4_file_no_longer_verifies_is_not_ready(self) -> None:
        clip = self.clip(self.dir / "Downloads")
        self.v4_take(_UNDASHED, clip)

        class Broken(_Ops):
            def saved_path_for_receipt(self, op):
                raise self.api_error("output identity does not match")

        Broken.api_error = staticmethod(self.api.PrivateOperationError)
        p1, p2 = self.patched(Broken({}))
        with p1, p2, mock.patch.object(self.api, "_video_poster_jpeg", side_effect=AssertionError("must not run ffmpeg")):
            body = self.poster(_UNDASHED).json()
        self.assertEqual(body["error"]["code"], "poster_not_ready")

    # -- B1: marks -----------------------------------------------------------------------------

    def test_marks_keep_and_rate_an_undashed_take(self) -> None:
        response = self.post("/media/marks/write", {"schema": "studio.media-marks/1", "owner_scope": "film_owner:scratch",
                                                    "expected_revision": 0,
                                                    "changes": [{"item_id": _UNDASHED, "kept": True, "rating": 4},
                                                                {"item_id": _DASHED, "rating": 2}]})
        self.assertEqual(response.status_code, 200, response.text)
        items = response.json()["items"]
        self.assertTrue(items[_UNDASHED]["kept"])
        self.assertEqual((items[_UNDASHED]["rating"], items[_DASHED]["rating"]), (4, 2))
        for bad in ("studio:" + "-" * 36, "studio:" + "a" * 36):
            refused = self.post("/media/marks/write", {"schema": "studio.media-marks/1", "owner_scope": "film_owner:scratch",
                                                       "expected_revision": 1, "changes": [{"item_id": bad, "rating": 1}]})
            self.assertIn(refused.status_code, (400, 422), bad)

    # -- B1: timeline --------------------------------------------------------------------------

    def test_timeline_resolves_a_v4_take_of_the_project_by_its_undashed_id(self) -> None:
        clip = self.clip(self.dir / "renders", "take.mp4")
        self.v4_take(_UNDASHED, clip, project_id=_PROJECT_ID)
        resolver = self.api._timeline_module("resolver")
        probe = mock.Mock(return_value={"frames": 124, "rate": {"num": 24, "den": 1}, "width": 960, "height": 544, "has_audio": True})
        p1, p2 = self.patched(_Ops({_UNDASHED: clip}))
        with p1, p2:
            lookups = self.api._timeline_lookups(_PROJECT_ID)
            lookups.pop("music_file")
            lookups["probe"] = probe
            fact = resolver.resolve_ref(_UNDASHED, **lookups)
            other = resolver.resolve_ref(_UNDASHED, **{**lookups, "project_id": "prj_" + "7" * 32})
        self.assertEqual((fact["status"], fact["kind"], fact["path"]), ("online", "take", str(clip)))
        self.assertEqual(fact["media_info"]["frames"], 124)
        probe.assert_called_once_with(str(clip))
        self.assertEqual((other["status"], other["reason"]), ("offline", "not_found"))

    def test_timeline_resolver_reads_both_spellings(self) -> None:
        resolver = self.api._timeline_module("resolver")
        clip = self.clip(self.dir / "renders", "c3.mp4")
        row = SimpleNamespace(project_id=_PROJECT_ID, state="ready", published_path=str(clip), request={})
        probe = lambda path: {"frames": 12, "rate": {"num": 24, "den": 1}, "width": 64, "height": 36, "has_audio": False}  # noqa: E731
        for ref in (_UNDASHED, _DASHED):
            fact = resolver.resolve_ref(ref, project_id=_PROJECT_ID, video_job=lambda r: row, image_job=None, probe=probe)
            self.assertEqual((fact["status"], fact["kind"]), ("online", "take"), ref)

    # -- B2: recipe stamp of a default-destination take ----------------------------------------

    def h3_entry(self) -> dict:
        return {"mode": "text_to_video", "args": {"prompt": "the cabin at night", "duration_seconds": 5, "seed": 3,
                                                  "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.5},
                "providerId": "comfyui-local", "targetId": "minimax-h3-frames-v1", "clientRequestId": "c-1",
                "folder": "", "saveTo": "", "filename": "video.mp4"}

    def stamp(self, path: Path | str, job_id: str, roots: list[str]) -> dict:
        return self.post("/recipe/stamp", {"path": str(path), "recipe": self.h3_entry(), "approved_roots": roots, "job_id": job_id}).json()

    def test_a_default_folder_v4_take_is_stamped_in_its_sidecar_without_its_folder_approved(self) -> None:
        downloads = self.dir / "Downloads"
        clip = self.clip(downloads)
        stills = self.dir / "stills"
        stills.mkdir()
        self.v4_take(_UNDASHED, clip)
        before = clip.read_bytes()
        p1, p2 = self.patched(_Ops({_UNDASHED: clip}))
        with p1, p2:
            first = self.stamp(clip, _UNDASHED, [str(stills)])
            again = self.stamp(clip, _UNDASHED, [str(stills)])
            read = self.post("/recipe/read", {"path": str(clip), "approved_roots": [str(downloads)]}).json()
        self.assertTrue(first.get("stamped"), first)
        self.assertEqual(again.get("stamped"), True, "a second stamp of the same take is idempotent")
        self.assertEqual(clip.read_bytes(), before, "the published bytes stay what the private record verifies")
        sidecar = json.loads(clip.with_suffix(".flux3.json").read_text(encoding="utf-8"))
        self.assertEqual((sidecar["schema"], sidecar["job_id"], sidecar["provider_job_id"]), ("studio.recipe/1", _UNDASHED, "00c569a4-prompt"))
        self.assertEqual(sidecar["source_media_sha256"], hashlib.sha256(before).hexdigest())
        self.assertEqual(sidecar["prompt"], "the cabin at night")
        self.assertNotIn(str(self.dir), json.dumps(sidecar), "no local path in the recipe")
        self.assertEqual(sorted(p.name for p in downloads.iterdir()), ["video-1.flux3.json", "video-1.mp4"])
        self.assertEqual(read["recipe"]["job_id"], _UNDASHED)
        self.assertEqual(read["normalized_recipe"]["prompt"] if "prompt" in (read["normalized_recipe"] or {}) else "the cabin at night", "the cabin at night")

    def test_a_v4_stamp_writes_only_the_takes_own_file(self) -> None:
        downloads = self.dir / "Downloads"
        clip = self.clip(downloads)
        other = self.clip(self.dir / "elsewhere", "other.mp4")
        self.v4_take(_UNDASHED, clip)
        p1, p2 = self.patched(_Ops({_UNDASHED: clip}))
        with p1, p2:
            wrong_file = self.stamp(other, _UNDASHED, [str(other.parent)])
            unknown = self.stamp(other, "studio:" + "4" * 32, [])
        self.assertFalse(wrong_file.get("stamped", False))
        self.assertIn("not this take's file", wrong_file["error"])
        self.assertFalse(unknown.get("stamped", False), "an unknown job keeps the approved-root rule")
        self.assertIn("approved root", unknown["error"])
        self.assertEqual(sorted(p.name for p in other.parent.iterdir()), ["other.mp4"])
        self.assertFalse(clip.with_suffix(".flux3.json").exists())

    def test_an_unfinished_v4_take_is_not_stamped(self) -> None:
        clip = self.clip(self.dir / "Downloads")
        self.v4_take(_UNDASHED, clip, ready=False)
        p1, p2 = self.patched(_Ops({_UNDASHED: clip}))
        with p1, p2:
            body = self.stamp(clip, _UNDASHED, [])
        self.assertFalse(body.get("stamped", False))
        self.assertIn("no finished file", body["error"])
        self.assertFalse(clip.with_suffix(".flux3.json").exists())


if __name__ == "__main__":
    unittest.main()
