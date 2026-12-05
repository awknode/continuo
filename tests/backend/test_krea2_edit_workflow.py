"""Offline boundary for the pinned Krea 2 Edit V2 targets; never contacts ComfyUI."""
import copy
import importlib.util

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
TARGETS = {"krea2-identity-edit-v2": ("identity_edit_v2", "krea2/krea2_identity_edit_v2.safetensors", 2.0),
           "krea2-general-edit-v2": ("general_edit_v2", "krea2/krea2_general_edit_v2.safetensors", 4.0)}
IMG1 = "filmsuite-ref-" + "a" * 32 + ".png [temp]"
IMG2 = "filmsuite-ref-" + "b" * 32 + ".png [temp]"


@pytest.fixture(scope="module")
def mod():
    spec = importlib.util.spec_from_file_location("krea2_edit_test", GEN / "krea2_edit_workflow_adapter.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def request(target, refs=None, prompt="  Put her on a ridge.\nKeep 'A  B'.  ", **controls):
    refs = [{"image": IMG1, "role": "target"}] if refs is None else refs
    return {"schema": "studio.image-workflow-request/1", "target_id": target, "prompt": prompt, "controls": controls, "references": refs}


def links_closed(graph):
    for node in graph.values():
        for value in node["inputs"].values():
            if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str):
                assert value[0] in graph, value


@pytest.mark.parametrize("target", sorted(TARGETS))
def test_single_image_prunes_second_reference_and_keeps_prompt(mod, target):
    adapter = mod.create_adapter()
    manifest, pinned = adapter.load_assets(target)
    assert manifest["family"] == "krea2" and manifest["operation"] == "edit"
    raw = request(target, seed=71)
    before = copy.deepcopy(raw)
    graph = adapter.compile(raw)
    assert raw == before
    assert graph["2"]["inputs"]["value"] == raw["prompt"]
    assert graph["5"]["inputs"]["image"] == IMG1
    assert "6" not in graph
    for node_id, name in manifest["references"]["subject_inputs"]:
        assert name not in graph[node_id]["inputs"]
    assert graph["27"]["inputs"]["seed"] == 71
    assert graph["99"]["class_type"] == "PreviewImage"
    links_closed(graph)
    # Card recipe defaults: Turbo 8 steps, CFG 1, fit pixel path, grounding 768, LoRA 1.0.
    _, lora, boost = TARGETS[target]
    assert graph["13"]["inputs"]["lora_name"].replace("\\", "/") == lora and graph["13"]["inputs"]["strength_model"] == 1.0
    assert (graph["27"]["inputs"]["steps"], graph["27"]["inputs"]["cfg"]) == (8, 1.0)
    assert graph["24"]["inputs"]["ref_boost"] == boost and graph["24"]["inputs"]["fit_mode"] == "fit"
    assert graph["24"]["inputs"]["target_latent"] == ["22", 0] and graph["27"]["inputs"]["latent_image"] == ["22", 0]
    assert graph["25"]["inputs"]["grounding_px"] == graph["26"]["inputs"]["grounding_px"] == 768
    assert graph["26"]["inputs"]["prompt"] == ""  # grounded empty negative
    assert graph["10"]["inputs"]["unet_name"] == "krea2_turbo_int8_convrot.safetensors"
    # Identity restages freely by default (beside); General Edit keeps the trained layout pin.
    expected = "beside (right of target)" if target == "krea2-identity-edit-v2" else "aligned (trained)"
    assert graph["24"]["inputs"]["ref_position"] == expected
    assert graph["24"]["inputs"]["ref_position_a"] == "aligned (trained)"
    assert adapter.compile(request(target, ref_position="aligned (trained)"))["24"]["inputs"]["ref_position"] == "aligned (trained)"


def test_two_images_scene_then_person_and_placement(mod):
    adapter = mod.create_adapter()
    refs = [{"image": IMG1, "role": "target"}, {"image": IMG2, "role": "identity"}]
    graph = adapter.compile(request("krea2-identity-edit-v2", refs, ref_position="beside (right of target)", ref_boost=2.5,
                                    model="krea2_raw_int8_convrot.safetensors", grounding_px=512))
    assert graph["5"]["inputs"]["image"] == IMG1 and graph["6"]["inputs"]["image"] == IMG2
    assert graph["24"]["inputs"]["source_image_b"] == ["6", 0]
    assert graph["25"]["inputs"]["image_b"] == ["6", 0] and graph["26"]["inputs"]["image_b"] == ["6", 0]
    assert graph["24"]["inputs"]["ref_position"] == "beside (right of target)"
    assert graph["24"]["inputs"]["ref_position_a"] == "aligned (trained)"
    assert graph["24"]["inputs"]["ref_boost"] == 2.5
    assert graph["25"]["inputs"]["grounding_px"] == graph["26"]["inputs"]["grounding_px"] == 512
    assert graph["10"]["inputs"]["unet_name"] == "krea2_raw_int8_convrot.safetensors"
    links_closed(graph)


@pytest.mark.parametrize("refs", [
    [],
    [{"image": IMG1, "role": "identity"}],
    [{"image": IMG1, "role": "target"}, {"image": IMG2, "role": "target"}],
    [{"image": IMG1, "role": "target"}, {"image": IMG2, "role": "identity"}, {"image": IMG2, "role": "identity"}],
    [{"image": "C:/Users/artist/a.png", "role": "target"}],
])
def test_reference_shape_refused(mod, refs):
    with pytest.raises(mod.WorkflowRequestError):
        mod.create_adapter().compile(request("krea2-general-edit-v2", refs))


@pytest.mark.parametrize("controls", [{"steps": 0}, {"ref_position": "left"}, {"megapixels": 2.5}, {"grounding_px": 100},
                                      {"lora_strength": 3.0}, {"unknown": 1}])
def test_controls_refused(mod, controls):
    with pytest.raises(mod.WorkflowRequestError):
        mod.create_adapter().compile(request("krea2-identity-edit-v2", **controls))


def test_output_follows_first_image_aspect(mod):
    adapter = mod.create_adapter()
    req = request("krea2-identity-edit-v2")
    assert adapter.output_size(req, [{"width": 1000, "height": 1000}]) == (1024, 1024)
    w, h = adapter.output_size(request("krea2-identity-edit-v2", megapixels=2.0), [{"width": 768, "height": 1344}])
    assert w % 16 == 0 and h % 16 == 0 and h > w and w * h <= 2.05 * 1024 * 1024
    with pytest.raises(mod.WorkflowRequestError):
        adapter.output_size(req, [])


def _catalog_preset(variant_id, preset_id):
    spec = importlib.util.spec_from_file_location("krea2_edit_catalog_presets", GEN / "model_catalog.py")
    catalog = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(catalog)
    family = next(f for f in catalog.load_catalog()["families"] if f["id"] == "krea2")
    variant = next(v for v in family["variants"] if v["id"] == variant_id)
    return variant, next(p for p in variant["presets"] if p["id"] == preset_id)["values"]


def test_general_edit_removal_preset_selects_the_raw_model(mod):
    """w41-img-a F3: "Removals (Raw)" is the card's Raw 20 / CFG 3 recipe; without the model key it ran Turbo at
    20 steps / CFG 3. A dry compile with exactly the preset's values must load the Raw file."""
    variant, values = _catalog_preset("general_edit_v2", "removal_raw")
    controls = {c["id"] for c in variant["workflow"]["descriptor"]["controls"]}
    assert set(values) <= controls, set(values) - controls  # every preset value is a control the target takes
    assert values["model"] == "krea2_raw_int8_convrot.safetensors"
    graph = mod.create_adapter().compile(request("krea2-general-edit-v2", seed=5, **values))
    assert graph["10"]["inputs"]["unet_name"] == "krea2_raw_int8_convrot.safetensors"
    assert (graph["27"]["inputs"]["steps"], graph["27"]["inputs"]["cfg"]) == (20, 3.0)
    assert graph["24"]["inputs"]["ref_boost"] == 4.0 and graph["25"]["inputs"]["grounding_px"] == 768
    assert graph["26"]["inputs"]["prompt"] == ""  # negative grounded: empty prompt + same image (card)
    # The default preset stays Turbo.
    _, edit = _catalog_preset("general_edit_v2", "edit")
    assert "model" not in edit
    assert mod.create_adapter().compile(request("krea2-general-edit-v2", **edit))["10"]["inputs"]["unet_name"] == "krea2_turbo_int8_convrot.safetensors"


def test_catalog_registration_and_descriptor(mod):
    spec = importlib.util.spec_from_file_location("krea2_edit_catalog", GEN / "model_catalog.py")
    catalog = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(catalog)
    assert catalog.IMAGE_WORKFLOW_ADAPTERS["krea2"] == "krea2_edit_workflow_adapter"
    family = next(f for f in catalog.load_catalog()["families"] if f["id"] == "krea2")
    for target, (variant_id, lora, _) in TARGETS.items():
        variant = next(v for v in family["variants"] if v["id"] == variant_id)
        desc = variant["workflow"]["descriptor"]
        assert desc["target_id"] == target and desc["capabilities"]["edit"] and not desc["capabilities"]["create"]
        assert desc["output"]["size_policy"] == "first_reference"
        assert [(r["id"], r["min"], r["max"], r["roles"]) for r in desc["media_roles"]] == [
            ("image_1", 1, 1, ["target"]), ("image_2", 0, 1, ["identity"])]
        assert variant["files"]["lora"]["names"] == [lora]
        assert "negative" not in {c["id"] for c in desc["controls"]}  # trained on an empty grounded negative
    # Legacy v1.2 variant and the Turbo/Raw Create targets stay untouched.
    assert [v["id"] for v in family["variants"]] == ["turbo", "raw", "identity_edit", "identity_edit_v2", "general_edit_v2"]
    assert "workflow" not in next(v for v in family["variants"] if v["id"] == "identity_edit")
