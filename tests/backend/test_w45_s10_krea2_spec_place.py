"""Lane w45-s10 item 2: an agent with only the tools gets a valid Krea 2 render_spec in one call; never contacts ComfyUI.

Seen in the 1.1.2 agent probe: continuo_image_submit answered a missing render_spec with "Use the catalog render_spec",
but no catalog held one (render_spec 0 times in continuo_models_catalog); the agent tried eight times and gave up.
Now the models catalog row of every image variant names the tool that submits it, and the Krea 2 rows (Turbo, Raw)
carry the whole v2 render_spec; one catalog call plus one submit is accepted as a ledger job, through the tool handlers
(rendering and publication are not proven here: the fake setup has no engine).
"""
from __future__ import annotations

import json
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend import test_w45_her100_fresh_submit as fresh

SCHEMA = fresh.SCHEMA


class CatalogSpecTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = fresh.load_repository_plugin_api()

    def setUp(self) -> None:
        fresh.FreshProjectSubmitTests.setUp(self)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name) / "ComfyUI"
        for folder, name in (("diffusion_models", "krea2_turbo_int8_convrot.safetensors"),
                             ("text_encoders", "qwen3vl_4b_fp8_scaled.safetensors"), ("vae", "qwen_image_vae.safetensors")):
            (root / "models" / folder).mkdir(parents=True, exist_ok=True)
            (root / "models" / folder / name).write_bytes(b"x")
        patch = mock.patch.object(self.api, "_MODEL_CATALOG_COMFY_ROOT", root)
        patch.start(); self.addCleanup(patch.stop)

    call = fresh.FreshProjectSubmitTests.call

    def catalog(self):
        out = self.call("continuo_models_catalog", check_classes=False)
        self.assertTrue(out["ok"], out)
        return out["data"]

    def krea_variant(self, catalog, variant):
        family = next(f for f in catalog["families"] if f["id"] == "krea2")
        return next(v for v in family["variants"] if v["id"] == variant)

    def test_the_catalog_row_of_krea2_names_its_tool_and_holds_a_valid_v2_spec(self) -> None:
        catalog = self.catalog()
        for variant in ("turbo", "raw"):
            submit = self.krea_variant(catalog, variant)["submit"]
            self.assertEqual(submit["tool"], "continuo_image_submit", submit)
            self.assertEqual(submit["render_spec"]["schema"], "studio.krea2-render-spec/2", submit)
            self.assertEqual(submit["render_spec"]["profile"], variant, submit)
            self.assertEqual(set(submit["render_spec"]["files"]), {"diffusion_model", "text_encoder", "vae"}, submit)

    def test_workflow_rows_name_the_workflow_submit_tool(self) -> None:
        catalog = self.catalog()
        rows = [v for f in catalog["families"] for v in f["variants"] if v.get("workflow")]
        self.assertTrue(rows)
        for variant in rows:
            self.assertEqual(variant["submit"], {"tool": "continuo_image_workflow_submit",
                                                 "target_id": variant["workflow"]["target_id"]}, variant["id"])

    def test_one_catalog_call_and_one_submit_are_accepted_as_a_ledger_job(self) -> None:
        """Renamed by w45-s11 item 5 (cold review of s10: the old name said "make the picture"): the catalog's spec is
        accepted by continuo_image_submit as one job in the ledger, carrying that spec (turbo, v2). The fake setup has no
        engine: rendering and publication are NOT proven here (test_w45_s10_ready_collect.py covers the bring-home)."""
        spec = dict(self.krea_variant(self.catalog(), "turbo")["submit"]["render_spec"])
        out = self.call("continuo_image_submit", schema=SCHEMA, kind="image_producer_submit", owner_scope=self.scope,
                        operation_id="imgop_" + secrets.token_hex(16), prompt="A lighthouse at dusk",
                        seed=spec["seed"], width=spec["width"], height=spec["height"], render_spec=spec)
        job_id = (out.get("data") or {}).get("image_producer_job_id")
        self.assertTrue(job_id, out)
        job = self.api._image_operations_handoff(self.root, self.scope).producer_jobs().get_job(job_id)
        sent = ((job.get("request_snapshot") or {}).get("effective_input") or {}).get("render_spec") or {}
        self.assertEqual((sent.get("schema"), sent.get("profile")), ("studio.krea2-render-spec/2", "turbo"), job)

    def test_a_submit_without_render_spec_names_the_catalog_place(self) -> None:
        out = self.call("continuo_image_submit", schema=SCHEMA, kind="image_producer_submit", owner_scope=self.scope,
                        operation_id="imgop_" + secrets.token_hex(16), prompt="A lighthouse", seed=1, width=1024, height=1024)
        message = out["error"]["message"]
        self.assertIn("continuo_models_catalog", message, out)
        self.assertIn("submit.render_spec", message, out)

    def test_a_refused_shape_names_where_the_valid_spec_is(self) -> None:
        out = self.call("continuo_image_submit", schema=SCHEMA, kind="image_producer_submit", owner_scope=self.scope,
                        operation_id="imgop_" + secrets.token_hex(16), prompt="A lighthouse", seed=1, width=1024,
                        height=1024, render_spec={"schema": "studio.krea2-render-spec/2", "model": "krea2", "denoise": 1.0})
        error = out["data"]["error"]
        self.assertEqual(error["code"], "invalid_render_spec", out)
        self.assertIn("missing", error["message"], out)
        self.assertIn("continuo_models_catalog", json.dumps(error["accepted"]), out)

    def test_workflow_health_on_krea2_names_the_submit_tool(self) -> None:
        out = self.call("continuo_image_workflow_health", schema="studio.image-workflow-request/1",
                        target_id="krea2-turbo-t2i-create", prompt="A lighthouse", controls={}, references=[])
        message = out["data"]["error"]["message"]
        self.assertIn("continuo_image_submit", message, out)


if __name__ == "__main__":
    unittest.main(verbosity=2)
