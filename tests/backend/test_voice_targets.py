"""Voice V1 item 1 (lane fs-voice): kind voice in the model catalog and the pinned voice targets.

Offline: the pinned graphs and manifests in workflows/, the catalog JSON, and a recorded
/object_info fixture of the live nodes.  Nothing contacts ComfyUI.
"""
from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
import sys

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
WORKFLOWS = ROOT / "workflows"
TARGETS = ("omnivoice-clone-v1", "omnivoice-design-v1", "drama3-clone-v1")


def _load(name, relative):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def vt():
    return _load("voice_targets_under_test", "backend/film-suite/dashboard/voice/targets.py")


@pytest.fixture(scope="module")
def mc():
    return _load("voice_model_catalog_under_test", "backend/film-suite/dashboard/generation/model_catalog.py")


def _object_info():
    """The live inputs of every class the voice graphs use (live object_info, names only)."""
    ov = {k: ["X", {}] for k in ("model", "text", "ref_text", "instruct", "preprocess_prompt", "steps", "guidance_scale", "t_shift", "speed",
                                 "duration", "device", "dtype", "attention", "seed", "position_temperature", "class_temperature",
                                 "layer_penalty_factor", "denoise", "postprocess_output", "keep_model_loaded")}
    clone = {**ov, "ref_audio": ["AUDIO", {}]}
    design = {k: v for k, v in ov.items() if k not in ("ref_text", "instruct", "preprocess_prompt")}
    design["voice_instruct"] = ["STRING", {}]
    return {
        "LoadAudio": {"input": {"required": {"audio": ["COMBO", {}]}}},
        "SaveAudio": {"input": {"required": {"audio": ["AUDIO", {}], "filename_prefix": ["STRING", {}]}}},
        "OmniVoiceVoiceCloneTTS": {"input": {"required": clone, "optional": {"whisper_model": ["WHISPER_ASR", {}]}}},
        "OmniVoiceVoiceDesignTTS": {"input": {"required": design}},
        "Drama3Loader": {"input": {"required": {k: ["X", {}] for k in ("model_name", "experts", "expert_cache_gb", "second_gpu", "split_layer", "vram_expert_layers")}}},
        "Drama3CodecLoader": {"input": {"required": {"codec_name": ["COMBO", {}]}}},
        "Drama3EncodeVoice": {"input": {"required": {"codec": ["X", {}], "audio": ["AUDIO", {}], "transcript": ["STRING", {}]}}},
        "Drama3Generate": {"input": {"required": {k: ["X", {}] for k in ("model", "text", "voices", "seed", "temperature", "top_p", "top_k", "max_frames", "split_long_text", "speakers")}}},
        "Drama3Decode": {"input": {"required": {"codec": ["X", {}], "codes": ["X", {}], "shorten_long_pauses": ["BOOLEAN", {}]}}},
    }


MODELS = {"omnivoice": ["OmniVoice\\model.safetensors", "OmniVoice\\config.json"],
          "diffusion_models": ["drama3_fp8experts_bf16.safetensors"], "vae": ["drama3_codec.safetensors"]}


def test_catalog_knows_kind_voice_with_both_engines(mc):
    catalog = mc.load_catalog()
    voice = {f["id"]: f for f in catalog["families"] if f["kind"] == "voice"}
    assert set(voice) == {"omnivoice", "drama3"}
    assert voice["omnivoice"]["variants"][0]["operations"] == ["speak_clone", "speak_design"]
    assert voice["drama3"]["variants"][0]["suite_targets"] == ["drama3-clone-v1"]
    for family in voice.values():
        for variant in family["variants"]:
            for target in variant["suite_targets"]:
                assert (WORKFLOWS / target / "manifest.json").is_file()


def test_voice_families_are_opt_in_so_image_and_shoot_keep_their_answer(mc):
    catalog = mc.load_catalog()
    found = {k: {"names": [], "truncated": False} for k in mc.FOLDER_KINDS}
    default = mc.public_catalog(catalog, found, None, "t")
    assert {f["kind"] for f in default["families"]} == {"image", "video"}
    voice = mc.public_catalog(catalog, found, None, "t", kinds=("voice",))
    assert [f["id"] for f in voice["families"]] == ["omnivoice", "drama3"]
    assert "source" not in json.dumps(voice) and "folder" not in json.dumps(voice)


@pytest.mark.parametrize("target_id", TARGETS)
def test_every_pinned_graph_verifies_and_keeps_model_loaded_false(vt, target_id):
    target = vt.load_target(target_id)
    manifest, graph = target["manifest"], target["graph"]
    api = (WORKFLOWS / target_id / "workflow-api.json").read_bytes()
    assert hashlib.sha256(api).hexdigest() == manifest["api_sha256"]
    holders = [node_id for node_id, node in graph.items() if "keep_model_loaded" in node["inputs"]]
    for node_id in holders:
        assert graph[node_id]["inputs"]["keep_model_loaded"] is False
        assert manifest["fixed"][f"/{node_id}/inputs/keep_model_loaded"] is False
    assert bool(holders) == (manifest["engine"] == "omnivoice")


def test_a_graph_with_keep_model_loaded_true_is_refused(vt):
    target = vt.load_target("omnivoice-clone-v1")
    graph = copy.deepcopy(target["graph"])
    graph["2"]["inputs"]["keep_model_loaded"] = True
    api = json.dumps(graph).encode()
    manifest = {**target["manifest"], "api_sha256": hashlib.sha256(api).hexdigest()}
    with pytest.raises(vt.VoiceTargetError, match="fixed value|keep_model_loaded"):
        vt.validate(manifest, graph, api)
    # Also when the manifest stops asserting it.
    manifest2 = copy.deepcopy(manifest)
    manifest2["fixed"].pop("/2/inputs/keep_model_loaded")
    with pytest.raises(vt.VoiceTargetError, match="keep_model_loaded must be pinned false"):
        vt.validate(manifest2, graph, api)


def test_a_changed_graph_byte_is_refused(vt, tmp_path):
    for target_id in TARGETS:
        (tmp_path / target_id).mkdir()
        for name in ("manifest.json", "workflow-api.json"):
            (tmp_path / target_id / name).write_bytes((WORKFLOWS / target_id / name).read_bytes())
    api = tmp_path / "drama3-clone-v1" / "workflow-api.json"
    api.write_bytes(api.read_bytes().replace(b'"temperature": 1.0', b'"temperature": 1.5'))
    with pytest.raises(vt.VoiceTargetError, match="sha256"):
        vt.load_target("drama3-clone-v1", root=tmp_path)


def test_compile_writes_only_declared_pointers(vt):
    target = vt.load_target("drama3-clone-v1")
    graph = vt.compile_graph(target, text="Your mother used to say the gulls know first.", values={"seed": 7, "temperature": 0.8},
                             reference="abc.wav [temp]", words="The tide's turning.")
    before = target["graph"]
    changed = {(n, k) for n in graph for k in graph[n]["inputs"] if graph[n]["inputs"][k] != before[n]["inputs"][k]}
    assert changed == {("5", "text"), ("3", "audio"), ("4", "transcript"), ("5", "seed"), ("5", "temperature")}
    with pytest.raises(vt.VoiceTargetError, match="no setting steps"):
        vt.compile_graph(target, text="x", values={"steps": 3}, reference="a.wav [temp]", words="w")
    with pytest.raises(vt.VoiceTargetError, match="needs the words"):
        vt.compile_graph(target, text="x", values={}, reference="a.wav [temp]", words=" ")
    with pytest.raises(vt.VoiceTargetError, match="Temperature must be"):
        vt.compile_graph(target, text="x", values={"temperature": 3.0}, reference="a.wav [temp]", words="w")


def test_directions_and_cues_follow_the_engine(vt):
    drama = vt.load_target("drama3-clone-v1")["manifest"]
    omni = vt.load_target("omnivoice-clone-v1")["manifest"]
    assert vt.render_text("Na, endlich. {cue:sigh}", "softer, to himself", drama) == ("[softer, to himself] Na, endlich. [sighs]", [])
    text, warnings = vt.render_text("Na, endlich. {cue:whisper}", "[softer]", omni)
    assert text == "Na, endlich." and len(warnings) == 2 and "whisper" in warnings[0] and "[softer]" in warnings[1]


def test_public_target_has_no_pointer_file_or_graph(vt):
    for target_id in TARGETS:
        public = vt.public_target(vt.load_target(target_id)["manifest"])
        text = json.dumps(public)
        assert "pointer" not in text and "safetensors" not in text and "inputs" not in text
        sections = {c["section"] for c in public["controls"]}
        assert sections <= {"delivery", "pauses", "performance"}
    drama = vt.public_target(vt.load_target("drama3-clone-v1")["manifest"])
    # Only controls the engine really has: Drama 3 has temperature/top_p/top_k, no speed or steps.
    assert {c["id"] for c in drama["controls"]} == {"seed", "temperature", "top_p", "top_k", "shorten_long_pauses"}


def test_health_is_ready_on_the_live_snapshot_and_fails_closed_with_reasons(vt):
    for target_id in TARGETS:
        manifest = vt.load_target(target_id)["manifest"]
        assert vt.health(manifest, _object_info(), MODELS) == {"ready": True, "reasons": []}
    drama = vt.load_target("drama3-clone-v1")["manifest"]
    assert vt.health(drama, None, MODELS) == {"ready": False, "reasons": ["The local engine is not running"]}
    info = _object_info()
    del info["Drama3EncodeVoice"]
    info["Drama3Decode"]["input"]["required"].pop("shorten_long_pauses")
    out = vt.health(drama, info, {"diffusion_models": [], "vae": None})
    assert out["ready"] is False and out["reasons"] == [
        "Node Drama3EncodeVoice is not installed",
        "Node Drama3Decode no longer has the input shorten_long_pauses",
        "Model file drama3_fp8experts_bf16.safetensors is missing",
        "Model folder vae could not be read",
    ]
