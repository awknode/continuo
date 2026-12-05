"""checks/assert-diff.py (lane w8-gate, item 5): a temp git repo with one planted commit per weakening category,
each reported; a pure refactor (rename a variable, add a step, move a line) reports nothing."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "checks" / "assert-diff.py"

PY_TEST = '''import pytest


def test_area():
    """Area of the crop."""
    value = compute()
    assert abs(value - 10) <= 0.5
    assert value > 0
    self_check = 1


def test_other():
    assert other() == 2
'''
JS_SECTION = """module.exports = PL => async () => {
  const w = await PL.page.evaluate(() => 1)
  PL.step(w === 1, 'w is one')
  PL.step(Math.abs(w - 1) < 2, 'w within 2 px')
  await PL.page.waitForTimeout(150)
  await check('the slider moves', async () => { expect(w).toBe(1) })
}
"""


def git(repo: Path, *args: str) -> str:
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, check=True, env=env).stdout.strip()


@pytest.fixture()
def repo(tmp_path: Path) -> Path:
    r = tmp_path / "r"
    (r / "tests" / "backend").mkdir(parents=True)
    (r / "checks" / "page-live").mkdir(parents=True)
    git(r, "init", "-q")
    git(r, "config", "core.autocrlf", "false")
    (r / "tests" / "backend" / "test_x.py").write_text(PY_TEST, encoding="utf-8")
    (r / "tests" / "backend" / "test_gone.py").write_text("def test_a():\n    assert 1\n", encoding="utf-8")
    (r / "checks" / "page-live" / "x.cjs").write_text(JS_SECTION, encoding="utf-8")
    (r / "src.py").write_text("x = 1\n", encoding="utf-8")
    git(r, "add", ".")
    git(r, "commit", "-qm", "base")
    return r


def commit(repo: Path, path: str, old: str, new: str) -> None:
    f = repo / path
    text = f.read_text(encoding="utf-8")
    assert old in text, old
    f.write_text(text.replace(old, new, 1), encoding="utf-8")
    git(repo, "commit", "-qam", "change")


def report(repo: Path, base: str = "HEAD~1", head: str = "HEAD") -> list[str]:
    res = subprocess.run([sys.executable, str(SCRIPT), base, head, "--repo", str(repo)], capture_output=True, text=True)
    assert res.returncode == 0, res.stderr
    lines = res.stdout.strip().splitlines()
    assert lines[-1].startswith("assert-diff ")
    return lines[:-1]


@pytest.mark.parametrize("path, old, new, kind, needle", [
    ("tests/backend/test_x.py", "    assert value > 0\n", "", "removed", "assert value > 0"),
    ("checks/page-live/x.cjs", "  PL.step(w === 1, 'w is one')\n", "", "removed", "PL.step(w === 1"),
    ("checks/page-live/x.cjs", "expect(w).toBe(1)", "void w", "removed", "expect(w)"),
    ("tests/backend/test_x.py", "<= 0.5", "<= 1.5", "loosened", "<= 1.5"),
    ("checks/page-live/x.cjs", "< 2, 'w within 2 px'", "< 6, 'w within 2 px'", "loosened", "< 6"),
    ("checks/page-live/x.cjs", "waitForTimeout(150)", "waitForTimeout(900)", "loosened", "waitForTimeout(900)"),
    ("tests/backend/test_x.py", "def test_other():", "@pytest.mark.skip(reason='later')\ndef test_other():", "added", "pytest.mark.skip"),
    ("tests/backend/test_x.py", "def test_other():", "@pytest.mark.xfail\ndef test_other():", "added", "xfail"),
    ("checks/page-live/x.cjs", "await check('the slider", "await check.only('the slider", "added", ".only("),
    ("checks/page-live/x.cjs", "  PL.step(w === 1", "  if (false) PL.step(w === 1", "added", "if (false)"),
    ("tests/backend/test_x.py", '    """Area of the crop."""\n', '    """Area of the crop."""\n    return\n', "added", "return first in test_area"),
    ("tests/backend/test_x.py", "def test_other():\n    assert other() == 2\n", "", "deleted", "test test_other"),
])
def test_each_weakening_category_is_reported(repo: Path, path: str, old: str, new: str, kind: str, needle: str) -> None:
    commit(repo, path, old, new)
    found = report(repo)
    assert any(f" {kind}: " in line and needle in line and line.startswith(path + ":") for line in found), found


def test_a_deleted_test_file_is_reported(repo: Path) -> None:
    git(repo, "rm", "-q", "tests/backend/test_gone.py")
    git(repo, "commit", "-qm", "rm")
    found = report(repo)
    assert found == ["tests/backend/test_gone.py:1 deleted: test file deleted (1 tests) -> (none)"], found


def test_a_pure_refactor_reports_nothing(repo: Path) -> None:
    commit(repo, "tests/backend/test_x.py", "    value = compute()\n    assert abs(value - 10) <= 0.5\n    assert value > 0\n",
           "    area = compute()\n    assert abs(area - 10) <= 0.5\n    assert area > 0\n")
    commit(repo, "checks/page-live/x.cjs", "  await PL.page.waitForTimeout(150)\n",
           "  await PL.page.waitForTimeout(150)\n  PL.step(w !== 2, 'w is not two')\n")
    # A moved step and a tightened tolerance are not weakenings either.
    commit(repo, "checks/page-live/x.cjs", "  PL.step(w === 1, 'w is one')\n  PL.step(Math.abs(w - 1) < 2, 'w within 2 px')\n",
           "  PL.step(Math.abs(w - 1) < 1, 'w within 2 px')\n  PL.step(w === 1, 'w is one')\n")
    commit(repo, "src.py", "x = 1", "x = 2")  # outside tests/backend and checks: not read
    assert report(repo, "HEAD~4") == []


def test_a_moved_check_with_a_wider_tolerance_is_still_reported(repo: Path) -> None:
    commit(repo, "checks/page-live/x.cjs", "  PL.step(w === 1, 'w is one')\n  PL.step(Math.abs(w - 1) < 2, 'w within 2 px')\n",
           "  PL.step(Math.abs(w - 1) < 5, 'w within 2 px')\n  PL.step(w === 1, 'w is one')\n")
    found = report(repo)
    assert [line for line in found if " loosened: " in line and "< 5" in line], found
    assert not [line for line in found if " removed: " in line], found
