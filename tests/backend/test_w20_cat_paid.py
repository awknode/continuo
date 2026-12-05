"""w20-cat item 3 (catalog rules 9/11, BCK-204 step 3; CATALOG.md #13-15, #19): the paid providers (FLUX 3
managed / Nous Portal, GMI Cloud Wan 3.0, GPT Image via the Codex subscription) live in
``dashboard/generation/paid/`` behind one optional loader. Nothing outside ``paid/`` reaches a paid credential or a
private core module, and the backend loads and refuses truthfully when ``paid/`` is absent (the catalog build)."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

from tests.backend.helpers import hermes_agent_root

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "backend" / "film-suite"
GEN = BACKEND / "dashboard" / "generation"
PAID = GEN / "paid"
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)
PAID_FILES = ("flux3_provider.py", "_managed_gateway_vendor.py", "gmi_cloud_provider.py", "subscription_image_provider.py", "flux3_core.py")
# What only paid code may name: a paid credential, the env var a core image provider reads, private core modules.
PAID_REACH = re.compile(r"GMI_API_KEY|flux3_video_tool|managed_tool_gateway|image_generation_tool|_ensure_plugins_discovered"
                        r"|image_gen_registry|OPENAI_IMAGE_MODEL|read_nous_access_token")


def test_paid_modules_live_in_paid_folder():
    assert (PAID / "__init__.py").is_file()
    for name in PAID_FILES:
        assert (PAID / name).is_file(), name
        assert not (GEN / name).exists(), f"{name} still beside the shared generation modules"


def test_nothing_outside_paid_reaches_paid_credentials_or_private_core():
    hits = []
    for path in sorted(BACKEND.rglob("*.py")):
        rel = path.relative_to(BACKEND).as_posix()
        if rel.startswith(("tests/", "dashboard/generation/paid/")) or "__pycache__" in rel:
            continue
        for i, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if PAID_REACH.search(line):
                hits.append(f"{rel}:{i}: {line.strip()[:120]}")
    assert hits == [], "\n".join(hits)


_PROBE = r"""
import asyncio, importlib.util, json, sys
from pathlib import Path
root = Path(sys.argv[1]); sys.path.insert(0, sys.argv[2])
spec = importlib.util.spec_from_file_location("w20_cat_catalog_api", root / "dashboard" / "plugin_api.py")
api = importlib.util.module_from_spec(spec); sys.modules[spec.name] = api; spec.loader.exec_module(api)
flux = api.flux3_provider
out = {
    "gmi_provider": api.GMI_PROVIDER_ID,
    "gmi_key": api._gmi_api_key(),
    "gmi_client": api._gmi_client() is None,
    "gmi_download_ok": api._gmi_module.is_allowed_download_url("https://storage.googleapis.com/x"),
    "modes": sorted(api.MODES),
    "flux_validate": flux.validate("text_to_video", {}),
    "flux_submit": asyncio.run(flux.submit_managed()),
    "bfl": api.flux3.check_bfl_requirements(),
    "paid_present": api._PAID_PRESENT,
}
print("W20CAT " + json.dumps(out, sort_keys=True))
"""


def test_backend_loads_and_refuses_without_paid_folder(tmp_path):
    tree = tmp_path / "film-suite"
    shutil.copytree(BACKEND, tree, ignore=shutil.ignore_patterns("tests", "__pycache__"))
    shutil.rmtree(tree / "dashboard" / "generation" / "paid", ignore_errors=True)
    for name in PAID_FILES:  # the base tree keeps them beside the shared modules: remove those too
        (tree / "dashboard" / "generation" / name).unlink(missing_ok=True)
    probe = tmp_path / "probe.py"
    probe.write_text(_PROBE, encoding="utf-8")
    run = subprocess.run([sys.executable, str(probe), str(tree), str(HERMES)], capture_output=True, text=True, timeout=600,
                         env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
    line = next((l for l in run.stdout.splitlines() if l.startswith("W20CAT ")), None)
    assert line, run.stdout[-2000:] + run.stderr[-4000:]
    out = json.loads(line[7:])
    assert out == {
        "gmi_provider": "gmi-cloud", "gmi_key": None, "gmi_client": True, "gmi_download_ok": False, "modes": [],
        "flux_validate": "paid_unavailable", "bfl": False, "paid_present": False,
        "flux_submit": out["flux_submit"],
    }, out
    assert out["flux_submit"]["reason_code"] == "paid_unavailable" and out["flux_submit"]["ok"] is False, out


def test_local_install_keeps_paid_loaded(monkeypatch):
    monkeypatch.setattr(sys, "path", list(sys.path))  # the loader adds the Hermes root; hand sys.path back
    from tests.backend.helpers import load_repository_plugin_api
    api = load_repository_plugin_api()
    assert api._PAID_PRESENT is True
    assert api._gmi_module.PROVIDER_ID == "gmi-cloud" and hasattr(api._gmi_module, "GmiClient")
    assert type(api.flux3_provider).__name__ == "Flux3Provider" and api.MODES
