"""Lane w26-player (HER-089, accept128/56 + maintainer review): the Image bridge state carries the model the artist sees
(state.model: family, label, variant, target_id, uses_render_spec, its visible fields with their values) and the backend
accepts it, so continuo_image_state names a hand-picked P-H3-Image / Qwen-Image model and its fields instead of the
Krea render_spec alone. A malformed model block is refused like every other state key. Red on c1be1eae (model is not a
state key: the whole window would be refused)."""
from __future__ import annotations

import unittest

from tests.backend.test_image_bridge import BRIDGE_PATH, _load, snapshot

MODEL = {"family": "p_h3_image", "label": "P-H3-Image Create", "variant": "create", "target_id": "p-h3-image-lora-t2i-v1", "uses_render_spec": False,
         "fields": [{"id": "seed", "label": "Seed", "kind": "integer", "value": 0, "min": 0, "max": 9007199254740991},
                    {"id": "aspect_ratio", "label": "Format", "kind": "select", "value": "1:1 (Square)", "options": ["1:1 (Square)", "16:9 (Widescreen)"]},
                    {"id": "megapixels", "label": "Megapixels", "kind": "number", "value": 2, "min": 1, "max": 16}]}


class ImageBridgeModelStateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("artist_agent_studio_image_bridge_w26_model_test", BRIDGE_PATH)

    def test_state_with_the_visible_model_is_accepted(self) -> None:
        out = self.bridge._validate_state(snapshot(model=MODEL))
        self.assertEqual(out["model"]["label"], "P-H3-Image Create")
        self.assertEqual([f["value"] for f in out["model"]["fields"]], [0, "1:1 (Square)", 2])
        self.assertNotIn("model", self.bridge._validate_state(snapshot()))

    def test_malformed_model_is_refused(self) -> None:
        bad = [
            {**MODEL, "extra": 1},
            {**MODEL, "fields": [{"id": "seed", "label": "Seed", "kind": "integer"}]},
            {**MODEL, "fields": [{"id": "seed", "label": "Seed", "kind": "integer", "value": [1]}]},
            {**MODEL, "uses_render_spec": "no"},
            {**MODEL, "fields": [{"id": "seed", "label": "Seed", "kind": "integer", "value": 0}] * 33},
        ]
        for model in bad:
            with self.subTest(model=str(model)[:80]), self.assertRaises(self.bridge.ImageBridgeValidationError):
                self.bridge._validate_state(snapshot(model=model))
