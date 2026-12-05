"""w20-img MOD-006: every listed Image family's health check passes when its files and nodes are there.

Bench 576677d1 (Harbour copy): Ideogram 4 is listed in the picker but Generate stays disabled ("Model or media not
ready"): workflow-health compiled the page's prose probe "Static check", which the JSON-caption adapter refuses, so the
route answered 422 invalid_image_request. Health checks graph, nodes and files, never the words.
"""
from __future__ import annotations

import asyncio
from unittest import mock

from tests.backend import test_image_batch_lora as batch


def test_ideogram_health_is_not_refused_for_a_prose_probe():
    async def action(scene, run):
        seen = []
        runtime = __import__("importlib").import_module(scene.api._image_contract_module().__package__ + ".image_workflow_runtime")

        async def fake_health(self, compiled):
            seen.append(compiled["prompt"])
            graph = run.compile_request(scene.api._image_workflow_module().compiler(compiled["target_id"]), compiled)
            assert graph
            return {"state": "ready_static", "missing_classes": [], "missing_files": [], "schema_mismatches": [], "inference_tested": False}
        with mock.patch.object(runtime.ImageWorkflowRuntime, "health", fake_health):
            for target in ("ideogram4-create-v1", "anima-turbo-create-v1"):
                r = await scene.http.post("/projects/image-producer/workflow-health", json={
                    "schema": "studio.image-workflow-request/1", "target_id": target,
                    "prompt": "Static check", "controls": {}, "references": []})
                assert r.status_code == 200, (target, r.status_code, r.text)
                assert r.json()["state"] == "ready_static", r.json()
        assert seen[1] == "Static check", seen  # a prose target keeps the sent probe
    asyncio.run(batch._scene(action))
