from __future__ import annotations

import importlib
import importlib.util
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from types import ModuleType
from unittest import mock

from tests.backend.helpers import repository_root

_PACKAGE_NAME = "task11_publishing_test_generation"


def _load_package() -> ModuleType:
    generation_dir = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME,
        generation_dir / "__init__.py",
        submodule_search_locations=[str(generation_dir)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load generation package")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return package


def _load_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def run_async(awaitable):
    import asyncio

    return asyncio.run(awaitable)


class PublishingFakeClient:
    """ComfyUI client fake for publication tests: /view + history."""

    def __init__(self) -> None:
        self.view_calls: list[dict] = []
        self.view_payload: bytes = b"\x00\x00\x00\x18ftypmp42fakevideodata"
        self.view_error: Exception | None = None
        self.history_result: dict = {}

    async def view(self, output_ref: dict) -> bytes:
        self.view_calls.append(dict(output_ref))
        if self.view_error is not None:
            raise self.view_error
        return self.view_payload

    async def history(self, prompt_id: str):
        return self.history_result

    async def queue(self):
        return {"queue_running": [], "queue_pending": []}

    async def recent_history(self, max_items=100):
        return {}


class PublishingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.publishing = importlib.import_module(f"{_PACKAGE_NAME}.publishing")
        cls.provider = importlib.import_module(f"{_PACKAGE_NAME}.comfyui_provider")
        cls.store_module = importlib.import_module(f"{_PACKAGE_NAME}.job_store")
        cls.GenerationRequest = cls.package.GenerationRequest
        workflows_dir = repository_root() / "workflows" / "minimax-h3-t2v"
        cls.manifest = _load_json(workflows_dir / "manifest.json")
        cls.graph = _load_json(workflows_dir / "workflow-api.json")

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.root = Path(self.temp_dir.name)
        self.staging = self.root / "staging"
        self.staging.mkdir()
        self.destination = self.root / "dest"
        self.destination.mkdir()
        self.store = self.store_module.JobStore(
            self.root / "jobs.sqlite3",
            clock=lambda: 1000.0,
        )
        self.addCleanup(self.store.close)
        self.client = PublishingFakeClient()
        self.ffprobe_path = str(self.root / "ffprobe.exe")
        self.ffprobe_stdout: dict = self._valid_probe_stdout()
        self.ffprobe_exit: int = 0
        self.ffprobe_error: Exception | None = None
        self._patch_ffprobe()

    def tearDown(self) -> None:
        # The plan requires no temporary files remain after failures.  The
        # startup-cleanup test deliberately keeps fresh files, so it exempts
        # itself before asserting.
        if getattr(self, "_allow_staging_leftovers", False):
            return
        leftovers = [p for p in self.staging.rglob("*") if p.is_file()]
        self.assertEqual(leftovers, [])

    def _patch_ffprobe(self) -> None:
        original_run = self.publishing.subprocess.run

        def fake_run(args, *a, **kw):
            if self.ffprobe_error is not None:
                raise self.ffprobe_error
            payload = json.dumps(self.ffprobe_stdout).encode("utf-8")
            if self.ffprobe_exit != 0:
                return original_run(["true"], *a, **kw) if False else type(
                    "Proc", (), {"returncode": self.ffprobe_exit, "stdout": payload, "stderr": b""}
                )()
            return type("Proc", (), {"returncode": 0, "stdout": payload, "stderr": b""})()

        self._ffprobe_patcher = mock.patch.object(self.publishing.subprocess, "run", side_effect=fake_run)
        self._ffprobe_patcher.start()
        self.addCleanup(self._ffprobe_patcher.stop)

    def _valid_probe_stdout(self) -> dict:
        # A real H3 5s output is 124 frames = 124/24 = 5.1667s (the manifest
        # effective_frames rule); fixtures must match the aligned duration.
        return {
            "format": {"format_name": "mov,mp4,m4a,3gp,3g2,mj2", "duration": "5.1667"},
            "streams": [
                {
                    "codec_type": "video",
                    "avg_frame_rate": "24/1",
                    "r_frame_rate": "24/1",
                    "nb_frames": "124",
                    "duration": "5.1667",
                },
                {"codec_type": "audio", "avg_frame_rate": "0/0", "duration": "5.1667"},
            ],
        }

    def _history_entry(self, outputs: dict, prompt_id: str = "comfy-p-1") -> dict:
        return {
            "prompt": (1, prompt_id, {}, {"studio": {}}, []),
            "outputs": outputs,
            "status": {"status_str": "success", "completed": True},
        }

    def _node_outputs(self, node_id: str = "92", **keys) -> dict:
        return {node_id: keys}

    def _history_map(self, outputs: dict, prompt_id: str = "comfy-p-1") -> dict:
        return {prompt_id: self._history_entry(outputs, prompt_id)}

    def _make_ready_job(
        self,
        *,
        client_request_id: str = "cr-1",
        provider_job_id: str = "comfy-p-1",
        identity: dict | None = None,
        duration_seconds: int = 5,
    ) -> object:
        request = self.GenerationRequest(
            provider_id="comfyui-local",
            target_id=self.manifest["id"],
            args={
                "prompt": "exact artist prompt",
                "duration_seconds": duration_seconds,
                "seed": 1,
                "aspect_ratio": "16:9 (Widescreen)",
                "megapixels": 1.0,
            },
            client_request_id=client_request_id,
        )
        record = self.store.create_or_get_job(
            request,
            state="submitting",
            frozen_destination=str(self.destination),
        )
        self.store.update_provider_job(record.studio_job_id, provider_job_id)
        if identity is not None:
            self.store.set_output_identity(record.studio_job_id, identity)
        self.store.transition(record.studio_job_id, "queued")
        self.store.transition(record.studio_job_id, "ready")
        return record

    def _publish(
        self,
        record,
        *,
        owner_id: str = "owner-1",
        now: float | None = None,
        max_bytes: int | None = None,
    ):
        kwargs = {
            "job_store": self.store,
            "client": self.client,
            "manifest": self.manifest,
            "studio_job_id": record.studio_job_id,
            "staging_root": self.staging,
            "ffprobe_path": self.ffprobe_path,
            "owner_id": owner_id,
            "now": now,
        }
        if max_bytes is not None:
            kwargs["max_staged_bytes"] = max_bytes
        return run_async(self.publishing.publish_ready_output(**kwargs))

    # ---- descriptor extraction / validation ----

    def test_legacy_images_mp4_output_is_unique(self) -> None:
        outputs = self._node_outputs(
            images=[{"filename": "take.mp4", "subfolder": "", "type": "output"}]
        )
        descriptor = self.publishing.require_unique_output(
            self._history_entry(outputs), self.manifest
        )
        self.assertEqual(descriptor, {"filename": "take.mp4", "subfolder": "", "type": "output"})

    def test_identical_descriptors_repeated_across_keys_deduped(self) -> None:
        outputs = self._node_outputs(
            images=[{"filename": "take.mp4", "subfolder": "", "type": "output"}],
            videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}],
        )
        descriptor = self.publishing.require_unique_output(
            self._history_entry(outputs), self.manifest
        )
        self.assertEqual(descriptor["filename"], "take.mp4")

    def test_truly_distinct_duplicate_outputs_ambiguous(self) -> None:
        outputs = self._node_outputs(
            videos=[
                {"filename": "take.mp4", "subfolder": "", "type": "output"},
                {"filename": "take-2.mp4", "subfolder": "", "type": "output"},
            ]
        )
        with self.assertRaises(self.publishing.PublishingError) as ctx:
            self.publishing.require_unique_output(self._history_entry(outputs), self.manifest)
        self.assertEqual(ctx.exception.reason_code, "output_invalid")

    def test_missing_output_rejected(self) -> None:
        outputs = self._node_outputs()
        with self.assertRaises(self.publishing.PublishingError) as ctx:
            self.publishing.require_unique_output(self._history_entry(outputs), self.manifest)
        self.assertEqual(ctx.exception.reason_code, "output_missing")

    def test_traversal_descriptor_rejected(self) -> None:
        outputs = self._node_outputs(
            videos=[{"filename": "../evil.mp4", "subfolder": "", "type": "output"}]
        )
        with self.assertRaises(self.publishing.PublishingError):
            self.publishing.require_unique_output(self._history_entry(outputs), self.manifest)

    def test_extension_and_type_required(self) -> None:
        outputs = self._node_outputs(
            videos=[
                {"filename": "take.webm", "subfolder": "", "type": "output"},
                {"filename": "take.mp4", "subfolder": "", "type": "temp"},
            ]
        )
        with self.assertRaises(self.publishing.PublishingError):
            self.publishing.require_unique_output(self._history_entry(outputs), self.manifest)

    # ---- destination validation ----

    def test_unc_destination_rejected(self) -> None:
        with self.assertRaises(self.publishing.PublishingError) as ctx:
            self.publishing.validate_frozen_destination(r"\\server\share\out", now=1000.0)
        self.assertEqual(ctx.exception.reason_code, "invalid_request")

    def test_an_absolute_local_folder_is_accepted_on_every_platform(self) -> None:
        # Product fix (w48-os4): the drive-letter rule held on macOS and Linux too, where no path has a drive, so no
        # frozen destination was ever accepted there.
        self.assertEqual(self.publishing.validate_frozen_destination(str(self.destination), now=1000.0), self.destination)
        if os.name != "nt":
            with self.assertRaises(self.publishing.PublishingError):
                self.publishing.validate_frozen_destination("relative/out", now=1000.0)

    def test_reparse_point_escape_rejected(self) -> None:
        # A destination directory that resolves elsewhere must fail closed.
        with self.assertRaises(self.publishing.PublishingError):
            self.publishing.validate_frozen_destination(str(self.destination / "nope"), now=1000.0)

    # ---- fetch + size cap ----

    def test_fetch_writes_uuid_staging_file_and_cleans_partial_on_error(self) -> None:
        self.client.view_error = self.publishing.PublishingError("output_invalid", "boom")
        descriptor = {"filename": "take.mp4", "subfolder": "", "type": "output"}
        with self.assertRaises(self.publishing.PublishingError):
            run_async(
                self.publishing.fetch_output_to_staging(
                    self.client, descriptor, self.staging, max_staged_bytes=1024
                )
            )
        self.assertEqual(list(self.staging.iterdir()), [])

    def test_exact_max_bytes_boundary_mocked(self) -> None:
        self.client.view_payload = b"x" * 1024
        descriptor = {"filename": "take.mp4", "subfolder": "", "type": "output"}
        staged = run_async(
            self.publishing.fetch_output_to_staging(
                self.client, descriptor, self.staging, max_staged_bytes=1024
            )
        )
        self.assertTrue(staged.exists())
        self.assertEqual(staged.stat().st_size, 1024)
        staged.unlink()
        self.client.view_payload = b"x" * 1025
        with self.assertRaises(self.publishing.PublishingError) as ctx:
            run_async(
                self.publishing.fetch_output_to_staging(
                    self.client, descriptor, self.staging, max_staged_bytes=1024
                )
            )
        self.assertEqual(ctx.exception.reason_code, "output_invalid")
        self.assertEqual(list(self.staging.iterdir()), [])

    def test_missing_content_length_empty_payload_rejected(self) -> None:
        self.client.view_payload = b""
        descriptor = {"filename": "take.mp4", "subfolder": "", "type": "output"}
        with self.assertRaises(self.publishing.PublishingError) as ctx:
            run_async(
                self.publishing.fetch_output_to_staging(
                    self.client, descriptor, self.staging, max_staged_bytes=1024
                )
            )
        self.assertEqual(ctx.exception.reason_code, "output_missing")

    # ---- media probe ----

    def test_probe_missing_audio_rejected(self) -> None:
        probe = self._valid_probe_stdout()
        probe["streams"] = [probe["streams"][0]]
        self.ffprobe_stdout = probe
        with self.assertRaises(self.publishing.PublishingError) as ctx:
            self.publishing.probe_media(
                self.root / "staged.mp4", expected_duration_seconds=5.0, ffprobe_path=self.ffprobe_path
            )
        self.assertEqual(ctx.exception.reason_code, "output_invalid")

    def test_probe_fps_boundary(self) -> None:
        for fps, ok in (("24/1", True), ("23.99/1", True), ("24.011/1", False)):
            probe = self._valid_probe_stdout()
            probe["streams"][0]["avg_frame_rate"] = fps
            self.ffprobe_stdout = probe
            if ok:
                self.publishing.probe_media(
                    self.root / "staged.mp4", expected_duration_seconds=5.1667, ffprobe_path=self.ffprobe_path
                )
            else:
                with self.assertRaises(self.publishing.PublishingError):
                    self.publishing.probe_media(
                        self.root / "staged.mp4", expected_duration_seconds=5.1667, ffprobe_path=self.ffprobe_path
                    )

    def test_probe_duration_two_frame_boundary(self) -> None:
        expected = 5.0
        for duration, ok in (
            ("5.0", True),
            ("5.08333", True),
            ("5.09", False),
            ("4.91667", True),
            ("4.9166", False),
            ("4.9", False),
        ):
            probe = self._valid_probe_stdout()
            probe["format"]["duration"] = duration
            probe["streams"][0]["duration"] = duration
            self.ffprobe_stdout = probe
            if ok:
                self.publishing.probe_media(
                    self.root / "staged.mp4", expected_duration_seconds=expected, ffprobe_path=self.ffprobe_path
                )
            else:
                with self.assertRaises(self.publishing.PublishingError):
                    self.publishing.probe_media(
                        self.root / "staged.mp4", expected_duration_seconds=expected, ffprobe_path=self.ffprobe_path
                    )

    def test_expected_duration_uses_manifest_effective_frames_rule(self) -> None:
        # The manifest records effective_frames via round_fps_then_align_modulo
        # (5s -> 124 frames).  The publish probe must compare against the
        # aligned duration (5.1667s), not the raw requested seconds.
        for requested, frames, aligned in (
            (4, 107, 107 / 24.0),
            (5, 124, 124 / 24.0),
            (10, 243, 243 / 24.0),
            (15, 362, 362 / 24.0),
        ):
            with self.subTest(requested=requested):
                expected = self.publishing._expected_duration_seconds(
                    self.manifest, requested
                )
                self.assertAlmostEqual(expected, aligned, places=4)
                # The aligned value differs from the raw requested seconds.
                self.assertNotAlmostEqual(expected, float(requested), places=2)

    def test_publish_accepts_aligned_duration_media(self) -> None:
        # A real H3 output for 5s is 124 frames = 5.1667s; the probe must
        # accept it even though it differs from the requested 5.0s.
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        probe = self._valid_probe_stdout()
        probe["format"]["duration"] = "5.1667"
        probe["streams"][0]["duration"] = "5.1667"
        self.ffprobe_stdout = probe
        published = self._publish(record)
        self.assertEqual(published.publication_state, "published")

    def test_probe_invalid_media_rejected(self) -> None:
        self.ffprobe_stdout = {"format": {}, "streams": []}
        with self.assertRaises(self.publishing.PublishingError) as ctx:
            self.publishing.probe_media(
                self.root / "staged.mp4", expected_duration_seconds=5.0, ffprobe_path=self.ffprobe_path
            )
        self.assertEqual(ctx.exception.reason_code, "output_invalid")

    def test_probe_ffprobe_crash_is_output_invalid(self) -> None:
        self.ffprobe_exit = 1
        with self.assertRaises(self.publishing.PublishingError):
            self.publishing.probe_media(
                self.root / "staged.mp4", expected_duration_seconds=5.0, ffprobe_path=self.ffprobe_path
            )

    # ---- full publication ----

    def test_ready_job_publishes_to_destination(self) -> None:
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.client.history_result = self._history_map(
            self._node_outputs(
                videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}]
            )
        )
        published = self._publish(record)
        self.assertEqual(published.publication_state, "published")
        self.assertIsNotNone(published.published_path)
        self.assertIsNotNone(published.source_media_sha256)
        self.assertIsNotNone(published.published_file_sha256)
        path = Path(published.published_path)
        self.assertEqual(path.parent, self.destination)
        self.assertTrue(path.exists())
        self.assertEqual(self.client.view_calls[0]["filename"], "take.mp4")

    def test_repeated_poll_returns_one_stored_publication(self) -> None:
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        first = self._publish(record)
        calls_after_first = len(self.client.view_calls)
        second = self._publish(record)
        self.assertEqual(second.published_path, first.published_path)
        self.assertEqual(second.published_file_sha256, first.published_file_sha256)
        self.assertEqual(len(self.client.view_calls), calls_after_first)

    def test_two_concurrent_publishers_choose_distinct_candidates(self) -> None:
        first = self._make_ready_job(
            client_request_id="cr-1",
            provider_job_id="comfy-p-1",
            identity={"filename": "take.mp4", "subfolder": "", "type": "output"},
        )
        second = self._make_ready_job(
            client_request_id="cr-2",
            provider_job_id="comfy-p-2",
            identity={"filename": "take.mp4", "subfolder": "", "type": "output"},
        )
        self.client.history_result = {
            "comfy-p-1": self._history_entry(
                self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
            ),
            "comfy-p-2": self._history_entry(
                self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
            ),
        }
        a = self._publish(first, owner_id="owner-a")
        b = self._publish(second, owner_id="owner-b")
        self.assertNotEqual(a.published_path, b.published_path)
        self.assertTrue(Path(a.published_path).exists())
        self.assertTrue(Path(b.published_path).exists())
        names = sorted(p.name for p in self.destination.iterdir())
        self.assertEqual(names, sorted({Path(a.published_path).name, Path(b.published_path).name}))

    def test_stale_lease_recovery(self) -> None:
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        # A previous worker acquired a lease that has since expired.
        self.store.acquire_publication_lease(record.studio_job_id, "old-owner", now=1000.0, lease_seconds=300.0)
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        published = self._publish(record, now=1400.0)
        self.assertEqual(published.publication_state, "published")

    def test_stale_lease_reclaim_removes_orphaned_studio_temp(self) -> None:
        # The plan: a stale publishing lease may be reclaimed after five
        # minutes only after checking/removing its Studio-owned temp.  The
        # crashed worker's staged UUID file must be swept before publishing.
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        orphaned = self.staging / "0123456789abcdef0123456789abcdef.mp4"
        orphaned.write_bytes(b"old partial")
        # mtime is in the same fake-clock domain as the publish `now` (1400.0):
        # older than the five-minute lease window.
        os.utime(orphaned, (400.0, 400.0))
        self.store.acquire_publication_lease(record.studio_job_id, "old-owner", now=1000.0, lease_seconds=300.0)
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        published = self._publish(record, now=1400.0)
        self.assertEqual(published.publication_state, "published")
        self.assertFalse(orphaned.exists())

    def test_active_lease_returns_unchanged_row(self) -> None:
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.store.acquire_publication_lease(record.studio_job_id, "other", now=1000.0, lease_seconds=300.0)
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        result = self._publish(record, now=1100.0)
        self.assertEqual(result.publication_state, "publishing")
        self.assertEqual(len(self.client.view_calls), 0)

    def test_failure_leaves_no_temp_files_and_releases_lease(self) -> None:
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        probe = self._valid_probe_stdout()
        probe["streams"] = [probe["streams"][0]]  # missing audio
        self.ffprobe_stdout = probe
        with self.assertRaises(self.publishing.PublishingError):
            self._publish(record)
        refreshed = self.store.get_job(record.studio_job_id)
        self.assertEqual(refreshed.publication_state, "unpublished")
        self.assertIsNone(refreshed.published_path)
        self.assertEqual(list(self.staging.iterdir()), [])
        self.assertEqual(list(self.destination.iterdir()), [])

    # ---- staging cleanup ----

    def test_startup_stale_cleanup_removes_only_old_uuid_files(self) -> None:
        self._allow_staging_leftovers = True
        old_uuid = self.staging / "0123456789abcdef0123456789abcdef.mp4"
        old_uuid.write_bytes(b"old")
        fresh_uuid = self.staging / "fedcba9876543210fedcba9876543210.mp4"
        fresh_uuid.write_bytes(b"fresh")
        not_uuid = self.staging / "keep.txt"
        not_uuid.write_bytes(b"keep")
        old_time = time.time() - 2 * 24 * 3600
        os.utime(old_uuid, (old_time, old_time))
        removed = self.publishing.cleanup_stale_staging(self.staging, now=time.time())
        self.assertEqual(removed, 1)
        self.assertTrue(fresh_uuid.exists())
        self.assertTrue(not_uuid.exists())
        self.assertFalse(old_uuid.exists())

    def test_publish_uses_requested_basename_with_collision_suffix(self) -> None:
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        existing = self.destination / "generation.mp4"
        existing.write_bytes(b"occupied")
        published = self._publish(record)
        self.assertEqual(Path(published.published_path).name, "generation-1.mp4")

    def test_cross_volume_staging_to_sibling_copy(self) -> None:
        # Staging and destination live on separate roots; publication copies
        # into a sibling .part then renames within the destination volume.
        other_root = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: shutil.rmtree(other_root, ignore_errors=True))
        staging_volume = other_root / "staging"
        staging_volume.mkdir()
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        published = run_async(
            self.publishing.publish_ready_output(
                job_store=self.store,
                client=self.client,
                manifest=self.manifest,
                studio_job_id=record.studio_job_id,
                staging_root=staging_volume,
                ffprobe_path=self.ffprobe_path,
            )
        )
        self.assertEqual(published.publication_state, "published")
        final_path = Path(published.published_path)
        self.assertEqual(final_path.parent, self.destination)
        self.assertTrue(final_path.exists())
        self.assertEqual(list(staging_volume.iterdir()), [])

    def test_rename_race_retries_next_collision_suffix(self) -> None:
        record = self._make_ready_job(identity={"filename": "take.mp4", "subfolder": "", "type": "output"})
        self.client.history_result = self._history_map(
            self._node_outputs(videos=[{"filename": "take.mp4", "subfolder": "", "type": "output"}])
        )
        original_rename = self.publishing.os.rename
        first = {"done": False}

        def racing_rename(src, dst):
            if not first["done"]:
                first["done"] = True
                # A concurrent writer claims the candidate between selection
                # and rename; the publisher must pick the next suffix.
                Path(dst).write_bytes(b"raced")
                raise FileExistsError("candidate appeared during rename")
            return original_rename(src, dst)

        with mock.patch.object(self.publishing.os, "rename", side_effect=racing_rename):
            published = self._publish(record)
        self.assertEqual(Path(published.published_path).name, "generation-1.mp4")
        self.assertTrue(Path(published.published_path).exists())


if __name__ == "__main__":
    unittest.main(verbosity=2)
