"""FLUX.2 Klein 9B KV as the fast edit model.

The request chooses it with ``model.family = flux2-klein``; Qwen stays the default.
It runs the official ComfyUI ``image_flux2_klein_9b_kv_image_edit`` template (one
reference) through the same edit seam (crop -> model -> paste back), its own pinned
graph and its own engine check.  The template has no prompt upsampler.
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from tests.backend.helpers import repository_root
from tests.backend import test_image_edit as base
from tests.backend.test_image_edit import SCOPE, FakeEngine, Modules

KLEIN2 = "flux2-klein-9b-kv-edit-v1"


def _edit(case, **over):
    return base.ContractTests._edit(case, **over)


def _basis(case):
    return base.ContractTests._basis(case)


class Klein2Engine(FakeEngine):
    """FakeEngine that also lists the FLUX.2 Klein files and answers on its output node."""

    def __init__(self) -> None:
        super().__init__()
        self.klein2_missing = False

    async def object_info(self, name):
        info = await super().object_info(name)
        extra = {"UNETLoader": ["flux-2-klein-9b-kv-fp8.safetensors"],
                 "CLIPLoader": ["qwen_3_8b_fp8mixed.safetensors"],
                 "VAELoader": ["flux2-vae.safetensors"]}
        if name in extra and not self.klein2_missing:
            field = next(iter(info[name]["input"]["required"]))
            info[name]["input"]["required"][field][0] = info[name]["input"]["required"][field][0] + extra[name]
        return info

    async def history(self, pid):
        out = await super().history(pid)
        entry = out.get(pid)
        if entry and KLEIN2 in json.dumps(entry["prompt"][3] or {}):
            entry["outputs"] = {"94": entry["outputs"]["477"]}
        return out


class Klein2AdapterTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.image_contract = api._image_contract_module()
        cls.k, _cls = api._edit_family_adapter(KLEIN2)
        cls.q = api._edit_adapter_import()

    def _snapshot(self):
        e = _edit(self)
        basis, policy = _basis(self)
        return self.c.build_edit_snapshot(e, KLEIN2, basis, policy, 4321)

    def test_pinned_assets_hash_shape_and_official_template(self) -> None:
        root = repository_root() / "workflows" / KLEIN2
        graph_bytes = (root / "workflow-api.json").read_bytes()
        manifest_bytes = (root / "manifest.json").read_bytes()
        self.assertEqual(hashlib.sha256(graph_bytes).hexdigest(), self.k.GRAPH_SHA256)
        self.assertEqual(hashlib.sha256(manifest_bytes).hexdigest(), self.k.CAPABILITY_SHA256)
        self.assertNotIn(b"\r\n", graph_bytes)
        self.assertNotIn(b"\r\n", manifest_bytes)
        manifest = json.loads(manifest_bytes)
        self.assertEqual(manifest["source"]["path"], "comfyui_workflow_templates_json/templates/image_flux2_klein_9b_kv_image_edit.json")
        self.assertTrue((root / manifest["source"]["license_file"]).is_file())
        graph = json.loads(graph_bytes)
        self.assertEqual(graph["139"]["class_type"], "FluxKVCache")
        self.assertEqual([graph[n]["class_type"] for n in ("118", "116")], ["ReferenceLatent", "ReferenceLatent"])
        self.assertEqual(graph["116"]["inputs"]["conditioning"], ["685", 0])  # the zeroed negative carries the reference too
        self.assertEqual((graph["137"]["inputs"]["steps"], graph["138"]["inputs"]["cfg"]), (4, 1.0))
        self.assertEqual(graph["94"]["class_type"], "PreviewImage")
        self.assertNotIn("SaveImage", {n["class_type"] for n in graph.values()})
        self.assertNotIn("TextGenerate", {n["class_type"] for n in graph.values()})

    def test_compile_changes_only_the_three_declared_pointers(self) -> None:
        adapter = self.k.Flux2KleinEditAdapter(None)
        _m, source = adapter.load_assets()
        snap = self._snapshot()
        compiled = adapter.compile_graph(snap)
        diffs = [f"/{n}/inputs/{k}" for n in source for k in source[n]["inputs"] if source[n]["inputs"][k] != compiled[n]["inputs"][k]]
        self.assertEqual(sorted(diffs), sorted(["/76/inputs/image", "/135/inputs/text", "/125/inputs/noise_seed"]))
        self.assertEqual(set(source), set(compiled))
        self.assertEqual(compiled["76"]["inputs"]["image"], snap["effective_input"]["edit"]["image"])
        self.assertEqual(compiled["135"]["inputs"]["text"], snap["artist_input"]["prompt"])
        self.assertEqual(compiled["125"]["inputs"]["noise_seed"], 4321)
        self.assertEqual(snap["effective_input"]["model"], "flux-2-klein-9b-kv-fp8.safetensors")
        self.assertIsNone(snap["effective_input"]["prompt_enhancer_model"])

    def test_other_snapshots_are_refused(self) -> None:
        e = _edit(self)
        basis, policy = _basis(self)
        for target in (self.c.QWEN_TARGET_ID, self.c.KLEIN_TARGET_ID):
            other = self.c.build_edit_snapshot(e, target, basis, policy, 1)
            with self.assertRaises(self.q.QwenEditAdapterError):
                self.k.Flux2KleinEditAdapter(None).compile_graph(other)
        with self.assertRaises(self.q.QwenEditAdapterError):
            self.q.QwenImageEditAdapter(None).compile_graph(self._snapshot())

    def test_tampered_asset_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / KLEIN2
            root.mkdir()
            src = repository_root() / "workflows" / KLEIN2
            (root / "manifest.json").write_bytes((src / "manifest.json").read_bytes())
            (root / "workflow-api.json").write_bytes((src / "workflow-api.json").read_bytes().replace(b'"steps": 4', b'"steps": 50'))
            with self.assertRaises(self.q.QwenEditAdapterError):
                self.k.Flux2KleinEditAdapter(None, asset_root=tmp).load_assets()

    def test_submit_poll_identity_and_no_preview_node(self) -> None:
        self.q._probe.update(until=0.0, present=None, tiny_vae=None)
        engine = Klein2Engine()
        # The composition root asks for the KJ preview; this graph has no KSampler, so it stays off.
        adapter = self.k.Flux2KleinEditAdapter(engine, submit_client_id="filmsuite-image-preview", preview_method="latent2rgb", kj_preview=True)
        snap = self._snapshot()
        digest = self.image_contract.sha256(self.image_contract.validate_snapshot(snap))
        job_id, client = "imgjob_" + "e" * 32, "imgop_" + "f" * 32
        outcome = asyncio.run(adapter.submit(image_producer_job_id=job_id, request_snapshot=snap, client_request_id=client,
                                             request_snapshot_sha256=digest))
        self.assertEqual(outcome.kind, "accepted")
        graph = engine.submits[-1]["graph"]
        self.assertNotIn("900", graph)
        self.assertEqual(graph["138"]["inputs"]["model"], ["139", 0])
        self.assertEqual(engine.submits[-1]["extra_data"]["studio"]["target_id"], KLEIN2)
        identity = {"provider_id": "local-comfyui", "image_producer_job_id": job_id, "client_request_id": client,
                    "target_id": KLEIN2, "request_snapshot_sha256": digest,
                    "capability_manifest_sha256": self.k.CAPABILITY_SHA256, "api_graph_sha256": self.k.GRAPH_SHA256}
        ready = asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=identity))
        self.assertEqual(ready.kind, "ready", ready)
        with self.assertRaises(self.q.QwenEditAdapterError):  # never read as another model's result
            asyncio.run(adapter.poll(outcome.provider_prompt_id, expected_identity=dict(identity, target_id=self.c.KLEIN_TARGET_ID)))
        entry = asyncio.run(engine.history(outcome.provider_prompt_id))[outcome.provider_prompt_id]
        self.assertIsNone(self.q.sent_prompt_from_history(entry))  # no upsampler: the instruction goes in as written

    def test_capabilities_offer_flux2_klein_third_with_qwen_first(self) -> None:
        fams = [f["family"] for f in self.c.load_capabilities()["families"]]
        self.assertEqual(fams[:3], ["qwen-image-2.1", "flux3-klein", "flux2-klein"])
        self.assertEqual(fams.count("flux2-klein"), 1)
        for op in ("fill", "replace", "remove", "restyle", "outpaint"):
            cap = self.c.operation_capability("flux2-klein", None, op)
            self.assertEqual(cap["target_id"], KLEIN2)
            self.assertFalse(cap["live_preview"])
        self.assertFalse(self.c.operation_capability("flux2-klein", None, "upscale")["available"])


class Klein2RouteTests(base.RouteTests):
    """The /image/edit route with ``model.family = flux2-klein``."""

    async def asyncSetUp(self) -> None:
        await super().asyncSetUp()
        self.engine.__class__ = Klein2Engine
        self.engine.klein2_missing = False
        self.api._EDIT_ENGINE_PROBE.update(until=0.0, error=None)

    async def test_flux2_klein_family_routes_to_its_graph(self) -> None:
        # img-models: Fill/Remove with the grey crop came back unchanged; lane w2-imgbox sends the
        # original crop located by words (rendered for real), so Fill runs with no grey in the crop.
        fill = await self.http.post("/image/edit", json=self.body(model={"family": "flux2-klein"}, variants=1))
        self.assertEqual(fill.status_code, 200, fill.text)
        sent = self.engine.submits[-1]["graph"]["135"]["inputs"]["text"]
        self.assertTrue(sent.startswith("Add a small blue butterfly "), sent)
        self.assertNotIn("grey", sent)
        crop = np.asarray(Image.open(io.BytesIO(self.engine.uploads[-1].split(b"\r\n\r\n", 3)[-1])).convert("RGB")).astype(int)
        self.assertLess(int((crop == 128).all(axis=2).sum()), 50)  # the original crop, no grey hole
        r = await self.http.post("/image/edit", json=self.body(model={"family": "flux2-klein"}, variants=1, operation="replace", prompt="a pine tree"))
        self.assertEqual(r.status_code, 200, r.text)
        ans = r.json()
        graph = self.engine.submits[-1]["graph"]
        self.assertEqual(graph["126"]["inputs"]["unet_name"], "flux-2-klein-9b-kv-fp8.safetensors")
        self.assertRegex(graph["76"]["inputs"]["image"], r"^filmsuite-edit-[0-9a-f]{32}\.png \[temp\]$")
        st = (await self.http.get("/image/edit/status", params={"edit": ans["edit_id"], "scope": SCOPE})).json()
        self.assertEqual(st["state"], "done", st)
        body = (await self.http.get("/image/edit/result", params={"edit": ans["edit_id"], "variant": "0", "scope": SCOPE, "composite": "1"})).json()
        self.assertTrue(body["proof"]["unmasked_identical"])
        self.assertEqual(body["model"]["family"], "flux2-klein")

    async def test_missing_flux2_klein_file_is_named_and_qwen_still_runs(self) -> None:
        self.engine.klein2_missing = True
        r = await self.http.post("/image/edit", json=self.body(model={"family": "flux2-klein"}, variants=1, operation="replace", prompt="a pine tree"))
        self.assertEqual(r.status_code, 503, r.text)
        self.assertIn("flux-2-klein-9b-kv-fp8", r.text)
        self.assertEqual(self.engine.submits, [])
        r = await self.http.post("/image/edit", json=self.body(variants=1))
        self.assertEqual(r.status_code, 200, r.text)


for _name in [n for n in vars(base.RouteTests) if n.startswith("test_")]:
    setattr(Klein2RouteTests, _name, None)


if __name__ == "__main__":
    unittest.main()
