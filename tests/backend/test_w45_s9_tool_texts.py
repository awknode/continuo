"""Lane w45-s9 item 2: the tool text names the new fact of lane s8 (a take that could not be started)."""
from __future__ import annotations

import unittest

from tests.backend import test_image_bridge as bridge_tests


class ToolTextTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tools = {row[0]: row for row in bridge_tests._load("w45_s9_agent_tools", bridge_tests.AGENT_PATH.parent / "agent_tools.py").ROUTE_TOOLS}

    def test_voice_takes_names_a_take_that_could_not_be_started(self) -> None:
        text = self.tools["continuo_voice_takes"][3]
        self.assertIn("take_not_started", text)
        self.assertIn("request_id", text)

    def test_music_takes_already_names_a_failed_take_with_its_code_and_error(self) -> None:
        # Music records a start that raised as failed, code take_failed, with the error (generate_1.py _music_gen_worker):
        # the description's general "failed with code and error" covers it; nothing new to name.
        self.assertIn("failed with code and error", self.tools["continuo_music_gen_takes"][3])


if __name__ == "__main__":
    unittest.main()
