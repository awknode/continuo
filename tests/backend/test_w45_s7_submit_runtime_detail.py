"""Lane w45-s7 item 2: a submit refused for ``unverified_runtime`` names the version, as ``/generation/health`` does.

``/generation/health`` names which runtime version is not reported or not listed (lane s4, ``runtime_facts`` + ``reason``
from ``runtime_policy.unverified_facts``); the submit receipt said only "Runtime not verified". The refusal path now
reads ``/system_stats`` once and answers the same facts and sentence; an admitted submit makes no extra call. Never
contacts ComfyUI (the lifecycle fake client of test_routes answers; the engine check is the stand-in of that suite).
"""
from __future__ import annotations

import unittest

import tests.backend.test_routes as routes_tests
from tests.backend.helpers import run_async

_Base = routes_tests.ComfyLifecycleRouteTests


class UnverifiedRuntimeSubmitTests(unittest.TestCase):
    setUpClass = classmethod(_Base.setUpClass.__func__)
    tearDown = _Base.tearDown
    _clear_generation_modules = staticmethod(_Base._clear_generation_modules)
    _reset_comfy_store = _Base._reset_comfy_store
    _patch_client = _Base._patch_client
    _v4_comfy_submit = _Base._v4_comfy_submit

    _base_setup = _Base.setUp

    def setUp(self) -> None:
        self._base_setup()
        self.stats_calls = 0
        self.system = {"comfyui_version": "0.45.0"}

        async def system_stats():
            self.stats_calls += 1
            return {"system": dict(self.system)}

        self.fake_client.system_stats = system_stats

    def _unverified(self):
        self.health_result = self.api.generation.StaticHealth(
            provider_id="comfyui-local", target_id="minimax-h3-t2v", state="unverified_runtime",
            checks={"reachable": True, "workflow_integrity": True}, inference_tested=False,
            reason_code="unverified_runtime")

    def _health(self) -> dict:
        return run_async(self.api.generation_health(self.api.GenerationHealthRequest(
            provider_id="comfyui-local", target_id="minimax-h3-t2v")))

    def test_the_refusal_names_the_unreported_versions_like_health(self) -> None:
        self._unverified()
        health = self._health()
        self.assertTrue(health["reason"].startswith("ComfyUI 0.45.0 reports no frontend version"), health)
        result = self._v4_comfy_submit(client_request_id="cr-s7-unverified")
        self.assertEqual(result["reason_code"], "unverified_runtime", result)
        self.assertEqual(result["details"]["status"], "failed", result)
        self.assertEqual(result["reason_text"], health["reason"])
        self.assertEqual(result["runtime_facts"], health["runtime_facts"])
        self.assertEqual(self.fake_client.submit_bodies, [])

    def test_an_unlisted_version_is_named(self) -> None:
        self._unverified()
        self.system = {"comfyui_version": "0.99.0", "required_frontend_version": "9.9.9",
                       "installed_templates_version": "9.9.9", "required_templates_version": "9.9.9"}
        result = self._v4_comfy_submit(client_request_id="cr-s7-unlisted")
        self.assertIn("0.99.0", result["reason_text"])
        self.assertIn("is not listed for minimax-h3-t2v", result["reason_text"])
        self.assertIn("comfyui_version", result["runtime_facts"]["unlisted"])

    def test_the_refusal_reads_the_engine_once(self) -> None:
        self._unverified()
        self._v4_comfy_submit(client_request_id="cr-s7-once")
        self.assertEqual(self.stats_calls, 1)

    def test_an_engine_that_does_not_answer_keeps_the_plain_refusal(self) -> None:
        self._unverified()

        async def down():
            raise OSError("connection refused")

        self.fake_client.system_stats = down
        result = self._v4_comfy_submit(client_request_id="cr-s7-down")
        self.assertEqual(result["reason_code"], "unverified_runtime")
        self.assertEqual(result["reason_text"], "Runtime not verified")
        self.assertNotIn("runtime_facts", result)

    def test_an_admitted_submit_makes_no_extra_call(self) -> None:
        result = self._v4_comfy_submit(client_request_id="cr-s7-admitted")
        self.assertNotEqual(result.get("reason_code"), "unverified_runtime", result)
        self.assertEqual(len(self.fake_client.submit_bodies), 1)
        self.assertEqual(self.stats_calls, 0)

    def test_another_refusal_makes_no_extra_call(self) -> None:
        self.health_result = self.api.generation.StaticHealth(
            provider_id="comfyui-local", target_id="minimax-h3-t2v", state="incompatible",
            checks={"reachable": True, "workflow_integrity": True}, inference_tested=False,
            reason_code="missing_node", reason_detail="RelayVSR")
        result = self._v4_comfy_submit(client_request_id="cr-s7-missing")
        self.assertEqual(result["reason_code"], "missing_node")
        self.assertEqual(self.stats_calls, 0)


del _Base  # the lifecycle tests run in their own file, not twice


if __name__ == "__main__":
    unittest.main()
