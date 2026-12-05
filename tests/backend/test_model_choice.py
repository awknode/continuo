"""Model roles per target, the files that fit each role and why a file does not fit (generation/model_choice.py).

Every model file here is a synthetic safetensors header in a temp ComfyUI root; no test reads the machine's real model
folders (the root is passed explicitly and the models-folder setting is patched to None).
"""
from __future__ import annotations

import copy
import importlib.util
import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import repository_root

MODULE = repository_root() / "backend/film-suite/dashboard/generation/model_choice.py"
FRAMES = "minimax-h3-frames-v1"
FL2VA = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
LAYOUT = {"blocks.0.attn.weight": [64, 64], "blocks.0.attn.bias": [64], "audio_patch_proj.weight": [32, 16],
          "final_layer.video_out.weight": [128, 64]}
TURBO = "minimax_h3_turbo_v4_step600_ema_pruned_comfyui.safetensors"
# module -> [out, in] of a small H3-like model, written like the int8 files (weight, weight_scale, comfy_quant), which
# keep each module's weight as [out, in]
_SIZES = {"attn.out_proj": [64, 128], "attn.qkv_proj": [192, 64], "mlp.fc1": [256, 64], "mlp.fc2": [64, 256]}
LORA_MODULES = [f"blocks.{n}.{module}" for n in range(2) for module in _SIZES]
LORA_MODEL: dict[str, list[int]] = {"adaln_proj.linear.weight": [96, 8], "adaln_proj.linear.bias": [96],
                                    "blocks.0.norm1.weight": [64]}
for _module in LORA_MODULES:
    _out, _in = _SIZES[_module.split(".", 2)[2]]
    LORA_MODEL.update({f"{_module}.weight": [_out, _in], f"{_module}.weight_scale": [_out, 1], f"{_module}.comfy_quant": [72]})


def lora_tensors(modules: list[str], *, rank: int, convention: str = "peft", alpha: bool = False) -> dict[str, list[int]]:
    """A LoRA's header for ``modules`` of LORA_MODEL (or of no model, for names it lacks: 64 in and out)."""
    out: dict[str, list[int]] = {}
    for module in modules:
        size = LORA_MODEL.get(f"{module}.weight", [64, 64])
        if convention == "kohya":
            base = "lora_unet_" + module.replace(".", "_")
            out[f"{base}.lora_down.weight"], out[f"{base}.lora_up.weight"] = [rank, size[1]], [size[0], rank]
            out[f"{base}.alpha"] = []
        else:
            base = f"diffusion_model.{module}"
            out[f"{base}.lora_A.weight"], out[f"{base}.lora_B.weight"] = [rank, size[1]], [size[0], rank]
            if alpha:
                out[f"{base}.alpha"] = []
    return out


def load_module():
    spec = importlib.util.spec_from_file_location("film_suite_model_choice_test", MODULE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def write_safetensors(path: Path, tensors: dict[str, list[int]], metadata: dict[str, str] | None = None) -> None:
    header: dict = {name: {"dtype": "F16", "shape": shape, "data_offsets": [0, 0]} for name, shape in tensors.items()}
    if metadata:
        header["__metadata__"] = metadata
    raw = json.dumps(header).encode("utf-8")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<Q", len(raw)) + raw + b"\0" * 16)


class ModelChoiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.mc = load_module()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.root = self.tmp / "ComfyUI"
        self.models = self.root / "models"
        self.models.mkdir(parents=True)
        patcher = mock.patch.object(self.mc, "comfy_models", lambda: None)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.mc.forget_headers()
        write_safetensors(self.models / "diffusion_models" / FL2VA, LAYOUT)

    def role(self, target: str, role_id: str) -> dict:
        return next(role for role in self.mc.roles(target) if role["role"] == role_id)

    def answer(self, name: str, role_id: str = "diffusion_model", target: str = FRAMES) -> dict:
        return self.mc.check(self.role(target, role_id), name, root=self.root)

    # --- the role table ---------------------------------------------------------------------------------------------

    def test_roles_of_an_h3_video_target_come_from_its_manifest_with_loader_and_default(self) -> None:
        roles = {role["role"]: role for role in self.mc.roles(FRAMES)}
        self.assertEqual(set(roles), {"diffusion_model", "text_encoder", "video_vae", "audio_vae", "turbo_lora"})
        self.assertEqual(roles["diffusion_model"]["default"], FL2VA)
        self.assertEqual(roles["diffusion_model"]["folder"], "diffusion_models")
        self.assertEqual(roles["diffusion_model"]["pointers"], [{"graph": None, "pointer": "/1/inputs/unet_name"}])
        self.assertEqual(roles["diffusion_model"]["loader"], {"class_type": "UNETLoader", "input": "unet_name"})
        self.assertEqual(roles["turbo_lora"]["folder"], "loras")
        self.assertEqual(roles["video_vae"]["label"], "video VAE")

    def test_roles_of_an_image_workflow_without_models_block_are_located_in_the_graph(self) -> None:
        roles = {role["role"]: role for role in self.mc.roles("minimax-h3-image-create-v1")}
        self.assertEqual(roles["vae"]["default"], "minimax_h3_image_vae_fp16.safetensors")
        self.assertEqual(roles["vae"]["loader"]["class_type"], "VAELoader")
        self.assertEqual(roles["diffusion_model"]["default"], "minimax_h3_image_pruned_int8_convrot.safetensors")

    def test_roles_of_music_and_edit_targets(self) -> None:
        sa3 = {role["role"]: role for role in self.mc.roles("sa3-small-music-v1")}
        self.assertEqual(sa3["checkpoint"]["pointers"], [{"graph": "main", "pointer": "/1/inputs/ckpt_name"}])
        self.assertEqual(sa3["checkpoint"]["folder"], "checkpoints")
        loops = {role["role"]: role for role in self.mc.roles("foundation1-loop-v1")}
        self.assertEqual(sorted(loops), ["checkpoint_keybed", "checkpoint_loop", "text_encoder"])
        self.assertEqual(len(loops["text_encoder"]["pointers"]), 2)  # one file in both graphs is one role
        kroma = {role["role"]: role for role in self.mc.roles("krea2-edit-kroma-v1")}
        self.assertEqual(kroma["lora"]["folder"], "loras")
        self.assertEqual(kroma["diffusion_model"]["default"], "kroma-v0.3.1-turbo-opd-int8-convrot.safetensors")

    def test_an_unknown_target_is_refused_in_words(self) -> None:
        with self.assertRaises(self.mc.ModelChoiceError) as caught:
            self.mc.roles("no-such-target")
        self.assertEqual(caught.exception.code, "unknown_target")
        self.assertIn("no-such-target", str(caught.exception))

    # --- candidates ---------------------------------------------------------------------------------------------------

    def test_candidates_include_a_file_that_sits_only_in_a_second_base_path(self) -> None:
        first, second = self.tmp / "first", self.tmp / "second"
        (self.root / "extra_model_paths.yaml").write_text(
            f"one:\n  base_path: {first.as_posix()}\n  vae: vae\n"
            f"two:\n  base_path: {second.as_posix()}\n  diffusion_models: |\n    diffusion_models\n    unet\n",
            encoding="utf-8")
        write_safetensors(second / "unet" / "only_here.safetensors", LAYOUT)
        (first / "diffusion_models").mkdir(parents=True)
        names = {row["name"]: row for row in self.mc.candidates(self.role(FRAMES, "diffusion_model"), root=self.root)}
        self.assertIn("only_here.safetensors", names)
        self.assertEqual(names["only_here.safetensors"]["sources"], ["folder"])
        self.assertIn(FL2VA, names)

    def test_candidates_merge_the_engine_list(self) -> None:
        rows = self.mc.candidates(self.role(FRAMES, "diffusion_model"), live=["engine_only.safetensors", FL2VA], root=self.root)
        names = {row["name"]: row["sources"] for row in rows}
        self.assertEqual(names["engine_only.safetensors"], ["engine"])
        self.assertEqual(names[FL2VA], ["folder", "engine"])

    # --- checks ------------------------------------------------------------------------------------------------------

    def test_a_file_with_the_same_layout_fits(self) -> None:
        write_safetensors(self.models / "diffusion_models" / "hybrid.safetensors", LAYOUT)
        self.assertEqual(self.answer("hybrid.safetensors")["state"], "fits")
        self.assertEqual(self.answer(FL2VA)["state"], "fits")

    def test_a_file_with_extra_tensors_fits(self) -> None:
        write_safetensors(self.models / "diffusion_models" / "extra.safetensors",
                          {**LAYOUT, "adaln.extra.weight": [8, 8], "comfy_quant": [1]})
        self.assertEqual(self.answer("extra.safetensors")["state"], "fits")

    def test_a_file_with_a_missing_tensor_is_refused_with_role_file_and_difference(self) -> None:
        layout = dict(LAYOUT)
        del layout["audio_patch_proj.weight"]
        write_safetensors(self.models / "diffusion_models" / "image_model.safetensors", layout)
        answer = self.answer("image_model.safetensors")
        self.assertEqual(answer["state"], "does_not_fit")
        self.assertIn("image_model.safetensors", answer["reason"])
        self.assertIn("diffusion model", answer["reason"])
        self.assertIn(FL2VA, answer["reason"])
        self.assertIn("1 tensor is missing", answer["reason"])
        self.assertIn("audio_patch_proj.weight", answer["reason"])

    def test_a_file_with_a_differently_shaped_tensor_is_refused_naming_both_shapes(self) -> None:
        write_safetensors(self.models / "diffusion_models" / "shaped.safetensors",
                          {**LAYOUT, "final_layer.video_out.weight": [96, 64]})
        answer = self.answer("shaped.safetensors")
        self.assertEqual(answer["state"], "does_not_fit")
        self.assertIn("1 tensor has another shape", answer["reason"])
        self.assertIn("final_layer.video_out.weight is 96x64, the role needs 128x64", answer["reason"])

    def test_a_non_safetensors_file_is_unchecked_never_refused(self) -> None:
        path = self.models / "diffusion_models" / "community.gguf"
        path.write_bytes(b"GGUF" + b"\0" * 64)
        answer = self.answer("community.gguf")
        self.assertEqual(answer["state"], "unchecked")
        self.assertIn("not a safetensors file", answer["reason"])

    def test_an_unreadable_header_and_an_absent_default_leave_the_file_unchecked(self) -> None:
        (self.models / "diffusion_models" / "broken.safetensors").write_bytes(b"\xff" * 4)
        self.assertEqual(self.answer("broken.safetensors")["state"], "unchecked")
        write_safetensors(self.models / "vae" / "other_vae.safetensors", {"decoder.weight": [3, 3]})
        answer = self.answer("other_vae.safetensors", "video_vae")
        self.assertEqual(answer["state"], "unchecked")
        self.assertIn("minimax_h3_video_vae_int8_convrot.safetensors is not on this machine", answer["reason"])

    def test_a_file_the_engine_lists_but_no_folder_holds_is_unchecked(self) -> None:
        answer = self.answer("elsewhere.safetensors")
        self.assertEqual(answer["state"], "unchecked")
        self.assertIn("not in this machine's diffusion_models folders", answer["reason"])

    def test_the_header_read_is_bounded(self) -> None:
        path = self.models / "diffusion_models" / "huge_header.safetensors"
        path.write_bytes(struct.pack("<Q", self.mc.MAX_HEADER_BYTES + 1) + b"{}")
        answer = self.answer("huge_header.safetensors")
        self.assertEqual(answer["state"], "unchecked")
        self.assertIn("header", answer["reason"])

    # --- LoRA roles: the modules a LoRA patches must exist in the target's model with the same sizes -------------

    def lora_setup(self, with_model: bool = True) -> None:
        """A small H3-like diffusion model (int8 style: weight, weight_scale, comfy_quant) and its default turbo LoRA."""
        self.mc.forget_headers()
        (self.models / "diffusion_models" / FL2VA).unlink()
        if with_model:
            write_safetensors(self.models / "diffusion_models" / FL2VA, LORA_MODEL)
        write_safetensors(self.models / "loras" / TURBO, lora_tensors(LORA_MODULES, rank=8))

    def lora_answer(self, name: str, tensors: dict[str, list[int]]) -> dict:
        write_safetensors(self.models / "loras" / name, tensors)
        return self.answer(name, "turbo_lora")

    def test_a_lora_of_another_rank_fits(self) -> None:
        self.lora_setup()
        answer = self.lora_answer("rank32.safetensors", lora_tensors(LORA_MODULES, rank=32))
        self.assertEqual(answer["state"], "fits", answer["reason"])
        self.assertIn(FL2VA, answer["reason"])

    def test_a_lora_in_the_lora_unet_down_up_convention_fits(self) -> None:
        self.lora_setup()
        answer = self.lora_answer("kohya.safetensors", lora_tensors(LORA_MODULES, rank=16, convention="kohya"))
        self.assertEqual(answer["state"], "fits", answer["reason"])

    def test_a_lora_with_half_the_modules_fits(self) -> None:
        self.lora_setup()
        answer = self.lora_answer("half.safetensors", lora_tensors(LORA_MODULES[: len(LORA_MODULES) // 2], rank=8))
        self.assertEqual(answer["state"], "fits", answer["reason"])

    def test_a_lora_with_extra_alpha_and_diff_b_keys_fits(self) -> None:
        self.lora_setup()
        tensors = lora_tensors(LORA_MODULES, rank=4, alpha=True)
        tensors["diffusion_model.adaln_proj.linear.diff_b"] = [96]
        tensors["diffusion_model.adaln_proj.linear.alpha"] = []
        answer = self.lora_answer("flashgen.safetensors", tensors)
        self.assertEqual(answer["state"], "fits", answer["reason"])

    def test_a_lora_whose_shared_module_has_another_input_size_is_refused_naming_the_size(self) -> None:
        self.lora_setup()
        tensors = lora_tensors(LORA_MODULES, rank=8)
        tensors["diffusion_model.blocks.0.attn.out_proj.lora_A.weight"] = [8, 96]  # the model's out_proj takes 128
        answer = self.lora_answer("wrong_size.safetensors", tensors)
        self.assertEqual(answer["state"], "does_not_fit")
        self.assertIn("wrong_size.safetensors", answer["reason"])
        self.assertIn("turbo LoRA", answer["reason"])
        self.assertIn("blocks.0.attn.out_proj", answer["reason"])
        self.assertIn("96 in", answer["reason"])
        self.assertIn("128 in", answer["reason"])

    def test_a_lora_whose_modules_cannot_be_mapped_is_unchecked(self) -> None:
        self.lora_setup()
        answer = self.lora_answer("odd.safetensors", {"blocks.0.attn.gate.A": [8, 64], "blocks.0.attn.gate.B": [64, 8]})
        self.assertEqual(answer["state"], "unchecked")
        self.assertIn("odd.safetensors", answer["reason"])

    def test_a_lora_for_another_model_is_refused_in_words(self) -> None:
        self.lora_setup()
        other = lora_tensors(["transformer_blocks.0.attn.to_k", "transformer_blocks.0.attn.to_q"], rank=8)
        answer = self.lora_answer("qwen_style.safetensors", other)
        self.assertEqual(answer["state"], "does_not_fit")
        self.assertIn("none of its 2 modules", answer["reason"])
        self.assertIn("transformer_blocks.0.attn.to_k", answer["reason"])

    def test_without_the_model_file_the_default_lora_is_the_reference(self) -> None:
        self.lora_setup(with_model=False)
        self.assertEqual(self.lora_answer("rank32.safetensors", lora_tensors(LORA_MODULES, rank=32))["state"], "fits")
        tensors = lora_tensors(LORA_MODULES, rank=8)
        tensors["diffusion_model.blocks.1.mlp.fc2.lora_B.weight"] = [80, 8]
        self.assertEqual(self.lora_answer("wrong_out.safetensors", tensors)["state"], "does_not_fit")
        # modules the default LoRA does not train cannot be compared without the model: unchecked, never refused
        answer = self.lora_answer("adaln_only.safetensors", lora_tensors(["adaln_proj.linear"], rank=8))
        self.assertEqual(answer["state"], "unchecked")

    # --- a fixed LoRA's note (nothing switched) -------------------------------------------------------------------

    def test_a_file_that_holds_what_a_fixed_lora_adds_carries_a_plain_note(self) -> None:
        role = self.role(FRAMES, "diffusion_model")
        notes = self.mc.lora_notes(FRAMES, role, "10Eros_Max_h3_TURBO-hybrid_beta5_int8.safetensors")
        self.assertEqual(len(notes), 1)
        self.assertIn("turbo LoRA", notes[0])
        self.assertIn("minimax_h3_turbo_v4_step600_ema_pruned_comfyui.safetensors", notes[0])
        self.assertIn("nothing is switched", notes[0])
        self.assertEqual(self.mc.lora_notes(FRAMES, role, "minimax_h3_hybrid_fl2va_ref2va_b25-49-int8.safetensors"), [])

    # --- writing the choice into a compiled graph copy -----------------------------------------------------------

    def test_apply_writes_the_choice_into_a_copy_and_leaves_the_source_untouched(self) -> None:
        graph = {"1": {"class_type": "UNETLoader", "inputs": {"unet_name": FL2VA}},
                 "6": {"class_type": "LoraLoaderModelOnly", "inputs": {"lora_name": "turbo.safetensors"}}}
        source = copy.deepcopy(graph)
        out = self.mc.apply(graph, self.mc.roles(FRAMES), {"diffusion_model": "hybrid.safetensors"})
        self.assertEqual(out["1"]["inputs"]["unet_name"], "hybrid.safetensors")
        self.assertEqual(graph, source)
        self.assertEqual(out["6"], source["6"])

    def test_apply_refuses_an_unknown_role_and_a_graph_without_the_pointer(self) -> None:
        roles = self.mc.roles(FRAMES)
        with self.assertRaises(self.mc.ModelChoiceError) as caught:
            self.mc.apply({}, roles, {"refiner": "x.safetensors"})
        self.assertEqual(caught.exception.code, "unknown_role")
        self.assertIn("refiner", str(caught.exception))
        with self.assertRaises(self.mc.ModelChoiceError) as caught:
            self.mc.apply({}, roles, {"diffusion_model": "x.safetensors"})
        self.assertEqual(caught.exception.code, "pointer_missing")

    def test_apply_on_a_multi_graph_target_writes_only_that_graph(self) -> None:
        roles = self.mc.roles("foundation1-loop-v1")
        graph = {"2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "t5-base.safetensors"}}}
        out = self.mc.apply(graph, roles, {"text_encoder": "t5-other.safetensors"}, graph_id="keybed")
        self.assertEqual(out["2"]["inputs"]["clip_name"], "t5-other.safetensors")


if __name__ == "__main__":
    unittest.main()
