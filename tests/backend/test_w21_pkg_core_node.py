"""w21-pkg item 6 (VID-152): ResolutionSelector, which minimax-h3-t2v needs, is recorded as a ComfyUI CORE node with a
minimum core version, not as a custom node without a package (a setup dead end: "hunt an unknown custom node").

Reference: the review (codex2-submission.md finding 6) and ComfyUI itself: comfy_extras/nodes_resolution.py defines
node_id "ResolutionSelector" (added v0.16.0, #12199); the input "multiple" the manifest sets arrived in v0.25.0
(#14309, a1c434eb6). /models/missing answers the record as is (node_packages), so the judge reads the version.
"""
from __future__ import annotations

import json
import re

from tests.backend.helpers import repository_root

ROOT = repository_root()


def _packages(workflow: str) -> list[dict]:
    sources = json.loads((ROOT / "workflows" / "model-sources.json").read_text(encoding="utf-8-sig"))
    return sources["workflows"][workflow]["node_packages"]


def test_resolution_selector_is_a_core_node_with_a_minimum_version():
    [record] = [p for p in _packages("minimax-h3-t2v") if p.get("core_node") == "ResolutionSelector"]
    assert record["repo"] is None and record["commit"] is None
    assert re.fullmatch(r"\d+\.\d+\.\d+", record["comfyui_min"]) and tuple(map(int, record["comfyui_min"].split("."))) >= (0, 25, 0)
    assert "comfy_extras/nodes_resolution.py" in record["core_source"]
    assert "core node" in record["reason"] and "no installed package" not in record["reason"]


def test_the_manifest_really_uses_the_core_inputs_of_that_version():
    manifest = json.loads((ROOT / "workflows" / "minimax-h3-t2v" / "manifest.json").read_text(encoding="utf-8"))
    assert "ResolutionSelector" in manifest["required_classes"]
    text = json.dumps(manifest)
    assert '"ResolutionSelector": {"aspect_ratio"' in text and '"multiple"' in text


def test_no_node_package_record_claims_an_unknown_package_any_more():
    sources = json.loads((ROOT / "workflows" / "model-sources.json").read_text(encoding="utf-8-sig"))
    for wid, wf in sources["workflows"].items():
        for p in wf.get("node_packages", []):
            assert "no installed package" not in (p.get("reason") or ""), (wid, p)
