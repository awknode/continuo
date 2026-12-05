"""Lane w45-s4 item 6: fixed refusal sentences whose cause is in scope now name it (s1 report item 3, "Sweep").

- edit_1 ``_edit_engine_unreachable``: "The image engine is not running. Start it and retry." (an instruction, no
  address) -> the engine state's reason (the address asked).
- upscale_1 idempotency conflict: "... Use a new operation id." (an instruction) -> the fact.
- loras_1 / model_files_1: "The image engine does not list this LoRA / model file" -> names the file (and role).
- workflow_1 target_unavailable: "This Image target is not registered" -> names the target and the registered ids.
- comfy_catalog_1 ``_comfy_error``: InvalidRequestError and JobNotFoundError folded into "Generation request is
  invalid", the registry's own text dropped -> a missing job says so.
Never contacts ComfyUI.
"""
from __future__ import annotations

import asyncio
import importlib
import json
import secrets
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture
def api():
    return load_repository_plugin_api()


def body(response):
    return json.loads(response.body)["error"]


def test_engine_unreachable_names_the_address_and_holds_no_instruction(api):
    with mock.patch.object(api._comfy_endpoint_module, "engine_state",
                           return_value={"reachable": False, "address": "127.0.0.1:8188", "tried": ["127.0.0.1:8188"],
                                         "reason": "No ComfyUI answers at 127.0.0.1:8188"}):
        error = body(api._edit_engine_unreachable())
    assert error["code"] == "comfyui_unreachable"
    assert error["message"] == "No ComfyUI answers at 127.0.0.1:8188"


def test_lora_and_model_file_refusals_name_the_file(api):
    async def live_loras(*_a, **_k):
        return ["other.safetensors"]

    async def live_files(*_a, **_k):
        return {"diffusion_model": ["krea2_turbo_int8_convrot.safetensors"], "text_encoder": [], "vae": []}
    with mock.patch.object(api, "_image_live_loras", live_loras), mock.patch.object(api, "_image_lora_catalog", return_value=set()):
        error = body(asyncio.run(api._image_lora_admit({"loras": [{"file": "mine/ink.safetensors", "strength": 1.0}]})))
    assert error["code"] == "lora_unknown"
    assert error["message"] == "The image engine does not list the LoRA mine/ink.safetensors"
    spec = {"schema": "studio.krea2-render-spec/2", "files": {"diffusion_model": "my-own.safetensors"}}
    with mock.patch.object(api, "_image_live_model_files", live_files):
        error = body(asyncio.run(api._image_model_files_admit(spec)))
    assert error["code"] == "model_file_unknown"
    assert error["message"] == "The image engine does not list the diffusion_model file my-own.safetensors"


def test_unregistered_target_names_itself_and_the_registered_ids(api):
    req = api.ImageWorkflowHealthRequest.model_validate({"schema": "studio.image-workflow-request/1", "target_id": "no-such-model",
                                                         "prompt": "x", "controls": {}, "references": []})
    error = body(asyncio.run(api.image_workflow_health(req)))
    assert error["code"] == "target_unavailable"
    assert error["message"].startswith("no-such-model is not a registered Image target (registered: ")
    assert "anima-turbo-create-v1" in error["message"]


def test_comfy_error_names_a_missing_job(api):
    store = api._comfy_job_store_module
    out = api._comfy_error(store.JobNotFoundError(), "Comfy poll failed")
    assert out["error"] == "Comfy poll failed: No job with this id is in the ledger"
    out = api._comfy_error(api._comfy_provider_module.InvalidRequestError(), "Comfy poll failed")
    assert out["error"] == "Comfy poll failed: Generation request is invalid"


def test_upscale_conflict_states_the_fact(api):
    import ast
    from tests.backend.helpers import repository_root
    source = (repository_root() / "backend/film-suite/dashboard/routes/image/upscale_1.py").read_text(encoding="utf-8")
    texts = [n.value for n in ast.walk(ast.parse(source)) if isinstance(n, ast.Constant) and isinstance(n.value, str)]
    assert "This operation id was already used for another upscale" in texts
    assert not any("Use a new operation" in t for t in texts)
