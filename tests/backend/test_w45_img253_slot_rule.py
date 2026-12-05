"""Lane w45-s1 item 1 (IMG-253): one slot rule, valid on every engine version a workflow runs on; never contacts ComfyUI.

ComfyUI 0.45.0 reports ``ResolutionSelector.megapixels`` with step 0.01 where the workflows were recorded with 0.1, and
seven Create targets refused every job (503 image_target_not_ready) because a scalar slot had to EQUAL its recording.
The rule now: every value Continuo can send for a slot is valid live (type, choice, min/max, step grid); what is not
ours (step size, tooltip, default, round) never refuses. Lesson 1 of the wave: one manifest must pass against the
recording it was made on (the manifest's own slot schema, ComfyUI 0.41/0.44) AND the 0.45.0 recording.
"""
from __future__ import annotations

import copy
import importlib.util
import json

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
FIXTURE_045 = ROOT / "tests/backend/fixtures/h3/object_info_slots_0.45.0.json"
SEVEN = ["anima-turbo-create-v1", "flux2-klein-9b-t2i-v1", "flux3-klein-sd-create-v1", "ideogram4-create-v1",
         "moss-image-sft-create-v1", "p-h3-image-lora-t2i-v1", "qwen-image-2.1-create-pe-v3-v2"]
REF = "filmsuite-ref-" + "0" * 32 + ".png [temp]"


def _load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, GEN / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def shared():
    return _load("w45_slot_rule_shared", "qwen_image_workflow_adapter.py")


@pytest.fixture(scope="module")
def adapters(shared):
    catalog = shared.load_catalog_module()
    out = {}
    for family in catalog.catalog_view()["families"]:
        module_name = catalog.IMAGE_WORKFLOW_ADAPTERS.get(family["id"])
        if module_name is None or "." in module_name:
            continue
        module = _load("w45_slot_rule_" + module_name, module_name + ".py")
        for variant in family["variants"]:
            workflow = variant.get("workflow")
            if workflow:
                out[workflow["descriptor"]["target_id"]] = module.create_adapter()
    return out


def manifests():
    found = {}
    for path in sorted((ROOT / "workflows").glob("*/manifest.json")):
        manifest = json.loads(path.read_text(encoding="utf-8"))
        if manifest.get("schema") == "studio.image-workflow/1":
            found[manifest["id"]] = manifest
    return found


def request(target, manifest, **controls):
    prompt = json.dumps({"caption": "A red hat."}) if (manifest.get("prompt") or {}).get("format") == "json_object" else "A red hat."
    refs = [{"image": REF, "role": "target"}] if manifest.get("operation") == "edit" else []
    return {"schema": "studio.image-workflow-request/1", "target_id": target, "prompt": prompt, "controls": controls, "references": refs}


def engine(graph, manifest, recording):
    """An object_info that has every class and file of ``graph``, and the slot inputs as ``recording`` reports them
    (``"pinned"``: the manifest's own slot schema, the engine the workflow was recorded on)."""
    info = {}
    for node in graph.values():
        inputs = {name: ["STRING", {}] for name in node["inputs"]}
        known = info.get(node["class_type"], {"input": {"required": {}}})["input"]["required"]
        for name in ("unet_name", "clip_name", "vae_name", "lora_name"):
            if name in node["inputs"]:
                before = known.get(name, [[], {}])[0]
                inputs[name] = [sorted(set(before) | {node["inputs"][name]}), {}]
        info.setdefault(node["class_type"], {"input": {"required": {}}})["input"]["required"].update(inputs)
    for slot in manifest["slots"]:
        group = info.setdefault(slot["class_type"], {"input": {"required": {}}})["input"].setdefault(slot["schema_group"], {})
        if recording == "pinned":
            group[slot["input_name"]] = copy.deepcopy(slot["schema"])
        else:
            live = recording[slot["class_type"]]["input"]
            spec = (live.get(slot["schema_group"]) or {}).get(slot["input_name"])
            assert spec is not None, (slot["class_type"], slot["input_name"])
            group[slot["input_name"]] = copy.deepcopy(spec)
            if slot["input_name"] == "unet_name":  # the recording lists the catalog's files only
                group[slot["input_name"]] = [sorted(set(spec[0]) | set(slot["schema"][0])), {}]
    return info


FIXTURE_045_H3IMAGE = ROOT / "tests/backend/fixtures/h3image/object_info_0.45.0.json"


def recording_045():
    # Changed by w46-c: the same engine's classes of the MiniMax-H3-Image graph (one GET per class) join the
    # recording; a class both files hold keeps w45-s1's recording.
    found = {k: v for k, v in json.loads(FIXTURE_045.read_text(encoding="utf-8")).items() if not k.startswith("_")}
    extra = json.loads(FIXTURE_045_H3IMAGE.read_text(encoding="utf-8"))
    return {**{k: v for k, v in extra.items() if not k.startswith("_")}, **found}


def health(adapters, target, recording, mutate=None, **controls):
    adapter = adapters[target]
    manifest = manifests()[target]
    req = request(target, manifest, **controls)
    graph = adapter.compile(copy.deepcopy(req))
    info = engine(graph, manifest, recording)
    if mutate:
        mutate(info)
    return adapter.static_health(req, info)


@pytest.mark.parametrize("target", SEVEN)
def test_the_seven_create_targets_take_a_job_on_comfyui_045(adapters, target):
    answer = health(adapters, target, recording_045())
    assert answer["state"] == "ready_static", answer
    assert answer["schema_mismatches"] == [], answer


@pytest.mark.parametrize("target", sorted(manifests()))
@pytest.mark.parametrize("recording", ["pinned", "0.45.0"])
def test_every_image_workflow_is_valid_on_every_recorded_engine(adapters, target, recording):
    answer = health(adapters, target, "pinned" if recording == "pinned" else recording_045())
    assert answer["state"] == "ready_static", (recording, answer)


@pytest.mark.parametrize("target", sorted(manifests()))
def test_every_slot_fits_both_recordings_slot_by_slot(shared, adapters, target):
    manifest = manifests()[target]
    graph = adapters[target].compile(request(target, manifest))
    live = recording_045()
    controls = {c["id"]: c for c in manifest["descriptor"]["controls"]}
    for slot in manifest["slots"]:
        spec = (live[slot["class_type"]]["input"].get(slot["schema_group"]) or {}).get(slot["input_name"])
        if slot["input_name"] == "unet_name":
            spec = [sorted(set(spec[0]) | set(slot["schema"][0])), {}]
        for recorded in (slot["schema"], spec):
            assert shared.slot_compatible(graph, slot, recorded, controls.get(slot["id"])), (slot["class_type"], slot["input_name"], recorded)


# --- what must still refuse ---------------------------------------------------------------------------------------
TARGET = "anima-turbo-create-v1"


def _slot_input(info, cls, name):
    return info[cls]["input"]["required"][name]


def test_a_missing_class_refuses(adapters):
    answer = health(adapters, TARGET, recording_045(), mutate=lambda info: info.pop("ResolutionSelector"))
    assert answer["state"] == "missing" and answer["missing_classes"] == ["ResolutionSelector"], answer


def test_a_missing_required_input_refuses(adapters):
    answer = health(adapters, TARGET, recording_045(), mutate=lambda info: info["ResolutionSelector"]["input"]["required"].pop("megapixels"))
    assert answer["state"] == "missing" and answer["schema_mismatches"] == ["ResolutionSelector.megapixels"], answer
    assert answer["schema_problems"][0]["problem"] == "missing_input", answer


def test_a_changed_type_refuses(adapters):
    def mutate(info):
        spec = _slot_input(info, "ResolutionSelector", "megapixels")
        info["ResolutionSelector"]["input"]["required"]["megapixels"] = ["INT", {**spec[1], "min": 0, "max": 16, "step": 1}]
    answer = health(adapters, TARGET, recording_045(), mutate=mutate)
    assert answer["schema_problems"] == [{"problem": "type_changed", "class_type": "ResolutionSelector", "input": "megapixels",
                                          "pinned": "FLOAT", "live": "INT"}], answer


def test_a_narrowed_range_that_excludes_a_value_we_send_refuses(adapters):
    # The Megapixels control reaches 4.0 on Anima; a live maximum of 2.0 excludes values the artist can send.
    answer = health(adapters, TARGET, recording_045(),
                    mutate=lambda info: _slot_input(info, "ResolutionSelector", "megapixels")[1].update(max=2.0))
    assert answer["state"] == "missing", answer
    problem = answer["schema_problems"][0]
    assert (problem["problem"], problem["pinned"], problem["live"]) == ("range_narrowed", [0.1, 4.0], [0.1, 2.0]), answer


def test_a_narrowed_range_that_still_holds_every_value_we_send_fits(adapters):
    answer = health(adapters, TARGET, recording_045(),
                    mutate=lambda info: _slot_input(info, "ResolutionSelector", "megapixels")[1].update(max=4.0))
    assert answer["state"] == "ready_static", answer


def test_a_removed_combo_option_we_send_refuses(adapters):
    def mutate(info):
        spec = _slot_input(info, "ResolutionSelector", "aspect_ratio")
        spec[1]["options"] = [o for o in spec[1]["options"] if not o.startswith("1:1")]
    answer = health(adapters, TARGET, recording_045(), mutate=mutate)
    problem = answer["schema_problems"][0]
    assert (problem["problem"], problem["input"], problem["pinned"]) == ("option_removed", "aspect_ratio", "1:1 (Square)"), answer
    # an option this run does not send may go (the author's whole list is not required)
    def mutate_other(info):
        spec = _slot_input(info, "ResolutionSelector", "aspect_ratio")
        spec[1]["options"] = [o for o in spec[1]["options"] if not o.startswith("21:9")]
    assert health(adapters, TARGET, recording_045(), mutate=mutate_other)["state"] == "ready_static"


def test_a_coarser_step_our_values_do_not_land_on_refuses(adapters):
    answer = health(adapters, TARGET, recording_045(),
                    mutate=lambda info: _slot_input(info, "ResolutionSelector", "megapixels")[1].update(step=0.25))
    problem = answer["schema_problems"][0]
    assert (problem["problem"], problem["pinned"], problem["live"]) == ("off_grid", 0.1, 0.25), answer


def test_metadata_that_is_not_ours_never_refuses(adapters):
    def mutate(info):
        spec = _slot_input(info, "ResolutionSelector", "megapixels")
        spec[1].update(step=0.05, default=2.0, tooltip="another text", display="slider", round=0.001)
        info["ResolutionSelector"]["input"].setdefault("optional", {})["new_option"] = ["BOOLEAN", {"default": False}]
    assert health(adapters, TARGET, recording_045(), mutate=mutate)["state"] == "ready_static"


def test_every_problem_has_one_stating_sentence(shared):
    for problem in ({"problem": "missing_input", "class_type": "A", "input": "b", "pinned": "FLOAT", "live": None},
                    {"problem": "type_changed", "class_type": "A", "input": "b", "pinned": "FLOAT", "live": "INT"},
                    {"problem": "option_removed", "class_type": "A", "input": "b", "pinned": "x", "live": None},
                    {"problem": "range_narrowed", "class_type": "A", "input": "b", "pinned": [0.1, 4.0], "live": [0.1, 2.0]},
                    {"problem": "off_grid", "class_type": "A", "input": "b", "pinned": 0.1, "live": 0.25},
                    {"problem": "value_missing", "class_type": "A", "input": "b", "pinned": None, "live": None}):
        sentence = shared.schema_sentence(problem)
        assert sentence.startswith("A.b ") and "\n" not in sentence
