"""Keys & Palette: Image's rows of Hermes' command palette are the agent's commands too.

state.commands lists exactly the rows Image has on Hermes' palette right now (id, label,
enabled, why) and the action run_command {id} runs one as a click on the row does
(desktop image/module/image-palette.js). These pin the bridge contract; the page-live
section ImageKeys proves the palette rows and state.commands are the same set.
"""
from __future__ import annotations

import unittest

from tests.backend.test_image_bridge import AGENT_PATH, BRIDGE_PATH, _load, snapshot


class ImageBridgeCommandTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("artist_agent_studio_image_bridge_commands_test", BRIDGE_PATH)

    def test_run_command_is_allowed_and_canonical(self) -> None:
        check = self.bridge.validate_action_payload
        self.assertIn("run_command", self.bridge.ALLOWED_ACTIONS)
        # A palette row may open a picker or start a job: the agent waits like for keep / generate.
        self.assertIn("run_command", self.bridge.SLOW_ACTIONS)
        for command in ("generate", "ws-compare", "sel-none", "open-picture", "preset-turbo", "sel-feather"):
            self.assertEqual(check("run_command", {"id": command}), {"id": command})

    def test_run_command_rejects_bad_payloads(self) -> None:
        for payload in ({}, {"id": ""}, {"id": "Generate"}, {"id": "a" * 65}, {"id": 3}, {"id": "keep", "name": "x"}, {"id": "../x"}, {"id": "film-suite.image.keep"}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.ImageBridgeValidationError):
                self.bridge.validate_action_payload("run_command", payload)

    def test_state_commands_is_optional_and_bounded(self) -> None:
        validate = self.bridge._validate_state
        self.assertNotIn("commands", validate(snapshot()))
        rows = [
            {"id": "generate", "label": "Generate", "enabled": True, "why": ""},
            {"id": "keep", "label": "Keep this picture", "enabled": False, "why": "Nothing finished to keep"},
            {"id": "sel-none", "label": "Deselect", "enabled": False, "why": "Nothing is selected"},
        ]
        self.assertEqual(validate(snapshot(commands=rows))["commands"], rows)
        bad_rows = (
            [{"id": "keep", "label": "Keep", "enabled": True}],
            [{"id": "keep", "label": "Keep", "enabled": "yes", "why": ""}],
            [{"id": "Keep!", "label": "Keep", "enabled": True, "why": ""}],
            [{"id": "keep", "label": "", "enabled": True, "why": ""}],
            [{"id": "keep", "label": "Keep", "enabled": True, "why": "", "run": "x"}],
            [{"id": "keep", "label": "Keep", "enabled": False, "why": "see C:/Users/artist/a.png"}],
            # Enabled and a reason, or disabled without one, is not a row the palette can show.
            [{"id": "keep", "label": "Keep", "enabled": True, "why": "Already kept"}],
            [{"id": "keep", "label": "Keep", "enabled": False, "why": ""}],
            [{"id": "keep", "label": "Keep", "enabled": True, "why": ""}] * 2,
            [{"id": f"c{i}", "label": "X", "enabled": True, "why": ""} for i in range(65)],
            "generate",
        )
        for value in bad_rows:
            with self.subTest(value=value), self.assertRaises(self.bridge.ImageBridgeValidationError):
                validate(snapshot(commands=value))

    def test_agent_tool_documents_run_command(self) -> None:
        text = AGENT_PATH.read_text(encoding="utf-8")
        self.assertIn("run_command {id} (one of state.commands", text)


if __name__ == "__main__":
    unittest.main()
