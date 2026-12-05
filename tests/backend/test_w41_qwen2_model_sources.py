"""w41-qwen2 item 4: the Qwen rewriter's two system prompts are listed like model files, as optional ones.

workflows/model-sources.json names both texts for the two Qwen catalog targets (create/edit pe-v3-v2) with folder,
sha256 and byte size of Qwen's file, the sha256 of the text the adapter pins, repo, licence and a null url with its
reason. GET /models/missing (continuo_models_missing) shows each as absent, wrong_hash (another text) or not at all
(present; a CRLF copy is the same text, as the adapter reads it), marked optional.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.qwen_pe_stand_in import OFFICIAL_SHA256, STAND_IN, sha256, stand_in_bytes

ROOT = repository_root()
TARGETS = ("qwen-image-2.1-create-pe-v3-v2", "qwen-image-2.1-edit-pe-v3-v2")
FILES = {"t2i": "qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot.system_prompt.txt",
         "edit": "qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.system_prompt.txt"}
QWEN_FILE = {"t2i": ("a77c9a06c59b120741141d9514b95682bb8761d02bec49ca61def7b2b3d9fb99", 10045),
             "edit": ("e378fea686a1431581ba4c654d332ae96adad633f144ae738ec8ce9c4fd66439", 18344)}


def _sources():
    return json.loads((ROOT / "workflows/model-sources.json").read_text(encoding="utf-8"))


def _get(api, workflow):
    app = FastAPI()
    app.include_router(api.router)

    async def call():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
            return await client.get("/models/missing", params={"workflow": workflow})
    return asyncio.run(call())


def test_both_texts_are_listed_for_both_targets_as_optional_model_files():
    adapter = importlib.util.spec_from_file_location("w41_qwen2_sources_adapter",
                                                     ROOT / "backend/film-suite/dashboard/generation/qwen_image_workflow_adapter.py")
    module = importlib.util.module_from_spec(adapter)
    adapter.loader.exec_module(module)
    sources = _sources()
    for task, name in FILES.items():
        assert module.SYSTEM_PROMPT_FILES[task] == name
        entry = sources["models"][f"text_encoders/{name}"]
        assert (entry["name"], entry["folder"], entry["optional"]) == (name, "text_encoders", True)
        assert (entry["sha256"], entry["bytes"]) == QWEN_FILE[task]
        assert entry["text_sha256"] == module.SYSTEM_PROMPT_SHA256[task] == OFFICIAL_SHA256[task]
        assert entry["repo"] == ("Qwen/Qwen-Image-2.1-PE-T2I" if task == "t2i" else "Qwen/Qwen-Image-2.1-PE-I2I")
        assert entry["license"] == "qwen-research" and entry["gated"] is False
        assert entry["url"] is None and "No download url whose content hash equals this sha256" in entry["reason"]
        for target in TARGETS:
            assert f"text_encoders/{name}" in sources["workflows"][target]["models"]
    assert all(f"text_encoders/{n}" not in sources["workflows"]["qwen-image-2.1-edit-pe-v3"]["models"] for n in FILES.values())


def test_models_missing_names_them_optional_and_matches_them_as_the_adapter_does(tmp_path):
    api = load_repository_plugin_api()
    models = tmp_path / "models"
    (models / "text_encoders").mkdir(parents=True)
    sources = _sources()
    for task, name in FILES.items():  # the stand-in texts stand for Qwen's
        sources["models"][f"text_encoders/{name}"].update(text_sha256=sha256(STAND_IN[task]))
    path = tmp_path / "model-sources.json"
    path.write_text(json.dumps(sources), encoding="utf-8")
    env = {**os.environ, "FILM_SUITE_COMFY_MODELS": str(models)}
    with mock.patch.object(api, "_MODEL_SOURCES_PATH", path), mock.patch.dict(os.environ, env), \
            mock.patch.object(api, "_model_hash_cache_path", return_value=tmp_path / "hashes.json"), \
            mock.patch.object(api._comfy_endpoint_module, "engine_state", return_value={"state": "down"}):
        def rows(target):
            answer = _get(api, target)
            assert answer.status_code == 200, answer.text
            return {r["name"]: r for r in answer.json()["workflows"][target]["missing"] if r["name"] in FILES.values()}
        for target in TARGETS:
            absent = rows(target)
            assert {n: (r["state"], r.get("optional")) for n, r in absent.items()} == {n: ("absent", True) for n in FILES.values()}
            assert absent[FILES["t2i"]]["reason"].startswith("Qwen's official system prompt")
        (models / "text_encoders" / FILES["t2i"]).write_bytes(stand_in_bytes("t2i", crlf=True))
        (models / "text_encoders" / FILES["edit"]).write_bytes(b"# header of ours\n" + stand_in_bytes("edit"))
        for target in TARGETS:
            state = {n: r["state"] for n, r in rows(target).items()}
            assert state == {FILES["edit"]: "wrong_hash"}
        (models / "text_encoders" / FILES["edit"]).write_bytes(stand_in_bytes("edit", trailing_newline=False))
        for target in TARGETS:
            assert rows(target) == {}
        weights = [r for r in _get(api, TARGETS[0]).json()["workflows"][TARGETS[0]]["missing"] if r["name"].endswith(".safetensors")]
        assert weights and all("optional" not in r for r in weights)  # weights keep their row shape
