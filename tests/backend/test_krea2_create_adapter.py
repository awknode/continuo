from __future__ import annotations

import asyncio
import copy
import hashlib
import importlib
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import ModuleType

from tests.backend.helpers import repository_root


_PACKAGE_NAME = "u4b_slice2_adapter_test_generation"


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


class FakeKreaClient:
    def __init__(self) -> None:
        self.submit_calls: list[dict] = []
        self.queue_calls = 0
        self.recent_history_calls: list[int] = []
        self.history_calls: list[str] = []
        self.cancel_calls: list[str] = []
        self.submit_result: object = {"prompt_id": "provider-0001"}
        self.queue_result: object = {"queue_running": [], "queue_pending": []}
        self.recent_history_result: object = {}
        self.history_results: dict[str, object] = {}
        self.cancel_result: object = {"cancelled": True}

    async def submit(self, graph, *, client_id=None, extra_data=None):
        self.submit_calls.append({"graph": copy.deepcopy(graph), "client_id": client_id, "extra_data": copy.deepcopy(extra_data)})
        if isinstance(self.submit_result, BaseException):
            raise self.submit_result
        return copy.deepcopy(self.submit_result)

    async def queue(self):
        self.queue_calls += 1
        if isinstance(self.queue_result, BaseException):
            raise self.queue_result
        return copy.deepcopy(self.queue_result)

    async def recent_history(self, max_items=100):
        self.recent_history_calls.append(max_items)
        if isinstance(self.recent_history_result, BaseException):
            raise self.recent_history_result
        return copy.deepcopy(self.recent_history_result)

    async def history(self, prompt_id):
        self.history_calls.append(prompt_id)
        result = self.history_results.get(prompt_id, {})
        if isinstance(result, BaseException):
            raise result
        return copy.deepcopy(result)

    async def cancel_prompt(self, prompt_id):
        self.cancel_calls.append(prompt_id)
        if isinstance(self.cancel_result, BaseException):
            raise self.cancel_result
        return copy.deepcopy(self.cancel_result)

    async def view(self, output_ref):  # pragma: no cover - a guard, not a fake feature
        raise AssertionError("the image producer slice must not call /view")


def _queue_item(prompt_id: str, metadata: dict) -> list:
    return [0, prompt_id, {}, {"studio": metadata}, []]


def _history_entry(prompt_id: str, metadata: dict, *, status: str = "success", completed: bool = True, outputs: dict | None = None) -> dict:
    return {
        "prompt": [0, prompt_id, {}, {"studio": metadata}, []],
        "status": {"status_str": status, "completed": completed},
        "outputs": {} if outputs is None else outputs,
    }


class Krea2CreateAdapterTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_package()
        cls.contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")
        cls.adapter_module = importlib.import_module(f"{_PACKAGE_NAME}.krea2_create_adapter")

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def setUp(self) -> None:
        self.client = FakeKreaClient()
        self.adapter = self.adapter_module.Krea2CreateAdapter(self.client)

    def basis(self) -> dict[str, object]:
        return {
            "context_id": "imgctx_" + "1" * 32,
            "work_id": "imgwork_" + "2" * 32,
            "basis_kind": "saved_revision",
            "revision_id": "imgrev_" + "3" * 32,
            "draft_generation": None,
            "basis_content_sha256": "9" * 64,
        }

    def snapshot(self, *, prompt: str = "artist prompt ✓", seed: int = 7, width: int = 1024, height: int = 768) -> dict:
        return self.contract.build_snapshot(
            prompt,
            seed,
            width,
            height,
            self.basis(),
            {"mode": "current", "owner_token": "owner-token", "expected_revision": 0},
        )

    def metadata(self, *, job_id: str = "imgjob_" + "a" * 32, client_request_id: str = "client-1", snapshot: dict | None = None) -> dict:
        snapshot = self.snapshot() if snapshot is None else snapshot
        return {
            "provider_id": self.contract.PROVIDER_ID,
            "image_producer_job_id": job_id,
            "client_request_id": client_request_id,
            "target_id": self.contract.TARGET_ID,
            "request_snapshot_sha256": self.contract.sha256(self.contract.canonical_bytes(snapshot)),
            "capability_manifest_sha256": self.contract.CAPABILITY_SHA256,
            "api_graph_sha256": self.contract.GRAPH_SHA256,
        }

    def output_descriptor(self, filename: str = "ComfyUI_00001_.png") -> dict:
        return {"filename": filename, "subfolder": "", "type": "temp"}

    def test_runtime_assets_are_exact_candidate_copies_and_static_health_is_not_inference(self) -> None:
        root = repository_root()
        runtime = root / "workflows" / self.contract.TARGET_ID
        candidates = root / "tests" / "backend" / "fixtures" / "krea-create-api-graph"
        self.assertEqual((runtime / "workflow-api.json").read_bytes(), (candidates / "krea2-turbo-t2i-create.api.candidate.json").read_bytes())
        self.assertEqual((runtime / "manifest.json").read_bytes(), (candidates / "krea2-turbo-t2i-create.manifest.candidate.json").read_bytes())
        self.assertEqual(hashlib.sha256((runtime / "workflow-api.json").read_bytes()).hexdigest(), self.contract.GRAPH_SHA256)
        self.assertEqual(hashlib.sha256((runtime / "manifest.json").read_bytes()).hexdigest(), self.contract.CAPABILITY_SHA256)
        health = self.adapter.static_health()
        self.assertFalse(health["inference_tested"])
        self.assertFalse(health["runtime_generation_proven"])
        self.assertEqual(health["policy"], "static_only")
        self.assertEqual(self.client.submit_calls, [])

    def test_compile_mutates_only_the_four_declared_pointers_and_is_deterministic(self) -> None:
        manifest, source = self.adapter.load_assets()
        original = copy.deepcopy(source)
        request = self.snapshot(width=768, height=768)
        first = self.adapter.compile_graph(request)
        second = self.adapter.compile_graph(request)
        self.assertEqual(first, second)
        self.assertEqual(source, original)
        self.assertEqual(first["35"]["inputs"]["text"], "artist prompt ✓")
        self.assertEqual(first["38"]["inputs"]["seed"], 7)
        self.assertEqual(first["37"]["inputs"]["width"], 768)
        self.assertEqual(first["37"]["inputs"]["height"], 768)
        self.assertEqual(set(first), {"167", "289", "291", "292", "35", "36", "37", "38", "39"})
        self.assertNotIn("680", first)
        self.assertEqual(manifest["policy"]["mutable_controls"], ["prompt", "seed", "width", "height"])
        changed = [path for path in self.adapter_module.graph_differences(source, first)]
        self.assertEqual(set(changed), {
            "/35/inputs/text", "/37/inputs/height", "/37/inputs/width", "/38/inputs/seed",
        })

    def test_compile_rejects_input_and_authority_mutations_before_submit(self) -> None:
        good = self.snapshot()
        for field, value in (("prompt", ""), ("seed", True), ("width", 15), ("height", 1025)):
            bad = copy.deepcopy(good)
            bad["artist_input"][field] = value
            with self.subTest(field=field):
                with self.assertRaises(self.adapter_module.Krea2AdapterError):
                    self.adapter.compile_graph(bad)
        for field in ("cfg", "denoise", "batch"):
            bad = copy.deepcopy(good)
            bad["effective_input"][field] = True
            with self.subTest(effective_field=field):
                with self.assertRaises(self.adapter_module.Krea2AdapterError):
                    self.adapter.compile_graph(bad)

        manifest, source = self.adapter.load_assets()
        cases: list[tuple[str, dict, dict]] = []
        changed_graph = copy.deepcopy(source)
        changed_graph["38"]["inputs"]["steps"] = 9
        cases.append(("fixed assertion", manifest, changed_graph))
        extra_node = copy.deepcopy(source)
        extra_node["680"] = {"class_type": "ClownsharKSampler_Beta", "inputs": {}}
        cases.append(("extra node", manifest, extra_node))
        missing_node = copy.deepcopy(source)
        del missing_node["39"]
        cases.append(("missing node", manifest, missing_node))
        changed_manifest = copy.deepcopy(manifest)
        changed_manifest["mutable_json_pointers"]["prompt"] = "/38/inputs/seed"
        cases.append(("mutable pointer", changed_manifest, source))
        changed_manifest = copy.deepcopy(manifest)
        changed_manifest["capability"] = "unexpected"
        cases.append(("manifest shape", changed_manifest, source))
        for name, candidate_manifest, candidate_graph in cases:
            with self.subTest(case=name):
                with self.assertRaises(self.adapter_module.Krea2AdapterError):
                    self.adapter.compile_graph(good, manifest=candidate_manifest, graph=candidate_graph)

    def test_fixed_assertion_validators_reject_boolean_numeric_substitutions(self) -> None:
        manifest, source = self.adapter.load_assets()
        numeric_assertions = {
            "/37/inputs/batch_size": ("37", "batch_size"),
            "/38/inputs/cfg": ("38", "cfg"),
            "/38/inputs/denoise": ("38", "denoise"),
            "/38/inputs/steps": ("38", "steps"),
        }
        for pointer, (node_id, field) in numeric_assertions.items():
            with self.subTest(pointer=pointer, validator="graph"):
                bad_graph = copy.deepcopy(source)
                bad_graph[node_id]["inputs"][field] = True
                with self.assertRaises(self.adapter_module.Krea2AdapterError):
                    self.adapter_module._validate_source_graph(bad_graph)
            with self.subTest(pointer=pointer, validator="manifest"):
                bad_manifest = copy.deepcopy(manifest)
                bad_manifest["fixed_assertions"][pointer] = True
                with self.assertRaises(self.adapter_module.Krea2AdapterError):
                    self.adapter_module._validate_manifest(bad_manifest)

    async def test_submit_sends_one_compiled_graph_and_complete_correlation_metadata(self) -> None:
        request = self.snapshot()
        job_id = "imgjob_" + "b" * 32
        outcome = await self.adapter.submit(
            image_producer_job_id=job_id,
            request_snapshot=request,
            client_request_id="attempt-1",
        )
        self.assertEqual(outcome.kind, "accepted")
        self.assertEqual(outcome.provider_prompt_id, "provider-0001")
        self.assertEqual(len(self.client.submit_calls), 1)
        call = self.client.submit_calls[0]
        self.assertEqual(call["client_id"], job_id)
        self.assertEqual(call["extra_data"]["studio"], self.metadata(job_id=job_id, client_request_id="attempt-1", snapshot=request))
        self.assertEqual(call["graph"]["35"]["inputs"]["text"], "artist prompt ✓")

    async def test_submit_fails_closed_on_transport_malformed_and_node_error_receipts(self) -> None:
        for receipt in [RuntimeError("lost"), None, {}, {"prompt_id": ""}, {"prompt_id": "provider-1", "node_errors": {"38": "bad"}}]:
            with self.subTest(receipt=receipt):
                self.client.submit_result = receipt
                outcome = await self.adapter.submit(
                    image_producer_job_id="imgjob_" + "c" * 32,
                    request_snapshot=self.snapshot(),
                    client_request_id="attempt-1",
                )
                self.assertIn(outcome.kind, {"transport_error", "malformed"})
                self.assertIsNone(outcome.provider_prompt_id)
        self.assertEqual(len(self.client.submit_calls), 5)

    async def test_recovery_requires_one_fully_matching_identity_and_never_submits(self) -> None:
        request = self.snapshot()
        expected = self.metadata(client_request_id="attempt-1", snapshot=request)
        self.client.queue_result = {"queue_pending": [_queue_item("provider-0002", expected)], "queue_running": []}
        recovered = await self.adapter.recover_submit(
            image_producer_job_id=expected["image_producer_job_id"],
            client_request_id=expected["client_request_id"],
            request_snapshot_sha256=expected["request_snapshot_sha256"],
        )
        self.assertEqual(recovered.kind, "accepted")
        self.assertEqual(recovered.provider_prompt_id, "provider-0002")
        self.assertEqual(self.client.recent_history_calls, [100])
        self.assertEqual(self.client.submit_calls, [])

        self.client.queue_result = {"queue_pending": [_queue_item("provider-0003", expected), _queue_item("provider-0004", expected)], "queue_running": []}
        ambiguous = await self.adapter.recover_submit(
            image_producer_job_id=expected["image_producer_job_id"],
            client_request_id=expected["client_request_id"],
            request_snapshot_sha256=expected["request_snapshot_sha256"],
        )
        self.assertEqual(ambiguous.kind, "unresolved")
        self.client.queue_result = {"queue_pending": [_queue_item("provider-0005", dict(expected, target_id="wrong-target"))], "queue_running": []}
        wrong = await self.adapter.recover_submit(
            image_producer_job_id=expected["image_producer_job_id"],
            client_request_id=expected["client_request_id"],
            request_snapshot_sha256=expected["request_snapshot_sha256"],
        )
        self.assertEqual(wrong.kind, "malformed")
        self.assertEqual(wrong.reason, "submission_unknown")
        self.assertEqual(self.client.submit_calls, [])

    async def test_poll_maps_owned_states_and_rejects_output_descriptor_ambiguity_without_view(self) -> None:
        metadata = self.metadata()
        prompt_id = "provider-0010"
        self.client.history_results[prompt_id] = {prompt_id: _history_entry(
            prompt_id,
            metadata,
            outputs={"167": {"images": [self.output_descriptor()]}},
        )}
        ready = await self.adapter.poll(prompt_id, expected_identity=metadata)
        self.assertEqual(ready.kind, "ready")
        self.assertEqual(ready.status, "ready")
        self.assertEqual(ready.output_identity, {
            "filename": "ComfyUI_00001_.png", "subfolder": "", "type": "temp",
            "mime_type": "image/png", "extension": ".png",
        })
        self.assertEqual(self.client.history_calls, [prompt_id])
        self.assertEqual(self.client.queue_calls, 0)

        for status, expected in (("error", "failed"), ("interrupted", "cancelled")):
            self.client.history_results[prompt_id] = {prompt_id: _history_entry(prompt_id, metadata, status=status, completed=True)}
            outcome = await self.adapter.poll(prompt_id, expected_identity=metadata)
            self.assertEqual(outcome.kind, expected)
        self.client.history_results[prompt_id] = {prompt_id: _history_entry(prompt_id, metadata, status="running", completed=False)}
        self.client.queue_result = {"queue_running": [_queue_item(prompt_id, metadata)], "queue_pending": []}
        running = await self.adapter.poll(prompt_id, expected_identity=metadata)
        self.assertEqual(running.kind, "running")
        self.client.history_results[prompt_id] = {prompt_id: _history_entry(prompt_id, metadata, status="pending", completed=False)}
        self.client.queue_result = {"queue_running": [], "queue_pending": [_queue_item(prompt_id, metadata)]}
        queued = await self.adapter.poll(prompt_id, expected_identity=metadata)
        self.assertEqual(queued.kind, "queued")
        self.client.history_results[prompt_id] = {}
        self.client.queue_result = {"queue_running": [], "queue_pending": []}
        missing = await self.adapter.poll(prompt_id, expected_identity=metadata)
        self.assertEqual(missing.kind, "missing")

        for outputs in (
            {"167": {"images": []}},
            {"167": {"images": [self.output_descriptor(), self.output_descriptor("other.png")]}},
            {"38": {"images": [self.output_descriptor()]}},
            {"167": {"images": [dict(self.output_descriptor(), filename="../escape.png")]}},
        ):
            self.client.history_results[prompt_id] = {prompt_id: _history_entry(prompt_id, metadata, outputs=outputs)}
            malformed = await self.adapter.poll(prompt_id, expected_identity=metadata)
            self.assertEqual(malformed.kind, "malformed")
        self.assertEqual(self.client.cancel_calls, [])

    async def test_poll_and_recovery_reject_conflicting_studio_authority(self) -> None:
        metadata = self.metadata()
        prompt_id = "provider-authority"
        wrong = dict(metadata, request_snapshot_sha256="0" * 64)
        self.client.history_results[prompt_id] = {
            prompt_id: _history_entry(
                prompt_id,
                wrong,
                outputs={"167": {"images": [self.output_descriptor()]}},
            )
        }
        outcome = await self.adapter.poll(prompt_id, expected_identity=metadata)
        self.assertEqual(outcome.kind, "malformed")
        self.assertEqual(outcome.reason, "result_authority_invalid")

        self.client.history_results[prompt_id] = {}
        self.client.queue_result = {
            "queue_running": [],
            "queue_pending": [_queue_item(prompt_id, wrong)],
        }
        queued = await self.adapter.poll(prompt_id, expected_identity=metadata)
        self.assertEqual(queued.kind, "malformed")
        self.assertEqual(queued.reason, "result_authority_invalid")

        self.client.queue_result = {
            "queue_running": [],
            "queue_pending": [
                _queue_item("provider-good", metadata),
                _queue_item("provider-conflict", wrong),
            ],
        }
        recovered = await self.adapter.recover_submit(
            metadata["client_request_id"],
            image_producer_job_id=metadata["image_producer_job_id"],
            request_snapshot_sha256=metadata["request_snapshot_sha256"],
        )
        self.assertEqual(recovered.kind, "malformed")
        self.assertIsNone(recovered.provider_prompt_id)

        # One source cannot authorize a provider ID while another source binds
        # that same ID to a different or missing Studio identity.
        same_prompt = "provider-same"
        self.client.queue_result = {
            "queue_running": [],
            "queue_pending": [_queue_item(same_prompt, metadata)],
        }
        self.client.recent_history_result = {
            same_prompt: _history_entry(same_prompt, wrong),
        }
        cross_source = await self.adapter.recover_submit(
            metadata["client_request_id"],
            image_producer_job_id=metadata["image_producer_job_id"],
            request_snapshot_sha256=metadata["request_snapshot_sha256"],
        )
        self.assertEqual(cross_source.kind, "malformed")
        self.assertIsNone(cross_source.provider_prompt_id)

        self.client.recent_history_result = {
            same_prompt: {
                "prompt": [0, same_prompt, {}, {"studio": {}}, []],
                "status": {"status_str": "queued", "completed": False},
                "outputs": {},
            }
        }
        missing_context = await self.adapter.recover_submit(
            metadata["client_request_id"],
            image_producer_job_id=metadata["image_producer_job_id"],
            request_snapshot_sha256=metadata["request_snapshot_sha256"],
        )
        self.assertEqual(missing_context.kind, "malformed")
        self.assertIsNone(missing_context.provider_prompt_id)

        self.client.recent_history_result = {
            "history-key-not-prompt-id": _history_entry(same_prompt, wrong),
        }
        mismatched_history_key = await self.adapter.recover_submit(
            metadata["client_request_id"],
            image_producer_job_id=metadata["image_producer_job_id"],
            request_snapshot_sha256=metadata["request_snapshot_sha256"],
        )
        self.assertEqual(mismatched_history_key.kind, "malformed")
        self.assertIsNone(mismatched_history_key.provider_prompt_id)
        self.assertEqual(self.client.submit_calls, [])

    async def test_cancel_is_exact_and_never_fetches_output_bytes(self) -> None:
        outcome = await self.adapter.cancel("provider-0020")
        self.assertEqual(outcome.kind, "accepted")
        self.assertEqual(self.client.cancel_calls, ["provider-0020"])
        self.client.cancel_result = {"unexpected": True}
        malformed = await self.adapter.cancel("provider-0021")
        self.assertEqual(malformed.kind, "malformed")
        with self.assertRaises(self.adapter_module.Krea2AdapterError):
            await self.adapter.cancel(" ")
        self.assertEqual(self.client.submit_calls, [])

    def test_loader_uses_only_production_assets_and_rejects_tamper_symlink_or_duplicate_json(self) -> None:
        root = repository_root() / "workflows"
        with tempfile.TemporaryDirectory() as directory:
            isolated = Path(directory) / self.contract.TARGET_ID
            isolated.mkdir(parents=True)
            (isolated / "manifest.json").write_bytes((root / self.contract.TARGET_ID / "manifest.json").read_bytes())
            (isolated / "workflow-api.json").write_bytes((root / self.contract.TARGET_ID / "workflow-api.json").read_bytes())
            adapter = self.adapter_module.Krea2CreateAdapter(self.client, asset_root=Path(directory))
            self.assertEqual(adapter.load_assets()[0]["id"], self.contract.TARGET_ID)
            (isolated / "manifest.json").write_bytes(b'{"duplicate":1,"duplicate":2}')
            with self.assertRaises(self.adapter_module.Krea2AdapterError):
                adapter.load_assets()
            (isolated / "manifest.json").write_bytes((root / self.contract.TARGET_ID / "manifest.json").read_bytes())
            (isolated / "workflow-api.json").write_bytes(b'{"a":1,"a":2}')
            with self.assertRaises(self.adapter_module.Krea2AdapterError):
                self.adapter_module.Krea2CreateAdapter(self.client, asset_root=Path(directory)).load_assets()


if __name__ == "__main__":
    unittest.main()


class Krea2InstalledLayoutTests(unittest.TestCase):
    """The adapter must find its pinned recipe where the INSTALLER puts it.

    The installer copies approved workflow directories to
    ``plugins/<id>/dashboard/workflows/<target>/``. The adapter only looked at
    ``parents[4] / "workflows"`` - the repository layout - which in the
    installed plugin resolves to ``%LOCALAPPDATA%/hermes/workflows`` and does
    not exist. Every live Generate click then failed with a generic
    "Image state is unavailable" while every test passed from the checkout.
    """

    def test_resolves_the_installed_dashboard_workflows_directory(self) -> None:
        package = _load_package()
        adapter_module = importlib.import_module(f"{package.__name__}.krea2_create_adapter")
        repo_target = Path(adapter_module.__file__).resolve().parents[4] / "workflows" / adapter_module.RUNTIME_TARGET_DIR
        with tempfile.TemporaryDirectory() as tmp:
            dashboard = Path(tmp) / "plugins" / "film-suite" / "dashboard"
            generation = dashboard / "generation"
            generation.mkdir(parents=True)
            fake_module_file = generation / "krea2_create_adapter.py"
            fake_module_file.write_text("", encoding="utf-8")
            installed_target = dashboard / "workflows" / adapter_module.RUNTIME_TARGET_DIR
            installed_target.mkdir(parents=True)
            for name in ("manifest.json", "workflow-api.json"):
                (installed_target / name).write_bytes((repo_target / name).read_bytes())

            root = adapter_module._default_asset_root(fake_module_file)
            self.assertEqual(root.resolve(), (dashboard / "workflows").resolve())
            # And the recipe really loads from there, hash-verified.
            adapter = adapter_module.Krea2CreateAdapter(object(), asset_root=root)
            self.assertIsNotNone(adapter)

    def test_still_prefers_the_repository_layout_in_a_checkout(self) -> None:
        package = _load_package()
        adapter_module = importlib.import_module(f"{package.__name__}.krea2_create_adapter")
        root = adapter_module._default_asset_root(Path(adapter_module.__file__))
        self.assertEqual(root.resolve(), (Path(adapter_module.__file__).resolve().parents[4] / "workflows").resolve())
