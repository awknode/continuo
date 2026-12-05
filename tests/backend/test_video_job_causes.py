"""M-35 backend half (lane w11-backend item 3): a failed Video job keeps its cause.

On 58461805 a Video submit refused before a ledger row existed left no job at
all (the Jobs list showed only Image jobs), and a ledger row that failed listed
its bare reason code ("invalid_request") instead of the sentence the artist was
shown. Now every refused /submit is a job of the project with its cause, and a
failed row lists the cause recorded when it failed.
"""
from __future__ import annotations

import asyncio
import os
import tempfile
from pathlib import Path
from unittest import mock

from tests.backend import test_jobs_list_route as _jobs_list  # module import: its tests are not collected twice

_PROJECT_ID = _jobs_list._PROJECT_ID

_SUBMIT = {
    "schema": "studio.generation-request/1", "provider_id": "comfyui-local", "target_id": "minimax-h3-t2v",
    "client_request_id": "w11-cause-1", "args": {"prompt": "slow push-in on a white lighthouse", "duration_seconds": 5},
    "project_id": _PROJECT_ID, "project_ref": {"project_id": _PROJECT_ID}, "save_to": "", "requested_basename": "",
}


class VideoJobCauseTests(_jobs_list.JobsListRouteTests):
    def setUp(self) -> None:
        super().setUp()
        local = tempfile.TemporaryDirectory()
        self.addCleanup(local.cleanup)
        patch = mock.patch.dict(os.environ, {"LOCALAPPDATA": local.name})  # the author notes
        patch.start()
        self.addCleanup(patch.stop)

    def test_causes_live_beside_the_shoot_ledger(self) -> None:
        self.assertEqual(self.api._job_causes_path().parent, Path(self.stores.videos.path).parent)

    def submit(self, **over) -> dict:
        body = dict(_SUBMIT)
        body.update(over)
        return asyncio.run(self.api.submit(self.api.SubmitRequest(**body)))

    def shoot_jobs(self, **over) -> list[dict]:
        return [job for job in self.post(self.body(**over)).json()["jobs"] if job["module"] == "shoot"]

    def test_a_refused_video_submit_is_listed_with_its_cause(self) -> None:
        result = self.submit()
        # Maintainer review, spec change (Project decision 2, p5d-frm): an empty destination in a project is the project's output
        # folder, no longer a refusal. The refused submit here is the project whose folder is gone (the fixture has none on
        # disk): still refused before the ledger, still listed with its cause (was: "No output folder").
        self.assertEqual(result["error"], "Generation submission failed: The project folder was not found")
        jobs = self.shoot_jobs()
        self.assertEqual(len(jobs), 1, jobs)
        job = jobs[0]
        self.assertEqual(job["state"], "refused")  # Changed by w24-rest (maintainer review): refused before sending is not "failed"; still exact
        self.assertEqual(job["raw_state"], "refused")
        self.assertEqual(job["error"], "The project folder was not found")
        self.assertEqual(job["label"], "slow push-in on a white lighthouse")
        self.assertEqual(job["target_id"], "minimax-h3-t2v")
        self.assertIsInstance(job["created_at"], float)
        self.assertEqual(set(job), {"module", "job_id", "state", "raw_state", "label", "target_id",
                                    "created_at", "started_at", "finished_at", "error", "by", "dismissed", "result_name", "reason_code", "workflow_label"})  # lane w14-shell: "<runs on> · <workflow>"  # lane p12-shl  # lane p6-name: the result file name
        self.assertIs(job["dismissed"], False)  # lane p5c-frm (FRM-016): every listed job says whether it was dismissed
        # Another project's list and the scratch list do not show it.
        self.assertEqual(self.shoot_jobs(owner_scope="film_owner:scratch"), [])

    def test_a_failed_ledger_row_lists_its_recorded_cause_not_its_code(self) -> None:
        row = self.stores.video("c-fail", "harbour at dawn", state="queued")
        self.stores.videos.transition(row.studio_job_id, "failed", reason_code="invalid_request")
        listed = {job["label"]: job for job in self.shoot_jobs()}
        self.assertEqual(listed["harbour at dawn"]["error"], "Generation request is invalid")
        self.api._job_cause_note(row.studio_job_id, "keyframe is outside approved roots")
        listed = {job["label"]: job for job in self.shoot_jobs()}
        self.assertEqual(listed["harbour at dawn"]["error"], "keyframe is outside approved roots")

    def test_a_cause_is_never_a_path(self) -> None:
        self.api._job_cause_note("studio:" + "a" * 32, r"C:\Users\artist\secret.mp4 missing")
        self.assertEqual(self.api._job_causes_read(["studio:" + "a" * 32]), {})
