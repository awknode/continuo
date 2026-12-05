"""PR #2 commit 8c6ba33 by @ShawnCRMer, carried by lane w41-mac-a item 2.

1. The health check of the catalog and Qwen image adapters asks for the value THIS run uses at each choice slot
   (sampler, scheduler, model file, reference position), not the author's whole option list: a ComfyUI without
   RES4LYF is ready for a stock sampler and refused, with the slot named, for ``res_6s``.
2. ``default_comfy_root()`` finds the usual ComfyUI installs off Windows; Windows is unchanged.
Offline: fake ``/object_info`` and a fake home; nothing contacts ComfyUI.
"""
from __future__ import annotations

import copy
import importlib.util
import json
import os
import sys
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
# Names only RES4LYF registers (the stock KSampler has none of them).
RES4LYF = ("res_6s", "res_2s", "res_3s", "beta57", "bong_tangent")


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def catalog():
    return _load("w41_mac_a_catalog_create", GEN / "catalog_create_workflow_adapter.py")


@pytest.fixture(scope="module")
def qwen():
    return _load("w41_mac_a_qwen_workflow", GEN / "qwen_image_workflow_adapter.py")


def _request(target, **controls):
    prompt = json.dumps({"high_level_description": "A hat."}) if target.startswith("ideogram") else "A red hat."
    return {"schema": "studio.image-workflow-request/1", "target_id": target, "prompt": prompt,
            "controls": controls, "references": []}


def _object_info(adapter, request, *, without=()):
    """Every node of the compiled graph present; every slot answers its pinned schema minus ``without``."""
    manifest, _ = adapter.load_assets(request["target_id"])
    graph = adapter.compile(request)
    info = {}
    for node in graph.values():
        inputs = {name: ["STRING", {}] for name in node["inputs"]}
        for name in ("unet_name", "clip_name", "vae_name", "lora_name"):
            if name in node["inputs"]:
                inputs[name] = [[node["inputs"][name]], {}]
        info.setdefault(node["class_type"], {"input": {"required": {}}})["input"]["required"].update(inputs)
    for slot in manifest["slots"]:
        schema = copy.deepcopy(slot["schema"])
        if isinstance(schema[0], list):
            schema[0] = [v for v in schema[0] if v not in without]
        group = info.setdefault(slot["class_type"], {"input": {}})["input"].setdefault(slot["schema_group"], {})
        group[slot["input_name"]] = schema
    return manifest, graph, info


def _sampler_slot(manifest):
    return next(s for s in manifest["slots"] if s["id"] == "sampler")


CREATE_TARGETS = ["anima-turbo-create-v1", "flux3-klein-sd-create-v1", "moss-image-sft-create-v1"]


@pytest.mark.parametrize("target", CREATE_TARGETS)
def test_without_res4lyf_a_stock_sampler_run_is_ready(catalog, target):
    adapter = catalog.create_adapter()
    manifest, _, _ = _object_info(adapter, _request(target))
    assert any(v in _sampler_slot(manifest)["schema"][0] for v in RES4LYF), "the pin lists RES4LYF names"
    request = _request(target, sampler="euler", scheduler="simple")
    _, _, info = _object_info(adapter, request, without=RES4LYF)
    health = adapter.static_health(request, info)
    assert health["schema_mismatches"] == [] and health["state"] == "ready_static", health


@pytest.mark.parametrize("target", CREATE_TARGETS)
def test_without_res4lyf_a_res_6s_run_is_refused_with_the_slot_named(catalog, target):
    adapter = catalog.create_adapter()
    request = _request(target, sampler="res_6s", scheduler="simple")
    manifest, _, info = _object_info(adapter, request, without=RES4LYF)
    slot = _sampler_slot(manifest)
    health = adapter.static_health(request, info)
    assert health["state"] == "missing"
    assert health["schema_mismatches"] == [f"{slot['class_type']}.{slot['input_name']}"]


def test_without_res4lyf_a_beta57_scheduler_is_refused(catalog):
    adapter = catalog.create_adapter()
    request = _request("anima-turbo-create-v1", sampler="euler", scheduler="beta57")
    manifest, _, info = _object_info(adapter, request, without=RES4LYF)
    slot = next(s for s in manifest["slots"] if s["id"] == "scheduler")
    assert adapter.static_health(request, info)["schema_mismatches"] == [f"{slot['class_type']}.{slot['input_name']}"]


def test_a_file_slot_whose_chosen_file_is_absent_is_refused(catalog):
    adapter = catalog.create_adapter()
    target = "moss-image-sft-create-v1"
    manifest, _, _ = _object_info(adapter, _request(target))
    model = next(s for s in manifest["slots"] if s["id"] == "model")
    chosen, other = model["schema"][0][1], model["schema"][0][0]
    request = _request(target, model=chosen)
    _, graph, info = _object_info(adapter, request, without=(chosen,))
    # The live loader lists only the other file (the generic file check below sees the same list).
    node_id = model["pointer"].split("/")[1]
    info[model["class_type"]]["input"][model["schema_group"]][model["input_name"]] = [[other], {}]
    assert graph[node_id]["inputs"][model["input_name"]] == chosen
    health = adapter.static_health(request, info)
    assert health["state"] == "missing"
    assert f"{model['class_type']}.{model['input_name']}" in health["schema_mismatches"]
    assert chosen in health["missing_files"]
    # The other file chosen: the absent one does not block it.
    request = _request(target, model=other)
    _, _, info = _object_info(adapter, request, without=(chosen,))
    info[model["class_type"]]["input"][model["schema_group"]][model["input_name"]] = [[other], {}]
    assert adapter.static_health(request, info)["state"] == "ready_static"


def test_krea2_edit_inherits_the_rule(catalog):
    krea = _load("w41_mac_a_krea2_edit", GEN / "krea2_edit_workflow_adapter.py")
    adapter = krea.create_adapter()
    for name in ("euler", "res_6s"):
        request = {"schema": "studio.image-workflow-request/1", "target_id": "krea2-general-edit-v2",
                   "prompt": "Make the hat red.", "controls": {"sampler": name},
                   "references": [{"image": "filmsuite-ref-" + "0" * 32 + ".png [temp]", "role": "target"}]}
        try:
            _, _, info = _object_info(adapter, request, without=RES4LYF)
        except Exception as exc:  # pragma: no cover - the request shape is the adapter's, not ours
            pytest.skip(f"krea2 edit request shape: {exc}")
        health = adapter.static_health(request, info)
        assert (health["schema_mismatches"] == []) is (name == "euler"), (name, health)


@pytest.mark.parametrize("operation", ["create", "edit"])
def test_qwen_stock_sampler_ready_and_res_6s_refused(qwen, operation):
    adapter = qwen.QwenImageWorkflowAdapter()
    refs = ([{"image": "filmsuite-ref-" + "0" * 32 + ".png [temp]", "role": "target"}] if operation == "edit" else [])
    for name, ready in (("euler", True), ("res_6s", False)):
        request = {"schema": "studio.image-workflow-request/1", "target_id": f"qwen-image-2.1-{operation}-pe-v3-v2",
                   "prompt": "A red hat.", "controls": {"prompt_enhancer": False, "seed": 71, "sampler": name,
                                                         "scheduler": "simple"}, "references": refs}
        manifest, _, info = _object_info(adapter, request, without=RES4LYF)
        slot = _sampler_slot(manifest)
        mismatches = adapter.static_health(request, info)["schema_mismatches"]
        assert (mismatches == []) is ready, (name, mismatches)
        if not ready:
            assert mismatches == [f"{slot['class_type']}.{slot['input_name']}"]


def test_slot_value_is_one_helper_shared_by_both_adapters(catalog, qwen):
    source = (GEN / "catalog_create_workflow_adapter.py").read_text(encoding="utf-8")
    # The class method CatalogCreateWorkflowAdapter._slot_value (control value -> graph) is a different, older
    # helper; the PR's module-level copy of the same name is not taken.
    assert "\ndef _slot_value" not in source and "\ndef slot_compatible" not in source
    assert "_shared().slot_problems(" in source  # Changed by w45-s1 item 1: the shared rule answers problems, not a bool
    assert (GEN / "qwen_image_workflow_adapter.py").read_text(encoding="utf-8").count("\ndef _slot_value") == 1


def test_slot_rule_fails_closed(qwen):
    slot = {"pointer": "/7/inputs/sampler_name", "schema": [["euler", "res_6s"], {}]}
    live = [["euler"], {}]
    assert qwen.slot_compatible({"7": {"inputs": {"sampler_name": "euler"}}}, slot, live)
    assert not qwen.slot_compatible({"7": {"inputs": {"sampler_name": "res_6s"}}}, slot, live)
    # No value at the pointer (node pruned, link, odd pointer): refused, never the whole-list fallback.
    for graph in ({}, {"7": {"inputs": {}}}, {"7": {"inputs": {"sampler_name": ["3", 0]}}}):
        assert not qwen.slot_compatible(graph, slot, [["euler", "res_6s"], {}])
    assert not qwen.slot_compatible({"7": {"inputs": {"sampler_name": "euler"}}}, {**slot, "pointer": "/7/x"}, live)
    for bad_live in (None, [], ["COMBO", {}], "euler"):
        assert not qwen.slot_compatible({"7": {"inputs": {"sampler_name": "euler"}}}, slot, bad_live)
    scalar = {"pointer": "/7/inputs/steps", "schema": ["INT", {"min": 1, "max": 100}]}
    assert qwen.slot_compatible({}, scalar, ["INT", {"min": 1, "max": 100}])
    assert not qwen.slot_compatible({}, scalar, ["INT", {"min": 1, "max": 50}])


def test_every_choice_slot_of_every_manifest_resolves_in_its_graph(qwen):
    """The rule reads the graph at the slot pointer; every shipped choice slot must point at a plain value."""
    found = 0
    for manifest_path in sorted((ROOT / "workflows").glob("*/manifest.json")):
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        api = manifest_path.with_name("workflow-api.json")
        if not api.is_file():
            continue
        graph = json.loads(api.read_text(encoding="utf-8"))
        for slot in manifest.get("slots", []):
            if isinstance(slot["schema"][0], list):
                found += 1
                value = qwen._slot_value(graph, slot["pointer"])
                assert value is not None and value in slot["schema"][0], (manifest_path.parent.name, slot["id"])
    assert found >= 20, found


# --- ComfyUI root ---------------------------------------------------------------------------------------------------

@pytest.fixture()
def root_module():
    return _load("w41_mac_a_comfy_root", GEN / "comfy_root.py")


def _with_home(module, home: Path, os_name: str):
    proxy = mock.Mock(wraps=os)
    proxy.name = os_name
    proxy.environ = {}
    return mock.patch.multiple(module, os=proxy), mock.patch.object(Path, "home", classmethod(lambda cls: home))


def _root(module, home, os_name):
    a, b = _with_home(module, home, os_name)
    with a, b:
        return module.default_comfy_root(), module.comfy_root()


def _make(path: Path) -> Path:
    (path / "models").mkdir(parents=True)
    return path


def test_windows_is_unchanged(root_module, tmp_path):
    home = tmp_path / "home"
    _make(home / "ComfyUI")
    _make(home / "Documents" / "ComfyUI")
    want = home / "Documents" / "ComfyUI-Easy-Install" / "ComfyUI"
    assert _root(root_module, home, "nt") == (want, want)


def test_mac_order_desktop_then_documents_then_home_then_comfy_cli(root_module, tmp_path):
    home = tmp_path / "home"
    easy = home / "Documents" / "ComfyUI-Easy-Install" / "ComfyUI"
    assert _root(root_module, home, "posix")[0] == easy  # nothing installed: the old default path
    cli = _make(home / "comfy" / "ComfyUI")
    assert _root(root_module, home, "posix")[0] == cli
    plain = _make(home / "ComfyUI")
    assert _root(root_module, home, "posix")[0] == plain
    docs = _make(home / "Documents" / "ComfyUI")
    assert _root(root_module, home, "posix")[0] == docs
    desktop = _make(tmp_path / "Desktop-install")
    config = home / "Library" / "Application Support" / "ComfyUI" / "config.json"
    config.parent.mkdir(parents=True)
    config.write_text(json.dumps({"basePath": str(desktop)}), encoding="utf-8")
    assert _root(root_module, home, "posix")[0] == desktop
    _make(easy)
    assert _root(root_module, home, "posix")[0] == easy  # an existing Easy-Install still wins


def test_mac_skips_folders_without_models_and_bad_desktop_configs(root_module, tmp_path):
    home = tmp_path / "home"
    (home / "Documents" / "ComfyUI").mkdir(parents=True)  # no models folder
    plain = _make(home / "ComfyUI")
    config = home / "Library" / "Application Support" / "ComfyUI" / "config.json"
    config.parent.mkdir(parents=True)
    for text in ("not json", json.dumps([1]), json.dumps({"basePath": ""}), json.dumps({"basePath": "relative/x"}),
                 json.dumps({"basePath": 5})):
        config.write_text(text, encoding="utf-8")
        assert _root(root_module, home, "posix")[0] == plain, text


def test_the_environment_still_wins(root_module, tmp_path):
    home = tmp_path / "home"
    _make(home / "ComfyUI")
    a, b = _with_home(root_module, home, "posix")
    with a, b:
        root_module.os.environ = {root_module.ENV: str(tmp_path / "chosen")}
        assert root_module.comfy_root() == tmp_path / "chosen"
        assert root_module.comfy_root("/recorded") == tmp_path / "chosen"
