from __future__ import annotations

import hashlib
import hmac
import importlib
import importlib.util
import os
import shutil
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock
from types import ModuleType, SimpleNamespace
import copy

from tests.backend.helpers import repository_root, load_repository_plugin_api


_GENERATION_PACKAGE = "u4b_image_state_test_generation"
_IMAGE_CORE_PACKAGE = "u4b_image_state_test_core"


def _load_generation() -> ModuleType:
    directory = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _GENERATION_PACKAGE,
        directory / "__init__.py",
        submodule_search_locations=[str(directory)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("generation package unavailable")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_GENERATION_PACKAGE] = package
    spec.loader.exec_module(package)
    return package


def _load_image_core() -> ModuleType:
    directory = repository_root() / "backend" / "film-suite" / "dashboard" / "studio_core" / "image_core"
    spec = importlib.util.spec_from_file_location(
        _IMAGE_CORE_PACKAGE,
        directory / "__init__.py",
        submodule_search_locations=[str(directory)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("image core package unavailable")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_IMAGE_CORE_PACKAGE] = package
    spec.loader.exec_module(package)
    return package


class ImageOwnerAuthorityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_generation()
        cls.core = _load_image_core()

    def test_hmac_owner_authority_requires_profile_key_and_exact_fingerprint(self) -> None:
        key = b"k" * 32
        enrollment_id = "imgkey_" + "a" * 32
        fingerprint = hashlib.sha256(key).hexdigest()
        authority = self.core.HmacImageOwnerAuthority(key, enrollment_id, fingerprint)
        claim = b'{"schema":"studio.image-owner-claim/1"}'
        expected = "imgown_" + hmac.new(key, claim, hashlib.sha256).hexdigest()
        self.assertEqual(authority.sign_owner_claim(claim), expected)
        self.assertTrue(authority.verify_owner_claim(claim, expected))
        self.assertFalse(authority.verify_owner_claim(claim + b" ", expected))
        self.assertFalse(authority.verify_owner_claim(claim, expected[:-1] + "0"))
        with self.assertRaises(Exception):
            self.core.HmacImageOwnerAuthority(b"k" * 31, enrollment_id, fingerprint)
        with self.assertRaises(Exception):
            self.core.HmacImageOwnerAuthority(key, enrollment_id, "0" * 64)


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
    _locks_guard = threading.Lock()
    _locks: dict[str, threading.RLock] = {}

    def project_lock(self, path: Path) -> _TestProjectLock:
        key = str(path)
        with self._locks_guard:
            lock = self._locks.setdefault(key, threading.RLock())
        return _TestProjectLock(lock)

    def ensure_private_node(self, path: Path, *, directory: bool) -> None:
        path = Path(path)
        if path.exists() and path.is_symlink():
            raise OSError("reparse object")
        if directory:
            path.mkdir(parents=True, exist_ok=True)
        elif not path.exists():
            path.touch()

    def open_existing(self, path: Path, *, directory: bool, **_kwargs):
        path = Path(path)
        if path.is_symlink() or not path.exists():
            raise FileNotFoundError(path)
        if path.is_dir() != directory:
            raise OSError("wrong object type")
        payload = b"" if directory else path.read_bytes()
        handle = SimpleNamespace(path=path, enumeration_path=path, raw=None, payload=payload, closed=False)
        identity = SimpleNamespace(
            is_directory=directory,
            is_reparse=False,
            size=len(payload),
            file_id=("dir" if directory else "file", "test-volume", path.stat().st_ino),
        )
        return handle, identity

    def read_handle_bytes(self, handle, *, max_bytes: int) -> bytes:
        payload = getattr(handle, "payload", None)
        if payload is None:
            payload = Path(handle.path).read_bytes()
        if len(payload) > max_bytes:
            raise ValueError("read bound exceeded")
        return payload

    def enumerate_child_names(self, parent_handle, _parent_path: Path, *, max_entries: int) -> list[str]:
        names = []
        with os.scandir(getattr(parent_handle, "enumeration_path", parent_handle.path)) as entries:
            for entry in entries:
                names.append(entry.name)
                if len(names) > max_entries:
                    raise OSError("directory entry count exceeded")
        return names

    def enumerate_child_entries(self, parent_handle, _parent_path: Path, *, max_entries: int) -> list[tuple[str, Any]]:
        entries = []
        with os.scandir(getattr(parent_handle, "enumeration_path", parent_handle.path)) as iterator:
            for entry in iterator:
                name = entry.name
                info = entry.stat(follow_symlinks=False)
                if not info.st_ino:
                    info = (Path(parent_handle.path) / name).stat()
                is_directory = bool(info.st_mode & 0o170000 == 0o040000)
                entries.append(
                    (
                        name,
                        SimpleNamespace(
                            is_directory=is_directory,
                            is_reparse=False,
                            size=info.st_size,
                            file_id=(
                                "dir" if is_directory else "file",
                                "test-volume",
                                info.st_ino,
                            ),
                        ),
                    )
                )
                if len(entries) > max_entries:
                    raise OSError("directory entry count exceeded")
        return entries

    def open_child_existing(self, parent_handle, _parent_path: Path, name: str, *, directory: bool):
        return self.open_existing(Path(parent_handle.path) / name, directory=directory)

    def link_no_replace(self, source, parent, name: str) -> None:
        target = Path(parent.path) / name
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
        os.link(Path(source.path), target)

    def unlink_handle_bound(self, path: Path, expected, *, expected_sha256=None, max_bytes=0, **_kwargs) -> bool:
        path = Path(path)
        if path.is_symlink() or not path.is_file():
            return False
        observed = path.stat()
        if observed.st_ino != expected.file_id[2] or observed.st_size != expected.size:
            return False
        data = path.read_bytes()
        if len(data) > max_bytes or (expected_sha256 is not None and hashlib.sha256(data).hexdigest() != expected_sha256):
            return False
        path.unlink()
        return True

    def fsync_parent(self, _path: Path) -> None:
        return None


class RebindingBoundary(FakeBoundary):
    def __init__(self, foreign_raw: bytes) -> None:
        self.foreign_raw = foreign_raw
        self.armed = False
        self.triggered = False
        self.state_handles: list[Any] = []
        self.state_entry_snapshots: dict[int, list[tuple[str, Any]]] = {}

    def enumerate_child_entries(self, parent_handle, parent_path: Path, *, max_entries: int):
        entries = super().enumerate_child_entries(parent_handle, parent_path, max_entries=max_entries)
        if Path(parent_path).name == "state":
            key = id(parent_handle)
            if key not in self.state_entry_snapshots:
                self.state_entry_snapshots[key] = entries
            elif self.triggered:
                return self.state_entry_snapshots[key]
        return entries

    def open_existing(self, path: Path, *, directory: bool, **kwargs):
        handle, identity = super().open_existing(path, directory=directory, **kwargs)
        if directory and Path(path).name == "state":
            self.state_handles.append(handle)
        if self.armed and not self.triggered and not directory and Path(path).parent.name == "state":
            state_dir = Path(path).parent
            backup = state_dir.with_name("state-original")
            state_dir.rename(backup)
            for state_handle in self.state_handles:
                state_handle.enumeration_path = backup
            state_dir.mkdir()
            (state_dir / Path(path).name).write_bytes(self.foreign_raw)
            self.triggered = True
        return handle, identity


class CatalogBarrierBoundary(FakeBoundary):
    """Run one deterministic filesystem mutation immediately after a read seam."""

    def __init__(self, mutation, *, seam: str) -> None:
        self.mutation = mutation
        self.seam = seam
        self.triggered = False
        self.enumerations: list[Path] = []

    def _maybe_mutate(self, path: Path, *, seam: str) -> None:
        if not self.triggered and seam == self.seam:
            self.triggered = True
            self.mutation(path)

    def enumerate_child_entries(self, parent_handle, parent_path: Path, *, max_entries: int):
        path = Path(parent_path)
        entries = super().enumerate_child_entries(parent_handle, path, max_entries=max_entries)
        self.enumerations.append(path)
        self._maybe_mutate(path, seam="enumerate:" + path.name)
        return entries

    def read_handle_bytes(self, handle, *, max_bytes: int) -> bytes:
        raw = super().read_handle_bytes(handle, max_bytes=max_bytes)
        path = Path(handle.path)
        self._maybe_mutate(path, seam="read:" + path.parent.name)
        return raw


class _ClosedSignalHandle:
    """A native handle whose close tells the attacker the reader let go, then holds the reader until the restore."""

    def __init__(self, inner: Any, closed: threading.Event, restored: threading.Event) -> None:
        self._inner = inner
        self._closed_event = closed
        self._restored = restored

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)

    @property
    def closed(self) -> bool:
        return self._inner.closed

    def close(self) -> None:
        was_open = not self._inner.closed
        self._inner.close()
        if was_open:
            self._closed_event.set()
            self._restored.wait(10)


@unittest.skipUnless(os.name == "nt", "requires the host-native Windows boundary")
class _WindowsTransientStateParentSwapBoundary:
    """Real PathBoundary adapter with barrier-controlled directory rebinding."""

    def __init__(
        self,
        path_boundary: ModuleType,
        *,
        hermes_home: Path,
        foreign_raw: bytes,
        swap_stage: str = "state-parent",
    ) -> None:
        self.module = path_boundary
        self.real = path_boundary.PathBoundary(hermes_home=hermes_home)
        self.foreign_raw = foreign_raw
        self.swap_stage = swap_stage
        self.armed = False
        self.state_directory_opens = 0
        self.state_file_opens = 0
        self.parent_pinned = threading.Event()
        self.swapped = threading.Event()
        self.relative_child_opened = threading.Event()
        self.relative_child_closed = threading.Event()
        self.state_entries_enumerated = threading.Event()
        self.first_foreign_file_opened = threading.Event()
        self.second_foreign_file_opened = threading.Event()
        self.restored = threading.Event()
        self.swap_error: BaseException | None = None
        self.handles: list[Any] = []
        self._lock_name = "Local\\ImageCatalogTransientSwap-" + ("a" * 32)

    def ensure_private_node(self, path: Path, *, directory: bool) -> None:
        self.module.ensure_private_node(path, directory=directory)

    def open_existing(self, path: Path, *, directory: bool, **kwargs):
        handle, identity = self.module._open_existing(Path(path), directory=directory)
        self.handles.append(handle)
        if not self.armed:
            return handle, identity
        path = Path(path)
        if directory and path.name == "state":
            self.state_directory_opens += 1
            # _context_dirs opens this directory twice before load opens the
            # state parent for enumeration.  The third open is the vulnerable
            # pin whose identity the old loader discarded.
            if self.state_directory_opens == 3:
                self.parent_pinned.set()
                if self.swap_stage == "state-parent" and not self.swapped.wait(10):
                    handle.close()
                    raise AssertionError("attacker did not swap the state parent")
        elif not directory and path.parent.name == "state":
            self.state_file_opens += 1
            if self.state_file_opens == 1:
                self.first_foreign_file_opened.set()
            elif self.state_file_opens == 2:
                self.second_foreign_file_opened.set()
                if not self.restored.wait(10):
                    handle.close()
                    raise AssertionError("attacker did not restore the original state parent")
        return handle, identity

    def read_handle_bytes(self, handle: Any, *, max_bytes: int) -> bytes:
        return self.real.read_handle_bytes(handle, max_bytes=max_bytes)

    def enumerate_child_names(self, parent_handle: Any, parent_path: Path, *, max_entries: int) -> list[str]:
        names = self.module.enumerate_child_names(
            parent_handle,
            Path(parent_path),
            max_entries=max_entries,
        )
        if self.swap_stage == "state-file" and Path(parent_path).name == "state":
            self.state_entries_enumerated.set()
        return names

    def enumerate_child_entries(self, parent_handle: Any, parent_path: Path, *, max_entries: int) -> list[tuple[str, Any]]:
        entries = self.module.enumerate_child_entries(
            parent_handle,
            Path(parent_path),
            max_entries=max_entries,
        )
        if self.armed and self.swap_stage == "state-file" and Path(parent_path).name == "state":
            self.state_entries_enumerated.set()
            if not self.swapped.wait(10):
                raise AssertionError("attacker did not swap the state file")
        return entries

    def open_child_existing(
        self,
        parent_handle: Any,
        parent_path: Path,
        name: str,
        *,
        directory: bool,
    ) -> tuple[Any, Any]:
        result = self.module._open_child_existing(
            parent_handle,
            Path(parent_path),
            name,
            directory=directory,
        )
        if not directory and Path(parent_path).name == "state":
            # Windows refuses to rename a directory while a file inside it is open (WinError 5). The
            # attacker therefore restores only after the reader has closed this file, and the reader
            # holds after that close until the restore is done: the swap, the relative open and the
            # restore happen in one fixed order however loaded the machine is.
            handle = _ClosedSignalHandle(result[0], self.relative_child_closed, self.restored)
            self.handles.append(handle)
            self.relative_child_opened.set()
            return handle, result[1]
        self.handles.append(result[0])
        return result

    def link_no_replace(self, source: Any, parent: Any, name: str) -> None:
        self.module.win_link_handle_no_replace(source, parent, name)

    def flush_private_file(self, fd: int) -> None:
        self.module._flush_private_file(fd)

    def fsync_parent(self, path: Path) -> None:
        self.module._fsync_parent(Path(path))

    def unlink_handle_bound(self, path: Path, expected: Any, **kwargs: Any) -> bool:
        return self.module.unlink_handle_bound(Path(path), expected, **kwargs)

    def project_lock(self, _path: Path) -> Any:
        return self.module.NamedProjectLock(self._lock_name)

    def attacker(self, state_dir: Path, filename: str) -> None:
        try:
            if not self.parent_pinned.wait(10):
                raise AssertionError("reader did not pin the state parent")
            if self.swap_stage == "state-parent":
                original = state_dir.with_name("state-original")
                state_dir.rename(original)
                state_dir.mkdir()
                (state_dir / filename).write_bytes(self.foreign_raw)
                self.swapped.set()
                if not self.relative_child_opened.wait(10):
                    raise AssertionError("reader did not open a state file relative to the pinned parent")
                if not self.relative_child_closed.wait(10):
                    raise AssertionError("reader did not close the state file it opened")
                foreign_backup = state_dir.with_name("state-foreign")
                state_dir.rename(foreign_backup)
                original.rename(state_dir)
                shutil.rmtree(foreign_backup)
            else:
                if not self.state_entries_enumerated.wait(10):
                    raise AssertionError("reader did not enumerate state entries")
                original = state_dir / filename
                foreign_backup = state_dir / (filename + ".original")
                original.rename(foreign_backup)
                original.write_bytes(self.foreign_raw)
                self.swapped.set()
                if not self.relative_child_opened.wait(10):
                    raise AssertionError("reader did not open a state file relative to the pinned parent")
                if not self.relative_child_closed.wait(10):
                    raise AssertionError("reader did not close the state file it opened")
                original.unlink()
                foreign_backup.rename(original)
            self.restored.set()
        except BaseException as exc:
            self.swap_error = exc
            self.swapped.set()
            self.restored.set()


class LockRebindingBoundary(FakeBoundary):
    def __init__(self, context_id: str, foreign_raw: bytes) -> None:
        self.context_id = context_id
        self.foreign_raw = foreign_raw
        self.armed = False
        self.triggered = False

    def project_lock(self, path: Path) -> _TestProjectLock:
        lock = super().project_lock(path)
        if self.armed and not self.triggered:
            context_dir = Path(path)
            backup = context_dir.with_name(context_dir.name + "-original")
            context_dir.rename(backup)
            state_dir = context_dir / "state"
            state_dir.mkdir(parents=True)
            operation_id = "imgop_" + "b" * 32
            (state_dir / f"r{1:020d}-{operation_id}.json").write_bytes(self.foreign_raw)
            self.triggered = True
        return lock


class NoLinkBoundary(FakeBoundary):
    link_no_replace = None


class LinkFailureBoundary(FakeBoundary):
    def link_no_replace(self, source, parent, name: str) -> None:
        raise OSError(5, "injected link I/O failure")


class VolumeBoundary(FakeBoundary):
    def __init__(self) -> None:
        self.volume = "A"

    def open_existing(self, path: Path, *, directory: bool, **_kwargs):
        path = Path(path)
        if path.is_symlink() or not path.exists():
            raise FileNotFoundError(path)
        if path.is_dir() != directory:
            raise OSError("wrong object type")
        payload = b"" if directory else path.read_bytes()
        return SimpleNamespace(path=path, closed=False), SimpleNamespace(
            is_directory=directory,
            is_reparse=False,
            size=len(payload),
            file_id=("dir", self.volume, 42) if directory else ("file", self.volume, path.stat().st_ino),
        )


class DraftOnlyLiar:
    def __eq__(self, other):
        return other == "draft"


class ExactBytesTargetRebindBoundary(FakeBoundary):
    def link_no_replace(self, source, parent, name: str) -> None:
        super().link_no_replace(source, parent, name)
        target = Path(parent.path) / name
        raw = target.read_bytes()
        target.unlink()
        target.write_bytes(raw)


class ImageStateStoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_generation()
        cls.core = _load_image_core()
        cls.contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.root = Path(self.tempdir.name) / "image-contexts"
        self.root.mkdir()
        self.boundary = FakeBoundary()
        self.key = b"k" * 32
        self.enrollment_id = "imgkey_" + "a" * 32
        self.authority = self.core.HmacImageOwnerAuthority(
            self.key, self.enrollment_id, hashlib.sha256(self.key).hexdigest()
        )
        self.store = self.core.ImageStateStore(
            self.root,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        self.context_id = "imgctx_" + "1" * 32

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def state(self, revision: int = 1) -> dict[str, object]:
        work_id = "imgwork_" + "2" * 32
        revision_id = "imgrev_" + "3" * 32
        material_id = "imgmat_" + "4" * 32
        content = {
            "intent": "quiet portrait",
            "intent_sha256": hashlib.sha256(b"quiet portrait").hexdigest(),
            "notes": "preserve the exact subject",
            "references": [],
            "alternatives": [{"material_id": material_id, "origin": "imported", "job_id": None}],
        }
        return {
            "schema": "studio.image-state/2",
            "context_id": self.context_id,
            "revision": revision,
            "updated_at": "2026-09-11T11:00:00Z",
            "receipt_key_fingerprint": self.authority.receipt_key_fingerprint,
            "receipt_key_enrollment_id": self.authority.receipt_key_enrollment_id,
            "state": {
                "works": [{
                    "work_id": work_id,
                    "name": "Portrait",
                    "draft": {
                        **copy.deepcopy(content),
                        "based_on_revision_id": revision_id,
                        "draft_generation": 2,
                    },
                    "saved_revisions": [{
                        "revision_id": revision_id,
                        "work_id": work_id,
                        "parent_revision_id": None,
                        "saved_at": "2026-09-11T10:00:00Z",
                        "content": copy.deepcopy(content),
                        "selected_artifact": None,
                        "material_ids": [material_id],
                    }],
                }],
                "materials": [{
                    "material_id": material_id,
                    "sha256": "5" * 64,
                    "media_type": "image",
                    "label": "reference.png",
                    "availability": "available",
                }],
                "receipts": [],
                "receipt_floor_at": "2026-09-11T09:00:00Z",
            },
        }

    def _write_context_state(self, context_id: str, candidate: dict[str, object], operation_id: str) -> None:
        state = copy.deepcopy(candidate)
        state["context_id"] = context_id
        state_dir = self.root / context_id / "state"
        state_dir.mkdir(parents=True)
        filename = f"r{int(state['revision']):020d}-{operation_id}.json"
        state_dir.joinpath(filename).write_bytes(self.contract.canonical_bytes(state))

    def test_catalog_aborts_when_context_is_created_after_root_enumeration(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "0" * 32)
        new_context_id = "imgctx_" + "a" * 32
        boundary = CatalogBarrierBoundary(
            lambda _path: self._write_context_state(new_context_id, candidate, "imgop_" + "1" * 32),
            seam="enumerate:image-contexts",
        )
        self.store.boundary = boundary

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "image-contexts-root-identity-changed")
        self.assertTrue(boundary.triggered)

    def test_catalog_aborts_when_state_file_is_created_after_state_enumeration(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "2" * 32)
        state_dir = self.root / self.context_id / "state"
        extra = copy.deepcopy(candidate)
        extra["revision"] = 2
        extra_filename = f"r{2:020d}-imgop_{'3' * 32}.json"
        boundary = CatalogBarrierBoundary(
            lambda _path: state_dir.joinpath(extra_filename).write_bytes(self.contract.canonical_bytes(extra)),
            seam="enumerate:state",
        )
        self.store.boundary = boundary

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "state-file-identity-changed")
        self.assertTrue(boundary.triggered)

    def test_catalog_aborts_when_state_file_is_removed_after_state_enumeration(self) -> None:
        candidate = self.state()
        operation_id = "imgop_" + "4" * 32
        self.store.publish_initial(candidate, operation_id)
        state_file = self.root / self.context_id / "state" / f"r{1:020d}-{operation_id}.json"
        boundary = CatalogBarrierBoundary(
            lambda _path: state_file.unlink(),
            seam="enumerate:state",
        )
        self.store.boundary = boundary

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "state-file-identity-changed")
        self.assertTrue(boundary.triggered)

    def test_catalog_aborts_when_state_file_is_rebound_after_state_enumeration(self) -> None:
        candidate = self.state()
        operation_id = "imgop_" + "5" * 32
        self.store.publish_initial(candidate, operation_id)
        state_file = self.root / self.context_id / "state" / f"r{1:020d}-{operation_id}.json"
        foreign = copy.deepcopy(candidate)
        foreign["updated_at"] = "2026-09-11T12:01:00Z"

        def rebind(_path: Path) -> None:
            state_file.rename(state_file.with_suffix(".original"))
            state_file.write_bytes(self.contract.canonical_bytes(foreign))

        boundary = CatalogBarrierBoundary(rebind, seam="enumerate:state")
        self.store.boundary = boundary

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "state-file-identity-changed")
        self.assertTrue(boundary.triggered)

    def test_catalog_aborts_when_context_child_changes_after_state_read(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "6" * 32)
        context_dir = self.root / self.context_id
        boundary = CatalogBarrierBoundary(
            lambda _path: context_dir.joinpath("unexpected").write_bytes(b"unexpected"),
            seam="read:state",
        )
        self.store.boundary = boundary

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "context-identity-changed")
        self.assertTrue(boundary.triggered)

    def test_catalog_accepts_an_unchanged_tree_after_all_final_comparisons(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "7" * 32)
        boundary = CatalogBarrierBoundary(lambda _path: None, seam="never")
        self.store.boundary = boundary

        self.assertEqual(self.store.enumerate_contexts(), [candidate])
        self.assertEqual(boundary.enumerations.count(self.root), 2)
        self.assertEqual(boundary.enumerations.count(self.root / self.context_id), 2)
        self.assertEqual(boundary.enumerations.count(self.root / self.context_id / "state"), 2)

    def test_initial_valid_v2_state_publishes_once_and_reloads_byte_identically(self) -> None:
        candidate = self.state()
        operation_id = "imgop_" + "a" * 32
        first = self.store.publish_initial(candidate, operation_id)
        self.assertEqual(first, candidate)
        self.assertEqual(self.store.load(self.context_id), candidate)
        replay = self.store.publish_initial(copy.deepcopy(candidate), operation_id)
        self.assertEqual(replay, candidate)
        state_dir = self.root / self.context_id / "state"
        self.assertEqual([item.name for item in state_dir.iterdir()], [f"r{1:020d}-{operation_id}.json"])
        self.assertEqual((state_dir / f"r{1:020d}-{operation_id}.json").read_bytes(), self.contract.canonical_bytes(candidate))

    def test_fenced_read_holds_the_context_lock_through_the_consumer(self) -> None:
        initial = self.state()
        self.store.publish_initial(initial, "imgop_" + "a" * 32)
        second = self.core.ImageStateStore(
            self.root,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        candidate = self.state(revision=2)
        writer_done = threading.Event()
        writer_results: list[object] = []

        def writer() -> None:
            try:
                writer_results.append(second.publish_next(self.context_id, 1, candidate, "imgop_" + "b" * 32))
            except BaseException as exc:
                writer_results.append(exc)
            finally:
                writer_done.set()

        writer_thread = threading.Thread(target=writer)

        def consumer(loaded):
            self.assertEqual(loaded, initial)
            writer_thread.start()
            self.assertFalse(writer_done.wait(0.2))
            return b"final"

        result = self.store._read_fenced(self.context_id, consumer, max_bytes=16)
        writer_thread.join(timeout=5)

        self.assertEqual(result, b"final")
        self.assertFalse(writer_thread.is_alive())
        self.assertEqual(writer_results, [candidate])

    def test_fenced_read_releases_the_cross_process_lock_before_propagating_process_control(self) -> None:
        initial = self.state()
        self.store.publish_initial(initial, "imgop_" + "c" * 32)

        for control in (KeyboardInterrupt(), SystemExit(), GeneratorExit()):
            def raise_control(_loaded, control=control):
                raise control

            with self.assertRaises(type(control)) as raised:
                self.store._read_fenced(self.context_id, raise_control, max_bytes=16)
            self.assertIs(raised.exception, control)

        candidate = self.state(revision=2)
        self.assertEqual(
            self.store.publish_next(self.context_id, 1, candidate, "imgop_" + "d" * 32),
            candidate,
        )

    def test_load_rejects_state_parent_identity_rebind_without_skipping_to_foreign_data(self) -> None:
        candidate = self.state()
        operation_id = "imgop_" + "b" * 32
        self.store.publish_initial(candidate, operation_id)
        foreign = copy.deepcopy(candidate)
        foreign["updated_at"] = "2026-09-11T12:01:00Z"
        rebinding = RebindingBoundary(self.contract.canonical_bytes(foreign))
        self.store.boundary = rebinding
        rebinding.armed = True
        loaded = self.store.load(self.context_id)
        self.assertEqual(loaded["updated_at"], candidate["updated_at"])
        self.assertTrue(rebinding.triggered)

    def test_load_rejects_context_rebind_during_lock_acquisition(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "a" * 32)
        foreign = copy.deepcopy(candidate)
        foreign["updated_at"] = "2026-09-11T12:01:00Z"
        boundary = LockRebindingBoundary(self.context_id, self.contract.canonical_bytes(foreign))
        boundary.armed = True
        self.store.boundary = boundary
        with self.assertRaises(self.core.ImageStateError):
            self.store.load(self.context_id)
        self.assertTrue(boundary.triggered)

    def test_state_enumeration_stops_at_the_declared_file_limit(self) -> None:
        self.store.publish_initial(self.state(), "imgop_" + "a" * 32)
        module = importlib.import_module(f"{_IMAGE_CORE_PACKAGE}.image_store")
        real_scandir = module.os.scandir
        consumed = {"count": 0}

        class BoundedEntries:
            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def __iter__(self):
                for index in range(self.core_limit + 1000):
                    consumed["count"] += 1
                    yield SimpleNamespace(
                        name=f"r{index + 1:020d}-imgop_{'a' * 32}.json",
                        stat=lambda **_kwargs: SimpleNamespace(
                            st_mode=0o100600,
                            st_ino=index + 1,
                            st_size=0,
                        ),
                    )

            core_limit = self.core.MAX_STATE_FILES

        calls = {"count": 0}

        def scandir(path):
            calls["count"] += 1
            if calls["count"] == 2:
                return BoundedEntries()
            return real_scandir(path)

        with mock.patch.object(module.os, "scandir", side_effect=scandir):
            with self.assertRaises(self.core.ImageStateError):
                self.store.load(self.context_id)
        self.assertEqual(consumed["count"], self.core.MAX_STATE_FILES + 1)

    def test_hmac_owner_authority_rejects_field_deletion_after_sealing(self) -> None:
        for field in ("receipt_key_enrollment_id", "receipt_key_fingerprint", "_key"):
            with self.subTest(field=field):
                with self.assertRaises(AttributeError):
                    delattr(self.authority, field)
        self.assertEqual(self.authority.receipt_key_enrollment_id, self.enrollment_id)
        self.assertTrue(self.authority.sign_owner_claim(b"claim").startswith("imgown_"))

    def test_owner_claims_hash_exact_saved_content_or_complete_draft_and_verify_current(self) -> None:
        candidate = self.state()
        operation_id = "imgop_" + "c" * 32
        self.store.publish_initial(candidate, operation_id)
        work_id = "imgwork_" + "2" * 32
        revision_id = "imgrev_" + "3" * 32
        saved_content = candidate["state"]["works"][0]["saved_revisions"][0]["content"]
        draft = candidate["state"]["works"][0]["draft"]
        saved = self.store.load_current_owner(self.context_id, work_id, "saved_revision", revision_id)
        self.assertEqual(saved["basis_content_sha256"], hashlib.sha256(self.contract.canonical_bytes(saved_content)).hexdigest())
        self.assertEqual(saved["expected_revision"], 1)
        self.assertTrue(self.store.verify_current_owner(saved, saved["owner_token"]))
        drafted = self.store.load_current_owner(self.context_id, work_id, "draft")
        self.assertEqual(drafted["revision_id"], None)
        self.assertEqual(drafted["draft_generation"], 2)
        self.assertEqual(drafted["basis_content_sha256"], hashlib.sha256(self.contract.canonical_bytes(draft)).hexdigest())

    def test_publish_next_is_positive_exact_cas_and_revision_plus_one_with_replay(self) -> None:
        initial = self.state()
        self.store.publish_initial(initial, "imgop_" + "d" * 32)
        candidate = self.state(revision=2)
        operation_id = "imgop_" + "e" * 32
        appended = self.store.publish_next(self.context_id, 1, candidate, operation_id)
        self.assertEqual(appended, candidate)
        self.assertEqual(self.store.load(self.context_id)["revision"], 2)
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_next(self.context_id, 0, candidate, operation_id)
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_next(self.context_id, 1, self.state(revision=3), "imgop_" + "f" * 32)
        self.assertEqual(len(list((self.root / self.context_id / "state").iterdir())), 2)

    def test_unsupported_publication_primitive_cleans_only_its_exact_stage(self) -> None:
        candidate = self.state()
        boundary = NoLinkBoundary()
        self.store.boundary = boundary
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_initial(candidate, "imgop_" + "1" * 32)
        state_dir = self.root / self.context_id / "state"
        self.assertEqual(list(state_dir.iterdir()), [])

    def test_publication_readback_requires_linked_object_identity_even_when_bytes_match(self) -> None:
        candidate = self.state()
        self.store.boundary = ExactBytesTargetRebindBoundary()
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_initial(candidate, "imgop_" + "0" * 32)
        state_dir = self.root / self.context_id / "state"
        target = state_dir / f"r{1:020d}-imgop_{'0' * 32}.json"
        self.assertEqual(target.read_bytes(), self.contract.canonical_bytes(candidate))
        self.assertEqual([item.name for item in state_dir.iterdir()], [target.name])

    def test_loader_fails_closed_on_unknown_noncanonical_duplicate_and_invalid_highest_children(self) -> None:
        operation_id = "imgop_" + "2" * 32
        self.store.publish_initial(self.state(), operation_id)
        state_dir = self.root / self.context_id / "state"
        (state_dir / "foreign.tmp").write_bytes(b"foreign")
        with self.assertRaises(self.core.ImageStateError):
            self.store.load(self.context_id)

        (state_dir / "foreign.tmp").unlink()
        final = state_dir / f"r{1:020d}-{operation_id}.json"
        raw = final.read_bytes()
        final.write_bytes(raw.replace(b",", b", "))
        with self.assertRaises(self.core.ImageStateError):
            self.store.load(self.context_id)

        final.write_bytes(raw)
        (state_dir / f"r{1:020d}-{'3' * 32}.json").write_bytes(raw)
        with self.assertRaises(self.core.ImageStateError):
            self.store.load(self.context_id)

        (state_dir / f"r{1:020d}-{'3' * 32}.json").unlink()
        invalid = state_dir / f"r{2:020d}-{'4' * 32}.json"
        invalid.write_bytes(self.contract.canonical_bytes({"schema": "studio.image-state/2"}))
        with self.assertRaises(self.core.ImageStateError):
            self.store.load(self.context_id)

    def test_initial_collision_and_enrollment_drift_do_not_replace_prior_state(self) -> None:
        initial = self.state()
        operation_id = "imgop_" + "5" * 32
        self.store.publish_initial(initial, operation_id)
        final = self.root / self.context_id / "state" / f"r{1:020d}-{operation_id}.json"
        before = final.read_bytes()
        different = copy.deepcopy(initial)
        different["updated_at"] = "2026-09-11T13:00:00Z"
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_initial(different, "imgop_" + "6" * 32)
        wrong_enrollment = copy.deepcopy(initial)
        wrong_enrollment["receipt_key_enrollment_id"] = "imgkey_" + "b" * 32
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_initial(wrong_enrollment, "imgop_" + "7" * 32)
        self.assertEqual(final.read_bytes(), before)

    def test_saved_revision_owner_claim_requires_revision_work_id_match(self) -> None:
        candidate = self.state()
        candidate["state"]["works"][0]["saved_revisions"][0]["work_id"] = "imgwork_" + "b" * 32
        self.store.publish_initial(candidate, "imgop_" + "6" * 32)
        with self.assertRaises(self.core.ImageStateError):
            self.store.load_current_owner(
                self.context_id,
                "imgwork_" + "2" * 32,
                "saved_revision",
                "imgrev_" + "3" * 32,
            )

    def test_parent_rebind_never_cleans_stage_from_replacement_parent(self) -> None:
        candidate = self.state()
        module = importlib.import_module(f"{_IMAGE_CORE_PACKAGE}.image_store")
        real_open = module.os.open
        triggered = {"value": False}

        def hook(path, flags, mode=0o777, *args, **kwargs):
            path = Path(path)
            if not triggered["value"] and ".image-state-stage-" in path.name:
                state_dir = path.parent
                state_dir.rename(state_dir.with_name("state-original"))
                state_dir.mkdir()
                triggered["value"] = True
            return real_open(path, flags, mode, *args, **kwargs)

        try:
            module.os.open = hook
            with self.assertRaises(self.core.ImageStateError):
                self.store.publish_initial(candidate, "imgop_" + "7" * 32)
        finally:
            module.os.open = real_open
        replacement = self.root / self.context_id / "state"
        self.assertTrue((self.root / self.context_id / "state-original").exists())
        self.assertTrue(any(item.name.startswith(".image-state-stage-") for item in replacement.iterdir()))

    def test_oversize_stage_is_cleaned_when_stage_read_fails(self) -> None:
        candidate = self.state()
        work = candidate["state"]["works"][0]
        work["draft"]["notes"] = "x" * 16_000
        saved = []
        for index in range(256):
            revision = copy.deepcopy(work["saved_revisions"][0])
            revision["revision_id"] = "imgrev_" + f"{index + 3:032x}"
            revision["content"]["notes"] = "x" * 16_000
            saved.append(revision)
        work["saved_revisions"] = saved
        operation_id = "imgop_" + "8" * 32
        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.publish_initial(candidate, operation_id)
        self.assertEqual(raised.exception.code, "state-read-failed")
        state_dir = self.root / self.context_id / "state"
        self.assertEqual(list(state_dir.iterdir()), [])

    def test_identity_fallback_requires_volume_and_file_identity(self) -> None:
        boundary = VolumeBoundary()
        store = self.core.ImageStateStore(
            self.root,
            boundary=boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        store.publish_initial(self.state(), "imgop_" + "9" * 32)
        original = self.root.with_name("image-contexts-original")
        self.root.rename(original)
        shutil.copytree(original, self.root)
        boundary.volume = "B"
        with self.assertRaises(self.core.ImageStateError):
            store.load(self.context_id)

    def test_exact_publication_replays_survive_later_appends(self) -> None:
        initial = self.state()
        initial_operation = "imgop_" + "a" * 32
        self.store.publish_initial(initial, initial_operation)
        next_state = self.state(revision=2)
        next_operation = "imgop_" + "b" * 32
        self.store.publish_next(self.context_id, 1, next_state, next_operation)
        self.assertEqual(self.store.publish_initial(copy.deepcopy(initial), initial_operation), initial)
        different_initial = copy.deepcopy(initial)
        different_initial["updated_at"] = "2026-09-11T12:01:00Z"
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_initial(different_initial, initial_operation)
        third_state = self.state(revision=3)
        self.store.publish_next(self.context_id, 2, third_state, "imgop_" + "c" * 32)
        self.assertEqual(self.store.publish_next(self.context_id, 1, copy.deepcopy(next_state), next_operation), next_state)
        different_next = copy.deepcopy(next_state)
        different_next["updated_at"] = "2026-09-11T12:02:00Z"
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_next(self.context_id, 1, different_next, next_operation)

    def test_malformed_public_basis_kind_is_image_state_error(self) -> None:
        self.store.publish_initial(self.state(), "imgop_" + "d" * 32)
        with self.assertRaises(self.core.ImageStateError):
            self.store.load_current_owner(self.context_id, "imgwork_" + "2" * 32, DraftOnlyLiar())

    def test_generic_publication_boundary_failure_is_image_state_error(self) -> None:
        self.store.boundary = LinkFailureBoundary()
        with self.assertRaises(self.core.ImageStateError):
            self.store.publish_initial(self.state(), "imgop_" + "e" * 32)

    def test_owner_claim_refuses_absence_ambiguity_basis_mutation_token_mutation_and_stale_revision(self) -> None:
        with self.assertRaises(self.core.ImageStateError):
            self.store.load_current_owner(self.context_id, "imgwork_" + "2" * 32, "draft")

        ambiguous = self.state()
        ambiguous["state"]["works"].append(copy.deepcopy(ambiguous["state"]["works"][0]))
        self.store.publish_initial(ambiguous, "imgop_" + "8" * 32)
        with self.assertRaises(self.core.ImageStateError):
            self.store.load_current_owner(self.context_id, "imgwork_" + "2" * 32, "draft")

        self.tempdir.cleanup()
        self.setUp()
        initial = self.state()
        self.store.publish_initial(initial, "imgop_" + "9" * 32)
        claim = self.store.load_current_owner(self.context_id, "imgwork_" + "2" * 32, "draft")
        mutated = copy.deepcopy(claim)
        mutated["basis_content_sha256"] = "0" * 64
        with self.assertRaises(self.core.ImageStateError):
            self.store.verify_current_owner(mutated, claim["owner_token"])
        with self.assertRaises(self.core.ImageStateError):
            self.store.verify_current_owner(claim, claim["owner_token"][:-1] + "0")
        next_state = self.state(revision=2)
        self.store.publish_next(self.context_id, 1, next_state, "imgop_" + "a" * 32)
        with self.assertRaises(self.core.ImageStateError):
            self.store.verify_current_owner(claim, claim["owner_token"])

    def test_two_store_instances_have_one_initial_and_one_next_file_with_exact_replay(self) -> None:
        second = self.core.ImageStateStore(
            self.root,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        initial = self.state()
        initial_results: list[object] = []

        def publish_initial() -> None:
            try:
                initial_results.append(self.store.publish_initial(initial, "imgop_" + "b" * 32))
            except Exception as exc:
                initial_results.append(exc)

        threads = [threading.Thread(target=publish_initial), threading.Thread(target=lambda: initial_results.append(second.publish_initial(initial, "imgop_" + "b" * 32)))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(initial_results, [initial, initial])
        next_state = self.state(revision=2)
        next_results: list[object] = []

        def publish_next(store) -> None:
            try:
                next_results.append(store.publish_next(self.context_id, 1, next_state, "imgop_" + "c" * 32))
            except Exception as exc:
                next_results.append(exc)

        threads = [threading.Thread(target=publish_next, args=(self.store,)), threading.Thread(target=publish_next, args=(second,))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(next_results, [next_state, next_state])
        self.assertEqual(len(list((self.root / self.context_id / "state").iterdir())), 2)

    @unittest.skipUnless(os.name == "nt", "requires the host-native Windows boundary")
    def test_native_state_parent_swap_and_restore_never_returns_foreign_state(self) -> None:
        candidate = self.state()
        operation_id = "imgop_" + "0" * 32
        api = load_repository_plugin_api()
        path_boundary = api.studio_core.path_boundary
        hermes_home = Path(self.tempdir.name) / "hermes-home"
        foreign = copy.deepcopy(candidate)
        foreign["updated_at"] = "2026-09-11T12:01:00Z"
        foreign["state"]["works"][0]["name"] = "Foreign"
        filename = f"r{1:020d}-{operation_id}.json"
        boundary = _WindowsTransientStateParentSwapBoundary(
            path_boundary,
            hermes_home=hermes_home,
            foreign_raw=self.contract.canonical_bytes(foreign),
        )
        store = self.core.ImageStateStore(
            self.root,
            boundary=boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        store.publish_initial(candidate, operation_id)
        boundary.state_directory_opens = 0
        boundary.state_file_opens = 0
        boundary.armed = True
        state_dir = self.root / self.context_id / "state"
        attacker = threading.Thread(target=boundary.attacker, args=(state_dir, filename))
        attacker.start()
        try:
            result = store.load(self.context_id)
        finally:
            attacker.join(timeout=15)
        self.assertFalse(attacker.is_alive(), "transient swap attacker did not finish")
        if boundary.swap_error is not None:
            raise boundary.swap_error
        self.assertEqual(result["state"]["works"][0]["name"], "Portrait")
        self.assertEqual((state_dir / filename).read_bytes(), self.contract.canonical_bytes(candidate))
        self.assertEqual(
            (state_dir / filename).read_bytes(),
            self.contract.canonical_bytes(candidate),
        )
        self.assertFalse((self.root / self.context_id / "state-original").exists())
        self.assertFalse((self.root / self.context_id / "state-foreign").exists())
        self.assertTrue(boundary.handles)
        self.assertTrue(all(handle.closed for handle in boundary.handles))

    @unittest.skipUnless(os.name == "nt", "requires the host-native Windows boundary")
    def test_native_state_file_swap_and_restore_fails_closed_without_foreign_state(self) -> None:
        candidate = self.state()
        operation_id = "imgop_" + "1" * 32
        api = load_repository_plugin_api()
        path_boundary = api.studio_core.path_boundary
        hermes_home = Path(self.tempdir.name) / "hermes-home"
        foreign = copy.deepcopy(candidate)
        foreign["updated_at"] = "2026-09-11T12:02:00Z"
        foreign["state"]["works"][0]["name"] = "Foreign"
        filename = f"r{1:020d}-{operation_id}.json"
        boundary = _WindowsTransientStateParentSwapBoundary(
            path_boundary,
            hermes_home=hermes_home,
            foreign_raw=self.contract.canonical_bytes(foreign),
            swap_stage="state-file",
        )
        store = self.core.ImageStateStore(
            self.root,
            boundary=boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        store.publish_initial(candidate, operation_id)
        boundary.state_directory_opens = 0
        boundary.state_file_opens = 0
        boundary.armed = True
        state_dir = self.root / self.context_id / "state"
        attacker = threading.Thread(target=boundary.attacker, args=(state_dir, filename))
        attacker.start()
        try:
            with self.assertRaises(self.core.ImageStateError) as raised:
                store.load(self.context_id)
        finally:
            attacker.join(timeout=15)
        self.assertFalse(attacker.is_alive(), "state-file attacker did not finish")
        if boundary.swap_error is not None:
            raise boundary.swap_error
        self.assertEqual(raised.exception.code, "state-file-identity-changed")
        self.assertEqual((state_dir / filename).read_bytes(), self.contract.canonical_bytes(candidate))
        self.assertTrue(boundary.handles)
        self.assertTrue(all(handle.closed for handle in boundary.handles))

    def test_profile_enumeration_fails_whole_call_on_unknown_direct_child(self) -> None:
        self.store.publish_initial(self.state(), "imgop_" + "c" * 32)
        (self.root / "unexpected").mkdir()

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "context-unknown-child")

    def test_profile_enumeration_returns_empty_without_creating_or_mutating_state(self) -> None:
        before = tuple(sorted(str(path.relative_to(self.root)) for path in self.root.rglob("*")))

        self.assertEqual(self.store.enumerate_contexts(), [])

        after = tuple(sorted(str(path.relative_to(self.root)) for path in self.root.rglob("*")))
        self.assertEqual(after, before)

    def test_profile_enumeration_rejects_non_directory_and_reparse_context_children(self) -> None:
        context_id = "imgctx_" + "a" * 32
        (self.root / context_id).write_bytes(b"not a directory")
        with self.assertRaises(self.core.ImageStateError):
            self.store.enumerate_contexts()

        (self.root / context_id).unlink()
        target = self.root / "real-context"
        target.mkdir()
        try:
            (self.root / context_id).symlink_to(target, target_is_directory=True)
        except (OSError, NotImplementedError):
            self.skipTest("reparse-point creation is unavailable")
        with self.assertRaises(self.core.ImageStateError):
            self.store.enumerate_contexts()

    def test_profile_enumeration_rejects_context_breadth_overrun_without_partial_read(self) -> None:
        for index in range(self.core.MAX_CONTEXTS + 1):
            (self.root / f"imgctx_{index:032x}").mkdir()

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "context-count-exceeded")
        self.assertEqual(len(tuple(self.root.iterdir())), self.core.MAX_CONTEXTS + 1)

    def test_profile_enumeration_is_deep_copy_and_filesystem_read_only(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "d" * 32)
        state_file = next((self.root / self.context_id / "state").iterdir())
        before_bytes = state_file.read_bytes()
        before_tree = tuple(
            (str(path.relative_to(self.root)), path.read_bytes() if path.is_file() else None)
            for path in sorted(self.root.rglob("*"))
        )

        first = self.store.enumerate_contexts()
        first[0]["state"]["works"][0]["name"] = "mutated"
        second = self.store.enumerate_contexts()

        self.assertEqual(second[0]["state"]["works"][0]["name"], "Portrait")
        self.assertEqual(state_file.read_bytes(), before_bytes)
        after_tree = tuple(
            (str(path.relative_to(self.root)), path.read_bytes() if path.is_file() else None)
            for path in sorted(self.root.rglob("*"))
        )
        self.assertEqual(after_tree, before_tree)

    def test_profile_enumeration_rejects_root_identity_change(self) -> None:
        boundary = VolumeBoundary()
        store = self.core.ImageStateStore(
            self.root,
            boundary=boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        store.publish_initial(self.state(), "imgop_" + "e" * 32)
        original = self.root.with_name("image-contexts-original")
        self.root.rename(original)
        shutil.copytree(original, self.root)
        boundary.volume = "B"

        with self.assertRaises(self.core.ImageStateError) as raised:
            store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "image-contexts-root-identity-changed")

    def test_profile_enumeration_rejects_state_record_rebind_during_read(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "f" * 32)
        foreign = copy.deepcopy(candidate)
        foreign["updated_at"] = "2026-09-11T12:01:00Z"
        rebinding = RebindingBoundary(self.contract.canonical_bytes(foreign))
        self.store.boundary = rebinding
        rebinding.armed = True

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()
        self.assertEqual(raised.exception.code, "context-identity-changed")
        self.assertTrue(rebinding.triggered)

    def test_profile_enumeration_rejects_enrollment_drift_without_returning_state(self) -> None:
        candidate = self.state()
        self.store.publish_initial(candidate, "imgop_" + "1" * 32)
        state_file = next((self.root / self.context_id / "state").iterdir())
        foreign = copy.deepcopy(candidate)
        foreign["receipt_key_enrollment_id"] = "imgkey_" + "b" * 32
        state_file.write_bytes(self.contract.canonical_bytes(foreign))

        with self.assertRaises(self.core.ImageStateError) as raised:
            self.store.enumerate_contexts()

        self.assertEqual(raised.exception.code, "state-enrollment-mismatch")

    def test_real_handle_relative_profile_enumeration_binds_root_context_state_and_records(self) -> None:
        api = load_repository_plugin_api()
        path_boundary = api.studio_core.path_boundary
        hermes_home = self.root.parent / "hermes-home-real-enumeration"
        boundary = path_boundary.PathBoundary(hermes_home=hermes_home)

        class RealImageBoundary:
            def __init__(self) -> None:
                self.handles: list[Any] = []

            def ensure_private_node(self, path: Path, *, directory: bool) -> None:
                path_boundary.ensure_private_node(path, directory=directory)

            def open_existing(self, path: Path, *, directory: bool):
                result = path_boundary._open_existing(Path(path), directory=directory)
                self.handles.append(result[0])
                return result

            def open_child_existing(self, parent_handle, parent_path: Path, name: str, *, directory: bool):
                result = path_boundary._open_child_existing(parent_handle, Path(parent_path), name, directory=directory)
                self.handles.append(result[0])
                return result

            def enumerate_child_entries(self, parent_handle, parent_path: Path, *, max_entries: int):
                return path_boundary.enumerate_child_entries(
                    parent_handle,
                    Path(parent_path),
                    max_entries=max_entries,
                )

            def read_handle_bytes(self, handle, *, max_bytes: int) -> bytes:
                return boundary.read_handle_bytes(handle, max_bytes=max_bytes)

            def link_no_replace(self, source, parent, name: str) -> None:
                if os.name == "nt":
                    return path_boundary.win_link_handle_no_replace(source, parent, name)
                return path_boundary._posix_linkat_empty_path(int(source.raw), int(parent.raw), name)

            def flush_private_file(self, fd: int) -> None:
                return path_boundary._flush_private_file(fd)

            def fsync_parent(self, path: Path) -> None:
                return path_boundary._fsync_parent(Path(path))

            def unlink_handle_bound(self, path: Path, expected, **kwargs):
                return path_boundary.unlink_handle_bound(Path(path), expected, **kwargs)

            def project_lock(self, path: Path):
                return boundary.project_lock(path)

        real_boundary = RealImageBoundary()
        store = self.core.ImageStateStore(
            self.root,
            boundary=real_boundary,
            authority=self.authority,
            clock=lambda: "2026-09-11T12:00:00Z",
        )
        candidate = self.state()
        store.publish_initial(candidate, "imgop_" + "f" * 32)

        for _ in range(20):
            loaded = store.enumerate_contexts()
            self.assertEqual(loaded, [candidate])
        self.assertTrue(real_boundary.handles)
        self.assertTrue(all(handle.closed for handle in real_boundary.handles))
        state_dir = self.root / self.context_id / "state"
        self.assertEqual(
            [item.name for item in state_dir.iterdir()],
            [f"r{1:020d}-imgop_{'f' * 32}.json"],
        )


if __name__ == "__main__":
    unittest.main()


class WorkingContextTests(ImageStateStoreTests):
    """Starting work before anything has been named.

    The image area exists to be used, not filled in.  A first generation must
    not require the user to name and save something first, so the store opens a
    working context on demand and the run builds on its draft.
    """

    def test_first_use_opens_a_working_context_with_a_draft_basis(self) -> None:
        operation_id = "imgop_" + "9" * 32

        working = self.store.ensure_working_context(operation_id)

        self.assertRegex(working["context_id"], r"^imgctx_[0-9a-f]{32}$")
        self.assertRegex(working["work_id"], r"^imgwork_[0-9a-f]{32}$")
        claim = self.store.load_current_owner(
            working["context_id"], working["work_id"], "draft", None
        )
        self.assertEqual(claim["basis_kind"], "draft")
        self.assertIsNone(claim["revision_id"])
        self.assertIn("owner_token", claim)

    def test_the_same_operation_reuses_its_context_instead_of_piling_up(self) -> None:
        operation_id = "imgop_" + "8" * 32

        first = self.store.ensure_working_context(operation_id)
        second = self.store.ensure_working_context(operation_id)

        self.assertEqual(first, second,
                         "a retried submit must not strand a second working context")
        self.assertEqual(len(self.store.enumerate_contexts()), 1)

    def test_a_later_operation_keeps_working_in_the_existing_context(self) -> None:
        first = self.store.ensure_working_context("imgop_" + "7" * 32)
        second = self.store.ensure_working_context("imgop_" + "6" * 32)

        self.assertEqual(first["context_id"], second["context_id"],
                         "a session of experiments belongs in one place, not one context per prompt")
        self.assertEqual(len(self.store.enumerate_contexts()), 1)


class KeepDraftTests(ImageStateStoreTests):
    """Naming a draft after the fact, which is the only way work becomes durable."""

    def test_keeping_a_draft_publishes_a_named_saved_revision(self) -> None:
        working = self.store.ensure_working_context("imgop_" + "1" * 32)

        kept = self.store.keep_draft_as_revision(
            working["context_id"], working["work_id"], "Lead character", "imgjob_" + "2" * 32
        )

        self.assertRegex(kept["revision_id"], r"^imgrev_[0-9a-f]{32}$")
        self.assertEqual(kept["name"], "Lead character")
        state = self.store.load(working["context_id"])
        work = state["state"]["works"][0]
        self.assertEqual(work["name"], "Lead character",
                         "the work carries the name the user chose")
        self.assertEqual(len(work["saved_revisions"]), 1)
        self.assertEqual(work["saved_revisions"][0]["revision_id"], kept["revision_id"])

    def test_keeping_twice_for_the_same_job_does_not_double_publish(self) -> None:
        working = self.store.ensure_working_context("imgop_" + "3" * 32)
        job_id = "imgjob_" + "4" * 32

        first = self.store.keep_draft_as_revision(
            working["context_id"], working["work_id"], "Portrait", job_id
        )
        second = self.store.keep_draft_as_revision(
            working["context_id"], working["work_id"], "Portrait", job_id
        )

        self.assertEqual(first["revision_id"], second["revision_id"],
                         "a retried keep must not create a second revision")
        state = self.store.load(working["context_id"])
        self.assertEqual(len(state["state"]["works"][0]["saved_revisions"]), 1)

    def test_a_kept_revision_can_be_built_on(self) -> None:
        working = self.store.ensure_working_context("imgop_" + "5" * 32)
        kept = self.store.keep_draft_as_revision(
            working["context_id"], working["work_id"], "Portrait", "imgjob_" + "6" * 32
        )

        claim = self.store.load_current_owner(
            working["context_id"], working["work_id"], "saved_revision", kept["revision_id"]
        )

        self.assertEqual(claim["basis_kind"], "saved_revision")
        self.assertEqual(claim["revision_id"], kept["revision_id"])


class EnumerateAfterSecondRevisionTests(ImageStateStoreTests):
    """A context that was written to more than once must stay readable.

    The enumeration guard compares the size a directory listing reports with
    the size its opened handle reports.  For a regular file that is a real
    tamper signal; for a DIRECTORY the number is filesystem bookkeeping - on
    Windows it jumps from 0 to 4096 the moment a second entry lands - so a
    perfectly legitimate second revision made the whole context unreadable.
    """

    def test_a_context_with_two_revisions_can_still_be_enumerated(self) -> None:
        working = self.store.ensure_working_context("imgop_" + "1" * 32)
        current = self.store.load(working["context_id"])
        candidate = copy.deepcopy(current)
        candidate["revision"] = 2
        candidate["updated_at"] = "2026-09-11T13:00:00Z"
        self.store.publish_next(working["context_id"], 1, candidate, "imgop_" + "a" * 32)

        contexts = self.store.enumerate_contexts()

        self.assertEqual(len(contexts), 1)
        self.assertEqual(contexts[0]["revision"], 2,
                         "enumeration must report the newest revision, not fail on it")

    def test_a_file_that_changed_size_is_still_rejected(self) -> None:
        # The guard must keep working where size genuinely proves tampering.
        expected = SimpleNamespace(is_directory=False, size=10, volume=1, index=2)
        observed = SimpleNamespace(is_directory=False, size=11, volume=1, index=2)
        self.assertFalse(
            self.core.ImageStateStore._same_enumerated_identity(expected, observed, directory=False),
            "a regular file whose size changed under us is still a refusal",
        )
