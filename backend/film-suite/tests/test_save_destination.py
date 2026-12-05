import asyncio
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HERMES_AGENT = Path.home() / "AppData" / "Local" / "hermes" / "hermes-agent"
DASHBOARD = Path(__file__).resolve().parents[1] / "dashboard"
sys.path.insert(0, str(HERMES_AGENT))
sys.path.insert(0, str(DASHBOARD))

import plugin_api


class SaveDestinationTests(unittest.TestCase):
    def test_poll_folder_chooses_first_free_destination_after_51_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "video.mp4").write_bytes(b"existing")
            for suffix in range(2, 52):
                (root / f"video-{suffix}.mp4").write_bytes(b"existing")

            captured = {}

            async def fake_get_result(args):
                captured.update(args)
                return json.dumps({"details": {"status": "Generating"}})

            with patch.object(plugin_api.flux3, "_handle_get_result", fake_get_result):
                result = asyncio.run(
                    plugin_api.poll(plugin_api.PollRequest(id="bfl_job_test", save_to=str(root)))
                )

            self.assertNotIn("error", result)
            self.assertEqual(captured["save_to"], str(root / "video-52.mp4"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
