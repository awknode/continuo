"""w27-rows item 3 (P2 IMG-213): a picture Hermes starts with continuo_image_action generate is listed by "hermes".

Maintainer check on Install 132: the job Hermes started was listed ``by: "artist"`` in Jobs and continuo_jobs_list.
Cause: the page sends the submit for the bridge action, and a page route call carries no agent marker, so the job's
author note said "artist". The bridge action carries its origin (the tool is Hermes): its acknowledged job id is
noted "hermes" in the same table /jobs/list reads, the way a Hermes import is listed. Reference: Resolve's render
queue and Google Docs' history name who queued / wrote it.
"""
from __future__ import annotations

import json
import os
import tempfile
import threading
import time
import unittest
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_image_bridge import AGENT_PATH, _load, ack, snapshot

JOB = "imgjob_" + "e" * 32


class HermesGenerateAuthorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.agent = _load("w27_rows_image_agent_test", AGENT_PATH)

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = mock.patch.dict(os.environ, {"HERMES_HOME": self.tmp.name, "LOCALAPPDATA": self.tmp.name})
        env.start()
        self.addCleanup(env.stop)
        self.window = "win_" + "8" * 32
        self.store = self.agent._image_bridge_store()

    def pane(self, action_name: str, applied: dict) -> None:
        """A pane like use-image-bridge.js: it submits through the page route (noted "artist", no agent marker) and
        acknowledges the job it started."""
        stop = threading.Event()
        rev = self.store.write_snapshot(self.window, snapshot())["revision"]

        def loop():
            while not stop.is_set():
                for action in self.store.pending_actions(self.window):
                    self.api._job_authors_note([JOB], "artist")  # the page's own submit announce
                    self.store.ack_action(self.window, action["action_id"], ack(applied=applied, revision=rev))
                time.sleep(0.02)

        thread = threading.Thread(target=loop, daemon=True)
        thread.start()
        self.addCleanup(lambda: (stop.set(), thread.join(1)))

    def by(self) -> str:
        jobs = [{"job_id": JOB}]
        self.api._job_authors_apply(jobs)
        return jobs[0]["by"]

    def test_generate_through_the_bridge_is_listed_by_hermes(self) -> None:
        self.pane("generate", {"job_id": JOB, "state": "queued"})
        result = json.loads(self.agent._handle_image_action({"action": "generate", "payload": {}}))
        self.assertTrue(result["ok"], result)
        self.assertEqual(self.by(), "hermes")

    def test_a_page_generate_stays_the_artists(self) -> None:
        self.api._job_authors_note([JOB], "artist")
        self.assertEqual(self.by(), "artist")


if __name__ == "__main__":
    unittest.main()
