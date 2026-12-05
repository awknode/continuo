"""Lane p12-shl item 2 (GEM-053, GEM-054): every failed job in /jobs/list carries its named reason code.

Reference: R3 GEM-053 (class C) "reason badge + link"; GEM-054 (class B) "line 2 = exactly one remedy from measured
state" [PL davinci-resolve-mcp CHANGELOG:119-131]. The page picks the badge word and the one remedy from the
code, so the list must send it: a refused submit keeps the code its /submit answered, a failed ledger row sends its
ledger code, and a finished take whose output file is gone is Failed ``output_missing``, never Done (owner: one stat per finished row with an output path, never a hash or a read).
"""
from __future__ import annotations

import asyncio
import dataclasses
import os
import tempfile
from pathlib import Path
from unittest import mock

from tests.backend import test_jobs_list_route as _jobs_list  # module import: its tests are not collected twice

_PROJECT_ID = _jobs_list._PROJECT_ID


class JobReasonTests(_jobs_list.JobsListRouteTests):
    def setUp(self) -> None:
        super().setUp()
        local = tempfile.TemporaryDirectory()
        self.addCleanup(local.cleanup)
        self.local = Path(local.name)
        patch = mock.patch.dict(os.environ, {"LOCALAPPDATA": local.name})
        patch.start()
        self.addCleanup(patch.stop)

    def shoot_jobs(self) -> list[dict]:
        return [job for job in self.post(self.body()).json()["jobs"] if job["module"] == "shoot"]

    def test_a_refused_submit_lists_its_own_code(self) -> None:
        body = {"schema": "studio.generation-request/1", "provider_id": "comfyui-local", "target_id": "foreign-target",
                "client_request_id": "p12-shl-r1", "args": {"prompt": "gull over the pier"}, "project_id": _PROJECT_ID,
                "project_ref": {"project_id": _PROJECT_ID}}
        result = asyncio.run(self.api.submit(self.api.SubmitRequest(**body)))
        self.assertEqual(result["reason_code"], "unknown_target")
        jobs = self.shoot_jobs()
        self.assertEqual(len(jobs), 1, jobs)
        # Changed by w24-rest (maintainer review): refused before sending is its own state, never "failed"; still exact.
        self.assertEqual((jobs[0]["state"], jobs[0]["raw_state"]), ("refused", "refused"))
        self.assertEqual(jobs[0]["reason_code"], "unknown_target")
        self.assertEqual(jobs[0]["error"], "This provider does not offer that model")

    def test_a_failed_ledger_row_lists_its_code(self) -> None:
        record = self.stores.video("p12-shl-v1", "harbour at dawn")
        failed = dataclasses.replace(record, state="failed", reason_code="missing_model")
        with mock.patch.object(self.stores.videos, "list_recent", return_value=[failed]):
            jobs = self.shoot_jobs()
        self.assertEqual([(j["state"], j["reason_code"]) for j in jobs], [("failed", "missing_model")])

    def test_a_finished_take_without_its_file_is_failed_output_missing(self) -> None:
        record = self.stores.video("p12-shl-v2", "night bus pan")
        present = self.local / "take-here.mp4"
        present.write_bytes(b"x")
        gone = dataclasses.replace(record, state="ready", publication_state="published", published_path=str(self.local / "gone.mp4"))
        here = dataclasses.replace(record, studio_job_id=record.studio_job_id + "b", state="ready", publication_state="published",
                                   published_path=str(present))
        stats: list[str] = []
        real_stat = Path.stat

        def counting(path, *args, **kwargs):
            stats.append(str(path))
            return real_stat(path, *args, **kwargs)

        with mock.patch.object(self.stores.videos, "list_recent", return_value=[gone, here]), \
                mock.patch.object(Path, "read_bytes", side_effect=AssertionError("never read")), \
                mock.patch.object(Path, "stat", counting):
            jobs = {j["job_id"]: j for j in self.shoot_jobs()}
        lost = jobs[record.studio_job_id]
        self.assertEqual((lost["state"], lost["reason_code"]), ("failed", "output_missing"))
        self.assertEqual(lost["error"], "Generation output is missing")
        kept = jobs[record.studio_job_id + "b"]
        self.assertEqual((kept["state"], kept["reason_code"]), ("done", None))
        # one stat per finished row with an output path, nothing more
        self.assertEqual(sorted(p for p in stats if p.endswith(".mp4")), sorted([str(self.local / "gone.mp4"), str(present)]))
        self.assertNotIn(str(self.local), str(lost))  # no path leaves the backend

    def test_running_rows_carry_no_code(self) -> None:
        self.stores.video("p12-shl-v3", "slow push-in", state="running")
        jobs = self.shoot_jobs()
        self.assertEqual([j["reason_code"] for j in jobs], [None])
