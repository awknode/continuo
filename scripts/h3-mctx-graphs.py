"""Build the pinned H3 graphs of lane fs-obvb (reproducible; run from the worktree root).

* frames-v1 / references-v1: the save node becomes H3TrimAndSaveVideoWithMCtx (pins unwired =
  root take) + PreviewAny on its path (the only way the path reaches /history).
* three continuation targets from the fs-obvpm A/B graph (tools/graphs.py obv_pinned):
  ref2va int8, qwen3vl nvfp4, shift 12/3, res_multistep/simple/20, MiniMaxH3ReferenceToVideo
  without references, H3LoadMCtx -> H3MCtxPinSpec -> H3MCtxApplyPins(feather 8) -> sampler ->
  H3TrimAndSaveVideoWithMCtx.  Video VAE = the int8_convrot VAE the Suite's takes decode with.
"""
import copy
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
W = ROOT / "workflows"
FOLDER = "studio-h3"


def dump(obj):
    return (json.dumps(obj, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def save_node(prefix, pins=None):
    node = {"class_type": "H3TrimAndSaveVideoWithMCtx", "inputs": {
        "audio": ["16", 0], "base_folder": FOLDER, "crf": 19, "filename_prefix": prefix,
        "images": ["15", 0], "metadata": "", "samples": ["14", 0], "save_conditioning": False}}
    if pins:
        node["inputs"]["pins"] = pins
    return node


PREVIEW = {"class_type": "PreviewAny", "inputs": {"source": ["19", 0]}}
OUTPUT = {"node_id": "20", "accepted_keys": ["text"], "required_folder_type": "output", "extension": ".mp4",
          "mime": "video/mp4", "retrieve_via": "/view", "path_text_folder": FOLDER,
          "sidecar_suffix": ".mctx.safetensors"}
SAVE_CLASSES = {"H3TrimAndSaveVideoWithMCtx", "PreviewAny"}


def legacy(node_id):
    """The SaveVideo output of the graph before fs-obvb: a job submitted on it and polled after the upgrade."""
    return {"node_id": node_id, "accepted_keys": ["images", "videos", "video"]}


def convert_existing(target, prefix):
    d = W / target
    graph = json.loads((d / "workflow-api.json").read_text(encoding="utf-8"))
    manifest = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
    if graph["19"]["class_type"] == "SaveVideo":
        del graph["18"]
        graph["19"] = save_node(prefix)
        graph["20"] = copy.deepcopy(PREVIEW)
    raw = dump(dict(sorted(graph.items(), key=lambda kv: kv[0])))
    graph = json.loads(raw)
    fixed = {k: v for k, v in manifest["fixed_assertions"].items() if not k.startswith(("/18/", "/19/"))}
    fixed["/19/class_type"] = "H3TrimAndSaveVideoWithMCtx"
    fixed["/19/inputs/base_folder"] = FOLDER
    fixed["/19/inputs/filename_prefix"] = prefix
    fixed["/20/class_type"] = "PreviewAny"
    manifest["fixed_assertions"] = fixed
    classes = (set(manifest["required_classes"]) - {"SaveVideo", "CreateVideo"}) | SAVE_CLASSES
    manifest["required_classes"] = sorted(classes)
    manifest["output"] = {**OUTPUT, "legacy_output": legacy("19")}
    manifest["workflow"]["api_sha256"] = hashlib.sha256(raw).hexdigest()
    manifest["workflow"]["node_count"] = len(graph)
    src = manifest["workflow"]["source"]
    note = "; fs-obvb: saved as a take pair (mp4 + mctx sidecar) by H3TrimAndSaveVideoWithMCtx, pins unwired (root take), path via PreviewAny"
    if "fs-obvb" not in src:
        manifest["workflow"]["source"] = src + note
    (d / "workflow-api.json").write_bytes(raw)
    (d / "manifest.json").write_bytes(dump(manifest))
    print(target, len(graph), manifest["workflow"]["api_sha256"])


def base():
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "minimax_h3_ref2va_pruned_int8_convrot.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", "device": "default", "type": "minimax"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": "minimax_h3_video_vae_int8_convrot.safetensors"}},
        "4": {"class_type": "VAELoader", "inputs": {"vae_name": "minimax_h3_audio_vae_fp32.safetensors"}},
        "5": {"class_type": "MiniMaxH3SigmaShift", "inputs": {"model": ["1", 0], "shift_audio": 3.0, "shift_video": 12.0}},
        "8": {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": {"audio_vae": ["4", 0], "clip": ["2", 0], "height": 544, "length": 192,
              "prompt": "__STUDIO_PROMPT__", "ref_image_size": "match", "vae": ["3", 0], "width": 960}},
        "9": {"class_type": "PrimitiveInt", "inputs": {"value": 1}},
        "10": {"class_type": "RandomNoise", "inputs": {"noise_seed": ["9", 0]}},
        "11": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "res_multistep"}},
        "12": {"class_type": "BasicScheduler", "inputs": {"denoise": 1.0, "model": ["5", 0], "scheduler": "simple", "steps": 20}},
        "13": {"class_type": "BasicGuider", "inputs": {"conditioning": ["60", 0], "model": ["5", 0]}},
        "14": {"class_type": "SamplerCustomAdvanced", "inputs": {"guider": ["13", 0], "latent_image": ["60", 1], "noise": ["10", 0],
               "sampler": ["11", 0], "sigmas": ["12", 0]}},
        "15": {"class_type": "VAEDecode", "inputs": {"samples": ["14", 0], "vae": ["3", 0]}},
        "16": {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["14", 0], "vae": ["4", 0]}},
        "20": copy.deepcopy(PREVIEW),
        "60": {"class_type": "H3MCtxApplyPins", "inputs": {"audio_denoise": 0.0, "audio_vae": ["4", 0], "conditioning": ["8", 0],
               "freeze_audio": False, "latent": ["8", 1], "masked_audio_feather": 8, "pin_specs": ["50", 0],
               "snap_window_down_to_available": False, "video_vae": ["3", 0]}},
    }


def load(nid, placeholder):
    return {"class_type": "H3LoadMCtx", "inputs": {"clip": placeholder, "create_pins": "none", "pin_window": "39"}}


def spec(mctx, take_from, place, mode, prev=None):
    node = {"class_type": "H3MCtxPinSpec", "inputs": {
        "audio_window": 0, "mask_hold": 0.0, "mask_ramp_edge": 0.0, "mask_ramp_frames": 0, "mctx": [mctx, 0],
        "mode": mode, "place": place, "place_at_frame": 0, "take_from": take_from, "take_from_frame": 0, "window": "39"}}
    if prev:
        node["inputs"]["pin_specs"] = [prev, 0]
    return node


CONT = {
    "minimax-h3-extend-mctx-v1": ("MiniMax H3 · Extend", "extend", "Studio_MiniMax_H3_extend"),
    "minimax-h3-prepend-mctx-v1": ("MiniMax H3 · Prepend", "prepend", "Studio_MiniMax_H3_prepend"),
    "minimax-h3-bridge-mctx-v1": ("MiniMax H3 · Bridge", "bridge", "Studio_MiniMax_H3_bridge"),
}


def build_continuation(target):
    label, role, prefix = CONT[target]
    g = base()
    g["40"] = load("40", "__STUDIO_SOURCE__")
    if role == "extend":
        g["50"] = spec("40", "tail", "before", "masked")
    elif role == "prepend":
        g["50"] = spec("40", "head", "after", "both")
    else:
        g["41"] = load("41", "__STUDIO_TARGET__")
        g["49"] = spec("40", "tail", "before", "masked")
        g["50"] = spec("41", "head", "after", "both", prev="49")
    g["19"] = save_node(prefix, pins=["60", 2])
    raw = dump(dict(sorted(g.items(), key=lambda kv: kv[0])))
    g = json.loads(raw)
    frames = json.loads((W / "minimax-h3-frames-v1" / "manifest.json").read_text(encoding="utf-8"))
    pointers = ["/8/inputs/prompt", "/8/inputs/width", "/8/inputs/height", "/8/inputs/length", "/9/inputs/value",
                "/11/inputs/sampler_name", "/12/inputs/steps", "/12/inputs/scheduler", "/40/inputs/clip",
                "/50/inputs/take_from", "/50/inputs/take_from_frame"]
    if role == "bridge":
        pointers += ["/41/inputs/clip", "/49/inputs/take_from", "/49/inputs/take_from_frame"]
    fixed = {"/5/inputs/shift_video": 12.0, "/5/inputs/shift_audio": 3.0, "/8/class_type": "MiniMaxH3ReferenceToVideo",
             "/19/class_type": "H3TrimAndSaveVideoWithMCtx", "/19/inputs/base_folder": FOLDER,
             "/19/inputs/filename_prefix": prefix, "/20/class_type": "PreviewAny", "/60/inputs/masked_audio_feather": 8,
             "/50/inputs/mode": "both" if role != "extend" else "masked", "/50/inputs/window": "39"}
    if role == "bridge":
        fixed["/49/inputs/mode"] = "masked"
        fixed["/49/inputs/window"] = "39"
    live = [
        {"class_type": "H3MCtxPinSpec", "input": "mode", "kind": "combo", "includes": ["masked", "both"]},
        {"class_type": "H3MCtxPinSpec", "input": "take_from", "kind": "combo", "includes": ["head", "tail", "at_frame"]},
        {"class_type": "H3MCtxPinSpec", "input": "window", "kind": "combo", "includes": ["39"]},
        {"class_type": "H3MCtxApplyPins", "input": "pin_specs", "kind": "present"},
        {"class_type": "H3TrimAndSaveVideoWithMCtx", "input": "pins", "kind": "present"},
        {"class_type": "MiniMaxH3ReferenceToVideo", "input": "length", "kind": "range", "covers": [90, 396]},
        {"class_type": "KSamplerSelect", "input": "sampler_name", "kind": "combo", "includes": ["res_multistep", "er_sde", "euler"]},
        {"class_type": "BasicScheduler", "input": "scheduler", "kind": "combo", "includes": ["simple", "beta"]},
        {"class_type": "BasicScheduler", "input": "steps", "kind": "range", "covers": [1, 100]},
    ]
    manifest = {
        "schema": "studio.comfy-workflow/1",
        "id": target,
        "version": 1,
        "display_name": label,
        "provider_id": "comfyui-local",
        "prompt_policy": "literal",
        "runtime_compatibility": copy.deepcopy(frames["runtime_compatibility"]),
        "workflow": {
            "api_file": "workflow-api.json",
            "api_sha256": hashlib.sha256(raw).hexdigest(),
            "node_count": len(g),
            "source": "fs-obvpm A/B winner (out/fs-obvpm/tools/graphs.py obv_pinned): OBVPM comfyui-obvpm-timeline 0.1.4 "
                      "(commit 03a4b83) H3LoadMCtx -> H3MCtxPinSpec (39-frame window; extend masked, arriving side both) -> "
                      "H3MCtxApplyPins (audio feather 8) -> SamplerCustomAdvanced -> H3TrimAndSaveVideoWithMCtx; generator "
                      "MiniMaxH3ReferenceToVideo without references, ref2va int8, shift 12/3, res_multistep/simple/20; video VAE "
                      "int8_convrot = the VAE the Suite's own takes decode with (the held window decodes identically on both sides)",
        },
        "capabilities": {
            "modalities": ["video_continuation"],
            "continuation": role,
            "audio": "required_generated",
            "duration": {"unit": "seconds", "min": 2, "max": 14, "default": 6, "request_type": "integer_seconds", "fps": 24,
                         "effective_frames": {"rule": "av_grid_window_39", "window": 39, "modulus": 51,
                                              "minimum_new_frames": 63 if role == "bridge" else 51}},
            "canvas_rule": "source_sidecar",
            "media_roles": ([{"id": "source", "kind": "take", "max": 1, "sidecar": "required"}]
                            + ([{"id": "target", "kind": "take", "max": 1, "sidecar": "required"}] if role == "bridge" else [])),
            "pin_modes": ({"source": "masked", "target": "both"} if role == "bridge"
                          else {"source": "masked" if role == "extend" else "both"}),
        },
        "defaults": {"duration_seconds": 6, "steps": 20, "sampler_name": "res_multistep", "scheduler": "simple"},
        "mutable_json_pointers": pointers,
        "fixed_assertions": fixed,
        "models": {
            "diffusion_model": {"folder": "diffusion_models", "filename": "minimax_h3_ref2va_pruned_int8_convrot.safetensors", "assertion_pointer": "/1/inputs/unet_name"},
            "text_encoder": {"folder": "text_encoders", "filename": "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", "assertion_pointer": "/2/inputs/clip_name"},
            "video_vae": {"folder": "vae", "filename": "minimax_h3_video_vae_int8_convrot.safetensors", "assertion_pointer": "/3/inputs/vae_name"},
            "audio_vae": {"folder": "vae", "filename": "minimax_h3_audio_vae_fp32.safetensors", "assertion_pointer": "/4/inputs/vae_name"},
        },
        "required_classes": sorted({n["class_type"] for n in g.values()}),
        "live_schema": live,
        "output": dict(OUTPUT),
        "policy": {
            "graph_mutation": "declared_pointers_only",
            "custom_node_install": "never",
            "model_download": "never_automatic",
            "submission_requires_explicit_user_intent": True,
            "overwrite_comfy_output": False,
            "media_delivery": "stage_take_pair_to_output_then_remove",
            "comfy_input_folder": "never",
        },
    }
    d = W / target
    d.mkdir(exist_ok=True)
    (d / "workflow-api.json").write_bytes(raw)
    (d / "manifest.json").write_bytes(dump(manifest))
    print(target, len(g), manifest["workflow"]["api_sha256"])


def convert_t2v():
    """minimax-h3-t2v (+ its sampling-v2 projection): CreateVideo 105:91 + SaveVideo 92 -> take pair save 92 + PreviewAny 93."""
    d = W / "minimax-h3-t2v"
    graph = json.loads((d / "workflow-api.json").read_text(encoding="utf-8"))
    manifest = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
    if graph["92"]["class_type"] == "SaveVideo":
        del graph["105:91"]
        graph["92"] = {"_meta": {"title": "H3 MCtx Trim and Save Video"}, "class_type": "H3TrimAndSaveVideoWithMCtx", "inputs": {
            "audio": ["105:23", 0], "base_folder": FOLDER, "crf": 19, "filename_prefix": "Studio_MiniMax_H3",
            "images": ["105:10", 0], "metadata": "", "samples": ["105:14", 0], "save_conditioning": False}}
        graph["93"] = {"_meta": {"title": "Preview as Text"}, "class_type": "PreviewAny", "inputs": {"source": ["92", 0]}}
    raw = dump(graph)
    graph = json.loads(raw)
    fixed = {k: v for k, v in manifest["fixed_assertions"].items() if not k.startswith(("/105:91/", "/92/"))}
    fixed["/92/class_type"] = "H3TrimAndSaveVideoWithMCtx"
    manifest["fixed_assertions"] = fixed
    manifest["required_classes"] = sorted((set(manifest["required_classes"]) - {"SaveVideo", "CreateVideo"}) | SAVE_CLASSES)
    manifest["output"] = {**OUTPUT, "node_id": "93", "legacy_output": legacy("92")}
    manifest["workflow"]["api_sha256"] = hashlib.sha256(raw).hexdigest()
    manifest["workflow"]["node_count"] = len(graph)
    if "fs-obvb" not in manifest["workflow"]["source"]:
        manifest["workflow"]["source"] += (" fs-obvb: the save is a take pair (mp4 + mctx sidecar) by H3TrimAndSaveVideoWithMCtx"
                                           " (pins unwired, a root take); its path reaches /history through PreviewAny.")
    (d / "workflow-api.json").write_bytes(raw)
    (d / "manifest.json").write_bytes(dump(manifest)[:-1])  # this manifest has no final newline
    print("minimax-h3-t2v", len(graph), manifest["workflow"]["api_sha256"])


if __name__ == "__main__":
    convert_t2v()
    convert_existing("minimax-h3-frames-v1", "Studio_MiniMax_H3_frames")
    convert_existing("minimax-h3-references-v1", "Studio_MiniMax_H3_references")
    for t in CONT:
        build_continuation(t)
