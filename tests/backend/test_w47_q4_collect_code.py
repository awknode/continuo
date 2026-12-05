"""Lane w47-q4 item 2: a stuck picture's Jobs row carries the recorded code, so the page can say which wait it is.

A Jobs list fetch cut by the call's 20 s deadline is ``collect-deadline`` (nothing is saving; it is fetched again on the
next look); a publication still running past the deadline on its own thread is ``publication-overdue`` (the picture is
being saved into Media). Both keep ``collect_error: TimeoutError``. Real root, real ledger and ingestor; only the
provider is faked. Never contacts ComfyUI. The page wording is checked by checks/q4-collect-wording.cjs (below).
"""
from __future__ import annotations

import asyncio
import subprocess
import threading
import unittest
from pathlib import Path
from unittest import mock

import httpx

from tests.backend import test_w45_s11_collect_service as s11
from tests.backend import test_w45_s14_ingested_recovery as s14

ROOT = Path(__file__).resolve().parents[2]
LIST = {"schema": "studio.jobs-list/1"}


class CollectCodeTests(unittest.TestCase):
    setUpClass = classmethod(s14.rc.ReadyCollectTests.setUpClass.__func__)
    setUp = s14.rc.ReadyCollectTests.setUp
    post = s14.IngestedRecoveryTests.post
    handoff = s14.IngestedRecoveryTests.handoff
    rendered_not_collected = s14.IngestedRecoveryTests.rendered_not_collected
    ledger_state = s14.IngestedRecoveryTests.ledger_state
    ingestor = s14.IngestedRecoveryTests.ingestor
    gated_view = s11.CollectServiceTests.gated_view

    def row(self, answer: dict, job_id: str) -> dict:
        return next(r for r in answer["jobs"] if r["job_id"] == job_id)

    def test_a_fetch_cut_by_the_deadline_is_coded_collect_deadline(self) -> None:
        job_id = self.rendered_not_collected(self.project_scope)
        never = threading.Event()
        self.addCleanup(never.set)
        with self.gated_view(never), mock.patch.object(self.api, "_READY_COLLECT_TIMEOUT_SECONDS", 0.1):
            answer = self.post("/jobs/list", {**LIST, "owner_scope": self.project_scope}).json()
        row = self.row(answer, job_id)
        self.assertEqual((row.get("collect_error"), row.get("collect_code")), ("TimeoutError", "collect-deadline"), row)
        self.assertEqual(self.ledger_state(self.project_scope, job_id)["state"], "ready", "not saving: fetched again later")

    def test_a_publication_running_past_the_deadline_is_coded_publication_overdue(self) -> None:
        job_id = self.rendered_not_collected(self.project_scope)
        started, release = threading.Event(), threading.Event()
        self.addCleanup(release.set)
        ingestor = self.ingestor()
        original = ingestor.ingest_and_publish

        def blocked(*args, **kwargs):
            started.set()
            release.wait(10)
            return original(*args, **kwargs)

        async def run():
            transport = httpx.ASGITransport(app=self.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://t", timeout=15) as client:
                body = {**LIST, "owner_scope": self.project_scope}
                first = asyncio.create_task(client.post("/jobs/list", json=body))  # starts the publication, waits on it
                try:
                    for _ in range(300):
                        if started.is_set():
                            break
                        await asyncio.sleep(.01)
                    self.assertTrue(started.is_set(), "the publication started")
                    await asyncio.sleep(.15)  # past the (patched) 0.05 s deadline
                    self.now[0] += self.api._READY_COLLECT_RETRY_SECONDS + 1
                    return (await asyncio.wait_for(client.post("/jobs/list", json=body), 5)).json()
                finally:
                    release.set()
                    await first
        with mock.patch.object(ingestor, "ingest_and_publish", blocked), \
                mock.patch.object(self.api, "_READY_COLLECT_TIMEOUT_SECONDS", .05):
            answer = asyncio.run(run())
        row = self.row(answer, job_id)
        self.assertEqual((row.get("collect_error"), row.get("collect_code")), ("TimeoutError", "publication-overdue"), row)

    def test_the_page_says_which_wait_it_is(self) -> None:
        result = subprocess.run(["node", str(ROOT / "checks" / "q4-collect-wording.cjs")], cwd=ROOT,
                                capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
