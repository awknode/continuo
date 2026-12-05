"""Lane w47-q4 item 1 (w45-s23 High 3, disclosed "Authorship labels"): Hermes authorship is bound to the exact operations.

When the Hermes tool hands the pane an action that makes jobs, it pre-allocates one operation id per operation (one per
Vary cell, one per edit, one per palette Generate), stores them with the grant BEFORE the action becomes visible, and
the action carries exactly those ids to the pane. Only a submit with one of those ids is noted as Hermes'; any other
operation is the artist's, even one of the same kind under the same action id at the same moment (the probe
cr22_independent_test.py TestGrantFirst: the page's other operation used to take the grant first). Never contacts ComfyUI.
"""
from __future__ import annotations

import json
import secrets
import sqlite3
import threading
import time
import unittest

from tests.backend import test_image_bridge as bridge_tests
from tests.backend import test_w45_s20_bridge_grant_binding as s20
from tests.backend.exact_ops_fixture import carry


class ExactOperationTests(unittest.IsolatedAsyncioTestCase):
    # s20's real-root scene and helpers (via s9), not its tests.
    asyncSetUp = s20.BridgeGrantBindingTests.asyncSetUp
    asyncTearDown = s20.BridgeGrantBindingTests.asyncTearDown
    edit = s20.BridgeGrantBindingTests.edit
    authors = s20.BridgeGrantBindingTests.authors
    generate = s20.BridgeGrantBindingTests.generate

    def tool(self, action: str, payload: dict, **state) -> str:
        """As s20's stand-in pane, and it keeps the operation ids each action carried when it became visible."""
        self.store.write_snapshot(self.window, bridge_tests.snapshot(**state))
        seen: list[str] = []
        stop = threading.Event()
        self.visible_ops = getattr(self, "visible_ops", {})

        def pane():
            while not stop.is_set():
                for row in self.store.pending_actions(self.window):
                    seen.append(row["action_id"])
                    carry(self, row)  # w47-r2: the pane knows the ids only from the action it sees
                    self.visible_ops[row["action_id"]] = list(row.get("operation_ids") or [])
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

    def ops(self, action_id: str) -> list[str]:
        """The ids stored with the grant, in operation order (read from the record, not from the action)."""
        connection = sqlite3.connect(str(self.api._job_authors_path()))
        try:
            have = {row[1] for row in connection.execute("PRAGMA table_info(vary_grant_ops)")}
            order = "seq" if "seq" in have else "rowid"
            return [row[0].rsplit("|", 1)[1] for row in connection.execute(
                f"SELECT op_key FROM vary_grant_ops WHERE action_id = ? ORDER BY {order}", (action_id,))]
        finally:
            connection.close()

    async def test_the_tools_operation_is_hermes_even_when_another_operation_comes_first(self) -> None:
        action = self.tool("run_command", {"id": "generate"})
        [intended_op] = self.ops(action)
        other = await self.generate(action, "imgop_" + secrets.token_hex(16))  # the page's other operation, first
        intended = await self.generate(action, intended_op)
        self.assertEqual(self.authors([other, intended]), ["artist", "hermes"])

    async def test_the_ids_are_stored_before_the_action_is_visible_and_ride_on_it(self) -> None:
        action = self.tool("vary", {"variable": "cfg", "values": [2, 6, 9]})
        ops = self.ops(action)
        self.assertEqual(len(ops), 3, "one operation id per Vary cell")
        self.assertTrue(all(op.startswith("imgop_") and len(op) == 38 for op in ops), ops)
        self.assertEqual(self.visible_ops[action], ops, "the pane saw the stored ids on the action itself")
        connection = sqlite3.connect(str(self.api._job_authors_path()))
        try:
            stored = {row[0].rsplit("|", 1)[1] for row in connection.execute("SELECT op_key FROM vary_grant_ops WHERE action_id = ?", (action,))}
        finally:
            connection.close()
        self.assertEqual(stored, set(ops))

    async def test_every_vary_cell_with_its_id_is_hermes_and_any_other_cell_the_artists(self) -> None:
        action = self.tool("vary", {"variable": "cfg", "values": [2, 6]})
        ops = self.ops(action)
        stray = await self.generate(action, "imgop_" + secrets.token_hex(16))  # a submit with its own id
        cells = [await self.generate(action, op) for op in ops]
        self.assertEqual(self.authors([stray] + cells), ["artist", "hermes", "hermes"])

    async def test_an_edit_with_the_tools_id_is_hermes_and_one_without_is_the_artists(self) -> None:
        action = self.tool("generate_edit", {"operation": "fill", "prompt": "a hat", "variants": 2})
        [op] = self.ops(action)
        other = await self.edit(action, 1, operation_id="imgop_" + secrets.token_hex(16))  # the page's own edit, observed id
        mine = await self.edit(action, 2, operation_id=op)
        self.assertEqual(self.authors(other + mine), ["artist", "hermes", "hermes"])

    async def test_an_id_of_one_action_does_not_count_under_another(self) -> None:
        first = self.tool("run_command", {"id": "generate"})
        second = self.tool("run_command", {"id": "generate"})
        crossed = await self.generate(second, self.ops(first)[0])
        self.assertEqual(self.authors([crossed]), ["artist"])
