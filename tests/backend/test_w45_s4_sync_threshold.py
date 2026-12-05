"""Lane w45-s4 item 7: the sync confidence threshold is one literal (s2 report).

``review/file_qc.py`` repeated ``2.4`` as SYNC_Z_MIN beside ``scene_core/sync_eval.py`` FOREIGN_Z_MIN; the two could
drift. file_qc now reads sync_eval's own value (without importing numpy: the literal is read from the source).
"""
from __future__ import annotations

import ast
import importlib.util
from pathlib import Path

from tests.backend.helpers import repository_root

DASH = repository_root() / "backend/film-suite/dashboard"


def _load(path: Path, name: str):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_file_qc_uses_sync_evals_threshold():
    qc = _load(DASH / "review/file_qc.py", "w45_s4_file_qc")
    sync = _load(DASH / "scene_core/sync_eval.py", "w45_s4_sync_eval")
    assert qc.SYNC_Z_MIN == sync.FOREIGN_Z_MIN


def test_file_qc_holds_no_copy_of_the_literal():
    tree = ast.parse((DASH / "review/file_qc.py").read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "SYNC_Z_MIN" for t in node.targets):
            assert not isinstance(node.value, ast.Constant), "SYNC_Z_MIN is read from sync_eval, never repeated"


def test_the_two_cannot_drift(tmp_path, monkeypatch):
    """A changed sync_eval value is file_qc's value: the reader follows the file it reads."""
    qc = _load(DASH / "review/file_qc.py", "w45_s4_file_qc_b")
    source = (DASH / "scene_core/sync_eval.py").read_text(encoding="utf-8").replace("FOREIGN_Z_MIN = 2.4", "FOREIGN_Z_MIN = 3.1", 1)
    other = tmp_path / "sync_eval.py"
    other.write_text(source, encoding="utf-8")
    assert qc._sync_threshold(other) == 3.1
