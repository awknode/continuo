"""Self-test of tests/backend/conftest.py (the leaked-process-state guard).

Each case copies the guard into a fresh directory with planted modules and runs
pytest on it in a child process: a module that leaks must fail with its own
name and the exact delta, the next module must start clean and pass.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

GUARD = Path(__file__).with_name("conftest.py")


def run_planted(modules: dict[str, str]) -> subprocess.CompletedProcess[str]:
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory) / "planted"
        root.mkdir()
        shutil.copyfile(GUARD, root / "conftest.py")
        for name, body in modules.items():
            (root / name).write_text(textwrap.dedent(body), encoding="utf-8")
        env = {k: v for k, v in os.environ.items() if not k.startswith("PYTEST_")}
        return subprocess.run(
            [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-rA", str(root)],
            cwd=directory, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120, env=env,
        )


CLEAN_AFTER = """
    import os, sys
    def test_starts_clean():
        assert not sys.path[0].endswith("foreign-root")
        assert "W7_FEST_PLANTED" not in os.environ
"""


class LeakGuardSelfTest(unittest.TestCase):
    def test_a_module_that_prepends_to_sys_path_fails_with_its_name(self) -> None:
        result = run_planted({
            "test_a_prepends.py": """
                import sys
                def test_prepends():
                    sys.path.insert(0, "C:/foreign-root")
            """,
            "test_b_after.py": CLEAN_AFTER.replace("foreign-root", "C:/foreign-root"),
        })
        out = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0, out)
        self.assertIn("planted/test_a_prepends.py leaked process state", out)
        self.assertIn("sys.path added ['C:/foreign-root']", out)
        self.assertIn("PASSED planted/test_b_after.py::test_starts_clean", out)
        self.assertNotIn("planted/test_b_after.py leaked", out)

    def test_environ_cwd_and_tests_binding_are_named_and_restored(self) -> None:
        result = run_planted({
            "test_a_env.py": """
                import os, sys, types
                def test_leaks():
                    os.environ["W7_FEST_PLANTED"] = "1"
                    os.chdir(os.path.dirname(__file__))
                    foreign = types.ModuleType("tests"); foreign.__file__ = "C:/foreign/tests/__init__.py"
                    sys.modules["tests"] = foreign
            """,
            "test_b_after.py": CLEAN_AFTER,
        })
        out = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0, out)
        self.assertIn("planted/test_a_env.py leaked process state", out)
        self.assertIn("os.environ added W7_FEST_PLANTED='1'", out)
        self.assertIn("os.getcwd()", out)
        self.assertRegex(out, r"sys\.modules\['tests'\] .+ -> C:/foreign/tests/__init__\.py")
        self.assertIn("PASSED planted/test_b_after.py::test_starts_clean", out)

    def test_a_child_process_left_running_fails_and_is_ended(self) -> None:
        result = run_planted({
            "test_a_child.py": """
                import subprocess, sys
                def test_spawns():
                    subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
            """,
            "test_b_after.py": CLEAN_AFTER,
        })
        out = result.stdout + result.stderr
        self.assertNotEqual(result.returncode, 0, out)
        self.assertIn("planted/test_a_child.py leaked process state", out)
        self.assertIn("child process left running: pid", out)
        self.assertIn("time.sleep(60)", out)
        self.assertIn("PASSED planted/test_b_after.py::test_starts_clean", out)

    def test_the_multiprocessing_resource_tracker_is_not_a_leak(self) -> None:
        result = run_planted({
            "test_a_event.py": """
                import multiprocessing
                def test_makes_a_spawn_event():
                    multiprocessing.get_context("spawn").Event()
            """,
        })
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_clean_module_passes(self) -> None:
        result = run_planted({
            "test_a_restores.py": """
                import os, subprocess, sys
                def test_restores(monkeypatch):
                    monkeypatch.setenv("W7_FEST_PLANTED", "1")
                    saved = list(sys.path)
                    sys.path.insert(0, "C:/foreign-root")
                    sys.path[:] = saved
                    subprocess.run([sys.executable, "-c", "pass"], check=True)
            """,
        })
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
