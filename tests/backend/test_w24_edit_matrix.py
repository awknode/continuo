"""Wave 24 lane w24-edit item 2 (IMG-009, the Edit matrix): an operation a model renders badly is never offered.

Reference (a design study, INV-614): Invoke keeps a capability table per model and blocks an
unsupported mode before enqueue with a named reason. Photoshop's per-operation model picker simply does not list a
model for an operation it cannot do (PS-GE). The matrix renders (the edit render matrix) are
recorded per edit target in model_evidence.v1.json (``operations.<op> = rendered`` for every good or usable cell,
the matrix date in the note). A broken cell becomes ``available: false`` with the measured reason in
image_edit_capabilities.v1.json, for the hand (the operation's model list leaves the model out; the reason is in the
tooltip) and for Hermes (``edit_not_available`` + the reason).
Red on 306caf0a: the evidence names no matrix and leaves most cells unrecorded.
"""
from __future__ import annotations

import importlib.util
import json
from pathlib import Path

GEN = Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "dashboard" / "generation"
MATRIX = "the edit render matrix"
FAMILIES = ("qwen-image-2.1", "flux3-klein", "flux2-klein")
WIRED = ("fill", "replace", "remove", "restyle", "outpaint", "relight", "box")


def _contract():
    spec = importlib.util.spec_from_file_location("edit_contract_w24_matrix", GEN / "image_edit_contract.py")
    contract = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(contract)
    return contract


def _files():
    raw = json.loads((GEN / "model_evidence.v1.json").read_text(encoding="utf-8"))
    caps = json.loads((GEN / "image_edit_capabilities.v1.json").read_text(encoding="utf-8"))
    return raw, caps


def test_every_wired_cell_has_a_matrix_verdict():
    """Each of the 3 families x 7 operations is either offered with a rendered matrix cell or refused with a reason."""
    raw, caps = _files()
    contract = _contract()
    seen = 0
    for fam in FAMILIES:
        family = next(f for f in caps["families"] if f["family"] == fam)
        for op in WIRED:
            declared = family["operations"].get(op)
            cap = contract.operation_capability(fam, None, op)
            seen += 1
            if cap["available"] and not cap.get("warning"):
                entry = raw["edit_targets"][cap["target_id"]]
                assert MATRIX in entry.get("note", ""), (fam, op)
                assert entry["operations"].get(op) == "rendered", (fam, op)
            elif cap["available"]:  # Changed by w24-edit2 (decision 4): a measured-bad cell is offered with its matrix reason
                assert declared.get("available") is True and cap["warning"].startswith("Edit render matrix: "), (fam, op, cap)
            else:
                # a refused cell names what the matrix measured (or the owner's earlier decision for Qwen Box)
                assert (declared is not None and declared.get("available") is False) or (fam, op) == ("qwen-image-2.1", "box"), (fam, op)
                assert cap["reason"] and (cap["reason"].startswith("Edit render matrix: ") or (fam, op) == ("qwen-image-2.1", "box")), (fam, op, cap)
    assert seen == 21


def test_a_refused_cell_is_refused_for_hermes_with_the_same_reason():
    contract = _contract()
    for fam in FAMILIES:
        for op in WIRED:
            cap = contract.operation_capability(fam, None, op)
            if cap["available"] or (fam, op) == ("qwen-image-2.1", "box"):
                continue
            try:
                contract.normalize_request({"operation": op, "model": {"family": fam}, "prompt": "x"})
            except contract.EditRequestError as refused:
                assert refused.code == "edit_not_available" and cap["reason"] in refused.message, (fam, op)
            else:
                raise AssertionError(f"{fam} {op} was accepted")

def test_flux3_fill_names_the_whole_object_inside_and_outpaint_matches_tones():
    """Matrix fixes within the model's own settings (FLUX.3 Klein): Fill says the whole object fits inside the area
    (seed 7 cut the boat at the edge before; seeds 7/111 complete on both pictures after), Outpaint is colour matched
    (seed 7 left a lighter panel on the flat picture before; seamless after). Qwen and FLUX.2 texts are unchanged."""
    c = _contract()
    f3 = c.instruction({"operation": "fill", "prompt": "a small red boat", "instruction_mode": "template"}, "", "flux3-klein-sd-edit-v1")
    assert f3 == ("Fill the grey area with a small red boat, the whole of it small enough to fit inside the area, with the "
                  "surrounding scene continuing all around it. Keep everything else in the picture exactly the same.")
    qwen = c.instruction({"operation": "fill", "prompt": "a small red boat", "instruction_mode": "template"}, "", "qwen-image-2.1-edit-pe-v3")
    assert qwen == "Fill the grey area with a small red boat. Keep everything else in the picture exactly the same."
    # a FLUX.3 Fill recorded before still rebuilds (its text is a legacy one)
    assert qwen in c.legacy_instructions({"operation": "fill", "prompt": "a small red boat"}, "", "flux3-klein-sd-edit-v1")
    canvas = {"left": 0, "top": 0, "right": 300, "bottom": 0}
    f3o = c.normalize_request({"operation": "outpaint", "model": {"family": "flux3-klein"}, "options": {"canvas": canvas}})
    qo = c.normalize_request({"operation": "outpaint", "model": {"family": "qwen-image-2.1"}, "options": {"canvas": canvas}})
    assert f3o["color_match"] is True and qo["color_match"] is False
