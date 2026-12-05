from __future__ import annotations

import hashlib
import errno
import importlib
import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

from tests.backend.helpers import repository_root


_PACKAGE_NAME = "task3_workflow_manifest_generation"
TARGET_ID = "minimax-h3-t2v"


def _load_workflow_manifest_module() -> ModuleType:
    root = repository_root()
    generation_dir = root / "backend" / "film-suite" / "dashboard" / "generation"
    init_path = generation_dir / "__init__.py"
    for name in list(sys.modules):
        if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
            sys.modules.pop(name, None)
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME,
        init_path,
        submodule_search_locations=[str(generation_dir)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load generation package from {init_path}")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return importlib.import_module(f"{_PACKAGE_NAME}.workflow_manifest")


class WorkflowManifestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.workflow_manifest = _load_workflow_manifest_module()

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name) / "workflows"
        shutil.copytree(repository_root() / "workflows" / TARGET_ID, self.root / TARGET_ID)
        self.manifest_path = self.root / TARGET_ID / "manifest.json"
        self.api_path = self.root / TARGET_ID / "workflow-api.json"
        self.editor_path = self.root / TARGET_ID / "official-editor-template.json"

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    def load(self):
        return self.workflow_manifest.load_workflow_profile(
            target_id=TARGET_ID,
            workflow_root=self.root,
        )

    def read_manifest(self) -> dict:
        return json.loads(self.manifest_path.read_text(encoding="utf-8"))

    def write_manifest(self, manifest: dict) -> None:
        self.manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    def assert_manifest_error(self, message_fragment: str = "", *, repin_manifest: bool = False) -> None:
        if repin_manifest:
            expected_digest = hashlib.sha256(self.manifest_path.read_bytes()).hexdigest()
            with patch.object(
                self.workflow_manifest,
                "_EXPECTED_MANIFEST_SHA256",
                expected_digest,
                create=True,
            ):
                self._assert_manifest_error(message_fragment)
            return
        self._assert_manifest_error(message_fragment)

    def _assert_manifest_error(self, message_fragment: str = "") -> None:
        with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
            self.load()
        if message_fragment:
            self.assertIn(message_fragment, str(context.exception))

    def test_repository_pinned_workflow_artifacts_use_checkout_stable_lf_bytes(self) -> None:
        root = repository_root()
        pinned_artifacts = (
            ("manifest.json", self.workflow_manifest._EXPECTED_MANIFEST_SHA256),
            ("workflow-api.json", self.workflow_manifest._EXPECTED_API_SHA256),
            ("official-editor-template.json", self.workflow_manifest._EXPECTED_EDITOR_SHA256),
            (
                "COMFYUI-WORKFLOW-TEMPLATES-LICENSE.txt",
                self.workflow_manifest._EXPECTED_LICENSE_SHA256,
            ),
        )

        for filename, expected_digest in pinned_artifacts:
            with self.subTest(filename=filename):
                relative = Path("workflows") / TARGET_ID / filename
                artifact_bytes = (root / relative).read_bytes()
                self.assertNotIn(b"\r", artifact_bytes)
                self.assertEqual(hashlib.sha256(artifact_bytes).hexdigest(), expected_digest)
                eol_attribute = subprocess.run(
                    ["git", "check-attr", "eol", "--", relative.as_posix()],
                    cwd=root,
                    check=True,
                    capture_output=True,
                    text=True,
                ).stdout.strip()
                self.assertEqual(
                    eol_attribute,
                    f"{relative.as_posix()}: eol: lf",
                )

    def test_baseline_preserves_captured_manifest_hash_and_pins_canonical_lf_bytes(self) -> None:
        baseline = json.loads(
            (repository_root() / "docs" / "references" / "baseline.json").read_text(
                encoding="utf-8"
            )
        )
        manifest_entry = baseline["workflows"]["minimax_h3_manifest"]

        self.assertEqual(
            manifest_entry["sha256"],
            self.workflow_manifest._EXPECTED_MANIFEST_SHA256,
        )
        self.assertEqual(
            manifest_entry["captured_sha256"],
            "1ddc5896798a1f5fc4f11d85769dec6bd50f3432ce9fadce770a68d95ed40495",
        )
        self.assertEqual(manifest_entry["byte_normalization"], "lf")

    def test_sampling_v2_projection_adds_controls_and_leaves_v1_byte_stable(self) -> None:
        profile = self.load()
        before = profile.manifest
        projected = self.workflow_manifest.project_sampling_v2(profile)

        manifest = projected.manifest
        self.assertEqual(projected.target_id, "minimax-h3-t2v-sampling-v2")
        self.assertEqual(manifest["id"], "minimax-h3-t2v-sampling-v2")
        # p13-vid VID-005: one list (h3_megapixels), Draft / Native only.
        self.assertEqual(manifest["parameters"]["megapixels"]["enum"], [0.5, 1.0])
        self.assertEqual(
            manifest["sampling"],
            {
                "steps": {"pointer": "/105:9/inputs/steps", "minimum": 1, "maximum": 100},
                "sampler_name": {"pointer": "/105:17/inputs/sampler_name", "enum": ["res_multistep", "euler"]},
                "scheduler": {"pointer": "/105:9/inputs/scheduler", "enum": ["simple", "beta"]},
                "megapixels": {"pointer": "/115/inputs/megapixels", "enum": [0.5, 1.0]},
            },
        )
        for key in set(before) - {"id", "parameters"}:
            self.assertEqual(manifest[key], before[key], key)
        # v1 is untouched and each read is a fresh copy.
        self.assertEqual(profile.manifest, before)
        self.assertNotIn("sampling", profile.manifest)
        self.assertEqual(profile.manifest["parameters"]["megapixels"]["enum"], [1.0])
        manifest["sampling"]["steps"]["maximum"] = 1
        self.assertEqual(projected.manifest["sampling"]["steps"]["maximum"], 100)
        with self.assertRaises(self.workflow_manifest.WorkflowManifestError):
            self.workflow_manifest.project_sampling_v2(object())

    def test_valid_pinned_h3_manifest_loads_and_compiles_api_graph(self) -> None:
        profile = self.load()

        self.assertEqual(profile.target_id, TARGET_ID)
        self.assertEqual(profile.id, TARGET_ID)
        self.assertEqual(profile.provider_id, "comfyui-local")
        self.assertEqual(profile.manifest["schema"], "studio.comfy-workflow/1")
        graph = self.workflow_manifest.compile_base_graph(profile)
        self.assertIsInstance(graph, dict)
        self.assertEqual(len(graph), 18)
        self.assertEqual(graph["105:104"]["class_type"], "MiniMaxH3ImageToVideo")
        self.assertEqual(graph["92"]["class_type"], "H3TrimAndSaveVideoWithMCtx")  # fs-obvb: take pair (mp4 + sidecar)
        self.assertEqual(graph["93"]["class_type"], "PreviewAny")
        self.assertEqual(graph["105:104"]["inputs"]["prompt"], "__STUDIO_PROMPT__")

    def test_modified_graph_hash_is_rejected(self) -> None:
        graph = json.loads(self.api_path.read_text(encoding="utf-8"))
        graph["105:104"]["inputs"]["prompt"] = "drift"
        self.api_path.write_text(json.dumps(graph, ensure_ascii=False, indent=2), encoding="utf-8")

        self.assert_manifest_error("api_sha256")

    def test_wrong_fixed_class_assertion_is_rejected(self) -> None:
        manifest = self.read_manifest()
        manifest["fixed_assertions"]["/105:104/class_type"] = "WrongClass"
        self.write_manifest(manifest)

        self.assert_manifest_error("fixed_assertions", repin_manifest=True)

    def test_current_statically_verified_runtime_versions_are_pinned(self) -> None:
        compatibility = self.read_manifest()["runtime_compatibility"]

        self.assertIn("0.31.0", compatibility["comfyui_versions"])
        self.assertIn("1.48.7", compatibility["frontend_versions"])
        self.assertIn("0.11.37", compatibility["workflow_templates_versions"])
        # Lane fs-pin: the lists are "tested on"; the schema fingerprint decides health.
        self.assertEqual(compatibility["policy"], "schema_verified")

    def test_runtime_manifest_additively_qualifies_the_live_h3_build(self) -> None:
        # Exact-version policy unchanged; each added tuple has a real render:
        # 0.37.0/1.53.6/0.11.70 (branch h3-capability-expansion dafd41b) and
        # 0.41.0/1.55.17/0.11.86 (fs-h3a J1 b83a90b5, plus fs-h3b0 route render).
        compatibility = self.read_manifest()["runtime_compatibility"]

        self.assertEqual(compatibility["policy"], "schema_verified")
        self.assertEqual(
            compatibility["comfyui_versions"], ["0.30.0", "0.30.1", "0.31.0", "0.37.0", "0.41.0"]
        )
        self.assertEqual(compatibility["frontend_versions"], ["1.47.12", "1.48.7", "1.53.6", "1.55.17"])
        self.assertEqual(
            compatibility["workflow_templates_versions"], ["0.11.27", "0.11.37", "0.11.70", "0.11.86"]
        )
        self.assertEqual(
            self.workflow_manifest._EXPECTED_RUNTIME["comfyui_versions"], compatibility["comfyui_versions"]
        )

    def test_exact_runtime_identity_and_policy_fields_are_pinned(self) -> None:
        mutations = (
            ("provider_id", "other-provider"),
            ("runtime_compatibility", {"comfyui_versions": ["0.30.1"]}),
            ("policy", {"graph_mutation": "anything"}),
            ("workflow", {"api_file": "other.json"}),
        )
        for field_name, replacement in mutations:
            with self.subTest(field_name=field_name):
                manifest = self.read_manifest()
                if field_name in {"runtime_compatibility", "policy"}:
                    manifest[field_name] = replacement
                elif field_name == "workflow":
                    manifest[field_name]["api_file"] = replacement["api_file"]
                else:
                    manifest[field_name] = replacement
                self.write_manifest(manifest)
                self.assert_manifest_error(field_name, repin_manifest=True)
                self.manifest_path.write_text(
                    (repository_root() / "workflows" / TARGET_ID / "manifest.json").read_text(encoding="utf-8"),
                    encoding="utf-8",
                )

    def test_safe_file_rejects_traversal_absolute_unc_and_drive_relative_names(self) -> None:
        outside = Path(self.temp_dir.name) / "outside.json"
        outside.write_text("{}", encoding="utf-8")
        candidates = (
            ("../outside.json", "escapes the workflow root"),
            (str(outside.resolve()), "must be a relative file path below the workflow root"),
            (r"\\server\share\outside.json", "must be a relative file path below the workflow root"),
            (r"C:outside.json", "must be a relative file path below the workflow root"),
        )
        for candidate, message_fragment in candidates:
            with self.subTest(candidate=candidate):
                with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
                    self.workflow_manifest._safe_file(self.root, candidate, "workflow API file")
                self.assertIn(message_fragment, str(context.exception))

    def test_symlink_fixture_reraises_unexpected_oserror(self) -> None:
        unexpected = OSError(errno.EIO, "I/O error")
        with patch.object(Path, "symlink_to", side_effect=unexpected):
            try:
                self.test_symlink_escape_is_rejected_when_symlinks_are_available()
            except unittest.SkipTest as exc:
                self.fail(f"unexpected symlink skip: {exc}")
            except OSError as exc:
                self.assertEqual(exc.errno, errno.EIO)
            else:
                self.fail("unexpected symlink OSError was swallowed")

    def test_symlink_escape_is_rejected_when_symlinks_are_available(self) -> None:
        outside = Path(self.temp_dir.name) / "outside.json"
        original_api = self.api_path.read_bytes()
        outside.write_bytes(original_api)

        def restore_api_path() -> None:
            if self.api_path.is_symlink() or self.api_path.exists():
                self.api_path.unlink()
            self.api_path.write_bytes(original_api)

        try:
            self.api_path.unlink()
            try:
                self.api_path.symlink_to(outside)
            except NotImplementedError as exc:
                self.skipTest(f"symlink creation unavailable: {exc}")
            except OSError as exc:
                if getattr(exc, "winerror", None) == 1314 or exc.errno in {errno.EACCES, errno.EPERM}:
                    self.skipTest(f"symlink creation unavailable: {exc}")
                raise
            self.assert_manifest_error("workflow API file escapes the workflow root")

            restore_api_path()
            self.api_path.unlink()
            try:
                self.api_path.symlink_to(self.api_path)
            except NotImplementedError as exc:
                self.skipTest(f"symlink loop creation unavailable: {exc}")
            except OSError as exc:
                if getattr(exc, "winerror", None) == 1314 or exc.errno in {errno.EACCES, errno.EPERM}:
                    self.skipTest(f"symlink loop creation unavailable: {exc}")
                raise
            self.assert_manifest_error("workflow API file escapes the workflow root")
        finally:
            restore_api_path()

    def test_missing_file_and_runtime_root_fail_with_domain_error(self) -> None:
        manifest = self.read_manifest()
        manifest["workflow"]["license_file"] = "missing-license.txt"
        self.write_manifest(manifest)
        self.assert_manifest_error("workflow", repin_manifest=True)

        missing_root = Path(self.temp_dir.name) / "does-not-exist"
        with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
            self.workflow_manifest.load_workflow_profile(
                target_id=TARGET_ID,
                workflow_root=missing_root,
            )
        self.assertIn("workflow root", str(context.exception))

    def test_runtime_root_resolution_failure_is_domain_error_without_raw_traceback(self) -> None:
        with patch.object(
            self.workflow_manifest.Path,
            "resolve",
            side_effect=OSError("resolver unavailable"),
        ):
            with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
                self.workflow_manifest.load_workflow_profile(
                    target_id=TARGET_ID,
                    workflow_root=self.root,
                )

        self.assertEqual(str(context.exception), "workflow root cannot be resolved")
        self.assertNotIn("resolver unavailable", str(context.exception))
        self.assertNotIn("Traceback", str(context.exception))

    def test_runtime_root_runtimeerror_is_domain_error_without_raw_traceback(self) -> None:
        with patch.object(
            self.workflow_manifest.Path,
            "resolve",
            side_effect=RuntimeError("resolver unavailable"),
        ):
            with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
                self.workflow_manifest.load_workflow_profile(
                    target_id=TARGET_ID,
                    workflow_root=self.root,
                )

        self.assertEqual(str(context.exception), "workflow root cannot be resolved")
        self.assertNotIn("resolver unavailable", str(context.exception))
        self.assertNotIn("Traceback", str(context.exception))

    def test_default_mode_does_not_fall_back_to_repository_workflows(self) -> None:
        with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
            self.workflow_manifest.load_workflow_profile()
        self.assertIn("workflow root", str(context.exception))

    def test_modified_editor_template_hash_is_rejected(self) -> None:
        self.editor_path.write_text(
            self.editor_path.read_text(encoding="utf-8") + "\n",
            encoding="utf-8",
        )
        self.assert_manifest_error("editor_sha256")

    def test_malformed_sha256_is_rejected_before_artifact_use(self) -> None:
        manifest = self.read_manifest()
        manifest["workflow"]["api_sha256"] = "not-a-sha256"
        self.write_manifest(manifest)

        self.assert_manifest_error("SHA-256", repin_manifest=True)

    def test_malformed_sha256_is_rejected_before_declared_artifact_bytes_are_read(self) -> None:
        manifest = self.read_manifest()
        manifest["workflow"]["api_sha256"] = "not-a-sha256"
        self.write_manifest(manifest)
        expected_digest = hashlib.sha256(self.manifest_path.read_bytes()).hexdigest()
        read_labels: list[str] = []
        original_read_bytes = self.workflow_manifest._read_bytes

        def read_bytes_spy(path: Path, label: str) -> bytes:
            read_labels.append(label)
            return original_read_bytes(path, label)

        with patch.object(
            self.workflow_manifest,
            "_EXPECTED_MANIFEST_SHA256",
            expected_digest,
            create=True,
        ):
            with patch.object(self.workflow_manifest, "_read_bytes", side_effect=read_bytes_spy):
                with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
                    self.load()

        self.assertIn("SHA-256", str(context.exception))
        self.assertEqual(read_labels, ["workflow manifest"])

    def test_manifest_bytes_are_pinned_even_when_json_values_are_unchanged(self) -> None:
        manifest_raw = self.manifest_path.read_text(encoding="utf-8")
        self.manifest_path.write_text(
            manifest_raw.replace('\n  "schema":', '\n   "schema":', 1),
            encoding="utf-8",
        )

        with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
            self.load()

        self.assertEqual(
            str(context.exception),
            "workflow manifest bytes do not match pinned manifest SHA-256",
        )

    def test_missing_declared_license_is_rejected(self) -> None:
        (self.root / TARGET_ID / "COMFYUI-WORKFLOW-TEMPLATES-LICENSE.txt").unlink()
        self.assert_manifest_error("license")

    def test_modified_declared_license_content_is_rejected(self) -> None:
        license_path = self.root / TARGET_ID / "COMFYUI-WORKFLOW-TEMPLATES-LICENSE.txt"
        license_path.write_text(
            license_path.read_text(encoding="utf-8") + "\nunauthorized replacement\n",
            encoding="utf-8",
        )

        self.assert_manifest_error("license hash")

    def test_unknown_pointer_and_pointer_type_mismatch_are_rejected(self) -> None:
        cases = (
            ("unknown", "/124/inputs/not_present", "parameters.prompt"),
            ("type", "/124/inputs/value", "parameters.prompt"),
        )
        for name, pointer, fragment in cases:
            with self.subTest(name=name):
                manifest = self.read_manifest()
                manifest["parameters"]["prompt"]["pointer"] = pointer
                self.write_manifest(manifest)
                self.assert_manifest_error(fragment, repin_manifest=True)

    def test_valid_looking_wrong_parameter_pointer_is_rejected(self) -> None:
        manifest = self.read_manifest()
        manifest["parameters"]["prompt"]["pointer"] = "/105:104/class_type"
        self.write_manifest(manifest)

        self.assert_manifest_error("parameters.prompt", repin_manifest=True)

    def test_mutable_parameter_pointer_cannot_target_a_graph_link(self) -> None:
        manifest = self.read_manifest()
        manifest["parameters"]["prompt"]["pointer"] = "/105:104/inputs/clip"
        self.write_manifest(manifest)

        self.assert_manifest_error("parameters.prompt", repin_manifest=True)

    def test_graph_values_are_checked_by_the_graph_validation_layer(self) -> None:
        profile = self.load()
        cases = (
            (
                "prompt graph link",
                lambda graph: graph["105:104"]["inputs"].__setitem__("prompt", ["105:13", 0]),
                "parameters.prompt pointer identifies a graph link",
            ),
            (
                "prompt wrong type",
                lambda graph: graph["105:104"]["inputs"].__setitem__("prompt", 123),
                "parameters.prompt pointer type is integer, expected string",
            ),
            (
                "duration below minimum",
                lambda graph: graph["105:111"]["inputs"].__setitem__("value", 3.0),
                "parameters.duration_seconds pointer value is below its minimum",
            ),
            (
                "duration non-integer",
                lambda graph: graph["105:111"]["inputs"].__setitem__("value", 4.5),
                "parameters.duration_seconds pointer value must be an integer",
            ),
            (
                "fixed steps drift",
                lambda graph: graph["105:9"]["inputs"].__setitem__("steps", 21),
                "fixed assertion /105:9/inputs/steps",
            ),
            (
                "model filename drift",
                lambda graph: graph["105:6"]["inputs"].__setitem__("unet_name", "wrong.safetensors"),
                "models.diffusion_model assertion does not match its filename",
            ),
            (
                "output node missing",
                lambda graph: graph.__delitem__("92"),
                "fixed assertion target does not exist",
            ),
        )
        for name, mutate_graph, message_fragment in cases:
            with self.subTest(name=name):
                manifest = profile.manifest
                graph = profile.graph
                mutate_graph(graph)
                with self.assertRaises(self.workflow_manifest.WorkflowManifestError) as context:
                    self.workflow_manifest._validate_manifest_and_graph(manifest, graph)
                self.assertIn(message_fragment, str(context.exception))

    def test_model_assertion_pointers_and_fixed_literals_are_verified(self) -> None:
        manifest = self.read_manifest()
        manifest["models"]["diffusion_model"]["assertion_pointer"] = "/105:13/inputs/clip_name"
        self.write_manifest(manifest)
        self.assert_manifest_error("model", repin_manifest=True)

        manifest = self.read_manifest()
        manifest["fixed_assertions"]["/105:9/inputs/steps"] = 21
        self.write_manifest(manifest)
        self.assert_manifest_error("fixed_assertions", repin_manifest=True)

    def test_output_mapping_and_required_classes_are_verified(self) -> None:
        manifest = self.read_manifest()
        manifest["output"]["node_id"] = "105:91"
        self.write_manifest(manifest)
        self.assert_manifest_error("output", repin_manifest=True)

        manifest = self.read_manifest()
        manifest["required_classes"] = manifest["required_classes"][:-1]
        self.write_manifest(manifest)
        self.assert_manifest_error("required_classes", repin_manifest=True)

    def test_single_string_root_convenience_loads_the_default_target(self) -> None:
        profile = self.workflow_manifest.load_workflow_profile(str(self.root))

        self.assertEqual(profile.target_id, TARGET_ID)
        self.assertEqual(profile.provider_id, "comfyui-local")

    def test_compile_rejects_a_manufactured_workflow_profile(self) -> None:
        fake_profile = self.workflow_manifest.WorkflowProfile(
            target_id=TARGET_ID,
            provider_id="comfyui-local",
            manifest_path=self.manifest_path,
            api_path=self.api_path,
            editor_path=self.editor_path,
            license_path=self.root / TARGET_ID / "COMFYUI-WORKFLOW-TEMPLATES-LICENSE.txt",
            _manifest_json="{}",
            _graph_json="{}",
        )

        with self.assertRaises(self.workflow_manifest.WorkflowManifestError):
            self.workflow_manifest.compile_base_graph(fake_profile)
        with self.assertRaises(self.workflow_manifest.WorkflowManifestError):
            fake_profile.compile_base_graph()

    def test_deep_copy_isolation_covers_each_compile_and_manifest_read(self) -> None:
        profile = self.load()
        first = self.workflow_manifest.compile_base_graph(profile)
        first["105:104"]["inputs"]["prompt"] = "caller mutation"
        first["105:104"]["inputs"]["clip"][0] = "caller mutation"
        first["105:104"]["inputs"]["clip"].append("caller mutation")

        second = profile.compile_base_graph()
        self.assertEqual(second["105:104"]["inputs"]["prompt"], "__STUDIO_PROMPT__")
        self.assertEqual(second["105:104"]["inputs"]["clip"], ["105:13", 0])

        manifest_copy = profile.manifest
        manifest_copy["workflow"]["api_file"] = "caller mutation"
        self.assertEqual(profile.manifest["workflow"]["api_file"], "workflow-api.json")
        self.assertEqual(
            self.workflow_manifest.compile_base_graph(profile)["105:104"]["class_type"],
            "MiniMaxH3ImageToVideo",
        )

    def test_editor_template_is_verified_but_never_converted_or_used_as_executable_graph(self) -> None:
        profile = self.load()
        editor = json.loads(self.editor_path.read_text(encoding="utf-8"))
        api_graph = self.workflow_manifest.compile_base_graph(profile)
        self.assertNotEqual(api_graph, editor)
        self.assertEqual(api_graph, profile.graph)

        self.editor_path.write_text("{\"editor_only_mutation\": true}\n", encoding="utf-8")
        self.assertEqual(
            self.workflow_manifest.compile_base_graph(profile)["105:104"]["class_type"],
            "MiniMaxH3ImageToVideo",
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
