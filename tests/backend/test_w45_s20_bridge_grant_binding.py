"""Lane w45-s20 item 1 (cold review s5-s9 High 1): a Hermes grant cannot be forged or turned on an artist's job.

The action id the tool hands the pane is seen by the page; it is no secret. So a grant is bound server-side to what the
tool started: the owner the action was sent against, the route kind it causes (an edit, a submit) and its number of
operations; a job only counts when it is NEW under that grant, and an existing author note is never replaced (first
note wins). Each negative test uses a real grant the tool wrote (a stand-in pane acks the action). Never contacts ComfyUI.
"""
from __future__ import annotations

import json
import secrets
import threading
import time
import unittest

from tests.backend import test_image_bridge as bridge_tests
from tests.backend import test_image_edit as support
from tests.backend import test_w45_s9_bridge_job_author as s9
from tests.backend.exact_ops_fixture import carry, pane_operation


class BridgeGrantBindingTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = s9.BridgeJobAuthorTests.asyncSetUp
    asyncTearDown = s9.BridgeJobAuthorTests.asyncTearDown
    edit = s9.BridgeJobAuthorTests.edit
    authors = s9.BridgeJobAuthorTests.authors

    def tool(self, action: str, payload: dict, **state) -> str:
        """The Hermes tool hands ``action`` to a stand-in pane that acks it; returns the action id the page sees."""
        self.store.write_snapshot(self.window, bridge_tests.snapshot(**state))
        seen: list[str] = []
        stop = threading.Event()

        def pane():
            while not stop.is_set():
                for row in self.store.pending_actions(self.window):
                    seen.append(row["action_id"])
                    carry(self, row)  # w47-r2: the pane knows the ids only from the action it sees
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

    async def generate(self, action_id: str | None, operation_id: str | None = None) -> str:
        body = {"schema": support.OP_SCHEMA, "kind": "image_producer_submit", "owner_scope": support.SCOPE,
                "operation_id": operation_id or pane_operation(self, action_id, "submit"),  # w47-q4 item 1: as the real pane, the id the action carried
                "prompt": "a red apple", "seed": 3,
                "width": 1024, "height": 1024}
        if action_id is not None:
            body["bridge_action_id"] = action_id
        response = await self.scene.http.post("/projects/image-producer/submit", json=body)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()["image_producer_job_id"]

    async def test_surplus_quota_of_an_edit_cannot_cover_another_operation(self) -> None:
        # No variants in the payload: the grant allows the pane's most (4) jobs, but the pane made ONE edit with 1.
        action_id = self.tool("generate_edit", {"operation": "fill", "prompt": "a hat"})
        agent = await self.edit(action_id, 1)
        forged = await self.edit(action_id, 2)  # the page's own edit under the observed id, places left
        self.assertEqual(self.authors(agent + forged), ["hermes", "artist", "artist"])

    async def test_a_grant_of_an_edit_cannot_be_replayed_on_another_route(self) -> None:
        action_id = self.tool("generate_edit", {"operation": "fill", "prompt": "a hat", "variants": 2})
        self.assertEqual(self.authors([await self.generate(action_id)]), ["artist"])  # a submit, not the edit it granted
        self.assertEqual(self.authors(await self.edit(action_id, 2)), ["hermes", "hermes"])  # the edit still is Hermes'

    async def test_a_grant_of_a_generate_covers_one_operation_only(self) -> None:
        action_id = self.tool("run_command", {"id": "generate"})
        first = await self.generate(action_id)
        again = await self.generate(action_id, )  # another operation under the same id
        self.assertEqual(self.authors([first, again]), ["hermes", "artist"])

    async def test_a_grant_for_another_owner_notes_nothing(self) -> None:
        action_id = self.tool("run_command", {"id": "generate"}, owner_scope="film_owner:elsewhere")
        self.assertEqual(self.authors([await self.generate(action_id)]), ["artist"])

    async def test_a_replay_of_an_existing_artist_job_keeps_its_author_and_the_grant(self) -> None:
        operation = "imgop_" + secrets.token_hex(16)
        artist = await self.generate(None, operation)
        action_id = self.tool("run_command", {"id": "generate"})
        replay = await self.generate(action_id, operation)  # the artist's operation replayed under the observed id
        self.assertEqual(replay, artist)
        self.assertEqual(self.authors([artist]), ["artist"])
        self.assertEqual(self.authors([await self.generate(action_id)]), ["hermes"], "the replay consumed no place")

    async def test_a_vary_grant_sent_against_another_owner_notes_no_cell(self) -> None:
        action_id = self.tool("vary", {"variable": "cfg", "values": [2, 6]}, owner_scope="film_owner:elsewhere")
        self.assertEqual(self.authors([await self.generate(action_id)]), ["artist"])

    async def test_an_existing_artist_edit_replayed_under_a_grant_stays_the_artists(self) -> None:
        body = self.scene.body(variants=1)
        response = await self.scene.http.post("/image/edit", json=body)
        artist = [v["image_producer_job_id"] for v in response.json()["variants"]]
        action_id = self.tool("generate_edit", {"operation": "fill", "prompt": "a hat", "variants": 1})
        replay = await self.scene.http.post("/image/edit", json={**body, "bridge_action_id": action_id})
        self.assertEqual([v["image_producer_job_id"] for v in replay.json()["variants"]], artist)
        self.assertEqual(self.authors(artist), ["artist"])


if __name__ == "__main__":
    unittest.main()
