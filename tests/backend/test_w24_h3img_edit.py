"""w24-h3img: P-H3-Image behind the Suite's edit contract (/image/edit), offline.

Reference: PrunaAI P-H3-Image-Comfy p-h3-image_lora_edit.json (card: edits at 4 MP; Picture 1 is edited).
The crop goes straight into PH3ImageConditioning image_1 at its 4 MP work size.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import unittest

import numpy as np

from tests.backend.helpers import repository_root
from tests.backend import test_image_edit as base
from tests.backend.test_image_edit import SCOPE, FakeEngine, Modules

PH3 = "p-h3-image-lora-crop-edit-v1"
FOLDER = "p-h3-image-lora-edit-v1"
FILES = {"UNETLoader": "minimax_h3_fl2va_pruned_int8_convrot.safetensors",
         "CLIPLoader": "p-h3-image_text_encoder_int8_convrot.safetensors",
         "VAELoader": "p-h3-image_vae_int8_convrot.safetensors",
         "LoraLoaderBypassModelOnly": "p-h3-image_lora_bf16.safetensors",
         "LoraLoaderModelOnly": "p-h3-image_lora_bf16.safetensors"}  # ComfyUI lists one loras folder for both loaders
FIELDS = {"UNETLoader": "unet_name", "CLIPLoader": "clip_name", "VAELoader": "vae_name", "LoraLoaderBypassModelOnly": "lora_name",
          "LoraLoaderModelOnly": "lora_name"}


class PH3Engine(FakeEngine):
    """FakeEngine that also lists the P-H3-Image files and answers on its output node."""

    def __init__(self) -> None:
        super().__init__()
        self.ph3_missing = False

    async def object_info(self, name):
        info = await super().object_info(name)
        if name in FILES and not self.ph3_missing:
            required = info.setdefault(name, {"input": {"required": {}}})["input"]["required"]
            current = required.get(FIELDS[name]) or [[], {}]
            required[FIELDS[name]] = [list(current[0]) + [FILES[name]], {}]
        return info

    async def history(self, pid):
        out = await super().history(pid)
        entry = out.get(pid)
        if entry and PH3 in json.dumps(entry["prompt"][3] or {}):
            entry["outputs"] = {"99": entry["outputs"]["477"]}
            # the model answers at the crop's 4 MP work size (2048 x 2048 for a square crop)
            name = entry["outputs"]["99"]["images"][0]["filename"]
            self.outputs[name] = base._png_rgb(np.full((2048, 2048, 3), (20, 60, 220), dtype=np.uint8))
        return out


class PH3AdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.image_contract = api._image_contract_module()
        cls.k, _cls = api._edit_family_adapter(PH3)
        cls.q = api._edit_adapter_import()

    def _snapshot(self, **over):
        crop = [0, 0, 1024, 1024]
        e = base.ContractTests._edit(self, crop_box=crop, mask_bbox=[400, 400, 560, 560], prompt_enhancer=False,
                                     work_size=self.c.work_size(1024, 1024, 2048, 32), **over)
        basis, policy = base.ContractTests._basis(self)
        return self.c.build_edit_snapshot(e, PH3, basis, policy, 4321)

    def test_target_is_the_catalog_edit_folder_at_4_mp(self) -> None:
        target = self.c.EDIT_TARGETS[PH3]
        root = repository_root() / "workflows" / FOLDER
        self.assertEqual(hashlib.sha256((root / "workflow-api.json").read_bytes()).hexdigest(), target["api_graph_sha256"])
        self.assertEqual(hashlib.sha256((root / "manifest.json").read_bytes()).hexdigest(), target["capability_manifest_sha256"])
        self.assertEqual((target["work_resolution"], target["grid"]), (2048, 32))
        self.assertEqual(self.c.work_size(1024, 1024, 2048, 32), [2048, 2048])  # 4 MP, the card's 1:1 edit size
        self.assertEqual(target["files"]["lora"], "p-h3-image_lora_bf16.safetensors")
        self.assertIsNone(target["files"]["prompt_enhancer"])

    def test_compile_sets_three_pointers_and_feeds_the_crop_unscaled(self) -> None:
        adapter = self.k.PH3ImageEditAdapter(None)
        _m, source = adapter.load_assets()
        snap = self._snapshot()
        compiled = adapter.compile_graph(snap)
        self.assertEqual(set(source) - set(compiled), {"31"})  # no second resample: the crop is at its work size
        diffs = sorted(f"/{n}/inputs/{k}" for n in compiled for k in compiled[n]["inputs"] if source[n]["inputs"].get(k) != compiled[n]["inputs"][k])
        self.assertEqual(diffs, ["/15/inputs/images.image_1", "/18/inputs/noise_seed", "/2/inputs/value", "/5/inputs/image"])
        self.assertEqual(compiled["15"]["inputs"]["images.image_1"], ["5", 0])
        self.assertEqual(compiled["5"]["inputs"]["image"], snap["effective_input"]["edit"]["image"])
        self.assertEqual(compiled["2"]["inputs"]["value"], snap["artist_input"]["prompt"])
        self.assertEqual(compiled["18"]["inputs"]["noise_seed"], 4321)
        self.assertEqual(snap["artist_input"]["width"], 2048)

    def test_other_snapshots_are_refused(self) -> None:
        e = base.ContractTests._edit(self)
        basis, policy = base.ContractTests._basis(self)
        other = self.c.build_edit_snapshot(e, self.c.QWEN_TARGET_ID, basis, policy, 1)
        with self.assertRaises(self.q.QwenEditAdapterError):
            self.k.PH3ImageEditAdapter(None).compile_graph(other)

    def test_submit_poll_identity(self) -> None:
        engine = PH3Engine()
        adapter = self.k.PH3ImageEditAdapter(engine, submit_client_id="filmsuite-image-preview", preview_method="latent2rgb", kj_preview=True)
        snap = self._snapshot()
        digest = self.image_contract.sha256(self.image_contract.validate_snapshot(snap))
        job_id, client = "imgjob_" + "e" * 32, "imgop_" + "f" * 32
        outcome = asyncio.run(adapter.submit(image_producer_job_id=job_id, request_snapshot=snap, client_request_id=client,
                                             request_snapshot_sha256=digest))
        self.assertEqual(outcome.kind, "accepted")
        self.assertNotIn("900", engine.submits[-1]["graph"])
        identity = {"provider_id": "local-comfyui", "image_producer_job_id": job_id, "client_request_id": client,
                    "target_id": PH3, "request_snapshot_sha256": digest,
                    "capability_manifest_sha256": self.k.CAPABILITY_SHA256, "api_graph_sha256": self.k.GRAPH_SHA256}
        ready = asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=identity))
        self.assertEqual(ready.kind, "ready", ready)

    def test_capabilities_entry_is_separate_and_names_the_target(self) -> None:
        fams = [f["family"] for f in self.c.load_capabilities()["families"]]
        self.assertEqual(fams.count("p-h3-image"), 1)
        entry = self.c.family_entry("p-h3-image")
        self.assertEqual(entry["label"], "P-H3-Image Edit")
        for op, declared in entry["operations"].items():
            self.assertEqual(declared.get("target_id", PH3), PH3, op)
            if not declared.get("available"):
                self.assertTrue(declared.get("reason"), op)


class PH3RouteTests(base.RouteTests):
    """The /image/edit route with ``model.family = p-h3-image``."""

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.engine.__class__ = PH3Engine
        self.engine.ph3_missing = False
        self.api._EDIT_ENGINE_PROBE.update(until=0.0, error=None)

    def _proven(self, ops=("fill", "replace", "remove", "restyle", "relight", "outpaint", "box")):
        """The capabilities as the contract serves them once this target has rendered evidence (a test copy)."""
        contract = self.api._edit_contract_module()
        value = json.loads(contract._CAPABILITIES_FILE.read_bytes())
        contract._apply_evidence(value, {PH3: {"state": "rendered", "date": "2026-11-07", "operations": {op: "rendered" for op in ops}}})
        contract._capabilities_cache["value"] = value
        self.addCleanup(contract._capabilities_cache.clear)

    async def test_unrendered_target_is_admitted_with_the_fact(self) -> None:
        # Changed by w39-p2-open (was: refused 422 "Not proven"): no render record withholds nothing; the edit runs
        # and its answer carries the fact for the tooltip and Hermes.
        contract = self.api._edit_contract_module()
        contract._capabilities_cache.clear()
        value = json.loads(contract._CAPABILITIES_FILE.read_bytes())
        contract._apply_evidence(value, {})
        contract._capabilities_cache["value"] = value
        self.addCleanup(contract._capabilities_cache.clear)
        r = await self.http.post("/image/edit", json=self.body(model={"family": "p-h3-image"}, variants=1, operation="replace", prompt="a pine tree"))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertNotIn("Not proven", r.text)
        self.assertEqual(self.engine.submits[-1]["graph"]["10"]["inputs"]["unet_name"], "minimax_h3_fl2va_pruned_int8_convrot.safetensors")

    async def test_p_h3_family_routes_to_its_graph(self) -> None:
        self._proven()
        r = await self.http.post("/image/edit", json=self.body(model={"family": "p-h3-image"}, variants=1, operation="replace", prompt="a pine tree"))
        self.assertEqual(r.status_code, 200, r.text)
        graph = self.engine.submits[-1]["graph"]
        self.assertEqual(graph["10"]["inputs"]["unet_name"], "minimax_h3_fl2va_pruned_int8_convrot.safetensors")
        self.assertEqual(graph["13"]["class_type"], "LoraLoaderBypassModelOnly")
        self.assertRegex(graph["5"]["inputs"]["image"], r"^filmsuite-edit-[0-9a-f]{32}\.png \[temp\]$")
        ans = r.json()
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        body = (await self.http.get("/image/edit/result", params={"edit": ans["edit_id"], "variant": "0", "scope": SCOPE, "composite": "1"})).json()
        self.assertTrue(body["proof"]["unmasked_identical"])
        self.assertEqual(body["model"]["family"], "p-h3-image")

    async def test_missing_p_h3_file_is_named(self) -> None:
        self._proven()
        self.engine.ph3_missing = True
        r = await self.http.post("/image/edit", json=self.body(model={"family": "p-h3-image"}, variants=1, operation="replace", prompt="a pine tree"))
        self.assertEqual(r.status_code, 503, r.text)
        self.assertIn("minimax_h3_fl2va_pruned_int8_convrot.safetensors", r.text)


class PH3RoutingTests(unittest.TestCase):
    """The crop edit and the catalog edit are two targets on one pinned folder: neither route shadows the other."""

    def test_catalog_edit_and_crop_edit_have_their_own_ids(self) -> None:
        api = Modules.load()
        workflow = __import__("importlib").import_module(api._image_contract_module().__package__ + ".image_workflow_contract")
        self.assertIn(FOLDER, workflow.entries())
        self.assertNotIn(PH3, workflow.entries())
        self.assertIn(PH3, api._edit_contract_module().EDIT_TARGETS)
        self.assertNotIn(FOLDER, api._edit_contract_module().EDIT_TARGETS)


class PH3MatrixVerdictTests(unittest.TestCase):
    """The matrix row (seed 7, Harbour kf0 + Sample shot-04) decides what the hand and Hermes are offered."""

    def test_outpaint_is_unavailable_with_the_measured_reason_and_the_rest_offered(self) -> None:
        contract = Modules.load()._edit_contract_module()
        contract._capabilities_cache.clear()
        self.addCleanup(contract._capabilities_cache.clear)
        out = contract.operation_capability("p-h3-image", None, "outpaint")
        # Changed by w24-edit2 (decision 4, "offered, not hidden"): offered, the measured reason is its warning
        self.assertTrue(out["available"])
        self.assertIn("flat grey", out["warning"])
        # Box Add runs through Fill ("Fill (from the boxes)"): Fill stays offered while Box Add is, with the measured note.
        family = next(f for f in contract.load_capabilities()["families"] if f["family"] == "p-h3-image")
        self.assertIn("Box Add runs through this operation", family["operations"]["fill"]["note"])
        for op in ("fill", "replace", "remove", "restyle", "relight", "box"):
            cap = contract.operation_capability("p-h3-image", None, op)
            self.assertTrue(cap["available"], (op, cap))
            self.assertEqual(cap["verified"], "2026-11-07")
        intent = contract.normalize_request({"operation": "outpaint", "model": {"family": "p-h3-image"},
                                             "options": {"canvas": {"left": 0, "top": 0, "right": 100, "bottom": 0}}})
        self.assertTrue(any(w.startswith("model_warning: P-H3-Image Edit: ") and "flat grey" in w for w in intent["warnings"]))

    def test_fill_and_remove_see_the_original_crop(self) -> None:
        contract = Modules.load()._edit_contract_module()
        self.assertEqual(contract.EDIT_TARGETS[PH3]["fill_remove_on"], "original")
        self.assertFalse(contract.neutral_for({"operation": "fill", "target_id": PH3}))
        self.assertEqual(contract.neutral_for({"operation": "outpaint", "target_id": PH3}), "outpaint")
