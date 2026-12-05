"""Presentation descriptors are additive, public and independent of execution snapshots."""
from __future__ import annotations

import copy
import unittest

from tests.backend.test_registry import _load_package, _PACKAGE_NAME
import importlib


class CatalogDescriptorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        _load_package()
        cls.registry = importlib.import_module(f"{_PACKAGE_NAME}.registry")

    def test_all_providers_declare_location_icon_and_version(self):
        providers = self.registry.create_default_registry(paid_targets=True).to_catalog()["providers"]
        self.assertEqual([p["location"] for p in providers], ["cloud", "local", "cloud"])
        self.assertEqual([p["icon"] for p in providers], ["cloud", "pc", "cloud"])
        self.assertTrue(all(p["descriptor_version"] == 1 for p in providers))
        self.assertEqual(providers[1]["display_label"], "Local")

    def test_all_targets_have_finite_explicit_capabilities_and_cost(self):
        for provider in self.registry.catalog()["providers"]:
            for target in provider["targets"]:
                with self.subTest(provider=provider["id"], target=target["id"]):
                    self.assertEqual(target["descriptor_version"], 1)
                    self.assertEqual(set(target["capabilities"]), {
                        "keyframes", "continuation", "version", "generated_audio", "grounding", "cancel"
                    })
                    self.assertTrue(all(type(v) is bool for v in target["capabilities"].values()))
                    self.assertEqual(target["max_active"], target["admission"]["max_active_studio_jobs"])
                    self.assertIn(target["cost"]["kind"], {"free", "per_second", "unknown"})
                    self.assertTrue(all("label" in c and "summary_format" in c for c in target["controls"]))

    def test_features_are_declared_by_adapters_not_provider_identity_in_renderer(self):
        providers = self.registry.create_default_registry(paid_targets=True).to_catalog()["providers"]
        flux, local, cloud = providers
        self.assertTrue(flux["targets"][2]["capabilities"]["keyframes"])
        self.assertTrue(flux["targets"][3]["capabilities"]["continuation"])
        for target in flux["targets"]:
            for feature in ("version", "generated_audio", "grounding"):
                self.assertTrue(target["capabilities"][feature])
        self.assertFalse(local["targets"][0]["capabilities"]["keyframes"])
        wan = cloud["targets"][0]
        self.assertFalse(wan["capabilities"]["cancel"])
        self.assertEqual(wan["cost"], {"kind": "unknown"})  # the Wan 3.0 promotion has ended; no stale "free" label
        self.assertEqual(wan["eta_label"], "about 3-6 min")
        self.assertEqual(wan["media_roles"], [c for c in wan["controls"] if c["kind"] in {"image", "video", "audio"}])

    def test_directed_media_roles_are_additive_and_named(self):
        registry = self.registry.create_default_registry(paid_targets=True)
        targets = registry.to_catalog()["providers"][0]["targets"]
        expected = [[], [("input_image", "image", 1)], [("keyframes", "keyframes", 10)], [("input_video", "video", 1)]]
        for target, roles in zip(targets, expected):
            with self.subTest(target=target["id"]):
                self.assertEqual([(r["id"], r["kind"], r["max"]) for r in target["media_roles"]], roles)
                self.assertTrue(all(r["required"] and r["label"] for r in target["media_roles"]))
                execution = registry.resolve("flux3-managed", target["id"]).capabilities
                self.assertNotIn("media_roles", execution)
                self.assertFalse(any(c["kind"] in {"image", "keyframes", "video"} for c in execution["controls"]))
        targets[2]["media_roles"][0]["max"] = 999
        self.assertEqual(registry.to_catalog()["providers"][0]["targets"][2]["media_roles"][0]["max"], 10)

    def test_additional_media_roles_reject_non_media_controls(self):
        with self.assertRaisesRegex(ValueError, "media control kind"):
            self.registry.TargetSpec("fake-video", "Fake video", "text_to_video", descriptor={
                "media_roles": [{"id": "steps", "kind": "integer", "min": 1, "max": 10}]
            })

    def test_public_enrichment_does_not_change_execution_capabilities(self):
        registry = self.registry.create_default_registry()
        for provider in registry.to_catalog()["providers"]:
            for target in provider["targets"]:
                execution = registry.resolve(provider["id"], target["id"]).capabilities
                self.assertNotIn("descriptor_version", execution)
                self.assertNotIn("capabilities", execution)
                for control in execution["controls"]:
                    self.assertNotIn("label", control)
                    self.assertNotIn("summary_format", control)

    def test_projection_is_fresh_and_does_not_mutate_registration(self):
        first = self.registry.create_default_registry(paid_targets=True).to_catalog()
        expected = copy.deepcopy(first)
        first["providers"][0]["targets"][0]["capabilities"]["cancel"] = False
        first["providers"][2]["targets"][0]["media_roles"][0]["max"] = 999
        self.assertEqual(self.registry.create_default_registry(paid_targets=True).to_catalog(), expected)
