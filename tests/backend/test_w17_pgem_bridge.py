"""Lane w17-pgem (SCR-075): the Script inspector verb (script_inspector {on?}) and its published flag script.inspector."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRIDGE = ROOT / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py"


def load_bridge():
    spec = importlib.util.spec_from_file_location("w17_pgem_suite_bridge", BRIDGE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def snapshot(**script):
    return {
        "schema": "studio.suite-ui-state/1", "page": "script", "screen": "page",
        "project": {"project_id": "prj_" + "a" * 32, "name": "Harbour film"}, "surface_visible": True,
        "script": {"state": "ready", "revision": 2, "title": "Harbour", "scenes": [{"id": "s-0000000a", "number": "1", "heading": "EXT. HARBOUR - DAWN"}], **script},
    }


class ScriptInspectorBridge(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bridge = load_bridge()

    def test_verb_allowed_with_optional_bool_on(self):
        self.assertIn("script_inspector", self.bridge.ALL_ACTIONS)
        self.bridge.validate_action("script_inspector", {})
        self.bridge.validate_action("script_inspector", {"on": False})
        self.bridge.validate_action("script_inspector", {"on": True})

    def test_verb_refuses_other_payloads(self):
        for payload in ({"on": "yes"}, {"on": 1}, {"open": True}):
            with self.assertRaises(Exception, msg=str(payload)):
                self.bridge.validate_action("script_inspector", payload)

    def test_published_inspector_flag(self):
        self.bridge.validate_state(snapshot(inspector=False))
        self.bridge.validate_state(snapshot(inspector=True, focus_mode=False, typewriter=False, shots=True))
        with self.assertRaises(Exception):
            self.bridge.validate_state(snapshot(inspector="hidden"))


if __name__ == "__main__":
    unittest.main()
