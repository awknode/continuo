"""w45-s28 (cold review cr27 High): a Windows junction or any other reparse point inside, or as, the plugin tree is never
walked and never part of a proof identity. Python reports a junction's lstat mode as a plain directory and os.walk enters
it despite followlinks=False, so the tree check reads the reparse attribute itself and answers unknown."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import release_run  # noqa: E402

UNKNOWN = {"dirty": None, "tree_hash": None}
pytestmark = pytest.mark.skipif(os.name != "nt", reason="NTFS junctions exist only on Windows")


def _junction(link: Path, target: Path) -> None:
    made = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)], capture_output=True, text=True)
    assert made.returncode == 0, made.stderr


def _tree_with_outside(tmp_path: Path) -> tuple[Path, Path]:
    tree = tmp_path / "tree"
    (tree / "dashboard").mkdir(parents=True)
    (tree / "dashboard" / "plugin_api.py").write_text("x = 1\n", encoding="utf-8")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "code.py").write_text("one\n", encoding="utf-8")
    return tree, outside


def test_a_junction_inside_the_tree_makes_the_identity_unknown(tmp_path):
    tree, outside = _tree_with_outside(tmp_path)
    _junction(tree / "linked", outside)
    assert release_run._tree_state(tree) == UNKNOWN


def test_a_junction_as_the_tree_itself_makes_the_identity_unknown(tmp_path):
    tree, _outside = _tree_with_outside(tmp_path)
    root = tmp_path / "root-link"
    _junction(root, tree)
    assert release_run._tree_state(root) == UNKNOWN


def test_a_junction_cycle_is_unknown_without_walking_it(tmp_path):
    tree, _outside = _tree_with_outside(tmp_path)
    _junction(tree / "dashboard" / "loop", tree)
    seen: list[str] = []
    real = os.scandir

    def counting(path):
        seen.append(str(path))
        return real(path)

    os.scandir = counting
    try:
        assert release_run._tree_state(tree) == UNKNOWN
    finally:
        os.scandir = real
    assert not any("loop" in p for p in seen)


def test_a_plain_tree_still_has_a_stable_identity(tmp_path):
    tree, _outside = _tree_with_outside(tmp_path)
    first = release_run._tree_state(tree)
    assert first["tree_hash"] and first == release_run._tree_state(tree)
    (tree / "dashboard" / "plugin_api.py").write_text("x = 2\n", encoding="utf-8")
    assert release_run._tree_state(tree)["tree_hash"] != first["tree_hash"]


def test_the_cli_keeps_a_junction_on_the_given_path(tmp_path):
    # cr28 High: run() used Path(args.tree).resolve(), which replaced the junction by its target before the check.
    tree, _outside = _tree_with_outside(tmp_path)
    root = tmp_path / "root-link"
    _junction(root, tree)
    source = (Path(release_run.__file__)).read_text(encoding="utf-8")
    assert "Path(args.tree).resolve()" not in source
    assert release_run._tree_state(Path(os.path.abspath(str(root)))) == UNKNOWN
    assert release_run._tree_state(root / "dashboard" / "..") == UNKNOWN


def test_a_junction_in_a_clean_git_tree_makes_the_identity_unknown(tmp_path):
    # cr28 High: a clean git tree answered dirty False without looking at its entries.
    tree = tmp_path / "tree"
    sub = tree / "sub"
    sub.mkdir(parents=True)
    (sub / "code.py").write_text("one\n", encoding="utf-8")

    def git(*args):
        return subprocess.run(["git", "-C", str(tree), *args], capture_output=True, check=True)

    git("init", "-q")
    git("add", ".")
    git("-c", "user.name=T", "-c", "user.email=t@example.invalid", "commit", "-qm", "init")
    assert release_run._tree_state(tree) == {"dirty": False, "tree_hash": None}
    outside = tmp_path / "outside"
    sub.rename(outside)
    _junction(sub, outside)
    assert git("status", "--porcelain", "--untracked-files=all").stdout == b""
    assert release_run._tree_state(tree) == UNKNOWN


def test_this_repository_still_has_a_known_identity():
    here = Path(release_run.__file__).resolve().parents[1]
    state = release_run._tree_state(here)
    assert state["dirty"] is not None, state
