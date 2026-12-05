"""w21-pkg item 7 (BCK-210): check-catalog fails when dependency preparation failed, even when Hermes says ok:true.

Reference: Hermes hermes_cli/plugins_cmd_catalog.py cmd_validate: with --install-deps it calls pm.sync_venv and on ANY
exception prints "dependency preparation failed: ..." to stderr and validates with the running interpreter, so the
JSON can say ok:true on a machine where nothing was installed (the review's run with lazy installs off). The
fixtures are those real outputs (tests/backend/fixtures/pkg_deps).
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FX = Path(__file__).with_name("fixtures") / "pkg_deps"


def _check():
    spec = importlib.util.spec_from_file_location("w21_pkg_check_catalog", ROOT / "scripts" / "check-catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _read(name: str) -> str:
    return (FX / name).read_text(encoding="utf-8")


def test_ok_true_with_a_failed_preparation_is_a_failure():
    out = _check().dependency_preparation(_read("ok-true-lazy-off.json"), _read("ok-true-lazy-off.stderr"), None)
    assert json.loads(_read("ok-true-lazy-off.json"))["ok"] is True  # what Hermes answered
    assert out["validate_ok"] is True and out["ok"] is False, out
    assert out["stderr_failures"] == ["dependency preparation failed"], out


def test_the_f_drive_run_fails_on_receipt_stderr_and_report():
    receipt = json.loads(_read("f-drive-receipt.json"))
    out = _check().dependency_preparation(_read("f-drive.json"), _read("f-drive.stderr"), receipt)
    assert out["ok"] is False and out["validate_ok"] is False and out["receipt_outcome"] == "failed", out
    assert "uv sync exited" in out["stderr_failures"] and "dependency preparation failed" in out["stderr_failures"], out


def test_a_clean_preparation_passes_and_a_failed_receipt_alone_fails():
    check = _check()
    clean = check.dependency_preparation('{"ok": true, "checks": []}', "Preparing the isolated Hermes runtime…\n  ✓ Installing Python dependencies\n", {"outcome": "succeeded"})
    assert clean["ok"] is True, clean
    receipt_only = check.dependency_preparation('{"ok": true, "checks": []}', "", {"outcome": "failed"})
    assert receipt_only["ok"] is False, receipt_only
    garbage = check.dependency_preparation("not json", "", None)
    assert garbage["ok"] is False, garbage


def test_check_catalog_has_the_install_deps_mode():
    text = (ROOT / "scripts" / "check-catalog.py").read_text(encoding="utf-8")
    assert '"--install-deps"' in text and '"plugins", "validate"' in text and "result[\"install_deps\"][\"ok\"]" in text
