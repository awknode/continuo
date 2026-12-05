"""w41-qwen2 item 2: the Qwen rewriter's system prompts are read from this machine, next to the rewriter checkpoint.

The catalog compiler (image_workflow_contract.compiler) knows the models root and reads the two files named after the
PE checkpoints from ComfyUI's text_encoders folder (also clip/, extra_model_paths, FILM_SUITE_COMFY_MODELS: the
folders GET /models/missing reads), then hands their bytes to the adapter. The adapter keeps a text only when its
sha256 is the pin. Stand-in texts and their hash stand for Qwen's (tests/backend/qwen_pe_stand_in.py).
"""
from __future__ import annotations

import os
from importlib import import_module
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.qwen_pe_stand_in import STAND_IN, sha256, stand_in_bytes

ROOT = repository_root()
T2I = "qwen3.5_9b_qwen_image_2.1_pe_t2i.int8_convrot"
I2I = "qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot"


@pytest.fixture(scope="module")
def contract():
    return load_repository_plugin_api()._image_workflow_module()


@pytest.fixture()
def machine(tmp_path, contract):
    """An empty ComfyUI root of our own; the stand-in hashes are the pin of the package's adapter module."""
    comfy = tmp_path / "ComfyUI"
    (comfy / "models" / "text_encoders").mkdir(parents=True)
    adapter_module = import_module(contract.__package__ + ".qwen_image_workflow_adapter")
    env = {k: v for k, v in os.environ.items() if k != "FILM_SUITE_COMFY_MODELS"}
    env["FILM_SUITE_COMFY_ROOT"] = str(comfy)
    with mock.patch.dict(os.environ, env, clear=True), \
            mock.patch.object(adapter_module, "SYSTEM_PROMPT_SHA256", {t: sha256(s) for t, s in STAND_IN.items()}):
        yield comfy


def request(operation="create", count=0):
    return {"schema": "studio.image-workflow-request/1", "target_id": f"qwen-image-2.1-{operation}-pe-v3-v2",
            "prompt": "a red hat", "controls": {"prompt_enhancer": True, "seed": 3},
            "references": [{"image": f"filmsuite-ref-{i:032x}.png [temp]", "role": "target" if operation == "edit" and i == 0 else "identity"}
                           for i in range(count)]}


def system_prompt(contract, operation="create", count=0):
    graph = contract.compiler(f"qwen-image-2.1-{operation}-pe-v3-v2").compile(request(operation, count))
    return graph["501"]["inputs"]["value"] if graph["513"]["inputs"]["switch"] else None


def test_the_texts_are_read_next_to_the_rewriter_checkpoint(contract, machine):
    folder = machine / "models" / "text_encoders"
    assert system_prompt(contract) is None and system_prompt(contract, "edit", 1) is None
    (folder / f"{T2I}.system_prompt.txt").write_bytes(stand_in_bytes("t2i"))
    assert system_prompt(contract) == STAND_IN["t2i"]
    assert system_prompt(contract, "edit", 1) is None  # each checkpoint has its own text
    (folder / f"{I2I}.system_prompt.txt").write_bytes(stand_in_bytes("edit", crlf=True))  # CRLF accepted
    assert system_prompt(contract, "create", 2) == STAND_IN["edit"] and system_prompt(contract, "edit", 3) == STAND_IN["edit"]


def test_another_text_under_the_name_counts_as_absent(contract, machine):
    folder = machine / "models" / "text_encoders"
    (folder / f"{T2I}.system_prompt.txt").write_bytes(b"# header of ours\n" + stand_in_bytes("t2i"))
    (folder / f"{I2I}.system_prompt.txt").write_bytes(stand_in_bytes("t2i"))  # the t2i text in the edit place
    assert system_prompt(contract) is None and system_prompt(contract, "edit", 1) is None


def test_the_folders_comfyui_reads(contract, machine, tmp_path):
    clip = machine / "models" / "clip"  # ComfyUI's alias folder for text_encoders
    clip.mkdir()
    (clip / f"{T2I}.system_prompt.txt").write_bytes(stand_in_bytes("t2i"))
    assert system_prompt(contract) == STAND_IN["t2i"]
    other = tmp_path / "drive2"
    (other / "te").mkdir(parents=True)
    (other / "te" / f"{I2I}.system_prompt.txt").write_bytes(stand_in_bytes("edit"))
    (machine / "extra_model_paths.yaml").write_text(f"mine:\n  base_path: {other.as_posix()}\n  text_encoders: te\n", encoding="utf-8")
    assert system_prompt(contract, "edit", 1) == STAND_IN["edit"]
    models = tmp_path / "models-only"
    (models / "text_encoders").mkdir(parents=True)
    (models / "text_encoders" / f"{T2I}.system_prompt.txt").write_bytes(b"something else")
    with mock.patch.dict(os.environ, {"FILM_SUITE_COMFY_MODELS": str(models)}):
        assert system_prompt(contract) is None  # the models folder GET /models/missing reads wins, as there


def test_the_reader_reads_one_small_regular_file_only(contract, machine):
    catalog = contract.model_catalog
    folder = machine / "models" / "text_encoders"
    (folder / "big.txt").write_bytes(b"x" * 70_000)
    assert catalog.model_file_bytes("text_encoders", "big.txt", 64 * 1024) is None
    (folder / "dir.txt").mkdir()
    assert catalog.model_file_bytes("text_encoders", "dir.txt", 64 * 1024) is None
    for name in ("../models/text_encoders/big.txt", "sub/x.txt", "..", ""):
        assert catalog.model_file_bytes("text_encoders", name, 64 * 1024) is None
    assert catalog.model_file_bytes("not_a_kind", "big.txt", 64 * 1024) is None
    (folder / "ok.txt").write_bytes(b"ok")
    assert catalog.model_file_bytes("text_encoders", "ok.txt", 64 * 1024) == b"ok"


def test_the_adapter_never_reads_the_disk_for_its_text():
    source = (ROOT / "backend/film-suite/dashboard/generation/qwen_image_workflow_adapter.py").read_text(encoding="utf-8")
    assert "system_prompt.txt" in source and "SYSTEM_PROMPT_FILES" in source
    assert source.count("read_bytes(") == 1  # _read_asset's pinned manifest/graph only
    assert "model_roots" not in source and "comfy_root" not in source and "FILM_SUITE_COMFY" not in source


def test_other_catalog_targets_get_no_system_prompts(contract):
    """Adapters without SYSTEM_PROMPT_FILES keep their factory call unchanged."""
    module = import_module(contract.__package__ + ".catalog_create_workflow_adapter")
    assert not hasattr(module, "SYSTEM_PROMPT_FILES")
    assert type(contract.compiler("anima-turbo-create-v1")).__name__ == "CatalogCreateWorkflowAdapter"
