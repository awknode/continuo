"""Lane w20-dlv item 5 (GEM-056, HER-047, HER-031): the Jobs list Hermes reads (continuo_jobs_list, /jobs/list)
holds the project's Deliver render jobs too, the same rows the Deliver render queue and the Jobs panel show.

Reference: Resolve's Render Queue is the one list of render jobs; the suite's Jobs panel lists every real job of
every page (GEM-056). Before this lane /jobs/list answered Image + Shoot only, so Hermes saw no Deliver job while the
artist's queue held three (HER-047, measured P3 f3: export_queue {jobs: []}).
A Deliver row: module "export", job_id tlexp_..., state in the Jobs vocabulary (waiting -> queued), number, label,
progress, error text + reason_code when failed; path-free. Stop and Render again go through
continuo_timeline_export_cancel / continuo_timeline_export_queue action again with that job_id.
"""
from __future__ import annotations

import copy
import json

import pytest

from tests.backend.test_timeline_export_route import FFMPEG, FFPROBE, _call, _finish, env  # noqa: F401  (module fixture)



def _jobs(env):
    out = _call(env, "continuo_jobs_list", {"schema": "studio.jobs-list/1", "owner_scope": f"film_owner:{env['project_id']}", "limit": 40})
    assert out["http_status"] == 200, out
    return out["data"]


def test_jobs_list_holds_a_done_deliver_job_with_its_number_and_label(env):
    body = copy.deepcopy(env["body"])
    body["document"]["state"]["timelines"][0]["name"] = "Jobs list cut"
    done = _finish(env, _call(env, "continuo_timeline_export", {**body, "kind": "edl", "name": "Jobs-list-cut"})["data"])
    assert done["state"] == "done", done
    listed = _jobs(env)
    assert listed["sources"].get("export") == "ok", listed["sources"]
    row = next((j for j in listed["jobs"] if j["job_id"] == done["job_id"]), None)
    assert row is not None, [j["job_id"] for j in listed["jobs"]]
    assert row["module"] == "export" and row["state"] == "done" and row["raw_state"] == "done"
    assert row["number"] == done["number"] and row["label"] == "Jobs-list-cut · edl" and row["progress"] == 1.0
    assert row["kind"] == "edl" and row["error"] is None and row["reason_code"] is None
    assert str(env["directory"]) not in json.dumps(listed) and env["directory"].as_posix() not in json.dumps(listed)
    assert row["by"] in {"hermes", "artist"}


def test_jobs_list_rows_are_the_render_queue_rows(env):
    queue = _call(env, "continuo_timeline_export_queue", {"project_ref": {"project_id": env["project_id"]}})["data"]["jobs"]
    listed = [j for j in _jobs(env)["jobs"] if j["module"] == "export"]
    assert queue, "no render job in the queue"
    view = {"waiting": "queued", "running": "running", "done": "done", "failed": "failed", "cancelled": "cancelled"}
    assert sorted((j["job_id"], j["number"], j["state"]) for j in listed) == \
        sorted((q["job_id"], q["number"], view[q["state"]]) for q in queue)


def test_a_cancelled_deliver_job_shows_cancelled_and_render_again_lists_the_new_job(env):
    body = copy.deepcopy(env["body"])
    gate = env["api"]._timeline_export_jobs()
    # Hold the queue with a job that waits, so the next real export waits its turn and Stop catches it waiting.
    import threading
    release = threading.Event()
    blocker = gate.start("w20-blocker", "film", lambda r, c: (release.wait(20), {})[1], label="Blocker · film · review", project_id=env["project_id"])
    try:
        waiting = _call(env, "continuo_timeline_export", {**body, "kind": "fcp7", "name": "Stopped-one", "wait_ms": 0})["data"]
        assert waiting["state"] == "waiting", waiting
        stopped = _call(env, "continuo_timeline_export_cancel", {"job_id": waiting["job_id"]})
        assert stopped["http_status"] == 200, stopped
    finally:
        release.set()
    state = _finish(env, _call(env, "continuo_timeline_export_status", {"job_id": waiting["job_id"], "wait_ms": 20000})["data"])
    assert state["state"] == "cancelled", state
    row = next(j for j in _jobs(env)["jobs"] if j["job_id"] == waiting["job_id"])
    assert row["state"] == "cancelled" and row["reason_code"] == "cancelled" and row["error"] == "The export was cancelled.", row
    again = _call(env, "continuo_timeline_export_queue", {"project_ref": {"project_id": env["project_id"]}, "action": "again", "job_id": waiting["job_id"]})["data"]
    assert "error" not in again, again
    new = _finish(env, _call(env, "continuo_timeline_export_status", {"job_id": again["again"], "wait_ms": 20000})["data"])
    assert new["state"] == "done", new
    rows = {j["job_id"]: j for j in _jobs(env)["jobs"]}
    assert rows[again["again"]]["state"] == "done" and rows[again["again"]]["label"] == "Stopped-one · fcp7"
    assert rows[waiting["job_id"]]["state"] == "cancelled"


def test_a_fresh_hermes_process_stops_and_reads_the_apps_running_job_by_job_id_alone(env):
    """Bench finding (w20-dlv): Hermes' tool process had never listed the queue; cancel/status by job_id
    answered job_unknown for the job the app renders. The routes now bind the stores of the recent projects."""
    import sys
    import threading
    env["api"]._timeline_export_package()
    module = sys.modules[type(env["api"]._timeline_export_jobs()).__module__]
    app = module.ExportJobs()  # the artist's app process
    app.claim_slot("w20-app")
    app.restore(env["project_id"], env["directory"] / "state" / "export-queue.json")
    began = threading.Event()

    def work(report, cancelled):
        began.set()
        while not cancelled():
            report(0.2, "rendering")
            threading.Event().wait(0.01)
        raise module.ExportError("cancelled", "The export was cancelled.")

    job = app.start("w20-fresh", "film", work, label="App · film · review", project_id=env["project_id"], request={"kind": "film"})
    assert began.wait(20)
    env["api"]._TIMELINE_EXPORT_STATE.pop("jobs", None)  # Hermes' process: a queue that never looked at the project
    try:
        status = _call(env, "continuo_timeline_export_status", {"job_id": job["job_id"], "wait_ms": 0})
        assert status["http_status"] == 200 and status["data"]["state"] == "running" and status["data"]["number"] == job["number"], status
        env["api"]._TIMELINE_EXPORT_STATE.pop("jobs", None)
        stopped = _call(env, "continuo_timeline_export_cancel", {"job_id": job["job_id"]})
        assert stopped["http_status"] == 200 and stopped["data"]["job_id"] == job["job_id"], stopped
        import asyncio
        assert asyncio.run(app.wait(job["job_id"], 20000))["state"] == "cancelled"
        final = _call(env, "continuo_timeline_export_status", {"job_id": job["job_id"], "wait_ms": 20000})["data"]
        assert final["state"] == "cancelled" and final["error"]["code"] == "cancelled", final
    finally:
        app.cancel(job["job_id"])
