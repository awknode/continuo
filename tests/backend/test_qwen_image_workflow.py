"""Offline Qwen PE v3 family boundary; never contact or queue ComfyUI."""
import asyncio
import copy
import importlib.util
import json
from pathlib import Path

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
FIXTURES = ROOT / "tests/backend/fixtures/qwen-image-pe-v3"


@pytest.fixture(scope="module")
def adapter_module():
    path = ROOT / "backend/film-suite/dashboard/generation/qwen_image_workflow_adapter.py"
    spec = importlib.util.spec_from_file_location("qwen_workflow_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def request(operation="create", enhancer=False, count=0):
    return {"schema": "studio.image-workflow-request/1", "target_id": f"qwen-image-2.1-{operation}-pe-v3-v2",
            "prompt": "  Paint a red hat.\nKeep the quoted text: 'A  B'.  ",
            "controls": {"prompt_enhancer": enhancer, "seed": 71},
            "references": [{"image": f"filmsuite-ref-{i:032x}.png [temp]",
                            "role": "target" if operation == "edit" and i == 0 else "identity"}
                           for i in range(count)]}


@pytest.mark.parametrize("operation,enhancer,count", [("create", False, 0), ("create", True, 0),
                                                       ("create", True, 2), ("edit", False, 2), ("edit", True, 10)])
def test_complete_submit_body_goldens(adapter_module, operation, enhancer, count):
    adapter = adapter_module.QwenImageWorkflowAdapter()
    raw = request(operation, enhancer, count)
    before = copy.deepcopy(raw)
    body = adapter.submit_body(raw, "qwen-proof-1")
    golden = (FIXTURES / f"{operation}-{int(enhancer)}-{count}.submit.json").read_bytes()
    assert adapter_module.canonical_bytes(body) == golden
    assert raw == before
    graph = body["prompt"]
    assert graph["488"]["inputs"]["switch"] is (operation == "create")
    assert graph["477"]["inputs"] == {"images": ["486", 0]}
    assert graph["506"]["inputs"] == {"source": ["505", 0]}
    assert graph["490"]["inputs"]["prompt"] == ["506", 0]
    slots = {k: v for k, v in graph["490"]["inputs"].items() if k.startswith("images.")}
    assert len(slots) == count
    for i, ref in enumerate(raw["references"], 1):
        node = slots[f"images.image_{i}"][0]
        assert graph[node]["inputs"]["image"] == ref["image"]
        assert f"<image{i}>" in graph["502"]["inputs"]["value"]
    assert graph["502"]["inputs"]["value"].startswith(raw["prompt"])
    if enhancer:
        assert graph["500"]["inputs"]["clip_name"].endswith(f"pe_{'i2i' if count else 't2i'}.int8_convrot.safetensors")
        assert ("image" in graph["504"]["inputs"]) is bool(count)
    else:
        assert "504" not in graph and "500" not in graph and "503" not in graph
        assert graph["505"]["inputs"] == {"switch": False, "on_false": ["502", 0]}
    for node in graph.values():
        for value in node["inputs"].values():
            if isinstance(value, list):
                assert value[0] in graph


@pytest.mark.parametrize("operation,count", [("create", 10), ("edit", 1), ("edit", 10)])
def test_reference_limits_supported(adapter_module, operation, count):
    adapter_module.QwenImageWorkflowAdapter().compile(request(operation, False, count))


@pytest.mark.parametrize("mutate", [
    lambda r: r.update(target_id="../outside"),
    lambda r: r.update(schema="other"),
    lambda r: r.update(prompt=""),
    lambda r: r.update(unknown="not-a-control"),
    lambda r: r["controls"].update(seed=True),
    lambda r: r["controls"].update(cfg=float("nan")),
    lambda r: r["controls"].update(steps=0),
    lambda r: r["controls"].update(sampler="invented"),
    lambda r: r["controls"].update(prompt_enhancer="false"),
    lambda r: r["controls"].update(megapixels=99),
    lambda r: r["controls"].update(reference_resolution=1025),
    lambda r: r["controls"].update(undeclared=3),
    lambda r: r["references"][0].update(image="C:/private.png"),
    lambda r: r["references"][0].update(image="../evil.png [temp]"),
    lambda r: r["references"][0].update(role="unknown"),
    lambda r: r["references"][0].update(strength=0.5),
    lambda r: r.update(references=r["references"] * 11),
])
def test_malformed_request_rejected(adapter_module, mutate):
    raw = request("create", False, 1)
    mutate(raw)
    with pytest.raises(adapter_module.WorkflowRequestError):
        adapter_module.QwenImageWorkflowAdapter().compile(raw)


@pytest.mark.parametrize("mutate", [
    lambda w: w.update(unknown=True),
    lambda w: w.update(manifest_sha256="0"),
    lambda w: w["descriptor"].update(target_id="../outside"),
    lambda w: w["descriptor"].update(availability="ready"),
    lambda w: w["descriptor"]["capabilities"].update(edit="yes"),
    lambda w: w["descriptor"]["controls"][1].update(default=True),
    lambda w: w["descriptor"]["controls"][2].update(min=10001),
    lambda w: w["descriptor"]["controls"][3].update(max=float("inf")),
    lambda w: w["descriptor"]["controls"].append(copy.deepcopy(w["descriptor"]["controls"][0])),
    lambda w: w["descriptor"]["media_roles"][0].update(max=0),
    lambda w: w["descriptor"]["media_roles"][0].update(roles=["identity", "identity"]),
    lambda w: w["descriptor"]["output"].update(private_path="C:/private"),
])
def test_invalid_workflow_descriptor_rejected(adapter_module, mutate):
    catalog = adapter_module.load_catalog_module()
    raw = catalog.load_catalog()
    variant = next(f for f in raw["families"] if f["id"] == "qwen_image_2_1")["variants"][0]
    mutate(variant["workflow"])
    with pytest.raises(catalog.CatalogError):
        catalog.parse_catalog(raw)


@pytest.mark.parametrize("operation,on,count", [("create", False, 0), ("create", True, 0),
                                               ("create", True, 2), ("edit", True, 2)])
def test_static_health_uses_effective_branch_and_detects_drift(adapter_module, operation, on, count):
    adapter = adapter_module.QwenImageWorkflowAdapter()
    schema = json.loads((FIXTURES / "health-object-info.json").read_text())
    raw = request(operation, on, count)
    healthy = adapter.static_health(raw, schema)
    assert healthy["state"] == "ready_static" and healthy["inference_tested"] is False
    missing = copy.deepcopy(schema)
    del missing["KSampler"]
    assert adapter.static_health(raw, missing)["missing_classes"] == ["KSampler"]
    drifted = copy.deepcopy(schema)
    drifted["KSampler"]["input"]["required"]["steps"][1]["max"] = 1
    assert "KSampler.steps" in adapter.static_health(raw, drifted)["schema_mismatches"]
    missing_pe = copy.deepcopy(schema)
    missing_pe["CLIPLoader"]["input"]["required"]["clip_name"][0] = []
    result = adapter.static_health(raw, missing_pe)
    assert any("qwen3vl_8b" in name for name in result["missing_files"])
    assert any("pe_" in name for name in result["missing_files"]) is on


def test_edit_requires_first_target(adapter_module):
    for raw in [request("edit", False, 0), request("edit", False, 1)]:
        if raw["references"]:
            raw["references"][0]["role"] = "identity"
        with pytest.raises(adapter_module.WorkflowRequestError):
            adapter_module.QwenImageWorkflowAdapter().compile(raw)


def test_assets_pinned_and_schema_slots_recorded(adapter_module):
    adapter = adapter_module.QwenImageWorkflowAdapter()
    schema = json.loads((FIXTURES / "object-info.json").read_text())
    for operation in ("create", "edit"):
        manifest, graph = adapter.load_assets(f"qwen-image-2.1-{operation}-pe-v3-v2")
        for slot in manifest["slots"]:
            assert slot["schema"] == schema[slot["class_type"]]["input"][slot["schema_group"]][slot["input_name"]]
        assert manifest["descriptor"]["availability"] == "backend_only"
        assert manifest["descriptor"]["capabilities"]["effective_prompt"] is True
        assert graph["500"]["inputs"]["clip_name"] == "qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors"


def test_tampered_asset_rejected(adapter_module, tmp_path):
    adapter = adapter_module.QwenImageWorkflowAdapter()
    target = "qwen-image-2.1-create-pe-v3-v2"
    manifest, graph = adapter.load_assets(target)
    folder = tmp_path / target
    folder.mkdir()
    (folder / "manifest.json").write_bytes(adapter_module.canonical_bytes(manifest))
    graph["487"]["inputs"]["steps"] = 999
    (folder / "workflow-api.json").write_bytes(adapter_module.canonical_bytes(graph))
    with pytest.raises(adapter_module.WorkflowRequestError):
        adapter_module.QwenImageWorkflowAdapter(asset_root=tmp_path).compile(request())


def test_injected_submit_exact_body_and_transport_error_not_retried(adapter_module):
    class Client:
        def __init__(self):
            self.calls = []
        async def submit(self, graph, **kwargs):
            self.calls.append({"prompt": graph, **kwargs})
            return {"prompt_id": "fake-prompt-1", "node_errors": {}}
    client = Client()
    adapter = adapter_module.QwenImageWorkflowAdapter(client)
    raw = request()
    assert asyncio.run(adapter.submit(raw, "qwen-proof-1")) == "fake-prompt-1"
    assert client.calls == [adapter.submit_body(raw, "qwen-proof-1")]
    class Broken(Client):
        async def submit(self, graph, **kwargs):
            self.calls.append(graph)
            raise OSError("response lost")
    broken = Broken()
    with pytest.raises(OSError):
        asyncio.run(adapter_module.QwenImageWorkflowAdapter(broken).submit(raw, "qwen-proof-1"))
    assert len(broken.calls) == 1


def test_effective_prompt_is_owned_history_only_and_bounded(adapter_module):
    adapter = adapter_module.QwenImageWorkflowAdapter()
    body = adapter.submit_body(request(), "qwen-proof-1")
    entry = {"prompt": [0, "fake-prompt-1", body["prompt"], body["extra_data"], ["477", "506"]],
             "outputs": {"506": {"text": ["The exact prompt sent."]}}}
    assert adapter.effective_prompt(entry, body) == "The exact prompt sent."
    bad = copy.deepcopy(entry)
    bad["prompt"][3]["studio"]["request_sha256"] = "0" * 64
    with pytest.raises(adapter_module.WorkflowRequestError):
        adapter.effective_prompt(bad, body)


def test_public_catalog_descriptor_matches_manifest_and_does_not_leak_paths(adapter_module):
    catalog = adapter_module.load_catalog_module()
    data = catalog.load_catalog()
    # img-models replaced the blanket "runnable / Static checks only": availability now
    # follows the files on disk and the render evidence (model_evidence.v1.json).
    found = {}
    for fam in data["families"]:
        for var in fam["variants"]:
            for spec in var["files"].values():
                found.setdefault(spec["folder"], {"names": []})["names"].extend(spec["names"])
    for files, availability in (({}, "unavailable"), (found, "runnable")):
        projected = catalog.public_catalog(data, files, set(), "offline")
        family = next(f for f in projected["families"] if f["id"] == "qwen_image_2_1")
        for variant in family["variants"]:
            descriptor = variant["workflow"]
            manifest, _ = adapter_module.QwenImageWorkflowAdapter().load_assets(descriptor["target_id"])
            reason = descriptor["reason"]
            # w1-imgout 3: the catalog adds the run block (batch + LoRA support) to the frozen descriptor.
            run = descriptor["run"]
            assert descriptor == {**manifest["descriptor"], "availability": availability, "reason": reason, "run": run}
            assert run["batch"] == {"min": 1, "max": 8, "seed": "seed + index"}
            assert run["loras"]["family"] == "Qwen-Image 2.1"
            # Design change w39-face 6 (not a weakened check): both Qwen targets are wired, so both are offered.
            assert run["loras"]["state"] == ("rendered" if descriptor["target_id"] == "qwen-image-2.1-create-pe-v3-v2" else "wired")
            assert run["loras"]["available"] is True and run["loras"]["reason"]
            if availability == "runnable":
                assert reason.startswith("Rendered 2026-10-21 in ")
                assert variant["suite_targets"] == [descriptor["target_id"]]
            else:
                assert reason.startswith("Missing model files: qwen_image_2.1_int8_convrot.safetensors")
                assert variant["suite_targets"] == []
            assert "api_sha256" not in descriptor and "source" not in descriptor
            assert manifest["descriptor"]["availability"] == "backend_only"  # Frozen asset identity is not rewritten by runtime registration.
        assert "C:/" not in json.dumps(projected)
