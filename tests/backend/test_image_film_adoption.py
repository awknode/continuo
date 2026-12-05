from __future__ import annotations

import copy
import hashlib
import hmac
import importlib.util
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace

from tests.backend.test_film_binding_store import _Boundary
from tests.backend.helpers import repository_root


_PROJECT_ID = "prj_" + "9" * 32
_CONTEXT_ID = "imgctx_" + "a" * 32
_WORK_ID = "imgwork_" + "b" * 32
_REVISION_ID = "imgrev_" + "e" * 32
_MATERIAL_ID = "imgmat_" + "d" * 32


def _film_authority():
    key = b"test-film-key"

    class Authority:
        receipt_key_enrollment_id = "imgkey_" + "1" * 32
        receipt_key_fingerprint = "2" * 64

        @staticmethod
        def sign_owner_claim(raw):
            if type(raw) is not bytes:
                raise TypeError("claim bytes required")
            return "imgown_" + hmac.new(key, raw, hashlib.sha256).hexdigest()

        @staticmethod
        def verify_owner_claim(raw, token):
            return token == "imgown_" + hmac.new(key, raw, hashlib.sha256).hexdigest()

    return Authority()


class FilmAdoptionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        root = repository_root()
        package_path = root / "backend" / "film-suite" / "dashboard" / "studio_core" / "image_core"
        package_name = "image_film_adoption_test_core"
        spec = importlib.util.spec_from_file_location(
            package_name,
            package_path / "__init__.py",
            submodule_search_locations=[str(package_path)],
        )
        assert spec and spec.loader
        package = importlib.util.module_from_spec(spec)
        sys.modules[package_name] = package
        spec.loader.exec_module(package)
        cls.module = __import__(f"{package_name}.film_adoption", fromlist=["FilmAdoptionService"])
        cls.store_module = __import__(f"{package_name}.film_binding_store", fromlist=["FilmBindingStore"])
        cls.contract = __import__(f"{package_name}.film_binding_contract", fromlist=["validate_image_binding_inspect_response"])
        cls.core = package

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.project = Path(self.tempdir.name) / "project"
        self.project.mkdir()
        (self.project / "project.json").write_text(
            json.dumps({"schema": "studio.project/1", "project_id": _PROJECT_ID, "revision": 1, "name": "Test", "approved_roots": []}),
            encoding="utf-8",
        )
        self.boundary = _Boundary()
        key = b"k" * 32
        self.authority = self.core.HmacImageOwnerAuthority(key, "imgkey_" + "1" * 32, hashlib.sha256(key).hexdigest())
        self.current_time = ["2026-09-12T12:00:00Z"]
        self.film = self.store_module.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        self.source = self._real_source_store()
        self.service = self.module.FilmAdoptionService(
            self.source,
            self.film,
            clock=lambda: self.current_time[0],
        )

    def _source_store(self, loader, *, verify=True, claim=None):
        """Build an accepted initialized ImageStateStore, never a shape-only adapter."""
        return self._real_source_store(loader(_CONTEXT_ID))

    def _real_source_store(self, state=None):
        image_root = Path(tempfile.mkdtemp(dir=self.tempdir.name)) / "image-contexts"
        image_root.mkdir()
        image = self.core.ImageStateStore(
            image_root,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        image.publish_initial(state or source_state(), "imgop_" + "7" * 32)
        image._test_state_path = image_root / _CONTEXT_ID / "state" / (
            "r00000000000000000001-imgop_" + "7" * 32 + ".json"
        )
        return image

    @staticmethod
    def _write_source_state(store, state) -> None:
        store._test_state_path.write_bytes(
            json.dumps(state, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")
        )

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def _commit_one(self, session: str = "session-repair"):
        preview = self.service.preview(preview_request(), session)
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, session)
        execute_request = self.service.execute_request(prepare_request, prepared)
        receipt = self.service.execute(execute_request, session)
        self.assertEqual(receipt.get("status"), "committed", receipt)
        return receipt, prepared, execute_request

    def _mutate_persisted_state(self, mutate) -> Path:
        path = next((self.project / "state" / "image-bindings").glob("r*.json"))
        state = json.loads(path.read_text(encoding="utf-8"))
        mutate(state)
        path.write_bytes(self.film._canonical_bytes(state))
        return path

    def test_execute_publishes_one_binding_and_retry_replays_the_durable_receipt(self) -> None:
        preview = self.service.preview(preview_request(), "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        execute_request = self.service.execute_request(prepare_request, prepared)

        receipt = self.service.execute(execute_request, "session-A")
        self.assertEqual(receipt["kind"], "image_operation_receipt")
        self.assertEqual(receipt["status"], "committed")
        self.assertEqual(self.film.current_revision(), 1)
        self.assertEqual(len(self.film._issued_targets), 0)
        committed = self.film.load()
        self.assertEqual(len(committed["state"]["bindings"]), 1)
        self.assertEqual(len(committed["state"]["bindings"][0]["adoptions"]), 1)
        self.assertEqual(len(committed["state"]["receipts"]), 1)
        self.assertEqual(self.service.execute(copy.deepcopy(execute_request), "session-A"), receipt)
        self.assertEqual(self.film.current_revision(), 1)

    def test_execute_rejects_wrong_target_cas_token_and_session_without_store_writes(self) -> None:
        preview = self.service.preview(preview_request(), "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        execute_request = self.service.execute_request(prepare_request, prepared)
        mutations = []

        wrong_target = copy.deepcopy(execute_request)
        wrong_target["target_scope"]["binding_id"] = "imgbind_" + "c" * 32
        wrong_target["operation_intent"]["target_scope"] = copy.deepcopy(wrong_target["target_scope"])
        mutations.append((wrong_target, "session-A", "image_operation_conflict"))

        wrong_cas = copy.deepcopy(execute_request)
        wrong_cas["expected_revision"] = 1
        wrong_cas["operation_intent"]["expected_revision"] = 1
        mutations.append((wrong_cas, "session-A", "image_operation_conflict"))

        wrong_token = copy.deepcopy(execute_request)
        wrong_token["payload"]["preview_token"] = "A" * 43
        mutations.append((wrong_token, "session-A", "image_operation_conflict"))
        mutations.append((copy.deepcopy(execute_request), "session-B", "image_wrong_session"))

        for request, session, reason in mutations:
            with self.subTest(session=session, reason=reason):
                result = self.service.execute(request, session)
                self.assertEqual(result["reason_code"], reason)
                self.assertEqual(self.film.current_revision(), 0)
                self.assertIsNone(self.film.load())

    def test_execute_rejects_a_valid_looking_durable_receipt_with_a_forged_operation_id(self) -> None:
        preview = self.service.preview(preview_request(), "session-A")
        token = preview["preview_token"]
        frozen = self.service._previews[token]
        forged_operation_id = "imgop_" + "9" * 32
        candidate, _durable = self.service._candidate(
            frozen,
            forged_operation_id,
            frozen.issued_at,
            self.current_time[0],
        )
        self.film.publish_initial(candidate, forged_operation_id, target=frozen.target)

        prepare_request = self.service.prepare_request(preview)
        forged_execute_request = self.service.execute_request(
            prepare_request,
            {"operation_id": forged_operation_id, "issued_at": frozen.issued_at},
        )
        before_revision = self.film.current_revision()

        result = self.service.execute(forged_execute_request, "session-A")

        self.assertEqual(result["reason_code"], "image_state_unavailable")
        self.assertEqual(self.film.current_revision(), before_revision)

    def test_foreign_store_exception_code_is_not_treated_as_a_store_domain_error(self) -> None:
        preview = self.service.preview(preview_request(), "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        execute_request = self.service.execute_request(prepare_request, prepared)
        original = self.film.publish_initial

        def foreign_failure(*_args, **_kwargs):
            error = RuntimeError("foreign failure")
            error.code = "revision-conflict"
            raise error

        self.film.publish_initial = foreign_failure
        try:
            result = self.service.execute(execute_request, "session-A")
        finally:
            self.film.publish_initial = original

        self.assertEqual(result["reason_code"], "image_state_unavailable")
        self.assertIsNone(self.film.load())

    def test_malformed_owner_signature_fails_closed_before_an_operation_is_admitted(self) -> None:
        class BrokenAuthority:
            receipt_key_enrollment_id = "imgkey_" + "1" * 32
            receipt_key_fingerprint = hashlib.sha256(b"k" * 32).hexdigest()

            @staticmethod
            def sign_owner_claim(_raw: bytes) -> str:
                raise RuntimeError("authority unavailable")

            @staticmethod
            def verify_owner_claim(_raw: bytes, _token: str) -> bool:
                return False

        film = SimpleNamespace(
            project_id=_PROJECT_ID,
            authority=BrokenAuthority(),
            receipt_key_enrollment_id="imgkey_" + "1" * 32,
            receipt_key_fingerprint=hashlib.sha256(b"k" * 32).hexdigest(),
            current_revision=lambda: 0,
            load=lambda: None,
            mint_binding_target=lambda: SimpleNamespace(
                binding_id="imgbind_" + "8" * 32,
                film_reference_id="filmref_" + "8" * 32,
            ),
        )

        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(
                self._real_source_store(),
                film,
                clock=lambda: self.current_time[0],
            )

    def test_operation_signature_normalizes_signer_errors_and_malformed_outputs(self) -> None:
        projection = {
            "schema": "studio.image-operation/2",
            "branch_version": "new_reference/1",
            "operation_kind": "film_image_adopt_new_reference",
            "owner_scope": "film_owner:" + _PROJECT_ID,
            "expected_revision": 0,
            "target_scope": {
                "scope_kind": "film_binding",
                "project_id": _PROJECT_ID,
                "binding_id": "imgbind_" + "8" * 32,
                "film_reference_id": "filmref_" + "8" * 32,
            },
            "operation_intent": {},
            "payload_sha256": "1" * 64,
            "issued_at": "2026-09-12T12:00:00Z",
        }
        original_sign = self.core.HmacImageOwnerAuthority.sign_owner_claim
        try:
            for replacement in (
                lambda *_args: (_ for _ in ()).throw(RuntimeError("authority unavailable")),
                lambda *_args: "not-an-owner-signature",
            ):
                self.core.HmacImageOwnerAuthority.sign_owner_claim = replacement
                with self.assertRaises(self.module.ImageAdoptionError):
                    self.service._operation_signature(projection)
        finally:
            self.core.HmacImageOwnerAuthority.sign_owner_claim = original_sign

    def test_all_ephemeral_lifecycle_operations_share_one_authority_lock(self) -> None:
        self.assertIs(self.service._lock, self.service._adoption_lock)

    def test_existing_empty_positive_cas_is_not_treated_as_absent(self) -> None:
        self.film.publish_initial(film_empty_state(), "imgop_" + "9" * 32)
        request = preview_request()
        request["expected_revision"] = 1
        preview = self.service.preview(request, "session-A")
        self.assertEqual(preview["expected_revision"], 1)
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        receipt = self.service.execute(self.service.execute_request(prepare_request, prepared), "session-A")
        self.assertEqual(receipt["committed_revision"], 2)
        self.assertEqual(self.film.current_revision(), 2)

    def test_first_new_reference_mutation_projects_a_valid_v1_store_to_v2(self) -> None:
        legacy = film_empty_state()
        legacy["schema"] = "studio.image-bindings/1"
        root = self.project / "state" / "image-bindings"
        root.mkdir(parents=True)
        (root / ("r00000000000000000001-append-imgop_" + "a" * 32 + ".json")).write_bytes(self.film._canonical_bytes(legacy))
        request = preview_request()
        request["expected_revision"] = 1
        preview = self.service.preview(request, "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        receipt = self.service.execute(self.service.execute_request(prepare_request, prepared), "session-A")
        self.assertEqual(receipt["committed_revision"], 2)
        self.assertEqual(self.film.load()["schema"], "studio.image-bindings/2")

    def test_real_image_state_store_is_read_without_image_revision_write(self) -> None:
        image_root = self.project / "image-contexts"
        image_root.mkdir()
        image = self.core.ImageStateStore(
            image_root,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        source = source_state()
        image.publish_initial(source, "imgop_" + "8" * 32)
        before = sorted(item.name for item in (image_root / _CONTEXT_ID / "state").iterdir())
        service = self.module.FilmAdoptionService(image, self.film, clock=lambda: self.current_time[0])
        preview = service.preview(preview_request(), "session-A")
        self.assertEqual(preview["kind"], "film_image_preview_new_reference_ready")
        self.assertEqual(sorted(item.name for item in (image_root / _CONTEXT_ID / "state").iterdir()), before)

    def test_preview_and_prepare_are_byte_identical_for_both_accepted_stores(self) -> None:
        image_root = self.project / "image-contexts"
        image_root.mkdir()
        image = self.core.ImageStateStore(
            image_root,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        image.publish_initial(source_state(), "imgop_" + "7" * 32)
        service = self.module.FilmAdoptionService(image, self.film, clock=lambda: self.current_time[0])

        before_image = _tree_digest(image_root)
        before_film = _tree_digest(self.project / "state")
        preview = service.preview(preview_request(), "session-A")
        prepare_request = service.prepare_request(preview)
        service.prepare(prepare_request, "session-A")

        self.assertEqual(_tree_digest(image_root), before_image)
        self.assertEqual(_tree_digest(self.project / "state"), before_film)

    def test_preview_preserves_imported_and_generated_artifact_refs_in_the_frozen_snapshot(self) -> None:
        for origin in ("imported", "generated"):
            with self.subTest(origin=origin):
                source = source_state()
                revision = source["state"]["works"][0]["saved_revisions"][0]
                if origin == "imported":
                    artifact = {"material_id": _MATERIAL_ID, "origin": "imported", "job_id": None}
                else:
                    artifact = {
                        "schema": "studio.image-artifact-ref/2",
                        "material_id": _MATERIAL_ID,
                        "origin": "generated",
                        "producer_job_id": "imgjob_" + "6" * 32,
                        "producer_job_schema": "studio.image-producer-job/1",
                        "request_snapshot_sha256": "1" * 64,
                        "artifact_sha256": "2" * 64,
                        "format": "png",
                        "mime_type": "image/png",
                        "byte_size": 79,
                        "width": 16,
                        "height": 16,
                        "artifact_version": 1,
                    }
                    source["state"]["materials"][0]["sha256"] = "2" * 64
                revision["content"]["alternatives"] = [artifact]
                revision["selected_artifact"] = _MATERIAL_ID
                revision["material_ids"] = [_MATERIAL_ID]
                service = self.module.FilmAdoptionService(
                    self._source_store(lambda _context_id, value=source: copy.deepcopy(value)),
                    self.film,
                    clock=lambda: self.current_time[0],
                )

                preview = service.preview(preview_request(), f"session-{origin}")

                self.assertEqual(preview["snapshot"]["revision"]["content"]["alternatives"], [artifact])

    def test_lifecycle_messages_validate_against_the_authoritative_new_reference_schema(self) -> None:
        import jsonschema

        schema = json.loads((repository_root() / "tests" / "fixtures" / "image-contract" / "image-operations-new-reference.schema.json").read_text(encoding="utf-8"))
        validator = jsonschema.Draft202012Validator(schema)
        preview = self.service.preview(preview_request(), "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        status_pending = self.service.status(self.service.status_request(prepared), "session-A")
        execute_request = self.service.execute_request(prepare_request, prepared)
        receipt = self.service.execute(execute_request, "session-A")
        status_committed = self.service.status(self.service.status_request(prepared), "session-A")
        for message in (preview, prepare_request, prepared, status_pending, execute_request, receipt, status_committed):
            errors = list(validator.iter_errors(message))
            self.assertEqual(errors, [], errors)

    def test_source_drift_and_material_availability_are_distinct_and_never_write_on_drift(self) -> None:
        source = [source_state()]
        source_store = self._source_store(lambda _context_id: copy.deepcopy(source[0]))
        service = self.module.FilmAdoptionService(
            source_store,
            self.film,
            clock=lambda: self.current_time[0],
        )
        preview = service.preview(preview_request(), "session-A")
        prepare_request = service.prepare_request(preview)
        prepared = service.prepare(prepare_request, "session-A")
        execute_request = service.execute_request(prepare_request, prepared)
        source[0]["state"]["materials"][0]["availability"] = "missing"
        self._write_source_state(source_store, source[0])
        failed = service.execute(execute_request, "session-A")
        self.assertEqual(failed["reason_code"], "image_source_unavailable")
        self.assertIsNone(self.film.load())

        source[0] = source_state()
        source_store2 = self._source_store(lambda _context_id: copy.deepcopy(source[0]))
        service2 = self.module.FilmAdoptionService(
            source_store2,
            self.film,
            clock=lambda: self.current_time[0],
        )
        preview2 = service2.preview(preview_request(), "session-B")
        prepare_request2 = service2.prepare_request(preview2)
        prepared2 = service2.prepare(prepare_request2, "session-B")
        execute_request2 = service2.execute_request(prepare_request2, prepared2)
        receipt = service2.execute(execute_request2, "session-B")
        self.assertEqual(receipt["status"], "committed")
        source[0]["state"]["materials"][0]["availability"] = "missing"
        self._write_source_state(source_store2, source[0])
        inspection = service2.inspect(receipt["result"]["binding_id"], receipt["target_scope"]["film_reference_id"])
        self.assertEqual(inspection["availability"], "missing")
        self.assertFalse(inspection["use_allowed"])
        source[0]["state"]["materials"] = []
        self._write_source_state(source_store2, source[0])
        disappeared = service2.inspect(receipt["result"]["binding_id"], receipt["target_scope"]["film_reference_id"])
        self.assertEqual(disappeared["availability"], "missing")
        self.assertFalse(disappeared["use_allowed"])

    def test_restart_replays_only_exact_durable_evidence_and_never_appends_again(self) -> None:
        preview = self.service.preview(preview_request(), "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        execute_request = self.service.execute_request(prepare_request, prepared)
        receipt = self.service.execute(execute_request, "session-A")
        restarted = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: source_state()),
            self.film,
            clock=lambda: self.current_time[0],
        )

        replay = restarted.execute(copy.deepcopy(execute_request), "session-A")
        forged = copy.deepcopy(execute_request)
        forged["payload"]["preview_token"] = "A" * 43
        rejected = restarted.execute(forged, "session-A")
        status_original = restarted.status(restarted.status_request(prepared), "session-A")
        status_foreign = restarted.status(restarted.status_request(prepared), "session-B")
        status_anonymous = restarted.status(restarted.status_request(prepared))
        cancelled = restarted.cancel(restarted.cancel_request(preview), "session-A")

        self.assertEqual(replay, receipt)
        self.assertEqual(rejected["reason_code"], "image_operation_conflict")
        self.assertEqual(status_original["status"], "unknown")
        self.assertIsNone(status_original["receipt"])
        self.assertEqual(status_foreign["status"], "unknown")
        self.assertIsNone(status_foreign["receipt"])
        self.assertEqual(status_anonymous["status"], "unknown")
        self.assertIsNone(status_anonymous["receipt"])
        self.assertNotIn("receipt", cancelled)
        self.assertEqual(cancelled["reason_code"], "image_preview_expired")
        self.assertEqual(self.film.current_revision(), 1)

    def test_logical_issued_time_uses_durable_film_receipt_highwater_after_clock_rollback_and_restart(self) -> None:
        preview = self.service.preview(preview_request(), "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        receipt = self.service.execute(self.service.execute_request(prepare_request, prepared), "session-A")
        self.assertEqual(receipt["issued_at"], "2026-09-12T12:00:00Z")

        self.current_time[0] = "2026-09-12T11:59:00Z"
        restarted = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: source_state()),
            self.film,
            clock=lambda: self.current_time[0],
        )
        request = preview_request()
        request["expected_revision"] = 1
        logical_preview = restarted.preview(request, "session-B")

        self.assertEqual(logical_preview["operation_intent"].get("issued_at"), None)
        operation_request = restarted.prepare_request(logical_preview)
        logical_prepared = restarted.prepare(operation_request, "session-B")
        self.assertEqual(logical_prepared["issued_at"], "2026-09-12T12:00:00Z")
        second_receipt = restarted.execute(
            restarted.execute_request(operation_request, logical_prepared), "session-B"
        )
        self.assertEqual(second_receipt["issued_at"], "2026-09-12T12:00:00Z")
        self.assertEqual(self.film.load()["updated_at"], "2026-09-12T12:00:00Z")
        self.assertEqual(self.film.current_revision(), 2)

    def test_same_process_status_requires_the_completed_session_but_returns_receipt_to_it(self) -> None:
        preview = self.service.preview(preview_request(), "session-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-A")
        execute_request = self.service.execute_request(prepare_request, prepared)
        self.service.execute(execute_request, "session-A")

        correct = self.service.status(self.service.status_request(prepared), "session-A")
        foreign = self.service.status(self.service.status_request(prepared), "session-B")

        self.assertEqual(correct["status"], "committed")
        self.assertIsNotNone(correct["receipt"])
        self.assertEqual(foreign["reason_code"], "image_wrong_session")
        self.assertNotIn("receipt", foreign)

    def test_expired_status_is_observational_for_ephemeral_records_and_target_heaps(self) -> None:
        preview = self.service.preview(preview_request(), "session-expired-status")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-expired-status")
        operation_id = prepared["operation_id"]
        operation_record = self.service._operations[operation_id]
        operations = self.service._operations
        previews = self.service._previews
        completed_sessions = self.service._completed_sessions
        issued_targets = self.film._issued_targets
        target_expiry_heap = self.film._target_expiry_heap
        state_identity = self.film._state_identity
        service_state_identity = self.service._film_state_identity
        before_operations = copy.deepcopy(operations)
        before_previews = copy.deepcopy(previews)
        before_completed_sessions = copy.deepcopy(completed_sessions)
        before_issued_targets = copy.deepcopy(issued_targets)
        before_target_expiry_heap = copy.deepcopy(target_expiry_heap)
        before_target_sequence = self.film._target_sequence
        before_project = _tree_digest(self.project)
        before_source = _tree_digest(self.source.image_contexts_root)
        before_revision = self.film.current_revision()
        self.current_time[0] = "2026-09-13T12:00:01Z"

        result = self.service.status(self.service.status_request(prepared), "session-expired-status")

        self.assertEqual(result["status"], "expired")
        self.assertEqual(result["reason_code"], "image_operation_expired")
        self.assertEqual(self.service._operations, before_operations)
        self.assertEqual(self.service._previews, before_previews)
        self.assertEqual(self.service._completed_sessions, before_completed_sessions)
        self.assertEqual(self.film._issued_targets, before_issued_targets)
        self.assertEqual(self.film._target_expiry_heap, before_target_expiry_heap)
        self.assertEqual(self.film._target_sequence, before_target_sequence)
        self.assertIs(self.service._operations, operations)
        self.assertIs(self.service._operations[operation_id], operation_record)
        self.assertIs(self.service._previews, previews)
        self.assertIs(self.service._completed_sessions, completed_sessions)
        self.assertIs(self.film._issued_targets, issued_targets)
        self.assertIs(self.film._target_expiry_heap, target_expiry_heap)
        self.assertIs(self.film._state_identity, state_identity)
        self.assertIs(self.service._film_state_identity, service_state_identity)
        self.assertEqual(_tree_digest(self.project), before_project)
        self.assertEqual(_tree_digest(self.source.image_contexts_root), before_source)
        self.assertEqual(self.film.current_revision(), before_revision)

    def test_equal_second_prepares_distinct_operations_without_time_decrease(self) -> None:
        first_preview = self.service.preview(preview_request(), "session-equal-A")
        second_preview = self.service.preview(preview_request(), "session-equal-B")
        first_prepare_request = self.service.prepare_request(first_preview)
        second_prepare_request = self.service.prepare_request(second_preview)
        first = self.service.prepare(first_prepare_request, "session-equal-A")
        second = self.service.prepare(second_prepare_request, "session-equal-B")

        self.assertEqual(first["issued_at"], second["issued_at"])
        self.assertNotEqual(first["operation_id"], second["operation_id"])
        self.assertEqual(first["expires_at"], second["expires_at"])

    def test_forward_clock_advances_logical_time_beyond_durable_expiry(self) -> None:
        preview = self.service.preview(preview_request(), "session-forward-A")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-forward-A")
        self.service.execute(self.service.execute_request(prepare_request, prepared), "session-forward-A")

        self.current_time[0] = "2026-09-14T00:00:00Z"
        request = preview_request()
        request["expected_revision"] = 1
        preview2 = self.service.preview(request, "session-forward-B")
        prepared2_request = self.service.prepare_request(preview2)
        prepared2 = self.service.prepare(prepared2_request, "session-forward-B")
        receipt2 = self.service.execute(self.service.execute_request(prepared2_request, prepared2), "session-forward-B")

        self.assertEqual(prepared2["issued_at"], "2026-09-14T00:00:00Z")
        self.assertEqual(receipt2["issued_at"], "2026-09-14T00:00:00Z")
        self.assertEqual(self.film.load()["updated_at"], "2026-09-14T00:00:00Z")

    def test_malformed_durable_film_time_fails_closed_without_allocating_a_target(self) -> None:
        self.film.publish_initial(film_empty_state(), "imgop_" + "6" * 32)
        path = next((self.project / "state" / "image-bindings").glob("r*.json"))
        corrupted = json.loads(path.read_text(encoding="utf-8"))
        corrupted["updated_at"] = "not-a-timestamp"
        path.write_bytes(self.film._canonical_bytes(corrupted))
        service = self.module.FilmAdoptionService(
            self._real_source_store(),
            self.film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        request = preview_request()
        request["expected_revision"] = 1
        result = service.preview(request, "session-malformed-time")

        self.assertEqual(result["reason_code"], "image_state_unavailable")
        self.assertEqual(len(self.film._issued_targets), 0)

    def test_two_services_at_one_second_commit_at_most_one_cas_winner(self) -> None:
        first = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: source_state()),
            self.film,
            clock=lambda: self.current_time[0],
        )
        second = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: source_state()),
            self.film,
            clock=lambda: self.current_time[0],
        )
        barrier = threading.Barrier(2)

        def run(service, session):
            preview = service.preview(preview_request(), session)
            prepare_request = service.prepare_request(preview)
            prepared = service.prepare(prepare_request, session)
            barrier.wait(timeout=5)
            return service.execute(service.execute_request(prepare_request, prepared), session)

        results = [None, None]
        errors = []

        def worker(index, service, session):
            try:
                results[index] = run(service, session)
            except Exception as exc:  # pragma: no cover - makes thread failures visible
                errors.append(exc)

        threads = [
            threading.Thread(target=worker, args=(0, first, "session-concurrent-A")),
            threading.Thread(target=worker, args=(1, second, "session-concurrent-B")),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)

        self.assertEqual(errors, [])
        self.assertTrue(all(result is not None for result in results))
        self.assertEqual(sum(result.get("status") == "committed" for result in results), 1)
        self.assertEqual(sum(result.get("reason_code") == "image_conflict" for result in results), 1)
        self.assertEqual(self.film.current_revision(), 1)
        self.assertEqual(len(self.film.load()["state"]["bindings"]), 1)

    def test_source_owner_verifier_exception_is_a_stable_no_write_denial(self) -> None:
        source = self._real_source_store()
        original_verify = self.core.ImageStateStore.verify_current_owner
        self.core.ImageStateStore.verify_current_owner = staticmethod(
            lambda *_args: (_ for _ in ()).throw(RuntimeError("owner verifier unavailable"))
        )
        try:
            result = self.module.FilmAdoptionService(source, self.film, clock=lambda: self.current_time[0]).preview(
                preview_request(), "session-owner-exception"
            )
        finally:
            self.core.ImageStateStore.verify_current_owner = original_verify

        self.assertEqual(result["reason_code"], "image_authorization_denied")
        self.assertIsNone(self.film.load())

    def test_fake_film_authority_on_real_store_is_rejected_at_construction(self) -> None:
        class FakeAuthority:
            receipt_key_enrollment_id = self.authority.receipt_key_enrollment_id
            receipt_key_fingerprint = self.authority.receipt_key_fingerprint

            @staticmethod
            def sign_owner_claim(raw):
                return "imgown_" + hmac.new(b"x" * 32, raw, hashlib.sha256).hexdigest()

            @staticmethod
            def verify_owner_claim(raw, token):
                return token == FakeAuthority.sign_owner_claim(raw)

        project = self.project.parent / "fake-authority-project"
        project.mkdir()
        (project / "project.json").write_text(
            json.dumps({"schema": "studio.project/1", "project_id": _PROJECT_ID, "revision": 1, "name": "Fake", "approved_roots": []}),
            encoding="utf-8",
        )
        film = self.store_module.FilmBindingStore(
            project,
            boundary=self.boundary,
            authority=FakeAuthority(),
            clock=lambda: self.current_time[0],
        )
        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(self._real_source_store(), film, clock=lambda: self.current_time[0])

    def test_uninitialized_exact_hmac_authority_is_rejected(self) -> None:
        uninitialized = self.core.HmacImageOwnerAuthority.__new__(self.core.HmacImageOwnerAuthority)
        self.film.authority = uninitialized
        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(self._real_source_store(), self.film, clock=lambda: self.current_time[0])

    def test_valid_hmac_authority_and_real_stores_are_accepted(self) -> None:
        service = self.module.FilmAdoptionService(self._real_source_store(), self.film, clock=lambda: self.current_time[0])
        result = service.preview(preview_request(), "session-real-authority")
        self.assertEqual(result["kind"], "film_image_preview_new_reference_ready")

    def test_normal_commit_does_not_promote_receipt_expiry_into_logical_time(self) -> None:
        service = self.module.FilmAdoptionService(self._real_source_store(), self.film, clock=lambda: self.current_time[0])
        preview = service.preview(preview_request(), "session-highwater")
        prepare_request = service.prepare_request(preview)
        prepared = service.prepare(prepare_request, "session-highwater")
        receipt = service.execute(service.execute_request(prepare_request, prepared), "session-highwater")
        self.assertEqual(receipt["issued_at"], "2026-09-12T12:00:00Z")
        self.assertEqual(self.film.load()["updated_at"], "2026-09-12T12:00:00Z")

    def test_absurd_retained_receipt_expiry_fails_closed_without_preview_write(self) -> None:
        service = self.module.FilmAdoptionService(self._real_source_store(), self.film, clock=lambda: self.current_time[0])
        preview = service.preview(preview_request(), "session-expiry-proof")
        prepare_request = service.prepare_request(preview)
        prepared = service.prepare(prepare_request, "session-expiry-proof")
        service.execute(service.execute_request(prepare_request, prepared), "session-expiry-proof")
        path = next((self.project / "state" / "image-bindings").glob("r*.json"))
        corrupted = json.loads(path.read_text(encoding="utf-8"))
        corrupted["state"]["receipts"][0]["expires_at"] = "2099-01-01T00:00:00Z"
        path.write_bytes(self.film._canonical_bytes(corrupted))
        before = sorted(item.name for item in (self.project / "state" / "image-bindings").iterdir())
        request = preview_request()
        request["expected_revision"] = 1
        result = service.preview(request, "session-expiry-proof-2")
        after = sorted(item.name for item in (self.project / "state" / "image-bindings").iterdir())
        self.assertEqual(result["reason_code"], "image_state_unavailable")
        self.assertEqual(before, after)

    def test_future_retained_receipt_issued_at_is_rejected_before_target_allocation_or_write(self) -> None:
        preview = self.service.preview(preview_request(), "session-future-issued")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-future-issued")
        self.service.execute(self.service.execute_request(prepare_request, prepared), "session-future-issued")
        path = next((self.project / "state" / "image-bindings").glob("r*.json"))
        corrupted = json.loads(path.read_text(encoding="utf-8"))
        corrupted["state"]["receipts"][0]["issued_at"] = "2026-09-12T12:00:01Z"
        corrupted["state"]["receipts"][0]["expires_at"] = "2026-09-13T12:00:01Z"
        path.write_bytes(self.film._canonical_bytes(corrupted))
        before = _tree_digest(self.project / "state" / "image-bindings")
        issued_before = dict(self.film._issued_targets)
        request = preview_request()
        request["expected_revision"] = 1
        result = self.service.preview(request, "session-future-issued-rejected")

        self.assertEqual(result.get("reason_code"), "image_state_unavailable")
        self.assertEqual(self.film._issued_targets, issued_before)
        self.assertEqual(_tree_digest(self.project / "state" / "image-bindings"), before)

    def test_future_receipt_floor_is_rejected_before_target_allocation_or_write(self) -> None:
        preview = self.service.preview(preview_request(), "session-future-floor")
        prepare_request = self.service.prepare_request(preview)
        prepared = self.service.prepare(prepare_request, "session-future-floor")
        self.service.execute(self.service.execute_request(prepare_request, prepared), "session-future-floor")
        path = next((self.project / "state" / "image-bindings").glob("r*.json"))
        corrupted = json.loads(path.read_text(encoding="utf-8"))
        corrupted["state"]["receipt_floor_at"] = "2026-09-12T12:00:01Z"
        path.write_bytes(self.film._canonical_bytes(corrupted))
        before = _tree_digest(self.project / "state" / "image-bindings")
        issued_before = dict(self.film._issued_targets)
        request = preview_request()
        request["expected_revision"] = 1
        result = self.service.preview(request, "session-future-floor-rejected")

        self.assertEqual(result.get("reason_code"), "image_state_unavailable")
        self.assertEqual(self.film._issued_targets, issued_before)
        self.assertEqual(_tree_digest(self.project / "state" / "image-bindings"), before)

    def test_malformed_temporal_film_state_is_rejected_by_every_persisted_read_surface(self) -> None:
        receipt, prepared, execute_request = self._commit_one("session-temporal-surfaces")
        status_request = self.service.status_request(prepared)
        original_bytes = next((self.project / "state" / "image-bindings").glob("r*.json")).read_bytes()

        mutations = {
            "future-floor": lambda state: state["state"].__setitem__("receipt_floor_at", "2026-09-12T12:00:01Z"),
            "future-issued-pair": lambda state: (
                state["state"]["receipts"][0].__setitem__("issued_at", "2026-09-12T12:00:01Z"),
                state["state"]["receipts"][0].__setitem__("expires_at", "2026-09-13T12:00:01Z"),
            ),
            "bad-expiry": lambda state: state["state"]["receipts"][0].__setitem__("expires_at", "2099-01-01T00:00:00Z"),
        }
        for name, mutate in mutations.items():
            with self.subTest(evidence=name):
                path = self._mutate_persisted_state(mutate)
                before = _tree_digest(self.project / "state" / "image-bindings")
                issued_before = dict(self.film._issued_targets)
                fresh = self.module.FilmAdoptionService(
                    self._real_source_store(), self.film, clock=lambda: self.current_time[0]
                )
                fresh_request = preview_request()
                fresh_request["expected_revision"] = 1
                preview_result = fresh.preview(fresh_request, f"fresh-{name}")
                status_result = self.service.status(status_request, "session-temporal-surfaces")
                replay_result = self.service.execute(copy.deepcopy(execute_request), "session-temporal-surfaces")
                with self.assertRaises(self.module.FilmAdoptionError) as inspected:
                    self.service.inspect(receipt["result"]["binding_id"], receipt["target_scope"]["film_reference_id"])

                self.assertEqual(preview_result["reason_code"], "image_state_unavailable")
                self.assertEqual(status_result["reason_code"], "image_state_unavailable")
                self.assertNotIn("receipt", status_result)
                self.assertEqual(replay_result["reason_code"], "image_state_unavailable")
                self.assertNotIn("receipt", replay_result)
                self.assertEqual(inspected.exception.code, "image_state_unavailable")
                self.assertEqual(self.film._issued_targets, issued_before)
                self.assertEqual(_tree_digest(self.project / "state" / "image-bindings"), before)
                path.write_bytes(original_bytes)

    def test_normal_temporal_state_supports_status_replay_inspect_and_lost_ack_recovery(self) -> None:
        receipt, prepared, execute_request = self._commit_one("session-normal-surfaces")
        status = self.service.status(self.service.status_request(prepared), "session-normal-surfaces")
        replay = self.service.execute(copy.deepcopy(execute_request), "session-normal-surfaces")
        inspection = self.service.inspect(receipt["result"]["binding_id"], receipt["target_scope"]["film_reference_id"])

        self.assertEqual(status["status"], "committed")
        self.assertEqual(status["receipt"], receipt)
        self.assertEqual(replay, receipt)
        self.assertEqual(inspection["bindings_revision"], 1)

        next_service = self.module.FilmAdoptionService(
            self._real_source_store(), self.film, clock=lambda: self.current_time[0]
        )
        next_request = preview_request()
        next_request["expected_revision"] = 1
        next_preview = next_service.preview(next_request, "session-lost-ack")
        next_prepare_request = next_service.prepare_request(next_preview)
        next_prepared = next_service.prepare(next_prepare_request, "session-lost-ack")
        next_execute = next_service.execute_request(next_prepare_request, next_prepared)
        original_receipt = next_service._durable_receipt
        calls = [0]

        def lose_first_readback(operation_id):
            calls[0] += 1
            value = original_receipt(operation_id)
            if calls[0] == 2:
                raise self.module.ImageAdoptionError("image_state_unavailable")
            return value

        next_service._durable_receipt = lose_first_readback
        recovered = next_service.execute(next_execute, "session-lost-ack")

        self.assertEqual(recovered["status"], "committed")
        self.assertEqual(next_service._film_revision(), 2)
        self.assertEqual(calls[0], 3)

    def test_legal_near_limit_state_has_a_valid_inspect_projection_under_a_separate_bound(self) -> None:
        target = self.film.mint_binding_target()
        candidate = near_limit_film_state(target)
        state_bytes = len(self.film._canonical_bytes(candidate))
        self.assertLess(state_bytes, self.store_module.MAX_STATE_BYTES)
        self.assertGreater(state_bytes, self.store_module.MAX_STATE_BYTES - 128 * 1024)
        self.film.publish_initial(candidate, "imgop_" + "f" * 32, target=target)

        response = self.service.inspect(target.binding_id, target.film_reference_id)
        response_bytes = len(self.film._canonical_bytes(response))

        self.assertGreater(response_bytes, self.contract.MAX_BINDING_BYTES)
        self.assertLessEqual(response_bytes, self.contract.MAX_INSPECT_RESPONSE_BYTES)
        self.assertEqual(
            self.contract.validate_image_binding_inspect_response(response, _PROJECT_ID),
            response,
        )

    def test_complete_fake_proxy_blank_and_instance_spoof_binding_stores_are_rejected(self) -> None:
        complete_fake = SimpleNamespace(
            project_dir=self.film.project_dir,
            boundary=self.film.boundary,
            authority=self.authority,
            project_id=self.film.project_id,
            clock=self.film.clock,
            receipt_key_enrollment_id=self.film.receipt_key_enrollment_id,
            receipt_key_fingerprint=self.film.receipt_key_fingerprint,
            _project_identity=self.film._project_identity,
            _state_identity=self.film._state_identity,
            _issued_targets={},
            _target_expiry_heap=[],
            _target_sequence=0,
            load=lambda: None,
            current_revision=lambda: 0,
            mint_binding_target=lambda: None,
            publish_initial=lambda *_args, **_kwargs: None,
            publish_next=lambda *_args, **_kwargs: None,
        )

        class Proxy:
            project_dir = self.film.project_dir
            boundary = self.film.boundary
            authority = self.film.authority
            project_id = self.film.project_id
            clock = self.film.clock
            receipt_key_enrollment_id = self.film.receipt_key_enrollment_id
            receipt_key_fingerprint = self.film.receipt_key_fingerprint
            _project_identity = self.film._project_identity
            _state_identity = self.film._state_identity
            _issued_targets = self.film._issued_targets
            _target_expiry_heap = self.film._target_expiry_heap
            _target_sequence = self.film._target_sequence

        blank = self.store_module.FilmBindingStore.__new__(self.store_module.FilmBindingStore)
        for candidate in (complete_fake, Proxy(), blank):
            with self.subTest(candidate=type(candidate).__name__):
                with self.assertRaises(self.module.FilmAdoptionError):
                    self.module.FilmAdoptionService(self._real_source_store(), candidate, clock=lambda: self.current_time[0])

        self.film.load = lambda: {"not": "durable"}
        try:
            with self.assertRaises(self.module.FilmAdoptionError):
                self.module.FilmAdoptionService(self._real_source_store(), self.film, clock=lambda: self.current_time[0])
        finally:
            del self.film.load

    def test_forged_exact_image_store_without_initialized_state_is_rejected(self) -> None:
        forged = self.core.ImageStateStore.__new__(self.core.ImageStateStore)
        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(forged, self.film, clock=lambda: self.current_time[0])

    def test_image_store_proxy_is_rejected_even_when_it_exposes_the_store_shape(self) -> None:
        source = self.source

        class Proxy:
            image_contexts_root = source.image_contexts_root
            boundary = source.boundary
            authority = source.authority
            _root_identity = source._root_identity

            def load(self, *_args):
                return source.load(*_args)

        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(Proxy(), self.film, clock=lambda: self.current_time[0])

    def test_constructor_hostile_dependency_properties_are_normalized(self) -> None:
        class Hostile:
            def __init__(self, field, error):
                self.field = field
                self.error = error

            @property
            def project_id(self):
                if self.field == "project_id":
                    raise self.error("project bomb")
                return _PROJECT_ID

            @property
            def authority(self):
                if self.field == "authority":
                    raise self.error("authority bomb")
                return self._authority

            @property
            def receipt_key_enrollment_id(self):
                if self.field == "enrollment":
                    raise self.error("enrollment bomb")
                return self._authority.receipt_key_enrollment_id

            @property
            def receipt_key_fingerprint(self):
                if self.field == "fingerprint":
                    raise self.error("fingerprint bomb")
                return self._authority.receipt_key_fingerprint

        for field in ("project_id", "authority", "enrollment", "fingerprint"):
            for error in (RuntimeError, OSError, TypeError, ValueError):
                with self.subTest(field=field, error=error.__name__):
                    hostile = Hostile(field, error)
                    hostile._authority = self.authority
                    with self.assertRaises(self.module.FilmAdoptionError):
                        self.module.FilmAdoptionService(self._real_source_store(), hostile, clock=lambda: self.current_time[0])

    def test_constructor_rejects_non_store_dependencies_before_process_control_properties(self) -> None:
        for control in (KeyboardInterrupt, SystemExit, GeneratorExit):
            class Hostile:
                @property
                def project_id(self):
                    raise control()

            with self.subTest(control=control.__name__):
                with self.assertRaises(self.module.FilmAdoptionError) as rejected:
                    self.module.FilmAdoptionService(self._real_source_store(), Hostile(), clock=lambda: self.current_time[0])
                self.assertEqual(rejected.exception.code, "film-binding-store-required")


def film_empty_state() -> dict[str, object]:
    return {
        "schema": "studio.image-bindings/2",
        "project_id": _PROJECT_ID,
        "revision": 1,
        "updated_at": "2026-09-12T12:00:00Z",
        "receipt_key_enrollment_id": "imgkey_" + "1" * 32,
        "receipt_key_fingerprint": hashlib.sha256(b"k" * 32).hexdigest(),
        "state": {"bindings": [], "receipts": [], "receipt_floor_at": "2026-09-12T12:00:00Z"},
    }


def preview_request() -> dict[str, object]:
    return {
        "schema": "studio.image-operation/2",
        "kind": "film_image_preview_new_reference",
        "branch_version": "new_reference/1",
        "expected_revision": 0,
        "target_scope": {
            "scope_kind": "film_binding_new_reference",
            "project_id": _PROJECT_ID,
            "binding_id": None,
            "film_reference_id": None,
        },
        "label": "Dawn portrait reference",
        "source_context_id": _CONTEXT_ID,
        "source_work_id": _WORK_ID,
        "source_revision_id": _REVISION_ID,
    }


def source_state() -> dict[str, object]:
    intent = "A quiet portrait at dawn."
    content = {
        "intent": intent,
        "intent_sha256": hashlib.sha256(intent.encode()).hexdigest(),
        "notes": "Keep the face natural.",
        "references": [],
        "alternatives": [],
    }
    revision = {
        "revision_id": _REVISION_ID,
        "work_id": _WORK_ID,
        "parent_revision_id": None,
        "saved_at": "2026-09-12T11:59:00Z",
        "content": content,
        "selected_artifact": _MATERIAL_ID,
        "material_ids": [_MATERIAL_ID],
    }
    return {
        "schema": "studio.image-state/2",
        "context_id": _CONTEXT_ID,
        "revision": 1,
        "updated_at": "2026-09-12T11:59:00Z",
        "receipt_key_enrollment_id": "imgkey_" + "1" * 32,
        "receipt_key_fingerprint": hashlib.sha256(b"k" * 32).hexdigest(),
        "state": {
            "works": [{
                "work_id": _WORK_ID,
                "name": "Portrait",
                "draft": {**content, "based_on_revision_id": _REVISION_ID, "draft_generation": 1},
                "saved_revisions": [revision],
            }],
            "materials": [{
                "material_id": _MATERIAL_ID,
                "sha256": "3" * 64,
                "media_type": "image",
                "label": "dawn.png",
                "availability": "available",
            }],
            "receipts": [],
            "receipt_floor_at": "2026-09-12T11:00:00Z",
        },
    }


def near_limit_film_state(target) -> dict[str, object]:
    materials = []
    references = []
    for index in range(32):
        material_id = "imgmat_" + format(index + 1, "032x")
        materials.append(
            {
                "material_id": material_id,
                "sha256": format(index + 1, "064x"),
                "media_type": "image",
                "label": "m" * 260,
                "availability": "available",
            }
        )
        references.append(
            {
                "reference_id": "imgref_" + format(index + 1, "032x"),
                "material_id": material_id,
                "role": "r" * 80,
                "instruction": "i" * 2048,
                "preserve": "p" * 2048,
            }
        )
    intent = "x" * 16_384
    snapshot = {
        "revision": {
            "revision_id": _REVISION_ID,
            "work_id": _WORK_ID,
            "parent_revision_id": None,
            "saved_at": "2026-09-12T11:59:00Z",
            "content": {
                "intent": intent,
                "intent_sha256": hashlib.sha256(intent.encode("utf-8")).hexdigest(),
                "notes": "n" * 16_384,
                "references": references,
                "alternatives": [],
            },
            "selected_artifact": None,
            "material_ids": sorted(material["material_id"] for material in materials),
        },
        "materials": materials,
    }
    adoptions = []
    for index in range(44):
        adoptions.append(
            {
                "adoption_id": "imgadopt_" + format(index + 1, "032x"),
                "source_context_id": _CONTEXT_ID,
                "source_work_id": _WORK_ID,
                "source_revision_id": _REVISION_ID,
                "snapshot": copy.deepcopy(snapshot),
                "adopted_at": "2026-09-12T12:00:00Z",
                "operation_id": "imgop_" + format(index + 1, "032x"),
            }
        )
    return {
        "schema": "studio.image-bindings/2",
        "project_id": _PROJECT_ID,
        "revision": 1,
        "updated_at": "2026-09-12T12:00:00Z",
        "receipt_key_enrollment_id": "imgkey_" + "1" * 32,
        "receipt_key_fingerprint": hashlib.sha256(b"k" * 32).hexdigest(),
        "state": {
            "bindings": [
                {
                    "binding_id": target.binding_id,
                    "label": "L",
                    "film_reference_id": target.film_reference_id,
                    "active_adoption_id": adoptions[-1]["adoption_id"],
                    "adoptions": adoptions,
                }
            ],
            "receipts": [],
            "receipt_floor_at": "2026-09-12T12:00:00Z",
        },
    }


def _tree_digest(root: Path) -> tuple[tuple[str, str], ...]:
    if not root.exists():
        return ()
    return tuple(
        (str(path.relative_to(root)), hashlib.sha256(path.read_bytes()).hexdigest())
        for path in sorted(root.rglob("*"))
        if path.is_file()
    )


if __name__ == "__main__":
    unittest.main()
