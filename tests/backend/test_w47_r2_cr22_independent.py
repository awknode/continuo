"""Lane w47-r2 item 1 (cold review w47 rounds 4-5, H3): the original independent probe as a regression test.

The review probe (cr22, TestGrantFirst) let the page start ANOTHER operation under the action id the
Hermes tool handed it, before the operation the tool meant: the other operation took the Hermes grant and Hermes' own
was labelled the artist's. Its meaning is kept unchanged: the artist's operation is a fresh id the page made itself, the
intended operation is what the real pane sends for that action. Only the expected authors are the correct ones now
(other: artist, intended: hermes), so this test is red where the defect lives (aade221d, before exact ids) and green
once fixed.

Independent evidence: this fixture never reads the grant record and never imports tests/backend/exact_ops_fixture.py.
The stand-in pane learns the ids only as the real pane does (use-image-bridge.js registerBridgeOperations): from the
``operation_ids`` the action carries when it becomes visible; an action without them leaves the pane its own fresh id.
Never contacts ComfyUI.
"""
from __future__ import annotations

import json
import os
import secrets
import tempfile
import threading
import time
import unittest
from unittest import mock

from tests.backend import test_image_bridge as bridge_tests
from tests.backend import test_image_edit as support


def fresh_operation() -> str:
    """An operation id the page makes itself (status-poll-limit.js newOperationId)."""
    return "imgop_" + secrets.token_hex(16)


class IndependentPane(unittest.IsolatedAsyncioTestCase):
    """A real composition root with a fake engine, the real agent tool and a stand-in pane that only sees actions."""

    async def asyncSetUp(self) -> None:
        records = tempfile.TemporaryDirectory()
        self.addCleanup(records.cleanup)
        env = mock.patch.dict(os.environ, {"LOCALAPPDATA": records.name})
        env.start()
        self.addCleanup(env.stop)
        self.scene = support.RouteTests()
        await self.scene.asyncSetUp()
        self.api = self.scene.api
        self.agent = bridge_tests._load("w47_r2_cr22_image_agent", bridge_tests.AGENT_PATH)
        self.store = self.agent._image_bridge_store()
        self.window = "win_" + "7" * 32
        self.carried: dict[str, list[str]] = {}

    async def asyncTearDown(self) -> None:
        await self.scene.asyncTearDown()

    def tool(self, action: str, payload: dict) -> str:
        """The Hermes tool hands ``action`` to the stand-in pane, which notes what the action carries and acks it."""
        self.store.write_snapshot(self.window, bridge_tests.snapshot())
        seen: list[str] = []
        stop = threading.Event()

        def pane():
            while not stop.is_set():
                for row in self.store.pending_actions(self.window):
                    seen.append(row["action_id"])
                    self.carried[row["action_id"]] = list(row.get("operation_ids") or [])
                    self.store.ack_action(self.window, row["action_id"], bridge_tests.ack(applied={"started": True}))
                time.sleep(0.02)

        thread = threading.Thread(target=pane, daemon=True)
        thread.start()
        try:
            out = json.loads(self.agent._handle_image_action({"action": action, "payload": payload}))
        finally:
            stop.set()
            thread.join(1)
        self.assertTrue(out["ok"], out)
        return seen[-1]

    def intended(self, action_id: str) -> str:
        """The id the real pane sends for this action: the next one it carried, else its own fresh id."""
        carried = self.carried.get(action_id) or []
        return carried.pop(0) if carried else fresh_operation()

    async def generate(self, action_id: str, operation_id: str) -> str:
        body = {"schema": support.OP_SCHEMA, "kind": "image_producer_submit", "owner_scope": support.SCOPE,
                "operation_id": operation_id, "prompt": "a red apple", "seed": 3, "width": 1024, "height": 1024,
                "bridge_action_id": action_id}
        response = await self.scene.http.post("/projects/image-producer/submit", json=body)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["image_producer_job_id"]

    def authors(self, ids: list[str]) -> list[str]:
        rows = [{"job_id": i} for i in ids]
        self.api._job_authors_apply(rows)
        return [row["by"] for row in rows]


class TestGrantFirst(IndependentPane):
    async def test_other_page_operation_can_take_grant_first(self):
        action = self.tool('run_command', {'id': 'generate'})
        other = await self.generate(action, fresh_operation())  # the page's own operation, first, same action id
        intended = await self.generate(action, self.intended(action))  # the operation the tool asked for
        assert self.authors([other, intended]) == ['artist', 'hermes']


if __name__ == "__main__":
    unittest.main()
