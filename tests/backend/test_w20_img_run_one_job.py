"""w20-img IMG-046: Generate x N is ONE job in the Jobs list (page popover and Hermes' continuo_jobs_list).

A run of N pictures is N ledger jobs keyed ``<op>`` and ``<op>:run-<i>`` (producer_1.py, workflow_1.py). The list folds
the members into the row of member 0, the way ComfyUI shows one queue entry for a batch: one row, ``run`` = size and
settled counts, state aggregated over the members.
"""
from __future__ import annotations

from tests.backend import test_jobs_list_route as base


class RunIsOneJobTests(base.JobsListRouteTests):
    def _settle(self, job, state: str) -> None:
        job_id = job["image_producer_job_id"]
        self.stores.images.mark_submitting(job_id)
        self.stores.images.record_submission_attempt(job_id)
        self.stores.images.bind_provider_prompt(job_id, "provider-" + job_id)
        self.stores.images.transition(job_id, "running")
        if state != "running":
            self.stores.images.transition(job_id, state if state != "done" else "ready")

    def test_a_run_of_four_lists_one_image_row(self) -> None:
        members = [self.stores.image("op-run" if i == 0 else f"op-run:run-{i}", "harbour at dawn") for i in range(4)]
        single = self.stores.image("op-single", "lone picture")
        self._settle(members[0], "running")
        jobs = [job for job in self.post(self.body()).json()["jobs"] if job["module"] == "image"]
        self.assertEqual(len(jobs), 2, [j["job_id"] for j in jobs])
        run = next(job for job in jobs if job["job_id"] == members[0]["image_producer_job_id"])
        self.assertEqual(run["state"], "running")
        self.assertEqual(run["run"], {"size": 4, "settled": 0, "failed": 0})
        lone = next(job for job in jobs if job["job_id"] == single["image_producer_job_id"])
        self.assertNotIn("run", lone)

    def test_run_state_is_running_while_any_member_waits(self) -> None:
        members = [self.stores.image("op-b" if i == 0 else f"op-b:run-{i}", "two boats") for i in range(2)]
        self._settle(members[0], "running")
        self.stores.images.transition(members[0]["image_producer_job_id"], "ready")
        jobs = [job for job in self.post(self.body()).json()["jobs"] if job["module"] == "image"]
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]["state"], "running", "member 1 still waits: the run is not done")
        self.assertEqual(jobs[0]["run"], {"size": 2, "settled": 1, "failed": 0})
        self.assertIsNone(jobs[0]["finished_at"])

    def test_run_fails_only_when_every_member_failed(self) -> None:
        members = [self.stores.image("op-f" if i == 0 else f"op-f:run-{i}", "failing run") for i in range(2)]
        self.stores.images.transition(members[0]["image_producer_job_id"], "failed", reason="ComfyUI: out of VRAM")
        jobs = [job for job in self.post(self.body()).json()["jobs"] if job["module"] == "image"]
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]["state"], "running", "one member failed, one waits: the run is still under way")
        self.assertEqual(jobs[0]["run"], {"size": 2, "settled": 1, "failed": 1})
        self.stores.images.transition(members[1]["image_producer_job_id"], "failed", reason="ComfyUI: out of VRAM")
        jobs = [job for job in self.post(self.body()).json()["jobs"] if job["module"] == "image"]
        self.assertEqual(jobs[0]["state"], "failed")
        self.assertEqual(jobs[0]["run"], {"size": 2, "settled": 2, "failed": 2})


def test_one_run_lists_as_one_job_and_stop_stops_every_member():
    """A real workflow-submit with batch 3 is ONE row in /jobs/list; cancelling that row cancels all three members."""
    import asyncio

    from tests.backend import test_image_batch_lora as batch

    async def action(scene, run):
        answer = (await scene.http.post("/projects/image-producer/workflow-submit", json=batch.body(batch=3))).json()
        ids = [job["image_producer_job_id"] for job in answer["run"]["jobs"]]
        listed = (await scene.http.post("/jobs/list", json={"schema": "studio.jobs-list/1", "owner_scope": batch.support.SCOPE})).json()
        rows = [row for row in listed["jobs"] if row["module"] == "image" and row["job_id"] in ids]
        assert [row["job_id"] for row in rows] == [ids[0]], rows  # members 1 and 2 are folded into member 0's row
        assert rows[0]["run"]["size"] == 3
        # The scene's fake engine finishes at the first read: a second run, stopped before any read, proves Stop.
        answer = (await scene.http.post("/projects/image-producer/workflow-submit", json=batch.body(batch=3, operation_id="imgop_" + "d" * 32))).json()
        ids = [job["image_producer_job_id"] for job in answer["run"]["jobs"]]
        stopped = await scene.http.post("/projects/image-producer/cancel", json={
            "schema": "studio.image-producer-operation/1", "kind": "image_producer_cancel",
            "owner_scope": batch.support.SCOPE, "image_producer_job_id": ids[0]})
        assert stopped.status_code == 200, stopped.text
        states = []
        for job_id in ids:
            status = (await scene.http.post("/projects/image-producer/status", json={
                "schema": "studio.image-producer-operation/1", "kind": "image_producer_status",
                "owner_scope": batch.support.SCOPE, "image_producer_job_id": job_id})).json()
            states.append(status["state"])
        assert all(state in ("cancelled", "quarantined") for state in states), states
    asyncio.run(batch._scene(action))
