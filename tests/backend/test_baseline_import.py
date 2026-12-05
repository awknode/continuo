from __future__ import annotations

import contextlib
import errno
import hashlib
import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tests.backend.helpers import load_repository_plugin_api, repository_root


_SHA256_PATTERN = re.compile(r"[0-9a-fA-F]{64}")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _is_strict_sha256(value: object) -> bool:
    return isinstance(value, str) and _SHA256_PATTERN.fullmatch(value) is not None


class BaselineImportTests(unittest.TestCase):
    def _load_baseline_checker(self):
        root = repository_root()
        spec = importlib.util.spec_from_file_location(
            "verify_baseline_under_test",
            root / "scripts" / "verify-baseline.py",
        )
        self.assertIsNotNone(spec)
        self.assertIsNotNone(spec.loader)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def _configured_hermes_home(self) -> Path:
        configured = os.environ.get("HERMES_HOME")
        if configured and configured.strip():
            return Path(configured).expanduser()
        local_app_data = os.environ.get("LOCALAPPDATA")
        base = Path(local_app_data) if local_app_data else Path.home() / "AppData" / "Local"
        return base / "hermes"

    def _recorded_live_source(self, name: str, entry: dict[str, str]) -> Path:
        try:
            if not isinstance(entry, dict):
                self.fail(f"immutable live source fixture entry is invalid for {name}")

            raw_relative = entry.get("live_path_relative_to_hermes_home")
            if not isinstance(raw_relative, str) or not raw_relative.strip():
                self.fail(f"immutable live source fixture has no relative path for {name}")
            if "\x00" in raw_relative:
                self.fail(f"immutable live source fixture has an invalid NUL path for {name}")
            try:
                relative = Path(raw_relative)
            except (OSError, RuntimeError, ValueError) as exc:
                self.fail(f"immutable live source fixture has an invalid relative path for {name}: {exc}")
            if relative.anchor or ".." in relative.parts:
                self.fail(
                    f"immutable live source fixture path is not a safe relative path for {name}: {raw_relative}"
                )

            expected = entry.get("sha256")
            if not _is_strict_sha256(expected):
                self.fail(f"immutable live source fixture has no valid recorded sha256 for {name}")

            expected = expected.lower()

            hermes_home = self._configured_hermes_home().resolve()
            source = (hermes_home / relative).resolve()
            try:
                source.relative_to(hermes_home)
            except ValueError:
                self.fail(
                    f"immutable live source fixture escapes configured Hermes home for {name}: {source}"
                )
            available = source.is_file()
        except (OSError, RuntimeError, ValueError) as exc:
            self.fail(f"immutable live source fixture cannot be accessed for {name}: {exc}")
        if not available:
            self.fail(f"immutable live source fixture is unavailable for {name}: {source}")

        try:
            actual = _sha256(source)
        except (OSError, RuntimeError, ValueError) as exc:
            self.fail(f"immutable live source fixture cannot be read for {name}: {source}: {exc}")
        if actual != expected:
            self.fail(
                f"immutable live source fixture hash mismatch for {name}: {source}\n"
                f"  expected recorded sha256={expected}\n"
                f"  actual sha256={actual}"
            )
        return source

    def test_repository_package_baselines_use_checkout_stable_lf_bytes(self) -> None:
        root = repository_root()
        recorded = json.loads(
            (root / "docs" / "references" / "baseline.json").read_text(encoding="utf-8")
        )
        packages = recorded.get("packages")
        self.assertIsInstance(packages, dict)
        self.assertTrue(packages)

        for name, entry in packages.items():
            with self.subTest(package=name):
                self.assertIsInstance(entry, dict)
                relative = Path(entry["repository_directory"])
                self.assertEqual(list(entry["files"]), sorted(entry["files"]))
                self.assertLessEqual(len(entry["files"]), 4096)
                for member, expected in entry["files"].items():
                    artifact = root / relative / Path(member)
                    artifact_bytes = artifact.read_bytes()
                    self.assertEqual(hashlib.sha256(artifact_bytes).hexdigest(), expected)
                    self.assertLessEqual(len(member.encode("utf-8")), 512)

    def test_new_music_surfaces_keep_lf_hashes_across_a_fresh_checkout(self) -> None:
        root = repository_root()
        baseline = json.loads((root / "docs" / "references" / "baseline.json").read_text(encoding="utf-8"))
        surfaces = {
            "agent_plugin": root / "backend" / "film-suite" / "__init__.py",
            "music_analysis": root / "backend" / "film-suite" / "dashboard" / "music_analysis.py",
            "known_recordings": root / "backend" / "film-suite" / "dashboard" / "known-recordings.v1.json",
            "music_core": root / "backend" / "film-suite" / "dashboard" / "music_core" / "__init__.py",
        }
        for name, path in surfaces.items():
            with self.subTest(surface=name):
                entry = baseline["sources"].get(name) if name != "music_core" else baseline["packages"][name]["files"]["__init__.py"]
                expected = entry["sha256"] if isinstance(entry, dict) else entry
                self.assertNotIn(bytes((13, 10)), path.read_bytes())
                relative = path.relative_to(root).as_posix()
                attr = subprocess.run(
                    ["git", "check-attr", "eol", "--", relative],
                    cwd=root,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    check=False,
                )
                self.assertEqual(attr.returncode, 0, attr.stderr)
                self.assertTrue(attr.stdout.rstrip().endswith(": lf"), attr.stdout)
                blob = subprocess.run(
                    ["git", "cat-file", "blob", f"HEAD:{relative}"],
                    cwd=root,
                    capture_output=True,
                    check=False,
                )
                canonical = blob.stdout if blob.returncode == 0 else path.read_bytes()
                self.assertEqual(hashlib.sha256(canonical).hexdigest(), expected)
                self.assertNotIn(bytes((13, 10)), canonical)

    def test_recorded_live_source_accepts_matching_immutable_fixture(self) -> None:
        payload = b"recorded immutable fixture bytes\n"
        expected = hashlib.sha256(payload).hexdigest()
        with tempfile.TemporaryDirectory() as temporary:
            hermes_home = Path(temporary) / "hermes"
            source = hermes_home / "plugins" / "fixture.py"
            source.parent.mkdir(parents=True)
            source.write_bytes(payload)
            entry = {
                "live_path_relative_to_hermes_home": "plugins/fixture.py",
                "sha256": expected,
            }

            with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                resolved = self._recorded_live_source("fixture", entry)

        self.assertEqual(resolved, source.resolve())

    def test_recorded_live_source_accepts_uppercase_matching_immutable_hash(self) -> None:
        payload = b"recorded immutable fixture bytes\n"
        expected = hashlib.sha256(payload).hexdigest().upper()
        with tempfile.TemporaryDirectory() as temporary:
            hermes_home = Path(temporary) / "hermes"
            source = hermes_home / "plugins" / "fixture.py"
            source.parent.mkdir(parents=True)
            source.write_bytes(payload)
            entry = {
                "live_path_relative_to_hermes_home": "plugins/fixture.py",
                "sha256": expected,
            }

            with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                resolved = self._recorded_live_source("fixture", entry)

        self.assertEqual(resolved, source.resolve())

    def test_recorded_live_source_rejects_source_hash_mismatch(self) -> None:
        payload = b"actual live source bytes\n"
        expected = hashlib.sha256(b"recorded baseline bytes\n").hexdigest()
        with tempfile.TemporaryDirectory() as temporary:
            hermes_home = Path(temporary) / "hermes"
            source = hermes_home / "plugins" / "fixture.py"
            source.parent.mkdir(parents=True)
            source.write_bytes(payload)
            entry = {
                "live_path_relative_to_hermes_home": "plugins/fixture.py",
                "sha256": expected,
            }

            with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                with self.assertRaises(AssertionError) as failure:
                    self._recorded_live_source("fixture", entry)

        message = str(failure.exception)
        self.assertIn("immutable live source fixture hash mismatch for fixture", message)
        self.assertIn(f"expected recorded sha256={expected}", message)
        self.assertIn(
            f"actual sha256={hashlib.sha256(payload).hexdigest()}",
            message,
        )

    def test_recorded_live_source_rejects_unsafe_live_relative_paths(self) -> None:
        expected = hashlib.sha256(b"payload").hexdigest()
        with tempfile.TemporaryDirectory() as temporary:
            hermes_home = Path(temporary) / "hermes"
            cases = (
                ("absolute", str(hermes_home.parent / "outside.py"), "not a safe relative path"),
                ("traversal", "../outside.py", "not a safe relative path"),
                ("nul", "plugins/\x00fixture.py", "invalid NUL path"),
            )
            for case, relative_path, diagnostic in cases:
                with self.subTest(case=case):
                    entry = {
                        "live_path_relative_to_hermes_home": relative_path,
                        "sha256": expected,
                    }
                    with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                        with self.assertRaises(AssertionError) as failure:
                            self._recorded_live_source("fixture", entry)
                    self.assertIn(diagnostic, str(failure.exception))

    def test_recorded_live_source_rejects_malformed_recorded_hash(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            hermes_home = Path(temporary) / "hermes"
            entry = {
                "live_path_relative_to_hermes_home": "plugins/fixture.py",
                "sha256": "g" * 64,
            }

            with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                with self.assertRaises(AssertionError) as failure:
                    self._recorded_live_source("fixture", entry)

        self.assertIn("immutable live source fixture has no valid recorded sha256", str(failure.exception))

    def test_recorded_live_source_rejects_missing_and_non_file_sources(self) -> None:
        expected = hashlib.sha256(b"payload").hexdigest()
        with tempfile.TemporaryDirectory() as temporary:
            hermes_home = Path(temporary) / "hermes"
            entry = {
                "live_path_relative_to_hermes_home": "plugins/fixture.py",
                "sha256": expected,
            }
            with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                with self.assertRaises(AssertionError) as missing:
                    self._recorded_live_source("missing", entry)
            self.assertIn("immutable live source fixture is unavailable for missing", str(missing.exception))

            source = hermes_home / "plugins" / "fixture.py"
            source.parent.mkdir(parents=True)
            source.mkdir()
            with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                with self.assertRaises(AssertionError) as non_file:
                    self._recorded_live_source("non_file", entry)
            self.assertIn("immutable live source fixture is unavailable for non_file", str(non_file.exception))

    def test_recorded_live_source_symlink_setup_skips_only_known_errors(self) -> None:
        privilege_error = OSError(errno.EIO, "required privilege not held")
        privilege_error.winerror = 1314
        known_errors = (
            ("not_implemented", NotImplementedError("symlinks are unavailable")),
            ("winerror_1314", privilege_error),
            ("errno_eacces", OSError(errno.EACCES, "permission denied")),
            ("errno_eperm", OSError(errno.EPERM, "operation not permitted")),
        )

        for case, error in known_errors:
            with self.subTest(case=case):
                with patch.object(Path, "symlink_to", side_effect=error):
                    with self.assertRaises(unittest.SkipTest):
                        self.test_recorded_live_source_rejects_symlink_escape()

        unrelated = OSError(errno.EIO, "unrelated symlink setup failure")
        with (
            patch.object(Path, "symlink_to", side_effect=unrelated),
            patch.object(self, "skipTest", side_effect=AssertionError("unrelated OSError must not skip")),
        ):
            with self.assertRaises(OSError) as failure:
                self.test_recorded_live_source_rejects_symlink_escape()
        self.assertEqual(failure.exception.errno, errno.EIO)
        self.assertIn("unrelated symlink setup failure", str(failure.exception))

    def test_recorded_live_source_rejects_symlink_escape(self) -> None:
        payload = b"outside live source bytes\n"
        expected = hashlib.sha256(payload).hexdigest()
        with tempfile.TemporaryDirectory() as temporary:
            temporary_path = Path(temporary)
            hermes_home = temporary_path / "hermes"
            outside = temporary_path / "outside" / "fixture.py"
            outside.parent.mkdir(parents=True)
            outside.write_bytes(payload)
            source = hermes_home / "plugins" / "fixture.py"
            source.parent.mkdir(parents=True)
            try:
                source.symlink_to(outside)
            except NotImplementedError as exc:
                self.skipTest(f"symlink fixture unavailable: {exc}")
            except OSError as exc:
                if exc.errno in (errno.EACCES, errno.EPERM) or getattr(exc, "winerror", None) == 1314:
                    self.skipTest(f"symlink fixture unavailable: {exc}")
                raise

            entry = {
                "live_path_relative_to_hermes_home": "plugins/fixture.py",
                "sha256": expected,
            }
            with patch.dict(os.environ, {"HERMES_HOME": str(hermes_home)}):
                with self.assertRaises(AssertionError) as failure:
                    self._recorded_live_source("symlink_escape", entry)

        self.assertIn("immutable live source fixture escapes configured Hermes home", str(failure.exception))

    def test_baseline_checker_reports_runtime_path_failure_without_traceback(self) -> None:
        checker = self._load_baseline_checker()
        with tempfile.TemporaryDirectory() as temporary:
            temporary_path = Path(temporary)
            baseline = temporary_path / "baseline.json"
            shutil.copy2(repository_root() / "docs" / "references" / "baseline.json", baseline)
            repository_fixture = temporary_path / "repo-loop"
            original_resolve = checker.Path.resolve

            def resolve_with_loop(path: Path, *args, **kwargs) -> Path:
                if path == repository_fixture:
                    raise RuntimeError("too many levels of symbolic links")
                return original_resolve(path, *args, **kwargs)

            stderr = io.StringIO()
            with patch.object(checker.Path, "resolve", new=resolve_with_loop), contextlib.redirect_stderr(stderr):
                result = checker.main(
                    [
                        "--repository-root",
                        str(repository_fixture),
                        "--baseline",
                        str(baseline),
                    ]
                )

        self.assertEqual(result, 1)
        self.assertIn("repository root cannot be resolved", stderr.getvalue())
        self.assertNotIn("Traceback", stderr.getvalue())

    def test_baseline_checker_reports_runtime_home_failure_without_traceback(self) -> None:
        checker = self._load_baseline_checker()
        with tempfile.TemporaryDirectory() as temporary:
            temporary_path = Path(temporary)
            fixture_root, baseline = self._copy_baseline_fixture(temporary_path)
            stderr = io.StringIO()
            with (
                patch.dict(os.environ, {"HERMES_HOME": "~/pathological-hermes-home"}),
                patch.object(
                    checker.Path,
                    "expanduser",
                    side_effect=RuntimeError("symlink loop while expanding home"),
                ),
                contextlib.redirect_stderr(stderr),
            ):
                result = checker.main(
                    [
                        "--repository-root",
                        str(fixture_root),
                        "--baseline",
                        str(baseline),
                        "--check-live",
                    ]
                )

        self.assertEqual(result, 1)
        self.assertIn("Hermes home cannot be determined", stderr.getvalue())
        self.assertNotIn("Traceback", stderr.getvalue())

    def test_repository_source_drift_does_not_seed_live_fixture_bytes(self) -> None:
        root = repository_root()
        recorded = json.loads(
            (root / "docs" / "references" / "baseline.json").read_text(encoding="utf-8")
        )

        with tempfile.TemporaryDirectory() as temporary:
            temporary_path = Path(temporary)
            fixture_root, baseline = self._copy_baseline_fixture(temporary_path)
            hermes_home = temporary_path / "hermes"
            self._copy_live_sources(fixture_root, baseline, hermes_home)
            fixture_source = fixture_root / recorded["sources"]["desktop"]["repository_path"]
            fixture_source.write_bytes(fixture_source.read_bytes() + b"\n// repository drift after fixture capture\n")
            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--check-live",
                "--hermes-home",
                str(hermes_home),
            )

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertIn("repository desktop drift", result.stdout)
        self.assertIn("live desktop", result.stdout)
        self.assertNotIn("live desktop hash mismatch", output)
        self.assertNotIn("Traceback", output)

    def test_repository_loader_ignores_plugin_api_path_override(self) -> None:
        root = repository_root()
        with tempfile.TemporaryDirectory() as temporary:
            redirected = Path(temporary) / "plugin_api.py"
            redirected.write_text(
                "raise RuntimeError('PLUGIN_API_PATH redirect loaded')\n",
                encoding="utf-8",
            )
            environment = os.environ.copy()
            environment["PLUGIN_API_PATH"] = str(redirected)
            # The backend loader used by every test reads plugin_api.py from this checkout and never
            # follows a PLUGIN_API_PATH redirect from the environment.
            probe = (
                "from pathlib import Path\n"
                "from tests.backend.helpers import load_repository_plugin_api, repository_root\n"
                "module = load_repository_plugin_api()\n"
                "expected = repository_root() / 'backend' / 'film-suite' / 'dashboard' / 'plugin_api.py'\n"
                "assert Path(module.__file__).resolve() == expected.resolve(), module.__file__\n"
                "print('repository plugin_api loaded')\n"
            )
            result = subprocess.run(
                [sys.executable, "-c", probe],
                cwd=root,
                env=environment,
                capture_output=True,
                text=True,
                encoding="utf-8",
            )

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertIn("repository plugin_api loaded", output)
        self.assertNotIn("PLUGIN_API_PATH redirect loaded", output)

    def test_plugin_api_is_loaded_from_repository_copy(self) -> None:
        root = repository_root()
        module = load_repository_plugin_api()

        self.assertEqual(
            Path(module.__file__).resolve(),
            (root / "backend" / "film-suite" / "dashboard" / "plugin_api.py").resolve(),
        )
        self.assertNotIn(str(root / "backend"), sys.path)

    def test_baseline_checker_reports_repository_and_live_hashes_without_copying(self) -> None:
        root = repository_root()
        tracked = [
            root / "desktop" / "film-suite" / "plugin.js",
            root / "backend" / "film-suite" / "dashboard" / "plugin_api.py",
        ]
        before = {path: path.read_bytes() for path in tracked}
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            hermes_home = Path(temporary) / "hermes"
            self._copy_live_sources(fixture_root, baseline, hermes_home)
            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--check-live",
                "--hermes-home",
                str(hermes_home),
            )

        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("repository desktop", result.stdout)
        self.assertIn("live desktop", result.stdout)
        self.assertIn("workflow minimax_h3_api", result.stdout)
        self.assertEqual({path: path.read_bytes() for path in tracked}, before)

    def test_desktop_baseline_check_accepts_repository_target(self) -> None:
        root = repository_root()
        result = subprocess.run(
            [
                "node",
                str(root / "checks" / "desktop-baseline.cjs"),
                "desktop/film-suite/plugin.js",
            ],
            cwd=root,
            env=os.environ.copy(),
            capture_output=True,
            text=True,
            encoding="utf-8",
        )

        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        # Stage 1 replaced source-count diagnostics with semantic SDK gates.
        # Assert those executed gates, not the retired inventory wording.
        self.assertIn("ok: SDK Button call sites preserve explicit type", result.stdout)
        self.assertIn("ok: icon members resolve actual SDK exports", result.stdout)
        self.assertIn("desktop-baseline: PASS=5 FAIL=0", result.stdout)

    def _copy_baseline_fixture(self, destination: Path) -> tuple[Path, Path]:
        root = repository_root()
        fixture_root = destination / "repo"
        baseline = destination / "baseline.json"
        shutil.copy2(root / "docs" / "references" / "baseline.json", baseline)
        recorded = json.loads(baseline.read_text(encoding="utf-8"))
        for name, entry in recorded["sources"].items():
            source = root / entry["repository_path"]
            target = fixture_root / entry["repository_path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
        for entry in recorded["workflows"].values():
            source = root / entry["repository_path"]
            target = fixture_root / entry["repository_path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
        for entry in recorded.get("packages", {}).values():
            source = root / entry["repository_directory"]
            target = fixture_root / entry["repository_directory"]
            shutil.copytree(source, target, dirs_exist_ok=True)
        return fixture_root, baseline

    def _run_fixture_checker(
        self,
        fixture_root: Path,
        baseline: Path,
        *extra: str,
    ) -> subprocess.CompletedProcess[str]:
        root = repository_root()
        return subprocess.run(
            [
                sys.executable,
                str(root / "scripts" / "verify-baseline.py"),
                "--repository-root",
                str(fixture_root),
                "--baseline",
                str(baseline),
                *extra,
            ],
            cwd=root,
            capture_output=True,
            text=True,
            encoding="utf-8",
        )

    def _copy_live_sources(
        self,
        fixture_root: Path,
        baseline: Path,
        hermes_home: Path,
    ) -> None:
        recorded = json.loads(baseline.read_text(encoding="utf-8"))
        root = fixture_root
        for name, entry in recorded["sources"].items():
            source = root / entry["repository_path"]
            target = hermes_home / entry["live_path_relative_to_hermes_home"]
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)

    def test_baseline_checker_fails_clearly_on_repository_drift(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            target = fixture_root / "desktop" / "film-suite" / "plugin.js"
            target.write_text(target.read_text(encoding="utf-8") + "\n// drift\n", encoding="utf-8")

            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--require-repository-match",
            )

        self.assertEqual(result.returncode, 1)
        self.assertIn("repository desktop hash mismatch", result.stderr)
        self.assertIn("expected recorded sha256", result.stderr)

    def test_baseline_checker_reports_repository_drift_nonfatal_during_live_check(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            hermes_home = Path(temporary) / "hermes"
            self._copy_live_sources(fixture_root, baseline, hermes_home)
            target = fixture_root / "desktop" / "film-suite" / "plugin.js"
            target.write_text(target.read_text(encoding="utf-8") + "\n// drift\n", encoding="utf-8")

            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--check-live",
                "--hermes-home",
                str(hermes_home),
            )

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 0, output)
        self.assertIn("repository desktop drift", result.stdout)
        self.assertIn("live desktop", result.stdout)
        self.assertNotIn("Traceback", output)

    def test_baseline_checker_rejects_missing_repository_source_during_live_check(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            hermes_home = Path(temporary) / "hermes"
            self._copy_live_sources(fixture_root, baseline, hermes_home)
            (fixture_root / "desktop" / "film-suite" / "plugin.js").unlink()

            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--check-live",
                "--hermes-home",
                str(hermes_home),
            )

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 1, output)
        self.assertIn("repository desktop is missing", result.stderr)
        self.assertNotIn("Traceback", output)

    def test_baseline_checker_rejects_repository_drift_with_explicit_match_gate(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            hermes_home = Path(temporary) / "hermes"
            self._copy_live_sources(fixture_root, baseline, hermes_home)
            target = fixture_root / "desktop" / "film-suite" / "plugin.js"
            target.write_text(target.read_text(encoding="utf-8") + "\n// drift\n", encoding="utf-8")

            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--check-live",
                "--require-repository-match",
                "--hermes-home",
                str(hermes_home),
            )

        self.assertEqual(result.returncode, 1)
        self.assertIn("repository desktop hash mismatch", result.stderr)
        self.assertNotIn("Traceback", result.stdout + result.stderr)

    def test_baseline_checker_rejects_strictly_invalid_recorded_hash_without_traceback(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            recorded = json.loads(baseline.read_text(encoding="utf-8"))
            recorded["sources"]["desktop"]["sha256"] = "a" * 32 + "_" + "a" * 31
            baseline.write_text(json.dumps(recorded), encoding="utf-8")

            result = self._run_fixture_checker(fixture_root, baseline)

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 1)
        self.assertIn("repository desktop has no valid recorded sha256", result.stderr)
        self.assertNotIn("Traceback", output)

    def test_baseline_checker_rejects_nul_path_without_traceback(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            recorded = json.loads(baseline.read_text(encoding="utf-8"))
            recorded["sources"]["desktop"]["repository_path"] = "desktop/film-suite/\u0000plugin.js"
            baseline.write_text(json.dumps(recorded), encoding="utf-8")

            result = self._run_fixture_checker(fixture_root, baseline)

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 1)
        self.assertIn("repository desktop contains an invalid NUL path", result.stderr)
        self.assertNotIn("Traceback", output)

    def test_baseline_checker_rejects_drive_relative_path_without_traceback(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            recorded = json.loads(baseline.read_text(encoding="utf-8"))
            recorded["sources"]["desktop"]["repository_path"] = "C:fixture.js"
            baseline.write_text(json.dumps(recorded), encoding="utf-8")

            result = self._run_fixture_checker(fixture_root, baseline)

        output = result.stdout + result.stderr
        self.assertEqual(result.returncode, 1)
        self.assertIn("repository desktop is not a safe relative path: C:fixture.js", result.stderr)
        self.assertNotIn("Traceback", output)

    def test_baseline_checker_fails_clearly_on_missing_live_file(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            hermes_home = Path(temporary) / "hermes"
            self._copy_live_sources(fixture_root, baseline, hermes_home)
            recorded = json.loads(baseline.read_text(encoding="utf-8"))
            (hermes_home / recorded["sources"]["backend_api"]["live_path_relative_to_hermes_home"]).unlink()

            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--check-live",
                "--hermes-home",
                str(hermes_home),
            )

        self.assertEqual(result.returncode, 1)
        self.assertIn("live backend_api is missing", result.stderr)

    def test_baseline_checker_fails_on_live_drift_without_copying(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            fixture_root, baseline = self._copy_baseline_fixture(Path(temporary))
            hermes_home = Path(temporary) / "hermes"
            self._copy_live_sources(fixture_root, baseline, hermes_home)
            live_target = hermes_home / "desktop-plugins" / "film-suite" / "plugin.js"
            live_target.write_text(live_target.read_text(encoding="utf-8") + "\n// live drift\n", encoding="utf-8")
            before_repository = {
                path: path.read_bytes()
                for path in (
                    fixture_root / "desktop" / "film-suite" / "plugin.js",
                    fixture_root / "backend" / "film-suite" / "dashboard" / "plugin_api.py",
                )
            }
            before_live = live_target.read_bytes()

            result = self._run_fixture_checker(
                fixture_root,
                baseline,
                "--check-live",
                "--hermes-home",
                str(hermes_home),
            )

            output = result.stdout + result.stderr
            self.assertEqual(result.returncode, 1, output)
            self.assertIn("live desktop hash mismatch", result.stderr)
            self.assertEqual(
                {
                    path: path.read_bytes()
                    for path in (
                        fixture_root / "desktop" / "film-suite" / "plugin.js",
                        fixture_root / "backend" / "film-suite" / "dashboard" / "plugin_api.py",
                    )
                },
                before_repository,
            )
            self.assertEqual(live_target.read_bytes(), before_live)
            self.assertNotIn("Traceback", output)


if __name__ == "__main__":
    unittest.main(verbosity=2)
