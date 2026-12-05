from __future__ import annotations

import importlib
import importlib.util
import sys
import unittest
from types import ModuleType

from tests.backend.helpers import repository_root


_PACKAGE_NAME = "task4_registry_test_generation"


class UnhashableText(str):
    __hash__ = None


def _load_package() -> ModuleType:
    generation_dir = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME,
        generation_dir / "__init__.py",
        submodule_search_locations=[str(generation_dir)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load generation package")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return package


class RegistryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.registry = importlib.import_module(f"{_PACKAGE_NAME}.registry")

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def test_default_registry_is_explicit_and_contains_public_targets(self) -> None:
        registry = self.registry.create_default_registry(paid_targets=True)
        catalog = registry.to_catalog()

        self.assertEqual(catalog["schema"], "studio.generation-catalog/1")
        self.assertEqual(
            [provider["id"] for provider in catalog["providers"]],
            ["flux3-managed", "comfyui-local", "gmi-cloud"],
        )
        flux = registry.resolve("flux3-managed", "text-to-video")
        h3 = registry.resolve("comfyui-local", "minimax-h3-t2v")
        self.assertEqual(catalog["providers"][0]["label"], "Nous")  # frozen contract id label; the UI shows display_label
        self.assertEqual(catalog["providers"][0]["display_label"], "Nous Portal")
        self.assertEqual(flux.label, "Text to Video")
        self.assertEqual(h3.label, "MiniMax H3 · Text to Video")
        self.assertEqual(h3.capabilities["health_policy"], "static_only")
        v2 = registry.resolve("comfyui-local", "minimax-h3-t2v-sampling-v2")
        controls = {item["id"]: item for item in v2.capabilities["controls"]}
        self.assertEqual(controls["steps"]["default"], 20)
        self.assertEqual(controls["steps"]["min"], 1)
        self.assertEqual(controls["steps"]["max"], 100)
        self.assertEqual(controls["sampler_name"]["default"], "res_multistep")
        self.assertEqual(controls["scheduler"]["default"], "simple")
        # p13-vid VID-005: one list (h3_megapixels), Draft / Native only; 1.5 / 2.0 are not H3 sizes.
        self.assertEqual(controls["megapixels"]["options"], [0.5, 1.0])
        self.assertEqual(controls["megapixels"]["default"], 1.0)

    def test_catalog_is_a_public_projection_without_internal_execution_metadata(self) -> None:
        catalog = self.registry.create_default_registry(paid_targets=True).to_catalog()
        forbidden_names = {
            "secret",
            "token",
            "password",
            "workflow_path",
            "workflow_file",
            "manifest_path",
            "model_url",
            "download_url",
            "json_pointer",
            "pointer",
            "node_id",
            "node_ids",
            "raw_dependency_error",
        }

        def walk(value: object) -> None:
            if isinstance(value, dict):
                for key, nested in value.items():
                    self.assertNotIn(key.casefold(), forbidden_names)
                    walk(nested)
            elif isinstance(value, list):
                for nested in value:
                    walk(nested)

        walk(catalog)
        encoded = self.registry.catalog_json()
        self.assertNotIn("workflow", encoded.casefold())
        self.assertNotIn("node_id", encoded.casefold())
        self.assertNotIn("download_url", encoded.casefold())
        self.assertEqual(catalog["providers"][1]["endpoint_label"], "127.0.0.1:8188")

    def test_duplicate_provider_registration_fails_immediately(self) -> None:
        registry = self.registry.ProviderRegistry()
        registry.register_provider("provider-a", "Provider A")
        with self.assertRaises(self.registry.DuplicateRegistrationError):
            registry.register_provider("provider-a", "Provider A again")

    def test_duplicate_target_registration_fails_immediately(self) -> None:
        registry = self.registry.ProviderRegistry()
        registry.register_provider("provider-a", "Provider A")
        target = self.registry.TargetSpec("target-a", "Target A", "text_to_video")
        registry.register_target("provider-a", target)
        with self.assertRaises(self.registry.DuplicateRegistrationError):
            registry.register_target("provider-a", target)

    def test_unknown_provider_and_target_are_stable_invalid_request_outcomes(self) -> None:
        registry = self.registry.create_default_registry()
        for provider_id, target_id in (
            ("not-a-provider", "text-to-video"),
            ("flux3-managed", "not-a-target"),
        ):
            with self.subTest(provider_id=provider_id, target_id=target_id):
                with self.assertRaises(self.registry.InvalidRequestError) as caught:
                    registry.resolve(provider_id, target_id)
                self.assertEqual(caught.exception.reason_code, "invalid_request")
                self.assertEqual(caught.exception.to_result(), {"reason_code": "invalid_request"})
                self.assertNotIn(provider_id, str(caught.exception))
                self.assertNotIn(target_id, str(caught.exception))

    def test_registry_does_not_discover_filesystem_manifests(self) -> None:
        registry = self.registry.create_default_registry(paid_targets=True)
        self.assertEqual(self.registry.create_default_registry().provider_ids(), ("comfyui-local",))  # lane p5-vid
        self.assertEqual(registry.provider_ids(), ("flux3-managed", "comfyui-local", "gmi-cloud"))
        self.assertEqual(
            registry.target_ids("flux3-managed"),
            (
                "text-to-video",
                "image-to-video",
                "keyframes-to-video",
                "video-continuation",
            ),
        )
        self.assertEqual(
            registry.target_ids("comfyui-local"),
            ("minimax-h3-t2v", "minimax-h3-t2v-sampling-v2", "minimax-h3-frames-v1", "minimax-h3-references-v1",
             # lane fs-obvb: continuation on take sidecars
             "minimax-h3-extend-mctx-v1", "minimax-h3-prepend-mctx-v1", "minimax-h3-bridge-mctx-v1"),
        )

    def test_public_catalog_is_returned_as_fresh_data(self) -> None:
        registry = self.registry.create_default_registry()
        first = registry.to_catalog()
        first["providers"][0]["targets"][0]["controls"][0]["id"] = "tampered"
        second = registry.to_catalog()
        self.assertEqual(second["providers"][0]["targets"][0]["controls"][0]["id"], "prompt")

    def test_registered_target_capability_fields_reject_nested_mutation(self) -> None:
        target = self.registry.TargetSpec(
            "target-a",
            "Target A",
            "text_to_video",
            controls=[{"id": "aspect_ratio", "kind": "select", "options": ["16:9"]}],
            output={"kind": "video", "resolution": "720p"},
            admission={"max_active_studio_jobs": 1},
        )

        with self.assertRaises(TypeError):
            target.controls[0]["options"][0] = "tampered"
        with self.assertRaises(TypeError):
            target.controls[0]["options"] = ["tampered"]
        with self.assertRaises(TypeError):
            target.output["kind"] = "audio"
        with self.assertRaises(TypeError):
            target.admission["max_active_studio_jobs"] = 2

    def test_target_capability_projections_are_fresh_mutable_copies(self) -> None:
        target = self.registry.TargetSpec(
            "target-a",
            "Target A",
            "text_to_video",
            controls=[{"id": "aspect_ratio", "kind": "select", "options": ["16:9"]}],
            output={"kind": "video", "resolution": "720p"},
            admission={"max_active_studio_jobs": 1},
        )

        capabilities = target.capabilities
        public_dict = target.to_public_dict()
        capabilities["controls"][0]["options"].append("4:3")
        capabilities["output"]["kind"] = "audio"
        capabilities["admission"]["max_active_studio_jobs"] = 2
        public_dict["controls"][0]["options"].append("1:1")
        public_dict["output"]["resolution"] = "1080p"
        public_dict["admission"]["max_active_studio_jobs"] = 3

        fresh = target.capabilities
        self.assertEqual(fresh["controls"][0]["options"], ["16:9"])
        self.assertEqual(fresh["output"], {"kind": "video", "resolution": "720p"})
        self.assertEqual(fresh["admission"], {"max_active_studio_jobs": 1})
        self.assertIsInstance(fresh["controls"], list)
        self.assertIsInstance(fresh["controls"][0], dict)
        self.assertIsInstance(fresh["controls"][0]["options"], list)
        self.assertIsInstance(fresh["output"], dict)
        self.assertIsInstance(fresh["admission"], dict)

    def test_public_text_rejects_unhashable_string_subclasses_stably(self) -> None:
        with self.assertRaises(ValueError):
            self.registry.TargetSpec(
                "target-a",
                UnhashableText("Target A"),
                "text_to_video",
            )

        with self.assertRaises(ValueError):
            self.registry.TargetSpec(
                "target-a",
                "Target A",
                "text_to_video",
                controls=[{"id": "prompt", "kind": UnhashableText("textarea")}],
            )

    def test_public_registry_rejects_sensitive_and_url_like_text_values(self) -> None:
        forbidden_provider_values = (
            ("Provider token vault", None),
            ("Provider A", "https://internal.example/generation"),
        )
        for label, endpoint_label in forbidden_provider_values:
            with self.subTest(label=label, endpoint_label=endpoint_label):
                registry = self.registry.ProviderRegistry()
                with self.assertRaises(ValueError):
                    registry.register_provider("provider-a", label, endpoint_label=endpoint_label)

        forbidden_target_values = (
            ("Target password store", {}),
            ("Target A", {"health_policy": "credentials required"}),
            ("Target A", {"output": {"metadata": {"service_uri": "comfy://internal"}}}),
            ("Target A", {"admission": {"metadata": {"endpoint": "https://internal.example"}}}),
        )
        for label, values in forbidden_target_values:
            with self.subTest(label=label, values=values):
                with self.assertRaises(ValueError):
                    self.registry.TargetSpec("target-a", label, "text_to_video", **values)

    def test_public_capability_schema_rejects_unlisted_nested_metadata_and_pointers(self) -> None:
        invalid_values = (
            {"controls": [{"id": "prompt", "kind": "textarea", "metadata": {"file": r"C:\\renders\\take.mp4"}}]},
            {"controls": [{"id": "prompt", "kind": "textarea", "metadata": {"graph": {"92": {"images": []}}}}]},
            {"controls": [{"id": "prompt", "kind": "textarea", "unexpected": True}]},
            {"output": {"kind": "video", "metadata": {"file": r"C:\\renders\\take.mp4"}}},
            {"output": {"kind": "video", "metadata": {"graph": {"92": {"images": []}}}}},
            {"admission": {"max_active_studio_jobs": 1, "metadata": {"dependencies": "ffmpeg"}}},
            {"controls": [{"id": "prompt", "kind": "textarea", "prompt_policy": "/92/images"}]},
        )
        for values in invalid_values:
            with self.subTest(values=values):
                with self.assertRaises(ValueError):
                    self.registry.TargetSpec("target-a", "Target A", "text_to_video", **values)

    def test_public_capability_schema_enforces_types_and_finite_numeric_values(self) -> None:
        invalid_values = (
            {"controls": [{"id": "prompt", "kind": "textarea", "required": "yes"}]},
            {"controls": [{"id": "duration", "kind": "integer", "min": float("nan")}]},
            {"controls": [{"id": "duration", "kind": "integer", "step": float("inf")}]},
            {"controls": [{"id": "aspect_ratio", "kind": "select", "options": "16:9"}]},
            {"output": {"kind": "video", "fps": "24"}},
            {"output": {"kind": "video", "fps": float("inf")}},
            {"admission": {"max_active_studio_jobs": True}},
            {"admission": {"min_submit_interval_seconds": -1}},
        )
        for values in invalid_values:
            with self.subTest(values=values):
                with self.assertRaises(ValueError):
                    self.registry.TargetSpec("target-a", "Target A", "text_to_video", **values)

    def test_resolve_normalizes_invalid_provider_and_target_identities(self) -> None:
        registry = self.registry.create_default_registry()
        invalid_identities = ([], {}, None, 1, "")
        for provider_id in invalid_identities:
            with self.subTest(identity=provider_id, field="provider_id"):
                with self.assertRaises(self.registry.InvalidRequestError) as caught:
                    registry.resolve(provider_id, "text-to-video")
                self.assertEqual(caught.exception.reason_code, "invalid_request")
        for target_id in invalid_identities:
            with self.subTest(identity=target_id, field="target_id"):
                with self.assertRaises(self.registry.InvalidRequestError) as caught:
                    registry.resolve("flux3-managed", target_id)
                self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_target_ids_normalizes_invalid_provider_identities(self) -> None:
        registry = self.registry.create_default_registry()
        for provider_id in ([], {}, None, 1, ""):
            with self.subTest(provider_id=provider_id):
                with self.assertRaises(self.registry.InvalidRequestError) as caught:
                    registry.target_ids(provider_id)
                self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_lookup_identities_normalize_unhashable_text_and_register_target_inputs(self) -> None:
        registry = self.registry.create_default_registry()
        invalid_lookup_calls = (
            lambda: registry.resolve(UnhashableText("flux3-managed"), "text-to-video"),
            lambda: registry.resolve("flux3-managed", UnhashableText("text-to-video")),
            lambda: registry.target_ids(UnhashableText("flux3-managed")),
        )
        for call in invalid_lookup_calls:
            with self.subTest(call=call):
                with self.assertRaises(self.registry.InvalidRequestError) as caught:
                    call()
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        registry = self.registry.ProviderRegistry()
        registry.register_provider("provider-a", "Provider A")
        target = self.registry.TargetSpec("target-a", "Target A", "text_to_video")
        for provider_id in ([], {}, None, 1, "", UnhashableText("provider-a")):
            with self.subTest(provider_id=provider_id):
                with self.assertRaises(self.registry.InvalidRequestError) as caught:
                    registry.register_target(provider_id, target)
                self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_registration_rejects_unhashable_text_ids_as_invalid_requests(self) -> None:
        with self.assertRaises(self.registry.InvalidRequestError) as caught:
            self.registry.TargetSpec(UnhashableText("target-a"), "Target A", "text_to_video")
        self.assertEqual(caught.exception.reason_code, "invalid_request")

        registry = self.registry.ProviderRegistry()
        with self.assertRaises(self.registry.InvalidRequestError) as caught:
            registry.register_provider(UnhashableText("provider-a"), "Provider A")
        self.assertEqual(caught.exception.reason_code, "invalid_request")

        registry.register_provider("provider-a", "Provider A")
        target = self.registry.TargetSpec("target-a", "Target A", "text_to_video")
        object.__setattr__(target, "id", UnhashableText("target-a"))
        with self.assertRaises(self.registry.InvalidRequestError) as caught:
            registry.register_target("provider-a", target)
        self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_registration_rechecks_mutated_target_identity_before_membership(self) -> None:
        target = self.registry.TargetSpec("target-a", "Target A", "text_to_video")
        object.__setattr__(target, "id", UnhashableText("target-a"))

        provider_registry = self.registry.ProviderRegistry()
        with self.assertRaises(self.registry.InvalidRequestError) as caught:
            provider_registry.register_provider("provider-a", "Provider A", targets=[target])
        self.assertEqual(caught.exception.reason_code, "invalid_request")

        target_registry = self.registry.ProviderRegistry()
        target_registry.register_provider("provider-a", "Provider A")
        with self.assertRaises(self.registry.InvalidRequestError) as caught:
            target_registry.register_target("provider-a", target)
        self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_public_text_rejects_scheme_like_values_but_preserves_aspect_ratios(self) -> None:
        for value in ("javascript:alert(1)", "mailto:user"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    self.registry.TargetSpec("target-a", value, "text_to_video")

        target = self.registry.TargetSpec(
            "target-21-9",
            "21:9",
            "text_to_video",
            controls=[
                {"id": "aspect_ratio", "kind": "select", "options": ["21:9"]},
            ],
        )
        self.assertEqual(target.capabilities["label"], "21:9")
        self.assertEqual(target.capabilities["controls"][0]["options"], ["21:9"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
