"""Lane w24-rest BCK-028: a licence list per model file and node package, checked against the original sources.

docs/LICENSES-CHECK.md has one row per file in workflows/model-sources.json (with a link) and one per node package;
every model record names a licence (no "the card names none" left: each was traced to its original); the
latent-upscaler note names the true state of the artist's checkout (no uncommitted source change); ResolutionSelector
is a ComfyUI core node (VID-152), never a missing package. Red on 306caf0a (no document, three records without a
licence, the stale "uncommitted changes" note).
"""
from __future__ import annotations

import json
import re

from tests.backend.helpers import repository_root

ROOT = repository_root()
DOC = ROOT / "docs" / "LICENSES-CHECK.md"


def _sources():
    return json.loads((ROOT / "workflows" / "model-sources.json").read_text(encoding="utf-8-sig"))


def test_every_model_file_has_a_row_with_a_link_and_its_licence():
    text = DOC.read_text(encoding="utf-8")
    models = _sources()["models"]
    for key, record in models.items():
        row = next((ln for ln in text.splitlines() if ln.startswith(f"| `{key}` |")), None)
        assert row, f"no row for {key}"
        assert "https://huggingface.co/" in row, row
        assert (record.get("license") or "") in row, row


def test_every_model_record_names_a_licence():
    missing = [k for k, v in _sources()["models"].items() if not v.get("license")]
    assert missing == [], missing


def test_every_node_package_has_a_row():
    text = DOC.read_text(encoding="utf-8")
    for wid, wf in _sources()["workflows"].items():
        for pkg in wf.get("node_packages", []):
            if pkg.get("repo"):
                assert pkg["repo"] in text, (wid, pkg["repo"])
            else:
                assert f"`{pkg['core_node']}` (no package)" in text and "core node" in pkg["reason"]


def test_the_latent_upscaler_note_names_the_checkout_truthfully():
    notes = [p.get("note", "") for wf in _sources()["workflows"].values() for p in wf.get("node_packages", [])
             if "latent_Upscaler" in (p.get("repo") or "")]
    assert notes and all("uncommitted changes" not in n and "no source change" in n for n in notes), notes
    upscaler = _sources()["models"]["latent_upscale_models/minimax_h3_latent_upscaler_3d_fp16.safetensors"]
    assert upscaler["license"] == "apache-2.0" and any(m.startswith("LBH-123-AI/Minimax_h3_latent_Upscaler@") for m in upscaler["mirrors"])


def test_the_verdict_is_stated():
    text = DOC.read_text(encoding="utf-8")
    assert re.search(r"No licence blocks Continuo's own use", text)
