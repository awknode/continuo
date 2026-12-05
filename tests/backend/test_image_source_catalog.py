from __future__ import annotations

import asyncio
import copy
import hashlib
import importlib
import importlib.util
import json
import sys
import threading
import unittest
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root

_GENERATION_PACKAGE = "u5_image_catalog_test_generation"
_IMAGE_CORE_PACKAGE = "u5_image_catalog_test_core"


def _load_generation() -> ModuleType:
    directory = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _GENERATION_PACKAGE,
        directory / "__init__.py",
        submodule_search_locations=[str(directory)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("generation package unavailable")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_GENERATION_PACKAGE] = package
    spec.loader.exec_module(package)
    return package


def _load_image_core() -> ModuleType:
    directory = repository_root() / "backend" / "film-suite" / "dashboard" / "studio_core" / "image_core"
    spec = importlib.util.spec_from_file_location(
        _IMAGE_CORE_PACKAGE,
        directory / "__init__.py",
        submodule_search_locations=[str(directory)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("image core package unavailable")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_IMAGE_CORE_PACKAGE] = package
    spec.loader.exec_module(package)
    return package


def _id(prefix: str, digit: str) -> str:
    return prefix + digit * 32


def _imported(material_id: str) -> dict[str, object]:
    return {"material_id": material_id, "origin": "imported", "job_id": None}


def _generated(material_id: str, digit: str) -> dict[str, object]:
    return {
        "schema": "studio.image-artifact-ref/2",
        "material_id": material_id,
        "origin": "generated",
        "producer_job_id": _id("imgjob_", digit),
        "producer_job_schema": "studio.image-producer-job/1",
        "request_snapshot_sha256": digit * 64,
        "artifact_sha256": chr(ord(digit) + 1) * 64,
        "format": "png",
        "mime_type": "image/png",
        "byte_size": 1,
        "width": 1,
        "height": 1,
        "artifact_version": 1,
    }


def _state(
    context_digit: str,
    *,
    work_digit: str = "2",
    revision_digit: str = "3",
    saved_at: str = "2026-09-16T12:00:00Z",
    selected: str | None = None,
    alternative: dict[str, object] | None = None,
    availability: str = "available",
    intent: str = "quiet portrait",
    revision: int = 1,
) -> dict[str, object]:
    context_id = _id("imgctx_", context_digit)
    work_id = _id("imgwork_", work_digit)
    revision_id = _id("imgrev_", revision_digit)
    alternatives = [] if alternative is None else [copy.deepcopy(alternative)]
    content = {
        "intent": intent,
        "intent_sha256": hashlib.sha256(intent.encode("utf-8")).hexdigest(),
        "notes": "keep the subject natural",
        "references": [],
        "alternatives": alternatives,
    }
    draft = {
        "intent": "draft",
        "intent_sha256": hashlib.sha256(b"draft").hexdigest(),
        "notes": "draft",
        "references": [],
        "alternatives": [],
        "based_on_revision_id": revision_id,
        "draft_generation": 1,
    }
    material_ids = [] if selected is None else [selected]
    materials = []
    if selected is not None:
        materials.append(
            {
                "material_id": selected,
                "sha256": "f" * 64,
                "media_type": "image",
                "label": "source.png",
                "availability": availability,
            }
        )
    return {
        "schema": "studio.image-state/2",
        "context_id": context_id,
        "revision": revision,
        "updated_at": "2026-09-16T11:00:00Z",
        "receipt_key_fingerprint": "a" * 64,
        "receipt_key_enrollment_id": "imgkey_" + "b" * 32,
        "state": {
            "works": [
                {
                    "work_id": work_id,
                    "name": "Portrait " + context_digit,
                    "draft": draft,
                    "saved_revisions": [
                        {
                            "revision_id": revision_id,
                            "work_id": work_id,
                            "parent_revision_id": None,
                            "saved_at": saved_at,
                            "content": content,
                            "selected_artifact": selected,
                            "material_ids": material_ids,
                        }
                    ],
                }
            ],
            "materials": materials,
            "receipts": [],
            "receipt_floor_at": "2026-09-16T10:00:00Z",
        },
    }


class ImageCatalogContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_generation()
        _load_image_core()
        cls.catalog = importlib.import_module(f"{_IMAGE_CORE_PACKAGE}.image_catalog_contract")

    def test_empty_catalog_is_a_canonical_read_only_projection(self) -> None:
        result = self.catalog.build_catalog([])
        self.assertEqual(result, {"schema": "studio.image-source-catalog/1", "entries": []})
        self.assertEqual(self.catalog.canonical_bytes(result), b'{"entries":[],"schema":"studio.image-source-catalog/1"}')

    def test_projection_is_deterministic_and_derives_imported_and_generated_origin(self) -> None:
        imported_id = _id("imgmat_", "4")
        generated_id = _id("imgmat_", "5")
        imported = _state("b", selected=imported_id, alternative=_imported(imported_id), saved_at="2026-09-16T12:00:00Z")
        generated = _state("a", selected=generated_id, alternative=_generated(generated_id, "6"), saved_at="2026-09-16T12:00:00Z")

        result = self.catalog.build_catalog([imported, generated])
        entries = result["entries"]
        self.assertEqual([entry["context_id"] for entry in entries], [_id("imgctx_", "a"), _id("imgctx_", "b")])
        self.assertEqual([entry["origin"] for entry in entries], ["generated", "imported"])
        self.assertEqual(entries[0]["allowed_action"], "select")
        self.assertEqual(entries[0]["material"]["material_id"], generated_id)
        self.assertNotRegex(json.dumps(result), r"path|locator|grant|publication_path|owner|identity|token")
        self.assertEqual(result, self.catalog.build_catalog([copy.deepcopy(generated), copy.deepcopy(imported)]))

    def test_unavailable_closure_or_material_does_not_claim_selectability(self) -> None:
        material_id = _id("imgmat_", "7")
        unavailable = _state(
            "c",
            selected=material_id,
            alternative=_imported(material_id),
            availability="missing",
        )
        result = self.catalog.build_catalog([unavailable])
        entry = result["entries"][0]
        self.assertIsNone(entry["material"])
        self.assertEqual(entry["origin"], "imported")
        self.assertEqual(entry["allowed_action"], "unavailable")

        broken = copy.deepcopy(unavailable)
        broken["state"]["works"][0]["saved_revisions"][0]["material_ids"] = []
        with self.assertRaises(self.catalog.ImageCatalogError) as raised:
            self.catalog.build_catalog([broken])
        self.assertEqual(raised.exception.code, "image_catalog_state_unavailable")

    def test_missing_selected_provenance_is_not_defaulted(self) -> None:
        material_id = _id("imgmat_", "8")
        state = _state("d", selected=material_id, alternative=None)
        with self.assertRaises(self.catalog.ImageCatalogError) as raised:
            self.catalog.build_catalog([state])
        self.assertEqual(raised.exception.code, "image_catalog_state_unavailable")

    def test_intent_projection_is_unicode_safe_and_bounded_in_utf8_bytes(self) -> None:
        material_id = _id("imgmat_", "9")
        state = _state(
            "e",
            selected=material_id,
            alternative=_imported(material_id),
            intent="😀" * 100,
        )
        entry = self.catalog.build_catalog([state])["entries"][0]
        self.assertTrue(entry["intent_truncated"])
        self.assertLessEqual(len(entry["intent_summary"].encode("utf-8")), 240)
        self.assertEqual(entry["intent_summary"], "😀" * 60)

    def test_response_validator_rejects_inconsistent_selectable_material_shape(self) -> None:
        material_id = _id("imgmat_", "a")
        state = _state("f", selected=material_id, alternative=_imported(material_id))
        response = self.catalog.build_catalog([state])

        wrong_material = copy.deepcopy(response)
        wrong_material["entries"][0]["material"]["material_id"] = _id("imgmat_", "b")
        with self.assertRaises(self.catalog.ImageCatalogError):
            self.catalog.validate_catalog_response(wrong_material)

        wrong_sha = copy.deepcopy(response)
        wrong_sha["entries"][0]["material"]["sha256"] = 42
        with self.assertRaises(self.catalog.ImageCatalogError):
            self.catalog.validate_catalog_response(wrong_sha)

    def test_entry_and_response_caps_fail_without_truncation(self) -> None:
        states = []
        for context_index in range(9):
            context_digit = format(context_index + 1, "x")
            state = _state(context_digit, selected=None)
            work = state["state"]["works"][0]
            revisions = []
            for revision_index in range(256):
                revision_digit = f"{revision_index + 1:032x}"[-32:]
                revision = copy.deepcopy(work["saved_revisions"][0])
                revision["revision_id"] = "imgrev_" + revision_digit
                revision["saved_at"] = f"2026-09-{(revision_index % 28) + 1:02d}T12:00:00Z"
                revisions.append(revision)
            work["saved_revisions"] = revisions
            states.append(state)
        with self.assertRaises(self.catalog.ImageCatalogError) as raised:
            self.catalog.build_catalog(states)
        self.assertEqual(raised.exception.code, "image_catalog_limit_exceeded")

        oversized_states = []
        for context_index in range(8):
            state = _state(format(context_index + 1, "x"), selected=None, intent="x" * 16_000)
            state["state"]["works"][0]["name"] = "w" * 160
            revisions = []
            for index in range(256):
                revision = copy.deepcopy(
                    _state(format(context_index + 1, "x"), selected=None, intent="x" * 16_000)[
                        "state"
                    ]["works"][0]["saved_revisions"][0]
                )
                revision["revision_id"] = "imgrev_" + f"{index + 1:032x}"[-32:]
                revision["saved_at"] = "2026-09-16T12:00:00Z"
                revisions.append(revision)
            state["state"]["works"][0]["saved_revisions"] = revisions
            oversized_states.append(state)
        with self.assertRaises(self.catalog.ImageCatalogError) as raised:
            self.catalog.build_catalog(oversized_states)
        self.assertEqual(raised.exception.code, "image_catalog_response_too_large")


class _HandoffStore:
    def __init__(self, states: list[dict[str, object]]) -> None:
        self.states = states
        self.calls = 0

    def enumerate_contexts(self) -> list[dict[str, object]]:
        self.calls += 1
        return copy.deepcopy(self.states)


class ImageCatalogHandoffTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.composition = cls.api._image_film_composition_module

    def test_profile_handoff_is_read_only_bounded_and_does_not_expose_store(self) -> None:
        state = _state("1")
        store = _HandoffStore([state])
        root = object.__new__(self.composition.ImageFilmCompositionRoot)
        root._closed = False
        root._lock = threading.RLock()
        root._profile_anchor = SimpleNamespace(path="profile", identity=object())
        root._image_store = store
        snapshot = SimpleNamespace(path="profile", anchor=root._profile_anchor)

        with mock.patch.object(self.composition, "_stable_active_profile_snapshot", return_value=snapshot), mock.patch.object(
            self.composition, "_same_profile_anchor", return_value=True
        ):
            response = root.profile_image_source_catalog("imgcaller_" + "a" * 64)

        self.assertEqual(response["schema"], "studio.image-source-catalog/1")
        self.assertEqual(store.calls, 1)
        self.assertNotIn("image_store", response)
        response["entries"].clear()
        with mock.patch.object(self.composition, "_stable_active_profile_snapshot", return_value=snapshot), mock.patch.object(
            self.composition, "_same_profile_anchor", return_value=True
        ):
            reread = root.profile_image_source_catalog("imgcaller_" + "a" * 64)
        self.assertEqual(len(reread["entries"]), 1)

    def test_state_file_identity_change_maps_to_catalog_identity_error(self) -> None:
        class ChangedStore:
            def enumerate_contexts(self):
                raise self.composition.ImageStateError("state-file-identity-changed")

            composition = self.composition

        root = object.__new__(self.composition.ImageFilmCompositionRoot)
        root._closed = False
        root._lock = threading.RLock()
        root._profile_anchor = SimpleNamespace(path="profile", identity=object())
        root._image_store = ChangedStore()
        snapshot = SimpleNamespace(path="profile", anchor=root._profile_anchor)

        with mock.patch.object(self.composition, "_stable_active_profile_snapshot", return_value=snapshot), mock.patch.object(
            self.composition, "_same_profile_anchor", return_value=True
        ):
            with self.assertRaises(self.composition.ImageFilmCompositionError) as raised:
                root.profile_image_source_catalog("imgcaller_" + "a" * 64)
        self.assertEqual(raised.exception.code, "image_catalog_identity_changed")


class _CatalogRoot:
    def __init__(self, response: dict[str, object] | None = None, error: BaseException | None = None) -> None:
        self.response = response or {"schema": "studio.image-source-catalog/1", "entries": []}
        self.error = error
        self.scopes: list[str] = []

    def _require_open(self) -> None:
        return None

    def profile_image_source_catalog(self, scope_id: str) -> dict[str, object]:
        self.scopes.append(scope_id)
        if self.error is not None:
            raise self.error
        return copy.deepcopy(self.response)


class _CodedRuntimeError(RuntimeError):
    code = "image_catalog_response_too_large"


class ImageCatalogRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.root = _CatalogRoot()
        self.root_patch = mock.patch.object(self.api, "_IMAGE_FILM_ROOT", self.root)
        self.root_patch.start()
        self.addCleanup(self.root_patch.stop)
        self.scope_patch = mock.patch.object(
            self.api,
            "resolve_trusted_image_film_caller_scope",
            return_value=SimpleNamespace(scope_id="imgcaller_" + "a" * 64),
        )
        self.scope_patch.start()
        self.addCleanup(self.scope_patch.stop)
        self.app = FastAPI()
        self.app.include_router(self.api.router)

    def _post(self, payload: dict[str, object]) -> httpx.Response:
        async def post() -> httpx.Response:
            transport = httpx.ASGITransport(app=self.app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                return await client.post("/image/sources/catalog", json=payload)

        return asyncio.run(post())

    def test_valid_catalog_uses_trusted_scope_out_of_band(self) -> None:
        response = self._post({"schema": "studio.image-source-catalog-request/1", "kind": "image_source_catalog"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), self.root.response)
        self.assertEqual(self.root.scopes, ["imgcaller_" + "a" * 64])
        self.assertNotIn("caller_scope_id", response.text)

    def test_catalog_request_is_closed_and_rejects_spoofed_authority(self) -> None:
        response = self._post(
            {
                "schema": "studio.image-source-catalog-request/1",
                "kind": "image_source_catalog",
                "caller_scope_id": "imgcaller_" + "b" * 64,
                "path": "C:/private",
            }
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "invalid_image_catalog_request")
        self.assertEqual(self.root.scopes, [])

    def test_uninitialized_catalog_read_does_not_bootstrap(self) -> None:
        with mock.patch.object(self.api, "_IMAGE_FILM_ROOT", None):
            response = self._post({"schema": "studio.image-source-catalog-request/1", "kind": "image_source_catalog"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["error"]["code"], "image_catalog_unavailable")

    def test_closed_catalog_root_is_unavailable_without_reconstruction(self) -> None:
        with mock.patch.object(
            self.api,
            "_initialized_image_film_root",
            side_effect=self.api._ImageFilmCompositionError("root_closed"),
        ):
            response = self._post({"schema": "studio.image-source-catalog-request/1", "kind": "image_source_catalog"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["error"]["code"], "image_catalog_unavailable")
        self.assertEqual(self.root.scopes, [])

    def test_process_control_is_not_converted_to_catalog_json(self) -> None:
        for control in (KeyboardInterrupt, SystemExit, GeneratorExit):
            with self.subTest(control=control.__name__):
                self.root.error = control()
                with self.assertRaises(control):
                    self._post({"schema": "studio.image-source-catalog-request/1", "kind": "image_source_catalog"})

    def test_arbitrary_exception_code_is_not_trusted_as_a_catalog_error(self) -> None:
        self.root.error = _CodedRuntimeError()
        response = self._post({"schema": "studio.image-source-catalog-request/1", "kind": "image_source_catalog"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["error"]["code"], "image_catalog_state_unavailable")


if __name__ == "__main__":
    unittest.main()
