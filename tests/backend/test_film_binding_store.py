from __future__ import annotations

import copy
import hashlib
import json
import os
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests.backend.helpers import repository_root


_PROJECT_ID = "prj_" + "9" * 32
_ENROLLMENT_ID = "imgkey_" + "a" * 32


class _Lock:
    def __init__(self, lock: threading.RLock) -> None:
        self._lock = lock

    def acquire(self, blocking: bool = True) -> bool:
        return self._lock.acquire(blocking)

    def release(self) -> None:
        self._lock.release()

    def close(self) -> None:
        self.release()


_LOCKS: dict[str, threading.RLock] = {}
_LOCKS_GUARD = threading.Lock()


class _Boundary:
    def __init__(self) -> None:
        self._volume = "test-volume"

    def _identity(self, path: Path, directory: bool) -> SimpleNamespace:
        stat = path.stat()
        return SimpleNamespace(
            is_directory=directory,
            is_reparse=False,
            size=0 if directory else stat.st_size,
            file_id=(self._volume, stat.st_ino),
            volume_serial=self._volume,
        )

    def open_existing(self, path: Path, *, directory: bool, **_kwargs):
        path = Path(path)
        if path.is_symlink() or not path.exists() or path.is_dir() is not directory:
            raise FileNotFoundError(path)
        return SimpleNamespace(path=path, closed=False), self._identity(path, directory)

    def read_handle_bytes(self, handle, *, max_bytes: int) -> bytes:
        payload = Path(handle.path).read_bytes()
        if len(payload) > max_bytes:
            raise ValueError("read bound exceeded")
        return payload

    def identity_from_fd(self, fd: int, _path: Path):
        stat = os.fstat(fd)
        return SimpleNamespace(
            is_directory=False,
            is_reparse=False,
            size=stat.st_size,
            file_id=(self._volume, stat.st_ino),
            volume_serial=self._volume,
        )

    def enumerate_child_entries(self, parent_handle, _parent_path: Path, *, max_entries: int):
        entries = []
        with os.scandir(parent_handle.path) as iterator:
            for entry in iterator:
                name = entry.name
                child = Path(parent_handle.path) / name
                entries.append((name, self._identity(child, child.is_dir())))
                if len(entries) > max_entries:
                    raise OSError("directory entry count exceeded")
        return entries

    def open_child_existing(self, parent_handle, _parent_path: Path, name: str, *, directory: bool):
        return self.open_existing(Path(parent_handle.path) / name, directory=directory)

    def ensure_private_node(self, path: Path, *, directory: bool) -> None:
        path = Path(path)
        if path.exists() or path.is_symlink():
            if path.is_symlink() or path.is_dir() is not directory:
                raise OSError("wrong private node")
            return
        if directory:
            path.mkdir(parents=True)
            os.chmod(path, 0o700)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
            fd = os.open(path, flags, 0o600)
            os.close(fd)

    def revalidate_directory(self, path: Path, expected) -> None:
        _handle, actual = self.open_existing(Path(path), directory=True)
        if actual.file_id != expected.file_id or actual.volume_serial != expected.volume_serial:
            raise OSError("directory identity changed")

    def pin_directory(self, path: Path):
        _handle, identity = self.open_existing(Path(path), directory=True)
        return identity

    def read_manifest(self, path: Path, **kwargs) -> dict:
        return json.loads(
            (Path(path) / "project.json").read_text(encoding="utf-8"),
            object_pairs_hook=kwargs.get("object_pairs_hook"),
        )

    def project_lock(self, path: Path):
        key = str(Path(path))
        with _LOCKS_GUARD:
            lock = _LOCKS.setdefault(key, threading.RLock())
        return _Lock(lock)

    def link_no_replace(self, source, parent, name: str) -> None:
        target = Path(parent.path) / name
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
        os.link(Path(source.path), target)

    def fsync_parent(self, _path: Path) -> None:
        return None

    def unlink_handle_bound(self, path: Path, expected, *, expected_sha256=None, max_bytes=0, **_kwargs) -> bool:
        path = Path(path)
        if path.is_symlink() or not path.is_file():
            return False
        actual = self._identity(path, False)
        if actual.file_id != expected.file_id or actual.volume_serial != expected.volume_serial:
            return False
        raw = path.read_bytes()
        if len(raw) > max_bytes:
            return False
        if expected_sha256 is not None and hashlib.sha256(raw).hexdigest() != expected_sha256:
            return False
        path.unlink()
        return True


class FilmBindingStoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        import importlib.util
        import sys

        root = repository_root()
        dashboard = root / "backend" / "film-suite" / "dashboard"
        generation_name = "film_store_test_generation"
        generation_spec = importlib.util.spec_from_file_location(
            generation_name,
            dashboard / "generation" / "__init__.py",
            submodule_search_locations=[str(dashboard / "generation")],
        )
        assert generation_spec and generation_spec.loader
        generation = importlib.util.module_from_spec(generation_spec)
        sys.modules[generation_name] = generation
        generation_spec.loader.exec_module(generation)
        core_name = "film_store_test_core"
        core_spec = importlib.util.spec_from_file_location(
            core_name,
            dashboard / "studio_core" / "image_core" / "__init__.py",
            submodule_search_locations=[str(dashboard / "studio_core" / "image_core")],
        )
        assert core_spec and core_spec.loader
        core = importlib.util.module_from_spec(core_spec)
        sys.modules[core_name] = core
        core_spec.loader.exec_module(core)
        cls.store_module = __import__(f"{core_name}.film_binding_store", fromlist=["FilmBindingStore"])
        cls.core = core

    def setUp(self) -> None:
        self.tempdir = self.enterContext(__import__("tempfile").TemporaryDirectory())
        self.project = Path(self.tempdir) / "project"
        self.project.mkdir()
        (self.project / "project.json").write_text(
            json.dumps(
                {
                    "schema": "studio.project/1",
                    "project_id": _PROJECT_ID,
                    "revision": 1,
                    "name": "Test project",
                    "approved_roots": [],
                }
            ),
            encoding="utf-8",
        )
        key = b"k" * 32
        self.authority = self.core.HmacImageOwnerAuthority(
            key,
            _ENROLLMENT_ID,
            hashlib.sha256(key).hexdigest(),
        )
        self.boundary = _Boundary()
        self.current_time = ["2026-09-12T12:00:00Z"]
        self.store = self.store_module.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )

    def empty_state(self, revision: int = 1) -> dict[str, object]:
        return {
            "schema": "studio.image-bindings/2",
            "project_id": _PROJECT_ID,
            "revision": revision,
            "updated_at": "2026-09-12T12:00:00Z",
            "receipt_key_fingerprint": self.authority.receipt_key_fingerprint,
            "receipt_key_enrollment_id": self.authority.receipt_key_enrollment_id,
            "state": {
                "bindings": [],
                "receipts": [],
                "receipt_floor_at": "2026-09-12T12:00:00Z",
            },
        }

    def binding_state(self, target, revision: int = 1) -> dict[str, object]:
        fixture = json.loads(
            (
                repository_root()
                / "tests"
                / "fixtures"
                / "image-contract"
                / "examples"
                / "bindings-v1.json"
            ).read_text(encoding="utf-8")
        )
        candidate = self.empty_state(revision=revision)
        binding = copy.deepcopy(fixture["state"]["bindings"][0])
        binding["binding_id"] = target.binding_id
        binding["film_reference_id"] = target.film_reference_id
        candidate["state"]["bindings"] = [binding]
        return candidate

    def _fixture_store(self):
        fixture = json.loads(
            (
                repository_root()
                / "tests"
                / "fixtures"
                / "image-contract"
                / "examples"
                / "bindings-v1.json"
            ).read_text(encoding="utf-8")
        )
        authority = SimpleNamespace(
            receipt_key_enrollment_id=fixture["receipt_key_enrollment_id"],
            receipt_key_fingerprint=fixture["receipt_key_fingerprint"],
        )
        store = self.store_module.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=authority,
            clock=lambda: "2026-09-12T12:01:00Z",
        )
        root = self.project / "state" / "image-bindings"
        root.mkdir(parents=True)
        empty = copy.deepcopy(fixture)
        empty["revision"] = 1
        empty["state"]["bindings"] = []
        empty["state"]["receipts"] = []
        (root / ("r00000000000000000001-append-imgop_" + "a" * 32 + ".json")).write_bytes(
            store._canonical_bytes(empty)
        )
        (root / ("r00000000000000000002-append-imgop_" + "1" * 32 + ".json")).write_bytes(
            store._canonical_bytes(fixture)
        )
        return store, fixture

    def test_duplicate_project_manifest_keys_fail_closed(self) -> None:
        (self.project / "project.json").write_text(
            '{"project_id":"' + _PROJECT_ID + '","project_id":"' + _PROJECT_ID + '"}',
            encoding="utf-8",
        )
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store_module.FilmBindingStore(
                self.project,
                boundary=self.boundary,
                authority=self.authority,
            )
        self.assertEqual(raised.exception.code, "project-manifest-unavailable")

    def test_constructor_rejects_malformed_project_paths_with_a_stable_error(self) -> None:
        malformed_values = (None, 1, [], {}, object(), "project\x00name")
        for malformed in malformed_values:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store_module.FilmBindingStore(
                    malformed,
                    boundary=self.boundary,
                    authority=self.authority,
                )
            self.assertEqual(raised.exception.code, "project-path-invalid")

    def test_constructor_normalizes_ordinary_fspath_failures_but_preserves_process_control(self) -> None:
        class BrokenPath:
            def __init__(self, error):
                self.error = error

            def __fspath__(self):
                raise self.error

        for error in (RuntimeError("runtime"), OSError("os"), TypeError("type"), ValueError("value")):
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store_module.FilmBindingStore(
                    BrokenPath(error),
                    boundary=self.boundary,
                    authority=self.authority,
                )
            self.assertEqual(raised.exception.code, "project-path-invalid")

        for error_type in (KeyboardInterrupt, SystemExit, GeneratorExit):
            with self.assertRaises(error_type):
                self.store_module.FilmBindingStore(
                    BrokenPath(error_type("process-control")),
                    boundary=self.boundary,
                    authority=self.authority,
                )

        class ExplodingStringPath:
            def __str__(self):
                raise RuntimeError("string coercion failed")

        with mock.patch.object(self.store_module, "Path", return_value=ExplodingStringPath()):
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store_module.FilmBindingStore(
                    "synthetic",
                    boundary=self.boundary,
                    authority=self.authority,
                )
        self.assertEqual(raised.exception.code, "project-path-invalid")

    def test_public_malformed_values_fail_with_store_domain_errors(self) -> None:
        operation_id = "imgop_" + "9" * 32
        malformed_calls = (
            (lambda: self.store.publish_initial(None, operation_id), "candidate-shape"),
            (lambda: self.store.publish_initial(self.empty_state(), None), "operation-id-invalid"),
            (lambda: self.store.publish_next(True, self.empty_state(revision=2), operation_id), "revision-invalid"),
            (lambda: self.store.publish_next(1, None, operation_id), "candidate-shape"),
            (lambda: self.store.upgrade_v1_to_v2(None), "operation-id-invalid"),
            (lambda: self.store.upgrade_v1_to_v2(operation_id, expected_revision=True), "revision-invalid"),
        )
        for call, code in malformed_calls:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                call()
            self.assertEqual(raised.exception.code, code)

        target = self.store.mint_binding_target()
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(
                self.binding_state(target),
                operation_id,
                target=object(),
            )
        self.assertEqual(raised.exception.code, "binding-target-invalid")

    def test_malformed_clock_does_not_escape_during_upgrade(self) -> None:
        store, fixture = self._fixture_store()
        malformed_clock = self.store_module.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=SimpleNamespace(
                receipt_key_enrollment_id=fixture["receipt_key_enrollment_id"],
                receipt_key_fingerprint=fixture["receipt_key_fingerprint"],
            ),
            clock=object(),
        )
        try:
            malformed_clock.upgrade_v1_to_v2("imgop_" + "c" * 32)
        except Exception as raised:
            self.assertIs(type(raised), self.store_module.FilmBindingStoreError)
            self.assertEqual(raised.code, "clock-invalid")
        else:
            self.fail("malformed clock unexpectedly succeeded")

    def test_package_exports_the_owner_store_slice(self) -> None:
        self.assertIs(self.core.FilmBindingStore, self.store_module.FilmBindingStore)
        self.assertIs(self.core.FilmBindingStoreError, self.store_module.FilmBindingStoreError)
        self.assertIs(self.core.BindingTarget, self.store_module.BindingTarget)
        self.assertIs(self.core.MAX_PENDING_TARGETS, self.store_module.MAX_PENDING_TARGETS)
        self.assertIs(self.core.TARGET_TTL_SECONDS, self.store_module.TARGET_TTL_SECONDS)

    def test_copying_a_store_is_rejected_with_a_stable_domain_error(self) -> None:
        for copier in (copy.copy, copy.deepcopy):
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                copier(self.store)
            self.assertEqual(raised.exception.code, "store-not-copyable")

    def test_pickle_store_and_store_target_pair_are_rejected_with_a_stable_domain_error(self) -> None:
        import pickle

        target = self.store.mint_binding_target()
        values = (self.store, (self.store, target))
        for value in values:
            for protocol in range(pickle.HIGHEST_PROTOCOL + 1):
                with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                    pickle.dumps(value, protocol=protocol)
                self.assertEqual(raised.exception.code, "store-not-copyable")
        for reducer in (
            lambda: self.store.__reduce__(),
            lambda: self.store.__reduce_ex__(pickle.HIGHEST_PROTOCOL),
            self.store.__getstate__,
        ):
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                reducer()
            self.assertEqual(raised.exception.code, "store-not-copyable")

    def test_absent_store_has_cas_zero_and_first_v2_publish_is_owner_safe(self) -> None:
        self.assertEqual(self.store.current_revision(), 0)
        target = self.store.mint_binding_target()
        self.assertRegex(target.binding_id, r"^imgbind_[0-9a-f]{32}$")
        self.assertRegex(target.film_reference_id, r"^filmref_[0-9a-f]{32}$")
        self.assertEqual(self.store.current_revision(), 0)
        self.assertEqual(list((self.project / "state").iterdir()) if (self.project / "state").exists() else [], [])
        published = self.store.publish_initial(self.empty_state(), "imgop_" + "1" * 32)
        self.assertEqual(published, self.empty_state())
        self.assertEqual(self.store.current_revision(), 1)
        self.assertEqual(self.store.load(), self.empty_state())

    def test_first_v1_mutation_projects_losslessly_to_v2(self) -> None:
        store, fixture = self._fixture_store()
        original = copy.deepcopy(fixture)
        upgraded = store.upgrade_v1_to_v2("imgop_" + "2" * 32)
        self.assertEqual(upgraded["schema"], "studio.image-bindings/2")
        self.assertEqual(upgraded["revision"], 3)
        for field in ("project_id", "state", "receipt_key_enrollment_id", "receipt_key_fingerprint"):
            self.assertEqual(upgraded[field], original[field])
        self.assertEqual(
            upgraded["state"]["bindings"][0]["adoptions"][0]["snapshot"],
            original["state"]["bindings"][0]["adoptions"][0]["snapshot"],
        )
        self.assertEqual(store.load(), upgraded)

    def test_existing_empty_store_uses_positive_cas_and_zero_is_rejected(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "3" * 32)
        self.assertEqual(self.store.current_revision(), 1)
        candidate = self.empty_state(revision=10)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_next(0, candidate, "imgop_" + "4" * 32)
        self.assertEqual(raised.exception.code, "revision-invalid")
        self.assertEqual(self.store.current_revision(), 1)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_next(9, candidate, "imgop_" + "5" * 32)
        self.assertEqual(raised.exception.code, "revision-conflict")

    def test_nonempty_publication_requires_the_exact_owner_minted_target(self) -> None:
        fixture = json.loads(
            (
                repository_root()
                / "tests"
                / "fixtures"
                / "image-contract"
                / "examples"
                / "bindings-v1.json"
            ).read_text(encoding="utf-8")
        )
        candidate = self.empty_state()
        candidate["state"]["bindings"] = [copy.deepcopy(fixture["state"]["bindings"][0])]
        binding = candidate["state"]["bindings"][0]
        target = self.store.mint_binding_target()
        binding["binding_id"] = target.binding_id
        binding["film_reference_id"] = target.film_reference_id
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(candidate, "imgop_" + "6" * 32)
        self.assertEqual(raised.exception.code, "binding-target-invalid")
        forged = self.store_module.BindingTarget(target.binding_id, target.film_reference_id, b"x")
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(candidate, "imgop_" + "7" * 32, target=forged)
        self.assertEqual(raised.exception.code, "binding-target-invalid")
        copied = self.store_module.BindingTarget(target.binding_id, target.film_reference_id, target._nonce)
        self.assertEqual(copied, target)
        self.assertIsNot(copied, target)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(candidate, "imgop_" + "8" * 32, target=copied)
        self.assertEqual(raised.exception.code, "binding-target-invalid")
        self.assertEqual(self.store.current_revision(), 0)

    def test_pending_targets_have_a_finite_capacity_and_stable_refusal(self) -> None:
        for _index in range(self.store_module.MAX_PENDING_TARGETS):
            self.store.mint_binding_target()
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.mint_binding_target()
        self.assertEqual(raised.exception.code, "pending-target-capacity-exceeded")
        self.assertEqual(len(self.store._issued_targets), self.store_module.MAX_PENDING_TARGETS)

    def test_abandon_binding_target_requires_exact_identity_and_is_write_free(self) -> None:
        target = self.store.mint_binding_target()
        forged = self.store_module.BindingTarget(target.binding_id, target.film_reference_id, b"x")
        copied = self.store_module.BindingTarget(target.binding_id, target.film_reference_id, target._nonce)

        for invalid in (forged, copied, object()):
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.abandon_binding_target(invalid)
            self.assertEqual(raised.exception.code, "binding-target-invalid")
        self.assertIn(target, self.store._issued_targets)

        self.assertIsNone(self.store.abandon_binding_target(target))
        self.assertEqual(self.store.current_revision(), 0)
        self.assertNotIn(target, self.store._issued_targets)
        self.assertEqual(self.store._target_expiry_heap, [])
        self.assertFalse((self.project / "state").exists())
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.abandon_binding_target(target)
        self.assertEqual(raised.exception.code, "binding-target-invalid")

    def test_abandon_expired_target_releases_it_before_reporting_expiry(self) -> None:
        target = self.store.mint_binding_target()
        self.current_time[0] = "2026-09-12T12:15:01Z"

        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.abandon_binding_target(target)

        self.assertEqual(raised.exception.code, "binding-target-expired")
        self.assertNotIn(target, self.store._issued_targets)
        self.assertEqual(self.store._target_expiry_heap, [])

    def test_expired_target_is_rejected_and_removed_with_a_stable_error(self) -> None:
        target = self.store.mint_binding_target()
        self.current_time[0] = "2026-09-12T12:15:01Z"
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(
                self.binding_state(target),
                "imgop_" + "1" * 32,
                target=target,
            )
        self.assertEqual(raised.exception.code, "binding-target-expired")
        self.assertEqual(self.store.current_revision(), 0)
        self.store.mint_binding_target()

    def test_failed_publication_keeps_target_for_a_retry(self) -> None:
        target = self.store.mint_binding_target()
        candidate = self.binding_state(target)
        original_link = self.boundary.link_no_replace

        def fail_once(_source, _parent, _name: str) -> None:
            raise OSError("publication failed")

        self.boundary.link_no_replace = fail_once
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.publish_initial(candidate, "imgop_" + "2" * 32, target=target)
            self.assertEqual(raised.exception.code, "state-publication-failed")
        finally:
            self.boundary.link_no_replace = original_link
        self.assertEqual(self.store.publish_initial(candidate, "imgop_" + "2" * 32, target=target), candidate)

    def test_successful_publication_consumes_target_and_reuse_is_rejected(self) -> None:
        target = self.store.mint_binding_target()
        candidate = self.binding_state(target)
        operation_id = "imgop_" + "3" * 32
        self.store.publish_initial(candidate, operation_id, target=target)
        self.assertEqual(len(self.store._issued_targets), 0)
        self.assertEqual(len(self.store._target_expiry_heap), 0)
        retry_candidate = copy.deepcopy(candidate)
        retry_candidate["revision"] = 2
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_next(1, retry_candidate, "imgop_" + "4" * 32, target=target)
        self.assertEqual(raised.exception.code, "binding-target-unused")
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(candidate, operation_id, target=target)
        self.assertEqual(raised.exception.code, "binding-target-unused")

    def test_target_minted_by_a_separate_store_instance_is_rejected(self) -> None:
        second = self.store_module.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        target = self.store.mint_binding_target()
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            second.publish_initial(self.binding_state(target), "imgop_" + "4" * 32, target=target)
        self.assertEqual(raised.exception.code, "binding-target-invalid")

    def test_restart_can_replay_durable_publication_without_a_live_target(self) -> None:
        target = self.store.mint_binding_target()
        candidate = self.binding_state(target)
        operation_id = "imgop_" + "5" * 32
        self.assertEqual(self.store.publish_initial(candidate, operation_id, target=target), candidate)
        restarted = self.store_module.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        self.assertEqual(restarted.publish_initial(candidate, operation_id), candidate)
        restart_project = Path(self.tempdir) / "restart-project"
        restart_project.mkdir()
        (restart_project / "project.json").write_text(
            json.dumps({"project_id": _PROJECT_ID}),
            encoding="utf-8",
        )
        pending_store = self.store_module.FilmBindingStore(
            restart_project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        pending = pending_store.mint_binding_target()
        restarted_empty = self.store_module.FilmBindingStore(
            restart_project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            restarted_empty.publish_initial(
                self.binding_state(pending),
                "imgop_" + "6" * 32,
                target=pending,
            )
        self.assertEqual(raised.exception.code, "binding-target-invalid")

    def test_lost_publication_ack_replays_durable_state_without_a_target(self) -> None:
        target = self.store.mint_binding_target()
        candidate = self.binding_state(target)
        operation_id = "imgop_" + "7" * 32
        final_name = "r00000000000000000001-append-" + operation_id + ".json"
        original_read = self.boundary.read_handle_bytes

        def fail_final_read(handle, *, max_bytes: int) -> bytes:
            if Path(handle.path).name == final_name:
                raise OSError("ack lost after durable publication")
            return original_read(handle, max_bytes=max_bytes)

        self.boundary.read_handle_bytes = fail_final_read
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError):
                self.store.publish_initial(candidate, operation_id, target=target)
        finally:
            self.boundary.read_handle_bytes = original_read
        self.assertIn(target, self.store._issued_targets)
        self.assertEqual(self.store.publish_initial(candidate, operation_id), candidate)
        self.assertNotIn(target, self.store._issued_targets)

    def test_append_replay_is_exact_after_a_later_append(self) -> None:
        store, fixture = self._fixture_store()
        first = self.store_module.project_bindings_v1_to_v2(fixture, _PROJECT_ID)
        first["revision"] = 3
        first["updated_at"] = "2026-09-12T12:01:00Z"
        operation_id = "imgop_" + "8" * 32
        self.assertEqual(store.publish_next(2, first, operation_id), first)
        later = copy.deepcopy(first)
        later["revision"] = 4
        later["updated_at"] = "2026-09-12T12:02:00Z"
        store.publish_next(3, later, "imgop_" + "9" * 32)
        replay = store.publish_next(2, first, operation_id)
        self.assertEqual(replay, first)
        changed = copy.deepcopy(first)
        changed["updated_at"] = "2026-09-12T12:03:00Z"
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            store.publish_next(2, changed, operation_id)
        self.assertEqual(raised.exception.code, "operation-conflict")

    def test_upgrade_replay_validates_supplied_revision_before_lookup(self) -> None:
        store, _fixture = self._fixture_store()
        operation_id = "imgop_" + "6" * 32
        first = store.upgrade_v1_to_v2(operation_id)
        self.assertEqual(store.upgrade_v1_to_v2(operation_id, expected_revision=2), first)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            store.upgrade_v1_to_v2(operation_id, expected_revision=1)
        self.assertEqual(raised.exception.code, "revision-conflict")
        for malformed in (True, "2", [], {}):
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                store.upgrade_v1_to_v2(operation_id, expected_revision=malformed)
            self.assertEqual(raised.exception.code, "revision-invalid")

    def test_upgrade_rejects_arbitrary_v2_record_sharing_operation_id(self) -> None:
        store, fixture = self._fixture_store()
        operation_id = "imgop_" + "7" * 32
        root = self.project / "state" / "image-bindings"
        arbitrary = self.empty_state(revision=3)
        arbitrary["receipt_key_enrollment_id"] = fixture["receipt_key_enrollment_id"]
        arbitrary["receipt_key_fingerprint"] = fixture["receipt_key_fingerprint"]
        arbitrary["updated_at"] = "2099-01-01T00:00:00Z"
        (root / ("r00000000000000000003-upgrade-" + operation_id + ".json")).write_bytes(
            store._canonical_bytes(arbitrary)
        )
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            store.upgrade_v1_to_v2(operation_id, expected_revision=2)
        self.assertEqual(raised.exception.code, "upgrade-operation-invalid")

    def test_upgrade_requires_a_historical_v1_predecessor_for_replay(self) -> None:
        operation_id = "imgop_" + "8" * 32
        self.store.publish_initial(self.empty_state(), "imgop_" + "1" * 32)
        root = self.project / "state" / "image-bindings"
        (root / ("r00000000000000000002-upgrade-" + operation_id + ".json")).write_bytes(
            self.store._canonical_bytes(self.empty_state(revision=2))
        )
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.upgrade_v1_to_v2(operation_id)
        self.assertEqual(raised.exception.code, "upgrade-operation-invalid")

    def test_upgrade_operation_replays_after_a_later_append(self) -> None:
        store, _fixture = self._fixture_store()
        operation_id = "imgop_" + "5" * 32
        first = store.upgrade_v1_to_v2(operation_id)
        later = copy.deepcopy(first)
        later["revision"] = 4
        later["updated_at"] = "2026-09-12T12:02:00Z"
        store.publish_next(3, later, "imgop_" + "6" * 32)
        self.assertEqual(store.upgrade_v1_to_v2(operation_id), first)

    def test_operation_kind_collision_rejects_generic_append_as_upgrade(self) -> None:
        store, fixture = self._fixture_store()
        operation_id = "imgop_" + "c" * 32
        projected = self.store_module.project_bindings_v1_to_v2(fixture, _PROJECT_ID)
        projected["revision"] = 3
        projected["updated_at"] = "2099-01-01T00:00:00Z"
        self.assertEqual(store.publish_next(2, projected, operation_id), projected)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            store.upgrade_v1_to_v2(operation_id, expected_revision=2)
        self.assertEqual(raised.exception.code, "operation-conflict")

    def test_operation_kind_collision_rejects_upgrade_as_generic_append(self) -> None:
        store, _fixture = self._fixture_store()
        operation_id = "imgop_" + "d" * 32
        upgraded = store.upgrade_v1_to_v2(operation_id)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            store.publish_next(2, upgraded, operation_id)
        self.assertEqual(raised.exception.code, "operation-conflict")

    def test_upgrade_replay_rejects_malformed_filename_kind(self) -> None:
        store, fixture = self._fixture_store()
        root = self.project / "state" / "image-bindings"
        malformed = self.empty_state(revision=3)
        malformed["receipt_key_enrollment_id"] = fixture["receipt_key_enrollment_id"]
        malformed["receipt_key_fingerprint"] = fixture["receipt_key_fingerprint"]
        (root / ("r00000000000000000003-mystery-imgop_" + "e" * 32 + ".json")).write_bytes(
            store._canonical_bytes(malformed)
        )
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            store.load()
        self.assertEqual(raised.exception.code, "state-unknown-child")

    def test_upgrade_replay_remains_exact_after_a_later_append(self) -> None:
        store, _fixture = self._fixture_store()
        operation_id = "imgop_" + "f" * 32
        first = store.upgrade_v1_to_v2(operation_id)
        later = copy.deepcopy(first)
        later["revision"] = 4
        later["updated_at"] = "2026-09-12T12:02:00Z"
        store.publish_next(3, later, "imgop_" + "0" * 32)
        self.assertEqual(store.upgrade_v1_to_v2(operation_id), first)

    def test_separate_store_instances_converge_without_overwrite(self) -> None:
        second = self.store_module.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        candidate = self.empty_state()
        results: list[dict[str, object]] = []
        errors: list[Exception] = []

        def publish(store) -> None:
            try:
                results.append(store.publish_initial(copy.deepcopy(candidate), "imgop_" + "a" * 32))
            except Exception as exc:  # pragma: no cover - assertion below records the actual error
                errors.append(exc)

        first_thread = threading.Thread(target=publish, args=(self.store,))
        second_thread = threading.Thread(target=publish, args=(second,))
        first_thread.start()
        second_thread.start()
        first_thread.join()
        second_thread.join()
        self.assertEqual(errors, [])
        self.assertEqual(results, [candidate, candidate])
        self.assertEqual(
            [item.name for item in (self.project / "state" / "image-bindings").iterdir()],
            ["r00000000000000000001-append-imgop_" + "a" * 32 + ".json"],
        )

    def test_unknown_and_noncanonical_children_fail_closed_without_cleanup(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "b" * 32)
        root = self.project / "state" / "image-bindings"
        foreign = root / "foreign.tmp"
        foreign.write_bytes(b"foreign")
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.load()
        self.assertEqual(raised.exception.code, "state-unknown-child")
        self.assertEqual(foreign.read_bytes(), b"foreign")
        foreign.unlink()
        final = root / ("r00000000000000000001-append-imgop_" + "b" * 32 + ".json")
        original = final.read_bytes()
        final.write_bytes(original.replace(b",", b", ", 1))
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.load()
        self.assertEqual(raised.exception.code, "state-not-canonical")

    def test_posix_like_cleanup_residue_is_ignored_by_load_current_and_replay(self) -> None:
        root = self.project / "state" / "image-bindings"
        original_cleanup = self.boundary.unlink_handle_bound
        residue_index = {"value": 0}

        def retain_as_tombstone(path: Path, expected, **_kwargs) -> bool:
            del expected
            residue_index["value"] += 1
            residue = path.parent / (
                ".film-suite-tombstone-" + f"{residue_index['value']:032x}" + ".bin"
            )
            path.rename(residue)
            return True

        self.boundary.unlink_handle_bound = retain_as_tombstone
        operation_id = "imgop_" + "1" * 32
        try:
            candidate = self.empty_state()
            self.assertEqual(self.store.publish_initial(candidate, operation_id), candidate)
        finally:
            self.boundary.unlink_handle_bound = original_cleanup

        self.assertEqual(sorted(item.name for item in root.iterdir()), [
            ".film-suite-tombstone-00000000000000000000000000000001.bin",
            "r00000000000000000001-append-" + operation_id + ".json",
        ])
        self.assertEqual(self.store.load(), candidate)
        self.assertEqual(self.store.current_revision(), 1)
        self.assertEqual(self.store.publish_initial(candidate, operation_id), candidate)

    def test_malformed_tombstone_names_remain_rejected(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "2" * 32)
        root = self.project / "state" / "image-bindings"
        malformed_names = (
            ".film-suite-tombstone-" + "a" * 31 + ".bin",
            ".film-suite-tombstone-" + "a" * 33 + ".bin",
            ".film-suite-tombstone-" + "A" * 32 + ".bin",
            ".film-suite-tombstone-" + "a" * 32 + ".json",
            ".film-suite-tombstone-" + "a" * 32 + ".bin.bak",
        )
        for name in malformed_names:
            child = root / name
            child.write_bytes(b"")
            try:
                with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                    self.store.load()
                self.assertEqual(raised.exception.code, "state-unknown-child")
            finally:
                child.unlink()

    def test_internal_tombstone_residue_has_a_finite_allowance(self) -> None:
        root = self.project / "state" / "image-bindings"
        root.mkdir(parents=True)
        for index in range(self.store_module.MAX_INTERNAL_RESIDUES + 1):
            (root / (".film-suite-tombstone-" + f"{index + 1:032x}" + ".bin")).write_bytes(b"")
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.load()
        self.assertEqual(raised.exception.code, "state-internal-residue-count-exceeded")

    def test_enumeration_stops_at_maximum_plus_one(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "c" * 32)
        real_scandir = self.store_module.os.scandir
        consumed = {"count": 0}
        calls = {"count": 0}
        limit = self.store_module.MAX_STATE_FILES + self.store_module.MAX_INTERNAL_RESIDUES

        class BoundedEntries:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def __iter__(self):
                for index in range(limit + 1000):
                    consumed["count"] += 1
                    yield SimpleNamespace(name=f"r{index + 1:020d}-imgop_{'d' * 32}.json")

        def scandir(path):
            calls["count"] += 1
            return BoundedEntries()

        with mock.patch.object(self.store_module.os, "scandir", side_effect=scandir):
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.load()
        self.assertEqual(raised.exception.code, "state-directory-breadth-exceeded")
        self.assertEqual(consumed["count"], limit + 1)
        self.assertGreaterEqual(calls["count"], 1)

    def test_capacity_rejects_new_append_but_allows_exact_append_replay(self) -> None:
        root = self.project / "state" / "image-bindings"
        root.mkdir(parents=True)
        replay_operation = "imgop_" + "a" * 32
        for revision in range(1, self.store_module.MAX_STATE_FILES + 1):
            operation_id = replay_operation if revision == self.store_module.MAX_STATE_FILES else "imgop_" + f"{revision:032x}"
            state = self.empty_state(revision=revision)
            (root / f"r{revision:020d}-append-{operation_id}.json").write_bytes(
                self.store._canonical_bytes(state)
            )
        replay_candidate = self.empty_state(revision=self.store_module.MAX_STATE_FILES)
        self.assertEqual(
            self.store.publish_next(self.store_module.MAX_STATE_FILES - 1, replay_candidate, replay_operation),
            replay_candidate,
        )
        new_candidate = self.empty_state(revision=self.store_module.MAX_STATE_FILES + 1)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_next(
                self.store_module.MAX_STATE_FILES,
                new_candidate,
                "imgop_" + "b" * 32,
            )
        self.assertEqual(raised.exception.code, "state-file-count-exceeded")
        self.assertEqual(self.store.current_revision(), self.store_module.MAX_STATE_FILES)
        self.assertEqual(len(list(root.iterdir())), self.store_module.MAX_STATE_FILES)
        self.assertEqual(self.store.load(), replay_candidate)

    def test_capacity_rejects_new_upgrade_but_allows_exact_upgrade_replay(self) -> None:
        store, fixture = self._fixture_store()
        root = self.project / "state" / "image-bindings"
        source_v1 = copy.deepcopy(fixture)
        source_v1["state"]["bindings"] = []
        source_v1["state"]["receipts"] = []
        for child in root.iterdir():
            child.unlink()
        for revision in range(1, self.store_module.MAX_STATE_FILES + 1):
            state = copy.deepcopy(source_v1)
            state["revision"] = revision
            (root / f"r{revision:020d}-append-imgop_{revision:032x}.json").write_bytes(
                store._canonical_bytes(state)
            )
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            store.upgrade_v1_to_v2("imgop_" + "b" * 32, expected_revision=self.store_module.MAX_STATE_FILES)
        self.assertEqual(raised.exception.code, "state-file-count-exceeded")
        self.assertEqual(store.current_revision(), self.store_module.MAX_STATE_FILES)
        self.assertEqual(len(list(root.iterdir())), self.store_module.MAX_STATE_FILES)

        replay_project = Path(self.tempdir) / "upgrade-replay-project"
        replay_project.mkdir()
        (replay_project / "project.json").write_text(
            json.dumps({"project_id": _PROJECT_ID}), encoding="utf-8"
        )
        replay_store = self.store_module.FilmBindingStore(
            replay_project,
            boundary=self.boundary,
            authority=SimpleNamespace(
                receipt_key_enrollment_id=fixture["receipt_key_enrollment_id"],
                receipt_key_fingerprint=fixture["receipt_key_fingerprint"],
            ),
            clock=lambda: "2026-09-12T12:01:00Z",
        )
        replay_root = replay_project / "state" / "image-bindings"
        replay_root.mkdir(parents=True)
        replay_operation = "imgop_" + "c" * 32
        for revision in range(1, self.store_module.MAX_STATE_FILES):
            state = copy.deepcopy(source_v1)
            state["revision"] = revision
            (replay_root / f"r{revision:020d}-append-imgop_{revision:032x}.json").write_bytes(
                replay_store._canonical_bytes(state)
            )
        projected = self.store_module.project_bindings_v1_to_v2(source_v1, _PROJECT_ID)
        projected["revision"] = self.store_module.MAX_STATE_FILES
        projected["updated_at"] = "2026-09-12T12:01:00Z"
        (replay_root / f"r{self.store_module.MAX_STATE_FILES:020d}-upgrade-{replay_operation}.json").write_bytes(
            replay_store._canonical_bytes(projected)
        )
        self.assertEqual(replay_store.upgrade_v1_to_v2(replay_operation, expected_revision=self.store_module.MAX_STATE_FILES - 1), projected)
        self.assertEqual(len(list(replay_root.iterdir())), self.store_module.MAX_STATE_FILES)
        self.assertEqual(replay_store.load(), projected)

    def test_publish_revalidates_root_after_final_parent_flush(self) -> None:
        root = self.project / "state" / "image-bindings"
        original_root = root.with_name("image-bindings-original")
        original_flush = self.boundary.fsync_parent
        calls = {"count": 0}

        def rebind_after_final_flush(path: Path) -> None:
            calls["count"] += 1
            original_flush(path)
            if calls["count"] == 2:
                root.rename(original_root)
                root.mkdir()

        self.boundary.fsync_parent = rebind_after_final_flush
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.publish_initial(self.empty_state(), "imgop_" + "d" * 32)
            self.assertIn(raised.exception.code, {"state-parent-identity-changed", "project-identity-changed"})
        finally:
            self.boundary.fsync_parent = original_flush
            if original_root.exists():
                if root.exists():
                    root.rmdir()
                original_root.rename(root)
        self.assertEqual(calls["count"], 2)
        self.assertEqual(
            [item.name for item in root.iterdir()],
            ["r00000000000000000001-append-imgop_" + "d" * 32 + ".json"],
        )

    def test_publish_flushes_the_pinned_root_handle_not_its_spelled_path(self) -> None:
        root = self.project / "state" / "image-bindings"
        pinned_calls = []

        def flush_pinned(handle, *, expected) -> None:
            pinned_calls.append((handle, expected))
            self.assertEqual(Path(handle.path), root)
            self.assertTrue(expected.is_directory)

        def fail_path_flush(_path: Path) -> None:
            raise AssertionError("path-based parent flush was used")

        self.boundary.fsync_directory_handle = flush_pinned
        self.boundary.fsync_parent = fail_path_flush
        published = self.store.publish_initial(self.empty_state(), "imgop_" + "1" * 32)
        self.assertEqual(published, self.empty_state())
        self.assertEqual(len(pinned_calls), 2)
        self.assertIs(pinned_calls[0][1], pinned_calls[1][1])

    def test_load_revalidates_root_after_final_read(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "e" * 32)
        root = self.project / "state" / "image-bindings"
        original_root = root.with_name("image-bindings-original")
        original_load = self.store._load_records_locked

        def rebind_after_read(*args, **kwargs):
            result = original_load(*args, **kwargs)
            root.rename(original_root)
            root.mkdir()
            return result

        self.store._load_records_locked = rebind_after_read
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.load()
            self.assertEqual(raised.exception.code, "state-parent-identity-changed")
        finally:
            self.store._load_records_locked = original_load
            if original_root.exists():
                if root.exists():
                    root.rmdir()
                original_root.rename(root)

    def test_current_revision_revalidates_root_after_final_read(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "f" * 32)
        root = self.project / "state" / "image-bindings"
        original_root = root.with_name("image-bindings-original")
        original_load = self.store._load_records_locked

        def rebind_after_read(*args, **kwargs):
            result = original_load(*args, **kwargs)
            root.rename(original_root)
            root.mkdir()
            return result

        self.store._load_records_locked = rebind_after_read
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.current_revision()
            self.assertEqual(raised.exception.code, "state-parent-identity-changed")
        finally:
            self.store._load_records_locked = original_load
            if original_root.exists():
                if root.exists():
                    root.rmdir()
                original_root.rename(root)

    def test_mint_revalidates_root_after_final_read(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "0" * 32)
        root = self.project / "state" / "image-bindings"
        original_root = root.with_name("image-bindings-original")
        original_load = self.store._load_records_locked

        def rebind_after_read(*args, **kwargs):
            result = original_load(*args, **kwargs)
            root.rename(original_root)
            root.mkdir()
            return result

        self.store._load_records_locked = rebind_after_read
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.mint_binding_target()
            self.assertEqual(raised.exception.code, "state-parent-identity-changed")
        finally:
            self.store._load_records_locked = original_load
            if original_root.exists():
                if root.exists():
                    root.rmdir()
                original_root.rename(root)

    def test_upgrade_replay_revalidates_root_after_final_read(self) -> None:
        store, _fixture = self._fixture_store()
        operation_id = "imgop_" + "9" * 32
        expected = store.upgrade_v1_to_v2(operation_id)
        root = self.project / "state" / "image-bindings"
        original_root = root.with_name("image-bindings-original")
        original_load = store._load_records_locked

        def rebind_after_read(*args, **kwargs):
            result = original_load(*args, **kwargs)
            root.rename(original_root)
            root.mkdir()
            return result

        store._load_records_locked = rebind_after_read
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                store.upgrade_v1_to_v2(operation_id, expected_revision=2)
            self.assertEqual(raised.exception.code, "state-parent-identity-changed")
        finally:
            store._load_records_locked = original_load
            if original_root.exists():
                if root.exists():
                    root.rmdir()
                original_root.rename(root)
        self.assertEqual(expected["revision"], 3)

    def test_parent_and_project_rebinds_fail_closed(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "e" * 32)
        root = self.project / "state" / "image-bindings"
        original_root = root.with_name("image-bindings-original")
        root.rename(original_root)
        root.mkdir()
        (root / "foreign").write_bytes(b"foreign")
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.load()
        self.assertIn(raised.exception.code, {"state-unknown-child", "state-parent-identity-changed"})
        (root / "foreign").unlink()
        root.rmdir()
        original_root.rename(root)

        original_project = self.project.with_name("project-original")
        self.project.rename(original_project)
        self.project.mkdir()
        (self.project / "project.json").write_text(
            json.dumps({"project_id": _PROJECT_ID}), encoding="utf-8"
        )
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.load()
        self.assertEqual(raised.exception.code, "project-identity-changed")

    def test_current_revision_revalidates_project_before_successful_return(self) -> None:
        original_revalidate = self.boundary.revalidate_directory
        original_project = self.project.with_name("project-original")
        calls = {"count": 0}

        def rebind_on_final_check(path: Path, expected) -> None:
            calls["count"] += 1
            if calls["count"] == 2:
                self.project.rename(original_project)
                self.project.mkdir()
            original_revalidate(path, expected)

        self.boundary.revalidate_directory = rebind_on_final_check
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.current_revision()
            self.assertEqual(raised.exception.code, "project-identity-changed")
        finally:
            self.boundary.revalidate_directory = original_revalidate
            if original_project.exists():
                self.project.rmdir()
                original_project.rename(self.project)
        self.assertEqual(calls["count"], 2)

    def test_state_parent_rebind_is_not_treated_as_an_absent_store(self) -> None:
        self.store.publish_initial(self.empty_state(), "imgop_" + "7" * 32)
        state = self.project / "state"
        original_state = self.project / "state-original"
        state.rename(original_state)
        state.mkdir()
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.load()
            self.assertIn(raised.exception.code, {"state-parent-identity-changed", "state-directory-invalid"})
        finally:
            state.rmdir()
            original_state.rename(state)

    def test_cycles_boolean_revisions_and_oversized_inputs_map_to_stable_errors(self) -> None:
        boolean_revision = self.empty_state()
        boolean_revision["revision"] = True
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(boolean_revision, "imgop_" + "f" * 32)
        self.assertEqual(raised.exception.code, "state-contract-invalid")

        cyclic = self.empty_state()
        cyclic["unexpected"] = cyclic
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(cyclic, "imgop_" + "0" * 32)
        self.assertEqual(raised.exception.code, "state-contract-invalid")

        oversized = self.empty_state()
        oversized["updated_at"] = "x" * (self.store_module.MAX_STATE_BYTES + 1)
        with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
            self.store.publish_initial(oversized, "imgop_" + "1" * 32)
        self.assertEqual(raised.exception.code, "state-contract-invalid")

    def test_native_path_boundary_publishes_and_reopens_without_replacement(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as temporary:
            temporary_root = Path(temporary)
            hermes_home = temporary_root / "hermes-home"
            project = temporary_root / "native-project"
            project.mkdir()
            (project / "project.json").write_text(
                json.dumps(
                    {
                        "schema": "hermes-film-project/v1",
                        "project_id": _PROJECT_ID,
                        "revision": 1,
                        "name": "Native test project",
                        "created_at": "2026-09-12T12:00:00Z",
                        "updated_at": "2026-09-12T12:00:00Z",
                        "approved_roots": [],
                    }
                ),
                encoding="utf-8",
            )
            path_boundary = self.store._path_boundary_module()
            boundary = path_boundary.PathBoundary(hermes_home=hermes_home)
            native_store = self.store_module.FilmBindingStore(
                project,
                boundary=boundary,
                authority=self.authority,
                clock=lambda: "2026-09-12T12:00:00Z",
            )
            candidate = self.empty_state()
            published = native_store.publish_initial(candidate, "imgop_" + "2" * 32)
            self.assertEqual(published, candidate)
            self.assertEqual(native_store.load(), candidate)
            files = list((project / "state" / "image-bindings").iterdir())
            self.assertEqual([item.name for item in files], ["r00000000000000000001-append-imgop_" + "2" * 32 + ".json"])

    def test_publish_reopens_the_published_target_after_read(self) -> None:
        operation_id = "imgop_" + "a" * 32
        final_name = "r00000000000000000001-append-" + operation_id + ".json"
        target_opens = {"count": 0}
        original_open = self.boundary.open_existing

        def count_target_opens(path: Path, *, directory: bool, **kwargs):
            if not directory and Path(path).name == final_name:
                target_opens["count"] += 1
            return original_open(path, directory=directory, **kwargs)

        self.boundary.open_existing = count_target_opens
        try:
            candidate = self.empty_state()
            self.assertEqual(self.store.publish_initial(candidate, operation_id), candidate)
        finally:
            self.boundary.open_existing = original_open
        self.assertEqual(target_opens["count"], 2)
        self.assertEqual(self.store.load(), candidate)

    @unittest.skipUnless(os.name == "nt", "requires native Windows path")
    def test_native_target_identity_rejects_same_byte_replacement_after_read(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as temporary:
            temporary_root = Path(temporary)
            project = temporary_root / "native-target-replacement-project"
            project.mkdir()
            (project / "project.json").write_text(json.dumps({"project_id": _PROJECT_ID}), encoding="utf-8")
            boundary = self.store._path_boundary_module().PathBoundary(
                hermes_home=temporary_root / "hermes-home"
            )
            native_store = self.store_module.FilmBindingStore(
                project,
                boundary=boundary,
                authority=self.authority,
                clock=lambda: "2026-09-12T12:00:00Z",
            )
            operation_id = "imgop_" + "b" * 32
            final_name = "r00000000000000000001-append-" + operation_id + ".json"
            target = project / "state" / "image-bindings" / final_name
            original_open = native_store._open
            original_read = native_store._read_handle
            target_handle = {"value": None}
            replaced = {"done": False}

            def track_target_open(path: Path, *, directory: bool):
                handle, identity = original_open(path, directory=directory)
                if not directory and Path(path).name == final_name:
                    target_handle["value"] = handle
                return handle, identity

            def replace_after_read(handle):
                raw = original_read(handle)
                if handle is target_handle["value"] and not replaced["done"]:
                    target.unlink()
                    target.write_bytes(raw)
                    replaced["done"] = True
                return raw

            native_store._open = track_target_open
            native_store._read_handle = replace_after_read
            try:
                with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                    native_store.publish_initial(self.empty_state(), operation_id)
            finally:
                native_store._open = original_open
                native_store._read_handle = original_read
            self.assertTrue(replaced["done"])
            self.assertEqual(raised.exception.code, "state-publication-collision")
            self.assertTrue(target.exists())
            self.assertEqual(target.read_bytes(), native_store._canonical_bytes(self.empty_state()))

    def test_stage_identity_loss_preserves_same_byte_foreign_replacement(self) -> None:
        root = self.project / "state" / "image-bindings"
        operation_id = "imgop_" + "5" * 32
        stage = root / (".film-binding-stage-" + operation_id + ".json")
        raw = self.store._canonical_bytes(self.empty_state())
        original_open = self.boundary.open_existing
        replaced = {"done": False}

        def fail_first_stage_open(path: Path, *, directory: bool, **kwargs):
            path = Path(path)
            if path == stage and not replaced["done"]:
                replacement = path.read_bytes()
                path.unlink()
                path.write_bytes(replacement)
                replaced["done"] = True
                raise OSError("simulated-stage-open-failure")
            return original_open(path, directory=directory, **kwargs)

        self.boundary.open_existing = fail_first_stage_open
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.publish_initial(self.empty_state(), operation_id)
        finally:
            self.boundary.open_existing = original_open
        self.assertEqual(raised.exception.code, "uncertain-cleanup")
        self.assertTrue(stage.exists())
        self.assertEqual(stage.read_bytes(), raw)

    @unittest.skipUnless(os.name == "nt", "requires native Windows path")
    def test_native_stage_identity_loss_preserves_same_byte_foreign_replacement(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as temporary:
            temporary_root = Path(temporary)
            project = temporary_root / "native-stage-project"
            project.mkdir()
            (project / "project.json").write_text(json.dumps({"project_id": _PROJECT_ID}), encoding="utf-8")
            boundary = self.store._path_boundary_module().PathBoundary(
                hermes_home=temporary_root / "hermes-home"
            )
            native_store = self.store_module.FilmBindingStore(
                project,
                boundary=boundary,
                authority=self.authority,
                clock=lambda: "2026-09-12T12:00:00Z",
            )
            operation_id = "imgop_" + "6" * 32
            root = project / "state" / "image-bindings"
            stage = root / (".film-binding-stage-" + operation_id + ".json")
            original_open = native_store._open
            replaced = {"done": False}

            def fail_first_stage_open(path: Path, *, directory: bool):
                path = Path(path)
                if path == stage and not replaced["done"]:
                    replacement = path.read_bytes()
                    path.unlink()
                    path.write_bytes(replacement)
                    replaced["done"] = True
                    raise self.store_module.FilmBindingStoreError("simulated-stage-open-failure")
                return original_open(path, directory=directory)

            native_store._open = fail_first_stage_open
            try:
                with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                    native_store.publish_initial(self.empty_state(), operation_id)
            finally:
                native_store._open = original_open
            self.assertEqual(raised.exception.code, "uncertain-cleanup")
            self.assertTrue(stage.exists())
            self.assertEqual(stage.read_bytes(), native_store._canonical_bytes(self.empty_state()))

    def test_no_replace_collision_preserves_foreign_target_and_stage_is_cleaned(self) -> None:
        root = self.project / "state" / "image-bindings"
        original_link = self.boundary.link_no_replace

        def collision(source, parent, name: str) -> None:
            target = Path(parent.path) / name
            target.write_bytes(b"foreign target")
            raise FileExistsError(target)

        self.boundary.link_no_replace = collision
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.publish_initial(self.empty_state(), "imgop_" + "3" * 32)
        finally:
            self.boundary.link_no_replace = original_link
        self.assertEqual(raised.exception.code, "state-publication-collision")
        target = root / ("r00000000000000000001-append-imgop_" + "3" * 32 + ".json")
        self.assertEqual(target.read_bytes(), b"foreign target")
        self.assertEqual([item.name for item in root.iterdir()], [target.name])

    def test_readback_rebind_preserves_replacement_and_cleans_only_stage(self) -> None:
        root = self.project / "state" / "image-bindings"
        original_link = self.boundary.link_no_replace

        def rebind_after_link(source, parent, name: str) -> None:
            original_link(source, parent, name)
            target = Path(parent.path) / name
            raw = target.read_bytes()
            target.unlink()
            target.write_bytes(raw)

        self.boundary.link_no_replace = rebind_after_link
        try:
            with self.assertRaises(self.store_module.FilmBindingStoreError) as raised:
                self.store.publish_initial(self.empty_state(), "imgop_" + "4" * 32)
        finally:
            self.boundary.link_no_replace = original_link
        self.assertEqual(raised.exception.code, "state-publication-collision")
        target = root / ("r00000000000000000001-append-imgop_" + "4" * 32 + ".json")
        self.assertEqual(target.read_bytes(), self.store._canonical_bytes(self.empty_state()))
        self.assertEqual([item.name for item in root.iterdir()], [target.name])


if __name__ == "__main__":
    unittest.main()
