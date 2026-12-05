"""lane w17-pcut (CUT-121, CUT-124): the Cut page's view state and its inspector action on the suite bridge.

The renderer publishes cut {inspector_visible, inspector_docked, clip_count?, sound_count?, song?} while Cut is open;
continuo_suite_action cut_inspector {visible} hides or shows the docked inspector like its button and Ctrl+[.
"""
import importlib.util
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_SPEC = importlib.util.spec_from_file_location("w17_pcut_suite_bridge", ROOT / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py")
bridge = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = bridge
_SPEC.loader.exec_module(bridge)


def _state(**extra):
    base = {"schema": bridge.STATE_SCHEMA, "page": "timeline", "screen": "page", "project": None, "surface_visible": True, "script": None}
    base.update(extra)
    return base


class CutBridgeState(unittest.TestCase):
    def test_cut_state_validates(self):
        out = bridge.validate_state(_state(cut={"inspector_visible": False, "inspector_docked": False, "clip_count": 12, "sound_count": 0, "song": True}))
        self.assertEqual(out["cut"], {"inspector_visible": False, "inspector_docked": False, "clip_count": 12, "sound_count": 0, "song": True})
        self.assertIsNone(bridge.validate_state(_state(cut=None))["cut"])

    def test_cut_state_refuses_bad_fields(self):
        for cut in ({"inspector_visible": 1, "inspector_docked": False}, {"inspector_visible": True}, {"inspector_visible": True, "inspector_docked": True, "clip_count": -1},
                    {"inspector_visible": True, "inspector_docked": True, "clip_count": 1.5}, {"inspector_visible": True, "inspector_docked": True, "extra": 1},
                    {"inspector_visible": True, "inspector_docked": True, "song": "yes"}):
            with self.assertRaises(bridge.SuiteBridgeError, msg=cut):
                bridge.validate_state(_state(cut=cut))

    def test_cut_inspector_action_payload(self):
        self.assertIn("cut_inspector", bridge.ALL_ACTIONS)
        self.assertEqual(bridge.validate_action("cut_inspector", {"visible": False}), {"visible": False})
        self.assertEqual(bridge.validate_action("cut_inspector", {"visible": True}), {"visible": True})
        for payload in ({}, {"visible": "no"}, {"visible": True, "x": 1}):
            with self.assertRaises(bridge.SuiteBridgeError, msg=payload):
                bridge.validate_action("cut_inspector", payload)


if __name__ == "__main__":
    unittest.main()
