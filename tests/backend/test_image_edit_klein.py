"""FLUX.3 Klein as the artist's alternative edit model (E-M).

The request chooses the edit model with ``model.family``; Qwen stays the default.
Klein runs the official ComfyUI distilled edit template through the same edit seam
(crop -> model -> paste back), its own pinned graph and its own engine check.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from tests.backend.helpers import repository_root
from tests.backend import test_image_edit as base
from tests.backend.test_image_edit import SCOPE, FakeEngine, Modules


def _edit(case, **over):
    return base.ContractTests._edit(case, **over)


def _basis(case):
    return base.ContractTests._basis(case)

KLEIN = "flux3-klein-sd-edit-v1"


class KleinEngine(FakeEngine):
    """FakeEngine that also lists the Klein files and answers on Klein's output nodes."""

    def __init__(self) -> None:
        super().__init__()
        self.klein_missing = False

    async def object_info(self, name):
        info = await super().object_info(name)
        extra = {"UNETLoader": ["flux3_image_klein_sd_int8_convrot.safetensors"],
                 "CLIPLoader": ["qwen3vl_4b_int8_convrot.safetensors", "qwen3.5_9b_flux3_prompt_upsampler_int8_convrot.safetensors"],
                 "VAELoader": ["flux2-vae.safetensors"]}
        if name in extra and not self.klein_missing:
            field = next(iter(info[name]["input"]["required"]))
            info[name]["input"]["required"][field][0] = info[name]["input"]["required"][field][0] + extra[name]
        return info

    async def history(self, pid):
        out = await super().history(pid)
        entry = out.get(pid)
        if entry and KLEIN in json.dumps(entry["prompt"][3] or {}):
            entry["outputs"] = {"9": entry["outputs"]["477"], "52": {"text": ["Klein: add a small blue butterfly."]}}
        return out


class KleinAdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.image_contract = api._image_contract_module()
        cls.k, _cls = api._edit_family_adapter(KLEIN)
        cls.q = api._edit_adapter_import()

    def _snapshot(self, enhancer=True):
        e = _edit(self, prompt_enhancer=enhancer)
        basis, policy = _basis(self)
        return self.c.build_edit_snapshot(e, KLEIN, basis, policy, 4321)

    def test_pinned_assets_hash_shape_and_official_template(self) -> None:
        root = repository_root() / "workflows" / KLEIN
        graph_bytes = (root / "workflow-api.json").read_bytes()
        manifest_bytes = (root / "manifest.json").read_bytes()
        self.assertEqual(hashlib.sha256(graph_bytes).hexdigest(), self.k.GRAPH_SHA256)
        self.assertEqual(hashlib.sha256(manifest_bytes).hexdigest(), self.k.CAPABILITY_SHA256)
        self.assertNotIn(b"\r\n", graph_bytes)
        self.assertNotIn(b"\r\n", manifest_bytes)
        manifest = json.loads(manifest_bytes)
        self.assertEqual(manifest["source"]["path"], "comfyui_workflow_templates_json/templates/image_flux3_klein_distilled_image_edit.json")
        self.assertTrue((root / manifest["source"]["license_file"]).is_file())
        graph = json.loads(graph_bytes)
        self.assertEqual(graph["17"]["class_type"], "ReferenceMultiLatent")
        self.assertEqual(graph["32"]["class_type"], "ConditioningZeroOut")
        self.assertEqual((graph["7"]["inputs"]["steps"], graph["7"]["inputs"]["cfg"]), (16, 1.0))
        self.assertEqual(graph["9"]["class_type"], "PreviewImage")
        self.assertFalse(graph["47"]["inputs"]["thinking"])
        self.assertNotIn("SaveImage", {n["class_type"] for n in graph.values()})

    def test_compile_changes_only_the_four_declared_pointers(self) -> None:
        adapter = self.k.Flux3KleinEditAdapter(None)
        _m, source = adapter.load_assets()
        snap = self._snapshot(enhancer=False)
        compiled = adapter.compile_graph(snap)
        # Changed by w24-rest (MOD-017): upsampler OFF removes its branch (46 CLIPLoader, 47 TextGenerate, 48 system
        # text) and 51.on_true; every other node differs only in the four declared pointers.
        self.assertEqual(sorted(set(source) - set(compiled)), ["46", "47", "48"])
        self.assertEqual(set(compiled) - set(source), set())
        diffs = [f"/{n}/inputs/{k}" for n in compiled for k in source[n]["inputs"] if k in compiled[n]["inputs"] and source[n]["inputs"][k] != compiled[n]["inputs"][k]]
        self.assertEqual(sorted(diffs), sorted(["/11/inputs/image", "/34/inputs/value", "/7/inputs/seed", "/51/inputs/switch"]))
        gone = [f"/{n}/inputs/{k}" for n in compiled for k in source[n]["inputs"] if k not in compiled[n]["inputs"]]
        self.assertEqual(gone, ["/51/inputs/on_true"])
        self.assertEqual([k for n in compiled for k in compiled[n]["inputs"] if k not in source[n]["inputs"]], [])
        self.assertEqual(set(compiled["51"]["inputs"]), {"switch", "on_false"})
        self.assertEqual(compiled["11"]["inputs"]["image"], snap["effective_input"]["edit"]["image"])
        self.assertEqual(compiled["34"]["inputs"]["value"], snap["artist_input"]["prompt"])
        self.assertIs(compiled["51"]["inputs"]["switch"], False)
        self.assertEqual(snap["effective_input"]["model"], "flux3_image_klein_sd_int8_convrot.safetensors")
        self.assertIsNone(snap["effective_input"]["lora"])

    def test_qwen_snapshot_and_create_snapshot_are_refused(self) -> None:
        e = _edit(self)
        basis, policy = _basis(self)
        qwen = self.c.build_edit_snapshot(e, self.c.QWEN_TARGET_ID, basis, policy, 1)
        with self.assertRaises(self.q.QwenEditAdapterError):
            self.k.Flux3KleinEditAdapter(None).compile_graph(qwen)
        with self.assertRaises(self.q.QwenEditAdapterError):
            self.q.QwenImageEditAdapter(None).compile_graph(self._snapshot())

    def test_tampered_asset_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / KLEIN
            root.mkdir()
            src = repository_root() / "workflows" / KLEIN
            (root / "manifest.json").write_bytes((src / "manifest.json").read_bytes())
            (root / "workflow-api.json").write_bytes((src / "workflow-api.json").read_bytes().replace(b'"steps": 16', b'"steps": 50'))
            with self.assertRaises(self.q.QwenEditAdapterError):
                self.k.Flux3KleinEditAdapter(None, asset_root=tmp).load_assets()

    def test_submit_poll_identity_preview_and_sent_prompt(self) -> None:
        self.q._probe.update(until=0.0, present=None, tiny_vae=None)
        engine = KleinEngine()
        adapter = self.k.Flux3KleinEditAdapter(engine, submit_client_id="filmsuite-image-preview", preview_method="latent2rgb", kj_preview=True)
        snap = self._snapshot()
        digest = self.image_contract.sha256(self.image_contract.validate_snapshot(snap))
        job_id, client = "imgjob_" + "e" * 32, "imgop_" + "f" * 32
        outcome = asyncio.run(adapter.submit(image_producer_job_id=job_id, request_snapshot=snap, client_request_id=client,
                                             request_snapshot_sha256=digest))
        self.assertEqual(outcome.kind, "accepted")
        graph = engine.submits[-1]["graph"]
        self.assertEqual(graph["7"]["inputs"]["model"], ["900", 0])
        self.assertEqual(graph["900"]["inputs"]["model"], ["1", 0])
        # No Klein tiny VAE is installed: the Qwen TAE must never be put on a Klein graph.
        self.assertNotIn("tiny_vae", graph["900"]["inputs"])
        self.assertEqual(engine.submits[-1]["extra_data"]["studio"]["target_id"], KLEIN)
        identity = {"provider_id": "local-comfyui", "image_producer_job_id": job_id, "client_request_id": client,
                    "target_id": KLEIN, "request_snapshot_sha256": digest,
                    "capability_manifest_sha256": self.k.CAPABILITY_SHA256, "api_graph_sha256": self.k.GRAPH_SHA256}
        ready = asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=identity))
        self.assertEqual(ready.kind, "ready", ready)
        qwen_identity = dict(identity, target_id=self.c.QWEN_TARGET_ID)
        with self.assertRaises(self.q.QwenEditAdapterError):  # a Klein job is never read as a Qwen result
            asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=qwen_identity))
        entry = asyncio.run(engine.history(outcome.provider_prompt_id))[outcome.provider_prompt_id]
        self.assertEqual(self.q.sent_prompt_from_history(entry), "Klein: add a small blue butterfly.")
        self.q._probe.update(until=0.0, present=None, tiny_vae=None)

    def test_capabilities_offer_klein_with_qwen_still_first(self) -> None:
        fams = [f for f in self.c.load_capabilities()["families"] if f["family"] in ("qwen-image-2.1", "flux3-klein")]
        self.assertEqual([f["family"] for f in fams], ["qwen-image-2.1", "flux3-klein"])
        for op in ("fill", "replace", "remove", "restyle", "outpaint"):
            self.assertEqual(self.c.operation_capability("flux3-klein", None, op)["target_id"], KLEIN)
        self.assertFalse(self.c.operation_capability("flux3-klein", None, "upscale")["available"])


class KleinRouteTests(base.RouteTests):
    """The /image/edit route with ``model.family = flux3-klein``."""

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.engine.__class__ = KleinEngine  # same engine object the patched client already reads
        self.engine.klein_missing = False
        self.api._EDIT_ENGINE_PROBE.update(until=0.0, error=None)

    async def test_klein_family_routes_to_the_klein_graph(self) -> None:
        r = await self.http.post("/image/edit", json=self.body(model={"family": "flux3-klein"}, variants=1))
        self.assertEqual(r.status_code, 200, r.text)
        ans = r.json()
        graph = self.engine.submits[-1]["graph"]
        self.assertEqual(graph["1"]["inputs"]["unet_name"], "flux3_image_klein_sd_int8_convrot.safetensors")
        self.assertRegex(graph["11"]["inputs"]["image"], r"^filmsuite-edit-[0-9a-f]{32}\.png \[temp\]$")
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        body = (await self.http.get("/image/edit/result", params={"edit": ans["edit_id"], "variant": "0", "scope": SCOPE, "composite": "1"})).json()
        self.assertEqual(body["effective_prompt"]["sent_prompt"], "Klein: add a small blue butterfly.")
        self.assertTrue(body["proof"]["unmasked_identical"])

    async def test_default_is_still_qwen(self) -> None:
        r = await self.http.post("/image/edit", json=self.body(variants=1))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn("492", self.engine.submits[-1]["graph"])

    async def test_missing_klein_file_is_named_and_qwen_still_runs(self) -> None:
        self.engine.klein_missing = True
        r = await self.http.post("/image/edit", json=self.body(model={"family": "flux3-klein"}, variants=1))
        self.assertEqual(r.status_code, 503, r.text)
        self.assertIn("flux3_image_klein_sd_int8_convrot", r.text)
        self.assertEqual(self.engine.submits, [])
        r = await self.http.post("/image/edit", json=self.body(variants=1))
        self.assertEqual(r.status_code, 200, r.text)


# The parent's own tests stay in test_image_edit.py; run only the Klein ones here.
for _name in [n for n in vars(base.RouteTests) if n.startswith("test_")]:
    setattr(KleinRouteTests, _name, None)


if __name__ == "__main__":
    unittest.main()
