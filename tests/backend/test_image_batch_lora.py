"""Batch and LoRAs for every catalog Image target (lane w1-imgout).

- the catalog (/models/catalog and the agent's continuo_image_catalog) carries run.batch 1..8 and
  run.loras per catalog target: offered (rendered with a matching LoRA), untested or unsupported
  with the reason (Ideogram 4)
- the LoRA chain: LoraLoaderModelOnly nodes after the target's own model node, every consumer
  rewired, for each target that takes LoRAs (the pinned graphs are unchanged)
- a request without LoRAs keeps the historical snapshot bytes; with LoRAs the snapshot rebuilds
- workflow-submit: batch N = N ledger jobs with seed + i (picture 0 keeps the single key), replay
  replays the run; LoRAs reach the engine's graph; refusals: unsupported target, another family's
  LoRA, a LoRA the engine does not list, batch 9
"""
import asyncio
import copy
import importlib
import json
import sys
from unittest import mock

import pytest

from tests.backend import test_image_edit as support
from tests.backend.helpers import load_repository_plugin_api, repository_root

QWEN = "qwen-image-2.1-create-pe-v3-v2"
QWEN_LORA = "qwen21-style-e.safetensors"


def _modules():
    api = load_repository_plugin_api()
    package = api._image_contract_module().__package__
    return api, importlib.import_module(package + ".image_workflow_run"), importlib.import_module(package + ".image_workflow_contract")


def _graph(target):
    return json.loads((repository_root() / "workflows" / target / "workflow-api.json").read_text(encoding="utf-8"))


def test_every_catalog_target_says_what_it_can_do_with_batch_and_loras():
    api, run, workflow = _modules()
    catalog = importlib.import_module(api._image_contract_module().__package__ + ".model_catalog")
    public = catalog.public_catalog(catalog.load_catalog(), {}, None, "now")
    seen = {}
    for family in public["families"]:
        for variant in family["variants"]:
            wf = variant.get("workflow")
            if wf and family["id"] in catalog.IMAGE_WORKFLOW_ADAPTERS:
                seen[wf["target_id"]] = wf["run"]
    assert set(seen) == set(workflow.entries())
    for target, block in seen.items():
        # w6-gptimage: a subscription target makes one picture per paid request (no seed).
        single = target in ("gpt-image-2-create-v1", "gpt-image-2-edit-v1")
        assert block["batch"] == ({"min": 1, "max": 1, "seed": "none"} if single else {"min": 1, "max": 8, "seed": "seed + index"})
        assert block["loras"]["state"] in ("rendered", "wired", "unsupported")
        assert block["loras"]["reason"]
    # Changed by w39-p2-open (was: unsupported "two models ... not a supported setup"): the artist's LoRAs go on both
    # Ideogram 4 models; offered as wired.
    assert seen["ideogram4-create-v1"]["loras"]["state"] == "wired" and seen["ideogram4-create-v1"]["loras"]["available"] is True
    assert seen["ideogram4-create-v1"]["loras"]["family"] == "Ideogram 4"
    # Changed by w46-c: MiniMax-H3-Image is listed unsupported with its reason (H3 video LoRAs are another transformer).
    assert set(run.UNSUPPORTED) == {"gpt-image-2-create-v1", "gpt-image-2-edit-v1", "minimax-h3-image-create-v1"}
    assert all("subscription" in run.UNSUPPORTED[t] for t in run.UNSUPPORTED if t.startswith("gpt-image"))
    assert "another transformer" in run.UNSUPPORTED["minimax-h3-image-create-v1"]
    assert seen[QWEN]["loras"]["family"] == "Qwen-Image 2.1"
    # Design change w39-face 6 (not a weakened check; maintainer review): every wired target (LORA_ROOTS) is offered; the render record decides only the reason.
    rendered = sorted(t for t, b in seen.items() if b["loras"]["state"] == "rendered")
    assert rendered == ["anima-turbo-create-v1", "krea2-general-edit-v2", QWEN]
    offered = sorted(t for t, b in seen.items() if b["loras"]["available"])
    assert offered == sorted(run.LORA_ROOTS)
    assert all(seen[t]["loras"]["state"] == "unsupported" and seen[t]["loras"]["available"] is False for t in run.UNSUPPORTED)
    assert seen["qwen-image-2.1-edit-pe-v3-v2"]["loras"]["state"] == "wired"
    assert seen["qwen-image-2.1-edit-pe-v3-v2"]["loras"]["max"] == run.LORA_MAX
    assert seen["qwen-image-2.1-edit-pe-v3-v2"]["loras"]["strength"] == {"min": 0.0, "max": 2.0}
    assert seen["moss-image-sft-create-v1"]["loras"]["reason"] == "No render with a MOSS-Image LoRA on record"
    assert set(run.LORA_ROOTS) | set(run.UNSUPPORTED) == set(workflow.entries())
    assert sorted(run.LORA_ROOTS) == LORA_TARGETS


def test_the_agent_catalog_carries_the_run_block():
    load_repository_plugin_api()
    import importlib.util
    root = repository_root
    spec = importlib.util.spec_from_file_location("film_suite_plugin_for_run", root() / "backend/film-suite/__init__.py",
                                                  submodule_search_locations=[str(root() / "backend/film-suite")])
    module = importlib.util.module_from_spec(spec)
    # The rows reach Hermes' image providers, and gateway/platforms/base.py prepends the Hermes root to
    # sys.path on import. Spawned children of later tests then resolve ``tests`` to Hermes' own package
    # (test_project_store: "No module named 'tests.backend'"). Hand sys.path back as it was.
    saved = list(sys.path)
    try:
        spec.loader.exec_module(module)
        rows = {row["target_id"]: row for row in module._image_model_rows()}
    finally:
        sys.path[:] = saved
    assert rows["ideogram4-create-v1"]["run"]["loras"]["available"] is True  # Changed by w39-p2-open (was False)
    assert rows[QWEN]["run"]["batch"]["max"] == 8


LORA_TARGETS = ["anima-turbo-create-v1", "flux2-klein-9b-t2i-v1", "flux3-klein-sd-create-v1",
                "ideogram4-create-v1",  # w39-p2-open: both model nodes take the chain (test below)
                "krea2-general-edit-v2", "krea2-identity-edit-v2", "moss-image-sft-create-v1",
                # Changed by w24-h3img: P-H3-Image takes a LoRA chain after its H3 FL2VA UNETLoader (node 10)
                "p-h3-image-lora-edit-v1", "p-h3-image-lora-t2i-v1", "qwen-image-2.1-create-pe-v3-v2", "qwen-image-2.1-edit-pe-v3-v2"]


@pytest.mark.parametrize("target", LORA_TARGETS)
def test_the_lora_chain_follows_the_targets_model_node(target):
    _api, run, _workflow = _modules()
    graph = _graph(target)
    root = run.LORA_ROOTS[target]
    assert graph[root]["class_type"] in ("UNETLoader", "LoraLoaderModelOnly")
    consumers = {(n, k) for n, node in graph.items() for k, v in node["inputs"].items() if v == [root, 0]}
    assert consumers
    out = run.apply_loras(copy.deepcopy(graph), target, [{"file": "a/one.safetensors", "strength": 0.8}, {"file": "two.safetensors", "strength": 1.0}])
    out = {k: v for k, v in out.items() if not (k.isdigit() and int(k) >= 1202)}  # LORA_ALSO chains: their own test
    assert out["1200"]["inputs"]["model"] == [root, 0] and out["1201"]["inputs"]["model"] == ["1200", 0]
    assert out["1200"]["inputs"]["strength_model"] == 0.8
    for node_id, key in consumers:
        assert out[node_id]["inputs"][key] == ["1201", 0]
    assert not any(v == [root, 0] for n, node in out.items() if n not in ("1200",) for v in node["inputs"].values())


def test_snapshot_bytes_without_loras_are_unchanged_and_with_loras_rebuild():
    api, run, workflow = _modules()
    c = api._image_contract_module()
    basis = {"context_id": "imgctx_" + "2" * 32, "work_id": "imgwork_" + "3" * 32, "basis_kind": "draft", "revision_id": None,
             "draft_generation": 0, "basis_content_sha256": "d" * 64}
    policy = {"mode": "current", "owner_token": "tok", "expected_revision": 1}
    intent = {"schema": "studio.image-workflow-request/1", "target_id": QWEN, "prompt": "a lighthouse", "controls": {"seed": 3}}
    plain = workflow.build_snapshot(intent, [], basis, policy)
    assert "loras" not in plain["effective_input"]["workflow"]
    assert c.validate_snapshot(plain) == c.canonical_bytes(plain)
    lora = workflow.build_snapshot({**intent, "loras": [{"file": QWEN_LORA, "strength": 0.9}]}, [], basis, policy)
    assert lora["effective_input"]["workflow"]["loras"] == [{"file": QWEN_LORA, "strength": 0.9}]
    assert c.validate_snapshot(lora) == c.canonical_bytes(lora)
    bad = copy.deepcopy(lora); bad["effective_input"]["workflow"]["loras"][0]["strength"] = 5
    with pytest.raises(c.ContractError):
        c.validate_snapshot(bad)
    with pytest.raises(c.ContractError):
        workflow.build_snapshot({**intent, "loras": []}, [], basis, policy)


def test_lora_settings_are_checked():
    _api, run, _workflow = _modules()
    assert run.normalize_loras([{"file": "x.safetensors", "strength": 1, "role": "style"}]) == [{"file": "x.safetensors", "strength": 1.0, "role": "style"}]
    for bad in ([{"file": "../x.safetensors"}], [{"file": "x.ckpt"}], [{"file": "x.safetensors", "strength": 3}],
                [{"file": "x.safetensors"}, {"file": "x.safetensors"}], [{"file": "x.safetensors", "role": "boss"}], "x"):
        with pytest.raises(run.RunError):
            run.normalize_loras(bad)
    assert run.check_batch(None) == 1
    for bad in (0, 9, True, 2.0):
        with pytest.raises(run.RunError):
            run.check_batch(bad)


def _qwen_info(fixture, names):
    async def info(name=None):
        if name == "LoraLoaderModelOnly":
            body = copy.deepcopy(fixture.get(name) or {"input": {"required": {}}})
            body["input"]["required"]["lora_name"] = [names, {}]
            return {name: body}
        if name == "LoraLoader":
            return {name: {"input": {"required": {"lora_name": [names, {}]}}}}
        return fixture if name is None else {name: fixture[name]} if name in fixture else {}
    return info


async def _scene(action, loras_listed=("p_qwen_image_2.1_8step_v0.1.safetensors", QWEN_LORA, "anima/anima-style-f.safetensors")):
    scene = support.RouteTests()
    await scene.asyncSetUp()
    # The scene's own modules (owner, gate 143): a second plugin load (_modules()) replaces film_suite_generation.* in
    # sys.modules, so the routes imported an unpatched comfyui_client and the health check reached the real ComfyUI on
    # 8188 (green only while the artist's ComfyUI ran; 'unreachable' when it was off).
    api = scene.api
    run = importlib.import_module(api._image_contract_module().__package__ + ".image_workflow_run")
    try:
        fixture = json.loads((repository_root() / "tests/backend/fixtures/qwen-image-pe-v3/health-object-info.json").read_text())
        api._IMAGE_LORA_CACHE.update(until=0.0, names=None)
        evidence = {QWEN: {"lora": QWEN_LORA, "date": "2026-10-21", "seconds": 1.0}}
        bases = {QWEN_LORA: "Qwen-Image 2.1", "anima/anima-style-f.safetensors": "Anima"}

        def row(library, root, name, catalog):
            return {"name": name, "base_model": bases.get(name, "")}
        with mock.patch.object(scene.engine, "object_info", _qwen_info(fixture, list(loras_listed))), \
                mock.patch.dict(run.LORA_EVIDENCE, evidence), mock.patch.object(api, "_image_lora_row", row):
            await action(scene, run)
    finally:
        await scene.asyncTearDown()


def body(**over):
    b = {"schema": "studio.image-workflow-request/1", "owner_scope": support.SCOPE, "operation_id": "imgop_" + "b" * 32,
         "target_id": QWEN, "prompt": "a white lighthouse", "controls": {"prompt_enhancer": False, "seed": 40}, "references": []}
    b.update(over)
    return b


def test_batch_makes_one_job_per_picture_with_its_own_seed():
    async def action(scene, run):
        r = await scene.http.post("/projects/image-producer/workflow-submit", json=body(batch=3))
        assert r.status_code == 200, r.text
        ans = r.json()
        assert ans["run"]["batch_size"] == 3
        assert [j["seed"] for j in ans["run"]["jobs"]] == [40, 41, 42]
        assert ans["run"]["jobs"][0]["image_producer_job_id"] == ans["image_producer_job_id"]
        assert len({j["image_producer_job_id"] for j in ans["run"]["jobs"]}) == 3
        assert [s["graph"]["487"]["inputs"]["seed"] for s in scene.engine.submits] == [40, 41, 42]
        again = (await scene.http.post("/projects/image-producer/workflow-submit", json=body(batch=3))).json()
        assert [j["image_producer_job_id"] for j in again["run"]["jobs"]] == [j["image_producer_job_id"] for j in ans["run"]["jobs"]]
        assert len(scene.engine.submits) == 3
        single = (await scene.http.post("/projects/image-producer/workflow-submit", json=body(operation_id="imgop_" + "c" * 32))).json()
        assert "run" not in single
        assert (await scene.http.post("/projects/image-producer/workflow-submit", json=body(batch=9))).status_code == 422
    asyncio.run(_scene(action))


def test_a_wired_target_without_a_render_record_admits_its_lora():
    # w39-face 6: the Qwen Edit target is wired (LORA_ROOTS) but has no render record; its LoRA is admitted and chained.
    async def action(scene, run):
        _api, _run, workflow = _modules()
        assert "qwen-image-2.1-edit-pe-v3-v2" not in run.LORA_EVIDENCE
        support = run.lora_support("qwen-image-2.1-edit-pe-v3-v2", "qwen_image_2_1")
        assert support["available"] is True and support["state"] == "wired"
        run.admit_loras("qwen-image-2.1-edit-pe-v3-v2", "qwen_image_2_1", [{"file": QWEN_LORA, "strength": 0.5}], [QWEN_LORA], lambda name: "Qwen-Image 2.1")
        graph = run.apply_loras(_graph("qwen-image-2.1-edit-pe-v3-v2"), "qwen-image-2.1-edit-pe-v3-v2", [{"file": QWEN_LORA, "strength": 0.5}])
        assert graph["1200"]["inputs"]["model"] == [run.LORA_ROOTS["qwen-image-2.1-edit-pe-v3-v2"], 0]
        # Changed by w39-p2-open (was: "Ideogram 4 must stay refused"): an Ideogram 4 LoRA is admitted; another family's
        # is refused by the family check, a subscription model by its technical reason.
        run.admit_loras("ideogram4-create-v1", "ideogram4", [{"file": "ig4_style.safetensors"}], ["ig4_style.safetensors"], lambda name: "Ideogram 4")
        with pytest.raises(run.RunError) as other:
            run.admit_loras("ideogram4-create-v1", "ideogram4", [{"file": QWEN_LORA}], [QWEN_LORA], lambda name: "Qwen-Image 2.1")
        assert other.value.code == "lora_family_mismatch"
        with pytest.raises(run.RunError) as paid:
            run.admit_loras("gpt-image-2-create-v1", "gpt_image", [{"file": QWEN_LORA}], [QWEN_LORA], lambda name: "")
        assert paid.value.code == "loras_unavailable" and "subscription" in paid.value.message
    asyncio.run(_scene(action))


def test_a_lora_reaches_the_engine_graph():
    async def action(scene, run):
        r = await scene.http.post("/projects/image-producer/workflow-submit", json=body(loras=[{"file": QWEN_LORA, "strength": 0.7, "role": "style"}], batch=2))
        assert r.status_code == 200, r.text
        assert r.json()["loras"] == [{"file": QWEN_LORA, "strength": 0.7, "role": "style"}]
        for sent in scene.engine.submits:
            g = sent["graph"]
            assert g["1200"] == {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["496", 0], "lora_name": QWEN_LORA, "strength_model": 0.7}}
            assert g["489"]["inputs"]["model"] == ["1200", 0]
        health = (await scene.http.post("/projects/image-producer/workflow-health", json={k: v for k, v in body(loras=[{"file": QWEN_LORA, "strength": 0.7}]).items()
                                                                                         if k not in ("owner_scope", "operation_id")})).json()
        assert health["state"] == "ready_static", health
    asyncio.run(_scene(action))


def test_lora_refusals_are_finite():
    async def action(scene, run):
        other = await scene.http.post("/projects/image-producer/workflow-submit", json=body(loras=[{"file": "anima/anima-style-f.safetensors"}]))
        assert other.status_code == 422 and other.json()["error"]["code"] == "lora_family_mismatch"
        assert "Anima" in other.json()["error"]["message"]
        unknown = await scene.http.post("/projects/image-producer/workflow-submit", json=body(loras=[{"file": "nope.safetensors"}]))
        assert unknown.json()["error"]["code"] == "lora_unknown"
        # Changed by w39-p2-open (was: loras_unavailable "two models"): Ideogram 4 takes LoRAs; a Qwen LoRA there is
        # refused by the family check, nothing else.
        ideogram = await scene.http.post("/projects/image-producer/workflow-submit", json=body(target_id="ideogram4-create-v1", controls={}, loras=[{"file": QWEN_LORA}]))
        assert ideogram.status_code == 422 and ideogram.json()["error"]["code"] == "lora_family_mismatch", ideogram.text
        # Design change w39-face 6 (not a weakened check): a wired target without a render record admits LoRAs; the
        # family check still refuses another family's LoRA there (was: loras_unavailable "Not proven").
        wired = await scene.http.post("/projects/image-producer/workflow-submit", json=body(target_id="qwen-image-2.1-edit-pe-v3-v2", controls={}, loras=[{"file": "anima/anima-style-f.safetensors"}]))
        assert wired.status_code == 422 and wired.json()["error"]["code"] == "lora_family_mismatch", wired.text
        assert scene.engine.submits == []
    asyncio.run(_scene(action))


def test_ideogram4_lora_goes_on_both_models_in_the_same_order_and_strengths():
    """w39-p2-open: the pinned Ideogram 4 graph has a conditional (10 -> CFGOverride 16 -> DualModelGuider.model) and an
    unconditional model (11 -> DualModelGuider.model_negative); the artist's chain goes on both."""
    _api, run, _workflow = _modules()
    graph = _graph("ideogram4-create-v1")
    assert graph["10"]["class_type"] == graph["11"]["class_type"] == "UNETLoader"
    assert graph["16"]["inputs"]["model"] == ["10", 0] and graph["17"]["inputs"]["model_negative"] == ["11", 0]
    loras = [{"file": "ig4/style.safetensors", "strength": 0.8}, {"file": "detail.safetensors", "strength": 1.25}]
    out = run.apply_loras(copy.deepcopy(graph), "ideogram4-create-v1", loras)
    chain = lambda ids: [(out[i]["inputs"]["lora_name"].replace("\\", "/"), out[i]["inputs"]["strength_model"]) for i in ids]
    assert out["1200"]["inputs"]["model"] == ["10", 0] and out["1201"]["inputs"]["model"] == ["1200", 0]
    assert out["1202"]["inputs"]["model"] == ["11", 0] and out["1203"]["inputs"]["model"] == ["1202", 0]
    assert chain(["1200", "1201"]) == chain(["1202", "1203"]) == [("ig4/style.safetensors", 0.8), ("detail.safetensors", 1.25)]
    assert out["16"]["inputs"]["model"] == ["1201", 0] and out["17"]["inputs"]["model_negative"] == ["1203", 0]
    assert all(out[i]["class_type"] == "LoraLoaderModelOnly" for i in ("1200", "1201", "1202", "1203"))
    assert not any(v in (["10", 0], ["11", 0]) for n, node in out.items() if n not in ("1200", "1202") for v in node["inputs"].values())
    assert sorted(k for k in out if k not in graph) == ["1200", "1201", "1202", "1203"]
    assert run.lora_health(out, {"LoraLoaderModelOnly": {"input": {"required": {"lora_name": [["ig4/style.safetensors"], {}]}}}}) == ["detail.safetensors", "detail.safetensors"]


def test_ideogram4_adapter_compiles_the_lora_at_both_model_loaders():
    """Compile-level proof (w39-p2-open item 3): the target's own pinned adapter plus compile_request, the path every
    submit takes (image_workflow_contract.build_snapshot), yields the chain on the conditional and the unconditional
    model. The artist's engine lists no Ideogram 4 LoRA, so no render exists."""
    _api, run, workflow = _modules()
    name = "ig4_test_style.safetensors"
    family, entry = workflow.entries()["ideogram4-create-v1"]
    values = {c["id"]: c["default"] for c in entry["descriptor"]["controls"]}
    request = {"schema": entry["descriptor"]["request_schema"], "target_id": "ideogram4-create-v1",
               "prompt": '{"high_level_description": "A quiet harbour at dawn."}', "controls": values, "references": [],
               "loras": [{"file": name, "strength": 0.9}]}
    g = run.compile_request(workflow.compiler("ideogram4-create-v1"), request)
    assert g["1200"] == {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["10", 0], "lora_name": name, "strength_model": 0.9}}
    assert g["1201"] == {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["11", 0], "lora_name": name, "strength_model": 0.9}}
    assert g["16"]["inputs"]["model"] == ["1200", 0] and g["17"]["inputs"]["model_negative"] == ["1201", 0]
    plain = run.compile_request(workflow.compiler("ideogram4-create-v1"), {k: v for k, v in request.items() if k != "loras"})
    assert "1200" not in plain and plain["17"]["inputs"]["model_negative"] == ["11", 0]
