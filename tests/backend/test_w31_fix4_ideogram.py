"""w31-fix4 item 3 (P1 IMG-223): Ideogram 4 from the page.

The page sent the artist's plain words to ideogram4-create-v1, whose prompt node takes a JSON caption
(catalog_create_workflow_adapter: "prompt must be a JSON object"); workflow_1.py swallowed that reason and answered only
"The Image request does not match its descriptor". The refusal now names the reason and the field
(problem_field: prompt), for the page and for Hermes (continuo_image_workflow_submit).
"""
from __future__ import annotations

import asyncio

from tests.backend import test_image_batch_lora as batch


def _post(**over):
    seen = {}

    async def action(scene, run):
        r = await scene.http.post("/projects/image-producer/workflow-submit", json=batch.body(**over))
        seen["status"], seen["body"] = r.status_code, r.json()
    asyncio.run(batch._scene(action))
    return seen["status"], seen["body"]


def test_a_plain_prompt_to_ideogram_4_is_refused_by_name():
    status, body = _post(target_id="ideogram4-create-v1", prompt="a white lighthouse", controls={"seed": 3})
    assert status == 422, body
    error = body["error"]
    assert error["code"] == "invalid_image_request" and error.get("problem_field") == "prompt", error
    assert error["message"] == "Refused: prompt must be a JSON object" and error["reason"] == "prompt must be a JSON object", error


def test_a_control_out_of_range_names_controls():
    status, body = _post(controls={"seed": 3, "prompt_enhancer": "yes"})
    assert status == 422, body
    assert body["error"].get("problem_field") == "controls" and body["error"].get("reason"), body
