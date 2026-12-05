"""Lane w14-shell item 3 (GEM-063, GEM-085): /jobs/list labels a job "<runs on> · <workflow>" from the registered
catalogs (no hard-coded model title), so two workflows of one provider read differently and any new workflow is named
by its catalog entry. Reference: Resolve's render queue / Media Encoder name a job by its preset beside its file name."""
from __future__ import annotations

import asyncio
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


def _api():
    return load_repository_plugin_api()


def test_two_workflows_of_one_provider_read_differently():
    api = _api()
    frames = api._job_workflow_label("minimax-h3-t2v")
    refs = api._job_workflow_label("minimax-h3-extend-mctx-v1")
    assert frames.startswith("Local · ") and refs.startswith("Local · ")
    assert frames != refs


def test_labels_come_from_the_catalogs():
    api = _api()
    registry = {t["id"]: (p.get("display_label") or p["label"], t["label"]) for p in api._generation_registry.catalog()["providers"] for t in p["targets"]}
    assert api._job_workflow_label("minimax-h3-t2v") == f"{registry['minimax-h3-t2v'][0]} · {registry['minimax-h3-t2v'][1]}"
    # The image target: the model catalog's family (two variants share the target).
    assert api._job_workflow_label("krea2-turbo-t2i-create") == "Local · Krea 2"
    assert api._job_workflow_label("some-new-workflow-v9") == "some-new-workflow-v9"
    assert api._job_workflow_label(None) is None


def test_jobs_list_answers_workflow_label_per_job():
    api = _api()
    listed = {"schema": "studio.jobs-list/1", "owner_scope": "film_owner:scratch", "jobs": [
        {"module": "shoot", "job_id": "studio:a", "target_id": "minimax-h3-frames-v1", "label": "a prompt", "result_name": "Harbour_video_free_1.mp4"},
        {"module": "image", "job_id": "imgjob_" + "a" * 32, "target_id": None, "label": "b", "result_name": None}], "sources": {}, "counts": {}}

    async def before(_request):
        return listed
    with mock.patch.object(api, "_jobs_list_before_names", before):
        out = asyncio.run(api.jobs_list(api.JobsListRequest(schema="studio.jobs-list/1", owner_scope="film_owner:scratch")))
    assert [job["workflow_label"] for job in out["jobs"]] == [api._job_workflow_label("minimax-h3-frames-v1"), None]
    assert out["jobs"][0]["result_name"] == "Harbour_video_free_1.mp4"
