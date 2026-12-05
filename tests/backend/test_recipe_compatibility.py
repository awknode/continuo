from __future__ import annotations

import asyncio
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api

# ffmpeg and ffprobe from FFMPEG_PATH / PATH (helpers.ffmpeg_path), not a fixed Windows folder.
_FFMPEG = str(ffmpeg_path())
_FFPROBE = str(Path(_FFMPEG).with_name("ffprobe" + Path(_FFMPEG).suffix))


def run_async(awaitable):
    return asyncio.run(awaitable)


def _probe_json(path: Path) -> dict:
    import subprocess

    result = subprocess.run(
        [_FFPROBE, "-v", "error", "-show_entries", "format_tags", "-of", "json", str(path)],
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    return json.loads(result.stdout)


def _write_native_comfy_tags(path: Path, workflow: str, prompt: str) -> None:
    import os
    import subprocess

    tagged = path.with_name(f".{path.stem}.native-comfy{path.suffix}")
    subprocess.run(
        [
            _FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(path),
            "-map",
            "0",
            "-map_metadata",
            "0",
            "-c",
            "copy",
            "-metadata",
            f"workflow={workflow}",
            "-metadata",
            f"prompt={prompt}",
            "-movflags",
            "use_metadata_tags",
            str(tagged),
        ],
        check=True,
        capture_output=True,
    )
    os.replace(tagged, path)


def _add_second_audio_stream(path: Path) -> None:
    import os
    import subprocess

    expanded = path.with_name(f".{path.stem}.multi-stream{path.suffix}")
    subprocess.run(
        [
            _FFMPEG,
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(path),
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=mono",
            "-t",
            "0.5",
            "-map",
            "0:v:0",
            "-map",
            "0:a:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            str(expanded),
        ],
        check=True,
        capture_output=True,
    )
    os.replace(expanded, path)


class RecipeCompatibilityTests(unittest.TestCase):
    """Task 15: provider-neutral provenance while preserving FLUX recipes."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.dir = Path(self.tempdir.name)
        self.environment = mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.dir / "local-app-data")})
        self.environment.start()
        # A minimal but real MP4 that ffmpeg can remux without changing
        # duration or stream count.
        self.mp4 = self._make_mp4("sample.mp4")

    def tearDown(self) -> None:
        self.environment.stop()
        self.tempdir.cleanup()

    def _make_mp4(self, name: str) -> Path:
        import subprocess

        target = self.dir / name
        subprocess.run(
            [
                _FFMPEG,
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=64x64:d=0.5",
                "-f",
                "lavfi",
                "-i",
                "anullsrc=r=44100:cl=stereo",
                "-t",
                "0.5",
                "-c:v",
                "libx264",
                "-c:a",
                "aac",
                "-pix_fmt",
                "yuv420p",
                str(target),
            ],
            check=True,
            capture_output=True,
        )
        return target

    def _h3_entry(self, prompt: str = "exact artist prompt", **overrides: object) -> dict:
        # The real renderer wire format: the frozen H3 entry carries absolute
        # local folder/saveTo paths plus the submitted slot values.
        return {
            "mode": "text_to_video",
            "args": {
                "prompt": prompt,
                "duration_seconds": 5,
                "seed": 7,
                "aspect_ratio": "16:9 (Widescreen)",
                "megapixels": 1,
            },
            "providerId": "comfyui-local",
            "targetId": "minimax-h3-t2v",
            "clientRequestId": "uuid-123",
            "folder": str(self.dir / "out"),
            "saveTo": str(self.dir / "out" / "take.mp4"),
            **overrides,
        }

    # -- old schema still reads ---------------------------------------------

    def test_legacy_flux_recipe_reads_and_round_trips(self) -> None:
        entry = {
            "mode": "text_to_video",
            "args": {"prompt": "a lighthouse at dusk", "duration": 5},
            "providerId": "flux3-managed",
            "targetId": "text-to-video",
        }
        envelope = self.api._recipe_envelope(entry, job_id="job-legacy")
        self.assertEqual(envelope["schema"], "flux3.recipe/2")
        self.assertEqual(envelope["job_id"], "job-legacy")
        self.assertEqual(envelope["entry"]["args"]["prompt"], "a lighthouse at dusk")

    def test_reader_returns_recipe_and_normalized_projection(self) -> None:
        entry = self._h3_entry()
        envelope = self.api._recipe_envelope(entry, job_id="job-h3")
        sidecar = self.api.write_recipe_sidecar(self.mp4, envelope)
        result = self.api._read_json(sidecar)
        self.assertIsNotNone(result)
        self.assertEqual(result["schema"], "studio.recipe/1")

    # -- new H3 stamp matches section 3.8 -----------------------------------

    def test_h3_envelope_embeds_provider_neutral_schema_and_identity(self) -> None:
        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="studio:<uuid>")
        self.assertEqual(envelope["schema"], "studio.recipe/1")
        self.assertEqual(envelope["provider_id"], "comfyui-local")
        self.assertEqual(envelope["target_id"], "minimax-h3-t2v")
        self.assertEqual(envelope["job_id"], "studio:<uuid>")
        self.assertNotIn("provider_job_id", envelope)
        self.assertEqual(envelope["entry"]["args"]["prompt"], "exact artist prompt")
        self.assertIn("workflow_api_hash", envelope)
        self.assertIn("editor_template_hash", envelope)
        # Collision-safe identity: basename, never an absolute user path.
        serialized = json.dumps(envelope)
        self.assertNotIn(str(self.dir), serialized)
        self.assertNotIn("folder", envelope["entry"])
        self.assertNotIn("saveTo", envelope["entry"])
        self.assertEqual(envelope["asset_identity"], "take.mp4")

    def test_effective_frames_computed_from_manifest_rule(self) -> None:
        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-h3")
        # 5s at 24fps, aligned by round_fps_then_align_modulo (min 5, mod 17,
        # remainder 5): base = max(5, round(120)) = 120; 120 + ((5-120)%17) = 124.
        self.assertEqual(envelope["effective_frames"], 124)

    def test_stamped_file_embeds_provenance_without_absolute_paths(self) -> None:
        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-h3")
        self.api._stamp_file(self.mp4, envelope)
        payload = _probe_json(self.mp4)
        comment = json.loads(payload["format"]["tags"]["comment"])
        self.assertEqual(comment["schema"], "studio.recipe/1")
        serialized = json.dumps(comment)
        self.assertNotIn(str(self.dir), serialized)
        self.assertNotIn("folder", comment["entry"])
        self.assertNotIn("saveTo", comment["entry"])

    def test_stamp_preserves_native_comfy_workflow_and_prompt_metadata(self) -> None:
        workflow = json.dumps(
            {"nodes": [{"id": 92, "title": "Café — 节点"}]},
            ensure_ascii=False,
            separators=(",", ":"),
        )
        prompt = json.dumps(
            {
                "92": {
                    "class_type": "VHS_VideoCombine",
                    "inputs": {"text": "exact prompt\nline 2"},
                }
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
        _add_second_audio_stream(self.mp4)
        _write_native_comfy_tags(self.mp4, workflow, prompt)
        native_tags = _probe_json(self.mp4)["format"]["tags"]
        before_media = self.api.probe_media(self.mp4)
        self.assertEqual(before_media["stream_count"], 3)
        self.assertEqual(native_tags["workflow"], workflow)
        self.assertEqual(native_tags["prompt"], prompt)

        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-native-metadata")
        self.api._stamp_file(self.mp4, envelope)

        stamped_tags = _probe_json(self.mp4)["format"]["tags"]
        after_media = self.api.probe_media(self.mp4)
        self.assertEqual(after_media["stream_count"], before_media["stream_count"])
        self.assertEqual(stamped_tags.get("workflow"), workflow)
        self.assertEqual(stamped_tags.get("prompt"), prompt)
        self.assertEqual(json.loads(stamped_tags["comment"])["schema"], "studio.recipe/1")

    def test_stamp_keeps_original_when_ffmpeg_silently_drops_native_comfy_metadata(self) -> None:
        workflow = '{"nodes":[{"id":92}]}'
        prompt = '{"92":{"class_type":"VHS_VideoCombine"}}'
        _write_native_comfy_tags(self.mp4, workflow, prompt)
        original = self.mp4.read_bytes()
        real_run = self.api._run

        def lossy_stamp(command, **kwargs):
            rewritten = list(command)
            if command and str(command[0]) == str(self.api.FFMPEG_PATH) and any(
                isinstance(value, str) and value.startswith("comment=") for value in command
            ):
                for option in ("-map_metadata", "-movflags"):
                    index = rewritten.index(option)
                    del rewritten[index : index + 2]
            return real_run(rewritten, **kwargs)

        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-lossy-metadata")
        with mock.patch.object(self.api, "_run", side_effect=lossy_stamp):
            with self.assertRaisesRegex(self.api.RecipeError, "native ComfyUI metadata"):
                self.api._stamp_file(self.mp4, envelope)

        self.assertEqual(self.mp4.read_bytes(), original)
        tags = _probe_json(self.mp4)["format"]["tags"]
        self.assertEqual(tags.get("workflow"), workflow)
        self.assertEqual(tags.get("prompt"), prompt)

    def test_stamp_command_explicitly_maps_all_streams_and_global_metadata(self) -> None:
        real_run = self.api._run
        stamp_commands = []

        def record_stamp(command, **kwargs):
            if command and str(command[0]) == str(self.api.FFMPEG_PATH) and any(
                isinstance(value, str) and value.startswith("comment=") for value in command
            ):
                stamp_commands.append(list(command))
            return real_run(command, **kwargs)

        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-command-contract")
        with mock.patch.object(self.api, "_run", side_effect=record_stamp):
            self.api._stamp_file(self.mp4, envelope)

        self.assertEqual(len(stamp_commands), 1)
        command = stamp_commands[0]
        self.assertEqual(command[command.index("-map") + 1], "0")
        self.assertEqual(command[command.index("-map_metadata") + 1], "0")
        self.assertEqual(command[command.index("-movflags") + 1], "use_metadata_tags")

    def test_stamp_rejects_malformed_post_remux_tag_shape_before_replace(self) -> None:
        import subprocess

        original = self.mp4.read_bytes()
        real_run = self.api._run

        def malformed_post_probe(command, **kwargs):
            is_native_probe = "format_tags=workflow,prompt" in command
            is_temporary = command and ".flux3-stamp-" in str(command[-1])
            if is_native_probe and is_temporary:
                return subprocess.CompletedProcess(command, 0, '{"format":{"tags":[]}}', "")
            return real_run(command, **kwargs)

        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-malformed-metadata")
        with mock.patch.object(self.api, "_run", side_effect=malformed_post_probe):
            with self.assertRaisesRegex(self.api.RecipeError, "native ComfyUI metadata"):
                self.api._stamp_file(self.mp4, envelope)

        self.assertEqual(self.mp4.read_bytes(), original)

    def test_native_comfy_metadata_reader_rejects_non_string_present_values(self) -> None:
        import subprocess

        for malformed_tags in ({"workflow": []}, {"prompt": None}):
            with self.subTest(tags=malformed_tags), mock.patch.object(
                self.api,
                "_run",
                return_value=subprocess.CompletedProcess(
                    [],
                    0,
                    json.dumps({"format": {"tags": malformed_tags}}),
                    "",
                ),
            ):
                with self.assertRaisesRegex(self.api.RecipeError, "native ComfyUI metadata"):
                    self.api._read_native_comfy_metadata(self.mp4)

    def test_stamp_maps_pre_remux_metadata_decode_failure_to_recipe_error(self) -> None:
        original = self.mp4.read_bytes()
        real_run = self.api._run

        def undecodable_source_probe(command, **kwargs):
            if "format_tags=workflow,prompt" in command and command[-1] == str(self.mp4):
                raise UnicodeDecodeError("utf-8", b"\xff", 0, 1, "invalid start byte")
            return real_run(command, **kwargs)

        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-source-decode")
        with mock.patch.object(self.api, "_run", side_effect=undecodable_source_probe):
            with self.assertRaisesRegex(self.api.RecipeError, "native ComfyUI metadata"):
                self.api._stamp_file(self.mp4, envelope)

        self.assertEqual(self.mp4.read_bytes(), original)
        self.assertEqual(list(self.dir.glob(".sample.flux3-stamp-*.mp4")), [])

    def test_stamp_maps_post_remux_metadata_decode_failure_to_recipe_error(self) -> None:
        original = self.mp4.read_bytes()
        real_run = self.api._run

        def undecodable_temporary_probe(command, **kwargs):
            is_native_probe = "format_tags=workflow,prompt" in command
            is_temporary = command and ".flux3-stamp-" in str(command[-1])
            if is_native_probe and is_temporary:
                raise UnicodeDecodeError("utf-8", b"\xff", 0, 1, "invalid start byte")
            return real_run(command, **kwargs)

        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-output-decode")
        with mock.patch.object(self.api, "_run", side_effect=undecodable_temporary_probe):
            with self.assertRaisesRegex(self.api.RecipeError, "native ComfyUI metadata"):
                self.api._stamp_file(self.mp4, envelope)

        self.assertEqual(self.mp4.read_bytes(), original)
        self.assertEqual(list(self.dir.glob(".sample.flux3-stamp-*.mp4")), [])

    def test_lineage_parent_never_embeds_absolute_paths(self) -> None:
        # A continuation-lineage parent carries absolute source/prepared
        # paths in the renderer wire format; the embedded stamp must drop
        # them while keeping safe lineage fields.
        entry = self._h3_entry()
        entry["parent"] = {
            "method": "continuation",
            "source_path": str(self.dir / "src.mp4"),
            "prepared_path": str(self.dir / "prepared.mp4"),
            "prepared_sha256": "f" * 64,
            "trim": {"start": 0.0, "end": 5.0},
        }
        envelope = self.api._recipe_envelope(entry, job_id="job-parent")
        parent = envelope["parent"]
        self.assertIsNotNone(parent)
        serialized = json.dumps(envelope)
        self.assertNotIn(str(self.dir), serialized)
        self.assertNotIn("source_path", parent)
        self.assertNotIn("prepared_path", parent)
        self.assertEqual(parent["file_sha256"], "f" * 64)

    def test_normalized_recipe_projection_shape(self) -> None:
        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-h3")
        normalized = self.api._normalized_recipe_projection(envelope)
        self.assertEqual(normalized["schema"], "studio.recipe-view/1")
        self.assertEqual(normalized["provider_id"], "comfyui-local")
        self.assertEqual(normalized["target_id"], "minimax-h3-t2v")
        self.assertEqual(normalized["source_schema"], "studio.recipe/1")
        self.assertIn("entry", normalized)

    # -- non-recursive hashes ------------------------------------------------

    def test_source_media_hash_is_embedded_and_published_hash_is_not(self) -> None:
        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-hash")
        # The pre-stamp envelope does not yet know the media hash; the stamp
        # step captures and embeds it as source_media_sha256.
        self.assertNotIn("source_media_sha256", envelope)
        self.api._stamp_file(self.mp4, envelope)
        payload = _probe_json(self.mp4)
        comment = json.loads(payload["format"]["tags"]["comment"])
        self.assertIn("source_media_sha256", comment)
        self.assertNotIn("published_file_sha256", comment)
        # The published hash is computed after stamping and kept in the
        # sidecar record only.
        published = self.api._published_file_sha256(self.mp4)
        self.assertEqual(len(published), 64)

    # -- ledger idempotency --------------------------------------------------

    def test_stamp_retry_is_idempotent(self) -> None:
        envelope = self.api._recipe_envelope(self._h3_entry(), job_id="job-retry")
        first = self.api._stamp_file(self.mp4, envelope)
        self.assertTrue(first.exists())
        before = self.mp4.read_bytes()
        # A second stamp of the same job must not create a second remux or
        # sidecar; the succeeded work is returned unchanged.
        second = self.api._stamp_file(self.mp4, envelope)
        self.assertEqual(before, self.mp4.read_bytes())
        self.assertEqual(first, second)
        self.assertEqual(len(list(self.mp4.parent.glob("*.flux3.json"))), 1)

    def test_provider_job_id_resolved_from_ledger(self) -> None:
        # The stamp route resolves the real Comfy prompt ID from the ledger
        # (write-once provider_job_id), never the studio row id.  The store
        # accessor is _comfy_store(); the record's provider_job_id wins.
        class FakeRecord:
            provider_job_id = "comfy-prompt-abc"

        not_found = self.api._comfy_job_store_module.JobNotFoundError

        class FakeStore:
            def get_job(self, job_id: str):
                if job_id == "studio:job":
                    return FakeRecord()
                raise not_found()

        with mock.patch.object(self.api, "_comfy_store", return_value=FakeStore()):
            provider_job_id = self.api._provider_prompt_id("studio:job")
        self.assertEqual(provider_job_id, "comfy-prompt-abc")
        # Unknown studio rows are a successful lookup with no record and omit
        # the provider ID; access failures remain distinct and fail closed.
        with mock.patch.object(self.api, "_comfy_store", return_value=FakeStore()):
            self.assertIsNone(self.api._provider_prompt_id("studio:unknown"))

    def test_studio_job_without_ledger_row_omits_provider_job_id(self) -> None:
        # A studio job whose provider prompt id cannot be resolved must not
        # be mislabeled with the studio id; the route drops the field.
        captured: dict = {}

        def fake_stamp(path, envelope):
            captured.update(envelope)
            return self.mp4.with_suffix(".flux3.json")

        request = self.api.RecipeStampRequest(
            path=str(self.mp4),
            recipe=self._h3_entry(),
            approved_roots=[str(self.mp4.parent)],
            job_id="studio:missing",
        )
        with mock.patch.object(self.api, "_provider_prompt_id", return_value=None), mock.patch.object(
            self.api, "_stamp_file", side_effect=fake_stamp
        ):
            result = run_async(self.api.recipe_stamp(request))
        self.assertNotIn("provider_job_id", captured)
        self.assertTrue(result.get("stamped"))

    def test_studio_ledger_failure_stops_stamp_without_mutating_media(self) -> None:
        private_ledger = self.dir / "private" / "generation-jobs.sqlite3"

        class FailingStore:
            def get_job(self, job_id: str):
                raise PermissionError(f"access denied: {private_ledger}")

        request = self.api.RecipeStampRequest(
            path=str(self.mp4),
            recipe=self._h3_entry(),
            approved_roots=[str(self.mp4.parent)],
            job_id="studio:ledger-failure",
        )
        before = self.mp4.read_bytes()
        with mock.patch.object(self.api, "_comfy_store", return_value=FailingStore()), mock.patch.object(
            self.api, "_stamp_file"
        ) as stamp:
            result = run_async(self.api.recipe_stamp(request))
        self.assertFalse(result.get("stamped", False))
        self.assertEqual(
            result.get("error"),
            "Recipe stamping failed: local media or generation ledger is unavailable.",
        )
        self.assertNotIn(str(private_ledger), result.get("error", ""))
        stamp.assert_not_called()
        self.assertEqual(self.mp4.read_bytes(), before)
        self.assertFalse(self.mp4.with_suffix(".flux3.json").exists())

    def test_studio_sqlite_failure_maps_to_recipe_error_without_mutating_media(self) -> None:
        private_ledger = self.dir / "private" / "generation-jobs.sqlite3"

        class FailingStore:
            def get_job(self, job_id: str):
                raise sqlite3.OperationalError(f"database is locked: {private_ledger}")

        request = self.api.RecipeStampRequest(
            path=str(self.mp4),
            recipe=self._h3_entry(),
            approved_roots=[str(self.mp4.parent)],
            job_id="studio:sqlite-failure",
        )
        before = self.mp4.read_bytes()
        with mock.patch.object(self.api, "_comfy_store", return_value=FailingStore()), mock.patch.object(
            self.api, "_stamp_file"
        ) as stamp:
            result = run_async(self.api.recipe_stamp(request))
        self.assertFalse(result.get("stamped", False))
        self.assertEqual(
            result.get("error"),
            "Recipe stamping failed: local media or generation ledger is unavailable.",
        )
        self.assertNotIn(str(private_ledger), result.get("error", ""))
        stamp.assert_not_called()
        self.assertEqual(self.mp4.read_bytes(), before)
        self.assertFalse(self.mp4.with_suffix(".flux3.json").exists())

    def test_studio_integrity_failure_maps_to_path_free_recipe_error(self) -> None:
        private_ledger = self.dir / "private" / "generation-jobs.sqlite3"

        class FailingStore:
            def get_job(self, job_id: str):
                raise sqlite3.IntegrityError(f"constraint failed in {private_ledger}")

        request = self.api.RecipeStampRequest(
            path=str(self.mp4),
            recipe=self._h3_entry(),
            approved_roots=[str(self.mp4.parent)],
            job_id="studio:sqlite-integrity-failure",
        )
        before = self.mp4.read_bytes()
        with mock.patch.object(self.api, "_comfy_store", return_value=FailingStore()), mock.patch.object(
            self.api, "_stamp_file"
        ) as stamp:
            result = run_async(self.api.recipe_stamp(request))
        self.assertFalse(result.get("stamped", False))
        self.assertEqual(
            result.get("error"),
            "Recipe stamping failed: local media or generation ledger is unavailable.",
        )
        self.assertNotIn(str(private_ledger), result.get("error", ""))
        stamp.assert_not_called()
        self.assertEqual(self.mp4.read_bytes(), before)
        self.assertFalse(self.mp4.with_suffix(".flux3.json").exists())

    def test_v4_ready_row_stamp_is_rejected_without_touching_media_or_ledger(self) -> None:
        # Regression lock for the existing fail-closed boundary: a real
        # Contract-4 ready row in a real temp ledger plus a real MP4. The
        # legacy stamp path must refuse before any remux, sidecar or ledger
        # write. No guard is relaxed; this only pins today's behaviour.
        import hashlib

        store_module = self.api._comfy_job_store_module
        db_path = self.dir / "ledger" / "generation-jobs.sqlite3"
        store = store_module.JobStore(db_path)
        try:
            request_json = json.dumps({"args": {"prompt": "v4 prompt"}}, separators=(",", ":"))
            record = store.create_or_get_v4(
                studio_job_id="studio:v4-ready",
                client_request_id="studio:v4-ready",
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                project_id=None,
                request_json=request_json,
                request_hash=hashlib.sha256(request_json.encode("utf-8")).hexdigest(),
                destination_identity="b" * 64,
                requested_basename="sample.mp4",
            )
            self.assertEqual(record.row_contract, 4)
            store.bind_provider_job(
                studio_job_id=record.studio_job_id, provider_job_id="prompt-v4", expected_project_id=None
            )
            # The clip sits alone in its own folder so the folder listing
            # proves no sidecar/temp appeared (LOCALAPPDATA is a sibling).
            (self.dir / "media").mkdir()
            isolated = self.dir / "media" / "sample.mp4"
            os.replace(self.mp4, isolated)
            self.mp4 = isolated
            media = self.mp4.read_bytes()
            sha = hashlib.sha256(media).hexdigest()
            ready = store.complete_v4_delivery(
                studio_job_id=record.studio_job_id,
                expected_project_id=None,
                published_identity=sha,
                output_sha256=sha,
                output_bytes=len(media),
            )
            self.assertEqual(ready.state, "ready")

            def ledger_rows() -> list:
                connection = sqlite3.connect(db_path)
                try:
                    return connection.execute("SELECT * FROM studio_jobs ORDER BY studio_job_id").fetchall()
                finally:
                    connection.close()

            rows_before = ledger_rows()
            listing_before = sorted(p.name for p in self.mp4.parent.iterdir())
            size_before = self.mp4.stat().st_size
            request = self.api.RecipeStampRequest(
                path=str(self.mp4),
                recipe=self._h3_entry(),
                approved_roots=[str(self.mp4.parent)],
                job_id=record.studio_job_id,
            )
            with mock.patch.object(self.api, "_comfy_store", return_value=store), mock.patch.object(
                self.api, "_stamp_file", wraps=self.api._stamp_file
            ) as stamp:
                result = run_async(self.api.recipe_stamp(request))

            self.assertFalse(result.get("stamped", False))
            self.assertTrue(str(result.get("error", "")).startswith("Recipe stamping failed:"))
            self.assertNotIn(str(self.dir), result.get("error", ""))
            stamp.assert_not_called()
            self.assertEqual(hashlib.sha256(self.mp4.read_bytes()).hexdigest(), sha)
            self.assertEqual(self.mp4.stat().st_size, size_before)
            self.assertFalse(self.mp4.with_suffix(".flux3.json").exists())
            self.assertEqual(sorted(p.name for p in self.mp4.parent.iterdir()), listing_before)
            self.assertFalse(any(".flux3-stamp-" in p.name for p in self.mp4.parent.iterdir()))
            self.assertEqual(ledger_rows(), rows_before)
            self.assertEqual(
                store.get_scoped(studio_job_id=record.studio_job_id, expected_project_id=None).provider_output_identity_json,
                ready.provider_output_identity_json,
            )
        finally:
            store.close()

    def test_number_like_rejects_non_finite(self) -> None:
        self.assertIsNone(self.api.NumberLike("inf"))
        self.assertIsNone(self.api.NumberLike("1e999"))
        self.assertIsNone(self.api.NumberLike(float("nan")))
        self.assertEqual(self.api.NumberLike("5"), 5.0)

    # -- derived-media metadata-copy defect is not widened -------------------

    def test_no_unrelated_derivation_refactor(self) -> None:
        # The metadata-copy defect concerns derived media; this task must not
        # silently widen it by copying tags on unrelated files.
        derived = self.dir / "derived.mp4"
        derived.write_bytes(b"not a real media file")
        envelope = {
            "schema": "studio.recipe/1",
            "entry": {"mode": "text_to_video", "args": {"prompt": "x"}},
        }
        # Stamping a non-media file fails cleanly rather than copying tags.
        with self.assertRaises(Exception):
            self.api._stamp_file(derived, envelope)
        self.assertEqual(derived.read_bytes(), b"not a real media file")
