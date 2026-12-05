"""w39-p2-open: nothing is withheld from the artist without a technical reason.

Maintainer review. An option is offered whenever it is wired; that no render is on record is a tooltip fact.
Only a real impossibility (missing files, a render that failed for real, a subscription model with nothing local to
load a LoRA into, a mask that cannot carry a thing) refuses, and then the reason says exactly that.
"""
from __future__ import annotations

import copy
import importlib.util
import json
import re

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
# Lines that match the pattern but withhold no choice: the ledger's own integrity code (a tampered job history, not an
# option) and the H3 option's data-proof attribute, which sits on a line whose `disabled` is the engine's `off` only.
NOT_A_CHOICE = ('ContractError("quarantine-history-unproven")', "disabled: off, 'data-proof': untested ? 'untested' : 'rendered',")
PROOF_WORDS = re.compile(r"(?i)\b(not proven|unproven|untested|never rendered|not a supported setup)\b")


def _load(name: str, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_no_code_path_refuses_or_disables_with_a_proof_reason():
    """Structural: no backend/renderer line sets available False / unavailable / refuses with a reason of proof."""
    roots = [ROOT / "backend/film-suite", ROOT / "desktop/film-suite/src"]
    bad = []
    for root in roots:
        for path in list(root.rglob("*.py")) + list(root.rglob("*.js")) + list(root.rglob("*.json")):
            if "tests" in path.parts or "node_modules" in path.parts:
                continue
            for number, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                blocks = re.search(r"available\s*[=:]\s*False|\"available\":\s*false|availability[^\n]{0,12}\"unavailable\"|raise \w*Error\(|disabled:", line)
                if blocks and PROOF_WORDS.search(line) and not any(a in line for a in NOT_A_CHOICE):
                    bad.append(f"{path.relative_to(ROOT)}:{number}: {line.strip()[:160]}")
    assert bad == []


def test_capabilities_json_holds_no_proof_refusal():
    caps = json.loads((GEN / "image_edit_capabilities.v1.json").read_text(encoding="utf-8"))
    for family in caps["families"]:
        for op, declared in (family.get("operations") or {}).items():
            if isinstance(declared, dict) and not declared.get("available"):
                assert not PROOF_WORDS.search(declared.get("reason", "")), (family["family"], op)
            if isinstance(declared, dict):
                assert "until the carry is measured" not in declared.get("note", "")


def test_catalog_offers_an_unrendered_wired_model_and_refuses_only_for_a_technical_reason():
    mc = _load("w39_open_mc", GEN / "model_catalog.py")
    catalog = mc.load_catalog()
    found = {}
    for family in catalog["families"]:
        for variant in family["variants"]:
            for spec in variant["files"].values():
                found.setdefault(spec["folder"], {"names": []})["names"].extend(spec["names"])
    evidence = copy.deepcopy(mc.load_evidence())
    evidence["variants"].pop("moss_image/sft")
    evidence["variants"]["anima/create"] = {"state": "failed", "date": "2026-10-21", "error": "out of memory"}
    public = mc.public_catalog(catalog, found, None, "t", evidence)
    rows = {(f["id"], v["id"]): v for f in public["families"] for v in f["variants"]}
    moss = rows[("moss_image", "sft")]
    assert moss["workflow"]["availability"] == "runnable" and moss["suite_targets"] == ["moss-image-sft-create-v1"]
    assert moss["workflow"]["reason"] == "No render through the Suite on record"
    anima = rows[("anima", "create")]  # a render that failed for real still refuses, with the measured reason
    assert anima["workflow"]["availability"] == "unavailable" and anima["workflow"]["reason"] == "Fails in the image engine: out of memory"
    for (fid, vid), variant in rows.items():
        reason = (variant.get("evidence") or {}).get("reason") or ""
        if (variant.get("evidence") or {}).get("availability") == "unavailable":
            assert not PROOF_WORDS.search(reason), (fid, vid, reason)


def test_edit_admission_accepts_an_operation_without_a_render_record():
    contract = _load("w39_open_contract", GEN / "image_edit_contract.py")
    value = json.loads(contract._CAPABILITIES_FILE.read_bytes())
    contract._apply_evidence(value, {})
    contract._capabilities_cache["value"] = value
    cap = contract.operation_capability("flux2-klein", None, "remove")
    assert cap["available"] is True and cap["unrendered"] == "No render through the Suite on record"
    intent = contract.normalize_request({"operation": "remove", "model": {"family": "flux2-klein"}})
    assert intent["target_id"] == cap["target_id"]
    assert any(w.startswith("model_note: ") and "No render" in w for w in intent["warnings"])


def test_box_move_is_admitted_on_the_native_box_model_and_refused_only_through_a_mask():
    contract = _load("w39_open_contract_move", GEN / "image_edit_contract.py")
    contract._capabilities_cache.clear()
    tower = {"id": "tower", "intent": "move", "desc": "a lighthouse tower", "bbox": [100, 90, 165, 462], "target_bbox": [300, 90, 165, 462]}
    intent = contract.normalize_request({"operation": "box", "boxes": [tower], "model": {"family": "flux3-klein"}})
    assert intent["box_mode"] == "native" and intent["boxes"][0]["intent"] == "move"
    with pytest.raises(contract.EditRequestError) as refused:  # technical: a mask cannot carry a thing to a new place
        contract.normalize_request({"operation": "box", "boxes": [tower], "model": {"family": "flux2-klein"}})
    assert refused.value.code == "box_move_unavailable" and not PROOF_WORDS.search(str(refused.value))


def test_h3_untested_options_are_offered_and_the_default_is_the_pinned_recipe():
    h3 = _load("w39_open_h3", GEN / "h3_controls.py")
    desc = h3.descriptor({})
    recipe = next(c for c in desc["controls"] if c["id"] == "recipe")
    assert recipe["default"] == h3.DEFAULTS["recipe"]  # a quality choice, unchanged
    assert all(o["state"] == "available" for o in recipe["options"])
    assert any(o["evidence"]["state"] == "untested" for o in recipe["options"])


def test_agent_text_never_tells_hermes_to_avoid_an_unrendered_option():
    texts = (ROOT / "backend/film-suite/__init__.py").read_text(encoding="utf-8") + (ROOT / "backend/film-suite/agent_tools.py").read_text(encoding="utf-8")
    assert "runnable only when rendered for real" not in texts
    assert "runnable = rendered for real" not in texts
    assert "not proven by a real render" not in texts
