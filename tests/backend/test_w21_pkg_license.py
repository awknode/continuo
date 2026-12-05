"""w21-pkg item 3 (BCK-204): the catalog tree carries the MIT LICENSE ("Copyright (c) 2026 Arts Bro", owner
decision) and THIRD_PARTY_NOTICES.md, and plugin.yaml / BUILD-INFO.json say ``license: MIT``.

Reference: Hermes catalog-submission.md (licence of the pinned tree) and the review (codex2-submission.md finding 7:
``license: null``, no root LICENSE). The notices list is checked against what the bundle really contains.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

from tests.backend.helpers import hermes_agent_root

import pytest

ROOT = Path(__file__).resolve().parents[2]
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)


@pytest.fixture(scope="module")
def tree(tmp_path_factory):
    out = tmp_path_factory.mktemp("w21pkglic") / "catalog"
    env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    env.update({"PYTHONDONTWRITEBYTECODE": "1", "HERMES_AGENT_ROOT": str(HERMES)})
    run = subprocess.run([sys.executable, str(ROOT / "scripts" / "build-catalog.py"), "--out", str(out), "--no-private-list"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=900)
    assert run.returncode == 0, run.stdout[-2000:] + run.stderr[-4000:]
    return out


def test_tree_has_mit_license_of_continuo_labs(tree):
    text = (tree / "LICENSE").read_text(encoding="utf-8")
    assert text.startswith("MIT License\n\nCopyright (c) 2026 Arts Bro\n")
    assert text == (ROOT / "LICENSE").read_text(encoding="utf-8")
    assert re.search(r'^license: "MIT"$', (tree / "plugin.yaml").read_text(encoding="utf-8"), re.M)
    assert json.loads((tree / "BUILD-INFO.json").read_text(encoding="utf-8"))["license"] == "MIT"


def test_notices_name_every_bundled_package_and_the_ports(tree):
    notices = (tree / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
    bundle = (tree / "desktop" / "plugin.js").read_text(encoding="utf-8")
    # tools/bundle-paths.cjs names every bundled package file node_modules/<name>@<version>/<file>, wherever the
    # packages were installed; the notices list each name with that same version.
    found = set(re.findall(r"node_modules/((?:@[a-z0-9][a-z0-9.-]*/)?[a-z0-9][a-z0-9.-]*)@([0-9][0-9A-Za-z.+-]*)/", bundle))
    assert found, "esbuild module comments are the scan source"
    missing = sorted(f"{p}@{v}" for p, v in found if f"| {p} | {v} |" not in notices)
    assert not missing, missing
    for needle in ("FilmCraft", "MIT OR Apache-2.0", "Lucide", "ISC", "Nous Research", "Comfy Org", "three.js"):
        assert needle in notices, needle
    for wf in (tree / "dashboard" / "workflows").glob("*/COMFYUI-WORKFLOW-TEMPLATES-LICENSE.txt"):
        assert wf.parent.name in notices, wf.parent.name
