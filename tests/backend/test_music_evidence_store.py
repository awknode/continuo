from __future__ import annotations

import copy
import hashlib
import importlib
import importlib.util
import json
import multiprocessing
import os
import stat
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
# Windows spawn resolves the synthetic test package by name in child imports.
os.environ["PYTHONPATH"] = str(ROOT) + os.pathsep + os.environ.get("PYTHONPATH", "")
MUSIC_CORE_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "music_core"
STUDIO_CORE_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "studio_core"
MUSIC_PACKAGE = "film_suite_music_core_evidence_tests"
STUDIO_PACKAGE = "film_suite_studio_core_evidence_tests"


def _load_package(name: str, directory: Path):
    for module_name in list(sys.modules):
        if module_name == name or module_name.startswith(f"{name}."):
            sys.modules.pop(module_name, None)
    package_spec = importlib.util.spec_from_file_location(
        name,
        directory / "__init__.py",
        submodule_search_locations=[str(directory)],
    )
    if package_spec is None or package_spec.loader is None:
        raise ImportError(f"cannot load package {name}")
    package = importlib.util.module_from_spec(package_spec)
    sys.modules[name] = package
    package_spec.loader.exec_module(package)
    return package


music_core = _load_package(MUSIC_PACKAGE, MUSIC_CORE_DIR)
contracts = importlib.import_module(f"{MUSIC_PACKAGE}.contracts")
evidence_store = importlib.import_module(f"{MUSIC_PACKAGE}.evidence_store")
studio_core = _load_package(STUDIO_PACKAGE, STUDIO_CORE_DIR)
path_boundary = importlib.import_module(f"{STUDIO_PACKAGE}.path_boundary")


class _InjectedBoundary:
    """Expose the hardened module primitives through an injected boundary."""

    def __init__(self, boundary):
        self._boundary = boundary
        self.hermes_home = boundary.hermes_home

        def verify_private(node, *, directory):
            path_boundary._require_private_windows_acl(node)

        self.require_private_node = verify_private
        self.ensure_private_node = path_boundary.ensure_private_node
        self.flush_private_file = path_boundary._flush_private_file
        self.fsync_parent = path_boundary._fsync_parent
        self.open_existing = path_boundary._open_existing
        self.open_child_existing = path_boundary._open_child_existing
        self.win_link_handle_no_replace = path_boundary.win_link_handle_no_replace
        self.posix_link_no_replace = path_boundary._posix_linkat_empty_path
        self.unlink_handle_bound = path_boundary.unlink_handle_bound
        self.validate_confined_path = boundary.validate_confined_path
        self.project_lock = boundary.project_lock


_SHA = "a" * 64


def _waveform() -> dict:
    value = {
        "schema": "studio.music-waveform/1",
        "track_sha256": _SHA,
        "waveform_id": "",
        "requested_bucket_rate_hz": 200,
        "estimated_effective_bucket_rate_hz": 1.0,
        "estimated_bucket_span_seconds": 1.0,
        "bucket_count": 4,
        "duration_seconds": 4.0,
        "buckets": [[-0.2, 0.3], [-0.1, 0.2], [0.0, 0.4], [-0.4, 0.1]],
    }
    value["waveform_id"] = contracts.compute_waveform_id(value)
    return value


def _sha(value: object) -> str:
    return hashlib.sha256(contracts.canonical_json_bytes(value)).hexdigest()


def _catalog() -> dict:
    value = {
        "match": None,
        "recording_id": None,
        "title": None,
        "catalog_snapshot_hash": "",
        "tempo": None,
        "meter": None,
        "structure": None,
        "citations": [],
    }
    body = dict(value)
    body.pop("catalog_snapshot_hash")
    value["catalog_snapshot_hash"] = _sha(body)
    return value


def _evidence() -> dict:
    parameters = {
        "target_sample_rate_hz": 22050,
        "main_hop_samples": 512,
        "tempo_refinement_hop_samples": 128,
        "waveform_requested_bucket_rate_hz": 200,
        "minimum_probe_seconds": 3.0,
    }
    value = {
        "schema": "studio.music-evidence/1",
        "track_sha256": _SHA,
        "evidence_id": "",
        "importer": {"id": "studio.music-v6-import", "version": "1"},
        "analyzer": {
            "id": "legacy-music-v6",
            "version": "unrecorded",
            "parameter_hash": _sha(parameters),
            "parameters": parameters,
            "runtime": {"status": "unrecorded_legacy"},
            "decoded_audio": {
                "duration_seconds": 4.0,
                "sample_rate_hz": 22050,
                "channels": 1,
                "stream_selector": "legacy_default_audio_stream",
            },
        },
        "waveform": {
            "waveform_id": _waveform()["waveform_id"],
            "requested_bucket_rate_hz": 200,
            "estimated_effective_bucket_rate_hz": 1.0,
            "estimated_bucket_span_seconds": 1.0,
            "bucket_count": 4,
            "encoding": "minmax-f32-json/1",
        },
        "families": {
            "tempo": {
                "status": "unavailable", "raw_curve": [], "candidates": [],
                "legacy_selected": {"bpm": None, "status": "none", "source": "signal", "confidence": None},
                "legacy_curve_status": "unavailable", "legacy_normalized_curve_source": "legacy_hybrid",
                "legacy_normalized_curve": [],
                "legacy_diagnostics": {"triplet_bpm": None, "octave_margin": None, "octave_ambiguous": None, "alt_bpm": None},
            },
            "beats": {"status": "unavailable", "events": []},
            "meter": {
                "status": "unavailable", "candidates": [],
                "legacy_selected": {"beats_per_bar": None, "status": "none", "assumed": False, "source": "signal", "confidence": None},
                "regions": [],
            },
            "downbeats": {"status": "unavailable", "events": [], "family_confidence": None, "dependencies": []},
            "sections": {"status": "unavailable", "candidates": []},
            "accents": {"status": "unavailable", "events": []},
            "energy": {"status": "unavailable", "samples": [], "requested_sample_rate_hz": 20, "hop_samples": 1102, "estimated_effective_sample_rate_hz": 20.009074, "source": "signal", "method": "legacy_v6_energy"},
            "tonality": {"status": "unavailable", "candidates": []},
            "brightness": {"status": "unavailable", "hz": None, "normalized": None, "source": "signal", "method": "legacy_v6_brightness"},
            "catalog_facts": _catalog(),
            "lyrics_alignment_candidates": [],
        },
        "migration": {"source_schema": "flux3.music/6", "normalized_source_sha256": _SHA, "legacy_identified_recording": None, "loss_flags": []},
    }
    value["evidence_id"] = contracts.compute_evidence_id(value)
    return value


class MusicEvidenceStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.hermes_home = base / "hermes-home"
        self.hermes_home.mkdir()
        self.store_root = base / "music-store"
        boundary = studio_core.PathBoundary(hermes_home=self.hermes_home)
        injected = _InjectedBoundary(boundary)
        self.store = evidence_store.EvidenceStore(
            root=self.store_root,
            boundary=injected,
            lock_factory=injected.project_lock,
        )

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_first_publish_creates_user_only_artifact_and_returns_content_id(self) -> None:
        evidence = _evidence()
        evidence_id = self.store.publish_evidence(evidence)
        self.assertEqual(evidence_id, evidence["evidence_id"])
        target = self.store_root / "evidence" / f"{evidence_id}.json"
        self.assertTrue(target.is_file())
        self.assertEqual(json.loads(target.read_text(encoding="utf-8")), evidence)
        if os.name != "nt":
            self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o600)
            self.assertEqual(stat.S_IMODE(target.parent.stat().st_mode), 0o700)
    def test_idempotent_publish_is_a_noop_without_rewrite(self) -> None:
        evidence = _evidence()
        evidence_id = self.store.publish_evidence(evidence)
        target = self.store_root / "evidence" / f"{evidence_id}.json"
        directory = target.parent
        target_mtime = target.stat().st_mtime_ns
        directory_mtime = directory.stat().st_mtime_ns
        self.assertEqual(self.store.publish_evidence(copy.deepcopy(evidence)), evidence_id)
        self.assertEqual(target.stat().st_mtime_ns, target_mtime)
        self.assertEqual(directory.stat().st_mtime_ns, directory_mtime)

    def test_mismatching_collision_fails_closed_and_preserves_original_bytes(self) -> None:
        evidence = _evidence()
        evidence_id = self.store.publish_evidence(evidence)
        target = self.store_root / "evidence" / f"{evidence_id}.json"
        foreign = b'{"foreign":true}'
        target.write_bytes(foreign)
        with self.assertRaises(evidence_store.MusicStoreError) as failure:
            self.store.publish_evidence(evidence)
        self.assertEqual(failure.exception.code, "artifact_collision")
        self.assertEqual(target.read_bytes(), foreign)

    def test_partial_publish_failure_cleans_its_sibling_temp(self) -> None:
        with patch.object(self.store, "_before_publish", side_effect=RuntimeError("crash")):
            with self.assertRaises(evidence_store.MusicStoreError):
                self.store.publish_evidence(_evidence())
        self.assertEqual(list((self.store_root / "evidence").glob(".studio-music-*.tmp")), [])
        self.assertEqual(list((self.store_root / "evidence").glob("*.json")), [])

    def test_flush_failure_leaves_no_temp_or_artifact(self) -> None:
        with patch.object(self.store._boundary, "flush_private_file", side_effect=OSError("flush failed")):
            with self.assertRaises(evidence_store.MusicStoreError):
                self.store.publish_evidence(_evidence())
        self.assertEqual(list((self.store_root / "evidence").glob(".studio-music-*.tmp")), [])
        self.assertEqual(list((self.store_root / "evidence").glob("*.json")), [])

        # A failure of the post-link directory flush is rolled back only when
        # the target still contains this call's exact bytes.
        with patch.object(self.store._boundary, "fsync_parent", side_effect=[None, OSError("parent flush failed")]):
            with self.assertRaises(evidence_store.MusicStoreError):
                self.store.publish_evidence(_evidence())
        self.assertEqual(list((self.store_root / "evidence").glob("*.json")), [])

    def test_wrong_acl_or_non_regular_existing_node_is_rejected(self) -> None:
        evidence = _evidence()
        evidence_id = evidence["evidence_id"]
        target = self.store_root / "evidence" / f"{evidence_id}.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        variants = [("directory", lambda: target.mkdir())]
        if os.name != "nt":
            variants.append(("world_accessible", lambda: (target.write_bytes(contracts.canonical_json_bytes(evidence)), os.chmod(target, 0o644))))
        for name, create in variants:
            with self.subTest(node=name):
                if target.exists() or target.is_symlink():
                    if target.is_dir():
                        target.rmdir()
                    else:
                        target.unlink()
                create()
                with self.assertRaises(evidence_store.MusicStoreError) as failure:
                    self.store.publish_evidence(evidence)
                self.assertEqual(failure.exception.code, "private_node_invalid")

    def test_corrupt_json_is_rejected_on_read(self) -> None:
        evidence = _evidence()
        evidence_id = self.store.publish_evidence(evidence)
        target = self.store_root / "evidence" / f"{evidence_id}.json"
        target.write_bytes(b"not json")
        with self.assertRaises(evidence_store.MusicStoreError) as failure:
            self.store.read_evidence(evidence_id)
        self.assertEqual(failure.exception.code, "artifact_corrupt")

    def test_future_schema_is_rejected_on_read(self) -> None:
        evidence = _evidence()
        evidence_id = self.store.publish_evidence(evidence)
        evidence["schema"] = "studio.music-evidence/2"
        directory = self.store_root / "evidence"
        (directory / f"{evidence_id}.json").write_bytes(contracts.canonical_json_bytes(evidence))
        with self.assertRaises(evidence_store.MusicStoreError) as failure:
            self.store.read_evidence(evidence_id)
        self.assertEqual(failure.exception.code, "artifact_corrupt")

    def test_path_traversal_and_symlink_escape_are_rejected(self) -> None:
        with self.subTest(case="traversal"):
            with self.assertRaises(evidence_store.MusicStoreError):
                self.store.read_evidence("../" + ("a" * 64))
        with self.subTest(case="symlink_component"):
            outside = Path(self.tmp.name) / "outside"
            outside.mkdir()
            link = self.store_root / "evidence"
            self.store_root.mkdir(parents=True, exist_ok=True)
            try:
                link.symlink_to(outside, target_is_directory=True)
            except OSError as exc:
                if getattr(exc, "winerror", None) in {1314} or exc.errno in {13, 1}:
                    self.skipTest("symlink capability unavailable")
                raise
            with self.assertRaises(evidence_store.MusicStoreError):
                self.store.publish_evidence(_evidence())

    def test_evidence_waveform_relation_mismatch_is_rejected(self) -> None:
        evidence = _evidence()
        waveform = _waveform()
        waveform["track_sha256"] = "b" * 64
        waveform["waveform_id"] = contracts.compute_waveform_id(waveform)
        with self.assertRaises(evidence_store.MusicStoreError) as failure:
            self.store.publish_pair(evidence, waveform)
        self.assertEqual(failure.exception.code, "relation_mismatch")
        self.assertEqual(list((self.store_root / "evidence").glob("*.json")), [])
        self.assertEqual(list((self.store_root / "waveform").glob("*.json")), [])

    def test_read_does_not_change_artifact_or_directory_mtimes(self) -> None:
        evidence = _evidence()
        waveform = _waveform()
        evidence_id, waveform_id = self.store.publish_pair(evidence, waveform)
        paths = [
            self.store_root,
            self.store_root / "evidence",
            self.store_root / "waveform",
            self.store_root / "evidence" / f"{evidence_id}.json",
            self.store_root / "waveform" / f"{waveform_id}.json",
        ]
        before = {path: path.stat().st_mtime_ns for path in paths}
        self.assertEqual(self.store.read_pair(evidence_id, waveform_id)[0]["evidence_id"], evidence_id)
        self.assertEqual({path: path.stat().st_mtime_ns for path in paths}, before)

    def test_concurrent_same_id_writers_are_idempotent(self) -> None:
        evidence = _evidence()
        results: list[str] = []
        failures: list[BaseException] = []
        barrier = threading.Barrier(8)

        def worker() -> None:
            try:
                barrier.wait(timeout=10)
                results.append(self.store.publish_evidence(copy.deepcopy(evidence)))
            except BaseException as exc:  # preserve the actual concurrent failure
                failures.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(8)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)
        self.assertEqual(failures, [])
        self.assertEqual(results, [evidence["evidence_id"]] * 8)
        self.assertEqual(len(list((self.store_root / "evidence").glob("*.json"))), 1)

    def test_concurrent_conflicting_bytes_never_replace_the_winner(self) -> None:
        collision_id = "c" * 64
        first = _evidence()
        second = copy.deepcopy(first)
        second["track_sha256"] = "b" * 64
        first["evidence_id"] = collision_id
        second["evidence_id"] = collision_id
        results: list[str] = []
        failures: list[BaseException] = []
        barrier = threading.Barrier(2)

        def worker(value: dict) -> None:
            try:
                barrier.wait(timeout=10)
                results.append(self.store.publish_evidence(value))
            except BaseException as exc:
                failures.append(exc)

        with patch.object(contracts, "compute_evidence_id", return_value=collision_id), patch.dict(
            evidence_store._KIND_CONFIG,
            {"evidence": (contracts.validate_evidence, lambda _value: collision_id, "evidence_id", 64 * 1024 * 1024)},
        ):
            threads = [threading.Thread(target=worker, args=(value,)) for value in (first, second)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=20)
        self.assertLessEqual(len(results), 1)
        self.assertLessEqual(len(failures), 1)
        self.assertEqual(len(results) + len(failures), 2)
        target = self.store_root / "evidence" / f"{collision_id}.json"
        self.assertTrue(target.is_file())
        self.assertIn(target.read_bytes(), {contracts.canonical_json_bytes(first), contracts.canonical_json_bytes(second)})

    def test_public_api_returns_and_errors_never_leak_paths(self) -> None:
        root_text = str(self.store_root)
        with self.assertRaises(evidence_store.MusicStoreError) as failure:
            self.store.read_evidence(root_text)
        self.assertNotIn(root_text, str(failure.exception))
        self.assertNotIn(str(Path(root_text).resolve()), str(failure.exception))
        with patch.object(self.store._boundary, "flush_private_file", side_effect=OSError(root_text)):
            with self.assertRaises(evidence_store.MusicStoreError) as failure:
                self.store.publish_evidence(_evidence())
        self.assertNotIn(root_text, str(failure.exception))
        evidence_id = self.store.publish_evidence(_evidence())
        self.assertIsInstance(evidence_id, str)
        self.assertNotIn(root_text, repr(evidence_id))
        self.assertIsNone(self.store.root)


if __name__ == "__main__":
    unittest.main()
