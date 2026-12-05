"""Package 1 part B: Krea 2 Turbo/Raw take their file roles and Turbo preset
from the model catalog (single source) while persisted bytes stay stable.

The recorded snapshots below were produced by the unchanged contract at
cda1ddf (scratch recorder pkg1_record_snapshots.py).  The job store
re-validates EVERY persisted row on each accept, so any byte drift here would
block all Image submits with ``image_state_unavailable``.
"""
from __future__ import annotations

import functools
import hashlib
import importlib
import json

import pytest

from tests.backend.test_krea2_create_adapter import _PACKAGE_NAME, _load_package

_HASHES = {"api_graph_sha256": "67cafc4d0cf88cf29d3b992d20455e63788307e32d846b581944a4e87892a02a",
           "capability_manifest_sha256": "a8f8915e222f847f87734c72b36b9697b450e96ec5200b8321cffb211670e423"}
_CTX = ('"attach_policy":{"expected_revision":0,"mode":"current","owner_token":"owner-token"},'
        '"capability_manifest_sha256":"a8f8915e222f847f87734c72b36b9697b450e96ec5200b8321cffb211670e423",'
        '"context_basis":{"basis_content_sha256":"' + "9" * 64 + '","basis_kind":"saved_revision",'
        '"context_id":"imgctx_' + "1" * 32 + '","draft_generation":null,"revision_id":"imgrev_' + "3" * 32 + '",'
        '"work_id":"imgwork_' + "2" * 32 + '"},')
_HEAD = ('{"api_graph_sha256":"67cafc4d0cf88cf29d3b992d20455e63788307e32d846b581944a4e87892a02a",'
         '"artist_input":{"height":1024,"prompt":"hello","seed":11,"width":1024},' + _CTX)
_TAIL = '"operation":"create","target_id":"krea2-turbo-t2i-create"}'
RECORDED = {
    # Pre-render-spec rows: no render_spec, integer cfg/denoise.
    "legacy": (_HEAD + '"effective_input":{"batch":1,"cfg":1,"denoise":1,"encoder":"qwen3vl_4b_fp8_scaled.safetensors",'
               '"model":"krea2_turbo_int8_convrot.safetensors","sampler":"euler","scheduler":"simple","steps":8,'
               '"vae":"qwen_image_vae.safetensors"},' + _TAIL,
               "fdb983a383c36ad64bfd0f69e32062fec9a16dc205a067ffc4a8ee1f51d4edc2"),
    "turbo": (_HEAD + '"effective_input":{"batch":1,"cfg":1.0,"denoise":1,"encoder":"qwen3vl_4b_fp8_scaled.safetensors",'
              '"model":"krea2_turbo_int8_convrot.safetensors","render_spec":{"batch_size":1,"cfg":1.0,"height":1024,'
              '"loras":[],"negative":"","profile":"turbo","sampler":"euler","scheduler":"simple",'
              '"schema":"studio.krea2-render-spec/1","seed":11,"steps":8,"width":1024},"sampler":"euler",'
              '"scheduler":"simple","steps":8,"vae":"qwen_image_vae.safetensors"},' + _TAIL,
              "c650cc2b4c229b576751fa7bb69f5d78a3c2d1383c370af19eddf8f8e30a538e"),
    "raw": (_HEAD + '"effective_input":{"batch":1,"cfg":3.5,"denoise":1,"encoder":"qwen3vl_4b_fp8_scaled.safetensors",'
            '"model":"krea2_raw_int8_convrot.safetensors","render_spec":{"batch_size":1,"cfg":3.5,"height":1024,'
            '"loras":[],"negative":"blurry","profile":"raw","sampler":"euler","scheduler":"simple",'
            '"schema":"studio.krea2-render-spec/1","seed":11,"steps":40,"width":1024},"sampler":"euler",'
            '"scheduler":"simple","steps":40,"vae":"qwen_image_vae.safetensors"},' + _TAIL,
            "5c5f0b7a490caf1fe99e77f75c8599f2625c40d250302213fa82e8efb7869484"),
}
BASIS = {"context_id": "imgctx_" + "1" * 32, "work_id": "imgwork_" + "2" * 32, "basis_kind": "saved_revision",
         "revision_id": "imgrev_" + "3" * 32, "draft_generation": None, "basis_content_sha256": "9" * 64}
POLICY = {"mode": "current", "owner_token": "owner-token", "expected_revision": 0}


@pytest.fixture(scope="module")
def mods():
    _load_package()
    return {name: importlib.import_module(f"{_PACKAGE_NAME}.{name}")
            for name in ("krea2_render_spec", "image_contract", "krea2_create_adapter", "model_catalog")}


@pytest.fixture()
def offline_models(mods, tmp_path, monkeypatch):
    """validate_spec checks that the model file is installed: use a tmp tree."""
    for name in ("krea2_turbo_int8_convrot.safetensors", "krea2_raw_int8_convrot.safetensors"):
        (tmp_path / "diffusion_models").mkdir(exist_ok=True)
        (tmp_path / "diffusion_models" / name).write_bytes(b"x")
    spec = mods["krea2_render_spec"]
    monkeypatch.setattr(spec, "validate_spec", functools.partial(spec.validate_spec, model_root=tmp_path))
    return tmp_path


def test_recorded_fixture_integrity():
    for label, (text, digest) in RECORDED.items():
        assert hashlib.sha256(text.encode("utf-8")).hexdigest() == digest, label


@pytest.mark.parametrize("label", ["legacy", "turbo", "raw"])
def test_recorded_snapshots_still_validate_byte_identically(mods, offline_models, label):
    text, _digest = RECORDED[label]
    contract = mods["image_contract"]
    assert contract.validate_snapshot(json.loads(text)) == text.encode("utf-8")


def test_rebuilt_snapshots_are_byte_identical(mods, offline_models):
    contract, spec = mods["image_contract"], mods["krea2_render_spec"]
    legacy = contract.build_snapshot("hello", 11, 1024, 1024, BASIS, POLICY)
    assert contract.canonical_bytes(legacy) == RECORDED["legacy"][0].encode("utf-8")
    turbo = contract.build_snapshot("hello", 11, 1024, 1024, BASIS, POLICY, render_spec=spec.default_spec(11, 1024, 1024))
    assert contract.canonical_bytes(turbo) == RECORDED["turbo"][0].encode("utf-8")
    raw_spec = {**spec.default_spec(11, 1024, 1024), "profile": "raw", "steps": 40, "cfg": 3.5, "negative": "blurry"}
    raw = contract.build_snapshot("hello", 11, 1024, 1024, BASIS, POLICY, render_spec=raw_spec)
    assert contract.canonical_bytes(raw) == RECORDED["raw"][0].encode("utf-8")


def test_default_spec_bytes_unchanged(mods):
    spec = mods["krea2_render_spec"]
    assert json.dumps(spec.default_spec(7, 1024, 768), sort_keys=True, separators=(",", ":")) == (
        '{"batch_size":1,"cfg":1.0,"height":768,"loras":[],"negative":"","profile":"turbo","sampler":"euler",'
        '"scheduler":"simple","schema":"studio.krea2-render-spec/1","seed":7,"steps":8,"width":1024}')


def test_krea_values_are_sourced_from_the_catalog(mods, monkeypatch):
    spec, contract, adapter, mc = (mods[k] for k in ("krea2_render_spec", "image_contract", "krea2_create_adapter", "model_catalog"))
    turbo, raw = mc.krea_profile("turbo"), mc.krea_profile("raw")
    # Single source: the render spec's model table IS the catalog projection.
    assert spec.MODELS == {"turbo": turbo["model"], "raw": raw["model"]}
    assert spec.KREA_FILES == {"encoder": turbo["encoder"], "vae": turbo["vae"]}
    default = spec.default_spec(1, 1024, 1024)
    assert {k: default[k] for k in ("steps", "cfg", "sampler", "scheduler")} == turbo["preset"]
    # Pinned graph assertions name the same files the catalog lists.
    assert adapter._MODEL_ASSERTIONS == {
        "/289/inputs/unet_name": turbo["model"],
        "/291/inputs/clip_name": turbo["encoder"],
        "/292/inputs/vae_name": turbo["vae"],
    }
    models = contract.build_capability()["models"]
    assert (models["diffusion_model"]["filename"], models["text_encoder"]["filename"], models["vae"]["filename"]) == (
        turbo["model"], turbo["encoder"], turbo["vae"])
    # The pinned Turbo graph's fixed sampler values equal the catalog preset.
    fixed = adapter._FIXED_ASSERTIONS
    assert (fixed["/38/inputs/steps"], fixed["/38/inputs/cfg"], fixed["/38/inputs/sampler_name"], fixed["/38/inputs/scheduler"]) == (
        turbo["preset"]["steps"], turbo["preset"]["cfg"], turbo["preset"]["sampler"], turbo["preset"]["scheduler"])
    assert type(fixed["/38/inputs/cfg"]) is type(turbo["preset"]["cfg"]) is float


def test_raw_catalog_preset_is_documented_not_applied(mods):
    """Raw 52/3.5 is the official preset; no backend default consumes it yet
    (the renderer seeds Raw itself).  Package 2 reads presets from
    POST /models/catalog; changing a backend default here would not change any
    persisted byte but would change behaviour without a UI to show it."""
    mc = mods["model_catalog"]
    assert mc.krea_profile("raw")["preset"] == {"steps": 52, "cfg": 3.5}
    spec = mods["krea2_render_spec"]
    assert spec.default_spec(1, 1024, 1024)["profile"] == "turbo"


def test_catalog_suite_targets_point_to_the_live_target(mods):
    contract, mc = mods["image_contract"], mods["model_catalog"]
    catalog = mc.load_catalog()
    for variant_id in ("turbo", "raw"):
        assert mc.find_variant(catalog, "krea2", variant_id)["suite_targets"] == [contract.TARGET_ID]


def test_render_spec_still_loads_standalone_like_the_agent_tool():
    """backend/film-suite/__init__.py (_render_spec_choices) executes
    krea2_render_spec.py as a top-level module with no parent package."""
    import importlib.util
    import sys
    from tests.backend.helpers import repository_root

    path = repository_root() / "backend" / "film-suite" / "dashboard" / "generation" / "krea2_render_spec.py"
    spec = importlib.util.spec_from_file_location("film_suite_agent_krea2_render_spec_test", path)
    module = importlib.util.module_from_spec(spec)
    before = set(sys.modules)
    spec.loader.exec_module(module)
    assert "euler" in module.SAMPLERS and module.MODELS["raw"] == "krea2_raw_int8_convrot.safetensors"
    assert module.default_spec(1, 1024, 1024)["cfg"] == 1.0
    assert not {name for name in set(sys.modules) - before if "model_catalog" in name}
