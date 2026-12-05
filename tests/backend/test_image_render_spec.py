"""Offline render-spec and pinned graph regression tests; never contact ComfyUI."""
from __future__ import annotations

import copy
import importlib
import json
import os

import pytest

from tests.backend.test_krea2_create_adapter import _PACKAGE_NAME, _load_package, FakeKreaClient
from tests.backend.helpers import BUILDER_CATALOG_NAME, private_builder_catalog_or_skip


def _lora_catalog_text(specmod) -> str:
    """The LoRA presets are private: the public catalog has none, so these tests read the private overlay or skip."""
    _catalog, folder = private_builder_catalog_or_skip()
    return (folder / BUILDER_CATALOG_NAME).read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def _loaded():
    _load_package()
    return (importlib.import_module(f"{_PACKAGE_NAME}.krea2_render_spec"),
            importlib.import_module(f"{_PACKAGE_NAME}.krea2_create_adapter"),
            importlib.import_module(f"{_PACKAGE_NAME}.image_contract"))


@pytest.fixture
def modules(_loaded, tmp_path, monkeypatch):
    """The modules, with a models folder of placeholder files (presence is all that is read): the session home holds
    only the Krea 2 files (tests/conftest.py FIXTURE_MODELS), so the private catalog's LoRA files get one each here."""
    from tests.conftest import FIXTURE_MODELS
    root = tmp_path / "models"
    names = list(FIXTURE_MODELS)
    folder = None
    try:
        _catalog, folder = private_builder_catalog_or_skip()
    except pytest.skip.Exception:
        pass
    if folder is not None:
        names += ["loras/" + o["file"] for o in json.loads((folder / BUILDER_CATALOG_NAME).read_text(encoding="utf-8"))["options"]
                  if o.get("axis") == "lora" and o.get("file")]
    for rel in names:
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        (root / rel).write_bytes(b"placeholder model file for tests\n")
    monkeypatch.setattr(_loaded[0], "MODEL_ROOT", root, raising=False)
    return _loaded


def test_spec_validation_and_raw_strength(modules):
    specmod, _, _ = modules
    spec = specmod.default_spec(42, 1024, 1024)
    assert specmod.validate_spec(spec) == spec
    bad_cases = ({"steps": 0}, {"cfg": float("nan")}, {"sampler": "unknown"},
                 {"scheduler": "unknown"}, {"batch_size": 2}, {"profile": "unlisted"},
                 {"negative": "unconditional"}, {"width": 1023}, {"seed": True},
                 {"loras": [{"file": "../../evil.safetensors", "strength": 1}]})
    for change in bad_cases:
        with pytest.raises(ValueError):
            specmod.validate_spec({**spec, **change})
    option = next(o for o in json.loads(_lora_catalog_text(specmod))["options"] if o.get("key") == "crt" and o.get("axis") == "lora")
    raw = {**spec, "profile": "raw", "steps": 40, "cfg": 3.5,
           "loras": [{"file": option["file"], "strength": round(option["strength"] * .6, 3)}]}
    assert specmod.validate_spec(raw)["loras"][0]["strength"] == .48
    with pytest.raises(ValueError):
        specmod.validate_spec({**raw, "loras": raw["loras"] * 2})


def test_job_store_persists_effective_spec(modules, tmp_path):
    specmod, _, contract = modules
    storemod = importlib.import_module(f"{_PACKAGE_NAME}.image_job_store")
    path = tmp_path / "jobs.sqlite3"
    store = storemod.ImageProducerJobStore(path)
    basis = {"context_id": "imgctx_" + "1"*32, "work_id": "imgwork_" + "2"*32,
             "basis_kind": "saved_revision", "revision_id": "imgrev_" + "3"*32,
             "draft_generation": None, "basis_content_sha256": "9"*64}
    policy = {"mode": "current", "owner_token": "owner-token", "expected_revision": 0}
    spec = {**specmod.default_spec(42, 1024, 1024), "profile": "raw", "steps": 40,
            "cfg": 3.5, "negative": "blurry anatomy"}
    snapshot = contract.build_snapshot("exact prompt", 42, 1024, 1024, basis, policy, render_spec=spec)
    job, replay = store.accept("render-spec-roundtrip", snapshot, client_request_id="render-spec-roundtrip")
    assert not replay
    store.close()
    reopened = storemod.ImageProducerJobStore(path)
    try:
        saved = reopened.get_job(job["image_producer_job_id"])
        assert saved["request_snapshot"]["effective_input"]["render_spec"] == spec
        assert contract.validate_snapshot(saved["request_snapshot"])
    finally:
        reopened.close()


def test_pinned_compile_is_deterministic_and_legacy_compatible(modules):
    specmod, adaptermod, contract = modules
    adapter = adaptermod.Krea2CreateAdapter(FakeKreaClient())
    options = [o for o in json.loads(_lora_catalog_text(specmod))["options"] if o.get("axis") == "lora" and o.get("file")][:2]
    base = specmod.default_spec(11, 1024, 1024)
    base["loras"] = [{"file": option["file"], "strength": option["strength"]} for option in options]
    for profile in ("turbo", "raw"):
        spec = copy.deepcopy(base)
        if profile == "raw":
            spec.update(profile="raw", steps=40, cfg=3.5, negative="blurry anatomy")
            spec["loras"] = [{**item, "strength": round(item["strength"] * .6, 3)} for item in spec["loras"]]
        graph = adapter.compile_render_spec(spec, "literal prompt")
        assert json.dumps(graph, sort_keys=True, ensure_ascii=False) == json.dumps(adapter.compile_render_spec(spec, "literal prompt"), sort_keys=True, ensure_ascii=False)
        assert graph["400"]["inputs"]["model"] == ["289", 0]
        assert graph["401"]["inputs"]["model"] == ["400", 0]
        assert graph["38"]["inputs"]["model"] == ["401", 0]
        # ComfyUI lists LoRAs with the host separator (krea2\x.safetensors on
        # Windows); the spec keeps the portable "/" form.
        assert graph["400"]["inputs"]["lora_name"] == options[0]["file"].replace("/", os.sep)
        assert spec["loras"][0]["file"] == options[0]["file"]
        assert graph["38"]["inputs"]["steps"] == (40 if profile == "raw" else 8)
        assert graph["289"]["inputs"]["unet_name"] == specmod.MODELS[profile]
        if profile == "raw":
            assert graph["300"]["inputs"]["text"] == "blurry anatomy"
            assert graph["38"]["inputs"]["negative"] == ["300", 0]
        else:
            assert graph["38"]["inputs"]["negative"] == ["36", 0]
    basis = {"context_id": "imgctx_" + "1"*32, "work_id": "imgwork_" + "2"*32,
             "basis_kind": "saved_revision", "revision_id": "imgrev_" + "3"*32,
             "draft_generation": None, "basis_content_sha256": "9"*64}
    policy = {"mode": "current", "owner_token": "owner-token", "expected_revision": 0}
    legacy = contract.build_snapshot("hello", 11, 1024, 1024, basis, policy)
    assert contract.validate_snapshot(legacy)
    assert "render_spec" not in legacy["effective_input"]
    snapshot = contract.build_snapshot("hello", 11, 1024, 1024, basis, policy, render_spec=base)
    assert contract.validate_snapshot(snapshot)
    assert snapshot["effective_input"]["render_spec"] == base
    assert adapter.compile_graph(snapshot)["38"]["inputs"]["model"] == ["401", 0]
    with pytest.raises(contract.ContractError):
        contract.validate_snapshot({**snapshot, "effective_input": {**snapshot["effective_input"], "steps": 99}})


def test_more_than_four_loras_chain_one_native_loader_each(modules):
    """E6: no creative LoRA limit; each LoRA is one LoraLoaderModelOnly in order."""
    specmod, adaptermod, _contract = modules
    adapter = adaptermod.Krea2CreateAdapter(FakeKreaClient())
    files = [o["file"] for o in json.loads(_lora_catalog_text(specmod))["options"] if o.get("axis") == "lora" and o.get("file")]
    assert len(files) >= 6
    for profile in ("turbo", "raw"):
        spec = specmod.default_spec(11, 1024, 1024)
        if profile == "raw":
            spec.update(profile="raw", steps=40, cfg=3.5)
        spec["loras"] = [{"file": name, "strength": 0.5} for name in files[:6]]
        graph = adapter.compile_render_spec(spec, "p")
        ids = [str(400 + i) for i in range(6)]
        assert [graph[i]["class_type"] for i in ids] == ["LoraLoaderModelOnly"] * 6
        assert graph["400"]["inputs"]["model"] == ["289", 0]
        assert all(graph[ids[i]]["inputs"]["model"] == [ids[i - 1], 0] for i in range(1, 6))
        assert graph["38"]["inputs"]["model"] == ["405", 0]
        assert "406" not in graph
    over = specmod.default_spec(11, 1024, 1024)
    over["loras"] = [{"file": f"krea2/x{i}.safetensors", "strength": 1} for i in range(specmod.LORA_MAX + 1)]
    with pytest.raises(ValueError):
        specmod.validate_spec(over)
