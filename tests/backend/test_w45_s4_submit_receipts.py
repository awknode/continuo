"""Lane w45-s4 item 1: every failed /submit return is a receipt naming its cause; never HTTP 500.

Seen by the release run (w45-s3 finding 1): five returns of ``_v4_submit_route`` handed back the raw ``JobRecord`` of
``_v4_finish_receipt_failure``; ``submit`` then called ``.get`` on it (AttributeError, HTTP 500) and Hermes read
``agent_backend_unavailable``. Paths: a target whose engine check is not ready, an upload that fails. Never contacts
ComfyUI (the lifecycle fake client of test_routes answers).
"""
from __future__ import annotations

import asyncio
import json
import unittest
from unittest import mock

import tests.backend.test_routes as routes_tests
from tests.backend.test_agent_route_tools import load_tools

_Base = routes_tests.ComfyLifecycleRouteTests


class SubmitFailureReceiptTests(unittest.TestCase):
    setUpClass = classmethod(_Base.setUpClass.__func__)
    setUp = _Base.setUp
    tearDown = _Base.tearDown
    _clear_generation_modules = staticmethod(_Base._clear_generation_modules)
    _reset_comfy_store = _Base._reset_comfy_store
    _patch_client = _Base._patch_client
    _v4_comfy_submit = _Base._v4_comfy_submit

    def _not_ready(self, state="incompatible", code="missing_node", detail="RelayVSR"):
        return self.api.generation.StaticHealth(
            provider_id="comfyui-local", target_id="minimax-h3-t2v", state=state,
            checks={"reachable": True, "workflow_integrity": True}, inference_tested=False,
            reason_code=code, reason_detail=detail)

    def assertNamedFailure(self, result, code):
        self.assertIsInstance(result, dict)
        self.assertEqual(result.get("reason_code"), code, result)
        self.assertEqual(result["details"]["status"], "failed", result)
        self.assertTrue(result.get("reason_text"), result)
        self.assertEqual(self.fake_client.submit_bodies, [])

    def test_engine_check_not_ready_names_the_cause(self) -> None:
        self.health_result = self._not_ready()
        result = self._v4_comfy_submit(client_request_id="cr-s4-not-ready")
        self.assertNamedFailure(result, "missing_node")
        self.assertIn("RelayVSR", result["reason_text"])

    def test_foreign_manifest_is_a_receipt(self) -> None:
        profile, graph = self.api._comfy_assets("minimax-h3-t2v")
        manifest = dict(profile.manifest if hasattr(profile, "manifest") else profile)
        manifest["id"] = "another-target"
        with mock.patch.object(self.api, "_comfy_assets", return_value=(manifest, graph)):
            result = self._v4_comfy_submit(client_request_id="cr-s4-foreign-manifest")
        self.assertNamedFailure(result, "invalid_request")

    def test_foreign_health_identity_is_a_receipt(self) -> None:
        self.health_result = self.api.generation.StaticHealth(
            provider_id="comfyui-local", target_id="another-target", state="ready_static",
            checks={name: True for name in self.api.generation.contract.STATIC_HEALTH_CHECKS}, inference_tested=False)
        result = self._v4_comfy_submit(client_request_id="cr-s4-foreign-health")
        self.assertNamedFailure(result, "invalid_request")

    def _upload_fails(self, error, crid):
        async def prepared(_request):
            return {"identity": {"prompt": "exact artist prompt"}}

        async def upload(*_a, **_k):
            raise error
        with mock.patch.object(self.api, "_h3_is_conditioning", return_value=True), \
                mock.patch.object(self.api, "_h3_prepare_fresh", prepared), \
                mock.patch.object(self.api, "_h3_upload_and_compile", upload):
            return self._v4_comfy_submit(client_request_id=crid)

    def test_upload_that_fails_names_the_engine(self) -> None:
        result = self._upload_fails(RuntimeError("socket closed"), "cr-s4-upload-down")
        self.assertNamedFailure(result, "unreachable")
        self.assertNotIn("socket", result["reason_text"])

    def test_media_refused_at_upload_names_why(self) -> None:
        error = self.api._h3m_module.H3MediaError("Keyframe 1 is not a picture")
        result = self._upload_fails(error, "cr-s4-upload-media")
        self.assertNamedFailure(result, "invalid_request")
        self.assertIn("Keyframe 1 is not a picture", result["reason_text"])

    def test_hermes_reads_the_cause_not_backend_unavailable(self) -> None:
        self.health_result = self._not_ready()
        handlers = load_tools().handlers_for(self.api)
        out = json.loads(asyncio.run(handlers["continuo_video_submit"]({
            "schema": "studio.generation-request/1", "provider_id": "comfyui-local", "target_id": "minimax-h3-t2v",
            "client_request_id": "cr-s4-hermes", "args": {"prompt": "exact artist prompt", "duration_seconds": 5,
                                                          "seed": 1, "aspect_ratio": "16:9 (Widescreen)", "megapixels": 1.0}})))
        self.assertNotIn("error", out, out)
        self.assertEqual(out["http_status"], 200, out)
        self.assertFalse(out["ok"])
        self.assertEqual(out["data"]["reason_code"], "missing_node")
        self.assertIn("RelayVSR", out["data"]["reason_text"])


del _Base  # the lifecycle tests run in their own file, not twice


if __name__ == "__main__":
    unittest.main()
