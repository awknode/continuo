"""Lane w27-model (HER-013): Hermes chooses the Image model the way the hand does in the picker.

The bridge accepts set_model {family, file?, variant?, surface?: create|edit}, refuses anything else, and the
continuo_image_action description Hermes reads lists it from the one payload table. The page answers with the
picker's own code path (refusals for "Not available" models carry the row's reason; a measured-weak Edit model
answers applied.warning). Red on 353251c7 (set_model is not an action).
"""
from __future__ import annotations

import pytest

from tests.backend.test_image_bridge import BRIDGE_PATH, _load


@pytest.fixture(scope="module")
def bridge():
    return _load("w27_model_set_model_image_bridge", BRIDGE_PATH)


def test_set_model_is_offered_and_described(bridge):
    assert "set_model" in bridge.ALLOWED_ACTIONS
    text = bridge.payload_description()
    assert "set_model {family:" in text and "surface?: create|edit" in text and "file?:" in text


def test_payload_is_canonical_and_refuses_anything_else(bridge):
    v = bridge.validate_action_payload
    assert v("set_model", {"family": "qwen_image_2_1"}) == {"family": "qwen_image_2_1"}
    assert v("set_model", {"family": "krea2", "variant": "raw", "file": "krea2/krea2_turbo_int8_convrot.safetensors", "surface": "create"}) == \
        {"family": "krea2", "variant": "raw", "file": "krea2/krea2_turbo_int8_convrot.safetensors", "surface": "create"}
    assert v("set_model", {"family": "qwen-image-2.1", "surface": "edit"}) == {"family": "qwen-image-2.1", "surface": "edit"}
    for bad in ({}, {"family": ""}, {"family": "Krea 2"}, {"family": "krea2", "surface": "shoot"}, {"family": "krea2", "file": "C:/x/y.safetensors"},
                {"family": "krea2", "file": "../up.safetensors"}, {"family": "krea2", "path": "x"}, {"family": 3}, {"family": "krea2", "variant": "Raw Mode"}):
        with pytest.raises(bridge.ImageBridgeValidationError):
            v("set_model", bad)


def test_other_actions_keep_their_validation(bridge):
    assert bridge.validate_action_payload("set_seed", {"seed": 7}) == {"seed": 7}
    with pytest.raises(bridge.ImageBridgeValidationError):
        bridge.validate_action_payload("set_seed", {"seed": 7, "family": "krea2"})
