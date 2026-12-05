"""Wave 23 lane w23-img: the Image bridge takes the selection parity ops (IMG-007), the wand tool; Replace's
Room for reflection / size hint are gone (Changed by w24-edit). Red on e7756461 (unknown op / tool / key)."""
from __future__ import annotations

import unittest

from tests.backend.test_image_bridge import BRIDGE_PATH, _load


class W23BridgeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("film_suite_image_bridge_w23", BRIDGE_PATH)

    def act(self, action, payload):
        return self.bridge.validate_action_payload(action, payload)

    def test_selection_ops_and_the_wand(self) -> None:
        self.assertEqual(self.act("set_edit_tool", {"tool": "wand"}), {"tool": "wand"})
        self.assertEqual(self.act("set_edit_selection", {"op": "reselect"}), {"op": "reselect"})
        self.assertEqual(self.act("set_edit_selection", {"op": "quick_mask", "on": True}), {"op": "quick_mask", "on": True})
        self.assertEqual(self.act("set_edit_selection", {"op": "transform", "scale": 200, "rotate": 15, "dx": 4}),
                         {"op": "transform", "scale": 200.0, "rotate": 15.0, "dx": 4})
        self.assertEqual(self.act("set_edit_selection", {"op": "save", "name": "harbour"}), {"op": "save", "name": "harbour"})
        self.assertEqual(self.act("set_edit_selection", {"op": "load", "name": "harbour", "mode": "add"}),
                         {"op": "load", "name": "harbour", "mode": "add"})
        for bad in ({"op": "load"}, {"op": "load", "name": "x", "mode": "xor"}, {"op": "save", "scale": 2},
                    {"op": "transform", "scale": 0}, {"op": "invert", "on": True}, {"op": "quick_mask", "on": "yes"}):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.ImageBridgeValidationError):
                self.act("set_edit_selection", bad)

    def test_replace_reflection_room(self) -> None:
        # Changed by w24-edit (maintainer review): Replace edits exactly the selection; reflection is refused everywhere
        for bad in ({"operation": "replace", "prompt": "a boat", "reflection": "off"}, {"operation": "fill", "prompt": "x", "reflection": "on"},
                    {"operation": "replace", "prompt": "x", "reflection": "maybe"}):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.ImageBridgeValidationError):
                self.act("generate_edit", bad)

if __name__ == "__main__":
    unittest.main()
