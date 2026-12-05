"""checks/wait-ratchet.cjs (lane w8-gate, item 4) on a temp copy of checks/: a file may go down, never up; a new
file starts at 0; --update lowers the ledger and refuses to raise any entry; comments do not count."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from tests.backend.helpers import node_executable

REPO = Path(__file__).resolve().parents[2]
NODE = node_executable()  # w41-host item 2: NODE_EXE, PATH, else the newest Hermes-managed Node (tests/backend/helpers.py)


def setup(tmp: Path) -> Path:
    root = tmp / "repo"
    (root / "checks" / "page-live").mkdir(parents=True)
    shutil.copytree(REPO / "checks" / "lib", root / "checks" / "lib")
    shutil.copyfile(REPO / "checks" / "wait-ratchet.cjs", root / "checks" / "wait-ratchet.cjs")
    # w41-host item 3: checks/lib/mount.cjs finds its Node packages through the one lookup in tools/.
    (root / "tools").mkdir()
    shutil.copyfile(REPO / "tools" / "node-packages.cjs", root / "tools" / "node-packages.cjs")
    (root / "checks" / "page-live" / "x.cjs").write_text("async f => { await p.waitForTimeout(1); await p.waitForTimeout(2) }\n", encoding="utf-8")
    (root / "checks" / "wait-ratchet.json").write_text(json.dumps({"note": "t", "total": 4, "files": {"checks/page-live/x.cjs": 2, "checks/lib/mount.cjs": 2}}), encoding="utf-8")
    return root


def run(root: Path, *args: str) -> subprocess.CompletedProcess:
    env = {k: v for k, v in os.environ.items() if k != "NODE_OPTIONS"}
    return subprocess.run([NODE, "checks/wait-ratchet.cjs", *args], cwd=root, env=env, capture_output=True, text=True, timeout=60)


def ledger(root: Path) -> dict:
    files = json.loads((root / "checks" / "wait-ratchet.json").read_text(encoding="utf-8"))["files"]
    files.pop("checks/lib/mount.cjs", None)
    return files


def test_equal_passes_plus_one_fails_and_update_does_not_raise(tmp_path: Path) -> None:
    root = setup(tmp_path)
    assert run(root).returncode == 0
    x = root / "checks" / "page-live" / "x.cjs"
    x.write_text(x.read_text(encoding="utf-8") + "await p.waitForTimeout(3)\n", encoding="utf-8")
    res = run(root)
    assert res.returncode == 1 and "checks/page-live/x.cjs: 2 -> 3" in res.stderr, res.stderr
    res = run(root, "--update")
    assert res.returncode == 1, res.stdout + res.stderr
    assert ledger(root) == {"checks/page-live/x.cjs": 2}


def test_minus_one_passes_and_update_lowers(tmp_path: Path) -> None:
    root = setup(tmp_path)
    (root / "checks" / "page-live" / "x.cjs").write_text("async f => { await p.waitForTimeout(1) } // p.waitForTimeout(9)\n", encoding="utf-8")
    assert run(root).returncode == 0
    assert run(root, "--update").returncode == 0
    assert ledger(root) == {"checks/page-live/x.cjs": 1}


def test_a_new_file_with_one_wait_fails_and_update_does_not_admit_it(tmp_path: Path) -> None:
    root = setup(tmp_path)
    (root / "checks" / "new.cjs").write_text("page.waitForTimeout(10)\n/* page.waitForTimeout(5) */\n", encoding="utf-8")
    res = run(root)
    assert res.returncode == 1 and "checks/new.cjs: 0 -> 1" in res.stderr, res.stderr
    assert run(root, "--update").returncode == 1
    assert "checks/new.cjs" not in ledger(root)


def test_the_real_tree_matches_its_ledger(tmp_path: Path) -> None:
    res = subprocess.run([NODE, "checks/wait-ratchet.cjs"], cwd=REPO, capture_output=True, text=True, timeout=60,
                         env={k: v for k, v in os.environ.items() if k != "NODE_OPTIONS"})
    assert res.returncode == 0, res.stdout + res.stderr
    assert "PASS=8 FAIL=0" in res.stdout
