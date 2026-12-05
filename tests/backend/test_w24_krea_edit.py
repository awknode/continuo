"""w24-krea: Krea 2 Edit as an edit model, wired for the operations the render study holds.

Study: a render study (124 real renders, Harbour kf0 + Sample shot-03, seeds 7/111).
Replace runs on Kroma (the artist's Turbo model) through the Suite's latent-mask Replace step; Restyle and
Relight run on Krea 2 Turbo (Kroma left the photo unchanged). Fill, Remove, Outpaint, Box and replace_character
stay unavailable with the reason the study measured. Both targets are the pinned General Edit V2 graph with one
picture (comfyui-krea2edit 2.0.0, model card settings: 8 steps, CFG 1, ref_boost 4, grounding 768).
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import unittest

import numpy as np
from PIL import Image

from tests.backend.helpers import repository_root
from tests.backend import test_image_edit as base
from tests.backend.test_image_edit import SCOPE, FakeEngine, Modules
from tests.backend.test_image_bridge import BRIDGE_PATH, _load

REPLACE_TARGET = "krea2-edit-kroma-v1"
LOOK_TARGET = "krea2-edit-turbo-v1"
KROMA = "kroma-v0.3.1-turbo-opd-int8-convrot.safetensors"
TURBO = "krea2_turbo_int8_convrot.safetensors"
LORA = "krea2\\krea2_general_edit_v2.safetensors"


def _edit(case, **over):
    return base.ContractTests._edit(case, **over)


def _basis(case):
    return base.ContractTests._basis(case)


class KreaEngine(FakeEngine):
    """FakeEngine that also lists the Krea 2 Edit files and answers on the Krea output node."""

    def __init__(self) -> None:
        super().__init__()
        self.krea_missing = False

    async def object_info(self, name):
        info = await super().object_info(name)
        extra = {"UNETLoader": [KROMA, TURBO], "CLIPLoader": ["qwen3vl_4b_fp8_scaled.safetensors"],
                 "VAELoader": ["qwen_image_vae.safetensors"], "LoraLoaderModelOnly": [LORA]}
        if name in extra and not self.krea_missing:
            field = next(iter(info[name]["input"]["required"]))
            info[name]["input"]["required"][field][0] = info[name]["input"]["required"][field][0] + extra[name]
        return info

    async def history(self, pid):
        out = await super().history(pid)
        entry = out.get(pid)
        if entry and "krea2-edit-" in json.dumps(entry["prompt"][3] or {}):
            entry["outputs"] = {"99": entry["outputs"]["477"]}
        return out


class KreaCapabilityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()

    def test_one_krea_edit_entry_offers_what_the_study_holds(self) -> None:
        fams = [f for f in self.c.load_capabilities()["families"] if f["family"] == "krea2" and f["operations"]]
        self.assertEqual(len(fams), 1, fams)
        entry = fams[0]
        self.assertEqual(entry["label"], "Krea 2 Edit")
        ops = entry["operations"]
        # Changed by w24-edit2 (decision 4, "offered, not hidden"): Fill, Remove, Outpaint and Box run on Kroma with the
        # study's reason as a warning; only replace_character (a second picture slot the Suite does not wire) is refused.
        self.assertEqual({op for op, d in ops.items() if d["available"] and not d.get("warning")}, {"replace", "restyle", "relight"})
        self.assertEqual(ops["replace"]["target_id"], REPLACE_TARGET)
        self.assertEqual(ops["replace"]["mask"], "latent_mask")
        self.assertEqual(ops["restyle"]["target_id"], LOOK_TARGET)
        self.assertEqual(ops["relight"]["target_id"], LOOK_TARGET)
        self.assertFalse(ops["replace"]["strength"])
        self.assertFalse(ops["relight"]["strength"])
        self.assertTrue(ops["restyle"]["strength"])  # Changed by w24-edit2 (IMG-130): Restyle Strength on Krea 2 Turbo
        for op in ("replace", "restyle", "relight"):
            self.assertEqual(ops[op]["verified"], "2026-11-07", op)  # model_evidence: rendered through the Suite's code
        for op in ("fill", "remove", "outpaint", "box"):
            self.assertIs(ops[op]["available"], True, op)
            self.assertEqual(ops[op]["target_id"], REPLACE_TARGET, op)
            self.assertTrue(ops[op]["warning"], op)
            self.assertNotIn("yet", ops[op]["warning"].lower(), op)
        self.assertIs(ops["replace_character"]["available"], False)
        self.assertTrue(ops["replace_character"]["reason"])
        self.assertNotIn("yet", ops["replace_character"]["reason"].lower())

    def test_no_not_wired_yet_reason_left_for_krea(self) -> None:
        raw = (repository_root() / "backend/film-suite/dashboard/generation/image_edit_capabilities.v1.json").read_text(encoding="utf-8")
        value = json.loads(raw)
        for family in value["families"]:
            if family["family"] != "krea2":
                continue
            for op, declared in family["operations"].items():
                self.assertNotIn("Not wired yet", declared.get("reason", ""), (family["variant"], op))

    def test_unavailable_operations_are_refused_with_the_study_reason(self) -> None:
        # Changed by w24-edit2 (decision 4, "offered, not hidden"): Fill, Remove, Outpaint and Box run with the study's
        # reason as the edit's warning; replace_character (no second picture slot) is still refused with its reason.
        canvas = {"options": {"canvas": {"left": 0, "top": 0, "right": 64, "bottom": 0}}}
        box = {"boxes": [{"id": "b1", "intent": "add", "desc": "a boat", "bbox": [10, 10, 40, 40]}]}
        for op, words, extra in (("fill", "grey", {}), ("remove", "stays", {}), ("outpaint", "grey", canvas), ("box", "grey", box)):
            with self.subTest(op=op):
                intent = self.c.normalize_request({"operation": op, "prompt": "x", "model": {"family": "krea2"}, **extra})
                self.assertTrue(any(w.startswith("model_warning: Krea 2 Edit: ") and words in w for w in intent["warnings"]), intent["warnings"])
        with self.assertRaises(self.c.EditRequestError) as ctx:
            self.c.normalize_request({"operation": "replace_character", "prompt": "x", "model": {"family": "krea2"}})
        self.assertEqual(ctx.exception.code, "edit_not_available")
        self.assertIn("Krea 2 Edit", ctx.exception.message)
        self.assertIn("style", ctx.exception.message)

    def test_available_operations_normalise_to_their_target(self) -> None:
        for op, target in (("replace", REPLACE_TARGET), ("restyle", LOOK_TARGET), ("relight", LOOK_TARGET)):
            intent = self.c.normalize_request({"operation": op, "prompt": "a red boat", "model": {"family": "krea2"}})
            self.assertEqual((intent["target_id"], intent["family"]), (target, "krea2"), op)
        replace = self.c.normalize_request({"operation": "replace", "prompt": "a red boat", "model": {"family": "krea2"}})
        self.assertEqual(self.c.latent_mask_for(replace), self.c.LATENT_MASK_SPECS["replace"])  # the Suite's Replace step

    def test_relight_sends_krea_short_instruction(self) -> None:
        # Study round 4: the Suite's long relight text invented two people on Turbo (kf0 s111); the short plain
        # instruction (the card's style) kept the scene in 4 of 4 Turbo cells.
        intent = {"operation": "relight", "prompt": "cool blue moonlight coming from the upper left", "instruction_mode": "template"}
        self.assertEqual(self.c.instruction(intent, "", LOOK_TARGET),
                         "Change the lighting to cool blue moonlight coming from the upper left. Keep everything else in the picture exactly the same.")
        self.assertTrue(self.c.instruction(intent, "", base_qwen := self.c.QWEN_TARGET_ID).startswith("Relight the photo with"), base_qwen)

    def test_targets_pin_the_study_recipe(self) -> None:
        for target, unet in ((REPLACE_TARGET, KROMA), (LOOK_TARGET, TURBO)):
            t = self.c.EDIT_TARGETS[target]
            self.assertEqual((t["family"], t["variant"]), ("krea2", "general-edit-v2"))
            self.assertEqual(t["files"]["diffusion_model"], unet)
            self.assertEqual(t["files"]["lora"], LORA)
            self.assertEqual((t["sampling"]["steps"], t["sampling"]["cfg"], t["sampling"]["sampler"], t["sampling"]["scheduler"]), (8, 1.0, "euler", "simple"))
            self.assertIn(target, self.c.LATENT_MASK_TARGETS) if target == REPLACE_TARGET else self.assertNotIn(target, self.c.LATENT_MASK_TARGETS)


class KreaAdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.api = api
        cls.c = api._edit_contract_module()
        cls.k, cls.cls = api._edit_family_adapter(REPLACE_TARGET)
        cls.kl, cls.cls_look = api._edit_family_adapter(LOOK_TARGET)

    def _snapshot(self, target, **over):
        e = _edit(self, **over)
        basis, policy = _basis(self)
        return self.c.build_edit_snapshot(e, target, basis, policy, 4321)

    def test_pinned_assets_hash_and_the_general_edit_graph(self) -> None:
        for target, adapter_type, unet in ((REPLACE_TARGET, self.cls, KROMA), (LOOK_TARGET, self.cls_look, TURBO)):
            root = repository_root() / "workflows" / target
            graph_bytes = (root / "workflow-api.json").read_bytes()
            manifest_bytes = (root / "manifest.json").read_bytes()
            self.assertEqual(hashlib.sha256(graph_bytes).hexdigest(), self.c.EDIT_TARGETS[target]["api_graph_sha256"])
            self.assertEqual(hashlib.sha256(manifest_bytes).hexdigest(), self.c.EDIT_TARGETS[target]["capability_manifest_sha256"])
            graph = json.loads(graph_bytes)
            self.assertEqual(graph["10"]["inputs"]["unet_name"], unet)
            self.assertEqual(graph["13"]["inputs"]["lora_name"], LORA)
            self.assertEqual({k: graph["24"]["inputs"][k] for k in ("ref_boost", "ref_position", "fit_mode")},
                             {"ref_boost": 4.0, "ref_position": "aligned (trained)", "fit_mode": "fit"})
            self.assertEqual(graph["25"]["inputs"]["grounding_px"], 768)
            self.assertEqual(graph["26"]["inputs"]["prompt"], "")  # the trained unconditional (grounded empty negative)
            self.assertNotIn("6", graph)  # one picture: no second loader, no *_b inputs
            self.assertTrue(all(not k.endswith("_b") for n in graph.values() for k in n["inputs"]))
            self.assertEqual(graph["99"]["class_type"], "PreviewImage")
            self.assertEqual(adapter_type.target_id, target)
            adapter_type(KreaEngine()).load_assets()  # manifest + graph verified against the pinned hashes and routes

    def test_compile_changes_only_the_declared_pointers(self) -> None:
        adapter = self.cls_look(KreaEngine())
        snap = self._snapshot(LOOK_TARGET, operation="restyle", prompt="a watercolour painting")
        _m, pinned = adapter.load_assets()
        compiled = adapter.compile_graph(snap)
        changed = {k for k in pinned if pinned[k] != compiled[k]}
        self.assertEqual(changed, {"5", "2", "27"})
        self.assertEqual(compiled["5"]["inputs"]["image"], snap["effective_input"]["edit"]["image"])
        self.assertEqual(compiled["2"]["inputs"]["value"], snap["artist_input"]["prompt"])
        self.assertEqual(compiled["27"]["inputs"]["seed"], 4321)
        self.assertEqual({k: v for k, v in compiled["27"]["inputs"].items() if k != "seed"}, {k: v for k, v in pinned["27"]["inputs"].items() if k != "seed"})

    def test_replace_inserts_the_latent_mask(self) -> None:
        adapter = self.cls(KreaEngine())
        snap = self._snapshot(REPLACE_TARGET, operation="replace", prompt="a red cargo ship",
                              latent_mask=dict(self.c.LATENT_MASK_SPECS["replace"]))
        compiled = adapter.compile_graph(snap)
        self.assertEqual(compiled["10"]["inputs"]["unet_name"], KROMA)
        latent = compiled["27"]["inputs"]["latent_image"]
        self.assertEqual(compiled[latent[0]]["class_type"], "SetLatentNoiseMask")
        self.assertEqual(compiled[latent[0]]["inputs"]["mask"], ["5", 1])
        self.assertEqual(compiled[compiled["27"]["inputs"]["model"][0]]["class_type"], "DifferentialDiffusion")

    def test_other_snapshots_are_refused(self) -> None:
        adapter = self.cls(KreaEngine())
        with self.assertRaises(self.k.QwenEditAdapterError):
            adapter.compile_graph(self._snapshot(LOOK_TARGET, operation="restyle", prompt="ink"))
        with self.assertRaises(self.k.QwenEditAdapterError):
            adapter.compile_graph(self._snapshot(self.c.QWEN_TARGET_ID))

    def test_submit_poll_identity(self) -> None:
        engine = KreaEngine()
        adapter = self.cls_look(engine)
        snap = self._snapshot(LOOK_TARGET, operation="relight", prompt="warm light from the left")
        outcome = asyncio.run(adapter.submit(image_producer_job_id="imgjob_" + "a" * 32, request_snapshot=snap, client_request_id="req-1"))
        self.assertEqual(outcome.kind, "accepted", outcome)
        identity = engine.submits[-1]["extra_data"]["studio"]
        self.assertEqual(identity["target_id"], LOOK_TARGET)
        polled = asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=identity))
        self.assertEqual(polled.kind, "ready", polled)


class KreaRouteTests(base.RouteTests):
    """The /image/edit route with ``model.family = krea2``."""

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.engine.__class__ = KreaEngine
        self.engine.krea_missing = False
        self.api._EDIT_ENGINE_PROBE.update(until=0.0, error=None)

    async def test_krea_replace_and_restyle_route_to_their_graphs(self) -> None:
        r = await self.http.post("/image/edit", json=self.body(model={"family": "krea2"}, variants=1, operation="replace", prompt="a pine tree"))
        self.assertEqual(r.status_code, 200, r.text)
        ans = r.json()
        graph = self.engine.submits[-1]["graph"]
        self.assertEqual(graph["10"]["inputs"]["unet_name"], KROMA)
        self.assertRegex(graph["5"]["inputs"]["image"], r"^filmsuite-edit-[0-9a-f]{32}\.png \[temp\]$")
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        body = (await self.http.get("/image/edit/result", params={"edit": ans["edit_id"], "variant": "0", "scope": SCOPE, "composite": "1"})).json()
        self.assertTrue(body["proof"]["unmasked_identical"])
        self.assertEqual(body["model"]["family"], "krea2")
        r = await self.http.post("/image/edit", json=self.body(model={"family": "krea2"}, variants=1, operation="restyle", prompt="ink"))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(self.engine.submits[-1]["graph"]["10"]["inputs"]["unet_name"], TURBO)

    async def test_krea_fill_is_refused_with_the_reason(self) -> None:
        # Changed by w24-edit2 (decision 4, "offered, not hidden"): Krea Fill runs on Kroma and the answer carries the
        # study's reason as a warning; one job is submitted.
        r = await self.http.post("/image/edit", json=self.body(model={"family": "krea2"}, variants=1))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertTrue(any(w.startswith("model_warning: Krea 2 Edit: ") and "grey" in w for w in r.json()["warnings"]), r.text)
        self.assertEqual(len(self.engine.submits), 1)

    async def test_missing_krea_file_is_named_and_qwen_still_runs(self) -> None:
        self.engine.krea_missing = True
        r = await self.http.post("/image/edit", json=self.body(model={"family": "krea2"}, variants=1, operation="replace", prompt="a pine tree"))
        self.assertEqual(r.status_code, 503, r.text)
        self.assertIn("kroma-v0.3.1", r.text)
        self.assertEqual(self.engine.submits, [])
        r = await self.http.post("/image/edit", json=self.body(variants=1))
        self.assertEqual(r.status_code, 200, r.text)


for _name in [n for n in vars(base.RouteTests) if n.startswith("test_")]:
    setattr(KreaRouteTests, _name, None)


class KreaHermesTests(unittest.TestCase):
    """Hermes reaches Krea the same way the hand does: generate_edit {model: krea2}."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("film_suite_image_bridge_w24_krea", BRIDGE_PATH)

    def test_generate_edit_accepts_krea(self) -> None:
        for op, extra in (("replace", {"prompt": "a red boat", "target": "the ferry"}), ("restyle", {"prompt": "ink", "mask": "all"}),
                          ("relight", {"prompt": "cool moonlight from the left", "mask": "all"})):
            out = self.bridge.validate_action_payload("generate_edit", {"operation": op, "model": "krea2", **extra})
            self.assertEqual(out["model"], "krea2", op)

    def test_generate_edit_still_refuses_an_unknown_model(self) -> None:
        with self.assertRaises(Exception) as ctx:
            self.bridge.validate_action_payload("generate_edit", {"operation": "fill", "prompt": "x", "model": "krea9"})
        self.assertIn("krea2", str(ctx.exception))

    def test_boxes_still_refuse_krea(self) -> None:
        with self.assertRaises(Exception) as ctx:
            self.bridge.validate_action_payload("set_edit_boxes", {"model": "krea2"})
        self.assertIn("set_edit_boxes model", str(ctx.exception))
        self.assertEqual(self.bridge.validate_action_payload("set_edit_boxes", {"model": "flux2-klein"})["model"], "flux2-klein")

    def test_agent_tool_text_names_krea(self) -> None:
        text = (repository_root() / "backend/film-suite/__init__.py").read_text(encoding="utf-8")
        line = next(l for l in text.splitlines() if l.strip().startswith('"generate_edit {operation'))
        self.assertIn("krea2 = Krea 2 Edit", line)


if __name__ == "__main__":
    unittest.main()
