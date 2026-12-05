"""w28-fix item 2b (P2 IMG-219): P-H3-Image Create starts at the project format (16:9, the cut's default 1280x704),
never the unasked square 2912x2912. Lane w39-p2-size: at 8 MP (was about 2 MP, 1920x1088): the card's best size (2-4 MP
break faces and hands more often) and the measured memory peak is the same 29.6-29.8 GB at 4-16 MP
(p_h3_image_workflow_adapter.py:39-41), so 2 MP saved nothing; 1-16 MP stay offered. Hand path (the Image page reads the
descriptor defaults) and Hermes (continuo_image_workflow_submit without those controls) get the same size.
Reference: Lightroom / Resolve start a new render at the project's frame format; maintainer window showed
1:1 at 8 MP (2912x2912).
"""
from __future__ import annotations

import importlib.util

from tests.backend.helpers import repository_root

GEN = repository_root() / "backend/film-suite/dashboard/generation"
TARGET = "p-h3-image-lora-t2i-v1"


def _adapter():
    spec = importlib.util.spec_from_file_location("w28_fix_h3img_adapter", GEN / "p_h3_image_workflow_adapter.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.create_adapter()


def _catalog_controls():
    spec = importlib.util.spec_from_file_location("w28_fix_h3img_catalog", GEN / "model_catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    family = next(f for f in module.load_catalog()["families"] if f["id"] == "p_h3_image")
    create = next(v for v in family["variants"] if v["id"] == "create")
    return create, {c["id"]: c for c in create["workflow"]["descriptor"]["controls"]}


def test_the_default_is_16_9_at_8_mp_and_never_the_square():
    adapter = _adapter()
    manifest, _ = adapter.load_assets(TARGET)
    controls = {c["id"]: c for c in manifest["descriptor"]["controls"]}
    assert controls["aspect_ratio"]["default"] == "16:9 (Widescreen)"
    assert controls["megapixels"]["default"] == 8.0
    assert controls["megapixels"]["min"] == 1.0 and controls["megapixels"]["max"] == 16.0
    request = {"schema": "studio.image-workflow-request/1", "target_id": TARGET, "prompt": "A red boat.", "controls": {}, "references": []}
    width, height = adapter.output_size(request, [])
    assert abs(width / height - 16 / 9) < 0.02 and 7.9 <= width * height / 2 ** 20 <= 8.1, (width, height)
    assert (width, height) == (3872, 2176) != (2912, 2912)  # the card's 8 MP 16:9 row; never the unasked square
    small = adapter.output_size({**request, "controls": {"aspect_ratio": "16:9 (Widescreen)", "megapixels": 2.0}}, [])
    assert small == (1920, 1088)  # 2 MP stays offered by choice


def test_the_catalog_offers_the_same_defaults():
    create, controls = _catalog_controls()
    assert controls["aspect_ratio"]["default"] == "16:9 (Widescreen)" and controls["megapixels"]["default"] == 8.0
    assert create["resolution"]["default_megapixels"] == 8.0
    reason = create["workflow"]["descriptor"]["reason"]
    assert "starts at 16:9 at 8 MP" in reason and "2 MP" not in reason, reason
