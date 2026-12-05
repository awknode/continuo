"""Offline boundary for the five pinned catalog Create targets; never contacts ComfyUI."""
import copy
import importlib.util
import json

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
TARGETS = {
    "anima-turbo-create-v1": "anima",
    "flux2-klein-9b-t2i-v1": "flux2_klein",
    "ideogram4-create-v1": "ideogram4",
    "moss-image-sft-create-v1": "moss_image",
    "flux3-klein-sd-create-v1": "flux3_klein",
}
IDEOGRAM_PROMPT = json.dumps({"high_level_description": "A red hat on a chair."})


@pytest.fixture(scope="module")
def mod():
    spec = importlib.util.spec_from_file_location("catalog_create_test", GEN / "catalog_create_workflow_adapter.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def request(target, prompt=None, **controls):
    if prompt is None:
        prompt = IDEOGRAM_PROMPT if target.startswith("ideogram") else "  Paint a red hat.\nKeep 'A  B'.  "
    return {"schema": "studio.image-workflow-request/1", "target_id": target, "prompt": prompt,
            "controls": controls, "references": []}


def links_closed(graph):
    for node in graph.values():
        for value in node["inputs"].values():
            if isinstance(value, list) and len(value) == 2 and isinstance(value[0], str):
                assert value[0] in graph


@pytest.mark.parametrize("target", sorted(TARGETS))
def test_assets_pinned_and_prompt_written_verbatim(mod, target):
    adapter = mod.create_adapter()
    manifest, graph = adapter.load_assets(target)
    assert manifest["family"] == TARGETS[target] and manifest["operation"] == "create"
    assert manifest["descriptor"]["media_roles"] == [] and manifest["references"]["max"] == 0
    raw = request(target, seed=71)
    before = copy.deepcopy(raw)
    compiled = adapter.compile(raw)
    assert raw == before
    # w41 img-b F12: a JSON caption (Ideogram 4) is written as the same object, compact; every other prompt verbatim.
    sent = compiled[manifest["prompt"]["node_id"]]["inputs"]["value"]
    if manifest["prompt"].get("format") == "json_object":
        assert sent == json.dumps(json.loads(raw["prompt"]), separators=(",", ":"), ensure_ascii=False) and json.loads(sent) == json.loads(raw["prompt"])
    else:
        assert sent == raw["prompt"]
    assert compiled[manifest["outputs"]["image"]["node_id"]]["class_type"] == "PreviewImage"
    seed_slot = next(s for s in manifest["slots"] if s["id"] == "seed")
    node, _, name = seed_slot["pointer"].split("/")[1:]
    assert compiled[node]["inputs"][name] == 71
    links_closed(compiled)


def test_settings_follow_artist_and_official_sources(mod):
    adapter = mod.create_adapter()
    g = adapter.compile(request("anima-turbo-create-v1"))
    sampler = next(n["inputs"] for n in g.values() if n["class_type"] == "KSampler")
    assert (sampler["steps"], sampler["cfg"], sampler["sampler_name"], sampler["scheduler"]) == (10, 1.0, "euler_ancestral", "beta")
    g = adapter.compile(request("flux2-klein-9b-t2i-v1"))
    assert {n["class_type"] for n in g.values()} >= {"FluxKVCache", "Flux2Scheduler", "CFGGuider"}
    assert next(n for n in g.values() if n["class_type"] == "CFGGuider")["inputs"]["cfg"] == 1.0
    assert not any(n["class_type"] in ("ReferenceLatent", "LoadImage") for n in g.values())
    g = adapter.compile(request("ideogram4-create-v1"))
    assert next(n for n in g.values() if n["class_type"] == "DualModelGuider")["inputs"]["cfg"] == 7.0
    assert next(n for n in g.values() if n["class_type"] == "CFGOverride")["inputs"] == {"model": ["10", 0], "cfg": 3.0, "start_percent": 0.7, "end_percent": 1.0}
    g = adapter.compile(request("moss-image-sft-create-v1"))
    sampler = next(n["inputs"] for n in g.values() if n["class_type"] == "KSampler")
    assert (sampler["steps"], sampler["cfg"], sampler["sampler_name"], sampler["scheduler"]) == (50, 3.0, "euler", "sgm_uniform")
    assert next(n for n in g.values() if n["class_type"] == "SkipLayerGuidanceDiTSimple")["inputs"]["single_layers"] == "22"
    g = adapter.compile(request("flux3-klein-sd-create-v1"))
    sampler = next(n["inputs"] for n in g.values() if n["class_type"] == "KSampler")
    assert (sampler["steps"], sampler["cfg"]) == (16, 1.0)
    assert g["10"]["inputs"]["unet_name"] == "flux3_image_klein_sd_int8_convrot.safetensors"


def test_negative_prompt_offered_only_where_cfg_reads_it(mod):
    adapter = mod.create_adapter()
    offered = {t: {c["id"] for c in adapter.load_assets(t)[0]["descriptor"]["controls"]} for t in TARGETS}
    assert [t for t, ids in offered.items() if "negative" in ids] == ["moss-image-sft-create-v1"]
    manifest, _ = adapter.load_assets("moss-image-sft-create-v1")
    default = next(c for c in manifest["descriptor"]["controls"] if c["id"] == "negative")["default"]
    assert default == "nsfw, worst quality, bad anatomy, watermark, jpeg artifact"
    g = adapter.compile(request("moss-image-sft-create-v1", negative="blurry"))
    assert g["15"]["inputs"]["text"] == "blurry"


def test_moss_offers_both_model_files(mod):
    adapter = mod.create_adapter()
    assert adapter.compile(request("moss-image-sft-create-v1"))["10"]["inputs"]["unet_name"] == "moss_image_sft_bf16.safetensors"
    g = adapter.compile(request("moss-image-sft-create-v1", model="moss_image_sft_int8_convrot.safetensors"))
    assert g["10"]["inputs"]["unet_name"] == "moss_image_sft_int8_convrot.safetensors"
    with pytest.raises(mod.WorkflowRequestError):
        adapter.compile(request("moss-image-sft-create-v1", model="other.safetensors"))


# Changed by w17-img073 (IMG-073, artist's rule A-3192: a prompt upsampler exists only as a manual checkbox, never
# automatic): the switch was on by default; now a request without it compiles exactly like an explicit False.
def test_flux3_upsampler_switch_off_by_default_on_when_ticked_and_pruned_off(mod):
    adapter = mod.create_adapter()
    on = adapter.compile(request("flux3-klein-sd-create-v1", prompt_upsampler=True))
    assert on["33"]["inputs"]["switch"] is True and on["33"]["inputs"]["on_true"] == ["32", 0]
    assert on["30"]["inputs"]["clip_name"] == "qwen3.5_9b_flux3_prompt_upsampler_int8_convrot.safetensors"
    assert on["14"]["inputs"]["text"] == ["90", 0] and on["90"]["inputs"]["source"] == ["33", 0]
    off = adapter.compile(request("flux3-klein-sd-create-v1", prompt_upsampler=False))
    assert not {"30", "31", "32"} & set(off)
    assert off["33"]["inputs"] == {"switch": False, "on_false": ["2", 0]}
    links_closed(off)
    assert adapter.compile(request("flux3-klein-sd-create-v1")) == off


def test_ideogram_requires_json_object_prompt_without_rewriting(mod):
    adapter = mod.create_adapter()
    for prose in ("A red hat.", "[1, 2]", "{}"):
        with pytest.raises(mod.WorkflowRequestError):
            adapter.compile(request("ideogram4-create-v1", prompt=prose))


@pytest.mark.parametrize("bad", [
    {"references": [{"image": "filmsuite-ref-" + "0" * 32 + ".png [temp]", "role": "identity"}]},
    {"controls": {"negative": "x"}},
    {"controls": {"steps": 0}},
    {"controls": {"seed": -1}},
    {"prompt": "   "},
    {"target_id": "qwen-image-2.1-create-pe-v3-v2"},
])
def test_refusals(mod, bad):
    raw = request("anima-turbo-create-v1")
    raw.update(bad)
    with pytest.raises(mod.WorkflowRequestError):
        mod.create_adapter().compile(raw)


def test_output_size_matches_resolution_selector(mod):
    adapter = mod.create_adapter()
    assert adapter.output_size(request("moss-image-sft-create-v1"), []) == (1024, 1024)
    w, h = adapter.output_size(request("flux3-klein-sd-create-v1", aspect_ratio="16:9 (Widescreen)", megapixels=2.0), [])
    assert w % 16 == 0 and h % 16 == 0 and w > h


def test_static_health_reports_missing_upsampler_only_when_on(mod):
    adapter = mod.create_adapter()
    manifest, graph = adapter.load_assets("flux3-klein-sd-create-v1")
    info = {}
    for node in graph.values():
        inputs = {name: ["STRING", {}] for name in node["inputs"]}
        for name in ("unet_name", "clip_name", "vae_name"):
            if name in node["inputs"]:
                inputs[name] = [[node["inputs"][name]], {}]
        info.setdefault(node["class_type"], {"input": {"required": {}}})["input"]["required"].update(inputs)
    for s in manifest["slots"]:
        info[s["class_type"]]["input"][s["schema_group"]][s["input_name"]] = s["schema"]
    info["CLIPLoader"]["input"]["required"]["clip_name"] = [["qwen3vl_4b_int8_convrot.safetensors"], {}]
    # Changed by w17-img073 (IMG-073): "on" is the ticked box now; without the control the upsampler is off.
    on = adapter.static_health(request("flux3-klein-sd-create-v1", prompt_upsampler=True), info)
    assert on["missing_files"] == ["qwen3.5_9b_flux3_prompt_upsampler_int8_convrot.safetensors"]
    off = adapter.static_health(request("flux3-klein-sd-create-v1", prompt_upsampler=False), info)
    assert off["state"] == "ready_static" and off["inference_tested"] is False
    assert adapter.static_health(request("flux3-klein-sd-create-v1"), info) == off


def test_tampered_asset_rejected(mod, tmp_path):
    adapter = mod.create_adapter()
    target = "moss-image-sft-create-v1"
    manifest, graph = adapter.load_assets(target)
    folder = tmp_path / target
    folder.mkdir()
    (folder / "manifest.json").write_bytes(mod._shared().canonical_bytes(manifest))
    graph["17"]["inputs"]["steps"] = 999
    (folder / "workflow-api.json").write_bytes(mod._shared().canonical_bytes(graph))
    with pytest.raises(mod.WorkflowRequestError):
        mod.CatalogCreateWorkflowAdapter(asset_root=tmp_path).compile(request(target))


def test_catalog_registers_every_target(mod):
    catalog = mod._shared().load_catalog_module()
    view = catalog.catalog_view()
    found = {v["workflow"]["descriptor"]["target_id"]: f["id"] for f in view["families"] for v in f["variants"] if v.get("workflow")}
    for target, family in TARGETS.items():
        assert found[target] == family
        assert catalog.IMAGE_WORKFLOW_ADAPTERS[family] == "catalog_create_workflow_adapter"
