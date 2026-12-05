"""w41 img-b F12: Ideogram 4 gets its JSON caption compact and no side above 2048 px.

Offline: the pinned adapter compiles (no ComfyUI), the cap is the target's own output-size rule, and the submit route
is exercised with the faked engine of test_image_batch_lora.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json

import pytest

from tests.backend import test_image_batch_lora as batch
from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
IDEO = "ideogram4-create-v1"
PRETTY = json.dumps({"high_level_description": "A quiet harbour at dawn — „Möwe“.", "style_description": {"medium": "photo"}},
                    indent=2, ensure_ascii=False)
COMPACT = '{"high_level_description":"A quiet harbour at dawn — „Möwe“.","style_description":{"medium":"photo"}}'


def _load(name, file):
    spec = importlib.util.spec_from_file_location(name, GEN / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def adapter():
    return _load("w41_imgb_cc", "catalog_create_workflow_adapter.py").create_adapter()


@pytest.fixture(scope="module")
def run():
    return _load("w41_imgb_run", "image_workflow_run.py")


def _request(prompt=COMPACT, **controls):
    return {"schema": "studio.image-workflow-request/1", "target_id": IDEO, "prompt": prompt, "controls": controls, "references": []}


def test_pretty_json_goes_out_compact_with_the_same_object(adapter):
    manifest, _ = adapter.load_assets(IDEO)
    sent = adapter.compile(_request(PRETTY))[manifest["prompt"]["node_id"]]["inputs"]["value"]
    assert sent == COMPACT
    assert json.loads(sent) == json.loads(PRETTY)
    assert adapter.compile(_request(COMPACT))[manifest["prompt"]["node_id"]]["inputs"]["value"] == COMPACT


def test_other_create_targets_keep_the_prompt_byte_for_byte(adapter):
    text = '  {"a": 1}\n  Keep  this. '
    manifest, _ = adapter.load_assets("anima-turbo-create-v1")
    graph = adapter.compile({**_request(text), "target_id": "anima-turbo-create-v1"})
    assert graph[manifest["prompt"]["node_id"]]["inputs"]["value"] == text


def _size(adapter, aspect, mp):
    return adapter.output_size(_request(aspect_ratio=aspect, megapixels=mp), [])


def test_16_9_at_4_mp_is_capped_to_the_largest_value_within_2048(adapter, run):
    aspect = "16:9 (Widescreen)"
    assert max(_size(adapter, aspect, 4.0)) > 2048  # the bug: 4 MP at 16:9 asks for a 2720 px side
    capped = run.capped_controls(IDEO, {"aspect_ratio": aspect, "megapixels": 4.0, "seed": 5},
                                 lambda mp: _size(adapter, aspect, mp))
    assert capped["seed"] == 5 and capped["aspect_ratio"] == aspect
    assert max(_size(adapter, aspect, capped["megapixels"])) <= 2048
    assert max(_size(adapter, aspect, round(capped["megapixels"] + 0.1, 1))) > 2048  # the largest 0.1 step that fits
    assert capped["megapixels"] == 2.2


@pytest.mark.parametrize("aspect", ["1:1 (Square)", "2:3 (Portrait Photo)", "3:2 (Photo)", "3:4 (Portrait Standard)",
                                    "4:3 (Standard)", "9:16 (Portrait Widescreen)", "16:9 (Widescreen)", "21:9 (Ultrawide)"])
def test_every_format_at_every_value_stays_within_2048(adapter, run, aspect):
    for tenth in range(1, 41):
        mp = tenth / 10
        out = run.capped_controls(IDEO, {"aspect_ratio": aspect, "megapixels": mp}, lambda v: _size(adapter, aspect, v))
        assert max(_size(adapter, aspect, out["megapixels"])) <= 2048, (aspect, mp, out)
        if max(_size(adapter, aspect, mp)) <= 2048:
            assert out["megapixels"] == mp  # free below the cap: never touched


def test_cap_leaves_uncapped_targets_and_invalid_controls_alone(run):
    controls = {"aspect_ratio": "16:9 (Widescreen)", "megapixels": 4.0}
    assert run.capped_controls("flux3-klein-sd-create-v1", controls, lambda mp: (99999, 1)) is controls
    for bad in ({"megapixels": "4"}, {"megapixels": True}, {}, None):
        assert run.capped_controls(IDEO, bad, lambda mp: (99999, 1)) is bad


def test_descriptor_states_the_limit_only_where_it_exists(run):
    assert run.run_descriptor(IDEO, "ideogram4")["size"] == {"max_side_px": 2048}
    assert "size" not in run.run_descriptor("flux3-klein-sd-create-v1", "flux3_klein")
    assert "size" not in run.run_descriptor("qwen-image-2.1-create-pe-v3-v2", "qwen_image_2_1")


def _ideogram_info(adapter):
    """object_info that lists every node, file and slot of the pinned Ideogram graph (test_catalog_create_workflow:148)."""
    manifest, graph = adapter.load_assets(IDEO)
    info = {}
    files = {}
    for node in graph.values():
        inputs = {name: ["STRING", {}] for name in node["inputs"]}
        for name in ("unet_name", "clip_name", "vae_name"):
            if name in node["inputs"]:
                # Two UNETLoaders (conditional + unconditional model): the option list holds both files.
                files.setdefault((node["class_type"], name), []).append(node["inputs"][name])
                inputs[name] = [files[(node["class_type"], name)], {}]
        info.setdefault(node["class_type"], {"input": {"required": {}}})["input"]["required"].update(inputs)
    for s in manifest["slots"]:
        info[s["class_type"]]["input"][s["schema_group"]][s["input_name"]] = s["schema"]

    async def object_info(name=None):
        return info if name is None else {name: info[name]} if name in info else {}
    return object_info


def test_submit_stores_the_capped_megapixels_and_the_compact_caption(adapter):
    from unittest import mock
    seen = {}

    async def action(scene, _run):
        with mock.patch.object(scene.engine, "object_info", _ideogram_info(adapter)):
            r = await scene.http.post("/projects/image-producer/workflow-submit",
                                      json=batch.body(target_id=IDEO, prompt=PRETTY, controls={"seed": 3, "aspect_ratio": "16:9 (Widescreen)", "megapixels": 4.0}))
        seen["status"], seen["body"], seen["submits"] = r.status_code, r.json(), list(scene.engine.submits)
    asyncio.run(batch._scene(action))
    assert seen["status"] == 200, seen["body"]
    graph = seen["submits"][-1]["graph"]
    assert graph["1"]["inputs"]["megapixels"] == 2.2
    assert graph["2"]["inputs"]["value"] == COMPACT
