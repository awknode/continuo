from __future__ import annotations

import importlib
import importlib.util
import os
import re
import stat
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
os.environ["PYTHONPATH"] = str(ROOT) + os.pathsep + os.environ.get("PYTHONPATH", "")
MUSIC_CORE_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "music_core"
STUDIO_CORE_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "studio_core"
MUSIC_PACKAGE = "film_suite_music_core_scratch_tests"
STUDIO_PACKAGE = "film_suite_studio_core_scratch_tests"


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
scratch_store = importlib.import_module(f"{MUSIC_PACKAGE}.scratch_store")
studio_core = _load_package(STUDIO_PACKAGE, STUDIO_CORE_DIR)
path_boundary = importlib.import_module(f"{STUDIO_PACKAGE}.path_boundary")


class _InjectedBoundary:
    def __init__(self, boundary):
        self._boundary = boundary
        self.hermes_home = boundary.hermes_home
        self.ensure_private_node = path_boundary.ensure_private_node
        self.require_private_node = lambda node, *, directory: path_boundary._require_private_windows_acl(node)
        self.flush_private_file = path_boundary._flush_private_file
        self.fsync_parent = path_boundary._fsync_parent
        self.open_existing = path_boundary._open_existing
        self.posix_link_no_replace = path_boundary._posix_linkat_empty_path
        self.win_link_handle_no_replace = path_boundary.win_link_handle_no_replace
        self.unlink_handle_bound = path_boundary.unlink_handle_bound
        self.reject_reparse_components = path_boundary._reject_reparse_components
        self.validate_confined_path = boundary.validate_confined_path
        self.project_lock = boundary.project_lock


_SHA = "a" * 64


def _body() -> dict:
    return contracts.default_interpretation_body()


class MusicScratchStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.hermes_home = base / "hermes-home"
        self.hermes_home.mkdir()
        self.store_root = base / "music-store"
        boundary = studio_core.PathBoundary(hermes_home=self.hermes_home)
        injected = _InjectedBoundary(boundary)
        self.store = scratch_store.ScratchStore(
            root=self.store_root,
            boundary=injected,
            lock_factory=injected.project_lock,
        )

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_absent_read_returns_exact_empty_result_without_writing(self) -> None:
        before = sorted(path.relative_to(Path(self.tmp.name)).as_posix() for path in Path(self.tmp.name).rglob("*"))
        self.assertEqual(
            self.store.read(_SHA),
            {"exists": False, "revision": 0, "interpretation": None},
        )
        after = sorted(path.relative_to(Path(self.tmp.name)).as_posix() for path in Path(self.tmp.name).rglob("*"))
        self.assertEqual(after, before)

    def test_create_with_revision_zero_publishes_revision_one(self) -> None:
        result = self.store.write(_SHA, 0, _body())
        self.assertTrue(result["exists"])
        self.assertEqual(result["revision"], 1)
        self.assertEqual(result["interpretation"]["revision"], 1)
        self.assertEqual(result["interpretation"]["track_sha256"], _SHA)
        self.assertEqual(result["interpretation"]["scope"], {"kind": "scratch"})
        target = self.store_root / "scratch" / f"{_SHA}.json"
        self.assertEqual(target.read_bytes(), contracts.canonical_json_bytes(result["interpretation"]))
        self.assertEqual(self.store.read(_SHA), result)

    def test_update_expected_revision_increments_revision(self) -> None:
        first = self.store.write(_SHA, 0, _body())
        updated_body = _body()
        updated_body["tempo"]["confirmed_by_artist"] = True
        second = self.store.write(_SHA, first["revision"], updated_body)
        self.assertEqual(second["revision"], first["revision"] + 1)
        self.assertEqual(second["interpretation"]["revision"], 2)
        self.assertTrue(second["interpretation"]["tempo"]["confirmed_by_artist"])
        self.assertEqual(self.store.read(_SHA), second)

    def test_stale_revision_conflict_leaves_existing_state_unchanged(self) -> None:
        first = self.store.write(_SHA, 0, _body())
        before = self.store.read(_SHA)
        stale_body = _body()
        stale_body["downbeat"]["confirmed_by_artist"] = True
        with self.assertRaises(scratch_store.ScratchStoreError) as failure:
            self.store.write(_SHA, first["revision"] - 1, stale_body)
        self.assertEqual(failure.exception.code, "scratch_conflict")
        self.assertEqual(self.store.read(_SHA), before)

    def test_scratch_scope_and_envelope_are_built_server_side(self) -> None:
        caller_envelope = _body()
        caller_envelope["scope"] = {"kind": "project", "project_id": "prj_" + "b" * 32}
        with self.assertRaises(scratch_store.ScratchStoreError) as failure:
            self.store.write(_SHA, 0, caller_envelope)
        self.assertEqual(failure.exception.code, "invalid_body")
        self.assertEqual(self.store.read(_SHA), {"exists": False, "revision": 0, "interpretation": None})

        result = self.store.write(_SHA, 0, _body())
        interpretation = result["interpretation"]
        self.assertEqual(
            set(interpretation),
            {"schema", "track_sha256", "scope", "revision", "updated_at", "tempo", "meter", "downbeat", "sections", "lyrics"},
        )
        self.assertEqual(interpretation["schema"], "studio.music-interpretation/1")
        self.assertEqual(interpretation["track_sha256"], _SHA)
        self.assertEqual(interpretation["scope"], {"kind": "scratch"})
        self.assertEqual(interpretation["revision"], 1)
        self.assertRegex(interpretation["updated_at"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")

    def test_scratch_directories_and_files_are_user_only(self) -> None:
        self.store.write(_SHA, 0, _body())
        nodes = [
            (self.store_root, True),
            (self.store_root / "scratch", True),
            (self.store_root / "scratch" / f"{_SHA}.json", False),
        ]
        for node, directory in nodes:
            with self.subTest(node=node.name or "root"):
                self.assertTrue(node.exists())
                if os.name != "nt":
                    self.assertEqual(stat.S_IMODE(node.stat().st_mode), 0o700 if directory else 0o600)
                else:
                    path_boundary._require_private_windows_acl(node)

    def test_atomic_failures_preserve_the_prior_persisted_state(self) -> None:
        first = self.store.write(_SHA, 0, _body())
        prior_bytes = (self.store_root / "scratch" / f"{_SHA}.json").read_bytes()
        updated_body = _body()
        updated_body["tempo"]["confirmed_by_artist"] = True
        for failure_name, target, error in (
            ("flush", self.store._boundary, OSError("flush failure")),
            ("link", self.store, OSError("link failure")),
            ("post_flush", self.store._boundary, [None, OSError("parent flush failure")]),
        ):
            with self.subTest(failure=failure_name):
                if failure_name == "flush":
                    failure_patch = patch.object(target, "flush_private_file", side_effect=error)
                elif failure_name == "link":
                    failure_patch = patch.object(target, "_link_no_replace", side_effect=error)
                else:
                    failure_patch = patch.object(target, "fsync_parent", side_effect=error)
                with failure_patch:
                    with self.assertRaises(scratch_store.ScratchStoreError) as raised:
                        self.store.write(_SHA, first["revision"], updated_body)
                self.assertEqual(raised.exception.code, "scratch_write_failed")
                self.assertEqual((self.store_root / "scratch" / f"{_SHA}.json").read_bytes(), prior_bytes)
                self.assertEqual(self.store.read(_SHA), first)

    def test_corrupt_and_future_schema_artifacts_fail_closed_on_read(self) -> None:
        result = self.store.write(_SHA, 0, _body())
        target = self.store_root / "scratch" / f"{_SHA}.json"
        future = dict(result["interpretation"])
        future["schema"] = "studio.music-interpretation/2"
        for label, payload in (
            ("unparseable", b"not valid json"),
            ("future", contracts.canonical_json_bytes(future)),
        ):
            with self.subTest(artifact=label):
                target.write_bytes(payload)
                with self.assertRaises(scratch_store.ScratchStoreError) as failure:
                    self.store.read(_SHA)
                self.assertEqual(failure.exception.code, "scratch_corrupt")

    def test_concurrent_writers_with_same_expected_revision_have_one_winner(self) -> None:
        first = self.store.write(_SHA, 0, _body())
        barrier = threading.Barrier(2)
        results: list[dict] = []
        failures: list[BaseException] = []

        def writer(confirmed: bool) -> None:
            try:
                candidate = _body()
                candidate["tempo"]["confirmed_by_artist"] = confirmed
                barrier.wait(timeout=10)
                results.append(self.store.write(_SHA, first["revision"], candidate))
            except BaseException as error:
                failures.append(error)

        threads = [threading.Thread(target=writer, args=(value,)) for value in (True, False)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=20)
        self.assertEqual(len(results), 1)
        self.assertEqual(len(failures), 1)
        self.assertIsInstance(failures[0], scratch_store.ScratchStoreError)
        self.assertEqual(failures[0].code, "scratch_conflict")
        self.assertEqual(self.store.read(_SHA)["revision"], first["revision"] + 1)

    def test_scratch_artifact_and_public_surface_never_store_project_ids_or_paths(self) -> None:
        result = self.store.write(_SHA, 0, _body())
        target = self.store_root / "scratch" / f"{_SHA}.json"
        artifact_text = target.read_text(encoding="utf-8")
        self.assertNotIn("project_id", artifact_text)
        self.assertNotIn("prj_", artifact_text)
        self.assertNotIn(str(self.store_root), artifact_text)
        self.assertEqual(target.name, f"{_SHA}.json")
        self.assertEqual([path.name for path in target.parent.glob("*.json")], [target.name])
        self.assertIsNone(self.store.root)
        with self.assertRaises(scratch_store.ScratchStoreError) as failure:
            self.store.read(str(self.store_root))
        self.assertNotIn(str(self.store_root), str(failure.exception))
        self.assertNotIn(str(self.store_root.resolve()), str(failure.exception))
        self.assertEqual(result["interpretation"]["scope"], {"kind": "scratch"})

    def test_writing_scratch_does_not_mutate_evidence_artifacts(self) -> None:
        evidence_file = self.store_root / "evidence" / f"{_SHA}.json"
        evidence_file.parent.mkdir(parents=True)
        evidence_bytes = b'{"schema":"studio.music-evidence/1","immutable":true}'
        evidence_file.write_bytes(evidence_bytes)
        before_mtime = evidence_file.stat().st_mtime_ns
        before_members = sorted(path.relative_to(self.store_root).as_posix() for path in self.store_root.rglob("*"))
        self.store.write(_SHA, 0, _body())
        after_members = sorted(path.relative_to(self.store_root).as_posix() for path in self.store_root.rglob("*"))
        self.assertEqual(evidence_file.read_bytes(), evidence_bytes)
        self.assertEqual(evidence_file.stat().st_mtime_ns, before_mtime)
        self.assertEqual([member for member in after_members if member.startswith("evidence/")], [member for member in before_members if member.startswith("evidence/")])

    def test_fresh_store_instance_reloads_persisted_revision_and_interpretation(self) -> None:
        written = self.store.write(_SHA, 0, _body())
        fresh = scratch_store.ScratchStore(
            root=self.store_root,
            boundary=self.store._boundary,
            lock_factory=self.store._lock_factory,
        )
        self.assertEqual(fresh.read(_SHA), written)
        self.assertEqual(fresh.read(_SHA)["interpretation"]["revision"], 1)


if __name__ == "__main__":
    unittest.main()
