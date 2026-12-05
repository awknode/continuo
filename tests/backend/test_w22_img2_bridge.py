"""Wave 22 lane w22-img2, IMG-208: a Hermes Develop action lands under load too.

Cause (a design note, addendum 2b): ``continuo_image_action`` without an ``expected_revision`` sent
the revision the TOOL read at call time. When the pane's own publish of a hand edit (debounced 300 ms; seconds under
CPU load) answered after that read but before the pane took the action, the pane held a newer revision and refused
``image_state_conflict``: set_develop {color} was lost (ab168 dev-120-2.log, burn 64, 1 of 3 runs). An order of
answers, not a time. The agent never stated that precondition, so the tool re-reads and sends once more; an explicit
``expected_revision`` keeps its refusal.
"""
from __future__ import annotations

import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_image_bridge import AGENT_PATH, _load, ack, snapshot



class DevelopUnderLoadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        load_repository_plugin_api()
        cls.agent = _load("w22_img2_image_agent_test", AGENT_PATH)

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = mock.patch.dict(os.environ, {"HERMES_HOME": self.tmp.name})
        env.start()
        self.addCleanup(env.stop)
        self.window = "win_" + "7" * 32
        self.store = self.agent._image_bridge_store()

    def pane(self, published_late: bool):
        """A pane like use-image-bridge.js: its hand edit's publish lands AFTER the tool read the state (the race
        of ab168); it refuses an action whose expected_revision is not its current revision, else applies it."""
        seen: list[dict] = []
        stop = threading.Event()
        rev = {"n": self.store.write_snapshot(self.window, snapshot(intent="Exposure 0.75"))["revision"]}

        def loop():
            first = True
            while not stop.is_set():
                for action in self.store.pending_actions(self.window):
                    if first and published_late:  # the hand's Exposure publish answers between read and action
                        rev["n"] = self.store.write_snapshot(self.window, snapshot(intent="Exposure 0.80 (the hand)"))["revision"]
                        first = False
                    seen.append(action)
                    if action["expected_revision"] != rev["n"]:
                        reply = ack(ok=False, reason_code="image_state_conflict", applied=None, revision=rev["n"],
                                    message="Image changed since it was read; read the state again before retrying.")
                    else:
                        rev["n"] = self.store.write_snapshot(self.window, snapshot(intent="Exposure 0.80, Temp -40 (Hermes)"))["revision"]
                        reply = ack(applied={"color": {"temp": -40}, "changed": True}, revision=rev["n"])
                    self.store.ack_action(self.window, action["action_id"], reply)
                time.sleep(0.02)

        thread = threading.Thread(target=loop, daemon=True)
        thread.start()
        self.addCleanup(lambda: (stop.set(), thread.join(1)))
        return seen

    def call(self, args):
        return json.loads(self.agent._handle_image_action(args))

    def test_set_develop_lands_when_the_panes_publish_answers_after_the_tools_read(self) -> None:
        seen = self.pane(published_late=True)
        result = self.call({"action": "set_develop", "payload": {"color": {"temp": -40}}})
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["applied"]["color"], {"temp": -40})
        self.assertEqual([a["expected_revision"] for a in seen], [1, 2])  # once on the read revision, once on the newer one
        self.assertEqual(len({a["action_id"] for a in seen}), 2)

    def test_an_explicit_expected_revision_keeps_its_refusal(self) -> None:
        seen = self.pane(published_late=True)
        result = self.call({"action": "set_develop", "payload": {"color": {"temp": -40}}, "expected_revision": 1})
        self.assertFalse(result["ok"])
        self.assertEqual(result["reason_code"], "image_state_conflict")
        self.assertEqual(len(seen), 1)

    def test_without_a_race_the_action_is_sent_once(self) -> None:
        seen = self.pane(published_late=False)
        result = self.call({"action": "reset_develop", "payload": {"group": "color"}})
        self.assertTrue(result["ok"], result)
        self.assertEqual(len(seen), 1)


if __name__ == "__main__":
    unittest.main()
