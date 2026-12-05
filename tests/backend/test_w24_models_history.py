"""Lane w24-models: projects and history never depend on model files (P0).

Item 1: a stored image job is decoded by shape and integrity only; a model it names may be gone.
Item 2: "available" = ComfyUI's view: its live list, else models/ plus extra_model_paths.yaml.
Item 4: submit with a missing file is the named refusal ``model_file_missing`` (file + folder).
Offline: never contacts ComfyUI.
"""
from __future__ import annotations

import importlib

import pytest

from tests.backend.test_krea2_create_adapter import _PACKAGE_NAME, _load_package

BASIS = {"context_id": "imgctx_" + "1" * 32, "work_id": "imgwork_" + "2" * 32, "basis_kind": "saved_revision",
         "revision_id": "imgrev_" + "3" * 32, "draft_generation": None, "basis_content_sha256": "9" * 64}
POLICY = {"mode": "current", "owner_token": "owner-token", "expected_revision": 0}
MOVED = "kroma-v0.3.1-turbo-opd-int8-convrot.safetensors"
FILES = (("diffusion_models", "krea2_turbo_int8_convrot.safetensors"), ("diffusion_models", MOVED),
         ("text_encoders", "qwen3vl_4b_fp8_scaled.safetensors"), ("vae", "qwen_image_vae.safetensors"),
         ("loras", "style/ink.safetensors"))


@pytest.fixture()
def m(tmp_path, monkeypatch):
    _load_package()
    spec = importlib.import_module(f"{_PACKAGE_NAME}.krea2_render_spec")
    contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")
    store = importlib.import_module(f"{_PACKAGE_NAME}.image_job_store")
    comfy = tmp_path / "ComfyUI"
    for folder, name in FILES:
        path = comfy / "models" / folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x")
    monkeypatch.setattr(spec, "MODEL_ROOT", comfy / "models")
    availability = getattr(spec, "_availability", None)
    if availability is not None:
        availability.forget_live()
        monkeypatch.setattr(availability, "_LIVE", {})
    return spec, contract, store, comfy


def _v2(spec, model=MOVED, loras=()):
    return {**spec.default_spec_v2(5, 1024, 1024), "files": {"diffusion_model": model,
            "text_encoder": "qwen3vl_4b_fp8_scaled.safetensors", "vae": "qwen_image_vae.safetensors"},
            "loras": [{"file": f, "strength": 1.0} for f in loras]}


def test_stored_job_lists_after_its_model_file_moved_away(m, tmp_path):
    """Install 129 defect: one moved model made the job ledger (and every project) unreadable."""
    spec, contract, storemod, comfy = m
    snap = contract.build_snapshot("p", 5, 1024, 1024, BASIS, POLICY, render_spec=_v2(spec, loras=("style/ink.safetensors",)))
    store = storemod.ImageProducerJobStore(tmp_path / "jobs.sqlite3")
    job, _ = store.accept("op-1", snap, client_request_id="op-1")
    store.close()
    (comfy / "models" / "diffusion_models" / MOVED).unlink()
    (comfy / "models" / "loras" / "style" / "ink.safetensors").unlink()
    reopened = storemod.ImageProducerJobStore(tmp_path / "jobs.sqlite3")
    try:
        rows = reopened.list_recent(limit=10)
        assert [r["image_producer_job_id"] for r in rows] == [job["image_producer_job_id"]]
        stored = reopened.get_job(job["image_producer_job_id"])
        assert stored["request_snapshot"]["effective_input"]["render_spec"]["files"]["diffusion_model"] == MOVED
    finally:
        reopened.close()


def test_stored_snapshot_validates_without_files_but_tamper_is_still_refused(m):
    spec, contract, _, comfy = m
    snap = contract.build_snapshot("p", 5, 1024, 1024, BASIS, POLICY, render_spec=_v2(spec))
    for folder, name in FILES:
        (comfy / "models" / folder / name).unlink()
    assert contract.validate_snapshot(snap)  # history: shape + integrity only
    tampered = {**snap, "effective_input": {**snap["effective_input"], "model": "krea2_turbo_int8_convrot.safetensors"}}
    with pytest.raises(contract.ContractError):
        contract.validate_snapshot(tampered)
    bad = {**snap, "effective_input": {**snap["effective_input"], "render_spec": {**_v2(spec), "steps": 0}}}
    with pytest.raises(contract.ContractError):
        contract.validate_snapshot(bad)


def test_new_request_with_missing_file_is_named(m):
    spec, contract, _, comfy = m
    (comfy / "models" / "diffusion_models" / MOVED).unlink()
    with pytest.raises(contract.ContractError) as caught:
        contract.build_snapshot("p", 5, 1024, 1024, BASIS, POLICY, render_spec=_v2(spec))
    assert isinstance(caught.value, contract.ModelFileMissing)
    assert (caught.value.role, caught.value.name, caught.value.folder) == ("diffusion_model", MOVED, "diffusion_models")
    assert spec.missing_files(_v2(spec)) == [{"role": "diffusion_model", "name": MOVED, "folder": "diffusion_models"}]


def test_file_on_another_drive_through_extra_model_paths_counts(m, tmp_path):
    """Install 129: the file lived on another drive through extra_model_paths `moved_to_other`; ComfyUI still loaded it."""
    spec, contract, _, comfy = m
    other = tmp_path / "F" / "models"
    (other / "diffusion_models").mkdir(parents=True)
    (comfy / "models" / "diffusion_models" / MOVED).replace(other / "diffusion_models" / MOVED)
    (comfy / "extra_model_paths.yaml").write_text(
        f"moved_to_other:\n  base_path: {other.as_posix()}\n  diffusion_models: diffusion_models\n", encoding="utf-8")
    assert spec.custom_file_folder("diffusion_model", MOVED) == "diffusion_models"
    assert spec.missing_files(_v2(spec)) == []
    assert contract.build_snapshot("p", 5, 1024, 1024, BASIS, POLICY, render_spec=_v2(spec))


def test_live_engine_list_answers_first_and_is_forgotten_when_the_engine_stops(m):
    spec, _, _, comfy = m
    (comfy / "models" / "diffusion_models" / MOVED).unlink()
    availability = spec._availability
    availability.record_live({"diffusion_models": [MOVED], "loras": ["style\\ink.safetensors"]})
    assert spec.custom_file_folder("diffusion_model", MOVED) == "diffusion_models"
    assert spec.custom_lora_ok("style/ink.safetensors")
    availability.forget_live()
    assert spec.custom_file_folder("diffusion_model", MOVED) is None
    # While the engine's list is fresh it decides: a file only in a folder ComfyUI does not read is not loadable.
    (comfy / "models" / "diffusion_models" / MOVED).write_bytes(b"x")
    availability.record_live({"diffusion_models": []})
    assert spec.custom_file_folder("diffusion_model", MOVED) is None
