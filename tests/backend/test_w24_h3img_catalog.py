"""w24-h3img: P-H3-Image (PrunaAI LoRA on the MiniMax H3 FL2VA transformer) as an Image Create family.

Reference: PrunaAI/P-H3-Image-Comfy rev 44a0fb73 model card ("Recommended resolutions", "Workflows") and its
p-h3-image_lora_text_to_image.json. Offline: never contacts ComfyUI.
"""
import copy
import hashlib
import importlib.util
import json

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
TARGET = "p-h3-image-lora-t2i-v1"
# Model card table "Recommended resolutions", 8 MP column (ResolutionSelector 8 MP, multiple 32).
CARD_8MP = {"1:1 (Square)": (2912, 2912), "4:3 (Standard)": (3360, 2496), "3:4 (Portrait Standard)": (2496, 3360),
            "3:2 (Photo)": (3552, 2368), "2:3 (Portrait Photo)": (2368, 3552), "16:9 (Widescreen)": (3872, 2176),
            "9:16 (Portrait Widescreen)": (2176, 3872)}
CARD_SIGMAS = "1.0, 0.984753, 0.967905, 0.951688, 0.925372, 0.881923, 0.810083, 0.528718, 0.0"


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def adapter():
    return _load("w24_h3img_adapter", GEN / "p_h3_image_workflow_adapter.py").create_adapter()


@pytest.fixture(scope="module")
def mc():
    return _load("w24_h3img_catalog", GEN / "model_catalog.py")


def request(prompt="A red fishing boat at a stone quay at dawn.", **controls):
    return {"schema": "studio.image-workflow-request/1", "target_id": TARGET, "prompt": prompt, "controls": controls, "references": []}


def test_family_is_in_the_catalog_with_the_lora_route_files(mc):
    catalog = mc.load_catalog()
    family = next(f for f in catalog["families"] if f["id"] == "p_h3_image")
    assert family["kind"] == "image" and family["prompt_grammar"] == "h3_picture_n_literal"
    create = next(v for v in family["variants"] if v["id"] == "create")
    files = {role: spec["names"] for role, spec in create["files"].items()}
    assert files == {"diffusion_model": ["minimax_h3_fl2va_pruned_int8_convrot.safetensors"],
                     "lora": ["p-h3-image_lora_bf16.safetensors"],
                     "text_encoder": ["p-h3-image_text_encoder_int8_convrot.safetensors"],
                     "vae": ["p-h3-image_vae_int8_convrot.safetensors"]}
    assert not any("upsampler" in name for names in files.values() for name in names)  # owner: not installed
    assert mc.IMAGE_WORKFLOW_ADAPTERS["p_h3_image"] == "p_h3_image_workflow_adapter"
    assert create["workflow"]["descriptor"]["target_id"] == TARGET


def test_pinned_assets_match_their_fingerprints(adapter):
    manifest, graph = adapter.load_assets(TARGET)
    folder = ROOT / "workflows" / TARGET
    assert hashlib.sha256((folder / "workflow-api.json").read_bytes()).hexdigest() == manifest["workflow"]["api_sha256"]
    assert manifest["family"] == "p_h3_image" and manifest["operation"] == "create" and manifest["references"]["max"] == 0
    assert manifest["workflow"]["node_count"] == len(graph) == 16


def test_graph_is_the_card_recipe(adapter):
    graph = adapter.compile(request())
    by_class = {}
    for node_id, node in graph.items():
        by_class.setdefault(node["class_type"], []).append(node_id)
    lora = graph[by_class["LoraLoaderBypassModelOnly"][0]]["inputs"]
    assert lora["lora_name"] == "p-h3-image_lora_bf16.safetensors" and lora["strength_model"] == 1.0
    assert graph[lora["model"][0]]["inputs"]["unet_name"] == "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    shift = graph[by_class["MiniMaxH3SigmaShift"][0]]["inputs"]
    assert (shift["shift_video"], shift["shift_audio"]) == (1.0, 1.0)  # node defaults are 12/3: the card needs 1/1
    assert graph[by_class["ManualSigmas"][0]]["inputs"]["sigmas"] == CARD_SIGMAS  # 8 steps
    assert graph[by_class["KSamplerSelect"][0]]["inputs"]["sampler_name"] == "euler"
    clip = graph[by_class["CLIPLoader"][0]]["inputs"]
    assert clip["type"] == "minimax" and clip["clip_name"] == "p-h3-image_text_encoder_int8_convrot.safetensors"
    assert "TextGenerate" not in by_class and "ComfySwitchNode" not in by_class and "CFGGuider" not in by_class
    assert set(by_class["BasicGuider"]) and len(by_class["CLIPLoader"]) == 1


def test_prompt_and_seed_written_verbatim(adapter):
    raw = request("  Two people at a table.\nKeep 'A  B'.  ", seed=71)
    before = copy.deepcopy(raw)
    graph = adapter.compile(raw)
    assert raw == before
    cond = next(n for n in graph.values() if n["class_type"] == "PH3ImageConditioning")["inputs"]
    assert graph[cond["prompt"][0]]["inputs"]["value"] == raw["prompt"]
    assert next(n for n in graph.values() if n["class_type"] == "RandomNoise")["inputs"]["noise_seed"] == 71
    assert graph["90"] == {"class_type": "PreviewAny", "inputs": {"source": ["2", 0]}}


@pytest.mark.parametrize("aspect", sorted(CARD_8MP))
def test_sizes_are_the_card_table_at_8_mp(adapter, aspect):
    assert adapter.output_size(request(aspect_ratio=aspect, megapixels=8.0), []) == CARD_8MP[aspect]


def test_defaults_are_the_card_settings(adapter):
    manifest, _ = adapter.load_assets(TARGET)
    controls = {c["id"]: c for c in manifest["descriptor"]["controls"]}
    assert controls["megapixels"]["default"] == 8.0 and controls["megapixels"]["max"] == 16.0
    assert controls["lora_strength"]["default"] == 1.0 and controls["sampler"]["default"] == "euler"
    # w28-fix item 2b (IMG-219): the default is the project format 16:9, never the unasked square 1:1 (2912x2912).
    # w39-p2-size: at 8 MP, the card's best size (was about 2 MP); 2 MP stays offered.
    assert adapter.output_size(request(), []) == adapter.output_size(request(aspect_ratio="16:9 (Widescreen)", megapixels=8.0), []) == CARD_8MP["16:9 (Widescreen)"] != (2912, 2912)


# --- Edit (item 3): Picture 1 edited at 4 MP, Pictures 2..8 references with roles -----------------------------
EDIT = "p-h3-image-lora-edit-v1"
REF = "filmsuite-ref-" + "a" * 32 + ".png [temp]"
REF2 = "filmsuite-ref-" + "b" * 32 + ".png [temp]"


def edit_request(prompt="Put the hat from <Picture 2> on the person in <Picture 1>.", refs=None, **controls):
    refs = [{"image": REF, "role": "target"}, {"image": REF2, "role": "outfit"}] if refs is None else refs
    return {"schema": "studio.image-workflow-request/1", "target_id": EDIT, "prompt": prompt, "controls": controls, "references": refs}


def test_edit_variant_is_in_the_catalog(mc):
    family = next(f for f in mc.load_catalog()["families"] if f["id"] == "p_h3_image")
    assert [v["id"] for v in family["variants"]] == ["create", "edit"]
    edit = family["variants"][1]
    desc = edit["workflow"]["descriptor"]
    assert desc["target_id"] == EDIT and desc["capabilities"]["edit"] and desc["capabilities"]["multi_reference"]
    roles = {r["id"]: r for r in desc["media_roles"]}
    assert roles["target"]["max"] == 1 and roles["target"]["roles"] == ["target"]
    assert roles["references"]["max"] == 7  # card: up to 8 input images, Picture 1 included
    assert desc["output"]["size_policy"] == "first_reference"


def test_edit_compiles_picture_1_and_references_in_order(adapter):
    raw = edit_request(seed=3)
    before = copy.deepcopy(raw)
    graph = adapter.compile(raw)
    assert raw == before
    cond = graph["15"]["inputs"]
    assert graph[cond["images.image_1"][0]]["class_type"] == "ImageScaleToTotalPixels"
    scale = graph[cond["images.image_1"][0]]["inputs"]
    assert (scale["megapixels"], scale["resolution_steps"], scale["upscale_method"]) == (4.0, 32, "lanczos")
    assert graph[scale["image"][0]]["inputs"]["image"] == REF
    assert graph[cond["images.image_2"][0]] == {"class_type": "LoadImage", "inputs": {"image": REF2}}
    assert "images.image_3" not in cond and cond["vae"] == ["12", 0] and (cond["width"], cond["height"]) == (0, 0)
    text = graph[cond["prompt"][0]]["inputs"]["value"]
    assert text.startswith(raw["prompt"]) and text.endswith("<Picture 2> is the outfit reference.")
    assert graph["18"]["inputs"]["noise_seed"] == 3


SIX_SECTION_BRIEF = ("subject_definitions: <Picture 1> a woman in a grey coat on a pier.\nretention_analysis: keep her face.\n"
                     "detailed_description: she turns to the sea.\nshot_type: medium.\ndiegetic_sound: gulls.\n"
                     "non_diegetic_music: none.")


@pytest.mark.parametrize("count", [1, 3])
def test_edit_role_suffix_keeps_an_instruct_edit_one_paragraph(adapter, count):
    """w41-img-a F5: Pruna's prompt validator takes an instruct edit only as ONE paragraph; the role suffix was joined
    with a blank line (a second paragraph). It is joined with one space. A six-section brief is unchanged."""
    roles = ["outfit", "location", "object"][:count - 1]
    refs = [{"image": REF, "role": "target"}] + [{"image": REF2, "role": role} for role in roles]
    expected_suffix = " ".join(f"<Picture {i + 2}> is the {role} reference." for i, role in enumerate(roles))
    instruct = "Put her in the coat from the second picture and keep her face."
    text = adapter.compile(edit_request(prompt=instruct, refs=refs))["2"]["inputs"]["value"]
    if count == 1:
        assert text == instruct
    else:
        assert text == instruct + " " + expected_suffix
        assert "\n" not in text
    brief = adapter.compile(edit_request(prompt=SIX_SECTION_BRIEF, refs=refs))["2"]["inputs"]["value"]
    assert brief == SIX_SECTION_BRIEF + (("\n\n" + expected_suffix) if count > 1 else "")


def test_edit_takes_at_most_eight_pictures_and_picture_1_is_the_target(adapter):
    eight = [{"image": REF, "role": "target"}] + [{"image": REF2, "role": "reference"}] * 7
    graph = adapter.compile(edit_request(refs=eight))
    assert "images.image_8" in graph["15"]["inputs"] and "images.image_9" not in graph["15"]["inputs"]
    with pytest.raises(ValueError):
        adapter.compile(edit_request(refs=eight + [{"image": REF2, "role": "reference"}]))
    with pytest.raises(ValueError):
        adapter.compile(edit_request(refs=[{"image": REF, "role": "identity"}]))
    with pytest.raises(ValueError):
        adapter.compile(edit_request(refs=[]))
    alone = adapter.compile(edit_request(prompt="Make the sky overcast.", refs=[{"image": REF, "role": "target"}]))
    assert alone["2"]["inputs"]["value"] == "Make the sky overcast."


def test_edit_size_is_picture_1_at_4_mp(adapter):
    assert adapter.output_size(edit_request(), [{"width": 960, "height": 544}]) == (2720, 1536)
    assert adapter.output_size(edit_request(), [{"width": 1024, "height": 1024}]) == (2048, 2048)


def test_licence_is_recorded_for_every_p_h3_file():
    sources = json.loads((ROOT / "workflows" / "model-sources.json").read_text(encoding="utf-8"))
    for target in (TARGET, EDIT):
        names = sources["workflows"][target]["models"]
        assert "loras/p-h3-image_lora_bf16.safetensors" in names and "diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors" in names
        for name in names:
            entry = sources["models"][name]
            assert entry["license"] == "minimax-h3-community-license-agreement" and "/resolve/main/" not in entry["url"]
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert "**P-H3-Image**" in readme and "MiniMax H3 Community License Agreement" in readme and "Republic of Korea" in readme


def test_offered_only_on_real_render_evidence(mc):
    evidence = mc.load_evidence()
    for key, target in (("p_h3_image/create", TARGET), ("p_h3_image/edit", EDIT)):
        entry = evidence["variants"][key]
        assert entry["state"] == "rendered" and entry["target_id"] == target and entry["date"] == "2026-11-07"
    assert evidence["variants"]["p_h3_image/create"]["output"]["width"] == 3872  # 8 MP 16:9 (card table)
    catalog = mc.load_catalog()
    family = next(f for f in catalog["families"] if f["id"] == "p_h3_image")
    found = {k: {"names": [], "truncated": False} for k in mc.FOLDER_KINDS}
    for variant in family["variants"]:
        for role in variant["files"].values():
            found[role["folder"]]["names"].extend(role["names"])
    public = mc.public_catalog({"schema": catalog["schema"], "families": [family]}, found, None, "2026-11-07T00:00:00Z", evidence)
    for variant in public["families"][0]["variants"]:
        assert variant["workflow"]["availability"] == "runnable" and variant["suite_targets"] == [variant["workflow"]["target_id"]]
    gone = dict(found, loras={"names": [], "truncated": False})
    off = mc.public_catalog({"schema": catalog["schema"], "families": [family]}, gone, None, "2026-11-07T00:00:00Z", evidence)
    assert off["families"][0]["variants"][0]["workflow"]["reason"] == "Missing model files: p-h3-image_lora_bf16.safetensors"


def test_hermes_reaches_create_and_edit_like_the_hand(mc, monkeypatch):
    """continuo_image_catalog (Hermes) lists both P-H3 targets runnable like the picker; submit is continuo_image_workflow_submit."""
    import copy
    import importlib.util
    import json
    from tests.backend.helpers import add_hermes_agent_to_sys_path, repository_root
    add_hermes_agent_to_sys_path()
    root = repository_root() / "backend/film-suite"
    spec = importlib.util.spec_from_file_location("film_suite_agent_h3img_test", root / "__init__.py", submodule_search_locations=[str(root)])
    agent = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(agent)
    catalog = mc.load_catalog()
    found = {k: {"names": [], "truncated": False} for k in mc.FOLDER_KINDS}
    for family in catalog["families"]:
        for variant in family["variants"]:
            for role in variant["files"].values():
                found[role["folder"]]["names"].extend(role["names"])
    evidence = copy.deepcopy(mc.load_evidence())
    real_spec = importlib.util.spec_from_file_location

    def patched(name, location, *a, **k):
        result = real_spec(name, location, *a, **k)
        if name == "film_suite_agent_model_catalog":
            loader = result.loader

            class Loader:
                def create_module(self, s):
                    return None

                def exec_module(self, module):
                    loader.exec_module(module)
                    module.build_public_catalog = lambda classes, readiness=None: module.public_catalog(module.load_catalog(), found, classes, "t", evidence, readiness=readiness)
            result.loader = Loader()
        return result

    monkeypatch.setattr(agent.importlib.util, "spec_from_file_location", patched)
    # Changed by w45-s1 item 2: availability is the engine's readiness answer; the render is a fact behind it.
    monkeypatch.setattr(agent, "_image_readiness_now", lambda: {t: {"ready": True, "state": "ready_static", "reason": "Ready on ComfyUI 0.45.0"} for t in (TARGET, EDIT)})
    rows = [r for r in json.loads(agent._handle_image_catalog({}))["models"] if r["family"] == "p_h3_image"]
    assert {(r["variant"], r["target_id"], r["availability"]) for r in rows} == {
        ("create", TARGET, "runnable"), ("edit", EDIT, "runnable")}
    assert all(r["reason"].startswith("Ready on ComfyUI 0.45.0 · Rendered 2026-11-07") for r in rows)
    source = (root / "agent_tools.py").read_text(encoding="utf-8")
    assert '"continuo_image_workflow_submit", "POST", "/projects/image-producer/workflow-submit"' in source
