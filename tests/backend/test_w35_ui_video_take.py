"""Lane w35-ui GEM-222 (maintainer review): "This take barely moves" left the Video stage; Hermes reads the fact instead.

continuo_suite_state carries video {take: {take_id, barely_moves, motion_activity} | null} on the Video page (the
take shown on the stage), validated like the other blocks (path-free, bounded); the tool's description names it.
"""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.test_suite_frame import load_agent, snapshot

TAKE = "studio:" + "1" * 8 + "-0000-0000-0000-000000000000"


def video_state(take):
    return {**snapshot(page="shoot"), "script": None, "video": {"take": take}}


class SuiteVideoTakeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.agent = load_agent()
        cls.bridge = cls.agent.suite_bridge

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.bridge.SuiteBridgeStore(Path(self.tmp.name))
        self.window_id = "win_" + "9" * 32
        patch = mock.patch.object(self.agent, "_suite_bridge_store", return_value=self.store)
        patch.start()
        self.addCleanup(patch.stop)

    def test_hermes_reads_that_the_shown_take_barely_moves(self):
        self.store.write_snapshot(self.window_id, video_state({"take_id": TAKE, "barely_moves": True, "motion_activity": 0.42}))
        result = json.loads(self.agent._handle_suite_state({}))
        state = result["windows"][0]["state"]
        self.assertEqual(state["page"], "shoot")
        self.assertEqual(state["video"], {"take": {"take_id": TAKE, "barely_moves": True, "motion_activity": 0.42}})

    def test_no_take_and_other_pages(self):
        self.store.write_snapshot(self.window_id, video_state(None))
        self.store.write_snapshot(self.window_id, {**video_state({"take_id": TAKE, "barely_moves": False, "motion_activity": None})})
        self.store.write_snapshot(self.window_id, {**snapshot(page="image"), "video": None})
        self.store.write_snapshot(self.window_id, snapshot(page="script"))

    def test_bad_take_facts_are_refused(self):
        for bad in ({"take_id": "C:\\Users\\artist\\take.mp4", "barely_moves": True, "motion_activity": 0.4},
                    {"take_id": TAKE, "barely_moves": "yes", "motion_activity": 0.4},
                    {"take_id": TAKE, "barely_moves": True, "motion_activity": "fast"},
                    {"take_id": TAKE, "barely_moves": True},
                    {"take_id": TAKE, "barely_moves": True, "motion_activity": 0.4, "path": "x"},
                    {"take_id": "x" * 300, "barely_moves": True, "motion_activity": 0.4}):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.SuiteBridgeError):
                self.store.write_snapshot(self.window_id, video_state(bad))
        with self.assertRaises(self.bridge.SuiteBridgeError):
            self.store.write_snapshot(self.window_id, {**snapshot(page="shoot"), "video": {"take": None, "extra": 1}})

    def test_the_tool_description_names_the_fact(self):
        text = next(t for t in self.agent._SUITE_TOOLS if t[0] == "continuo_suite_state")[1]
        self.assertIn("video {take", text)
        self.assertIn("barely_moves", text)


if __name__ == "__main__":
    unittest.main()
