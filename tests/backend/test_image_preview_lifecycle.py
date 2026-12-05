from __future__ import annotations

import copy
import hashlib
import hmac
import importlib.util
import json
import pickle
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests.backend.helpers import repository_root
from tests.backend.test_film_binding_store import _Boundary


_PROJECT_ID = "prj_" + "9" * 32
_CONTEXT_ID = "imgctx_" + "a" * 32
_WORK_ID = "imgwork_" + "b" * 32
_REVISION_ID = "imgrev_" + "e" * 32
_MATERIAL_ID = "imgmat_" + "d" * 32


def _film_authority():
    key = b"k" * 32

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


class PreviewLifecycleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        root = repository_root()
        package_path = root / "backend" / "film-suite" / "dashboard" / "studio_core" / "image_core"
        package_name = "image_preview_lifecycle_test_core"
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
        cls.core = package

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.project = Path(self.tempdir.name) / "project"
        self.project.mkdir()
        (self.project / "project.json").write_text(
            json.dumps(
                {
                    "schema": "studio.project/1",
                    "project_id": _PROJECT_ID,
                    "revision": 1,
                    "name": "Test project",
                    "approved_roots": [],
                }
            ),
            encoding="utf-8",
        )
        self.boundary = _Boundary()
        key = b"k" * 32
        self.authority = self.core.HmacImageOwnerAuthority(
            key,
            "imgkey_" + "1" * 32,
            hashlib.sha256(key).hexdigest(),
        )
        self.current_time = ["2026-09-12T12:00:00Z"]

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def _real_source_store(self, state=None):
        image_root = Path(tempfile.mkdtemp(dir=self.tempdir.name)) / "image-contexts"
        image_root.mkdir()
        candidate = copy.deepcopy(state or _source_state())
        candidate["receipt_key_enrollment_id"] = self.authority.receipt_key_enrollment_id
        candidate["receipt_key_fingerprint"] = self.authority.receipt_key_fingerprint
        image = self.core.ImageStateStore(
            image_root,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )
        image.publish_initial(candidate, "imgop_" + "7" * 32)
        image._test_state_path = image_root / _CONTEXT_ID / "state" / (
            "r00000000000000000001-imgop_" + "7" * 32 + ".json"
        )
        return image

    def _source_store(self, loader, *, verify=True, claim=None):
        """Build the accepted initialized ImageStateStore, never a shape-only adapter."""
        return self._real_source_store(loader(_CONTEXT_ID))

    def _film_store(self):
        return self.core.FilmBindingStore(
            self.project,
            boundary=self.boundary,
            authority=self.authority,
            clock=lambda: self.current_time[0],
        )

    def test_preview_is_a_read_only_exact_source_snapshot_and_replays(self) -> None:
        source = self._source_store(lambda _context_id: _source_state())
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            source,
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        request = _preview_request()
        before = (film.current_revision(), film.load())
        first = service.preview(request, "session-A")
        after = (film.current_revision(), film.load())

        self.assertEqual(first["kind"], "film_image_preview_new_reference_ready")
        self.assertEqual(first["expected_revision"], 0)
        self.assertEqual(first["operation_intent"]["source_revision_id"], _REVISION_ID)
        self.assertEqual(before, after)
        self.assertEqual(service.preview(request, "session-A"), first)
        self.assertEqual(first["preview_token"].__len__(), 43)

    def test_fingerprint_only_film_owner_cannot_admit_a_preview_or_prepare(self) -> None:
        film = SimpleNamespace(
            project_id=_PROJECT_ID,
            receipt_key_enrollment_id="imgkey_" + "1" * 32,
            receipt_key_fingerprint=self.authority.receipt_key_fingerprint,
            current_revision=lambda: 0,
            load=lambda: None,
            mint_binding_target=lambda: SimpleNamespace(
                binding_id="imgbind_" + "f" * 32,
                film_reference_id="filmref_" + "f" * 32,
            ),
        )

        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(
                self._source_store(lambda _context_id: _source_state()),
                film,
                clock=lambda: "2026-09-12T12:00:00Z",
            )

    def test_source_preview_uses_class_bound_owner_methods_not_instance_monkeypatches(self) -> None:
        source = self._source_store(lambda _context_id: _source_state())
        source.load = lambda _context_id: {}
        source.load_current_owner = lambda *_args: {}
        source.verify_current_owner = lambda *_args: False
        film = self._film_store()

        service = self.module.FilmAdoptionService(
            source,
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        result = service.preview(_preview_request(), "session-owner-check")

        self.assertEqual(result["kind"], "film_image_preview_new_reference_ready")

    def test_arbitrary_adapter_cannot_spoof_the_accepted_image_store_authority(self) -> None:
        source = SimpleNamespace(
            load=lambda _context_id: _source_state(),
            load_current_owner=lambda *_args: {},
            verify_current_owner=lambda *_args: True,
        )
        film = SimpleNamespace(
            project_id=_PROJECT_ID,
            authority=self.authority,
            receipt_key_enrollment_id="imgkey_" + "1" * 32,
            receipt_key_fingerprint=self.authority.receipt_key_fingerprint,
            current_revision=lambda: 0,
            load=lambda: None,
        )

        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(source, film, clock=lambda: "2026-09-12T12:00:00Z")

    def test_request_builders_normalize_hostile_nested_deepcopy_without_swallowing_base_exceptions(self) -> None:
        class DeepcopyBomb:
            def __deepcopy__(self, _memo):
                raise RuntimeError("deepcopy bomb")

        prepare_request = {
            "owner_scope": "film_owner:" + _PROJECT_ID,
            "context_id": _CONTEXT_ID,
            "expected_revision": 0,
            "target_scope": {"bomb": DeepcopyBomb()},
            "operation_intent": {},
            "payload": {},
        }
        prepared_response = {"operation_id": "imgop_" + "1" * 32, "issued_at": "2026-09-12T12:00:00Z"}
        cancel_response = {
            "owner_scope": "film_owner:" + _PROJECT_ID,
            "expected_revision": 0,
            "target_scope": {"bomb": DeepcopyBomb()},
            "operation_intent": {},
            "preview_token": "A" * 43,
        }

        with self.assertRaises(self.module.ImageAdoptionError):
            self.module.PreviewAuthority.execute_request(prepare_request, prepared_response)
        with self.assertRaises(self.module.ImageAdoptionError):
            self.module.PreviewAuthority.cancel_request(cancel_response)

        preview_response = {
            "owner_scope": "film_owner:" + _PROJECT_ID,
            "expected_revision": 0,
            "target_scope": {"bomb": DeepcopyBomb()},
            "operation_intent": {},
            "preview_token": "A" * 43,
            "source_context_id": _CONTEXT_ID,
        }
        with self.assertRaises(self.module.ImageAdoptionError):
            self.module.PreviewAuthority.prepare_request(preview_response)

        class ExplodingMapping(dict):
            def __getitem__(self, _key):
                raise RuntimeError("mapping bomb")

        with self.assertRaises(self.module.ImageAdoptionError):
            self.module.FilmAdoptionService.status_request(ExplodingMapping())
        with self.assertRaises(self.module.ImageAdoptionError):
            self.module.PreviewAuthority._copy(DeepcopyBomb())
        with self.assertRaises(self.module.ImageAdoptionError):
            self.module.PreviewAuthority._canonical({"bomb": object()})

    def test_request_copy_helpers_propagate_base_exceptions(self) -> None:
        for base_exception in (KeyboardInterrupt, SystemExit, GeneratorExit):
            class BaseBomb:
                def __deepcopy__(self, _memo):
                    raise base_exception()

            with self.subTest(base_exception=base_exception.__name__):
                with self.assertRaises(base_exception):
                    self.module.PreviewAuthority._copy(BaseBomb())

    def test_malformed_session_is_a_stable_wire_error(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        result = service.preview(_preview_request(), [])
        self.assertEqual(result["kind"], "image_operation_error")
        self.assertEqual(result["reason_code"], "image_operation_conflict")

    def test_prepared_operation_reports_expired_after_its_ttl(self) -> None:
        film = self._film_store()
        now = ["2026-09-12T12:00:00Z"]
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: now[0],
        )
        preview = service.preview(_preview_request(), "session-A")
        prepare = service.prepare(service.prepare_request(preview), "session-A")
        now[0] = "2026-09-13T12:00:01Z"
        result = service.status(service.status_request(prepare), "session-A")
        self.assertEqual(result["status"], "expired")

    def test_preview_rejects_a_saved_revision_owned_by_another_work(self) -> None:
        source = _source_state()
        source["state"]["works"][0]["saved_revisions"][0]["work_id"] = "imgwork_" + "c" * 32
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: source),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )

        result = service.preview(_preview_request(), "session-A")

        self.assertEqual(result["reason_code"], "image_authorization_denied")
        self.assertEqual(film.current_revision(), 0)

    def test_invalid_token_factory_does_not_reserve_a_binding_target(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
            token_factory=lambda _size: b"not-32-bytes",
        )

        result = service.preview(_preview_request(), "session-A")

        self.assertEqual(result["reason_code"], "image_operation_conflict")
        self.assertEqual(len(film._issued_targets), 0)

    def test_status_rejects_a_wrong_session_for_a_terminal_ephemeral_operation(self) -> None:
        source = [_source_state()]
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: copy.deepcopy(source[0])),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        preview = service.preview(_preview_request(), "session-A")
        prepare_request = service.prepare_request(preview)
        prepared = service.prepare(prepare_request, "session-A")
        source[0]["state"]["materials"][0]["availability"] = "missing"
        service.execute(service.execute_request(prepare_request, prepared), "session-A")

        result = service.status(service.status_request(prepared), "session-B")

        self.assertEqual(result["reason_code"], "image_wrong_session")

    def test_authority_is_not_copyable_or_pickleable(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )

        for operation in (copy.copy, copy.deepcopy, pickle.dumps):
            with self.subTest(operation=operation):
                with self.assertRaises(self.module.ImageAdoptionError):
                    operation(service)

    def test_malformed_json_and_clock_or_token_failures_never_escape_or_allocate(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
            token_factory=lambda _size: (_ for _ in ()).throw(RuntimeError("factory")),
        )
        cyclic = _preview_request()
        cyclic["unexpected"] = cyclic

        for value in (None, [], cyclic):
            with self.subTest(value_type=type(value).__name__):
                result = service.preview(value, "session-A")
                self.assertEqual(result["reason_code"], "image_operation_conflict")
        token_failure = service.preview(_preview_request(), "session-A")
        self.assertEqual(token_failure["reason_code"], "image_operation_conflict")
        self.assertEqual(len(film._issued_targets), 0)

        bad_clock = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "not-a-timestamp",
        )
        self.assertEqual(bad_clock.preview(_preview_request(), "session-B")["reason_code"], "image_operation_conflict")

    def test_instance_store_method_spoof_is_rejected_before_preview(self) -> None:
        film = self._film_store()

        def foreign_mint():
            error = RuntimeError("foreign target failure")
            error.code = "pending-target-capacity-exceeded"
            raise error

        film.mint_binding_target = foreign_mint
        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(
                self._source_store(lambda _context_id: _source_state()),
                film,
                clock=lambda: "2026-09-12T12:00:00Z",
            )

    def test_instance_store_abandon_method_spoof_is_rejected_before_preview(self) -> None:
        film = self._film_store()
        film.abandon_binding_target = lambda _target: None

        with self.assertRaises(self.module.FilmAdoptionError):
            self.module.FilmAdoptionService(
                self._source_store(lambda _context_id: _source_state()),
                film,
                clock=lambda: "2026-09-12T12:00:00Z",
            )

    def test_preview_capacity_evicts_only_terminal_records_and_prepare_capacity_is_bounded(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
            max_pending_previews=2,
            max_pending_operations=1,
        )
        first = service.preview(_preview_request(), "session-A")
        second = service.preview(_preview_request(), "session-B")
        self.assertEqual(service.preview(_preview_request(), "session-C")["reason_code"], "image_capacity")
        service.cancel(service.cancel_request(first), "session-A")
        third = service.preview(_preview_request(), "session-C")
        self.assertEqual(third["kind"], "film_image_preview_new_reference_ready")
        prepared = service.prepare(service.prepare_request(second), "session-B")
        self.assertEqual(prepared["kind"], "image_operation_prepared")
        self.assertEqual(service.prepare(service.prepare_request(third), "session-C")["reason_code"], "image_capacity")
        self.assertLessEqual(len(service._previews), 2)
        self.assertLessEqual(len(service._operations), 1)

    def test_max_pending_preview_cancel_cycles_release_every_binding_target(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )

        for index in range(self.core.MAX_PENDING_TARGETS):
            session_id = f"cancel-cycle-{index}"
            preview = service.preview(_preview_request(), session_id)
            self.assertEqual(preview["kind"], "film_image_preview_new_reference_ready")
            cancelled = service.cancel(service.cancel_request(preview), session_id)
            self.assertEqual(cancelled["kind"], "film_image_preview_cancelled")

        self.assertEqual(
            sum(record.state == "open" for record in service._previews.values()),
            0,
        )
        self.assertEqual(len(film._issued_targets), 0)
        self.assertEqual(len(film._target_expiry_heap), 0)

        next_preview = service.preview(_preview_request(), "cancel-cycle-128")
        self.assertEqual(next_preview["kind"], "film_image_preview_new_reference_ready")

    def test_natural_preview_expiry_releases_its_binding_target_once(self) -> None:
        film = self._film_store()
        now = ["2026-09-12T12:00:00Z"]
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: now[0],
        )
        preview = service.preview(_preview_request(), "expiry-session")
        target = service._previews[preview["preview_token"]].target
        now[0] = "2026-09-12T12:10:01Z"

        expired = service.prepare(service.prepare_request(preview), "expiry-session")

        self.assertEqual(expired["reason_code"], "image_preview_expired")
        self.assertNotIn(target, film._issued_targets)
        self.assertEqual(len(film._target_expiry_heap), 0)
        service.prepare(service.prepare_request(preview), "expiry-session")
        self.assertNotIn(target, film._issued_targets)
        self.assertEqual(len(film._target_expiry_heap), 0)

    def test_terminal_preview_eviction_releases_a_reserved_target(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
            max_pending_previews=1,
        )
        first = service.preview(_preview_request(), "eviction-session-A")
        old_target = service._previews[first["preview_token"]].target
        service._previews[first["preview_token"]].state = "cancelled"

        second = service.preview(_preview_request(), "eviction-session-B")

        self.assertEqual(second["kind"], "film_image_preview_new_reference_ready")
        self.assertNotIn(old_target, film._issued_targets)
        self.assertEqual(len(film._issued_targets), 1)

    def test_conflicting_or_malformed_cancel_does_not_release_target(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        preview = service.preview(_preview_request(), "conflict-session")
        target = service._previews[preview["preview_token"]].target
        conflicting = service.cancel_request(preview)
        conflicting["operation_intent"]["label"] = "different label"

        conflict_result = service.cancel(conflicting, "conflict-session")
        malformed_result = service.cancel({"preview_token": preview["preview_token"]}, "conflict-session")

        self.assertEqual(conflict_result["reason_code"], "image_operation_conflict")
        self.assertEqual(malformed_result["reason_code"], "image_operation_conflict")
        self.assertEqual(service._previews[preview["preview_token"]].state, "open")
        self.assertIn(target, film._issued_targets)

    def test_consumed_preview_cancel_does_not_attempt_a_second_release(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        preview = service.preview(_preview_request(), "consumed-session")
        prepare_request = service.prepare_request(preview)
        prepared = service.prepare(prepare_request, "consumed-session")
        execute_request = service.execute_request(prepare_request, prepared)
        receipt = service.execute(execute_request, "consumed-session")
        self.assertEqual(receipt["status"], "committed")
        self.assertEqual(len(film._issued_targets), 0)

        cancelled = service.cancel(service.cancel_request(preview), "consumed-session")

        self.assertEqual(cancelled["reason_code"], "image_preview_consumed")
        self.assertEqual(len(film._issued_targets), 0)

    def test_cancel_cleanup_failure_does_not_acknowledge_or_mark_cancelled(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        preview = service.preview(_preview_request(), "cleanup-fault-session")
        target = service._previews[preview["preview_token"]].target

        with mock.patch.object(self.core.FilmBindingStore, "abandon_binding_target", return_value=None):
            result = service.cancel(service.cancel_request(preview), "cleanup-fault-session")

        self.assertEqual(result["reason_code"], "image_state_unavailable")
        self.assertEqual(service._previews[preview["preview_token"]].state, "open")
        self.assertIn(target, film._issued_targets)

    def test_cancel_propagates_process_control_cleanup_failure_without_terminal_state(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        preview = service.preview(_preview_request(), "control-fault-session")
        target = service._previews[preview["preview_token"]].target

        with mock.patch.object(
            self.core.FilmBindingStore,
            "abandon_binding_target",
            side_effect=KeyboardInterrupt("stop"),
        ):
            with self.assertRaises(KeyboardInterrupt):
                service.cancel(service.cancel_request(preview), "control-fault-session")

        self.assertEqual(service._previews[preview["preview_token"]].state, "open")
        self.assertIn(target, film._issued_targets)

    def test_cancel_is_write_free_and_wrong_session_does_not_consume_token(self) -> None:
        film = self._film_store()
        service = self.module.FilmAdoptionService(
            self._source_store(lambda _context_id: _source_state()),
            film,
            clock=lambda: "2026-09-12T12:00:00Z",
        )
        preview = service.preview(_preview_request(), "session-A")
        target = service._previews[preview["preview_token"]].target
        cancel_request = service.cancel_request(preview)
        wrong = service.cancel(cancel_request, "session-B")
        self.assertEqual(wrong["reason_code"], "image_wrong_session")
        self.assertIn(target, film._issued_targets)
        self.assertEqual(film.current_revision(), 0)
        cancelled = service.cancel(cancel_request, "session-A")
        self.assertEqual(cancelled["kind"], "film_image_preview_cancelled")
        self.assertFalse(cancelled["writes"])
        self.assertNotIn(target, film._issued_targets)
        self.assertEqual(film.current_revision(), 0)
        self.assertFalse((self.project / "state").exists())
        again = service.prepare(service.prepare_request(preview), "session-A")
        self.assertEqual(again["reason_code"], "image_preview_cancelled")


def _preview_request() -> dict[str, object]:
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


def _source_state() -> dict[str, object]:
    import hashlib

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
        "receipt_key_fingerprint": "2" * 64,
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


if __name__ == "__main__":
    unittest.main()
