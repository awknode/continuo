"""PR #2 commit 5c75592 by @ShawnCRMer, carried by lane w41-mac-a item 1: the safe-file layer on macOS.

Nothing here runs on a Mac.  The Darwin branch is reached by faking ``sys.platform`` / ``os.name`` and the libc
calls, so these tests pin the flag mapping, the errno mapping, the refusals and the identity proofs; they cannot
prove that APFS answers ``renameatx_np`` / ``F_GETPATH`` as documented.
"""
from __future__ import annotations

import ctypes
import errno
import importlib.util
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests.backend.helpers import repository_root

DASH = repository_root() / "backend" / "film-suite" / "dashboard"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


posix_rename = _load("w41_mac_a_posix_rename", DASH / "studio_core" / "posix_rename.py")
path_boundary = _load("w41_mac_a_path_boundary", DASH / "studio_core" / "path_boundary.py")
bounded_download = _load("w41_mac_a_bounded_download", DASH / "generation" / "bounded_download.py")
enrollment = _load(
    "w41_mac_a_receipt_key_enrollment", DASH / "studio_core" / "image_core" / "receipt_key_enrollment.py"
)


class _FakeRename:
    argtypes: object = None
    restype: object = None

    def __init__(self, calls: list, error: int = 0) -> None:
        self.calls = calls
        self.error = error

    def __call__(self, src_fd, src, dst_fd, dst, flags) -> int:
        self.calls.append((int(src_fd), src.value, int(dst_fd), dst.value, int(flags)))
        if self.error:
            ctypes.set_errno(self.error)
            return -1
        return 0


def _libc(**functions):
    return SimpleNamespace(**functions)


class _PosixOs:
    """``os`` with ``name == "posix"`` for one module; every other attribute is the real one."""

    name = "posix"

    def __getattr__(self, item):
        return getattr(os, item)


class FlagMappingTests(unittest.TestCase):
    def test_linux_keeps_renameat2_and_its_own_flags(self) -> None:
        with mock.patch.object(sys, "platform", "linux"):
            self.assertEqual(posix_rename.native_rename(0), ("renameat2", 0))
            self.assertEqual(posix_rename.native_rename(0x1), ("renameat2", 0x1))
            self.assertEqual(posix_rename.native_rename(0x2), ("renameat2", 0x2))

    def test_darwin_maps_to_renameatx_np_excl_and_swap(self) -> None:
        # <sys/stdio.h>: RENAME_SWAP 0x2, RENAME_EXCL 0x4 (0x1 is RENAME_SECLUDE and must never be sent).
        with mock.patch.object(sys, "platform", "darwin"):
            self.assertEqual(posix_rename.native_rename(0), ("renameatx_np", 0))
            self.assertEqual(posix_rename.native_rename(posix_rename.RENAME_NOREPLACE), ("renameatx_np", 0x4))
            self.assertEqual(posix_rename.native_rename(posix_rename.RENAME_EXCHANGE), ("renameatx_np", 0x2))

    def test_unknown_flags_are_refused_on_every_platform(self) -> None:
        for platform in ("linux", "darwin"):
            with mock.patch.object(sys, "platform", platform):
                with self.assertRaises(ValueError):
                    posix_rename.native_rename(0x3)
                with self.assertRaises(ValueError):
                    posix_rename.native_rename(0x4)

    def test_every_caller_shares_the_one_constant_pair(self) -> None:
        for module in (path_boundary, bounded_download):
            self.assertEqual((module._RENAME_NOREPLACE, module._RENAME_EXCHANGE), (0x1, 0x2), module.__name__)


class RenameErrnoTests(unittest.TestCase):
    """Each caller (path_boundary, bounded_download, receipt_key_enrollment) on a faked Darwin."""

    def _callers(self):
        return {
            "path_boundary": lambda flags: path_boundary._posix_renameat2(5, "a", "b", flags),
            "bounded_download": lambda flags: bounded_download._posix_renameat2(5, "a", "b", flags),
            "receipt_key_enrollment": lambda flags: enrollment._posix_rename_between(
                SimpleNamespace(raw=5), "a", SimpleNamespace(raw=6), "b", flags
            ),
        }

    def _run(self, platform: str, libc, call, flags: int):
        with mock.patch.object(sys, "platform", platform), mock.patch.object(
            posix_rename.os, "name", "posix"
        ), mock.patch.object(ctypes, "CDLL", return_value=libc):
            return call(flags)

    def test_darwin_sends_renameatx_np_with_mapped_flags(self) -> None:
        for name, call in self._callers().items():
            calls: list = []
            libc = _libc(renameatx_np=_FakeRename(calls))
            self._run("darwin", libc, call, 0x1)
            self._run("darwin", libc, call, 0x2)
            target_fd = 6 if name == "receipt_key_enrollment" else 5
            self.assertEqual(
                calls, [(5, b"a", target_fd, b"b", 0x4), (5, b"a", target_fd, b"b", 0x2)], name
            )

    def test_linux_still_sends_renameat2_unchanged(self) -> None:
        for name, call in self._callers().items():
            calls: list = []
            self._run("linux", _libc(renameat2=_FakeRename(calls)), call, 0x1)
            self.assertEqual(calls[0][4], 0x1, name)

    def test_darwin_eexist_on_no_replace_is_file_exists(self) -> None:
        for name, call in self._callers().items():
            libc = _libc(renameatx_np=_FakeRename([], errno.EEXIST))
            with self.assertRaises(FileExistsError, msg=name):
                self._run("darwin", libc, call, 0x1)

    def test_unsupported_filesystem_fails_closed_with_enosys(self) -> None:
        unsupported = {errno.ENOSYS, errno.EINVAL, errno.EOPNOTSUPP, getattr(errno, "ENOTSUP", errno.EOPNOTSUPP)}
        for name, call in self._callers().items():
            for code in sorted(unsupported):
                libc = _libc(renameatx_np=_FakeRename([], code))
                with self.assertRaises(OSError, msg=(name, code)) as raised:
                    self._run("darwin", libc, call, 0x2)
                self.assertEqual(raised.exception.errno, errno.ENOSYS, (name, code))

    def test_libc_without_the_function_fails_closed_with_enosys(self) -> None:
        for name, call in self._callers().items():
            for platform in ("darwin", "linux"):
                with self.assertRaises(OSError, msg=(name, platform)) as raised:
                    self._run(platform, _libc(), call, 0x1)
                self.assertEqual(raised.exception.errno, errno.ENOSYS, (name, platform))

    def test_other_errors_keep_their_errno(self) -> None:
        for name, call in self._callers().items():
            libc = _libc(renameatx_np=_FakeRename([], errno.EACCES))
            with self.assertRaises(OSError, msg=name) as raised:
                self._run("darwin", libc, call, 0x1)
            self.assertNotIsInstance(raised.exception, FileExistsError, name)
            self.assertEqual(raised.exception.errno, errno.EACCES, name)

    def test_windows_never_reaches_libc(self) -> None:
        with mock.patch.object(posix_rename.os, "name", "nt"), mock.patch.object(
            ctypes, "CDLL", side_effect=AssertionError("libc on Windows")
        ):
            with self.assertRaises(RuntimeError):
                posix_rename.rename_between_fds(5, "a", 5, "b", 0x1)


class _FakeLinkat:
    argtypes: object = None
    restype: object = None

    def __init__(self, calls: list, error: int = 0) -> None:
        self.calls = calls
        self.error = error

    def __call__(self, old_dir, old_path, new_dir, new_path, flags) -> int:
        self.calls.append((int(old_dir), old_path.value, int(new_dir), new_path.value, int(flags)))
        if self.error:
            ctypes.set_errno(self.error)
            return -1
        return 0


def _info(ino: int, *, mode: int = stat.S_IFREG | 0o600, size: int = 7):
    return mock.Mock(st_mode=mode, st_dev=9, st_ino=ino, st_size=size)


class DarwinLinkTests(unittest.TestCase):
    """``_posix_linkat_empty_path`` on a faked Darwin: F_GETPATH, identity before and after, removal on mismatch."""

    def _link(self, *, named, linked, error: int = 0, getpath=b"/Users/artist/state/.stage.json"):
        calls: list = []
        unlinked: list = []
        fcntl = SimpleNamespace(
            fcntl=(lambda fd, op, buf: (getpath + b"\0" * (len(buf) - len(getpath))))
            if not isinstance(getpath, Exception) else mock.Mock(side_effect=getpath)
        )
        lstat = mock.Mock(side_effect=named) if isinstance(named, Exception) else mock.Mock(return_value=named)
        with mock.patch.object(sys, "platform", "darwin"), mock.patch.object(
            path_boundary.os, "name", "posix"
        ), mock.patch.object(path_boundary, "fcntl", fcntl), mock.patch.object(
            path_boundary.os, "fstat", return_value=_info(11)
        ), mock.patch.object(path_boundary.os, "lstat", lstat), mock.patch.object(
            path_boundary.os, "stat", return_value=linked
        ), mock.patch.object(
            path_boundary.os, "unlink", side_effect=lambda name, dir_fd: unlinked.append((name, dir_fd))
        ), mock.patch.object(ctypes, "CDLL", return_value=_libc(linkat=_FakeLinkat(calls, error))):
            try:
                path_boundary._posix_linkat_empty_path(43, 41, "target")
                outcome = None
            except OSError as exc:
                outcome = exc
        return calls, unlinked, outcome

    def test_same_object_links_by_its_name_without_following(self) -> None:
        calls, unlinked, outcome = self._link(named=_info(11), linked=_info(11))
        self.assertIsNone(outcome)
        # Darwin AT_FDCWD is -2 and the flags are 0: no Linux AT_EMPTY_PATH, no AT_SYMLINK_FOLLOW.
        self.assertEqual(calls, [(-2, b"/Users/artist/state/.stage.json", 41, b"target", 0)])
        self.assertEqual(unlinked, [])

    def test_name_rebound_before_the_link_is_refused_without_linking(self) -> None:
        for named in (_info(12), _info(11, size=8), _info(11, mode=stat.S_IFLNK | 0o777)):
            calls, unlinked, outcome = self._link(named=named, linked=_info(11))
            self.assertIsInstance(outcome, OSError)
            self.assertEqual(outcome.errno, errno.EIO)
            self.assertEqual(calls, [])

    def test_name_rebound_between_proof_and_link_removes_the_new_name_and_fails(self) -> None:
        for linked in (_info(12), _info(11, mode=stat.S_IFLNK | 0o777), _info(11, size=8)):
            calls, unlinked, outcome = self._link(named=_info(11), linked=linked)
            self.assertEqual(len(calls), 1)
            self.assertEqual(unlinked, [("target", 41)])
            self.assertIsInstance(outcome, OSError)
            self.assertNotIsInstance(outcome, FileExistsError)
            self.assertEqual(outcome.errno, errno.EIO)

    def test_existing_target_is_file_exists_and_nothing_is_removed(self) -> None:
        calls, unlinked, outcome = self._link(named=_info(11), linked=_info(11), error=errno.EEXIST)
        self.assertIsInstance(outcome, FileExistsError)
        self.assertEqual(unlinked, [])

    def test_unknown_descriptor_path_fails_closed(self) -> None:
        for getpath in (OSError(errno.EBADF, "bad"), b"relative/name", b""):
            calls, unlinked, outcome = self._link(named=_info(11), linked=_info(11), getpath=getpath)
            self.assertIsInstance(outcome, OSError, getpath)
            self.assertEqual(outcome.errno, errno.EIO, getpath)
            self.assertEqual(calls, [])

    def test_vanished_source_name_fails_closed(self) -> None:
        calls, _unlinked, outcome = self._link(named=FileNotFoundError(errno.ENOENT, "gone"), linked=_info(11))
        self.assertEqual(outcome.errno, errno.EIO)
        self.assertEqual(calls, [])

    def test_linux_branch_is_unchanged(self) -> None:
        calls: list = []
        with mock.patch.object(sys, "platform", "linux"), mock.patch.object(
            path_boundary.os, "name", "posix"
        ), mock.patch.object(ctypes, "CDLL", return_value=_libc(linkat=_FakeLinkat(calls))):
            path_boundary._posix_linkat_empty_path(43, 41, "target")
        self.assertEqual(calls, [(43, b"", 41, b"target", path_boundary._AT_EMPTY_PATH)])


class TombstoneTests(unittest.TestCase):
    """The image state directory on POSIX holds the safe-delete tombstones of its own publications."""

    @classmethod
    def setUpClass(cls) -> None:
        from tests.backend import test_image_state_store as base

        base.ImageStateStoreTests.setUpClass()
        cls.base = base
        cls.core = base.ImageStateStoreTests.core
        cls.store_module = importlib.import_module(f"{base._IMAGE_CORE_PACKAGE}.image_store")

    def setUp(self) -> None:
        self.case = self.base.ImageStateStoreTests("test_profile_enumeration_returns_empty_without_creating_or_mutating_state")
        self.case.setUp()
        self.addCleanup(self.case.tearDown)
        self.case.store.publish_initial(self.case.state(), "imgop_" + "a" * 32)
        self.state_dir = self.case.root / self.case.context_id / "state"

    def _tombstone(self, n: int) -> None:
        (self.state_dir / f".film-suite-tombstone-{n:032x}.bin").write_bytes(b"")

    def _load_as(self, os_name: str):
        proxy = _PosixOs() if os_name == "posix" else os
        with mock.patch.object(self.store_module, "os", proxy):
            return self.case.store.load(self.case.context_id)

    def test_the_pattern_is_the_one_path_boundary_writes(self) -> None:
        self.assertEqual(self.store_module._TOMBSTONE_RE.pattern, path_boundary.TOMBSTONE_PATTERN)
        written = path_boundary._POSIX_TOMBSTONE_RE
        self.assertIsNotNone(written.fullmatch(".film-suite-tombstone-" + "0" * 32 + ".bin"))

    def test_posix_skips_tombstones(self) -> None:
        self._tombstone(1)
        self._tombstone(2)
        loaded = self._load_as("posix")
        self.assertEqual(loaded["revision"], 1)

    def test_windows_still_refuses_a_tombstone_as_unknown_child(self) -> None:
        self._tombstone(1)
        with self.assertRaises(self.core.ImageStateError) as raised:
            self._load_as("nt")
        self.assertEqual(raised.exception.code, "state-unknown-child")

    def test_posix_still_refuses_other_unknown_children(self) -> None:
        for name in (".film-suite-tombstone-xyz.bin", ".other-tombstone-" + "0" * 32 + ".bin", "notes.txt"):
            path = self.state_dir / name
            path.write_bytes(b"")
            with self.assertRaises(self.core.ImageStateError, msg=name) as raised:
                self._load_as("posix")
            self.assertEqual(raised.exception.code, "state-unknown-child", name)
            path.unlink()

    def test_posix_tombstones_have_their_own_bound(self) -> None:
        for n in range(self.store_module.MAX_INTERNAL_RESIDUES + 1):
            self._tombstone(n)
        with self.assertRaises(self.core.ImageStateError) as raised:
            self._load_as("posix")
        self.assertEqual(raised.exception.code, "state-internal-residue-count-exceeded")

    def test_state_file_bound_is_unchanged(self) -> None:
        self.assertEqual(self.store_module.MAX_STATE_FILES, 256)
        with mock.patch.object(self.store_module, "os", os):
            self.assertEqual(self.store_module.ImageStateStore._state_directory_bound(), 256 if os.name == "nt" else 768)
        with mock.patch.object(self.store_module, "os", _PosixOs()):
            self.assertEqual(self.store_module.ImageStateStore._state_directory_bound(), 256 + 512)


if __name__ == "__main__":
    unittest.main()
