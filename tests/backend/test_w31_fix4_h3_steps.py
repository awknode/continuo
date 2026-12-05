"""w31-fix4 item 2 (P2 IMG-216): P-H3-Image Create has a Steps control.

Edit is NOT changed here: workflows/p-h3-image-lora-edit-v1/manifest.json is also the pinned Image Edit graph
(image_edit_contract PH3_TARGET_ID 9077fa79..), and stored edit jobs rebuild against that pin byte for byte without a pin
history; changing the file would break them (owner question in the w31-fix4 report).

Reference: PrunaAI/P-H3-Image card ("8 steps", "The 8 steps run over the checkpoint's own sampling grid. Pass `sigmas` to
use another one.") and P-H3-Image-Comfy's workflows (ManualSigmas with the 8-step grid, Basic Guider, euler). The graph has
no steps input: Steps N writes N + 1 sigmas resampled along the card's grid into ManualSigmas (8 = the card's string).
Offline: never contacts ComfyUI.
"""
import importlib.util

import pytest

from tests.backend.helpers import repository_root

GEN = repository_root() / "backend/film-suite/dashboard/generation"
CARD = "1.0, 0.984753, 0.967905, 0.951688, 0.925372, 0.881923, 0.810083, 0.528718, 0.0"
REF = "filmsuite-ref-" + "a" * 32 + ".png [temp]"


@pytest.fixture(scope="module")
def adapter():
    spec = importlib.util.spec_from_file_location("w31_fix4_h3", GEN / "p_h3_image_workflow_adapter.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.create_adapter()


def _req(target, **controls):
    refs = [{"image": REF, "role": "target"}] if target.endswith("edit-v1") else []
    return {"schema": "studio.image-workflow-request/1", "target_id": target, "prompt": "A red boat.", "controls": controls, "references": refs}


def _sigmas(graph):
    return next(n for n in graph.values() if n["class_type"] == "ManualSigmas")["inputs"]["sigmas"]


@pytest.mark.parametrize("target", ["p-h3-image-lora-t2i-v1", "p-h3-image-lora-edit-v1"])  # edit: w32-fix5 IMG-216b
def test_steps_is_a_control_and_reaches_the_sampler(adapter, target):
    manifest, _ = adapter.load_assets(target)
    steps = next(c for c in manifest["descriptor"]["controls"] if c["id"] == "steps")
    assert (steps["kind"], steps["default"], steps["min"], steps["max"], steps["label"]) == ("integer", 8, 4, 16, "Steps")
    assert _sigmas(adapter.compile(_req(target))) == CARD  # default = today's graph, byte for byte
    for n in (4, 12, 16):
        values = [float(v) for v in _sigmas(adapter.compile(_req(target, steps=n))).split(", ")]
        assert len(values) == n + 1 and values[0] == 1.0 and values[-1] == 0.0
        assert all(a > b for a, b in zip(values, values[1:]))
    card = [float(v) for v in CARD.split(", ")]
    assert [float(v) for v in _sigmas(adapter.compile(_req(target, steps=16))).split(", ")][::2] == card


@pytest.mark.parametrize("bad", [3, 17, 8.0, "8"])
def test_steps_out_of_range_is_refused(adapter, bad):
    with pytest.raises(Exception):
        adapter.compile(_req("p-h3-image-lora-t2i-v1", steps=bad))


def test_the_edit_folder_keeps_its_image_edit_pin():
    # Changed by w32-fix5 IMG-216b (the owner's decision: the edit contract got a pin history, then Edit got Steps): the
    # edit folder's manifest IS the Image Edit pin (the file hash = image_edit_contract PH3 capability pin), and the pin
    # 9077fa79 that stored edit jobs carry stays accepted in workflow_pin_history.v1.json for both edit target ids.
    import hashlib
    import json
    raw = (repository_root() / "workflows/p-h3-image-lora-edit-v1/manifest.json").read_bytes()
    src = (GEN / "image_edit_contract.py").read_text(encoding="utf-8")
    assert '"capability_manifest_sha256": "' + hashlib.sha256(raw).hexdigest() + '"' in src
    old = {"manifest_sha256": "9077fa79fa7f03e7fbd565e3e38b136ed84da849fd53545f5289479d52e28c90",
           "api_sha256": "6753056a8d63ac6b249e1001a883ab462b2c8f8aa842d62d1ecc93fc730446d8"}
    earlier = json.loads((GEN / "workflow_pin_history.v1.json").read_text(encoding="utf-8"))["earlier"]
    assert old in earlier["p-h3-image-lora-edit-v1"] and old in earlier["p-h3-image-lora-crop-edit-v1"]
