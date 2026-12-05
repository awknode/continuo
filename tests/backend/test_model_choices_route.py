"""POST /models/choices and the Hermes tool continuo_model_choices: each role of a target with the files that fit it.

The ComfyUI root is a temp folder (FILM_SUITE_COMFY_ROOT) holding synthetic safetensors headers; the engine's loader
lists are a fake object_info. No real model folder, no ComfyUI request.
"""
from __future__ import annotations

import asyncio
import json
import os
import struct
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root

FL2VA = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
TURBO_HYBRID = "10Eros_Max_h3_TURBO-hybrid_beta5_int8.safetensors"
LAYOUT = {"blocks.0.attn.weight": [64, 64], "audio_patch_proj.weight": [32, 16], "final_layer.video_out.weight": [128, 64]}


def write_safetensors(path: Path, tensors: dict[str, list[int]]) -> None:
    raw = json.dumps({name: {"dtype": "F16", "shape": shape, "data_offsets": [0, 0]} for name, shape in tensors.items()}).encode()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<Q", len(raw)) + raw)


def load_tools():
    import importlib.util
    spec = importlib.util.spec_from_file_location("w49_model_choices_agent_tools", repository_root() / "backend/film-suite/agent_tools.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ModelChoicesRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.tools = load_tools()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        root = self.tmp / "ComfyUI"
        models = root / "models"
        second = self.tmp / "second"
        (root).mkdir()
        (root / "extra_model_paths.yaml").write_text(
            f"second:\n  base_path: {second.as_posix()}\n  diffusion_models: diffusion_models\n", encoding="utf-8")
        write_safetensors(models / "diffusion_models" / FL2VA, LAYOUT)
        write_safetensors(second / "diffusion_models" / TURBO_HYBRID, {**LAYOUT, "adaln.extra.weight": [8]})
        write_safetensors(models / "diffusion_models" / "minimax_h3_image_pruned_int8_convrot.safetensors",
                          {"blocks.0.attn.weight": [64, 64], "final_layer.video_out.weight": [96, 64]})
        (models / "diffusion_models" / "community.gguf").write_bytes(b"GGUF" + b"\0" * 32)
        self.engine = {"UNETLoader": ("unet_name", [FL2VA, "engine_only.safetensors"])}
        test = self

        async def object_info(client_self, class_type):
            if class_type not in test.engine:
                raise test.api._comfy_client_module.ComfyClientError("not found", http_status=404)
            field, names = test.engine[class_type]
            return {class_type: {"input": {"required": {field: [list(names)]}}}}

        self.api._model_choice_module.forget_headers()
        for patcher in (mock.patch.dict(os.environ, {"FILM_SUITE_COMFY_ROOT": str(root)}),
                        mock.patch.object(self.api._model_choice_module, "comfy_models", lambda: None),
                        mock.patch.object(self.api._comfy_client_module.ComfyUIClient, "object_info", object_info)):
            patcher.start()
            self.addCleanup(patcher.stop)

    def post(self, body: dict) -> httpx.Response:
        app = FastAPI()
        app.include_router(self.api.router)

        async def go():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post("/models/choices", json=body)
        return asyncio.run(go())

    def role(self, data: dict, role_id: str) -> dict:
        return next(row for row in data["roles"] if row["role"] == role_id)

    def test_each_role_lists_fits_does_not_fit_with_reason_unchecked_and_the_default(self) -> None:
        response = self.post({"target_id": "minimax-h3-frames-v1"})
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data["schema"], "studio.model-choices/1")
        self.assertEqual(data["engine"], "ready")
        self.assertEqual([row["role"] for row in data["roles"]],
                         ["diffusion_model", "text_encoder", "video_vae", "audio_vae", "turbo_lora"])
        unet = self.role(data, "diffusion_model")
        self.assertEqual(unet["default"], FL2VA)
        self.assertTrue(unet["default_present"])
        fits = {row["name"]: row for row in unet["fits"]}
        self.assertEqual(sorted(fits), sorted([FL2VA, TURBO_HYBRID]))  # the hybrid sits only in the second base path
        refused = {row["name"]: row for row in unet["does_not_fit"]}
        reason = refused["minimax_h3_image_pruned_int8_convrot.safetensors"]["reason"]
        self.assertIn("diffusion model", reason)
        self.assertIn("audio_patch_proj.weight", reason)
        self.assertIn("final_layer.video_out.weight is 96x64, the role needs 128x64", reason)
        unchecked = {row["name"]: row for row in unet["unchecked"]}
        self.assertIn("not a safetensors file", unchecked["community.gguf"]["reason"])
        self.assertEqual(unchecked["engine_only.safetensors"]["sources"], ["engine"])
        self.assertFalse(self.role(data, "text_encoder")["default_present"])

    def test_a_turbo_hybrid_carries_a_plain_note_and_nothing_is_switched(self) -> None:
        data = self.post({"target_id": "minimax-h3-frames-v1", "role": "diffusion_model"}).json()
        self.assertEqual([row["role"] for row in data["roles"]], ["diffusion_model"])
        hybrid = next(row for row in data["roles"][0]["fits"] if row["name"] == TURBO_HYBRID)
        self.assertEqual(len(hybrid["notes"]), 1)
        self.assertIn("nothing is switched", hybrid["notes"][0])
        self.assertNotIn("notes", next(row for row in data["roles"][0]["fits"] if row["name"] == FL2VA))

    def test_an_engine_that_does_not_answer_leaves_the_folders(self) -> None:
        async def down(client_self, class_type):
            raise self.api._comfy_client_module.ComfyClientError("down", reason_code="unreachable")
        with mock.patch.object(self.api._comfy_client_module.ComfyUIClient, "object_info", down):
            data = self.post({"target_id": "minimax-h3-frames-v1", "role": "diffusion_model"}).json()
        self.assertEqual(data["engine"], "unreachable")
        names = {row["name"] for group in ("fits", "does_not_fit", "unchecked") for row in data["roles"][0][group]}
        self.assertNotIn("engine_only.safetensors", names)
        self.assertIn(TURBO_HYBRID, names)

    def test_refusals_are_in_words(self) -> None:
        response = self.post({"target_id": "no-such-target"})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "unknown_target")
        self.assertIn("no-such-target", response.json()["error"]["message"])
        response = self.post({"target_id": "minimax-h3-frames-v1", "role": "refiner"})
        self.assertEqual(response.json()["error"]["code"], "unknown_role")
        self.assertIn("diffusion_model", response.json()["error"]["message"])
        response = self.post({"target_id": "minimax-h3-frames-v1", "extra": 1})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "invalid_request")

    def test_hermes_gets_the_same_answer_through_continuo_model_choices(self) -> None:
        names = [row[0] for row in self.tools.ROUTE_TOOLS]
        self.assertEqual(names.count("continuo_model_choices"), 1)
        schema = self.tools.schemas_for(self.api)["continuo_model_choices"]
        self.assertIn("target_id", schema["parameters"]["properties"])
        self.assertIn("fit", schema["description"])
        result = json.loads(asyncio.run(self.tools.handlers_for(self.api)["continuo_model_choices"](
            {"target_id": "minimax-h3-frames-v1", "role": "diffusion_model"})))
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["data"], self.post({"target_id": "minimax-h3-frames-v1", "role": "diffusion_model"}).json())
        refused = json.loads(asyncio.run(self.tools.handlers_for(self.api)["continuo_model_choices"]({"target_id": "no-such-target"})))
        self.assertFalse(refused["ok"])
        self.assertIn("no-such-target", refused["data"]["error"]["message"])


if __name__ == "__main__":
    unittest.main()
