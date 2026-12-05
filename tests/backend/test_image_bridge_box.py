"""Lane w3-image: the Image bridge's Box actions (set_edit_boxes, find_edit_boxes, run_edit_boxes) and state.edit.boxes."""
from __future__ import annotations

import unittest

from tests.backend.test_image_bridge import BRIDGE_PATH, _load, snapshot

SEL = {"has": False, "bounds": None, "area_px": 0, "feathered": False, "tool": "box"}
BOXES = {"on": True, "boxes": [{"n": 1, "id": "tower", "intent": "remove", "desc": "lighthouse tower", "bbox": [609, 114, 155, 433]},
                                {"n": 2, "id": "cottage", "intent": "keep", "desc": "keeper's cottage", "bbox": [663, 349, 233, 184]}],
         "selected": "tower", "intent": "remove", "intents": ["add", "change", "keep", "remove"], "prompt": "Remove <tower>; <cottage> stays.",
         "model": "flux3-klein", "models": [{"id": "flux3-klein", "label": "FLUX.3 Klein", "native": True, "move": False}],
         "variants": 2, "seed": 7, "color_match": True, "run_why": None}


class ImageBridgeBoxTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("artist_agent_studio_image_bridge_box_test", BRIDGE_PATH)

    def test_box_actions_are_allowed_and_canonical(self) -> None:
        check = self.bridge.validate_action_payload
        for action in ("set_edit_boxes", "find_edit_boxes", "run_edit_boxes"):
            self.assertIn(action, self.bridge.ALLOWED_ACTIONS)
        self.assertIn("box", self.bridge.SELECTION_TOOLS)
        self.assertEqual(check("set_edit_tool", {"tool": "box"}), {"tool": "box"})
        payload = {"boxes": [{"id": "tower", "intent": "remove", "desc": "tower", "bbox": [10, 20, 30, 40]},
                             {"intent": "move", "bbox": [0, 0, 8, 8], "target_bbox": [50, 0, 8, 8]}],
                   "prompt": "Remove <tower>.", "model": "flux3-klein", "color_match": False, "variants": 2, "seed": 3}
        self.assertEqual(check("set_edit_boxes", payload), payload)
        self.assertEqual(check("find_edit_boxes", {"query": "lighthouse"}), {"query": "lighthouse"})
        self.assertEqual(check("run_edit_boxes", {}), {})
        self.assertEqual(check("run_edit_boxes", {"variants": 4, "seed": 0}), {"variants": 4, "seed": 0})
        self.assertIn("find_edit_boxes", self.bridge.SLOW_ACTIONS)

    def test_box_actions_reject_bad_payloads(self) -> None:
        bad = [
            ("set_edit_boxes", {}),
            ("set_edit_boxes", {"boxes": [{"intent": "paint", "bbox": [0, 0, 4, 4]}]}),
            ("set_edit_boxes", {"boxes": [{"intent": "remove", "bbox": [0, 0, 1, 4]}]}),
            ("set_edit_boxes", {"boxes": [{"intent": "remove", "bbox": [-1, 0, 4, 4]}]}),
            ("set_edit_boxes", {"boxes": [{"intent": "remove", "bbox": [0, 0, 4]}]}),
            ("set_edit_boxes", {"boxes": [{"intent": "keep", "bbox": [0, 0, 4, 4], "target_bbox": [0, 0, 4, 4]}]}),
            ("set_edit_boxes", {"boxes": [{"id": "1x", "intent": "keep", "bbox": [0, 0, 4, 4]}]}),
            ("set_edit_boxes", {"boxes": [{"intent": "keep", "bbox": [0, 0, 4, 4], "path": "C:/x"}]}),
            ("set_edit_boxes", {"boxes": [{"intent": "keep", "bbox": [0, 0, 4, 4]}] * 17}),
            ("set_edit_boxes", {"model": "ideogram4"}),
            ("set_edit_boxes", {"variants": 5}),
            ("find_edit_boxes", {"query": "  "}),
            ("find_edit_boxes", {}),
            ("run_edit_boxes", {"variants": 0}),
            ("run_edit_boxes", {"mask": 1}),
        ]
        for action, payload in bad:
            with self.subTest(action=action, payload=str(payload)[:80]), self.assertRaises(self.bridge.ImageBridgeValidationError):
                self.bridge.validate_action_payload(action, payload)

    def test_state_edit_boxes_is_optional_and_strict(self) -> None:
        validate = self.bridge._validate_state
        self.assertNotIn("boxes", validate(snapshot(edit={"selection": SEL}))["edit"])
        self.assertEqual(validate(snapshot(edit={"selection": SEL, "boxes": BOXES}))["edit"]["boxes"], BOXES)
        found = {**BOXES, "find": {"state": "done", "query": "tower"}, "run_why": "Box 1: no description"}
        self.assertEqual(validate(snapshot(edit={"selection": SEL, "boxes": found}))["edit"]["boxes"], found)
        for broken in (
            {**BOXES, "intent": "paint"},
            {**BOXES, "intents": ["move", "jump"]},
            {**BOXES, "boxes": [{"n": 1, "intent": "remove", "desc": "", "bbox": [0, 0, 4, 4]}]},
            {**BOXES, "model": "ideogram4"},
            {**BOXES, "variants": 9},
            {**BOXES, "find": {"state": "lost", "query": "x"}},
            {**BOXES, "extra": 1},
        ):
            with self.subTest(broken=str(broken)[:80]), self.assertRaises(self.bridge.ImageBridgeValidationError):
                validate(snapshot(edit={"selection": SEL, "boxes": broken}))

    def test_a_box_edit_layer_is_a_generative_layer(self) -> None:
        validate = self.bridge._validate_state
        layer = {"id": 1, "operation": "box", "prompt": "Remove <tower>.", "area": "2 boxes", "model": "flux3-klein", "variants": 1, "variant": 0, "on": True, "ready": True, "stale": False}
        light = {"exposure": 0.4, "contrast": 25, "highlights": -50, "shadows": 40, "whites": 15, "blacks": -20}
        state = snapshot(develop={"light": light, "neutral": False, "generative": {"layers": [layer], "job": None}})
        self.assertEqual(validate(state)["develop"]["generative"]["layers"][0]["operation"], "box")


if __name__ == "__main__":
    unittest.main()
