"""export_edit (lane w11-image, M-43): the agent exports the picture as Edit shows it through the pane."""
from __future__ import annotations

import importlib.util
import unittest

from tests.backend.helpers import repository_root

BRIDGE_PATH = repository_root() / "backend" / "film-suite" / "dashboard" / "image_bridge.py"


def _load():
    spec = importlib.util.spec_from_file_location("artist_agent_studio_image_bridge_export_test", BRIDGE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ExportEditActionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load()

    def test_export_edit_is_a_slow_pane_action(self) -> None:
        self.assertIn("export_edit", self.bridge.ALLOWED_ACTIONS)
        self.assertIn("export_edit", self.bridge.SLOW_ACTIONS)

    def test_payload_is_the_export_panel_settings(self) -> None:
        v = self.bridge.validate_action_payload
        self.assertEqual(v("export_edit", {}), {})
        self.assertEqual(v("export_edit", {"format": "tiff16", "size": {"mode": "long_edge", "value": 1200}, "metadata": False}),
                         {"format": "tiff16", "size": {"mode": "long_edge", "value": 1200}, "metadata": False})
        self.assertEqual(v("export_edit", {"format": "jpeg", "quality": 80, "size": {"mode": "percent", "value": 50}}),
                         {"format": "jpeg", "quality": 80, "size": {"mode": "percent", "value": 50}})
        self.assertEqual(v("export_edit", {"size": {"mode": "original"}}), {"size": {"mode": "original"}})
        for bad in ({"format": "gif"}, {"quality": 0}, {"size": {"mode": "long_edge", "value": 8}}, {"size": {"mode": "huge"}},
                    {"metadata": "yes"}, {"path": "C:/x.png"}, {"original": True}):
            with self.assertRaises(self.bridge.ImageBridgeValidationError, msg=str(bad)):
                v("export_edit", bad)


if __name__ == "__main__":
    unittest.main()
