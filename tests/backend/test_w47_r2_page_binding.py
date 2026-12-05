"""Lane w47-r2 item 2 (cold review w47 rounds 4-5, H2 page binding): the page sends a Hermes id only for its action.

Runs checks/r2-page-binding.cjs: the real Image page modules (Generate, Edit, Vary; only the REST door, React and
the SDK are stand-ins) in a node vm. The artist's own Generate / Edit / Vary never send an operation id the Hermes tool
allocated, also while a Hermes action is pending, after a reload with a pending action and on the retry after a failed
submit; no Hermes id is sent twice.
"""
from __future__ import annotations

import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_the_artist_never_sends_a_hermes_operation_id():
    result = subprocess.run(["node", str(ROOT / "checks" / "r2-page-binding.cjs")], cwd=ROOT, capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=180, env=os.environ.copy())
    assert result.returncode == 0, result.stdout + result.stderr
    assert "6 passed, 0 failed" in result.stdout, result.stdout
