"""w48-os6: a quarantined test whose subtests fail does not fail the run, and is reported red, not fixed.

pytest reports a test with subtests once per failing subtest and once for the parent, all under the same node id. With
the known-failures xfail marker the failing subtest is XFAIL and the parent can be XPASS; the run must stay green (exit
code 0, as the Linux CI job saw with test_project_store's temp-pin test) and the summary must list the test as RED only.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import tests.conftest as root_conftest

CASE = '''
import unittest


class T(unittest.TestCase):
    def test_two_subtests(self):
        for n in (1, 2):
            with self.subTest(n=n):
                self.assertEqual(n, 1)
'''


def test_a_quarantined_test_with_a_red_subtest_keeps_the_run_green_and_is_reported_red(tmp_path: Path) -> None:
    tests = tmp_path / "tests"
    (tests / "backend").mkdir(parents=True)
    shutil.copy(root_conftest.TESTS / "conftest.py", tests / "conftest.py")
    (tests / "__init__.py").write_text("", encoding="utf-8")
    (tests / "backend" / "__init__.py").write_text("", encoding="utf-8")
    (tests / "backend" / "test_case.py").write_text(CASE, encoding="utf-8")
    node = "tests/backend/test_case.py::T::test_two_subtests"
    (tests / "known-failures.txt").write_text(f"{node} | the second subtest is red on purpose | fix or delete\n", encoding="utf-8")
    (tests / "tiers.txt").write_text("", encoding="utf-8")
    (tests / "platform-only.txt").write_text("", encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if k != "PYTEST_ADDOPTS"}
    run = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-rfEsxX", "tests/backend"],
                         cwd=tmp_path, env=env, capture_output=True, text=True, timeout=120)
    out = run.stdout + run.stderr
    assert run.returncode == 0, out
    assert f"RED   {node}" in out, out
    assert f"GREEN {node}" not in out, out
    assert "1 still red, 0 passed" in out, out
