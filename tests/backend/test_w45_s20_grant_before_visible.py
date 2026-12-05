"""Lane w45-s20 item 2 (cold review s5-s9 Medium): the grant is durably written before the action becomes visible.

Before: ``_enqueue_image_action`` wrote the pending action file (the pane may take it at once) and only then wrote the
grant, and a failed grant write was swallowed, so the jobs the pane made stayed the artist's without a word. Now the
grant is written first under the action id the action will carry; the action is only enqueued when that write landed;
a failed write is answered (the action is not sent) and a failed enqueue revokes the grant. Deterministic: the
interleaving is a paused enqueue (the check runs at the instant the action file appears), no timing. Never contacts ComfyUI.
"""
from __future__ import annotations

import json
import os
import sqlite3
import tempfile
import unittest
from unittest import mock

from tests.backend import test_image_bridge as bridge_tests


class GrantBeforeVisibleTests(unittest.TestCase):
    def setUp(self) -> None:
        records = tempfile.TemporaryDirectory()
        self.addCleanup(records.cleanup)
        env = mock.patch.dict(os.environ, {"LOCALAPPDATA": records.name})
        env.start()
        self.addCleanup(env.stop)
        self.agent = bridge_tests._load("w45_s20_grant_order_agent", bridge_tests.AGENT_PATH)
        self.store = self.agent._image_bridge_store()
        self.window = "win_" + "7" * 32
        self.store.write_snapshot(self.window, bridge_tests.snapshot())

    def grant(self, action_id: str):
        path = self.agent._local_data.records_base()
        table = os.path.join(str(self.agent.state_root(os.path.join(path, "hermes"))), "job-authors.sqlite3")
        if not os.path.isfile(table):
            return None
        connection = sqlite3.connect(table)
        try:
            return connection.execute("SELECT cells FROM vary_grants WHERE action_id = ?", (action_id,)).fetchone()
        finally:
            connection.close()

    def test_the_grant_exists_at_the_instant_the_action_becomes_visible(self) -> None:
        seen: list = []
        real = type(self.store).enqueue_action

        def paused(store, window_id, action, payload, *args, **kwargs):
            record = real(store, window_id, action, payload, *args, **kwargs)
            # the pane polls now: the action is visible; the grant must already be there
            visible = [row["action_id"] for row in store.pending_actions(window_id)]
            seen.append((record["action_id"] in visible, self.grant(record["action_id"])))
            return record

        with mock.patch.object(type(self.store), "enqueue_action", paused), mock.patch.object(self.agent.time, "sleep"), \
                mock.patch.object(self.agent.time, "monotonic", side_effect=[0.0, 100.0, 200.0, 300.0]):
            json.loads(self.agent._handle_image_action({"action": "generate_edit", "payload": {"operation": "fill", "prompt": "a hat", "variants": 2}}))
        self.assertEqual(seen, [(True, (2,))])

    def test_a_failed_grant_write_is_answered_and_the_action_is_not_sent(self) -> None:
        real = sqlite3.connect

        def broken(path, *args, **kwargs):
            if str(path).endswith("job-authors.sqlite3"):
                raise sqlite3.OperationalError("disk I/O error")
            return real(path, *args, **kwargs)

        with mock.patch("sqlite3.connect", broken), mock.patch.object(self.agent.time, "sleep"):
            out = json.loads(self.agent._handle_image_action({"action": "generate_edit", "payload": {"operation": "fill", "prompt": "a hat", "variants": 2}}))
        self.assertFalse(out["ok"], out)
        self.assertEqual(out.get("reason_code"), "image_author_grant_unwritten", out)
        self.assertNotIn("OperationalError", json.dumps(out))
        self.assertEqual(self.store.pending_actions(self.window), [])

    def test_a_failed_enqueue_leaves_no_grant(self) -> None:
        made: list[str] = []
        real = self.agent._grant_hermes_jobs

        def spy(action_id, cells, **kwargs):
            if not kwargs.get("revoke"):
                made.append(action_id)
            return real(action_id, cells, **kwargs)

        with mock.patch.object(self.agent, "_grant_hermes_jobs", spy), \
                mock.patch.object(type(self.store), "enqueue_action", side_effect=OSError("disk full")):
            out = json.loads(self.agent._handle_image_action({"action": "generate_edit", "payload": {"operation": "fill", "prompt": "a hat", "variants": 2}}))
        self.assertFalse(out.get("ok", False), out)
        self.assertTrue(made)
        self.assertEqual([self.grant(a) for a in made], [None] * len(made))

    def test_an_action_without_jobs_writes_no_grant_and_is_sent(self) -> None:
        with mock.patch.object(self.agent, "_grant_hermes_jobs", side_effect=AssertionError("no grant for select")), \
                mock.patch.object(self.agent.time, "sleep"), mock.patch.object(self.agent.time, "monotonic", side_effect=[0.0, 100.0, 200.0]):
            out = json.loads(self.agent._handle_image_action({"action": "set_edit_boxes", "payload": {}}))
        self.assertNotEqual(out.get("reason_code"), "image_author_grant_unwritten", out)


if __name__ == "__main__":
    unittest.main()
