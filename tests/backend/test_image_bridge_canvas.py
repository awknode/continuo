"""Lane canvas: the Image bridge's canvas view (set_canvas action, state.canvas)."""
from __future__ import annotations

import unittest

from tests.backend.test_image_bridge import AGENT_PATH, BRIDGE_PATH, _load, snapshot


class ImageBridgeCanvasTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("artist_agent_studio_image_bridge_canvas_test", BRIDGE_PATH)

    def test_set_canvas_payloads_are_canonical(self) -> None:
        check = self.bridge.validate_action_payload
        self.assertIn("set_canvas", self.bridge.ALLOWED_ACTIONS)
        self.assertEqual(check("set_canvas", {"zoom": "fit"}), {"zoom": "fit"})
        self.assertEqual(check("set_canvas", {"zoom": "fill"}), {"zoom": "fill"})
        self.assertEqual(check("set_canvas", {"zoom": 4, "center": [0.25, 0.3]}), {"zoom": 4.0, "center": [0.25, 0.3]})
        self.assertEqual(check("set_canvas", {"center": [0, 1]}), {"center": [0.0, 1.0]})
        self.assertEqual(check("set_canvas", {"viewer": True}), {"viewer": True})
        self.assertEqual(check("set_canvas", {"zoom": 0.05, "viewer": False}), {"zoom": 0.05, "viewer": False})

    def test_set_canvas_rejects_bad_payloads(self) -> None:
        bad = [
            {},
            {"zoom": 0.01},
            {"zoom": 33},
            {"zoom": "200%"},
            {"zoom": True},
            {"center": [0.5]},
            {"center": [0.5, 1.5]},
            {"center": "middle"},
            {"zoom": "fit", "center": [0.5, 0.5]},
            {"viewer": "yes"},
            {"pan": [1, 2]},
        ]
        for payload in bad:
            with self.subTest(payload=payload), self.assertRaises(self.bridge.ImageBridgeValidationError):
                self.bridge.validate_action_payload("set_canvas", payload)

    def test_state_canvas_is_optional_and_bounded(self) -> None:
        validate = self.bridge._validate_state
        self.assertNotIn("canvas", validate(snapshot()))
        good = {"mode": "scale", "zoom": 4, "viewer": False, "visible": [0, 0.0388, 0.5317, 0.5613]}
        self.assertEqual(validate(snapshot(canvas=good))["canvas"], good)
        for canvas in (
            {"mode": "zoom", "zoom": 1, "viewer": False, "visible": [0, 0, 1, 1]},
            {"mode": "fit", "zoom": 1, "viewer": "no", "visible": [0, 0, 1, 1]},
            {"mode": "fit", "zoom": 1, "viewer": False, "visible": [0, 0, 1]},
            {"mode": "fit", "zoom": 1, "viewer": False, "visible": [0, 0, 1, 1.5]},
            {"mode": "fit", "zoom": 99, "viewer": False, "visible": [0, 0, 1, 1]},
            {"mode": "fit", "zoom": 1, "viewer": False, "visible": [0, 0, 1, 1], "path": "C:/x"},
        ):
            with self.subTest(canvas=canvas), self.assertRaises(self.bridge.ImageBridgeValidationError):
                validate(snapshot(canvas=canvas))

    def test_agent_tool_documents_set_canvas(self) -> None:
        text = AGENT_PATH.read_text(encoding="utf-8")
        self.assertIn("set_canvas {zoom?: fit|fill|0.05..32, center?: [x, y] 0..1 of the picture, viewer?: bool", text)


if __name__ == "__main__":
    unittest.main()
