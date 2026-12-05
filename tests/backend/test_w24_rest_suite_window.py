"""Lane w24-rest (maintainer review, Image/Media c): the Continuo page reconnected under a new window id by itself and
continuo_suite_action on the old id answered suite_window_unavailable "No connected Continuo page." A gone window id with
exactly one connected page now targets that page, and the answer names the id it followed from; with two pages the
gone id stays a named refusal (never a guess). Reference: a browser tab keeps working across a reload; a session
reattaches to the one live window. Red on 306caf0a.
"""
from __future__ import annotations

import json
import threading
import time

from tests.backend import test_suite_frame as base


class SuiteActionFollowsTheLiveWindow(base.SuiteBridgeTests):
    def _ack_once(self, window_id):
        def renderer():
            deadline = time.monotonic() + 2.0
            pending = []
            while time.monotonic() < deadline and not pending:
                pending = self.store.pending(window_id)
                time.sleep(0.01)
            if pending:
                self.store.ack(window_id, pending[0]["action_id"], {"ok": True, "reason_code": None, "message": None, "applied": {"page": "timeline"}})
        worker = threading.Thread(target=renderer)
        worker.start()
        return worker

    def test_a_gone_id_targets_the_single_live_page_and_names_it(self):
        gone = "win_" + "9" * 32
        worker = self._ack_once(self.window_id)
        result = json.loads(self.agent._handle_suite_action({"action": "open_page", "payload": {"page": "timeline"}, "window_id": gone}))
        worker.join(timeout=2.0)
        self.assertEqual((result["status"], result["window_id"], result.get("followed_from")), ("acknowledged", self.window_id, gone), result)

    def test_a_gone_id_with_two_pages_is_refused(self):
        other = "win_" + "8" * 32
        self.store.write_snapshot(other, base.snapshot())
        result = json.loads(self.agent._handle_suite_action({"action": "open_page", "payload": {"page": "timeline"}, "window_id": "win_" + "9" * 32}))
        self.assertEqual(result["reason_code"], "suite_window_unavailable", result)
        self.assertEqual(self.store.pending(self.window_id) + self.store.pending(other), [])
