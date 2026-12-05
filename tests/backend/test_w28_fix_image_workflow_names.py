"""w28-fix item 2a (P2 IMG-218): a catalog workflow run (continuo_image_workflow_submit, and the Image page's
P-H3-Image Generate, which posts the same route) is named and stored exactly like a Krea run (producer_1.py submit):
its rule name is reserved in <project>/naming.json at submit, the submit answers it as ``result_name``, /jobs/list shows
it while it runs with the model's ``model_label``, and Keep writes the picture to <project>/output under that name.
Reference: the hand path, routes/image/producer_1.py (``_image_result_names_reserve`` at submit, lane p6-name).
"""
from __future__ import annotations

import asyncio
import re
from unittest import mock

from tests.backend import test_image_batch_lora as batch

OP = "studio.image-producer-operation/1"


def test_workflow_submit_reserves_the_rule_name_and_keep_writes_it_to_the_output_folder(tmp_path):
    project = tmp_path / "project"
    output = project / "output"
    output.mkdir(parents=True)
    seen = {}

    async def action(scene, run):
        api = scene.api
        with mock.patch.object(api, "_scope_project", return_value=(str(project), "prj_" + "7" * 32, "ProjectA")), \
                mock.patch.object(api, "_project_output_dir", return_value=output):
            answer = (await scene.http.post("/projects/image-producer/workflow-submit", json=batch.body(batch=2))).json()
            ids = [job["image_producer_job_id"] for job in answer["run"]["jobs"]]
            seen["answer"] = answer
            seen["names"] = api._naming.job_names(str(project))
            listed = (await scene.http.post("/jobs/list", json={"schema": "studio.jobs-list/1", "owner_scope": batch.support.SCOPE})).json()
            seen["row"] = next(row for row in listed["jobs"] if row["job_id"] == ids[0])
            for job_id in ids:
                await scene.http.post("/projects/image-producer/status", json={"schema": OP, "kind": "image_producer_status",
                                                                               "owner_scope": batch.support.SCOPE, "image_producer_job_id": job_id})
            kept = (await scene.http.post("/projects/image-producer/keep", json={"schema": OP, "kind": "image_producer_keep", "owner_scope": batch.support.SCOPE,
                                                                                 "image_producer_job_id": ids[0], "name": "Lighthouse"})).json()
            seen["kept"] = kept
            seen["ids"] = ids
    asyncio.run(batch._scene(action))
    answer, names, row, kept, ids = seen["answer"], seen["names"], seen["row"], seen["kept"], seen["ids"]
    assert re.fullmatch(r"ProjectA_image_free_1_\d{8}-\d{6}\.png", answer.get("result_name") or ""), answer
    assert names.get(ids[0]) == answer["result_name"] and re.fullmatch(r"ProjectA_image_free_2_\d{8}-\d{6}\.png", names.get(ids[1]) or ""), names
    assert row["result_name"] == answer["result_name"] and row["model_label"], row
    assert kept.get("file_name") == answer["result_name"], kept
    assert (output / answer["result_name"]).is_file()


def test_the_workflow_route_reserves_like_the_hand_route():
    from tests.backend.helpers import repository_root
    text = (repository_root() / "backend/film-suite/dashboard/routes/image/workflow_1.py").read_text(encoding="utf-8")
    submit = text[text.index("async def image_workflow_submit("):]
    assert "_image_result_names_reserve(" in submit and '"result_name": result_names.get(' in submit
