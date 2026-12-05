"""Krea render spec v2 (masterplan package 2): additive, v1 byte-stable.

v2 adds an explicit model file per role, 1-8 pictures per run (each picture
is its own ledger job on the unchanged single-image publication seam) and
free size within 512..2048 / step 16 / <= 4 MP.  Offline: never contacts
ComfyUI.  Legacy hashes below were recorded at e70424d before any v2 code.
"""
from __future__ import annotations

import copy
import hashlib
import importlib
import json

import pytest

from tests.backend.test_krea2_create_adapter import _PACKAGE_NAME, _load_package, FakeKreaClient

BASIS = {"context_id": "imgctx_" + "1" * 32, "work_id": "imgwork_" + "2" * 32, "basis_kind": "saved_revision",
         "revision_id": "imgrev_" + "3" * 32, "draft_generation": None, "basis_content_sha256": "9" * 64}
POLICY = {"mode": "current", "owner_token": "owner-token", "expected_revision": 0}

# (snapshot canonical sha256, compiled graph sha256) recorded at e70424d.
# Snapshot digests carry the Krea create capability manifest pin; re-recorded when that pin changed (the graphs
# are unchanged). Jobs persisted under the earlier pin decode through workflow_pin_history.v1.json.
LEGACY = {
    "none": ("d9a7858f6472dc22ccd700bac0049283e87db15f4ee3774bcd43060b004a3423",
             "0f0a5a651d2a14f4bd624f2b613cdc121a4e14fb77e589a936cb17a990247703"),
    "turbo_default": ("5712d6d48a502ab6fe448183675a923f3f6f5f7207eca57691e9ec13241c3ce0",
                      "0f0a5a651d2a14f4bd624f2b613cdc121a4e14fb77e589a936cb17a990247703"),
    "raw": ("3216c547bdad40fa56ecc2997f1474c2b21e7e154912251729e1ca60dffd54ec",
            "0263d8bc0f74e2c08c9398dd555d6f439e46dab1f19b18ee96121d3475a07bd7"),
    "turbo_cfg_int": ("0ae59bd407e93674981adfdb3dd08fe89d28c47c6274323c002010a52c8d7453",
                      "1c726b8f8aea897d71c39e4da6903930b0dca282efe71d287b31299102649400"),
}


@pytest.fixture(scope="module")
def m():
    _load_package()
    spec = importlib.import_module(f"{_PACKAGE_NAME}.krea2_render_spec")
    adapter = importlib.import_module(f"{_PACKAGE_NAME}.krea2_create_adapter")
    contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")
    store = importlib.import_module(f"{_PACKAGE_NAME}.image_job_store")
    return spec, adapter, contract, store


def _installed(spec, *names):
    root = spec.MODEL_ROOT
    return all((root / folder / name).is_file() for folder, name in names)


def _need_models(spec):
    if not _installed(spec, ("diffusion_models", "krea2_turbo_int8_convrot.safetensors"),
                      ("diffusion_models", "krea2_raw_int8_convrot.safetensors"),
                      ("text_encoders", "qwen3vl_4b_fp8_scaled.safetensors"), ("vae", "qwen_image_vae.safetensors")):
        pytest.skip("Krea model files are not on this machine")


def _legacy_cases(spec):
    return {
        "none": None,
        "turbo_default": spec.default_spec(42, 1024, 1024),
        "raw": {**spec.default_spec(7, 832, 1216), "profile": "raw", "steps": 40, "cfg": 3.5, "negative": "blurry"},
        "turbo_cfg_int": {**spec.default_spec(5, 1024, 768), "cfg": 1, "steps": 10},
    }


def _graph_hash(graph):
    return hashlib.sha256(json.dumps(graph, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _catalog_presets(variant_id):
    mc = importlib.import_module(f"{_PACKAGE_NAME}.model_catalog")
    family = next(f for f in mc.load_catalog()["families"] if f["id"] == "krea2")
    return {p["id"]: p for p in next(v for v in family["variants"] if v["id"] == variant_id)["presets"]}


def _apply(spec, base, values):
    """What applying a preset means for a render spec: its keys replace the same keys, nothing else is added."""
    assert set(values) <= set(base), set(values) - set(base)
    return {**base, **values}


def test_official_turbo_preset_applies_validates_and_compiles(m):
    """w41-img-a F2: "Official Turbo" sent cfg 0.0 (refused: 0.1 <= cfg <= 20) and a mu key no Krea graph takes.
    Krea's cfg 0 (guidance off) is ComfyUI 1.0; mu 1.15 is ComfyUI's fixed Krea 2 shift, not a control."""
    spec, adaptermod, contract, _ = m
    _need_models(spec)
    official = _catalog_presets("turbo")["official"]
    assert official["values"] == {"cfg": 1.0}
    assert official["source"] == "Krea cfg 0 = ComfyUI 1.0; mu 1.15 is ComfyUI's fixed Krea 2 shift"
    rs = _apply(spec, spec.default_spec_v2(21, 1024, 1024, "turbo"), official["values"])
    assert spec.validate_spec(rs) == rs
    snap = contract.build_snapshot("p", 21, 1024, 1024, BASIS, POLICY, render_spec=rs)
    graph = adaptermod.Krea2CreateAdapter(FakeKreaClient()).compile_graph(snap)
    assert graph["38"]["inputs"]["cfg"] == 1.0 and graph["38"]["inputs"]["steps"] == 8


def test_recorded_legacy_snapshots_and_graphs_are_byte_identical(m):
    spec, adaptermod, contract, _ = m
    _need_models(spec)
    adapter = adaptermod.Krea2CreateAdapter(FakeKreaClient())
    for name, rs in _legacy_cases(spec).items():
        a = rs or {"seed": 42, "width": 1024, "height": 1024}
        snap = contract.build_snapshot("exact prompt", a["seed"], a["width"], a["height"], BASIS, POLICY, render_spec=rs)
        assert hashlib.sha256(contract.canonical_bytes(snap)).hexdigest() == LEGACY[name][0], name
        assert _graph_hash(adapter.compile_graph(snap)) == LEGACY[name][1], name
        assert contract.validate_snapshot(snap)


def test_v1_still_refuses_batch_and_v2_fields(m):
    spec, *_ = m
    base = spec.default_spec(1, 1024, 1024)
    for change in ({"batch_size": 2}, {"files": {}}, {"batch_index": 0}):
        with pytest.raises(ValueError):
            spec.validate_spec({**base, **change})


def test_file_choices_come_from_the_catalog(m):
    spec, *_ = m
    choices = spec.v2_file_choices()
    names = [item["name"] for item in choices["diffusion_model"]]
    assert names == ["krea2_turbo_int8_convrot.safetensors", "krea2_raw_int8_convrot.safetensors"]
    assert [i["variant"] for i in choices["diffusion_model"]] == ["turbo", "raw"]
    assert [i["name"] for i in choices["text_encoder"]] == ["qwen3vl_4b_fp8_scaled.safetensors"]
    assert [i["name"] for i in choices["vae"]] == ["qwen_image_vae.safetensors"]


def test_v2_validation_bounds(m):
    spec, *_ = m
    _need_models(spec)
    good = {**spec.default_spec_v2(9, 1024, 1024), "batch_size": 8, "batch_index": 7}
    assert spec.validate_spec(good) == good
    # Raw preset over the Turbo file (files are the artist's choice).
    raw_on_turbo = {**spec.default_spec_v2(9, 832, 1216, "raw"), "files": dict(good["files"])}
    assert spec.validate_spec(raw_on_turbo)["files"]["diffusion_model"] == "krea2_turbo_int8_convrot.safetensors"
    assert spec.validate_spec({**good, "width": 2048, "height": 2048})  # exactly 4 MP
    bad = ({"batch_size": 0}, {"batch_size": 9}, {"batch_size": True}, {"batch_index": 8}, {"batch_index": -1},
           {"width": 496}, {"width": 2064}, {"width": 1000}, {"height": 2050}, {"width": 2048, "height": 2064},
           {"files": {**good["files"], "diffusion_model": "../evil.safetensors"}},
           # WP6 M2: an installed non-catalog file is now the artist's choice (live-list
           # admission is the route's job); a name not installed for the role stays refused.
           {"files": {**good["files"], "diffusion_model": "not-installed-anywhere.safetensors"}},
           {"files": {**good["files"], "vae": "krea2_turbo_int8_convrot.safetensors"}},
           {"files": {"diffusion_model": good["files"]["diffusion_model"]}},
           {"steps": 0}, {"cfg": float("nan")}, {"sampler": "nope"}, {"profile": "x"}, {"extra": 1})
    for change in bad:
        with pytest.raises(ValueError):
            spec.validate_spec({**good, **change})
    no_files = {k: v for k, v in good.items() if k != "files"}
    with pytest.raises(ValueError):
        spec.validate_spec(no_files)


def test_v2_missing_file_on_disk_is_refused(m, tmp_path):
    spec, *_ = m
    good = spec.default_spec_v2(9, 1024, 1024)
    with pytest.raises(ValueError):
        spec.validate_spec(good, model_root=tmp_path)
    for folder, name in (("diffusion_models", "krea2_turbo_int8_convrot.safetensors"),
                         ("text_encoders", "qwen3vl_4b_fp8_scaled.safetensors")):
        (tmp_path / folder).mkdir(parents=True, exist_ok=True)
        (tmp_path / folder / name).write_bytes(b"x")
    with pytest.raises(ValueError, match="vae"):
        spec.validate_spec(good, model_root=tmp_path)
    (tmp_path / "vae").mkdir()
    (tmp_path / "vae" / "qwen_image_vae.safetensors").write_bytes(b"x")
    assert spec.validate_spec(good, model_root=tmp_path) == good


def test_run_members_have_own_seed_and_index(m):
    spec, *_ = m
    run = {**spec.default_spec_v2(18_446_744_073_709_551_614, 1024, 1024), "batch_size": 3}
    members = [spec.run_member_spec(run, i) for i in range(3)]
    assert [x["seed"] for x in members] == [18_446_744_073_709_551_614, 18_446_744_073_709_551_615, 0]
    assert [x["batch_index"] for x in members] == [0, 1, 2]
    with pytest.raises(ValueError):
        spec.run_member_spec(run, 3)
    with pytest.raises(ValueError):
        spec.run_member_spec(spec.default_spec(1, 1024, 1024), 0)


def test_v2_snapshot_and_compile_change_only_declared_pointers(m):
    spec, adaptermod, contract, _ = m
    _need_models(spec)
    adapter = adaptermod.Krea2CreateAdapter(FakeKreaClient())
    v1 = {**spec.default_spec(11, 1216, 832), "profile": "raw", "steps": 30, "cfg": 3.0}
    v1_graph = adapter.compile_graph(contract.build_snapshot("p", 11, 1216, 832, BASIS, POLICY, render_spec=v1))
    v2 = {**v1, "schema": spec.SCHEMA_V2, "batch_size": 4, "batch_index": 2,
          "files": {"diffusion_model": "krea2_turbo_int8_convrot.safetensors",
                    "text_encoder": "qwen3vl_4b_fp8_scaled.safetensors", "vae": "qwen_image_vae.safetensors"}}
    snap = contract.build_snapshot("p", 11, 1216, 832, BASIS, POLICY, render_spec=v2)
    eff = snap["effective_input"]
    assert (eff["model"], eff["batch"], eff["render_spec"]) == ("krea2_turbo_int8_convrot.safetensors", 1, v2)
    assert contract.validate_snapshot(copy.deepcopy(snap))
    graph = adapter.compile_graph(snap)
    assert adaptermod.graph_differences(v1_graph, graph) == ["/289/inputs/unet_name"]
    assert graph["37"]["inputs"]["batch_size"] == 1
    # A tampered effective field is refused by the ledger re-validation.
    tampered = copy.deepcopy(snap)
    tampered["effective_input"]["model"] = "krea2_raw_int8_convrot.safetensors"
    with pytest.raises(contract.ContractError):
        contract.validate_snapshot(tampered)


def test_v2_job_round_trips_and_legacy_rows_revalidate(m, tmp_path):
    spec, _, contract, storemod = m
    _need_models(spec)
    store = storemod.ImageProducerJobStore(tmp_path / "jobs.sqlite3")
    legacy_ids = []
    for name, rs in _legacy_cases(spec).items():
        a = rs or {"seed": 42, "width": 1024, "height": 1024}
        snap = contract.build_snapshot("exact prompt", a["seed"], a["width"], a["height"], BASIS, POLICY, render_spec=rs)
        job, _ = store.accept("legacy-" + name, snap, client_request_id="legacy-" + name)
        legacy_ids.append((job["image_producer_job_id"], job["request_snapshot_sha256"]))
    run = {**spec.default_spec_v2(3, 1344, 768), "batch_size": 2}
    for i in range(2):
        member = spec.run_member_spec(run, i)
        snap = contract.build_snapshot("v2", member["seed"], 1344, 768, BASIS, POLICY, render_spec=member)
        store.accept(f"v2-{i}", snap, client_request_id=f"v2-{i}")
    store.close()
    reopened = storemod.ImageProducerJobStore(tmp_path / "jobs.sqlite3")
    try:
        rows = reopened.list_recent(limit=50)  # re-validates every persisted row
        assert len(rows) == 6
        for (job_id, digest), name in zip(legacy_ids, LEGACY):
            assert reopened.get_job(job_id)["request_snapshot_sha256"] == hashlib.sha256(
                contract.canonical_bytes(reopened.get_job(job_id)["request_snapshot"])).hexdigest() == digest
            assert digest == LEGACY[name][0]
    finally:
        reopened.close()


def test_aspect_presets_snap_to_the_grid(m):
    spec, *_ = m
    presets = spec.aspect_preset_sizes()
    assert [p["id"] for p in presets] == ["1:1", "4:5", "3:4", "2:3", "9:16", "16:9", "3:2", "21:9"]
    for p in presets:
        assert p["width"] % 16 == 0 and p["height"] % 16 == 0
        assert 512 <= p["width"] <= 2048 and 512 <= p["height"] <= 2048
        assert p["width"] * p["height"] <= spec.V2_MAX_PIXELS
    assert presets[0]["width"] == presets[0]["height"] == 1024
