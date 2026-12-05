"""Lane w45-s19 item 1 (cold review s1-s4 High 3): edit and Krea readiness refuse removed, changed and new required inputs.

Before: image_readiness.graph_problems skipped a graph input the live node no longer declares ("ComfyUI ignores it"),
took a string/COMBO kind from the LIVE input before looking at the graph's value (an int sent to an input that is now a
STRING passed), skipped other unrecognised kinds, and never looked for a required live input the graph does not send.
Each made an edit or Krea target ``ready_static`` that the engine then refuses at submit. Now each of these makes the
target not ready with a sentence that names the node input. The one exception: a dotted input name (ComfyUI's dynamic
inputs, e.g. ``images.image1`` of the Qwen reference batch) is not compared, as before.
The engines are the full synthetic edit/Krea engines with the recorded ComfyUI 0.45.0 slot inputs laid over them.
"""
from __future__ import annotations

import copy
import json

import pytest

from tests.backend.helpers import repository_root
from tests.backend.test_w45_s4_edit_readiness import EditEngine, api, ask  # noqa: F401 - shared fixture
from tests.backend.test_w45_s4_krea2_readiness import KreaEngine
from tests.backend.test_w45_s4_krea2_readiness import ask as ask_krea

RECORDED = {k: v for k, v in json.loads((repository_root() / "tests/backend/fixtures/h3/object_info_slots_0.45.0.json")
                                        .read_text(encoding="utf-8")).items() if not k.startswith("_")}
EDIT = "krea2-edit-kroma-v1"


FILES = ("unet_name", "clip_name", "vae_name", "lora_name")


def _recorded(engine, graphs):
    """The recorded 0.45.0 inputs over the synthetic engine (a file list keeps the pinned files too), and every link
    input the graphs send declared (the synthetic engines leave links out)."""
    for name, schema in RECORDED.items():
        if name in engine.info:
            for group, inputs in (schema.get("input") or {}).items():
                mine = engine.info[name]["input"].setdefault(group, {})
                for key, spec in inputs.items():
                    if key in FILES and key in mine:
                        spec = [sorted(set(spec[0]) | set(mine[key][0])), {}]
                    mine[key] = copy.deepcopy(spec)
    for graph in graphs:
        for node in graph.values():
            schema = engine.info.get(node["class_type"])
            if schema is None:
                continue
            for key, value in node["inputs"].items():
                if isinstance(value, list) and not any(key in g for g in schema["input"].values()):
                    schema["input"]["required"][key] = ["LINK", {}]
    engine.declared_only = True  # this engine declares every sent input itself; a deleted one stays deleted
    return engine


def _edit(api_):  # noqa: F811
    module, adapter = api_._edit_family_adapter(EDIT)
    graph = adapter(None).load_assets()[1]
    return _recorded(EditEngine(api_), [graph])


def _krea(api_):  # noqa: F811
    graphs = [json.loads((repository_root() / "workflows" / name / "workflow-api.json").read_text(encoding="utf-8"))
              for name in ("krea2-turbo-t2i-create", "krea2-raw-t2i-create")]
    return _recorded(KreaEngine(api_), graphs)


def _answers(api_, engine, kind):  # noqa: F811
    return ask(api_, EDIT, engine) if kind == "edit" else ask_krea(api_, engine)


def _ksampler(engine):
    return engine.info["KSampler"]["input"]["required"]


@pytest.mark.parametrize("kind,make", [("edit", _edit), ("krea", _krea)])
def test_the_recorded_engine_is_ready(api, kind, make):  # noqa: F811
    answer = _answers(api, make(api), kind)
    assert answer["ready"] is True, answer["reason"]


@pytest.mark.parametrize("kind,make", [("edit", _edit), ("krea", _krea)])
def test_a_removed_input_refuses(api, kind, make):  # noqa: F811
    engine = make(api)
    del _ksampler(engine)["cfg"]
    answer = _answers(api, engine, kind)
    assert answer["ready"] is False and answer["state"] == "missing", answer
    assert {"problem": "missing_input", "class_type": "KSampler", "input": "cfg"}.items() <= answer["schema_problems"][0].items()
    assert "KSampler.cfg is not an input of the running engine's node" in answer["reason"]


@pytest.mark.parametrize("kind,make", [("edit", _edit), ("krea", _krea)])
def test_a_removed_link_input_refuses(api, kind, make):  # noqa: F811
    engine = make(api)
    del _ksampler(engine)["model"]
    answer = _answers(api, engine, kind)
    assert answer["ready"] is False and "KSampler.model is not an input" in answer["reason"], answer


@pytest.mark.parametrize("kind,make", [("edit", _edit), ("krea", _krea)])
@pytest.mark.parametrize("name,live", [("steps", ["STRING", {}]), ("sampler_name", ["INT", {"min": 0, "max": 9}]),
                                       ("cfg", ["BOOLEAN", {}])])
def test_a_changed_type_refuses(api, kind, make, name, live):  # noqa: F811
    engine = make(api)
    _ksampler(engine)[name] = live
    answer = _answers(api, engine, kind)
    assert answer["ready"] is False, answer
    problem = answer["schema_problems"][0]
    assert problem["problem"] == "type_changed" and problem["input"] == name and problem["live"] == live[0], problem
    assert f"KSampler.{name} is {live[0]} on the running engine" in answer["reason"]


@pytest.mark.parametrize("kind,make", [("edit", _edit), ("krea", _krea)])
def test_a_new_required_input_the_graph_does_not_send_refuses(api, kind, make):  # noqa: F811
    engine = make(api)
    _ksampler(engine)["sigma_shift"] = ["FLOAT", {"default": 1.0}]
    answer = _answers(api, engine, kind)
    assert answer["ready"] is False, answer
    assert {"problem": "input_required", "class_type": "KSampler", "input": "sigma_shift"}.items() <= answer["schema_problems"][0].items()
    assert "KSampler.sigma_shift is required on the running engine; the workflow does not send it" in answer["reason"]


@pytest.mark.parametrize("kind,make", [("edit", _edit), ("krea", _krea)])
def test_a_new_optional_input_stays_ready(api, kind, make):  # noqa: F811
    engine = make(api)
    engine.info["KSampler"]["input"].setdefault("optional", {})["sigma_shift"] = ["FLOAT", {"default": 1.0}]
    assert _answers(api, engine, kind)["ready"] is True


MUTATIONS = {
    "removed": lambda e: _ksampler(e).pop("cfg"),
    "type_changed": lambda e: _ksampler(e).__setitem__("steps", ["STRING", {}]),
    "new_required": lambda e: _ksampler(e).__setitem__("sigma_shift", ["FLOAT", {}]),
}


@pytest.mark.parametrize("mutation", sorted(MUTATIONS))
def test_the_edit_submit_check_refuses_each_mutation_with_the_readiness_sentence(api, mutation):  # noqa: F811
    import asyncio
    import importlib
    engine = _edit(api)
    MUTATIONS[mutation](engine)
    contract = importlib.import_module(api._image_contract_module().__package__ + ".image_edit_contract")
    problem = asyncio.run(api._edit_engine_check(engine, {**contract.EDIT_TARGETS[EDIT], "target_id": EDIT}))
    answer = ask(api, EDIT, engine)
    assert answer["ready"] is False and problem == ("edit_node_schema", answer["reason"]), (problem, answer["reason"])


@pytest.mark.parametrize("mutation", sorted(MUTATIONS))
def test_the_krea_submit_refuses_each_mutation(api, mutation):  # noqa: F811
    import asyncio
    import importlib
    from unittest import mock
    spec = importlib.import_module(api._image_contract_module().__package__ + ".krea2_render_spec").default_spec_v2(7, 1024, 1024, "turbo")
    engine = _krea(api)
    MUTATIONS[mutation](engine)

    async def files_fine(_spec):
        return None
    with mock.patch.object(api, "_image_model_missing_before_w45", files_fine, create=True), \
            mock.patch.object(api._comfy_client_module, "ComfyUIClient", return_value=engine):
        refused = asyncio.run(api._image_model_missing(spec))
    assert refused is not None and refused.status_code == 503, refused
    assert b"KSampler." in refused.body, refused.body


def test_capabilities_make_the_edit_operation_unavailable_with_the_reason(api):  # noqa: F811
    import asyncio
    import importlib
    engine = _edit(api)
    del _ksampler(engine)["cfg"]
    readiness = importlib.import_module(api._image_contract_module().__package__ + ".image_readiness")
    caps = {"families": [{"operations": {"replace": {"target_id": EDIT, "available": True}}}]}
    out = asyncio.run(readiness.edit_capabilities_readiness(caps, client=engine))
    declared = out["families"][0]["operations"]["replace"]
    assert declared["available"] is False and "KSampler.cfg" in declared["reason"], declared
