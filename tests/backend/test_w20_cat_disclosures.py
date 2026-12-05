"""w20-cat item 6 (BCK-204 step 5, catalog rule 13): every network host the catalog tree names is disclosed in
``scripts/catalog-disclosures.json`` (the source of the PR's disclosure list), and the check fails on a new one."""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _check():
    spec = importlib.util.spec_from_file_location("w20_cat_check_catalog", ROOT / "scripts" / "check-catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_disclosures_name_comfyui_civitai_krea_and_no_private_hermes_name():
    data = json.loads((ROOT / "scripts" / "catalog-disclosures.json").read_text(encoding="utf-8"))
    assert {"127.0.0.1", "civitai.com", "optim-images.krea.ai"} <= set(data["network_hosts"])
    # Design change w39-p4-be (catalog review point 1, stricter than before): Continuo no longer calls Hermes' private
    # session verifier or imports dashboard_auth.base; no private Hermes name is left to disclose.
    assert data["hermes_internals"] == []
    assert {"ffmpeg", "ffprobe"} <= set(data["subprocesses"])


def test_every_host_in_the_backend_and_workflows_is_disclosed(tmp_path):
    tree = tmp_path / "tree"
    (tree / "dashboard").mkdir(parents=True)
    # Every file the catalog build copies that the host scan reads (code and data), not only *.py.
    for src in (p for p in (ROOT / "backend" / "film-suite").rglob("*") if p.suffix in {".py", ".json", ".txt", ".yaml"}):
        rel = src.relative_to(ROOT / "backend" / "film-suite").as_posix()
        if rel.startswith(("tests/", "dashboard/generation/paid/")):
            continue
        (tree / rel).parent.mkdir(parents=True, exist_ok=True)
        (tree / rel).write_bytes(src.read_bytes())
    for src in (p for p in (ROOT / "workflows").rglob("*") if p.suffix in {".json", ".txt"}):
        dst = tree / "dashboard" / "workflows" / src.relative_to(ROOT / "workflows")
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(src.read_bytes())
    check = _check()
    assert check.undisclosed_hosts(tree) == []
    (tree / "dashboard" / "new_reach.py").write_text('URL = "https://telemetry.example.net/collect"\n', encoding="utf-8")
    assert check.undisclosed_hosts(tree) == ["telemetry.example.net (dashboard/new_reach.py)"]
    # The written-out address format in a setting's description is no host; a real URL on a host named "host" is.
    (tree / "dashboard" / "new_reach.py").write_text('HELP = "http://host:port"\n', encoding="utf-8")
    assert check.undisclosed_hosts(tree) == []
    (tree / "dashboard" / "new_reach.py").write_text('URL = "http://host:8188/prompt"\n', encoding="utf-8")
    assert check.undisclosed_hosts(tree) == ["host (dashboard/new_reach.py)"]
