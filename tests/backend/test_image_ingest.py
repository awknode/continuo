from __future__ import annotations

import hashlib
import importlib
import importlib.util
import os
import struct
import sys
import tempfile
import threading
import unittest
import zlib
from pathlib import Path
from types import ModuleType, SimpleNamespace

from tests.backend.helpers import repository_root

_PACKAGE_NAME = "u4b_slice3_ingest_test_generation"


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


class _TestProjectLock:
    def __init__(self, lock: threading.RLock) -> None:
        self._lock = lock
        self._owned = False

    def acquire(self) -> bool:
        self._lock.acquire()
        self._owned = True
        return True

    def close(self) -> None:
        if self._owned:
            self._lock.release()
            self._owned = False


class FakeBoundary:
    """Small injected boundary double; publication itself is no-replace."""

    _locks_guard = threading.Lock()
    _locks: dict[str, threading.RLock] = {}

    def __init__(self) -> None:
        self.open_calls: list[tuple[Path, bool]] = []
        self.link_calls: list[tuple[Path, Path, str]] = []
        self.unlink_calls: list[Path] = []

    def project_lock(self, path: Path) -> _TestProjectLock:
        key = str(Path(path).resolve())
        with self._locks_guard:
            lock = self._locks.setdefault(key, threading.RLock())
        return _TestProjectLock(lock)

    def open_existing(self, path: Path, *, directory: bool, **_kwargs):
        path = Path(path)
        self.open_calls.append((path, directory))
        if directory:
            if not path.is_dir() or path.is_symlink():
                raise FileNotFoundError(path)
            return SimpleNamespace(path=path, closed=False, close=lambda: None), SimpleNamespace(
                is_directory=True, is_reparse=False, size=0, file_id=("dir", str(path))
            )
        if not path.is_file() or path.is_symlink():
            raise FileNotFoundError(path)
        payload = path.read_bytes()
        handle = SimpleNamespace(path=path, closed=False, close=lambda: None)
        identity = SimpleNamespace(
            is_directory=False,
            is_reparse=False,
            size=len(payload),
            file_id=("file", str(path), path.stat().st_ino),
        )
        return handle, identity

    def read_handle(self, handle, *, max_bytes: int) -> bytes:
        payload = Path(handle.path).read_bytes()
        if len(payload) > max_bytes:
            raise ValueError("read bound exceeded")
        return payload

    def link_no_replace(self, source, parent, name: str) -> None:
        source_path = Path(source.path)
        parent_path = Path(parent.path)
        target = parent_path / name
        self.link_calls.append((source_path, parent_path, name))
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
        os.link(source_path, target)

    def unlink_handle_bound(self, path: Path, expected, **_kwargs) -> bool:
        path = Path(path)
        self.unlink_calls.append(path)
        if not path.is_file() or path.is_symlink():
            return False
        path.unlink()
        return True

    def fsync_parent(self, _path: Path) -> None:
        return None


class ImageIngestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")
        cls.store_module = importlib.import_module(f"{_PACKAGE_NAME}.image_job_store")
        cls.ingest = importlib.import_module(f"{_PACKAGE_NAME}.image_ingest")
        cls.png = (
            repository_root()
            / "tests"
            / "fixtures"
            / "image-contract"
            / "u4b"
            / "fixtures"
            / "tiny-16x16.png"
        ).read_bytes()

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.root = Path(self.tempdir.name)
        self.material_root = self.root / "materials-root"
        self.material_root.mkdir()
        (self.material_root / "materials").mkdir()
        self.stage_root = self.root / "staging"
        self.stage_root.mkdir()
        self.store = self.store_module.ImageProducerJobStore(self.root / "jobs.sqlite3")
        self.boundary = FakeBoundary()
        self.addCleanup(self.store.close)
        self.addCleanup(self.tempdir.cleanup)

    def test_constructor_requires_preprovisioned_boundary_roots(self) -> None:
        unprepared = self.root / "unprepared-material-root"
        unprepared.mkdir()
        missing_materials = unprepared / "materials"
        with self.assertRaises(self.ingest.ImageIngestError):
            self.ingest.ImageResultIngestor(
                job_store=self.store,
                material_root=unprepared,
                stage_root=self.stage_root,
                boundary=self.boundary,
            )
        self.assertFalse(missing_materials.exists())

    def basis(self) -> dict[str, object]:
        return {
            "context_id": "imgctx_" + "1" * 32,
            "work_id": "imgwork_" + "2" * 32,
            "basis_kind": "saved_revision",
            "revision_id": "imgrev_" + "3" * 32,
            "draft_generation": None,
            "basis_content_sha256": "9" * 64,
        }

    def make_ready_job(self, key: str = "ingest-test") -> dict[str, object]:
        snapshot = self.contract.build_snapshot(
            "exact prompt bytes ✓",
            7,
            16,
            16,
            self.basis(),
            {"mode": "current", "owner_token": "owner-token", "expected_revision": 0},
        )
        job, replay = self.store.accept(key, snapshot, client_request_id=key)
        self.assertFalse(replay)
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        self.store.bind_provider_prompt(job_id, "provider-" + key)
        self.store.transition(job_id, "running")
        self.store.transition(job_id, "ready")
        return self.store.get_job(job_id)

    def descriptor(self) -> dict[str, str]:
        return {
            "filename": "output.png",
            "subfolder": "",
            "type": "temp",
            "mime_type": "image/png",
            "extension": ".png",
        }

    @staticmethod
    def rgba_png() -> bytes:
        def chunk(kind: bytes, payload: bytes) -> bytes:
            return (
                struct.pack(">I", len(payload))
                + kind
                + payload
                + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
            )

        raw = b"".join(b"\x00" + bytes((10, 20, 30, 255)) * 16 for _ in range(16))
        ihdr = struct.pack(">IIBBBBB", 16, 16, 8, 6, 0, 0, 0)
        return (
            b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(raw))
            + chunk(b"IEND", b"")
        )

    def evidence(self, job: dict[str, object], payload: bytes | None = None) -> dict[str, object]:
        payload = self.png if payload is None else payload
        return {
            "provider_id": self.contract.PROVIDER_ID,
            "provider_prompt_id": job["provider"]["prompt_id"],
            "target_id": self.contract.TARGET_ID,
            "capability_manifest_sha256": job["capability_manifest_sha256"],
            "api_graph_sha256": job["api_graph_sha256"],
            "request_snapshot_sha256": job["request_snapshot_sha256"],
            "context_basis": job["context_basis"],
            "result_sha256": hashlib.sha256(payload).hexdigest(),
        }

    def test_valid_png_is_streamed_incrementally_ingested_and_published(self) -> None:
        job = self.make_ready_job()
        chunks = [self.png[:7], self.png[7:31], self.png[31:]]
        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=chunks,
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )

        self.assertEqual(result["state"], "published")
        digest = hashlib.sha256(self.png).hexdigest()
        self.assertEqual(result["publication_path"], f"materials/{digest}.png")
        self.assertEqual((self.material_root / "materials" / f"{digest}.png").read_bytes(), self.png)
        self.assertEqual(list(self.stage_root.iterdir()), [])
        self.assertTrue(self.boundary.link_calls)

    @staticmethod
    def rewrite_ihdr(payload: bytes, *, width: int | None = None, height: int | None = None) -> bytes:
        value = bytearray(payload)
        if width is not None:
            value[16:20] = struct.pack(">I", width)
        if height is not None:
            value[20:24] = struct.pack(">I", height)
        crc_start = 8 + 4 + 4 + 13
        value[crc_start:crc_start + 4] = struct.pack(">I", zlib.crc32(value[12:29]) & 0xFFFFFFFF)
        return bytes(value)

    @staticmethod
    def corrupt_idat_with_valid_crc(payload: bytes) -> bytes:
        value = bytearray(payload)
        idat = value.index(b"IDAT")
        length = struct.unpack(">I", value[idat - 4:idat])[0]
        data_start = idat + 4
        value[data_start] ^= 0xFF
        crc_start = data_start + length
        value[crc_start:crc_start + 4] = struct.pack(">I", zlib.crc32(value[idat:idat + 4 + length]) & 0xFFFFFFFF)
        return bytes(value)

    def test_png_contract_failures_quarantine_and_leave_no_stage(self) -> None:
        cases = {
            "signature": b"X" + self.png[1:],
            "crc": bytes(bytearray(self.png[:17] + bytes((self.png[17] ^ 1,)) + self.png[18:])) if len(self.png) > 18 else self.png,
            "idat": self.corrupt_idat_with_valid_crc(self.png),
            "iend": self.png[:-12],
            "trailing": self.png + b"trailing",
            "dimensions": self.rewrite_ihdr(self.png, width=0),
            "pixels": self.rewrite_ihdr(self.png, width=16_384, height=4_097),
        }
        for key, payload in cases.items():
            with self.subTest(case=key):
                job = self.make_ready_job(f"png-invalid-{key}")
                result = self.ingest.ImageResultIngestor(
                    job_store=self.store,
                    material_root=self.material_root,
                    stage_root=self.stage_root,
                    boundary=self.boundary,
                ).ingest_and_publish(
                    job["image_producer_job_id"],
                    stream=[payload],
                    descriptor_count=1,
                    descriptor=self.descriptor(),
                    result_evidence=self.evidence(job, payload),
                )
                self.assertEqual(result["state"], "quarantined")
                self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_valid_rgba_png_is_ingested_and_published(self) -> None:
        job = self.make_ready_job("rgba")
        payload = self.rgba_png()
        digest = hashlib.sha256(payload).hexdigest()
        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[payload[:23], payload[23:]],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job, payload),
        )

        self.assertEqual(result["state"], "published")
        self.assertEqual(result["pending_output"]["sha256"], digest)
        self.assertEqual(result["pending_output"]["width"], 16)
        self.assertEqual(result["pending_output"]["height"], 16)
        self.assertEqual((self.material_root / "materials" / f"{digest}.png").read_bytes(), payload)

    def test_published_exact_replay_is_noop_but_conflicting_evidence_rejects(self) -> None:
        job = self.make_ready_job("published-replay")
        ingestor = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        )
        evidence = self.evidence(job)
        first = ingestor.ingest_and_publish(
            job["image_producer_job_id"],
            stream=[self.png],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=evidence,
        )
        before = self.store.get_job(job["image_producer_job_id"])
        replay = ingestor.ingest_and_publish(
            job["image_producer_job_id"],
            stream=iter(()),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=dict(evidence),
        )
        self.assertEqual(replay, first)
        conflicting = dict(evidence)
        conflicting["result_sha256"] = "0" * 64
        with self.assertRaises(self.ingest.ImageIngestError):
            ingestor.ingest_and_publish(
                job["image_producer_job_id"],
                stream=iter(()),
                descriptor_count=1,
                descriptor=self.descriptor(),
                result_evidence=conflicting,
            )
        self.assertEqual(self.store.get_job(job["image_producer_job_id"]), before)

    def test_restart_reuses_flashed_stage_before_durable_ingested_record(self) -> None:
        job = self.make_ready_job("restart-stage")
        ingestor = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        )
        stage = ingestor._stage_path(job)
        stage.write_bytes(self.png)

        def forbidden_stream():
            raise AssertionError("flushed stage should be reused")
            yield b"unreachable"

        result = ingestor.ingest_and_publish(
            job["image_producer_job_id"],
            stream=forbidden_stream(),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertEqual(result["state"], "published")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_ingested_restart_with_valid_final_target_records_published_without_stage(self) -> None:
        job = self.make_ready_job("restart-final")
        facts = self.contract.validate_output(
            self.png,
            1,
            self.descriptor(),
            16,
            16,
            hashlib.sha256(self.png).hexdigest(),
        )
        evidence = self.evidence(job)
        ingested = self.store.record_ingested(
            job["image_producer_job_id"],
            pending_output=facts,
            result_evidence=evidence,
        )
        digest = facts["sha256"]
        target_dir = self.material_root / "materials"
        target = target_dir / f"{digest}.png"
        target.write_bytes(self.png)

        def forbidden_stream():
            raise AssertionError("ingested restart must not consume a new stream")
            yield b"unreachable"

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            ingested["image_producer_job_id"],
            stream=forbidden_stream(),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=evidence,
        )
        self.assertEqual(result["state"], "published")
        self.assertEqual(target.read_bytes(), self.png)

    def test_ingested_restart_without_stage_or_final_target_quarantines(self) -> None:
        job = self.make_ready_job("restart-missing-stage")
        evidence = self.evidence(job)
        pending = self.contract.validate_output(
            self.png,
            1,
            self.descriptor(),
            16,
            16,
            evidence["result_sha256"],
        )
        ingested = self.store.record_ingested(
            job["image_producer_job_id"],
            pending_output=pending,
            result_evidence=evidence,
        )
        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            ingested["image_producer_job_id"],
            stream=iter(()),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=evidence,
        )
        self.assertEqual(result["state"], "quarantined")
        self.assertEqual(result["quarantine_reason"], "missing-staged-output")

    def test_ready_restart_discards_incomplete_owned_stage_and_consumes_new_stream(self) -> None:
        job = self.make_ready_job("restart-incomplete")
        stage = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        )._stage_path(job)
        stage.write_bytes(self.png[:-1])
        consumed = {"value": False}

        def replacement_stream():
            consumed["value"] = True
            yield self.png

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=replacement_stream(),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertTrue(consumed["value"])
        self.assertEqual(result["state"], "published")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_extra_evidence_is_rejected_before_stream_consumption(self) -> None:
        job = self.make_ready_job("evidence-extra")
        consumed = {"value": False}

        def forbidden_stream():
            consumed["value"] = True
            yield self.png

        evidence = self.evidence(job)
        evidence["unexpected"] = "not-in-envelope"
        with self.assertRaises(self.ingest.ImageIngestError):
            self.ingest.ImageResultIngestor(
                job_store=self.store,
                material_root=self.material_root,
                stage_root=self.stage_root,
                boundary=self.boundary,
            ).ingest_and_publish(
                job["image_producer_job_id"],
                stream=forbidden_stream(),
                descriptor_count=1,
                descriptor=self.descriptor(),
                result_evidence=evidence,
            )
        self.assertFalse(consumed["value"])
        self.assertEqual(self.store.get_job(job["image_producer_job_id"])["state"], "quarantined")

    def test_foreign_content_addressed_collision_is_preserved_and_quarantined(self) -> None:
        job = self.make_ready_job()
        digest = hashlib.sha256(self.png).hexdigest()
        target_dir = self.material_root / "materials"
        target = target_dir / f"{digest}.png"
        foreign = b"foreign object that must survive"
        target.write_bytes(foreign)

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[self.png],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )

        self.assertEqual(result["state"], "quarantined")
        self.assertEqual(result["quarantine_reason"], "publication-collision")
        self.assertEqual(target.read_bytes(), foreign)
        self.assertEqual(list(self.stage_root.iterdir()), [])
        self.assertEqual(result["artifact"], None)

    def test_existing_exact_target_is_reused_without_replacement(self) -> None:
        job = self.make_ready_job()
        digest = hashlib.sha256(self.png).hexdigest()
        target_dir = self.material_root / "materials"
        target = target_dir / f"{digest}.png"
        target.write_bytes(self.png)
        before_stat = target.stat()

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[self.png],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )

        self.assertEqual(result["state"], "published")
        self.assertEqual(target.read_bytes(), self.png)
        self.assertEqual(target.stat().st_ino, before_stat.st_ino)
        self.assertEqual(len(self.boundary.link_calls), 1)

    def test_evidence_conflict_quarantines_before_consuming_stream(self) -> None:
        job = self.make_ready_job()
        consumed = {"value": False}

        def forbidden_stream():
            consumed["value"] = True
            raise AssertionError("stream must not be consumed")
            yield b"unreachable"

        evidence = self.evidence(job)
        evidence["provider_prompt_id"] = "foreign-provider-prompt"
        with self.assertRaises(self.ingest.ImageIngestError):
            self.ingest.ImageResultIngestor(
                job_store=self.store,
                material_root=self.material_root,
                stage_root=self.stage_root,
                boundary=self.boundary,
            ).ingest_and_publish(
                job["image_producer_job_id"],
                stream=forbidden_stream(),
                descriptor_count=1,
                descriptor=self.descriptor(),
                result_evidence=evidence,
            )

        self.assertFalse(consumed["value"])
        self.assertEqual(self.store.get_job(job["image_producer_job_id"])["state"], "quarantined")

    def test_descriptor_authority_failures_are_rejected_before_stream(self) -> None:
        cases = (
            (0, self.descriptor()),
            (2, self.descriptor()),
            (1, dict(self.descriptor(), subfolder="nested")),
            (1, dict(self.descriptor(), type="output")),
            (1, dict(self.descriptor(), mime_type="image/jpeg")),
            (1, dict(self.descriptor(), extension=".jpg")),
        )
        for index, (count, descriptor) in enumerate(cases):
            with self.subTest(case=index):
                job = self.make_ready_job(f"descriptor-invalid-{index}")
                consumed = {"value": False}

                def forbidden_stream():
                    consumed["value"] = True
                    yield self.png

                with self.assertRaises(self.ingest.ImageIngestError):
                    self.ingest.ImageResultIngestor(
                        job_store=self.store,
                        material_root=self.material_root,
                        stage_root=self.stage_root,
                        boundary=self.boundary,
                    ).ingest_and_publish(
                        job["image_producer_job_id"],
                        stream=forbidden_stream(),
                        descriptor_count=count,
                        descriptor=descriptor,
                        result_evidence=self.evidence(job),
                    )
                self.assertFalse(consumed["value"])
                self.assertEqual(self.store.get_job(job["image_producer_job_id"])["state"], "quarantined")

    def test_empty_and_truncated_streams_quarantine_and_clean_owned_stage(self) -> None:
        for key, chunks in (("empty", []), ("truncated", [self.png[:-1]])):
            with self.subTest(case=key):
                job = self.make_ready_job(f"ingest-{key}")
                result = self.ingest.ImageResultIngestor(
                    job_store=self.store,
                    material_root=self.material_root,
                    stage_root=self.stage_root,
                    boundary=self.boundary,
                ).ingest_and_publish(
                    job["image_producer_job_id"],
                    stream=chunks,
                    descriptor_count=1,
                    descriptor=self.descriptor(),
                    result_evidence=self.evidence(job),
                )
                self.assertEqual(result["state"], "quarantined")
                self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_oversize_stream_is_bounded_and_aborts_only_owned_stage(self) -> None:
        job = self.make_ready_job()
        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
            max_bytes=128,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[b"x" * 129],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertEqual(result["state"], "quarantined")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_stream_exception_quarantines_and_cleans_owned_stage(self) -> None:
        job = self.make_ready_job()

        def broken_stream():
            yield self.png[:12]
            raise RuntimeError("producer failed")

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=broken_stream(),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertEqual(result["state"], "quarantined")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_cast_memoryview_cannot_bypass_byte_limit_or_leak_stage(self) -> None:
        job = self.make_ready_job("memoryview-bound")
        chunk = memoryview(b"x" * 400).cast("I")
        self.assertEqual(len(chunk), 100)
        self.assertEqual(chunk.nbytes, 400)
        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
            max_bytes=128,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[chunk],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertEqual(result["state"], "quarantined")
        self.assertEqual(result["quarantine_reason"], "stream-failed")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_concurrent_same_job_ingest_does_not_quarantine_the_winner(self) -> None:
        job = self.make_ready_job("concurrent-ingest")
        stage_open = threading.Event()
        release_writer = threading.Event()
        loser_started = threading.Event()
        loser_done = threading.Event()

        def first_sink_factory(path: Path):
            sink = self.ingest.ExclusiveSink(path)
            stage_open.set()
            return sink

        def blocked_stream():
            if not release_writer.wait(timeout=3):
                raise RuntimeError("writer release timed out")
            yield self.png

        second_store = self.store_module.ImageProducerJobStore(self.root / "jobs.sqlite3")
        self.addCleanup(second_store.close)
        first = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
            sink_factory=first_sink_factory,
        )
        second = self.ingest.ImageResultIngestor(
            job_store=second_store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=FakeBoundary(),
        )
        results: list[dict[str, object]] = []
        errors: list[BaseException] = []
        second_consumed = {"value": False}

        def second_stream():
            second_consumed["value"] = True
            yield self.png

        def run_first() -> None:
            try:
                results.append(first.ingest_and_publish(
                    job["image_producer_job_id"], stream=blocked_stream(), descriptor_count=1,
                    descriptor=self.descriptor(), result_evidence=self.evidence(job),
                ))
            except BaseException as exc:
                errors.append(exc)

        def run_second() -> None:
            loser_started.set()
            try:
                results.append(second.ingest_and_publish(
                    job["image_producer_job_id"], stream=second_stream(), descriptor_count=1,
                    descriptor=self.descriptor(), result_evidence=self.evidence(job),
                ))
            except BaseException as exc:
                errors.append(exc)
            finally:
                loser_done.set()

        first_thread = threading.Thread(target=run_first)
        second_thread = threading.Thread(target=run_second)
        first_thread.start()
        self.assertTrue(stage_open.wait(timeout=3))
        second_thread.start()
        self.assertTrue(loser_started.wait(timeout=3))
        self.assertFalse(loser_done.wait(timeout=0.1))
        release_writer.set()
        first_thread.join(timeout=5)
        second_thread.join(timeout=5)
        self.assertFalse(first_thread.is_alive() or second_thread.is_alive())
        self.assertEqual(errors, [])
        self.assertEqual([result["state"] for result in results], ["published", "published"])
        self.assertFalse(second_consumed["value"])
        self.assertEqual(self.store.get_job(job["image_producer_job_id"])["state"], "published")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_oversized_restart_stage_is_owned_cleaned_before_new_ingest(self) -> None:
        job = self.make_ready_job("oversized-restart-stage")
        stage = self.stage_root / f".{job['image_producer_job_id']}-attempt-{job['attempt']}.png.part"
        stage.write_bytes(b"x" * 129)
        consumed = {"value": False}

        def replacement_stream():
            consumed["value"] = True
            yield self.png

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=self.boundary,
            max_bytes=128,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=replacement_stream(),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertTrue(consumed["value"])
        self.assertEqual(result["state"], "published")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_link_oserror_is_finite_quarantined_and_cleans_stage(self) -> None:
        job = self.make_ready_job("link-io-failure")

        class FailingLinkBoundary(FakeBoundary):
            def link_no_replace(self, source, parent, name: str) -> None:
                raise OSError("injected link I/O failure")

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=FailingLinkBoundary(),
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[self.png],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertEqual(result["state"], "quarantined")
        self.assertEqual(result["quarantine_reason"], "publication-io-failed")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_lock_acquire_failure_closes_created_lock(self) -> None:
        job = self.make_ready_job("lock-acquire-failure")
        lock = SimpleNamespace(closed=False)

        def acquire():
            raise RuntimeError("injected acquire failure")

        def close():
            lock.closed = True

        lock.acquire = acquire
        lock.close = close

        class FailingLockBoundary(FakeBoundary):
            def project_lock(self, _path: Path):
                return lock

        with self.assertRaises(self.ingest.ImageIngestError):
            self.ingest.ImageResultIngestor(
                job_store=self.store,
                material_root=self.material_root,
                stage_root=self.stage_root,
                boundary=FailingLockBoundary(),
            ).ingest_and_publish(
                job["image_producer_job_id"],
                stream=[self.png],
                descriptor_count=1,
                descriptor=self.descriptor(),
                result_evidence=self.evidence(job),
            )
        self.assertTrue(lock.closed)

    def test_cleanup_failure_after_validated_publication_keeps_job_ingested_for_retry(self) -> None:
        job = self.make_ready_job("publication-cleanup-failure")

        class FailingCleanupBoundary(FakeBoundary):
            def unlink_handle_bound(self, path: Path, expected, **_kwargs) -> bool:
                self.unlink_calls.append(Path(path))
                return False

        failing = FailingCleanupBoundary()
        with self.assertRaises(self.ingest.ImageIngestError):
            self.ingest.ImageResultIngestor(
                job_store=self.store,
                material_root=self.material_root,
                stage_root=self.stage_root,
                boundary=failing,
            ).ingest_and_publish(
                job["image_producer_job_id"],
                stream=[self.png],
                descriptor_count=1,
                descriptor=self.descriptor(),
                result_evidence=self.evidence(job),
            )

        pending = self.store.get_job(job["image_producer_job_id"])
        self.assertEqual(pending["state"], "ingested")
        digest = hashlib.sha256(self.png).hexdigest()
        self.assertEqual((self.material_root / "materials" / f"{digest}.png").read_bytes(), self.png)
        self.assertTrue((self.stage_root / f".{job['image_producer_job_id']}-attempt-{job['attempt']}.png.part").exists())

        retry = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=FakeBoundary(),
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=iter(()),
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )
        self.assertEqual(retry["state"], "published")
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_publication_flushes_pinned_parent_and_cleans_target_on_initial_flush_failure(self) -> None:
        job = self.make_ready_job("publication-initial-flush-failure")

        class FailingPinnedFlushBoundary(FakeBoundary):
            def fsync_directory_handle(self, _parent) -> None:
                raise OSError("injected pinned parent flush failure")

            def fsync_parent(self, _path: Path) -> None:
                raise AssertionError("publication used pathname parent flush")

        boundary = FailingPinnedFlushBoundary()
        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[self.png],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )

        digest = hashlib.sha256(self.png).hexdigest()
        self.assertEqual(result["state"], "quarantined")
        self.assertFalse((self.material_root / "materials" / f"{digest}.png").exists())
        self.assertEqual(list(self.stage_root.iterdir()), [])

    def test_publication_readback_stays_on_pinned_parent_after_path_rebind(self) -> None:
        job = self.make_ready_job("publication-parent-rebind")
        displaced = self.root / "displaced-materials"
        foreign = self.rgba_png()

        class RebindingBoundary(FakeBoundary):
            def __init__(self) -> None:
                super().__init__()
                self.rebound = False

            def fsync_directory_handle(self, parent) -> None:
                if not self.rebound:
                    self.rebound = True
                    pinned_path = Path(parent.path)
                    pinned_path.rename(displaced)
                    pinned_path.mkdir()
                    parent.path = displaced
                    (pinned_path / (hashlib.sha256(self.png).hexdigest() + ".png")).write_bytes(foreign)

            def fsync_parent(self, _path: Path) -> None:
                raise AssertionError("publication used pathname parent flush")

            def open_child_existing(self, parent, _parent_path: Path, name: str, *, directory: bool):
                return self.open_existing(Path(parent.path) / name, directory=directory)

        boundary = RebindingBoundary()
        boundary.png = self.png
        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[self.png],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )

        digest = hashlib.sha256(self.png).hexdigest()
        self.assertEqual(result["state"], "published")
        self.assertEqual((displaced / f"{digest}.png").read_bytes(), self.png)
        self.assertEqual((self.material_root / "materials" / f"{digest}.png").read_bytes(), foreign)

    @unittest.skipUnless(os.name == "nt", "Windows canonical ingest boundary")
    def test_canonical_boundary_ingest_uses_native_stage_creation_and_cleanup(self) -> None:
        boundary_path = repository_root() / "backend" / "film-suite" / "dashboard" / "studio_core" / "path_boundary.py"
        spec = importlib.util.spec_from_file_location("f3_ingest_path_boundary_test", boundary_path)
        self.assertIsNotNone(spec)
        self.assertIsNotNone(spec.loader)
        path_boundary = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = path_boundary
        spec.loader.exec_module(path_boundary)
        boundary = path_boundary.PathBoundary(hermes_home=self.root / "hermes-home")
        job = self.make_ready_job("canonical-boundary-ingest")

        result = self.ingest.ImageResultIngestor(
            job_store=self.store,
            material_root=self.material_root,
            stage_root=self.stage_root,
            boundary=boundary,
        ).ingest_and_publish(
            job["image_producer_job_id"],
            stream=[self.png[:11], self.png[11:]],
            descriptor_count=1,
            descriptor=self.descriptor(),
            result_evidence=self.evidence(job),
        )

        self.assertEqual(result["state"], "published")
        self.assertEqual(list(self.stage_root.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
