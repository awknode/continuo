from __future__ import annotations

import importlib
import importlib.util
import inspect
import json
import os
import sqlite3
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from types import ModuleType
from unittest import mock

from tests.backend.helpers import repository_root


_PACKAGE_NAME = "task4_job_store_test_generation"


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


class JobStoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.store_module = importlib.import_module(f"{_PACKAGE_NAME}.job_store")
        cls.GenerationRequest = cls.package.GenerationRequest

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tempdir.name) / "nested" / "generation-jobs.sqlite3"
        self.store = self.store_module.JobStore(self.db_path)

    def tearDown(self) -> None:
        self.store.close()
        self.tempdir.cleanup()

    def request(
        self,
        client_request_id: str = "client-1",
        *,
        provider_id: str = "comfyui-local",
        target_id: str = "minimax-h3-t2v",
        prompt: str = "  exact artist prompt\r\nwith whitespace  ",
        duration: int | float = 5,
    ):
        return self.GenerationRequest(
            client_request_id=client_request_id,
            provider_id=provider_id,
            target_id=target_id,
            args={"duration_seconds": duration, "prompt": prompt, "seed": 1},
            save_to=r"C:\renders\take.mp4",
            approved_roots=[r"C:\renders"],
        )

    def test_schema_is_versioned_wal_and_default_parent_is_created_with_private_intent(self) -> None:
        self.assertTrue(self.db_path.exists())
        connection = sqlite3.connect(self.db_path)
        try:
            self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], 4)
            self.assertEqual(connection.execute("PRAGMA journal_mode").fetchone()[0].lower(), "wal")
            columns = {
                row[1]
                for row in connection.execute("PRAGMA table_info(studio_jobs)").fetchall()
            }
        finally:
            connection.close()
        required_columns = {
            "studio_job_id",
            "client_request_id",
            "provider_id",
            "target_id",
            "provider_job_id",
            "request_json",
            "request_hash",
            "connection_id",
            "state",
            "created_at",
            "updated_at",
            "queued_at",
            "running_at",
            "completed_at",
            "frozen_destination",
            "requested_basename",
            "provider_output_identity_json",
            "publication_state",
            "publication_lease_owner",
            "publication_lease_token",
            "publication_lease_expires_at",
            "published_path",
            "source_media_sha256",
            "published_file_sha256",
            "stamp_state",
            "stamp_attempt_count",
        }
        self.assertTrue(required_columns.issubset(columns))
        try:
            mode = self.db_path.parent.stat().st_mode & 0o777
        except OSError:
            mode = 0
        if os.name != "nt":
            self.assertEqual(mode, 0o700)

    def test_default_path_uses_hermes_home_and_never_requires_a_hardcoded_profile(self) -> None:
        with tempfile.TemporaryDirectory() as home:
            expected = Path(home) / "plugin-data" / "film-suite" / "generation-jobs.sqlite3"
            with mock.patch.object(self.store_module, "get_hermes_home", return_value=Path(home)):
                default_store = self.store_module.JobStore()
            try:
                self.assertEqual(default_store.path, expected)
                self.assertTrue(expected.exists())
            finally:
                default_store.close()

    def test_canonical_request_preserves_prompt_and_distinguishes_json_numeric_types(self) -> None:
        prompt = "  Café — line one\r\nline {two}  "
        request = self.request(prompt=prompt, duration=5)
        canonical = self.store_module.canonical_request_json(request)
        self.assertEqual(canonical, self.store_module.canonical_request_json(request))
        self.assertEqual(json.loads(canonical)["args"]["prompt"], prompt)
        self.assertEqual(canonical.encode("utf-8").decode("utf-8"), canonical)
        self.assertLess(canonical.index('"duration_seconds":5'), canonical.index('"prompt"'))
        self.assertNotEqual(
            self.store_module.canonical_request_json(request),
            self.store_module.canonical_request_json(self.request(duration=5.0)),
        )

    def test_canonical_request_rejects_nonfinite_nonstring_keys_and_unsupported_types(self) -> None:
        for invalid in (
            {"args": {"prompt": "ok", "number": float("nan")}},
            {"args": {"prompt": "ok", "number": float("inf")}},
            {"args": {"prompt": "ok", "nested": {1: "not text"}}},
            {"args": {"prompt": "ok", "unsupported": object()}},
        ):
            with self.subTest(invalid=invalid):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store_module.canonical_request_json(invalid)
                self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_canonical_request_rejects_cyclic_mapping_and_sequence_graphs(self) -> None:
        cyclic_mapping: dict[str, object] = {}
        cyclic_mapping["self"] = cyclic_mapping
        cyclic_list: list[object] = []
        cyclic_list.append(cyclic_list)

        for invalid in (cyclic_mapping, cyclic_list):
            with self.subTest(invalid_type=type(invalid).__name__):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store_module.canonical_request_json(invalid)
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        shared: dict[str, object] = {"value": "shared"}
        canonical = self.store_module.canonical_request_json({"first": shared, "second": shared})
        self.assertEqual(json.loads(canonical), {"first": {"value": "shared"}, "second": {"value": "shared"}})

    def test_submit_is_idempotent_for_byte_equivalent_canonical_request(self) -> None:
        original = self.request()
        first = self.store.create_or_get_job(
            original,
            connection_id="local-loopback",
            frozen_destination=r"C:\renders",
            requested_basename="take.mp4",
        )
        reordered = self.GenerationRequest(
            client_request_id="client-1",
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            args={"seed": 1, "prompt": original.prompt, "duration_seconds": 5},
            save_to=r"C:\renders\take.mp4",
            approved_roots=[r"C:\renders"],
        )
        second = self.store.create_or_get_job(
            reordered,
            connection_id="local-loopback",
            frozen_destination=r"C:\renders",
            requested_basename="take.mp4",
        )
        self.assertEqual(first.studio_job_id, second.studio_job_id)
        self.assertEqual(first.request_json, second.request_json)
        self.assertEqual(first.request_hash, second.request_hash)
        self.assertEqual(self.store.count_jobs(), 1)

    def test_same_client_id_with_changed_bytes_or_identity_is_invalid_request(self) -> None:
        first = self.store.create_or_get_job(self.request(), connection_id="local-loopback")
        for changed in (
            self.request(prompt="same ID but different prompt"),
            self.request(provider_id="flux3-managed", target_id="text-to-video"),
        ):
            with self.subTest(changed=changed):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.create_or_get_job(changed, connection_id="local-loopback")
                self.assertEqual(caught.exception.reason_code, "invalid_request")
        self.assertEqual(self.store.get_job(first.studio_job_id).studio_job_id, first.studio_job_id)

    def test_same_client_id_with_changed_provider_job_id_is_invalid_request(self) -> None:
        request = self.request()
        first = self.store.create_or_get_job(
            request,
            provider_job_id="provider-job-1",
            connection_id="local-loopback",
        )
        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.create_or_get_job(
                request,
                provider_job_id="provider-job-2",
                connection_id="local-loopback",
            )
        self.assertEqual(caught.exception.reason_code, "invalid_request")
        self.assertEqual(self.store.get_job(first.studio_job_id).provider_job_id, "provider-job-1")

    def test_record_freezes_destination_identity_and_lifecycle_fields(self) -> None:
        record = self.store.create_or_get_job(
            self.request(),
            provider_job_id="comfy-prompt-1",
            connection_id="local-loopback",
            frozen_destination=r"C:\renders",
            requested_basename="take.mp4",
        )
        self.assertEqual(record.provider_job_id, "comfy-prompt-1")
        self.assertEqual(record.row_contract, 3)
        self.assertEqual(record.frozen_destination, "C:" + chr(92) + "renders")
        self.assertEqual(record.requested_basename, "take.mp4")
        self.assertEqual(record.state, "queued")
        self.assertIsNotNone(record.queued_at)
        running = self.store.transition(record.studio_job_id, "running")
        self.assertEqual(running.state, "running")
        self.assertIsNotNone(running.running_at)
        finished = self.store.transition(record.studio_job_id, "failed", reason_code="execution_failed")
        self.assertEqual(finished.reason_code, "execution_failed")
        self.assertIsNotNone(finished.completed_at)

    def test_contract3_adapter_restores_the_insert_gate_after_success_and_failure(self) -> None:
        first = self.store.create_or_get_job(self.request("adapter-success"), connection_id="adapter-shared")
        request_json = "{}"
        request_hash = __import__("hashlib").sha256(request_json.encode("utf-8")).hexdigest()

        def assert_direct_contract3_rejected(suffix: str) -> None:
            connection = sqlite3.connect(self.db_path)
            try:
                with self.assertRaises(sqlite3.IntegrityError):
                    connection.execute(
                        """
                        INSERT INTO studio_jobs (
                            studio_job_id, client_request_id, provider_id, target_id,
                            connection_id, request_json, request_hash, frozen_destination,
                            requested_basename, state, created_at, updated_at,
                            project_id, row_contract, destination_identity, published_identity
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 3, NULL, NULL)
                        """,
                        (
                            f"studio:direct-adapter-{suffix}",
                            f"direct-adapter-{suffix}",
                            "comfyui-local",
                            "minimax-h3-t2v",
                            f"direct-adapter-connection-{suffix}",
                            request_json,
                            request_hash,
                            "C:" + chr(92) + "renders",
                            "take.mp4",
                            "queued",
                            1.0,
                            1.0,
                        ),
                    )
                connection.rollback()
            finally:
                connection.close()

        assert_direct_contract3_rejected("success")
        with self.assertRaises(self.store_module.ProviderBusyError):
            self.store.create_or_get_job(self.request("adapter-failure"), connection_id="adapter-shared")
        assert_direct_contract3_rejected("failure")
        self.assertEqual(self.store.get_job(first.studio_job_id).row_contract, 3)

    def test_direct_running_creation_sets_running_at_to_creation_timestamp(self) -> None:
        record = self.store.create_or_get_job(
            self.request(),
            connection_id="local-loopback",
            state="running",
            now=123.5,
        )
        self.assertEqual(record.created_at, 123.5)
        self.assertEqual(record.queued_at, 123.5)
        self.assertEqual(record.running_at, 123.5)

    def test_same_state_transition_retries_are_idempotent_for_nonterminal_and_terminal_records(self) -> None:
        record = self.store.create_or_get_job(
            self.request("transition-idempotency"),
            connection_id="transition-idempotency",
            state="queued",
            now=10.0,
        )
        repeated_queued = self.store.transition(
            record.studio_job_id,
            "queued",
            reason_code="execution_failed",
            now=20.0,
        )
        self.assertEqual(repeated_queued, record)

        running = self.store.transition(record.studio_job_id, "running", now=30.0)
        repeated_running = self.store.transition(
            record.studio_job_id,
            "running",
            reason_code="moderated",
            now=40.0,
        )
        self.assertEqual(repeated_running, running)

        failed = self.store.transition(
            record.studio_job_id,
            "failed",
            reason_code="execution_failed",
            now=50.0,
        )
        self.assertEqual(failed.completed_at, 50.0)
        repeated_failed = self.store.transition(record.studio_job_id, "failed", now=60.0)
        self.assertEqual(repeated_failed, failed)
        exact_reason_retry = self.store.transition(
            record.studio_job_id,
            "failed",
            reason_code="EXECUTION_FAILED",
            now=70.0,
        )
        self.assertEqual(exact_reason_retry, failed)
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.transition(
                record.studio_job_id,
                "failed",
                reason_code="moderated",
                now=80.0,
            )
        self.assertEqual(self.store.get_job(record.studio_job_id), failed)

    def test_terminal_timestamp_zero_is_preserved_on_same_state_retry(self) -> None:
        record = self.store.create_or_get_job(
            self.request("terminal-zero-timestamp"),
            connection_id="terminal-zero-timestamp",
            state="ready",
            now=0.0,
        )
        repeated = self.store.transition(record.studio_job_id, "ready", now=123.0)
        self.assertEqual(repeated, record)
        self.assertEqual(repeated.completed_at, 0.0)

    def test_fail_ready_without_output_is_narrow_atomic_legacy_repair(self) -> None:
        record = self.store.create_or_get_job(
            self.request("legacy-ready-output-repair"),
            connection_id="legacy-ready-output-repair",
            state="ready",
            now=10.0,
        )
        repaired = self.store.fail_ready_without_output(
            record.studio_job_id,
            "output_missing",
        )
        self.assertEqual(repaired.state, "failed")
        self.assertEqual(repaired.reason_code, "output_missing")
        self.assertEqual(repaired.completed_at, record.completed_at)
        self.assertEqual(repaired.updated_at, record.updated_at)
        self.assertIsNone(repaired.provider_output_identity_json)
        self.assertEqual(repaired.publication_state, "unpublished")
        repeated = self.store.fail_ready_without_output(
            record.studio_job_id,
            "OUTPUT_MISSING",
        )
        self.assertEqual(repeated, repaired)

    def test_standard_transition_cannot_use_legacy_ready_repair_exception(self) -> None:
        record = self.store.create_or_get_job(
            self.request("legacy-ready-standard-transition"),
            connection_id="legacy-ready-standard-transition",
            state="ready",
        )
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.transition(
                record.studio_job_id,
                "failed",
                reason_code="output_missing",
            )
        self.assertEqual(self.store.get_job(record.studio_job_id), record)

    def test_ready_output_backfill_and_failure_repair_are_mutually_exclusive(self) -> None:
        backfill_wins = self.store.create_or_get_job(
            self.request("legacy-backfill-wins"),
            connection_id="legacy-backfill-wins",
            state="ready",
        )
        identified = self.store.backfill_ready_output_identity(
            backfill_wins.studio_job_id,
            {"filename": "take.mp4", "subfolder": "video", "type": "output"},
        )
        self.assertEqual(identified.state, "ready")
        self.assertIsNotNone(identified.provider_output_identity_json)
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.fail_ready_without_output(backfill_wins.studio_job_id, "output_invalid")
        self.assertEqual(self.store.get_job(backfill_wins.studio_job_id), identified)

        repair_wins = self.store.create_or_get_job(
            self.request("legacy-repair-wins"),
            connection_id="legacy-repair-wins",
            state="ready",
        )
        failed = self.store.fail_ready_without_output(repair_wins.studio_job_id, "output_invalid")
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.backfill_ready_output_identity(
                repair_wins.studio_job_id,
                {"filename": "take.mp4", "subfolder": "video", "type": "output"},
            )
        self.assertEqual(self.store.get_job(repair_wins.studio_job_id), failed)

    def test_ready_output_backfill_and_failure_repair_are_atomic_under_race(self) -> None:
        record = self.store.create_or_get_job(
            self.request("legacy-ready-race"),
            connection_id="legacy-ready-race",
            state="ready",
        )
        stores = [self.store_module.JobStore(self.db_path), self.store_module.JobStore(self.db_path)]
        barrier = threading.Barrier(2)
        outcomes: list[tuple[str, object]] = []
        outcomes_lock = threading.Lock()

        def backfill() -> None:
            try:
                barrier.wait(timeout=5)
                value = stores[0].backfill_ready_output_identity(
                    record.studio_job_id,
                    {"filename": "take.mp4", "subfolder": "video", "type": "output"},
                )
                outcome = ("backfill", value)
            except Exception as exc:  # asserted below; preserve the domain outcome
                outcome = ("error", exc)
            with outcomes_lock:
                outcomes.append(outcome)

        def repair() -> None:
            try:
                barrier.wait(timeout=5)
                value = stores[1].fail_ready_without_output(record.studio_job_id, "output_invalid")
                outcome = ("repair", value)
            except Exception as exc:  # asserted below; preserve the domain outcome
                outcome = ("error", exc)
            with outcomes_lock:
                outcomes.append(outcome)

        threads = [threading.Thread(target=backfill), threading.Thread(target=repair)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
        for store in stores:
            store.close()

        self.assertEqual(len(outcomes), 2)
        self.assertEqual([kind for kind, _ in outcomes].count("error"), 1)
        error = next(value for kind, value in outcomes if kind == "error")
        self.assertIsInstance(error, self.store_module.InvalidRequestError)
        final = self.store.get_job(record.studio_job_id)
        if final.state == "ready":
            self.assertIsNone(final.reason_code)
            self.assertIsNotNone(final.provider_output_identity_json)
        else:
            self.assertEqual(final.state, "failed")
            self.assertEqual(final.reason_code, "output_invalid")
            self.assertIsNone(final.provider_output_identity_json)

    def test_direct_sql_legacy_output_repair_allows_only_exact_safe_shape(self) -> None:
        repairable = self.store.create_or_get_job(
            self.request("direct-legacy-repair"),
            connection_id="direct-legacy-repair",
            state="ready",
        )
        bad_reason = self.store.create_or_get_job(
            self.request("direct-legacy-bad-reason"),
            connection_id="direct-legacy-bad-reason",
            state="ready",
        )
        foreign_request = self.request("direct-legacy-foreign")
        object.__setattr__(foreign_request, "provider_id", "flux3-managed")
        foreign = self.store.create_or_get_job(
            foreign_request,
            connection_id="direct-legacy-foreign",
            state="ready",
        )
        identified = self.store.create_or_get_job(
            self.request("direct-legacy-identified"),
            connection_id="direct-legacy-identified",
            state="ready",
        )
        self.store.set_output_identity(identified.studio_job_id, {"filename": "take.mp4"})

        connection = sqlite3.connect(self.db_path)
        try:
            connection.execute(
                "UPDATE studio_jobs SET state = 'failed', reason_code = 'output_missing' WHERE studio_job_id = ?",
                (repairable.studio_job_id,),
            )
            connection.commit()
            for studio_job_id, reason_code in (
                (bad_reason.studio_job_id, "execution_failed"),
                (foreign.studio_job_id, "output_invalid"),
                (identified.studio_job_id, "output_invalid"),
            ):
                with self.subTest(studio_job_id=studio_job_id, reason_code=reason_code):
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            "UPDATE studio_jobs SET state = 'failed', reason_code = ? WHERE studio_job_id = ?",
                            (reason_code, studio_job_id),
                        )
                    connection.rollback()
        finally:
            connection.close()

        repaired = self.store.get_job(repairable.studio_job_id)
        self.assertEqual(repaired.state, "failed")
        self.assertEqual(repaired.reason_code, "output_missing")
        self.assertEqual(self.store.get_job(bad_reason.studio_job_id), bad_reason)
        self.assertEqual(self.store.get_job(foreign.studio_job_id), foreign)
        self.assertEqual(self.store.get_job(identified.studio_job_id).state, "ready")

    def test_fail_ready_without_output_rejects_every_neighboring_terminal_shape(self) -> None:
        identified = self.store.create_or_get_job(
            self.request("legacy-ready-identified"),
            connection_id="legacy-ready-identified",
            state="ready",
        )
        self.store.set_output_identity(identified.studio_job_id, {"filename": "take.mp4"})
        failed = self.store.create_or_get_job(
            self.request("legacy-already-failed"),
            connection_id="legacy-already-failed",
            state="failed",
        )
        foreign_request = self.request("legacy-foreign-provider")
        object.__setattr__(foreign_request, "provider_id", "flux3-managed")
        foreign = self.store.create_or_get_job(
            foreign_request,
            connection_id="legacy-foreign-provider",
            state="ready",
        )
        cases = (
            (identified.studio_job_id, "output_invalid"),
            (failed.studio_job_id, "output_invalid"),
            (foreign.studio_job_id, "output_invalid"),
            (identified.studio_job_id, "execution_failed"),
        )
        for studio_job_id, reason_code in cases:
            with self.subTest(studio_job_id=studio_job_id, reason_code=reason_code):
                before = self.store.get_job(studio_job_id)
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.fail_ready_without_output(studio_job_id, reason_code)
                self.assertEqual(self.store.get_job(studio_job_id), before)

    def test_create_and_transition_normalize_malformed_state_inputs(self) -> None:
        invalid_states = ([], {}, None, 1, "", UnhashableText("queued"))
        for index, state in enumerate(invalid_states):
            with self.subTest(operation="create", state=state):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.create_or_get_job(
                        self.request(f"invalid-state-create-{index}"),
                        connection_id=f"invalid-state-create-{index}",
                        state=state,
                    )
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        record = self.store.create_or_get_job(self.request("invalid-state-transition"), connection_id="invalid-state-transition")
        for state in invalid_states:
            with self.subTest(operation="transition", state=state):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.transition(record.studio_job_id, state)
                self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_sqlite_admission_allows_only_one_nonterminal_comfy_job_per_connection(self) -> None:
        stores = [self.store_module.JobStore(self.db_path), self.store_module.JobStore(self.db_path)]
        barrier = threading.Barrier(2)
        outcomes: list[tuple[str, object]] = []
        outcomes_lock = threading.Lock()

        def attempt(index: int) -> None:
            try:
                barrier.wait(timeout=5)
                record = stores[index].create_or_get_job(
                    self.request(f"client-{index + 10}"),
                    connection_id="same-comfy-connection",
                )
                outcome = ("created", record.studio_job_id)
            except Exception as exc:  # asserted below; do not hide the domain outcome
                outcome = ("error", exc)
            with outcomes_lock:
                outcomes.append(outcome)

        threads = [threading.Thread(target=attempt, args=(index,)) for index in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
        for store in stores:
            store.close()

        self.assertEqual(len(outcomes), 2)
        self.assertEqual([kind for kind, _ in outcomes].count("created"), 1)
        errors = [value for kind, value in outcomes if kind == "error"]
        self.assertEqual(len(errors), 1)
        self.assertIsInstance(errors[0], self.store_module.ProviderBusyError)
        self.assertEqual(errors[0].reason_code, "provider_busy")

    def test_terminal_job_releases_comfy_admission_and_external_jobs_are_not_ledger_owned(self) -> None:
        first = self.store.create_or_get_job(self.request("client-a"), connection_id="same")
        with self.assertRaises(self.store_module.ProviderBusyError):
            self.store.create_or_get_job(self.request("client-b"), connection_id="same")
        self.store.transition(first.studio_job_id, "failed", reason_code="execution_failed")
        second = self.store.create_or_get_job(self.request("client-b"), connection_id="same")
        self.assertNotEqual(first.studio_job_id, second.studio_job_id)
        self.assertEqual(self.store.count_jobs(), 2)

    def test_publication_lease_has_one_transactional_owner_and_published_state_is_idempotent(self) -> None:
        record = self.store.create_or_get_job(
            self.request(),
            connection_id="lease-test",
            frozen_destination="C:" + chr(92) + "renders",
        )
        self.store.set_output_identity(
            record.studio_job_id,
            {"filename": "take.mp4", "subfolder": "renders"},
        )
        self.store.transition(record.studio_job_id, "ready")
        stores = [self.store_module.JobStore(self.db_path), self.store_module.JobStore(self.db_path)]
        barrier = threading.Barrier(2)
        leases: list[object] = []
        leases_lock = threading.Lock()

        def acquire(store: object, owner: str) -> None:
            barrier.wait(timeout=5)
            lease = store.acquire_publication_lease(record.studio_job_id, owner, now=100.0, lease_seconds=10)
            with leases_lock:
                leases.append(lease)

        threads = [
            threading.Thread(target=acquire, args=(stores[0], "publisher-a")),
            threading.Thread(target=acquire, args=(stores[1], "publisher-b")),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=10)
        self.assertEqual(sum(lease is not None for lease in leases), 1)
        winner = next(lease for lease in leases if lease is not None)
        loser_owner = "publisher-b" if winner.owner_id == "publisher-a" else "publisher-a"
        with self.assertRaises(self.store_module.LeaseConflictError):
            self.store.release_publication_lease(record.studio_job_id, loser_owner, "wrong-token", now=101.0)

        self.store.release_publication_lease(
            record.studio_job_id,
            winner.owner_id,
            winner.token,
            now=102.0,
            published_path=r"C:\renders\take.mp4",
            source_media_sha256="source-hash",
            published_file_sha256="published-hash",
        )
        published = self.store.get_job(record.studio_job_id)
        self.assertEqual(published.publication_state, "published")
        self.assertEqual(published.published_path, r"C:\renders\take.mp4")
        self.assertEqual(published.source_media_sha256, "source-hash")
        self.assertEqual(published.published_file_sha256, "published-hash")
        self.assertIsNone(
            self.store.acquire_publication_lease(record.studio_job_id, "new-owner", now=103.0, lease_seconds=10)
        )
        for store in stores:
            store.close()

    def test_api_publication_preserves_lease_audit_across_close_and_reopen(self) -> None:
        destination = "C:" + chr(92) + "renders"
        record = self.store.create_or_get_job(
            self.request("publication-restart-durability"),
            connection_id="publication-restart-durability",
            frozen_destination=destination,
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        self.store.transition(record.studio_job_id, "ready")
        lease = self.store.acquire_publication_lease(
            record.studio_job_id,
            "restart-owner",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(lease)

        published = self.store.release_publication_lease(
            record.studio_job_id,
            lease.owner_id,
            lease.token,
            now=101.0,
            published_path=destination + chr(92) + "take.mp4",
            source_media_sha256="source-hash",
            published_file_sha256="published-hash",
        )
        self.assertEqual(
            (
                published.publication_lease_owner,
                published.publication_lease_token,
                published.publication_lease_expires_at,
            ),
            (lease.owner_id, lease.token, lease.expires_at),
        )

        self.store.close()
        reopened = self.store_module.JobStore(self.db_path)
        try:
            restored = reopened.get_job(record.studio_job_id)
            self.assertEqual(restored.publication_state, "published")
            self.assertEqual(restored.published_path, destination + chr(92) + "take.mp4")
            self.assertEqual(
                (
                    restored.publication_lease_owner,
                    restored.publication_lease_token,
                    restored.publication_lease_expires_at,
                ),
                (lease.owner_id, lease.token, lease.expires_at),
            )
        finally:
            reopened.close()

    def test_release_without_publication_clears_lease_and_allows_reclaim(self) -> None:
        record = self.store.create_or_get_job(
            self.request("publication-release-reclaim"),
            connection_id="publication-release-reclaim",
            frozen_destination="C:" + chr(92) + "renders",
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        self.store.transition(record.studio_job_id, "ready")
        first = self.store.acquire_publication_lease(
            record.studio_job_id,
            "release-owner",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(first)

        released = self.store.release_publication_lease(
            record.studio_job_id,
            first.owner_id,
            first.token,
            now=101.0,
        )
        self.assertEqual(released.publication_state, "unpublished")
        self.assertIsNone(released.publication_lease_owner)
        self.assertIsNone(released.publication_lease_token)
        self.assertIsNone(released.publication_lease_expires_at)

        reclaimed = self.store.acquire_publication_lease(
            record.studio_job_id,
            "reclaim-owner",
            now=102.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(reclaimed)
        self.assertEqual(reclaimed.owner_id, "reclaim-owner")

    def test_published_transition_allows_only_null_or_identical_new_lease_fields(self) -> None:
        destination = "C:" + chr(92) + "renders"
        record = self.store.create_or_get_job(
            self.request("published-transition-lease-match"),
            connection_id="published-transition-lease-match",
            frozen_destination=destination,
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        self.store.transition(record.studio_job_id, "ready")
        lease = self.store.acquire_publication_lease(
            record.studio_job_id,
            "published-transition-owner",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(lease)

        connection = self.store._connect()
        try:
            metadata = (
                destination + chr(92) + "take.mp4",
                "source-hash",
                "published-hash",
                record.studio_job_id,
            )
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    """
                    UPDATE studio_jobs
                    SET publication_state = 'published', published_path = ?,
                        source_media_sha256 = ?, published_file_sha256 = ?,
                        publication_lease_owner = ?, publication_lease_token = ?,
                        publication_lease_expires_at = ?
                    WHERE studio_job_id = ?
                    """,
                    (
                        metadata[0],
                        metadata[1],
                        metadata[2],
                        "replacement-owner",
                        "replacement-token",
                        lease.expires_at,
                        metadata[3],
                    ),
                )
            connection.rollback()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    """
                    UPDATE studio_jobs
                    SET publication_state = 'published', published_path = ?,
                        source_media_sha256 = ?, published_file_sha256 = ?,
                        publication_lease_owner = ?, publication_lease_token = NULL,
                        publication_lease_expires_at = ?
                    WHERE studio_job_id = ?
                    """,
                    (
                        metadata[0],
                        metadata[1],
                        metadata[2],
                        lease.owner_id,
                        lease.expires_at,
                        metadata[3],
                    ),
                )
            connection.rollback()
            connection.execute(
                """
                UPDATE studio_jobs
                SET publication_state = 'published', published_path = ?,
                    source_media_sha256 = ?, published_file_sha256 = ?,
                    publication_lease_owner = ?, publication_lease_token = ?,
                    publication_lease_expires_at = ?
                WHERE studio_job_id = ?
                """,
                (
                    metadata[0],
                    metadata[1],
                    metadata[2],
                    lease.owner_id,
                    lease.token,
                    lease.expires_at,
                    metadata[3],
                ),
            )
            connection.commit()
        finally:
            connection.close()

        published = self.store.get_job(record.studio_job_id)
        self.assertEqual(published.publication_state, "published")
        self.assertEqual(published.publication_lease_owner, lease.owner_id)
        self.assertEqual(published.publication_lease_token, lease.token)
        self.assertEqual(published.publication_lease_expires_at, lease.expires_at)

    def test_publication_published_transition_allows_legacy_all_null_lease_fields(self) -> None:
        backslash = chr(92)
        scenarios = [("fresh", self.db_path, self.store, None)]
        legacy_path = Path(self.tempdir.name) / "published-transition-v2.sqlite3"
        self._create_v2_database(legacy_path)
        scenarios.append(("v2", legacy_path, self.store_module.JobStore(legacy_path), self._create_v2_database))

        for scenario_name, database_path, scenario_store, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"published-transition-{scenario_name}"),
                            connection_id=f"published-transition-{scenario_name}",
                            frozen_destination="C:" + backslash + "renders",
                        )
                    else:
                        record = scenario_store.get_job("studio:v2")
                    scenario_store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                    scenario_store.transition(record.studio_job_id, "ready")
                    lease = scenario_store.acquire_publication_lease(
                        record.studio_job_id,
                        "published-transition-owner",
                        now=100.0,
                        lease_seconds=100.0,
                    )
                    self.assertIsNotNone(lease)

                    connection = scenario_store._connect()
                    try:
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                """
                                UPDATE studio_jobs
                                SET publication_state = 'published', published_path = ?,
                                    source_media_sha256 = ?, published_file_sha256 = ?,
                                    publication_lease_owner = NULL
                                WHERE studio_job_id = ?
                                """,
                                (
                                    "C:" + backslash + "renders" + backslash + "take.mp4",
                                    "source-hash",
                                    "published-hash",
                                    record.studio_job_id,
                                ),
                            )
                        connection.rollback()
                        connection.execute(
                            """
                            UPDATE studio_jobs
                            SET publication_state = 'published', published_path = ?,
                                source_media_sha256 = ?, published_file_sha256 = ?,
                                publication_lease_owner = NULL,
                                publication_lease_token = NULL,
                                publication_lease_expires_at = NULL
                            WHERE studio_job_id = ?
                            """,
                            (
                                "C:" + backslash + "renders" + backslash + "take.mp4",
                                "source-hash",
                                "published-hash",
                                record.studio_job_id,
                            ),
                        )
                        connection.commit()
                        connection.execute(
                            "UPDATE studio_jobs SET publication_state = 'published' WHERE studio_job_id = ?",
                            (record.studio_job_id,),
                        )
                        connection.commit()
                    finally:
                        connection.close()
                    published = scenario_store.get_job(record.studio_job_id)
                    self.assertEqual(published.publication_state, "published")
                    self.assertIsNone(published.publication_lease_owner)
                    self.assertIsNone(published.publication_lease_token)
                    self.assertIsNone(published.publication_lease_expires_at)
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_expired_publication_lease_is_reclaimable_but_old_owner_cannot_release(self) -> None:
        record = self.store.create_or_get_job(
            self.request(),
            connection_id="lease-expiry",
            frozen_destination="C:" + chr(92) + "renders",
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        self.store.transition(record.studio_job_id, "ready")
        first = self.store.acquire_publication_lease(record.studio_job_id, "owner-a", now=10.0, lease_seconds=5)
        self.assertIsNotNone(first)
        second = self.store.acquire_publication_lease(record.studio_job_id, "owner-b", now=16.0, lease_seconds=5)
        self.assertIsNotNone(second)
        self.assertNotEqual(first.token, second.token)
        with self.assertRaises(self.store_module.LeaseConflictError):
            self.store.release_publication_lease(record.studio_job_id, "owner-a", first.token, now=16.1)
        self.store.release_publication_lease(record.studio_job_id, "owner-b", second.token, now=17.0)
        self.assertEqual(self.store.get_job(record.studio_job_id).publication_state, "unpublished")

    def test_publication_lease_rejects_nonfinite_or_overflow_seconds(self) -> None:
        record = self.store.create_or_get_job(
            self.request(),
            connection_id="lease-validation",
            frozen_destination="C:" + chr(92) + "renders",
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        self.store.transition(record.studio_job_id, "ready")
        for lease_seconds in (float("nan"), float("inf"), float("-inf"), 10**400):
            with self.subTest(lease_seconds=lease_seconds):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.acquire_publication_lease(
                        record.studio_job_id,
                        "owner-invalid",
                        now=100.0,
                        lease_seconds=lease_seconds,
                    )
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        valid = self.store.acquire_publication_lease(
            record.studio_job_id,
            "owner-valid",
            now=100.0,
            lease_seconds=2.5,
        )
        self.assertIsNotNone(valid)
        self.assertEqual(valid.expires_at, 102.5)

    def test_corrupted_persisted_lifecycle_stamp_and_request_fields_fail_closed(self) -> None:
        state_record = self.store.create_or_get_job(
            self.request("corrupt-persisted-state"),
            connection_id="corrupt-persisted-state",
        )
        stamp_record = self.store.create_or_get_job(
            self.request("corrupt-persisted-stamp"),
            connection_id="corrupt-persisted-stamp",
        )
        request_record = self.store.create_or_get_job(
            self.request("corrupt-persisted-request"),
            connection_id="corrupt-persisted-request",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET state = ? WHERE studio_job_id = ?",
                ("corrupt-state", state_record.studio_job_id),
            )
            connection.execute(
                "UPDATE studio_jobs SET stamp_state = ? WHERE studio_job_id = ?",
                ("corrupt-stamp-state", stamp_record.studio_job_id),
            )
            connection.execute(
                "UPDATE studio_jobs SET request_json = ? WHERE studio_job_id = ?",
                ("not-json", request_record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(state_record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.transition(state_record.studio_job_id, "running")
        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(stamp_record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.begin_stamp(stamp_record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(request_record.studio_job_id)

        valid_record = self.store.create_or_get_job(
            self.request("request-property-validation"),
            connection_id="request-property-validation",
        )
        object.__setattr__(valid_record, "request_json", "not-json")
        with self.assertRaises(self.store_module.SchemaError):
            valid_record.request

        connection = sqlite3.connect(self.db_path)
        try:
            self.assertEqual(
                connection.execute(
                    "SELECT state FROM studio_jobs WHERE studio_job_id = ?",
                    (state_record.studio_job_id,),
                ).fetchone()[0],
                "corrupt-state",
            )
            self.assertEqual(
                connection.execute(
                    "SELECT stamp_state FROM studio_jobs WHERE studio_job_id = ?",
                    (stamp_record.studio_job_id,),
                ).fetchone()[0],
                "corrupt-stamp-state",
            )
            self.assertEqual(
                connection.execute(
                    "SELECT request_json FROM studio_jobs WHERE studio_job_id = ?",
                    (request_record.studio_job_id,),
                ).fetchone()[0],
                "not-json",
            )
        finally:
            connection.close()

    def test_corrupted_durable_scalar_reads_raise_schema_error_in_lease_and_stamp_paths(self) -> None:
        lease_record = self.store.create_or_get_job(
            self.request("corrupt-lease-read"),
            connection_id="corrupt-lease-read",
            frozen_destination="C:" + chr(92) + "renders",
            state="ready",
        )
        self.store.set_output_identity(lease_record.studio_job_id, {"filename": "take.mp4"})
        stamp_record = self.store.create_or_get_job(
            self.request("corrupt-stamp-read"),
            connection_id="corrupt-stamp-read",
        )

        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET publication_lease_expires_at = ? WHERE studio_job_id = ?",
                ("not-a-lease-expiry", lease_record.studio_job_id),
            )
            connection.execute(
                "UPDATE studio_jobs SET stamp_attempt_count = ? WHERE studio_job_id = ?",
                ("not-an-attempt-count", stamp_record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.acquire_publication_lease(
                lease_record.studio_job_id,
                "corrupt-lease-owner",
                now=100.0,
                lease_seconds=10.0,
            )
        with self.assertRaises(self.store_module.SchemaError):
            self.store.begin_stamp(stamp_record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.finish_stamp(stamp_record.studio_job_id, success=True)

    def test_corrupted_publication_state_fails_closed_on_deserialization_and_mutations(self) -> None:
        record = self.store.create_or_get_job(
            self.request("corrupt-publication-state"),
            connection_id="corrupt-publication-state",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET publication_state = ? WHERE studio_job_id = ?",
                ("bogus-publication-state", record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.transition(record.studio_job_id, "running")
        with self.assertRaises(self.store_module.SchemaError):
            self.store.begin_stamp(record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.finish_stamp(record.studio_job_id, success=True)

    def test_corrupted_publication_lease_and_metadata_fail_closed_on_deserialization(self) -> None:
        lease_record = self.store.create_or_get_job(
            self.request("corrupt-publication-lease-fields"),
            connection_id="corrupt-publication-lease-fields",
        )
        metadata_record = self.store.create_or_get_job(
            self.request("corrupt-publication-metadata-fields"),
            connection_id="corrupt-publication-metadata-fields",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET publication_lease_owner = ?, publication_lease_token = ? WHERE studio_job_id = ?",
                ("", "  ", lease_record.studio_job_id),
            )
            connection.execute(
                "UPDATE studio_jobs SET published_path = ? WHERE studio_job_id = ?",
                ("C:" + chr(92) + "renders" + chr(92) + "orphan.mp4", metadata_record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(lease_record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(metadata_record.studio_job_id)

    def test_persisted_publication_relation_corruption_fails_closed_on_reads_mutations_and_count(self) -> None:
        record = self.store.create_or_get_job(
            self.request("corrupt-publication-relation"),
            connection_id="corrupt-publication-relation",
        )
        before = self.store.get_job(record.studio_job_id)
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                """
                UPDATE studio_jobs
                SET publication_lease_owner = ?, publication_lease_token = ?,
                    publication_lease_expires_at = ?
                WHERE studio_job_id = ?
                """,
                ("orphan-owner", "orphan-token", 100.0, record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_by_client_request_id(record.client_request_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.transition(record.studio_job_id, "running")
        with self.assertRaises(self.store_module.SchemaError):
            self.store.count_jobs()

        connection = sqlite3.connect(self.db_path)
        try:
            current = connection.execute(
                "SELECT state, publication_state, publication_lease_owner, publication_lease_token, publication_lease_expires_at FROM studio_jobs WHERE studio_job_id = ?",
                (record.studio_job_id,),
            ).fetchone()
        finally:
            connection.close()
        self.assertEqual(current, (before.state, "unpublished", "orphan-owner", "orphan-token", 100.0))

    def test_trigger_bypassed_contract3_published_path_outside_destination_fails_closed(self) -> None:
        destination = "C:" + chr(92) + "renders"
        record = self.store.create_or_get_job(
            self.request("trigger-bypassed-published-path"),
            connection_id="trigger-bypassed-published-path",
            frozen_destination=destination,
            state="ready",
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4", "type": "output"})
        lease = self.store.acquire_publication_lease(
            record.studio_job_id,
            "trigger-bypass-publisher",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(lease)
        self.store.release_publication_lease(
            record.studio_job_id,
            lease.owner_id,
            lease.token,
            now=101.0,
            published_path=destination + chr(92) + "take.mp4",
            source_media_sha256="source-hash",
            published_file_sha256="published-hash",
        )
        outside = "C:" + chr(92) + "other" + chr(92) + "escaped.mp4"
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = " + chr(39) + "trigger" + chr(39) + " AND tbl_name = " + chr(39) + "studio_jobs" + chr(39)
                )
            ]
            for trigger_name in trigger_names:
                connection.execute("DROP TRIGGER " + chr(34) + trigger_name + chr(34))
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET published_path = ? WHERE studio_job_id = ?",
                (outside, record.studio_job_id),
            )
            connection.commit()
            persisted = connection.execute(
                "SELECT published_path FROM studio_jobs WHERE studio_job_id = ?",
                (record.studio_job_id,),
            ).fetchone()
        finally:
            connection.close()
        self.assertEqual(persisted[0], outside)

        lookups = {
            "studio_job_id": lambda: self.store.get_job(record.studio_job_id),
            "client_request_id": lambda: self.store.get_by_client_request_id(record.client_request_id),
        }
        for lookup_name, lookup in lookups.items():
            with self.subTest(lookup=lookup_name):
                with self.assertRaises(self.store_module.SchemaError) as caught:
                    lookup()
                self.assertEqual(str(caught.exception), "invalid Studio ledger published path relation")
                self.assertIsInstance(caught.exception.__cause__, self.store_module.InvalidRequestError)
                self.assertNotIn(outside, str(caught.exception))
                self.assertNotIn(destination, str(caught.exception))

        mutations = {
            "count": lambda: self.store.count_jobs(),
            "transition": lambda: self.store.transition(record.studio_job_id, "ready"),
            "provider_job": lambda: self.store.update_provider_job(record.studio_job_id, "provider-job"),
            "output_identity": lambda: self.store.set_output_identity(
                record.studio_job_id,
                {"filename": "take.mp4", "type": "output"},
            ),
            "acquire_publication": lambda: self.store.acquire_publication_lease(
                record.studio_job_id,
                "other-publisher",
                now=102.0,
                lease_seconds=10.0,
            ),
            "release_publication": lambda: self.store.release_publication_lease(
                record.studio_job_id,
                lease.owner_id,
                lease.token,
                now=102.0,
            ),
            "begin_stamp": lambda: self.store.begin_stamp(record.studio_job_id),
            "finish_stamp": lambda: self.store.finish_stamp(record.studio_job_id, success=True),
        }
        for mutation_name, mutation in mutations.items():
            with self.subTest(mutation=mutation_name):
                with self.assertRaises(self.store_module.SchemaError):
                    mutation()

        connection = sqlite3.connect(self.db_path)
        try:
            unchanged = connection.execute(
                "SELECT state, publication_state, published_path, source_media_sha256, published_file_sha256 "
                "FROM studio_jobs WHERE studio_job_id = ?",
                (record.studio_job_id,),
            ).fetchone()
        finally:
            connection.close()
        self.assertEqual(
            unchanged,
            ("ready", "published", outside, "source-hash", "published-hash"),
        )

    def test_publication_relation_shape_matrix_fails_closed_without_mutation(self) -> None:
        destination = "C:" + chr(92) + "renders"
        cases = {}
        requests = {}

        def create(client_request_id: str, *, state: str = "queued", with_output: bool = False):
            request = self.request(client_request_id)
            requests[client_request_id] = request
            record = self.store.create_or_get_job(
                request,
                connection_id=client_request_id,
                frozen_destination=destination,
                state=state,
            )
            if with_output:
                self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                record = self.store.get_job(record.studio_job_id)
            return record

        cases["unpublished_lease"] = create("relation-unpublished-lease")
        cases["unpublished_metadata"] = create("relation-unpublished-metadata")
        publishing_state = create("relation-publishing-state", state="ready", with_output=True)
        publishing_lease = self.store.acquire_publication_lease(
            publishing_state.studio_job_id,
            "publishing-owner",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(publishing_lease)
        cases["publishing_state"] = publishing_state
        publishing_output = create("relation-publishing-output", state="ready", with_output=True)
        output_lease = self.store.acquire_publication_lease(
            publishing_output.studio_job_id,
            "publishing-output-owner",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(output_lease)
        cases["publishing_output"] = publishing_output
        publishing_partial_lease = create("relation-publishing-lease", state="ready", with_output=True)
        partial_lease = self.store.acquire_publication_lease(
            publishing_partial_lease.studio_job_id,
            "publishing-lease-owner",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(partial_lease)
        cases["publishing_lease"] = publishing_partial_lease

        def publish(client_request_id: str):
            record = create(client_request_id, state="ready", with_output=True)
            lease = self.store.acquire_publication_lease(
                record.studio_job_id,
                client_request_id + "-owner",
                now=100.0,
                lease_seconds=100.0,
            )
            self.assertIsNotNone(lease)
            return self.store.release_publication_lease(
                record.studio_job_id,
                lease.owner_id,
                lease.token,
                now=101.0,
                published_path=destination + chr(92) + client_request_id + ".mp4",
                source_media_sha256="source-hash",
                published_file_sha256="published-hash",
            )

        cases["published_metadata"] = publish("relation-published-metadata")
        cases["published_lease"] = publish("relation-published-lease")
        cases["published_state"] = publish("relation-published-state")
        cases["published_output"] = publish("relation-published-output")

        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            updates = (
                (
                    "unpublished_lease",
                    "publication_lease_owner = ?, publication_lease_token = ?, publication_lease_expires_at = ?",
                    ("orphan-owner", "orphan-token", 100.0),
                ),
                (
                    "unpublished_metadata",
                    "published_path = ?, source_media_sha256 = ?, published_file_sha256 = ?",
                    (destination + chr(92) + "orphan.mp4", "source-hash", "published-hash"),
                ),
                (
                    "publishing_state",
                    "state = ?",
                    ("queued",),
                ),
                (
                    "publishing_output",
                    "provider_output_identity_json = ?",
                    (None,),
                ),
                (
                    "publishing_lease",
                    "publication_lease_token = ?",
                    (None,),
                ),
                (
                    "published_metadata",
                    "source_media_sha256 = ?",
                    (None,),
                ),
                (
                    "published_lease",
                    "publication_lease_owner = ?, publication_lease_token = ?, publication_lease_expires_at = ?",
                    ("partial-owner", None, None),
                ),
                (
                    "published_state",
                    "state = ?",
                    ("queued",),
                ),
                (
                    "published_output",
                    "provider_output_identity_json = ?",
                    ("not-json",),
                ),
            )
            for case_name, assignment, values in updates:
                record = cases[case_name]
                connection.execute(
                    f"UPDATE studio_jobs SET {assignment} WHERE studio_job_id = ?",
                    (*values, record.studio_job_id),
                )
            connection.commit()
        finally:
            connection.close()

        for case_name, record in cases.items():
            with self.subTest(case=case_name):
                with self.assertRaises(self.store_module.SchemaError):
                    self.store.get_job(record.studio_job_id)
                with self.assertRaises(self.store_module.SchemaError):
                    self.store.get_by_client_request_id(record.client_request_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.count_jobs()

        corrupt = cases["unpublished_lease"]

        def raw_row(studio_job_id: str):
            connection = sqlite3.connect(self.db_path)
            try:
                return connection.execute(
                    "SELECT state, stamp_state, stamp_attempt_count, publication_state, publication_lease_owner, publication_lease_token, publication_lease_expires_at, published_path, source_media_sha256, published_file_sha256 FROM studio_jobs WHERE studio_job_id = ?",
                    (studio_job_id,),
                ).fetchone()
            finally:
                connection.close()

        before = raw_row(corrupt.studio_job_id)
        request = requests["relation-unpublished-lease"]
        calls = (
            lambda: self.store.create_or_get_job(
                request,
                connection_id=corrupt.connection_id,
                frozen_destination=corrupt.frozen_destination,
            ),
            lambda: self.store.transition(corrupt.studio_job_id, "running"),
            lambda: self.store.update_provider_job(corrupt.studio_job_id, "provider-job"),
            lambda: self.store.set_output_identity(corrupt.studio_job_id, {"filename": "take.mp4"}),
            lambda: self.store.backfill_ready_output_identity(corrupt.studio_job_id, {"filename": "take.mp4"}),
            lambda: self.store.fail_ready_without_output(corrupt.studio_job_id, "output_missing"),
            lambda: self.store.acquire_publication_lease(corrupt.studio_job_id, "another-owner", now=10.0),
            lambda: self.store.release_publication_lease(
                corrupt.studio_job_id,
                "orphan-owner",
                "orphan-token",
                now=10.0,
            ),
            lambda: self.store.begin_stamp(corrupt.studio_job_id),
            lambda: self.store.finish_stamp(corrupt.studio_job_id, success=True),
        )
        for call in calls:
            with self.assertRaises(self.store_module.SchemaError):
                call()
        self.assertEqual(raw_row(corrupt.studio_job_id), before)

    def test_mutation_paths_validate_persisted_row_before_writing(self) -> None:
        state_record = self.store.create_or_get_job(
            self.request("prewrite-corrupt-state"),
            connection_id="prewrite-corrupt-state",
        )
        stamp_record = self.store.create_or_get_job(
            self.request("prewrite-corrupt-stamp"),
            connection_id="prewrite-corrupt-stamp",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET request_json = ? WHERE studio_job_id = ?",
                ("not-json", state_record.studio_job_id),
            )
            connection.execute(
                "UPDATE studio_jobs SET state = ? WHERE studio_job_id = ?",
                ("bogus-state", stamp_record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.transition(state_record.studio_job_id, "running")
        connection = sqlite3.connect(self.db_path)
        try:
            persisted_state = connection.execute(
                "SELECT state FROM studio_jobs WHERE studio_job_id = ?",
                (state_record.studio_job_id,),
            ).fetchone()[0]
            persisted_stamp_state = connection.execute(
                "SELECT stamp_state FROM studio_jobs WHERE studio_job_id = ?",
                (stamp_record.studio_job_id,),
            ).fetchone()[0]
        finally:
            connection.close()
        self.assertEqual(persisted_state, "queued")
        self.assertEqual(persisted_stamp_state, "not_started")
        with self.assertRaises(self.store_module.SchemaError):
            self.store.begin_stamp(stamp_record.studio_job_id)

    def test_blob_corrupted_immutable_text_fields_fail_closed_on_read(self) -> None:
        fields = (
            "client_request_id",
            "provider_id",
            "target_id",
            "connection_id",
            "frozen_destination",
            "requested_basename",
            "request_hash",
        )
        for index, field in enumerate(fields):
            with self.subTest(field=field):
                record = self.store.create_or_get_job(
                    self.request(f"blob-corrupt-{index}"),
                    connection_id=f"blob-corrupt-{index}",
                )
                connection = sqlite3.connect(self.db_path)
                try:
                    trigger_names = [
                        row[0]
                        for row in connection.execute(
                            "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                        )
                    ]
                    for trigger_name in trigger_names:
                        connection.execute(f'DROP TRIGGER "{trigger_name}"')
                    connection.execute("PRAGMA ignore_check_constraints = ON")
                    connection.execute(
                        f"UPDATE studio_jobs SET {field} = ? WHERE studio_job_id = ?",
                        (sqlite3.Binary(b"\x00\x01"), record.studio_job_id),
                    )
                    connection.commit()
                finally:
                    connection.close()

                with self.assertRaises(self.store_module.SchemaError):
                    self.store.get_job(record.studio_job_id)

    def test_blob_corrupted_frozen_destination_fails_closed_on_mutations(self) -> None:
        record = self.store.create_or_get_job(
            self.request("blob-corrupt-dest-mut"),
            connection_id="blob-corrupt-dest-mut",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET frozen_destination = ? WHERE studio_job_id = ?",
                (sqlite3.Binary(b"\x00\x01"), record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.transition(record.studio_job_id, "running")
        with self.assertRaises(self.store_module.SchemaError):
            self.store.update_provider_job(record.studio_job_id, "provider-job-1")
        with self.assertRaises(self.store_module.SchemaError):
            self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        with self.assertRaises(self.store_module.SchemaError):
            self.store.begin_stamp(record.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.finish_stamp(record.studio_job_id, success=True)

    def test_blob_corrupted_frozen_destination_release_raises_stable_schema_error(self) -> None:
        destination = "C:" + chr(92) + "renders"
        record = self.store.create_or_get_job(
            self.request("blob-corrupt-dest-release"),
            connection_id="blob-corrupt-dest-release",
            frozen_destination=destination,
            state="ready",
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        lease = self.store.acquire_publication_lease(
            record.studio_job_id,
            "blob-release-owner",
            now=100.0,
            lease_seconds=1000.0,
        )
        self.assertIsNotNone(lease)

        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET frozen_destination = ? WHERE studio_job_id = ?",
                (sqlite3.Binary(b"\x00\x01"), record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.release_publication_lease(
                record.studio_job_id,
                "blob-release-owner",
                lease.token,
                now=200.0,
                published_path=destination + chr(92) + "take.mp4",
                source_media_sha256="a" * 64,
                published_file_sha256="b" * 64,
            )

    def test_stamp_attempts_are_durable_and_interrupted_pending_work_is_retryable(self) -> None:
        record = self.store.create_or_get_job(self.request(), connection_id="stamp")
        first = self.store.begin_stamp(record.studio_job_id)
        self.assertEqual((first.stamp_state, first.stamp_attempt_count), ("pending", 1))
        failed = self.store.finish_stamp(record.studio_job_id, success=False)
        self.assertEqual((failed.stamp_state, failed.stamp_attempt_count), ("failed", 1))
        second = self.store.begin_stamp(record.studio_job_id)
        self.assertEqual((second.stamp_state, second.stamp_attempt_count), ("pending", 2))
        succeeded = self.store.finish_stamp(record.studio_job_id, success=True)
        self.assertEqual((succeeded.stamp_state, succeeded.stamp_attempt_count), ("succeeded", 2))
        self.assertEqual(self.store.get_job(record.studio_job_id).stamp_state, "succeeded")

    def test_stamp_state_attempt_matrix_is_enforced_on_fresh_inserts_and_v2_migrations(self) -> None:
        connection = sqlite3.connect(self.db_path)
        try:
            for index, stamp_state in enumerate(("succeeded", "failed")):
                with self.subTest(fresh_stamp_state=stamp_state):
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            """
                            INSERT INTO studio_jobs (
                                studio_job_id, client_request_id, provider_id, target_id,
                                connection_id, request_json, request_hash, frozen_destination,
                                requested_basename, state, created_at, updated_at,
                                stamp_state, stamp_attempt_count
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                f"studio:fresh-invalid-stamp-{index}",
                                f"fresh-invalid-stamp-{index}",
                                "comfyui-local",
                                "minimax-h3-t2v",
                                f"fresh-invalid-stamp-{index}",
                                "{}",
                                f"fresh-invalid-stamp-{index}",
                                "C:" + chr(92) + "renders",
                                "take.mp4",
                                "queued",
                                1.0,
                                1.0,
                                stamp_state,
                                0,
                            ),
                        )
                    connection.rollback()
        finally:
            connection.close()

        invalid_path = Path(self.tempdir.name) / "invalid-stamp-v2.sqlite3"
        self._create_v2_database(invalid_path)
        connection = sqlite3.connect(invalid_path)
        try:
            connection.execute(
                "UPDATE studio_jobs SET stamp_state = 'succeeded', stamp_attempt_count = 0 WHERE studio_job_id = ?",
                ("studio:v2",),
            )
            connection.commit()
        finally:
            connection.close()
        with self.assertRaises(self.store_module.SchemaError):
            self.store_module.JobStore(invalid_path)

        valid_path = Path(self.tempdir.name) / "valid-stamp-v2.sqlite3"
        self._create_v2_database(valid_path)
        connection = sqlite3.connect(valid_path)
        try:
            connection.execute(
                "UPDATE studio_jobs SET stamp_state = 'succeeded', stamp_attempt_count = 1 WHERE studio_job_id = ?",
                ("studio:v2",),
            )
            connection.commit()
        finally:
            connection.close()
        migrated = self.store_module.JobStore(valid_path)
        try:
            self.assertEqual(
                (migrated.get_job("studio:v2").stamp_state, migrated.get_job("studio:v2").stamp_attempt_count),
                ("succeeded", 1),
            )
        finally:
            migrated.close()

    def test_finish_stamp_rejects_completion_without_an_attempt(self) -> None:
        record = self.store.create_or_get_job(self.request(), connection_id="stamp-zero-attempt")
        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.finish_stamp(record.studio_job_id, success=True)
        self.assertEqual(caught.exception.reason_code, "invalid_request")
        current = self.store.get_job(record.studio_job_id)
        self.assertEqual((current.stamp_state, current.stamp_attempt_count), ("not_started", 0))

    def test_finish_stamp_rejects_overwriting_succeeded_with_failed(self) -> None:
        record = self.store.create_or_get_job(self.request(), connection_id="stamp-succeeded-overwrite")
        self.store.begin_stamp(record.studio_job_id)
        succeeded = self.store.finish_stamp(record.studio_job_id, success=True)
        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.finish_stamp(record.studio_job_id, success=False)
        self.assertEqual(caught.exception.reason_code, "invalid_request")
        current = self.store.get_job(record.studio_job_id)
        self.assertEqual(current.stamp_state, "succeeded")
        self.assertEqual(current.stamp_attempt_count, succeeded.stamp_attempt_count)

    def test_finish_stamp_rejects_overwriting_failed_with_succeeded(self) -> None:
        record = self.store.create_or_get_job(self.request(), connection_id="stamp-failed-overwrite")
        self.store.begin_stamp(record.studio_job_id)
        failed = self.store.finish_stamp(record.studio_job_id, success=False)
        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.finish_stamp(record.studio_job_id, success=True)
        self.assertEqual(caught.exception.reason_code, "invalid_request")
        current = self.store.get_job(record.studio_job_id)
        self.assertEqual(current.stamp_state, "failed")
        self.assertEqual(current.stamp_attempt_count, failed.stamp_attempt_count)

    def test_finish_stamp_exact_terminal_repeats_are_idempotent_and_preserve_attempts(self) -> None:
        succeeded_record = self.store.create_or_get_job(self.request("stamp-repeat-succeeded"), connection_id="stamp-repeat-succeeded")
        self.store.begin_stamp(succeeded_record.studio_job_id)
        succeeded = self.store.finish_stamp(succeeded_record.studio_job_id, success=True)
        repeated_succeeded = self.store.finish_stamp(succeeded_record.studio_job_id, success=True)
        self.assertEqual(repeated_succeeded.stamp_state, "succeeded")
        self.assertEqual(repeated_succeeded.stamp_attempt_count, succeeded.stamp_attempt_count)
        self.assertEqual(repeated_succeeded.updated_at, succeeded.updated_at)

        failed_record = self.store.create_or_get_job(self.request("stamp-repeat-failed"), connection_id="stamp-repeat-failed")
        self.store.begin_stamp(failed_record.studio_job_id)
        failed = self.store.finish_stamp(failed_record.studio_job_id, success=False)
        repeated_failed = self.store.finish_stamp(failed_record.studio_job_id, success=False)
        self.assertEqual(repeated_failed.stamp_state, "failed")
        self.assertEqual(repeated_failed.stamp_attempt_count, failed.stamp_attempt_count)
        self.assertEqual(repeated_failed.updated_at, failed.updated_at)

    def test_create_rejects_cycles_while_constructing_generation_request(self) -> None:
        cyclic_args: dict[str, object] = {"prompt": "ok"}
        cyclic_args["self"] = cyclic_args
        cyclic_roots: list[object] = []
        cyclic_roots.append(cyclic_roots)

        for args, approved_roots, client_request_id in (
            (cyclic_args, [], "cycle-args"),
            ({"prompt": "ok"}, cyclic_roots, "cycle-roots"),
        ):
            with self.subTest(client_request_id=client_request_id):
                request = {
                    "schema": "studio.generation-request/1",
                    "client_request_id": client_request_id,
                    "provider_id": "comfyui-local",
                    "target_id": "minimax-h3-t2v",
                    "args": args,
                    "save_to": r"C:\renders\take.mp4",
                    "approved_roots": approved_roots,
                }
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.create_or_get_job(request, connection_id="cycle")
                self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_time_inputs_and_lease_expiry_overflow_are_stable_invalid_requests(self) -> None:
        for invalid_now in (10**400, float("nan"), float("inf"), float("-inf")):
            with self.subTest(invalid_now=invalid_now):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.create_or_get_job(
                        self.request(f"time-{len(str(invalid_now))}"),
                        connection_id="time-validation",
                        now=invalid_now,
                    )
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        record = self.store.create_or_get_job(self.request("time-valid"), connection_id="time-valid")
        for invalid_now in (10**400, float("nan"), float("inf"), float("-inf")):
            with self.subTest(lease_now=invalid_now):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.acquire_publication_lease(
                        record.studio_job_id,
                        "owner",
                        now=invalid_now,
                        lease_seconds=1,
                    )
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.acquire_publication_lease(
                record.studio_job_id,
                "owner",
                now=1e308,
                lease_seconds=1e308,
            )

    def test_public_job_store_boundaries_reject_unhashable_ids_and_nul_text(self) -> None:
        record = self.store.create_or_get_job(
            self.request(),
            connection_id="boundary",
            frozen_destination="C:" + chr(92) + "renders",
        )
        invalid_id_calls = (
            lambda: self.store.transition([], "running"),
            lambda: self.store.update_provider_job([], "provider-job"),
            lambda: self.store.set_output_identity([], {"output": "one"}),
            lambda: self.store.acquire_publication_lease([], "owner"),
            lambda: self.store.release_publication_lease([], "owner", "token"),
            lambda: self.store.begin_stamp([]),
            lambda: self.store.finish_stamp([], success=True),
        )
        for call in invalid_id_calls:
            with self.subTest(call=call):
                with self.assertRaises(self.store_module.InvalidRequestError):
                    call()

        invalid_create_values = (
            {"provider_job_id": "provider\x00job"},
            {"provider_job_id": "provider\ud800"},
            {"connection_id": "connection\x00id"},
            {"frozen_destination": "C:\\renders\x00"},
            {"requested_basename": "take.mp4\x00"},
        )
        for index, kwargs in enumerate(invalid_create_values):
            with self.subTest(kwargs=kwargs):
                request_kwargs = dict(kwargs)
                request_kwargs.setdefault("connection_id", f"nul-{index}")
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(self.request(f"nul-{index}"), **request_kwargs)

        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        ready = self.store.transition(record.studio_job_id, "ready")
        self.assertEqual(ready.state, "ready")
        lease = self.store.acquire_publication_lease(record.studio_job_id, "owner-nul")
        self.assertIsNotNone(lease)
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.release_publication_lease(
                record.studio_job_id,
                "owner-nul",
                lease.token,
                published_path=r"C:\renders\take.mp4" + "\x00",
            )
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.acquire_publication_lease(record.studio_job_id, "owner\x00id")
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.release_publication_lease(record.studio_job_id, "owner", "token\x00")

    def test_text_rejects_unhashable_string_subclasses_before_sqlite(self) -> None:
        invalid_requests = (
            ("client", self.request(UnhashableText("client-unhashable"))),
            ("provider", self.request("provider-unhashable", provider_id=UnhashableText("comfyui-local"))),
            ("target", self.request("target-unhashable", target_id=UnhashableText("minimax-h3-t2v"))),
        )
        for field_name, request in invalid_requests:
            with self.subTest(field_name=field_name):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.create_or_get_job(request, connection_id=f"text-{field_name}")
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        for field_name, kwargs in (
            ("connection", {"connection_id": UnhashableText("connection-unhashable")}),
            ("provider_job", {"provider_job_id": UnhashableText("provider-job-unhashable")}),
        ):
            with self.subTest(field_name=field_name):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.create_or_get_job(
                        self.request(f"{field_name}-unhashable"),
                        **kwargs,
                    )
                self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_path_text_accepts_absolute_paths_and_rejects_nonlocal_lexical_forms(self) -> None:
        absolute_path = Path(self.tempdir.name) / "renders" / "take.mp4"
        self.assertEqual(
            self.store_module.JobStore._path_text(absolute_path, "path"),
            os.fspath(absolute_path),
        )

        backslash = chr(92)
        invalid_paths = (
            r"renders\take.mp4",
            r"renders/take.mp4",
            r"C:renders\take.mp4",
            "1:" + backslash + "renders" + backslash + "take.mp4",
            backslash * 2 + "server" + backslash + "share" + backslash + "renders" + backslash + "take.mp4",
            r"//server/share/renders/take.mp4",
            backslash * 2 + "?" + backslash + "C:" + backslash + "renders" + backslash + "take.mp4",
            backslash * 2 + "." + backslash + "C:" + backslash + "renders" + backslash + "take.mp4",
            UnhashableText("C:" + backslash + "renders" + backslash + "take.mp4"),
            "C:" + backslash + "renders" + chr(0) + "take.mp4",
            "C:" + backslash + "renders" + chr(0xD800) + "take.mp4",
        )
        for path in invalid_paths:
            with self.subTest(path=path):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store_module.JobStore._path_text(path, "path")
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        for index, path in enumerate(invalid_paths[:7]):
            with self.subTest(field_name="save_to", path=path):
                request = self.request(f"save-to-invalid-{index}")
                object.__setattr__(request, "save_to", path)
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(request, connection_id=f"save-to-invalid-{index}")

            with self.subTest(field_name="approved_root", path=path):
                request = self.request(f"approved-root-invalid-{index}")
                object.__setattr__(request, "approved_roots", (path,))
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(request, connection_id=f"approved-root-invalid-{index}")

            with self.subTest(field_name="frozen_destination", path=path):
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(
                        self.request(f"frozen-destination-invalid-{index}"),
                        connection_id=f"frozen-destination-invalid-{index}",
                        frozen_destination=path,
                    )

        for index, path in enumerate(invalid_paths[:7]):
            with self.subTest(field_name="published_path", path=path):
                record = self.store.create_or_get_job(
                    self.request(f"published-path-invalid-{index}"),
                    connection_id=f"published-path-invalid-{index}",
                    frozen_destination="C:" + chr(92) + "renders",
                )
                self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                self.store.transition(record.studio_job_id, "ready")
                lease = self.store.acquire_publication_lease(
                    record.studio_job_id,
                    "published-path-owner",
                    now=100.0,
                    lease_seconds=1000.0,
                )
                self.assertIsNotNone(lease)
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.release_publication_lease(
                        record.studio_job_id,
                        "published-path-owner",
                        lease.token,
                        now=101.0,
                        published_path=path,
                        source_media_sha256="source-hash",
                        published_file_sha256="published-hash",
                    )

    def test_basename_rejects_windows_invalid_and_reserved_forms(self) -> None:
        invalid_basenames = (
            "",
            ".",
            "..",
            "take.mp4.",
            "take.mp4 ",
            "folder/take.mp4",
            r"folder\take.mp4",
            "CON",
            "con.mp4",
            "PRN.txt",
            "AUX.anything",
            "NUL",
            "COM1.mp4",
            "LPT9.tar",
            "bad:name.mp4",
            "bad?name.mp4",
            "bad\x01name.mp4",
        )
        for index, basename in enumerate(invalid_basenames):
            with self.subTest(basename=basename):
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(
                        self.request(f"basename-{index}"),
                        connection_id=f"basename-{index}",
                        requested_basename=basename,
                    )

    def test_basename_rejects_unhashable_text_subclasses_and_preserves_ordinary_names(self) -> None:
        valid = self.store.create_or_get_job(
            self.request("basename-valid"),
            connection_id="basename-valid",
            requested_basename="take.mp4",
        )
        self.assertEqual(valid.requested_basename, "take.mp4")
        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.create_or_get_job(
                self.request("basename-unhashable"),
                connection_id="basename-unhashable",
                requested_basename=UnhashableText("take.mp4"),
            )
        self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_explicit_empty_frozen_destination_is_invalid_instead_of_defaulting(self) -> None:
        defaulted = self.store.create_or_get_job(
            self.request("destination-default"),
            connection_id="destination-default",
        )
        self.assertEqual(defaulted.frozen_destination, str(self.store_module.DEFAULT_DESTINATION))
        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.create_or_get_job(
                self.request("destination-empty"),
                connection_id="destination-empty",
                frozen_destination="",
            )
        self.assertEqual(caught.exception.reason_code, "invalid_request")

    def test_publication_metadata_must_be_complete_or_absent(self) -> None:
        partial_metadata = (
            {"published_path": r"C:\renders\take.mp4"},
            {"source_media_sha256": "source-hash"},
            {"published_file_sha256": "published-hash"},
            {
                "published_path": r"C:\renders\take.mp4",
                "source_media_sha256": "source-hash",
            },
            {
                "published_path": r"C:\renders\take.mp4",
                "published_file_sha256": "published-hash",
            },
            {
                "source_media_sha256": "source-hash",
                "published_file_sha256": "published-hash",
            },
        )
        for index, metadata in enumerate(partial_metadata):
            with self.subTest(metadata=metadata):
                record = self.store.create_or_get_job(
                    self.request(f"publication-partial-{index}"),
                    connection_id=f"publication-partial-{index}",
                    frozen_destination="C:" + chr(92) + "renders",
                )
                self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                self.store.transition(record.studio_job_id, "ready")
                lease = self.store.acquire_publication_lease(
                    record.studio_job_id,
                    "publication-owner",
                    now=100.0,
                    lease_seconds=10.0,
                )
                self.assertIsNotNone(lease)
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.release_publication_lease(
                        record.studio_job_id,
                        "publication-owner",
                        lease.token,
                        now=101.0,
                        **metadata,
                    )
                current = self.store.get_job(record.studio_job_id)
                self.assertEqual(current.publication_state, "publishing")
                self.assertIsNone(current.published_path)
                self.assertIsNone(current.source_media_sha256)
                self.assertIsNone(current.published_file_sha256)

    def test_lifecycle_transitions_are_monotonic_and_terminal_reasons_are_write_once(self) -> None:
        submitting = self.store.create_or_get_job(
            self.request("lifecycle-submitting"),
            connection_id="lifecycle-submitting",
            state="submitting",
        )
        self.store.transition(submitting.studio_job_id, "submitting")
        self.store.transition(submitting.studio_job_id, "queued")
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.transition(submitting.studio_job_id, "submitting")
        self.store.transition(submitting.studio_job_id, "running")
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.transition(submitting.studio_job_id, "queued")
        finished = self.store.transition(
            submitting.studio_job_id,
            "failed",
            reason_code="execution_failed",
        )
        repeated = self.store.transition(submitting.studio_job_id, "failed")
        self.assertEqual(repeated.reason_code, "execution_failed")
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.transition(submitting.studio_job_id, "failed", reason_code="moderated")
        self.assertEqual(self.store.get_job(submitting.studio_job_id).reason_code, finished.reason_code)
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.transition(submitting.studio_job_id, "ready")

        for index, initial, invalid_next in (
            (1, "queued", "submitting"),
            (2, "running", "queued"),
        ):
            record = self.store.create_or_get_job(
                self.request(f"lifecycle-{index}"),
                connection_id=f"lifecycle-{index}",
                state=initial,
            )
            with self.subTest(initial=initial):
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.transition(record.studio_job_id, invalid_next)

    def test_provider_and_output_identities_are_write_once_and_canonical_idempotent(self) -> None:
        record = self.store.create_or_get_job(self.request(), connection_id="identity")
        first = self.store.update_provider_job(record.studio_job_id, "provider-job-1")
        repeated = self.store.update_provider_job(record.studio_job_id, "provider-job-1")
        self.assertEqual(repeated.provider_job_id, first.provider_job_id)
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.update_provider_job(record.studio_job_id, "provider-job-2")
        self.assertEqual(self.store.get_job(record.studio_job_id).provider_job_id, "provider-job-1")

        other = self.store.create_or_get_job(self.request("identity-other"), connection_id="identity-other")
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.update_provider_job(other.studio_job_id, "provider-job-1")
        self.assertIsNone(self.store.get_job(other.studio_job_id).provider_job_id)

        first_output = self.store.set_output_identity(
            record.studio_job_id,
            {"filename": "take.mp4", "subfolder": "renders"},
        )
        repeated_output = self.store.set_output_identity(
            record.studio_job_id,
            {"subfolder": "renders", "filename": "take.mp4"},
        )
        self.assertEqual(repeated_output.provider_output_identity_json, first_output.provider_output_identity_json)
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.set_output_identity(
                record.studio_job_id,
                {"filename": "other.mp4", "subfolder": "renders"},
            )
        self.assertEqual(
            self.store.get_job(record.studio_job_id).provider_output_identity_json,
            first_output.provider_output_identity_json,
        )

    def test_publication_lease_acquisition_maps_corrupted_ready_output_identity_to_invalid_request(self) -> None:
        destination = "C:" + chr(92) + "renders"
        for index, invalid_identity in enumerate(("   ", sqlite3.Binary(b"not-text"))):
            with self.subTest(invalid_identity=invalid_identity):
                record = self.store.create_or_get_job(
                    self.request(f"publication-corrupt-output-{index}"),
                    connection_id=f"publication-corrupt-output-{index}",
                    frozen_destination=destination,
                    state="ready",
                )
                connection = sqlite3.connect(self.db_path)
                try:
                    trigger_names = [
                        row[0]
                        for row in connection.execute(
                            "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                        )
                    ]
                    for trigger_name in trigger_names:
                        connection.execute(f'DROP TRIGGER "{trigger_name}"')
                    connection.execute("PRAGMA ignore_check_constraints = ON")
                    connection.execute(
                        "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                        (invalid_identity, record.studio_job_id),
                    )
                    connection.commit()
                finally:
                    connection.close()

                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.acquire_publication_lease(
                        record.studio_job_id,
                        "corrupt-output-owner",
                        now=100.0,
                        lease_seconds=10.0,
                    )
                self.assertEqual(caught.exception.reason_code, "invalid_request")
                with self.assertRaises(self.store_module.SchemaError):
                    self.store.get_job(record.studio_job_id)

    def test_release_publication_lease_rejects_a_migrated_published_terminal_row_stably(self) -> None:
        legacy_path = Path(self.tempdir.name) / "published-preserved-lease.sqlite3"
        self._create_v2_database(legacy_path)
        backslash = chr(92)
        connection = sqlite3.connect(legacy_path)
        try:
            connection.execute(
                """
                UPDATE studio_jobs
                SET state = 'ready', provider_output_identity_json = ?,
                    publication_state = 'published',
                    publication_lease_owner = ?, publication_lease_token = ?,
                    publication_lease_expires_at = ?, published_path = ?,
                    source_media_sha256 = ?, published_file_sha256 = ?
                WHERE studio_job_id = ?
                """,
                (
                    '{"filename":"take.mp4"}',
                    "legacy-owner",
                    "legacy-token",
                    200.0,
                    "C:" + backslash + "renders" + backslash + "take.mp4",
                    "source-hash",
                    "published-hash",
                    "studio:v2",
                ),
            )
            connection.commit()
        finally:
            connection.close()

        migrated = self.store_module.JobStore(legacy_path)
        try:
            with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                migrated.release_publication_lease(
                    "studio:v2",
                    "legacy-owner",
                    "legacy-token",
                    now=101.0,
                )
            self.assertEqual(caught.exception.reason_code, "invalid_request")
            current = migrated.get_job("studio:v2")
            self.assertEqual(current.publication_state, "published")
            self.assertEqual(current.publication_lease_token, "legacy-token")
        finally:
            migrated.close()

    def test_publication_state_enum_is_enforced_on_fresh_and_migrated_ledgers_and_migration_fails_closed(self) -> None:
        def create_unconstrained_legacy(path: Path, version: int, publication_state: str = "unpublished") -> None:
            connection = sqlite3.connect(path)
            try:
                connection.execute(
                    """
                    CREATE TABLE studio_jobs (
                        studio_job_id TEXT PRIMARY KEY,
                        client_request_id TEXT NOT NULL UNIQUE,
                        provider_id TEXT NOT NULL,
                        target_id TEXT NOT NULL,
                        provider_job_id TEXT,
                        connection_id TEXT NOT NULL,
                        request_json TEXT NOT NULL,
                        request_hash TEXT NOT NULL,
                        frozen_destination TEXT NOT NULL,
                        requested_basename TEXT NOT NULL,
                        state TEXT NOT NULL,
                        created_at REAL NOT NULL,
                        updated_at REAL NOT NULL,
                        queued_at REAL,
                        running_at REAL,
                        completed_at REAL,
                        reason_code TEXT,
                        provider_output_identity_json TEXT,
                        publication_state TEXT NOT NULL DEFAULT 'unpublished',
                        publication_lease_owner TEXT,
                        publication_lease_token TEXT,
                        publication_lease_expires_at REAL,
                        published_path TEXT,
                        source_media_sha256 TEXT,
                        published_file_sha256 TEXT,
                        stamp_state TEXT NOT NULL DEFAULT 'not_started',
                        stamp_attempt_count INTEGER NOT NULL DEFAULT 0
                    )
                    """
                )
                connection.execute(
                    """
                    INSERT INTO studio_jobs (
                        studio_job_id, client_request_id, provider_id, target_id,
                        connection_id, request_json, request_hash, frozen_destination,
                        requested_basename, state, created_at, updated_at, publication_state
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        "studio:legacy",
                        f"legacy-client-{version}",
                        "comfyui-local",
                        "minimax-h3-t2v",
                        f"legacy-connection-{version}",
                        "{}",
                        "legacy-hash",
                        "C:" + chr(92) + "renders",
                        "take.mp4",
                        "queued",
                        1.0,
                        1.0,
                        publication_state,
                    ),
                )
                connection.execute(f"PRAGMA user_version = {version}")
                connection.commit()
            finally:
                connection.close()

        fresh_record = self.store.create_or_get_job(
            self.request("publication-state-enum-fresh"),
            connection_id="publication-state-enum-fresh",
        )
        migrated_scenarios = []
        for version in (1, 2):
            path = Path(self.tempdir.name) / f"publication-state-enum-v{version}.sqlite3"
            create_unconstrained_legacy(path, version)
            migrated_scenarios.append((version, path, self.store_module.JobStore(path)))

        try:
            scenarios = [(0, self.db_path, fresh_record.studio_job_id)] + [
                (version, path, "studio:legacy") for version, path, _store in migrated_scenarios
            ]
            for version, path, job_id in scenarios:
                with self.subTest(version=version):
                    connection = sqlite3.connect(path)
                    try:
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET publication_state = 'bogus' WHERE studio_job_id = ?",
                                (job_id,),
                            )
                        connection.rollback()
                        self.assertEqual(
                            connection.execute(
                                "SELECT publication_state FROM studio_jobs WHERE studio_job_id = ?",
                                (job_id,),
                            ).fetchone()[0],
                            "unpublished",
                        )
                    finally:
                        connection.close()

            for version in (1, 2):
                path = Path(self.tempdir.name) / f"publication-state-enum-invalid-v{version}.sqlite3"
                create_unconstrained_legacy(path, version, publication_state="bogus")
                with self.subTest(invalid_migration_version=version):
                    with self.assertRaises(self.store_module.SchemaError):
                        self.store_module.JobStore(path)
                    connection = sqlite3.connect(path)
                    try:
                        self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], version)
                        self.assertEqual(
                            connection.execute(
                                "SELECT publication_state FROM studio_jobs WHERE studio_job_id = ?",
                                ("studio:legacy",),
                            ).fetchone()[0],
                            "bogus",
                        )
                    finally:
                        connection.close()
        finally:
            for _version, _path, scenario_store in migrated_scenarios:
                scenario_store.close()

    def test_publication_lease_requires_ready_state_and_provider_output_identity(self) -> None:
        destination = "C:" + chr(92) + "renders"
        for index, state in enumerate(("submitting", "queued", "running", "failed", "moderated", "cancelled")):
            with self.subTest(state=state):
                record = self.store.create_or_get_job(
                    self.request(f"publication-ineligible-{index}"),
                    connection_id=f"publication-ineligible-{index}",
                    frozen_destination=destination,
                    state=state,
                )
                self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                self.assertIsNone(
                    self.store.acquire_publication_lease(
                        record.studio_job_id,
                        "ineligible-owner",
                        now=100.0,
                        lease_seconds=10.0,
                    )
                )

        missing_identity = self.store.create_or_get_job(
            self.request("publication-missing-identity"),
            connection_id="publication-missing-identity",
            frozen_destination=destination,
            state="ready",
        )
        self.assertIsNone(
            self.store.acquire_publication_lease(
                missing_identity.studio_job_id,
                "missing-identity-owner",
                now=100.0,
                lease_seconds=10.0,
            )
        )

        eligible = self.store.create_or_get_job(
            self.request("publication-eligible"),
            connection_id="publication-eligible",
            frozen_destination=destination,
            state="ready",
        )
        self.store.set_output_identity(eligible.studio_job_id, {"filename": "take.mp4"})
        lease = self.store.acquire_publication_lease(
            eligible.studio_job_id,
            "eligible-owner",
            now=100.0,
            lease_seconds=10.0,
        )
        self.assertIsNotNone(lease)

    def test_publication_path_is_confined_case_insensitively_without_filesystem_access(self) -> None:
        backslash = chr(92)
        destination = "C:" + backslash + "Renders"
        record = self.store.create_or_get_job(
            self.request("publication-confinement"),
            connection_id="publication-confinement",
            frozen_destination=destination,
            state="ready",
        )
        self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
        lease = self.store.acquire_publication_lease(
            record.studio_job_id,
            "confinement-owner",
            now=100.0,
            lease_seconds=100.0,
        )
        self.assertIsNotNone(lease)
        invalid_paths = (
            destination,
            destination + backslash + ".." + backslash + "Secrets" + backslash + "take.mp4",
            "C:" + backslash + "RendersSibling" + backslash + "take.mp4",
            "C:" + backslash + "Other" + backslash + "take.mp4",
            "D:" + backslash + "Renders" + backslash + "take.mp4",
            backslash * 2 + "server" + backslash + "share" + backslash + "Renders" + backslash + "take.mp4",
            backslash * 2 + "?" + backslash + "C:" + backslash + "Renders" + backslash + "take.mp4",
            "Renders" + backslash + "take.mp4",
            "C:Renders" + backslash + "take.mp4",
            destination + backslash,
        )
        for path in invalid_paths:
            with self.subTest(path=path):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.release_publication_lease(
                        record.studio_job_id,
                        "confinement-owner",
                        lease.token,
                        now=101.0,
                        published_path=path,
                        source_media_sha256="source-hash",
                        published_file_sha256="published-hash",
                    )
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        published = self.store.release_publication_lease(
            record.studio_job_id,
            "confinement-owner",
            lease.token,
            now=102.0,
            published_path="c:" + backslash + "renders" + backslash + "TAKE.mp4",
            source_media_sha256="source-hash",
            published_file_sha256="published-hash",
        )
        self.assertEqual(published.publication_state, "published")

    def test_transition_reason_code_rejects_malformed_and_unknown_values_before_membership(self) -> None:
        valid = self.store.create_or_get_job(
            self.request("reason-valid"),
            connection_id="reason-valid",
        )
        self.store.transition(valid.studio_job_id, "running")
        finished = self.store.transition(
            valid.studio_job_id,
            "failed",
            reason_code=" EXECUTION_FAILED ",
        )
        self.assertEqual(finished.reason_code, "execution_failed")

        invalid_reasons = (
            [],
            {},
            1,
            "",
            "vendor-specific prose that is not public",
            UnhashableText(" EXECUTION_FAILED "),
        )
        for index, reason_code in enumerate(invalid_reasons):
            record = self.store.create_or_get_job(
                self.request(f"reason-invalid-{index}"),
                connection_id=f"reason-invalid-{index}",
            )
            self.store.transition(record.studio_job_id, "running")
            with self.subTest(reason_code=reason_code):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store.transition(record.studio_job_id, "failed", reason_code=reason_code)
                self.assertEqual(caught.exception.reason_code, "invalid_request")
                self.assertEqual(self.store.get_job(record.studio_job_id).state, "running")

        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.transition(finished.studio_job_id, "failed", reason_code="unknown")
        self.assertEqual(caught.exception.reason_code, "invalid_request")
        self.assertEqual(self.store.get_job(finished.studio_job_id), finished)

    def test_reason_code_is_allowlisted_in_sql_and_corrupt_rows_fail_closed_on_deserialization(self) -> None:
        record = self.store.create_or_get_job(
            self.request("reason-sql-guard"),
            connection_id="reason-sql-guard",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET reason_code = ? WHERE studio_job_id = ?",
                    ("vendor-specific prose that is not public", record.studio_job_id),
                )
            connection.rollback()
        finally:
            connection.close()

        invalid_path = Path(self.tempdir.name) / "invalid-reason-v2.sqlite3"
        self._create_v2_database(invalid_path)
        connection = sqlite3.connect(invalid_path)
        try:
            connection.execute(
                "UPDATE studio_jobs SET reason_code = ? WHERE studio_job_id = ?",
                ("vendor-specific prose that is not public", "studio:v2"),
            )
            connection.commit()
        finally:
            connection.close()
        with self.assertRaises(self.store_module.SchemaError):
            self.store_module.JobStore(invalid_path)

        malformed = self.store.create_or_get_job(
            self.request("malformed-scalars"),
            connection_id="malformed-scalars",
        )
        reason_only = self.store.create_or_get_job(
            self.request("malformed-reason"),
            connection_id="malformed-reason",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                """
                UPDATE studio_jobs
                SET created_at = ?, publication_lease_expires_at = ?, stamp_attempt_count = ?
                WHERE studio_job_id = ?
                """,
                ("not-a-timestamp", "not-a-lease-expiry", "not-an-attempt-count", malformed.studio_job_id),
            )
            connection.execute(
                "UPDATE studio_jobs SET reason_code = ? WHERE studio_job_id = ?",
                ("vendor-specific prose that is not public", reason_only.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(malformed.studio_job_id)
        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(reason_only.studio_job_id)

    def test_fresh_schema_triggers_make_write_once_fields_and_published_metadata_durable(self) -> None:
        backslash = chr(92)
        record = self.store.create_or_get_job(
            self.request("direct-durability"),
            connection_id="direct-durability",
            frozen_destination="C:" + backslash + "renders",
        )
        connection = self.store._connect()
        try:
            connection.execute(
                "UPDATE studio_jobs SET provider_job_id = ? WHERE studio_job_id = ?",
                ("direct-provider-job", record.studio_job_id),
            )
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET provider_job_id = ? WHERE studio_job_id = ?",
                    ("changed-provider-job", record.studio_job_id),
                )
            connection.execute(
                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                ('{"filename":"take.mp4"}', record.studio_job_id),
            )
            connection.execute(
                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                ('{"filename":"take.mp4"}', record.studio_job_id),
            )
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                    ('{"filename":"other.mp4"}', record.studio_job_id),
                )
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET publication_state = 'published' WHERE studio_job_id = ?",
                    (record.studio_job_id,),
                )
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    """
                    UPDATE studio_jobs
                    SET publication_state = 'published', published_path = ?,
                    source_media_sha256 = ?, published_file_sha256 = ?
                WHERE studio_job_id = ?
                """,
                ("C:" + backslash + "renders" + backslash + "direct.mp4", "source", "published", record.studio_job_id),
            )
            connection.rollback()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET publication_state = 'publishing' WHERE studio_job_id = ?",
                    (record.studio_job_id,),
                )
            connection.rollback()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    """
                    UPDATE studio_jobs
                    SET publication_state = 'publishing', publication_lease_owner = ?,
                        publication_lease_token = ?, publication_lease_expires_at = ?
                    WHERE studio_job_id = ?
                    """,
                    ("direct-owner", "direct-token", "not-finite", record.studio_job_id),
                )
            connection.rollback()
            connection.execute(
                "UPDATE studio_jobs SET state = 'ready' WHERE studio_job_id = ?",
                (record.studio_job_id,),
            )
            connection.execute(
                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                ('{"filename":"take.mp4"}', record.studio_job_id),
            )
            connection.execute(
                """
                UPDATE studio_jobs
                SET publication_state = 'publishing', publication_lease_owner = ?,
                    publication_lease_token = ?, publication_lease_expires_at = ?
                WHERE studio_job_id = ?
                """,
                ("direct-owner", "direct-token", 100.0, record.studio_job_id),
            )
            connection.execute(
                """
                UPDATE studio_jobs
                SET publication_state = 'published', published_path = ?,
                    source_media_sha256 = ?, published_file_sha256 = ?,
                    publication_lease_owner = NULL,
                    publication_lease_token = NULL,
                    publication_lease_expires_at = NULL
                WHERE studio_job_id = ?
                """,
                ("C:" + backslash + "renders" + backslash + "direct.mp4", "source", "published", record.studio_job_id),
            )
            connection.execute(
                """
                UPDATE studio_jobs
                SET published_path = ?, source_media_sha256 = ?, published_file_sha256 = ?
                WHERE studio_job_id = ?
                """,
                ("C:" + backslash + "renders" + backslash + "direct.mp4", "source", "published", record.studio_job_id),
            )
            connection.commit()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET published_path = ? WHERE studio_job_id = ?",
                    ("C:" + backslash + "renders" + backslash + "changed.mp4", record.studio_job_id),
                )
            connection.rollback()
            connection.commit()

        finally:
            connection.close()
        self.assertEqual(self.store.get_job(record.studio_job_id).publication_state, "published")

    def test_fresh_schema_rejects_partial_or_empty_publication_metadata_in_any_state(self) -> None:
        backslash = chr(92)
        cases = (
            (
                "unpublished-partial",
                "unpublished",
                {"published_path": "C:" + backslash + "renders" + backslash + "partial.mp4"},
            ),
            (
                "unpublished-empty",
                "unpublished",
                {
                    "published_path": "",
                    "source_media_sha256": "source",
                    "published_file_sha256": "published",
                },
            ),
            (
                "published-partial",
                "published",
                {
                    "publication_state": "published",
                    "published_path": "C:" + backslash + "renders" + backslash + "partial.mp4",
                    "source_media_sha256": "source",
                },
            ),
            (
                "published-empty",
                "published",
                {
                    "publication_state": "published",
                    "published_path": "",
                    "source_media_sha256": "",
                    "published_file_sha256": "",
                },
            ),
        )
        for index, (case_name, _publication_state, fields) in enumerate(cases):
            with self.subTest(case_name=case_name):
                record = self.store.create_or_get_job(
                    self.request(f"direct-metadata-{index}"),
                    connection_id=f"direct-metadata-{index}",
                    frozen_destination="C:" + backslash + "renders",
                )
                connection = self.store._connect()
                try:
                    assignments = ", ".join(f"{field} = ?" for field in fields)
                    values = [*fields.values(), record.studio_job_id]
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            f"UPDATE studio_jobs SET {assignments} WHERE studio_job_id = ?",
                            values,
                        )
                    connection.rollback()
                finally:
                    connection.close()
                current = self.store.get_job(record.studio_job_id)
                self.assertEqual(current.publication_state, "unpublished")
                self.assertIsNone(current.published_path)
                self.assertIsNone(current.source_media_sha256)
                self.assertIsNone(current.published_file_sha256)

    def test_fresh_schema_rejects_nontext_or_whitespace_publication_lease_metadata_and_output_identity(self) -> None:
        backslash = chr(92)
        invalid_values = ("", "   ", sqlite3.Binary(b"not-text"))

        for field_name in ("published_path", "source_media_sha256", "published_file_sha256"):
            for index, invalid_value in enumerate(invalid_values):
                with self.subTest(field_name=field_name, invalid_value=invalid_value):
                    record = self.store.create_or_get_job(
                        self.request(f"strict-metadata-{field_name}-{index}"),
                        connection_id=f"strict-metadata-{field_name}-{index}",
                        frozen_destination="C:" + backslash + "renders",
                    )
                    connection = self.store._connect()
                    try:
                        metadata = {
                            "published_path": "C:" + backslash + "renders" + backslash + "take.mp4",
                            "source_media_sha256": "source-hash",
                            "published_file_sha256": "published-hash",
                        }
                        metadata[field_name] = invalid_value
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                """
                                UPDATE studio_jobs
                                SET published_path = ?, source_media_sha256 = ?, published_file_sha256 = ?
                                WHERE studio_job_id = ?
                                """,
                                (
                                    metadata["published_path"],
                                    metadata["source_media_sha256"],
                                    metadata["published_file_sha256"],
                                    record.studio_job_id,
                                ),
                            )
                        connection.rollback()
                    finally:
                        connection.close()

        for field_name in ("publication_lease_owner", "publication_lease_token"):
            for index, invalid_value in enumerate(invalid_values):
                with self.subTest(field_name=field_name, invalid_value=invalid_value):
                    record = self.store.create_or_get_job(
                        self.request(f"strict-lease-{field_name}-{index}"),
                        connection_id=f"strict-lease-{field_name}-{index}",
                    )
                    connection = sqlite3.connect(self.db_path)
                    try:
                        lease = {
                            "publication_lease_owner": "owner",
                            "publication_lease_token": "token",
                            "publication_lease_expires_at": 100.0,
                        }
                        lease[field_name] = invalid_value
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                """
                                UPDATE studio_jobs
                                SET publication_state = 'publishing', publication_lease_owner = ?,
                                    publication_lease_token = ?, publication_lease_expires_at = ?
                                WHERE studio_job_id = ?
                                """,
                                (
                                    lease["publication_lease_owner"],
                                    lease["publication_lease_token"],
                                    lease["publication_lease_expires_at"],
                                    record.studio_job_id,
                                ),
                            )
                        connection.rollback()
                    finally:
                        connection.close()

        for index, invalid_value in enumerate(invalid_values):
            with self.subTest(provider_output_identity_json=invalid_value):
                record = self.store.create_or_get_job(
                    self.request(f"strict-output-{index}"),
                    connection_id=f"strict-output-{index}",
                    frozen_destination="C:" + backslash + "renders",
                    state="ready",
                )
                connection = sqlite3.connect(self.db_path)
                try:
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                            (invalid_value, record.studio_job_id),
                        )
                    connection.rollback()
                finally:
                    connection.close()

    def test_publication_state_rejects_orphan_fields_on_fresh_and_migrated_schemas(self) -> None:
        backslash = chr(92)
        scenarios = [("fresh", self.db_path, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"publication-state-fields-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, create_database))

        for scenario_name, database_path, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                scenario_store = self.store if create_database is None else self.store_module.JobStore(database_path)
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"publication-state-fields-{scenario_name}"),
                            connection_id=f"publication-state-fields-{scenario_name}",
                            frozen_destination="C:" + backslash + "renders",
                        )
                        job_id = record.studio_job_id
                    else:
                        job_id = "studio:v2"

                    connection = scenario_store._connect()
                    try:
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET publication_lease_owner = ? WHERE studio_job_id = ?",
                                ("orphan-owner", job_id),
                            )
                        connection.rollback()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                """
                                UPDATE studio_jobs
                                SET published_path = ?, source_media_sha256 = ?, published_file_sha256 = ?
                                WHERE studio_job_id = ?
                                """,
                                (
                                    "C:" + backslash + "renders" + backslash + "orphan.mp4",
                                    "source-hash",
                                    "published-hash",
                                    job_id,
                                ),
                            )
                        connection.rollback()
                    finally:
                        connection.close()

                    scenario_store.set_output_identity(job_id, {"filename": "take.mp4"})
                    scenario_store.transition(job_id, "ready")
                    lease = scenario_store.acquire_publication_lease(job_id, "publication-state-owner", now=100.0)
                    self.assertIsNotNone(lease)
                    connection = scenario_store._connect()
                    try:
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                """
                                UPDATE studio_jobs
                                SET published_path = ?, source_media_sha256 = ?, published_file_sha256 = ?
                                WHERE studio_job_id = ?
                                """,
                                (
                                    "C:" + backslash + "renders" + backslash + "orphan.mp4",
                                    "source-hash",
                                    "published-hash",
                                    job_id,
                                ),
                            )
                        connection.rollback()
                    finally:
                        connection.close()
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_sqlite_publication_lease_requires_ready_and_nonempty_output_identity_on_fresh_and_migrated_schemas(self) -> None:
        backslash = chr(92)
        scenarios = [("fresh", self.db_path, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"lease-eligibility-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, create_database))

        for scenario_name, database_path, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                scenario_store = self.store if create_database is None else self.store_module.JobStore(database_path)
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"direct-lease-eligibility-{scenario_name}"),
                            connection_id=f"direct-lease-eligibility-{scenario_name}",
                            frozen_destination="C:" + backslash + "renders",
                            state="queued",
                        )
                        job_id = record.studio_job_id
                    else:
                        job_id = "studio:v2"

                    connection = sqlite3.connect(database_path)
                    try:
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                """
                                UPDATE studio_jobs
                                SET publication_state = 'publishing', publication_lease_owner = ?,
                                    publication_lease_token = ?, publication_lease_expires_at = ?
                                WHERE studio_job_id = ?
                                """,
                                ("owner", "token", 100.0, job_id),
                            )
                        connection.rollback()

                        connection.execute("UPDATE studio_jobs SET state = 'ready' WHERE studio_job_id = ?", (job_id,))
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                                ("   ", job_id),
                            )
                        connection.rollback()
                    finally:
                        connection.close()
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_sqlite_publication_lease_transition_requires_ready_and_nonempty_output_identity(self) -> None:
        backslash = chr(92)
        record = self.store.create_or_get_job(
            self.request("direct-lease-eligibility"),
            connection_id="direct-lease-eligibility",
            frozen_destination="C:" + backslash + "renders",
            state="queued",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            connection.execute("UPDATE studio_jobs SET state = 'ready' WHERE studio_job_id = ?", (record.studio_job_id,))
            connection.commit()
            for output_identity in ("   ",):
                with self.subTest(output_identity=output_identity):
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                            (output_identity, record.studio_job_id),
                        )
                    connection.rollback()

            eligible = self.store.create_or_get_job(
                self.request("direct-lease-eligible-output"),
                connection_id="direct-lease-eligible-output",
                frozen_destination="C:" + backslash + "renders",
                state="ready",
            )
            self.store.set_output_identity(eligible.studio_job_id, {"filename": "take.mp4"})
            connection.execute(
                """
                UPDATE studio_jobs
                SET publication_state = 'publishing', publication_lease_owner = ?,
                    publication_lease_token = ?, publication_lease_expires_at = ?
                WHERE studio_job_id = ?
                """,
                ("owner", "token", 100.0, eligible.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()
        self.assertEqual(self.store.get_job(eligible.studio_job_id).publication_state, "publishing")

    def test_sqlite_publication_eligibility_requires_valid_json_identity_on_fresh_and_migrated_schemas(self) -> None:
        backslash = chr(92)
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"invalid-output-json-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        for scenario_name, database_path, scenario_store, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"invalid-output-json-{scenario_name}"),
                            connection_id=f"invalid-output-json-{scenario_name}",
                            frozen_destination="C:" + backslash + "renders",
                            state="ready",
                        )
                    else:
                        record = scenario_store.get_job("studio:v2")
                        record = scenario_store.transition(record.studio_job_id, "ready")

                    connection = sqlite3.connect(database_path)
                    try:
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                                ("not-json", record.studio_job_id),
                            )
                        connection.rollback()
                    finally:
                        connection.close()

                    current = scenario_store.get_job(record.studio_job_id)
                    self.assertEqual(current.publication_state, "unpublished")
                    self.assertIsNone(
                        scenario_store.acquire_publication_lease(
                            record.studio_job_id,
                            "invalid-json-api-owner",
                            now=100.0,
                            lease_seconds=10.0,
                        )
                    )
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_provider_output_identity_json_is_durable_on_fresh_migrated_and_v3_repaired_ledgers(self) -> None:
        def assert_invalid_update_and_insert(path: Path, suffix: str) -> None:
            connection = sqlite3.connect(path)
            try:
                with self.assertRaises(sqlite3.IntegrityError):
                    connection.execute(
                        "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                        ("not-json", "studio:v2" if suffix != "fresh" else fresh_record.studio_job_id),
                    )
                connection.rollback()
                with self.assertRaises(sqlite3.IntegrityError):
                    self._insert_direct_job(
                        connection,
                        f"{suffix}-invalid-output-insert",
                        provider_output_identity_json="not-json",
                    )
                connection.rollback()
            finally:
                connection.close()

        fresh_record = self.store.create_or_get_job(
            self.request("durable-output-fresh"),
            connection_id="durable-output-fresh",
        )
        assert_invalid_update_and_insert(self.db_path, "fresh")

        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            with self.subTest(scenario=f"migrated-v{version}"):
                migrated_path = Path(self.tempdir.name) / f"durable-output-migrated-v{version}.sqlite3"
                create_database(migrated_path)
                migrated = self.store_module.JobStore(migrated_path)
                try:
                    assert_invalid_update_and_insert(migrated_path, f"migrated-v{version}")
                finally:
                    migrated.close()

                invalid_path = Path(self.tempdir.name) / f"durable-output-invalid-v{version}.sqlite3"
                create_database(invalid_path)
                connection = sqlite3.connect(invalid_path)
                try:
                    connection.execute(
                        "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                        ("not-json", "studio:v2"),
                    )
                    connection.commit()
                    before_version = connection.execute("PRAGMA user_version").fetchone()[0]
                finally:
                    connection.close()
                with self.assertRaises(self.store_module.SchemaError):
                    self.store_module.JobStore(invalid_path)
                check = sqlite3.connect(invalid_path)
                try:
                    self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], before_version)
                finally:
                    check.close()

        repaired_path = Path(self.tempdir.name) / "durable-output-repaired-v3.sqlite3"
        self._create_v2_database(repaired_path)
        connection = sqlite3.connect(repaired_path)
        try:
            connection.execute("PRAGMA user_version = 3")
            connection.commit()
        finally:
            connection.close()
        repaired = self.store_module.JobStore(repaired_path)
        try:
            assert_invalid_update_and_insert(repaired_path, "repaired-v3")
        finally:
            repaired.close()

        invalid_v3_path = Path(self.tempdir.name) / "durable-output-invalid-v3.sqlite3"
        self._create_v2_database(invalid_v3_path)
        connection = sqlite3.connect(invalid_v3_path)
        try:
            connection.execute(
                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                ("not-json", "studio:v2"),
            )
            connection.execute("PRAGMA user_version = 3")
            connection.commit()
        finally:
            connection.close()
        with self.assertRaises(self.store_module.SchemaError):
            self.store_module.JobStore(invalid_v3_path)

    def test_get_job_rejects_invalid_provider_output_identity_json_instead_of_exposing_it(self) -> None:
        record = self.store.create_or_get_job(
            self.request("invalid-output-read"),
            connection_id="invalid-output-read",
        )
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                ("not-json", record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_job(record.studio_job_id)

    def test_v1_and_v2_migrations_reject_published_paths_outside_frozen_destination_without_advancing_version(self) -> None:
        backslash = chr(92)
        preserved_fields = {
            "publication_state": "published",
            "state": "ready",
            "provider_output_identity_json": '{"filename":"take.mp4"}',
            "publication_lease_owner": "legacy-owner",
            "publication_lease_token": "legacy-token",
            "publication_lease_expires_at": 100.0,
            "source_media_sha256": "source-hash",
            "published_file_sha256": "published-hash",
        }
        valid_case_variant = "c:" + backslash + "RENDERS" + backslash + "TAKE.mp4"
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            with self.subTest(version=version, path="case-variant"):
                valid_path = Path(self.tempdir.name) / f"valid-case-variant-v{version}.sqlite3"
                create_database(valid_path)
                connection = sqlite3.connect(valid_path)
                try:
                    fields = {**preserved_fields, "published_path": valid_case_variant}
                    assignments = ", ".join(f"{field} = ?" for field in fields)
                    connection.execute(
                        f"UPDATE studio_jobs SET {assignments} WHERE studio_job_id = ?",
                        [*fields.values(), "studio:v2"],
                    )
                    connection.commit()
                finally:
                    connection.close()

                migrated = self.store_module.JobStore(valid_path)
                try:
                    self.assertEqual(migrated.get_job("studio:v2").published_path, valid_case_variant)
                finally:
                    migrated.close()

            for index, outside_path in enumerate(
                (
                    "C:" + backslash + "Other" + backslash + "take.mp4",
                    "C:" + backslash + "renders-sibling" + backslash + "take.mp4",
                    "D:" + backslash + "Renders" + backslash + "take.mp4",
                )
            ):
                with self.subTest(version=version, path=outside_path):
                    legacy_path = Path(self.tempdir.name) / f"invalid-published-path-v{version}-{index}.sqlite3"
                    create_database(legacy_path)
                    connection = sqlite3.connect(legacy_path)
                    try:
                        fields = {**preserved_fields, "published_path": outside_path}
                        assignments = ", ".join(f"{field} = ?" for field in fields)
                        connection.execute(
                            f"UPDATE studio_jobs SET {assignments} WHERE studio_job_id = ?",
                            [*fields.values(), "studio:v2"],
                        )
                        connection.commit()
                        before = connection.execute(
                            "SELECT published_path FROM studio_jobs WHERE studio_job_id = ?",
                            ("studio:v2",),
                        ).fetchone()[0]
                    finally:
                        connection.close()

                    with self.assertRaises(self.store_module.SchemaError):
                        self.store_module.JobStore(legacy_path)

                    check = sqlite3.connect(legacy_path)
                    try:
                        self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], version)
                        self.assertEqual(
                            check.execute(
                                "SELECT published_path FROM studio_jobs WHERE studio_job_id = ?",
                                ("studio:v2",),
                            ).fetchone()[0],
                            before,
                        )
                    finally:
                        check.close()

    def test_terminal_reason_and_lifecycle_timestamps_are_write_once_on_fresh_and_migrated_schemas(self) -> None:
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"terminal-fields-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        for scenario_name, database_path, scenario_store, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"terminal-fields-{scenario_name}"),
                            connection_id=f"terminal-fields-{scenario_name}",
                            state="queued",
                            now=10.0,
                        )
                    else:
                        record = scenario_store.get_job("studio:v2")
                    scenario_store.transition(record.studio_job_id, "running", now=20.0)
                    terminal = scenario_store.transition(
                        record.studio_job_id,
                        "failed",
                        reason_code="execution_failed",
                        now=30.0,
                    )
                    self.assertEqual(
                        (terminal.reason_code, terminal.queued_at, terminal.running_at, terminal.completed_at),
                        ("execution_failed", 10.0 if create_database is None else 20.0, 20.0, 30.0),
                    )

                    connection = sqlite3.connect(database_path)
                    try:
                        connection.execute(
                            "UPDATE studio_jobs SET reason_code = ? WHERE studio_job_id = ?",
                            (terminal.reason_code, record.studio_job_id),
                        )
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET reason_code = ? WHERE studio_job_id = ?",
                                ("moderated", record.studio_job_id),
                            )
                        connection.rollback()
                        for field_name in ("queued_at", "running_at", "completed_at"):
                            with self.subTest(scenario=scenario_name, field_name=field_name):
                                with self.assertRaises(sqlite3.IntegrityError):
                                    connection.execute(
                                        f"UPDATE studio_jobs SET {field_name} = ? WHERE studio_job_id = ?",
                                        (999.0, record.studio_job_id),
                                    )
                                connection.rollback()
                        connection.execute(
                            "UPDATE studio_jobs SET updated_at = ? WHERE studio_job_id = ?",
                            (terminal.updated_at, record.studio_job_id),
                        )
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET updated_at = ? WHERE studio_job_id = ?",
                                (999.0, record.studio_job_id),
                            )
                        connection.rollback()
                        connection.commit()
                    finally:
                        connection.close()

                    repeated = scenario_store.transition(
                        record.studio_job_id,
                        "failed",
                        reason_code="EXECUTION_FAILED",
                        now=40.0,
                    )
                    self.assertEqual(repeated, terminal)
                    self.assertEqual(scenario_store.get_job(record.studio_job_id), terminal)
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_published_path_confinement_is_durable_on_fresh_and_migrated_schemas_and_missing_function_fails_closed(self) -> None:
        backslash = chr(92)
        destination = "C:" + backslash + "renders"
        valid_path = destination + backslash + "take.mp4"
        outside_path = "C:" + backslash + "Other" + backslash + "take.mp4"
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"published-path-trigger-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        try:
            for scenario_name, database_path, scenario_store, create_database in scenarios:
                with self.subTest(scenario=scenario_name):
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"published-path-trigger-{scenario_name}"),
                            connection_id=f"published-path-trigger-{scenario_name}",
                            frozen_destination=destination,
                        )
                    else:
                        record = scenario_store.get_job("studio:v2")
                    scenario_store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                    scenario_store.transition(record.studio_job_id, "ready")
                    lease = scenario_store.acquire_publication_lease(
                        record.studio_job_id,
                        "published-path-trigger-owner",
                        now=100.0,
                        lease_seconds=100.0,
                    )
                    self.assertIsNotNone(lease)

                    connection = sqlite3.connect(database_path)
                    try:
                        connection.commit()
                        with self.assertRaises(sqlite3.DatabaseError):
                            connection.execute(
                                """
                                UPDATE studio_jobs
                                SET publication_state = 'published', published_path = ?,
                                    source_media_sha256 = ?, published_file_sha256 = ?,
                                    publication_lease_owner = NULL,
                                    publication_lease_token = NULL,
                                    publication_lease_expires_at = NULL
                                WHERE studio_job_id = ?
                                """,
                                (outside_path, "source-hash", "published-hash", record.studio_job_id),
                            )
                        connection.commit()
                        self.assertEqual(
                            connection.execute(
                                "SELECT publication_state, published_path FROM studio_jobs WHERE studio_job_id = ?",
                                (record.studio_job_id,),
                            ).fetchone(),
                            ("publishing", None),
                        )
                    finally:
                        connection.close()

                    registered = scenario_store._connect()
                    try:
                        registered.execute("BEGIN")
                        with self.assertRaises(sqlite3.IntegrityError):
                            registered.execute(
                                """
                                UPDATE studio_jobs
                                SET publication_state = 'published', published_path = ?,
                                    source_media_sha256 = ?, published_file_sha256 = ?,
                                    publication_lease_owner = NULL,
                                    publication_lease_token = NULL,
                                    publication_lease_expires_at = NULL
                                WHERE studio_job_id = ?
                                """,
                                (outside_path, "source-hash", "published-hash", record.studio_job_id),
                            )
                        registered.rollback()
                    finally:
                        registered.close()

                    published = scenario_store.release_publication_lease(
                        record.studio_job_id,
                        "published-path-trigger-owner",
                        lease.token,
                        now=101.0,
                        published_path=valid_path,
                        source_media_sha256="source-hash",
                        published_file_sha256="published-hash",
                    )
                    self.assertEqual(published.publication_state, "published")
                    self.assertEqual(published.published_path, valid_path)
        finally:
            for _scenario_name, _database_path, scenario_store, create_database in scenarios:
                if create_database is not None:
                    scenario_store.close()

    def test_sqlite_terminal_stamp_state_is_write_once_and_exact_repeats_are_idempotent(self) -> None:
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"stamp-trigger-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        for scenario_name, database_path, scenario_store, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"stamp-trigger-{scenario_name}"),
                            connection_id=f"stamp-trigger-{scenario_name}",
                        )
                    else:
                        record = scenario_store.get_job("studio:v2")
                    scenario_store.begin_stamp(record.studio_job_id)
                    terminal = scenario_store.finish_stamp(record.studio_job_id, success=True)

                    connection = sqlite3.connect(database_path)
                    try:
                        connection.execute(
                            "UPDATE studio_jobs SET stamp_state = ? WHERE studio_job_id = ?",
                            (terminal.stamp_state, record.studio_job_id),
                        )
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET stamp_state = 'failed' WHERE studio_job_id = ?",
                                (record.studio_job_id,),
                            )
                        connection.rollback()
                        current = connection.execute(
                            "SELECT stamp_state, stamp_attempt_count FROM studio_jobs WHERE studio_job_id = ?",
                            (record.studio_job_id,),
                        ).fetchone()
                        self.assertEqual(current, ("succeeded", terminal.stamp_attempt_count))
                    finally:
                        connection.close()

                    failed_record = scenario_store.create_or_get_job(
                        self.request(f"stamp-trigger-failed-{scenario_name}"),
                        connection_id=f"stamp-trigger-failed-{scenario_name}",
                    )
                    scenario_store.begin_stamp(failed_record.studio_job_id)
                    failed_terminal = scenario_store.finish_stamp(failed_record.studio_job_id, success=False)
                    connection = sqlite3.connect(database_path)
                    try:
                        connection.execute(
                            "UPDATE studio_jobs SET stamp_state = ? WHERE studio_job_id = ?",
                            (failed_terminal.stamp_state, failed_record.studio_job_id),
                        )
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET stamp_state = 'succeeded' WHERE studio_job_id = ?",
                                (failed_record.studio_job_id,),
                            )
                        connection.rollback()
                    finally:
                        connection.close()
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_migrated_v1_and_v2_ledgers_install_full_trigger_inventory_and_immutable_requests(self) -> None:
        def trigger_names(path: Path) -> set[str]:
            connection = sqlite3.connect(path)
            try:
                return {
                    row[0]
                    for row in connection.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                    )
                }
            finally:
                connection.close()

        expected = trigger_names(self.db_path)
        immutable_fields = {
            "client_request_id": "changed-client",
            "provider_id": "changed-provider",
            "target_id": "changed-target",
            "connection_id": "changed-connection",
            "request_json": "{\"changed\":true}",
            "request_hash": "changed-hash",
            "frozen_destination": "C:" + chr(92) + "changed",
            "requested_basename": "changed.mp4",
        }
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            with self.subTest(version=version):
                legacy_path = Path(self.tempdir.name) / f"immutable-v{version}.sqlite3"
                create_database(legacy_path)
                migrated = self.store_module.JobStore(legacy_path)
                try:
                    self.assertEqual(trigger_names(legacy_path), expected)
                    connection = sqlite3.connect(legacy_path)
                    try:
                        original = connection.execute(
                            "SELECT client_request_id, provider_id, target_id, connection_id, request_json, request_hash, frozen_destination, requested_basename FROM studio_jobs WHERE studio_job_id = ?",
                            ("studio:v2",),
                        ).fetchone()
                        connection.commit()
                        original_by_name = dict(zip(immutable_fields, original))
                        for field_name, changed_value in immutable_fields.items():
                            with self.subTest(field_name=field_name):
                                with self.assertRaises(sqlite3.IntegrityError):
                                    connection.execute(
                                        f"UPDATE studio_jobs SET {field_name} = ? WHERE studio_job_id = ?",
                                        (changed_value, "studio:v2"),
                                    )
                                connection.rollback()
                                current = connection.execute(
                                    f"SELECT {field_name} FROM studio_jobs WHERE studio_job_id = ?",
                                    ("studio:v2",),
                                ).fetchone()[0]
                                self.assertEqual(current, original_by_name[field_name])
                    finally:
                        connection.close()
                finally:
                    migrated.close()

    def test_v3_reopen_refreshes_all_durability_triggers_and_preserves_schema_version(self) -> None:
        legacy_path = Path(self.tempdir.name) / "pre-refresh-v3.sqlite3"
        self._create_v2_database(legacy_path)
        connection = sqlite3.connect(legacy_path)
        try:
            connection.execute("PRAGMA user_version = 3")
            connection.commit()
        finally:
            connection.close()

        expected_connection = self.store._connect()
        try:
            expected_triggers = {
                row[0]
                for row in expected_connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            }
        finally:
            expected_connection.close()

        reopened = self.store_module.JobStore(legacy_path)
        try:
            connection = sqlite3.connect(legacy_path)
            try:
                self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], 4)
                actual_triggers = {
                    row[0]
                    for row in connection.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                    )
                }
                self.assertEqual(actual_triggers, expected_triggers)

                with self.assertRaises(sqlite3.IntegrityError):
                    self._insert_direct_job(
                        connection,
                        "v3-fabricated-publishing",
                        state="ready",
                        provider_output_identity_json='{"filename":"take.mp4"}',
                        publication_state="publishing",
                        publication_lease_owner="fabricated-owner",
                        publication_lease_token="fabricated-token",
                        publication_lease_expires_at=100.0,
                    )
                connection.rollback()
                with self.assertRaises(sqlite3.IntegrityError):
                    self._insert_direct_job(
                        connection,
                        "v3-fabricated-stamp",
                        stamp_state="pending",
                        stamp_attempt_count=1,
                    )
                connection.rollback()
            finally:
                connection.close()
        finally:
            reopened.close()

    def test_v3_reopen_fails_closed_for_invalid_durable_path_before_refresh(self) -> None:
        legacy_path = Path(self.tempdir.name) / "invalid-pre-refresh-v3.sqlite3"
        self._create_v2_database(legacy_path)
        outside_path = "C:" + chr(92) + "Other" + chr(92) + "take.mp4"
        connection = sqlite3.connect(legacy_path)
        try:
            connection.execute(
                """
                UPDATE studio_jobs
                SET state = 'ready', provider_output_identity_json = ?,
                    publication_state = 'published',
                    publication_lease_owner = ?, publication_lease_token = ?,
                    publication_lease_expires_at = ?, published_path = ?,
                    source_media_sha256 = ?, published_file_sha256 = ?
                WHERE studio_job_id = ?
                """,
                (
                    '{"filename":"take.mp4"}',
                    "legacy-owner",
                    "legacy-token",
                    100.0,
                    outside_path,
                    "source-hash",
                    "published-hash",
                    "studio:v2",
                ),
            )
            connection.execute("PRAGMA user_version = 3")
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store_module.JobStore(legacy_path)

        check = sqlite3.connect(legacy_path)
        try:
            self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], 3)
            self.assertIsNone(
                check.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = ?",
                    ("studio_jobs_stamp_state_on_insert",),
                ).fetchone()
            )
        finally:
            check.close()

    def test_v1_and_v2_migration_reject_published_path_with_embedded_nul_on_posix(self) -> None:
        nul_path = "/tmp/renders/take.mp4" + chr(0) + "escape"
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            with self.subTest(version=version):
                legacy_path = Path(self.tempdir.name) / f"nul-published-v{version}.sqlite3"
                create_database(legacy_path)
                connection = sqlite3.connect(legacy_path)
                try:
                    connection.execute(
                        """
                        UPDATE studio_jobs
                        SET frozen_destination = ?, state = 'ready',
                            provider_output_identity_json = ?, publication_state = 'published',
                            publication_lease_owner = ?, publication_lease_token = ?,
                            publication_lease_expires_at = ?, published_path = ?,
                            source_media_sha256 = ?, published_file_sha256 = ?
                        WHERE studio_job_id = ?
                        """,
                        (
                            "/tmp/renders",
                            '{"filename":"take.mp4"}',
                            "legacy-owner",
                            "legacy-token",
                            100.0,
                            nul_path,
                            "source-hash",
                            "published-hash",
                            "studio:v2",
                        ),
                    )
                    connection.commit()
                finally:
                    connection.close()

                with self.assertRaises(self.store_module.SchemaError):
                    self.store_module.JobStore(legacy_path)

                check = sqlite3.connect(legacy_path)
                try:
                    self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], version)
                    self.assertEqual(
                        check.execute(
                            "SELECT published_path FROM studio_jobs WHERE studio_job_id = ?",
                            ("studio:v2",),
                        ).fetchone()[0],
                        nul_path,
                    )
                finally:
                    check.close()

    def _create_v2_database(self, path: Path) -> None:
        backslash = chr(92)
        connection = sqlite3.connect(path)
        try:
            connection.executescript(
                """
                CREATE TABLE studio_jobs (
                    studio_job_id TEXT PRIMARY KEY,
                    client_request_id TEXT NOT NULL UNIQUE,
                    provider_id TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    provider_job_id TEXT,
                    connection_id TEXT NOT NULL,
                    request_json TEXT NOT NULL,
                    request_hash TEXT NOT NULL,
                    frozen_destination TEXT NOT NULL,
                    requested_basename TEXT NOT NULL,
                    state TEXT NOT NULL CHECK (state IN ('submitting','queued','running','ready','failed','moderated','cancelled')),
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    queued_at REAL,
                    running_at REAL,
                    completed_at REAL,
                    reason_code TEXT,
                    provider_output_identity_json TEXT,
                    publication_state TEXT NOT NULL DEFAULT 'unpublished' CHECK (publication_state IN ('unpublished','publishing','published')),
                    publication_lease_owner TEXT,
                    publication_lease_token TEXT,
                    publication_lease_expires_at REAL,
                    published_path TEXT,
                    source_media_sha256 TEXT,
                    published_file_sha256 TEXT,
                    stamp_state TEXT NOT NULL DEFAULT 'not_started' CHECK (stamp_state IN ('not_started','pending','succeeded','failed')),
                    stamp_attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (stamp_attempt_count >= 0),
                    CHECK (
                        publication_state <> 'published'
                        OR (published_path IS NOT NULL
                            AND source_media_sha256 IS NOT NULL
                            AND published_file_sha256 IS NOT NULL)
                    )
                );
                CREATE UNIQUE INDEX studio_jobs_provider_identity
                    ON studio_jobs(provider_id, provider_job_id)
                    WHERE provider_job_id IS NOT NULL;
                CREATE UNIQUE INDEX studio_jobs_one_active_comfy_connection
                    ON studio_jobs(provider_id, connection_id)
                    WHERE provider_id = 'comfyui-local' AND state IN ('submitting','queued','running');
                CREATE INDEX studio_jobs_state_index ON studio_jobs(state);
                CREATE TRIGGER studio_jobs_published_metadata_on_insert
                BEFORE INSERT ON studio_jobs
                WHEN NEW.publication_state = 'published'
                 AND (NEW.published_path IS NULL
                      OR NEW.source_media_sha256 IS NULL
                      OR NEW.published_file_sha256 IS NULL)
                BEGIN
                    SELECT RAISE(ABORT, 'published jobs require complete publication metadata');
                END;
                CREATE TRIGGER studio_jobs_published_metadata_on_update
                BEFORE UPDATE OF publication_state, published_path, source_media_sha256, published_file_sha256
                ON studio_jobs
                WHEN NEW.publication_state = 'published'
                 AND (NEW.published_path IS NULL
                      OR NEW.source_media_sha256 IS NULL
                      OR NEW.published_file_sha256 IS NULL)
                BEGIN
                    SELECT RAISE(ABORT, 'published jobs require complete publication metadata');
                END;
                PRAGMA user_version = 2;
                """
            )
            connection.execute(
                """
                INSERT INTO studio_jobs (
                    studio_job_id, client_request_id, provider_id, target_id,
                    connection_id, request_json, request_hash, frozen_destination,
                    requested_basename, state, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "studio:v2",
                    "v2-client",
                    "comfyui-local",
                    "minimax-h3-t2v",
                    "v2-connection",
                    "{}",
                    "v2-hash",
                    "C:" + backslash + "renders",
                    "take.mp4",
                    "queued",
                    1.0,
                    1.0,
                ),
            )
            connection.commit()
        finally:
            connection.close()

    def test_v2_migration_preserves_rows_and_installs_stronger_metadata_triggers(self) -> None:
        legacy_path = Path(self.tempdir.name) / "v2.sqlite3"
        self._create_v2_database(legacy_path)
        partial_path = "C:" + chr(92) + "renders" + chr(92) + "partial.mp4"

        migrated = self.store_module.JobStore(legacy_path)
        try:
            self.assertEqual(migrated.get_job("studio:v2").client_request_id, "v2-client")
            connection = migrated._connect()
            try:
                self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], 4)
                for fields in (
                    {"published_path": partial_path},
                    {
                        "published_path": "",
                        "source_media_sha256": "source",
                        "published_file_sha256": "published",
                    },
                    {
                        "publication_state": "published",
                        "published_path": "",
                        "source_media_sha256": "",
                        "published_file_sha256": "",
                    },
                ):
                    assignments = ", ".join(f"{field} = ?" for field in fields)
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            f"UPDATE studio_jobs SET {assignments} WHERE studio_job_id = ?",
                            [*fields.values(), "studio:v2"],
                        )
                    connection.rollback()
            finally:
                connection.close()
        finally:
            migrated.close()

    def test_v2_migration_fails_without_rewriting_invalid_existing_metadata(self) -> None:
        legacy_path = Path(self.tempdir.name) / "invalid-v2.sqlite3"
        self._create_v2_database(legacy_path)
        partial_path = "C:" + chr(92) + "renders" + chr(92) + "partial.mp4"
        connection = sqlite3.connect(legacy_path)
        try:
            connection.execute(
                "UPDATE studio_jobs SET published_path = ? WHERE studio_job_id = ?",
                (partial_path, "studio:v2"),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store_module.JobStore(legacy_path)

        check = sqlite3.connect(legacy_path)
        try:
            self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], 2)
            row = check.execute(
                "SELECT published_path, source_media_sha256, published_file_sha256 FROM studio_jobs WHERE studio_job_id = ?",
                ("studio:v2",),
            ).fetchone()
            self.assertEqual(row, (partial_path, None, None))
        finally:
            check.close()

    def _create_v1_database(self, path: Path) -> None:
        self._create_v2_database(path)
        connection = sqlite3.connect(path)
        try:
            connection.execute("DROP TRIGGER studio_jobs_published_metadata_on_insert")
            connection.execute("DROP TRIGGER studio_jobs_published_metadata_on_update")
            connection.execute("PRAGMA user_version = 1")
            connection.commit()
        finally:
            connection.close()

    def _assert_legacy_migration_rejects_invalid_publication_row(
        self,
        legacy_path: Path,
        create_database: object,
        fields: dict[str, object],
        expected_version: int,
    ) -> None:
        create_database(legacy_path)
        connection = sqlite3.connect(legacy_path)
        try:
            assignments = ", ".join(f"{field} = ?" for field in fields)
            connection.execute(
                f"UPDATE studio_jobs SET {assignments} WHERE studio_job_id = ?",
                [*fields.values(), "studio:v2"],
            )
            connection.commit()
            before = connection.execute(
                """
                SELECT publication_state, state, provider_output_identity_json,
                       publication_lease_owner, publication_lease_token,
                       publication_lease_expires_at, published_path,
                       source_media_sha256, published_file_sha256
                FROM studio_jobs WHERE studio_job_id = ?
                """,
                ("studio:v2",),
            ).fetchone()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store_module.JobStore(legacy_path)

        check = sqlite3.connect(legacy_path)
        try:
            self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], expected_version)
            after = check.execute(
                """
                SELECT publication_state, state, provider_output_identity_json,
                       publication_lease_owner, publication_lease_token,
                       publication_lease_expires_at, published_path,
                       source_media_sha256, published_file_sha256
                FROM studio_jobs WHERE studio_job_id = ?
                """,
                ("studio:v2",),
            ).fetchone()
            self.assertEqual(after, before)
        finally:
            check.close()

    def test_v1_and_v2_migrations_fail_closed_for_invalid_publication_state(self) -> None:
        backslash = chr(92)
        invalid_rows = (
            {"publication_lease_owner": "orphan-owner"},
            {
                "published_path": "C:" + backslash + "renders" + backslash + "take.mp4",
                "source_media_sha256": "source-hash",
                "published_file_sha256": "published-hash",
            },
            {
                "publication_state": "publishing",
                "state": "ready",
                "provider_output_identity_json": '{"filename":"take.mp4"}',
                "publication_lease_owner": "owner",
                "publication_lease_token": "token",
                "publication_lease_expires_at": 100.0,
                "published_path": "C:" + backslash + "renders" + backslash + "take.mp4",
                "source_media_sha256": "source-hash",
                "published_file_sha256": "published-hash",
            },
            {"publication_state": "publishing"},
            {
                "publication_state": "publishing",
                "publication_lease_owner": "owner",
                "publication_lease_token": "token",
                "publication_lease_expires_at": 100.0,
            },
            {
                "publication_state": "published",
                "state": "ready",
                "published_path": "C:" + backslash + "renders" + backslash + "take.mp4",
                "source_media_sha256": "source-hash",
                "published_file_sha256": "published-hash",
            },
            {
                "publication_state": "published",
                "state": "queued",
                "published_path": "C:" + backslash + "renders" + backslash + "take.mp4",
                "source_media_sha256": "source-hash",
                "published_file_sha256": "published-hash",
            },
            {
                "publication_state": "published",
                "state": "ready",
                "provider_output_identity_json": '{"filename":"take.mp4"}',
                "published_path": "C:" + backslash + "renders" + backslash + "take.mp4",
                "source_media_sha256": "source-hash",
                "published_file_sha256": "published-hash",
            },
        )
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            for index, fields in enumerate(invalid_rows):
                with self.subTest(version=version, fields=fields):
                    legacy_path = Path(self.tempdir.name) / f"invalid-v{version}-{index}.sqlite3"
                    self._assert_legacy_migration_rejects_invalid_publication_row(
                        legacy_path,
                        create_database,
                        fields,
                        version,
                    )

    def test_v1_and_v2_migrations_accept_published_rows_only_with_a_valid_preserved_lease(self) -> None:
        backslash = chr(92)
        preserved_lease = {
            "publication_state": "published",
            "state": "ready",
            "provider_output_identity_json": '{"filename":"take.mp4"}',
            "publication_lease_owner": "legacy-owner",
            "publication_lease_token": "legacy-token",
            "publication_lease_expires_at": 100.0,
            "published_path": "C:" + backslash + "renders" + backslash + "take.mp4",
            "source_media_sha256": "source-hash",
            "published_file_sha256": "published-hash",
        }
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            with self.subTest(version=version):
                legacy_path = Path(self.tempdir.name) / f"valid-published-v{version}.sqlite3"
                create_database(legacy_path)
                connection = sqlite3.connect(legacy_path)
                try:
                    assignments = ", ".join(f"{field} = ?" for field in preserved_lease)
                    connection.execute(
                        f"UPDATE studio_jobs SET {assignments} WHERE studio_job_id = ?",
                        [*preserved_lease.values(), "studio:v2"],
                    )
                    connection.commit()
                finally:
                    connection.close()

                migrated = self.store_module.JobStore(legacy_path)
                try:
                    self.assertEqual(migrated.get_job("studio:v2").publication_state, "published")
                    self.assertEqual(
                        migrated.get_job("studio:v2").publication_lease_token,
                        "legacy-token",
                    )
                finally:
                    migrated.close()

    def test_direct_sql_cannot_mutate_job_ids_or_regress_lifecycle_on_fresh_and_migrated_ledgers(self) -> None:
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"monotonic-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        for scenario_name, database_path, scenario_store, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"direct-monotonic-{scenario_name}"),
                            connection_id=f"direct-monotonic-{scenario_name}",
                        )
                    else:
                        record = scenario_store.get_job("studio:v2")

                    connection = sqlite3.connect(database_path)
                    try:
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET studio_job_id = ? WHERE studio_job_id = ?",
                                ("studio:changed", record.studio_job_id),
                            )
                        connection.rollback()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET studio_job_id = NULL WHERE studio_job_id = ?",
                                (record.studio_job_id,),
                            )
                        connection.rollback()

                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET state = 'submitting' WHERE studio_job_id = ?",
                                (record.studio_job_id,),
                            )
                        connection.rollback()
                    finally:
                        connection.close()

                    scenario_store.transition(record.studio_job_id, "ready")
                    connection = sqlite3.connect(database_path)
                    try:
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET state = 'failed' WHERE studio_job_id = ?",
                                (record.studio_job_id,),
                            )
                        connection.rollback()
                    finally:
                        connection.close()
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_direct_sql_cannot_reset_published_publication_state_on_fresh_and_migrated_ledgers(self) -> None:
        backslash = chr(92)
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"published-terminal-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        for scenario_name, database_path, scenario_store, create_database in scenarios:
            with self.subTest(scenario=scenario_name):
                try:
                    if create_database is None:
                        record = scenario_store.create_or_get_job(
                            self.request(f"direct-published-terminal-{scenario_name}"),
                            connection_id=f"direct-published-terminal-{scenario_name}",
                            frozen_destination="C:" + backslash + "renders",
                        )
                    else:
                        record = scenario_store.get_job("studio:v2")
                        record = scenario_store.transition(record.studio_job_id, "ready")
                        scenario_store.set_output_identity(
                            record.studio_job_id,
                            {"filename": "take.mp4"},
                        )
                    if create_database is None:
                        scenario_store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                        record = scenario_store.transition(record.studio_job_id, "ready")
                    lease = scenario_store.acquire_publication_lease(record.studio_job_id, "published-owner", now=100.0)
                    self.assertIsNotNone(lease)
                    scenario_store.release_publication_lease(
                        record.studio_job_id,
                        "published-owner",
                        lease.token,
                        now=101.0,
                        published_path="C:" + backslash + "renders" + backslash + "take.mp4",
                        source_media_sha256="source-hash",
                        published_file_sha256="published-hash",
                    )
                    connection = sqlite3.connect(database_path)
                    try:
                        connection.commit()
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET publication_state = 'unpublished' WHERE studio_job_id = ?",
                                (record.studio_job_id,),
                            )
                        connection.rollback()
                    finally:
                        connection.close()
                finally:
                    if create_database is not None:
                        scenario_store.close()

    def test_direct_sql_cannot_reset_terminal_stamp_state_but_failed_api_stamps_remain_retryable(self) -> None:
        record = self.store.create_or_get_job(self.request("direct-stamp-terminal"), connection_id="direct-stamp-terminal")
        self.store.begin_stamp(record.studio_job_id)
        succeeded = self.store.finish_stamp(record.studio_job_id, success=True)
        connection = sqlite3.connect(self.db_path)
        try:
            connection.commit()
            for reset_state in ("pending", "not_started"):
                with self.subTest(reset_state=reset_state):
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            "UPDATE studio_jobs SET stamp_state = ? WHERE studio_job_id = ?",
                            (reset_state, record.studio_job_id),
                        )
                    connection.rollback()
                    connection.commit()
            connection.execute(
                "UPDATE studio_jobs SET stamp_state = 'succeeded' WHERE studio_job_id = ?",
                (record.studio_job_id,),
            )
            connection.commit()
        finally:
            connection.close()
        self.assertEqual(self.store.get_job(record.studio_job_id), succeeded)

        failed_record = self.store.create_or_get_job(
            self.request("direct-stamp-failed-retry"),
            connection_id="direct-stamp-failed-retry",
        )
        self.store.begin_stamp(failed_record.studio_job_id)
        failed = self.store.finish_stamp(failed_record.studio_job_id, success=False)
        connection = sqlite3.connect(self.db_path)
        try:
            connection.commit()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET stamp_state = 'not_started' WHERE studio_job_id = ?",
                    (failed_record.studio_job_id,),
                )
            connection.rollback()
        finally:
            connection.close()
        retry = self.store.begin_stamp(failed_record.studio_job_id)
        self.assertEqual((retry.stamp_state, retry.stamp_attempt_count), ("pending", failed.stamp_attempt_count + 1))

    def test_v1_migration_preserves_rows_and_adds_durability_triggers(self) -> None:
        backslash = chr(92)
        legacy_path = Path(self.tempdir.name) / "legacy.sqlite3"
        connection = sqlite3.connect(legacy_path)
        try:
            connection.executescript(
                """
                CREATE TABLE studio_jobs (
                    studio_job_id TEXT PRIMARY KEY,
                    client_request_id TEXT NOT NULL UNIQUE,
                    provider_id TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    provider_job_id TEXT,
                    connection_id TEXT NOT NULL,
                    request_json TEXT NOT NULL,
                    request_hash TEXT NOT NULL,
                    frozen_destination TEXT NOT NULL,
                    requested_basename TEXT NOT NULL,
                    state TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    queued_at REAL,
                    running_at REAL,
                    completed_at REAL,
                    reason_code TEXT,
                    provider_output_identity_json TEXT,
                    publication_state TEXT NOT NULL DEFAULT 'unpublished',
                    publication_lease_owner TEXT,
                    publication_lease_token TEXT,
                    publication_lease_expires_at REAL,
                    published_path TEXT,
                    source_media_sha256 TEXT,
                    published_file_sha256 TEXT,
                    stamp_state TEXT NOT NULL DEFAULT 'not_started',
                    stamp_attempt_count INTEGER NOT NULL DEFAULT 0
                );
                CREATE UNIQUE INDEX studio_jobs_provider_identity
                    ON studio_jobs(provider_id, provider_job_id)
                    WHERE provider_job_id IS NOT NULL;
                CREATE UNIQUE INDEX studio_jobs_one_active_comfy_connection
                    ON studio_jobs(provider_id, connection_id)
                    WHERE provider_id = 'comfyui-local' AND state IN ('submitting','queued','running');
                CREATE INDEX studio_jobs_state_index ON studio_jobs(state);
                PRAGMA user_version = 1;
                """
            )
            connection.execute(
                """
                INSERT INTO studio_jobs (
                    studio_job_id, client_request_id, provider_id, target_id,
                    connection_id, request_json, request_hash, frozen_destination,
                    requested_basename, state, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "studio:legacy",
                    "legacy-client",
                    "comfyui-local",
                    "minimax-h3-t2v",
                    "legacy-connection",
                    "{}",
                    "legacy-hash",
                    "C:" + backslash + "renders",
                    "take.mp4",
                    "queued",
                    1.0,
                    1.0,
                ),
            )
            connection.commit()
        finally:
            connection.close()

        migrated = self.store_module.JobStore(legacy_path)
        try:
            self.assertEqual(migrated.get_job("studio:legacy").client_request_id, "legacy-client")
            check = sqlite3.connect(legacy_path)
            try:
                self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], 4)
                with self.assertRaises(sqlite3.IntegrityError):
                    check.execute(
                        "UPDATE studio_jobs SET provider_job_id = 'first' WHERE studio_job_id = 'studio:legacy'"
                    )
                    check.execute(
                        "UPDATE studio_jobs SET provider_job_id = 'second' WHERE studio_job_id = 'studio:legacy'"
                    )
                check.rollback()
                check.execute(
                    "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                    ('{"filename":"take.mp4"}', "studio:legacy"),
                )
                with self.assertRaises(sqlite3.IntegrityError):
                    check.execute(
                        "UPDATE studio_jobs SET publication_state = 'published' WHERE studio_job_id = 'studio:legacy'"
                    )
            finally:
                check.close()
        finally:
            migrated.close()
    def test_path_text_rejects_traversal_and_invalid_windows_components_across_path_fields(self) -> None:
        backslash = chr(92)
        invalid_paths = (
            "C:" + backslash + "renders" + backslash + ".." + backslash + "secret",
            "C:" + backslash + "bad:name.mp4",
            "C:" + backslash + "CON.mp4",
            "C:" + backslash + "trailing.",
            "C:" + backslash + "trailing ",
            "C:" + backslash + "bad" + chr(1) + "name.mp4",
            "C:" + backslash + "bad|name.mp4",
        )
        for path in invalid_paths:
            with self.subTest(path=path):
                with self.assertRaises(self.store_module.InvalidRequestError) as caught:
                    self.store_module.JobStore._path_text(path, "path")
                self.assertEqual(caught.exception.reason_code, "invalid_request")

        for index, path in enumerate(invalid_paths):
            with self.subTest(field_name="save_to", path=path):
                request = self.request(f"save-to-component-invalid-{index}")
                object.__setattr__(request, "save_to", path)
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(request, connection_id=f"save-to-component-invalid-{index}")

            with self.subTest(field_name="approved_root", path=path):
                request = self.request(f"approved-root-component-invalid-{index}")
                object.__setattr__(request, "approved_roots", (path,))
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(request, connection_id=f"approved-root-component-invalid-{index}")

            with self.subTest(field_name="frozen_destination", path=path):
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.create_or_get_job(
                        self.request(f"frozen-component-invalid-{index}"),
                        connection_id=f"frozen-component-invalid-{index}",
                        frozen_destination=path,
                    )

            with self.subTest(field_name="published_path", path=path):
                record = self.store.create_or_get_job(
                    self.request(f"published-component-invalid-{index}"),
                    connection_id=f"published-component-invalid-{index}",
                    frozen_destination="C:" + backslash + "renders",
                )
                self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"})
                self.store.transition(record.studio_job_id, "ready")
                lease = self.store.acquire_publication_lease(
                    record.studio_job_id,
                    "published-component-owner",
                    now=100.0,
                    lease_seconds=1000.0,
                )
                self.assertIsNotNone(lease)
                with self.assertRaises(self.store_module.InvalidRequestError):
                    self.store.release_publication_lease(
                        record.studio_job_id,
                        "published-component-owner",
                        lease.token,
                        now=101.0,
                        published_path=path,
                        source_media_sha256="source-hash",
                        published_file_sha256="published-hash",
                    )

    @staticmethod
    def _insert_direct_job(
        connection: sqlite3.Connection,
        suffix: str,
        *,
        state: str = "queued",
        provider_output_identity_json: str | None = None,
        publication_state: str = "unpublished",
        publication_lease_owner: str | None = None,
        publication_lease_token: str | None = None,
        publication_lease_expires_at: float | None = None,
        published_path: str | None = None,
        source_media_sha256: str | None = None,
        published_file_sha256: str | None = None,
        stamp_state: str = "not_started",
        stamp_attempt_count: int = 0,
    ) -> None:
        connection.execute(
            """
            INSERT INTO studio_jobs (
                studio_job_id, client_request_id, provider_id, target_id,
                connection_id, request_json, request_hash, frozen_destination,
                requested_basename, state, created_at, updated_at,
                provider_output_identity_json, publication_state,
                publication_lease_owner, publication_lease_token,
                publication_lease_expires_at, published_path,
                source_media_sha256, published_file_sha256,
                stamp_state, stamp_attempt_count,
                project_id, row_contract, destination_identity, published_identity
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                f"studio:direct-{suffix}",
                f"direct-client-{suffix}",
                "comfyui-local",
                "minimax-h3-t2v",
                f"direct-connection-{suffix}",
                "{}",
                __import__("hashlib").sha256(b"{}").hexdigest(),
                None,
                "take.mp4",
                state,
                1.0,
                1.0,
                provider_output_identity_json,
                publication_state,
                publication_lease_owner,
                publication_lease_token,
                publication_lease_expires_at,
                published_path,
                source_media_sha256,
                published_file_sha256,
                stamp_state,
                stamp_attempt_count,
                None,
                4,
                "d" * 64,
                None,
            ),
        )

    def test_direct_sql_rejects_fabricated_publication_inserts_on_fresh_and_migrated_ledgers(self) -> None:
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"publication-insert-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        complete_lease = {
            "publication_lease_owner": "fabricated-owner",
            "publication_lease_token": "fabricated-token",
            "publication_lease_expires_at": 100.0,
        }
        complete_metadata = {
            "published_path": "C:" + chr(92) + "renders" + chr(92) + "take.mp4",
            "source_media_sha256": "source-hash",
            "published_file_sha256": "published-hash",
        }
        invalid_cases = (
            {"publication_state": "unpublished", **complete_lease},
            {"publication_state": "unpublished", **complete_metadata},
            {
                "state": "ready",
                "provider_output_identity_json": '{"filename":"take.mp4"}',
                "publication_state": "publishing",
                **complete_lease,
            },
            {
                "state": "ready",
                "provider_output_identity_json": '{"filename":"take.mp4"}',
                "publication_state": "published",
                **complete_lease,
                **complete_metadata,
            },
        )

        try:
            for scenario_name, database_path, scenario_store, create_database in scenarios:
                with self.subTest(scenario=scenario_name):
                    for index, fields in enumerate(invalid_cases):
                        connection = sqlite3.connect(database_path)
                        try:
                            with self.assertRaises(sqlite3.IntegrityError):
                                self._insert_direct_job(connection, f"{scenario_name}-invalid-{index}", **fields)
                            connection.rollback()
                            self.assertIsNone(
                                connection.execute(
                                    "SELECT 1 FROM studio_jobs WHERE studio_job_id = ?",
                                    (f"studio:direct-{scenario_name}-invalid-{index}",),
                                ).fetchone()
                            )
                        finally:
                            connection.close()

                    valid_suffix = f"{scenario_name}-valid"
                    connection = sqlite3.connect(database_path)
                    try:
                        self._insert_direct_job(connection, valid_suffix)
                        connection.commit()
                    finally:
                        connection.close()
                    self.assertEqual(
                        scenario_store.get_scoped(
                            studio_job_id=f"studio:direct-{valid_suffix}",
                            expected_project_id=None,
                        ).publication_state,
                        "unpublished",
                    )
        finally:
            for _scenario_name, _database_path, scenario_store, create_database in scenarios:
                if create_database is not None:
                    scenario_store.close()

    def test_direct_sql_rejects_noninitial_stamp_inserts_on_fresh_and_migrated_ledgers(self) -> None:
        scenarios = [("fresh", self.db_path, self.store, None)]
        for version, create_database in ((1, self._create_v1_database), (2, self._create_v2_database)):
            legacy_path = Path(self.tempdir.name) / f"stamp-insert-v{version}.sqlite3"
            create_database(legacy_path)
            scenarios.append((f"v{version}", legacy_path, self.store_module.JobStore(legacy_path), create_database))

        try:
            for scenario_name, database_path, scenario_store, create_database in scenarios:
                with self.subTest(scenario=scenario_name):
                    for index, stamp_state in enumerate(("pending", "succeeded", "failed")):
                        connection = sqlite3.connect(database_path)
                        try:
                            with self.assertRaises(sqlite3.IntegrityError):
                                self._insert_direct_job(
                                    connection,
                                    f"{scenario_name}-invalid-{index}",
                                    stamp_state=stamp_state,
                                    stamp_attempt_count=1,
                                )
                            connection.rollback()
                        finally:
                            connection.close()

                    valid_suffix = f"{scenario_name}-valid"
                    connection = sqlite3.connect(database_path)
                    try:
                        self._insert_direct_job(connection, valid_suffix)
                        connection.commit()
                    finally:
                        connection.close()
                    valid = scenario_store.get_scoped(
                        studio_job_id=f"studio:direct-{valid_suffix}",
                        expected_project_id=None,
                    )
                    self.assertEqual((valid.stamp_state, valid.stamp_attempt_count), ("not_started", 0))
        finally:
            for _scenario_name, _database_path, scenario_store, create_database in scenarios:
                if create_database is not None:
                    scenario_store.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)


class ProjectIdentityTests(unittest.TestCase):
    """V20 Task 6 contract/project identity and scoped-ledger probes."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.store_module = importlib.import_module(f"{_PACKAGE_NAME}.job_store")

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tempdir.name) / "v4.sqlite3"
        self.store = self.store_module.JobStore(self.db_path)

    def tearDown(self) -> None:
        self.store.close()
        self.tempdir.cleanup()

    def _legacy_request(self, client_request_id: str):
        backslash = chr(92)
        return self.package.GenerationRequest(
            client_request_id=client_request_id,
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            args={"prompt": "legacy prompt"},
            save_to="C:" + backslash + "renders" + backslash + "take.mp4",
            approved_roots=["C:" + backslash + "renders"],
        )

    def _request_json(self, prompt: str = "v4 prompt") -> tuple[str, str]:
        payload = json.dumps({"args": {"prompt": prompt}}, separators=(",", ":"), ensure_ascii=False)
        digest = __import__("hashlib").sha256(payload.encode("utf-8")).hexdigest()
        return payload, digest

    def _create(
        self,
        *,
        project_id: str | None = "prj_" + "a" * 32,
        studio_job_id: str = "studio_v4_1",
        client_request_id: str | None = None,
    ):
        request_json, request_hash = self._request_json()
        return self.store.create_or_get_v4(
            studio_job_id=studio_job_id,
            client_request_id=client_request_id or studio_job_id,

            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            project_id=project_id,
            request_json=request_json,
            request_hash=request_hash,
            destination_identity="b" * 64,
            requested_basename="take.mp4",
        )

    def test_fresh_v4_schema_and_scoped_create_get_round_trip(self) -> None:
        self.assertEqual(self.store_module.SCHEMA_VERSION, 4)
        connection = sqlite3.connect(self.db_path)
        try:
            self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], 4)
            columns = {row[1] for row in connection.execute("PRAGMA table_info(studio_jobs)")}
        finally:
            connection.close()
        self.assertTrue({"project_id", "row_contract", "destination_identity", "published_identity"}.issubset(columns))

        record = self._create()
        self.assertEqual(record.row_contract, 4)
        self.assertEqual(record.project_id, "prj_" + "a" * 32)
        self.assertEqual(record.destination_identity, "b" * 64)
        self.assertIsNone(record.frozen_destination)
        self.assertIsNone(record.published_identity)
        self.assertEqual(
            self.store.get_scoped(
                studio_job_id=record.studio_job_id,
                expected_project_id=record.project_id,
            ),
            record,
        )

    def test_scope_is_checked_before_provider_or_lifecycle_mutation(self) -> None:
        record = self._create()
        with self.assertRaises(self.store_module.ProjectScopeMismatchError) as caught:
            self.store.bind_provider_job(
                studio_job_id=record.studio_job_id,
                provider_job_id="provider-1",
                expected_project_id="prj_" + "c" * 32,
            )
        self.assertEqual(caught.exception.reason_code, "project_scope_mismatch")
        self.assertEqual(
            self.store.get_scoped(
                studio_job_id=record.studio_job_id,
                expected_project_id=record.project_id,
            ),
            record,
        )

    def test_v4_provider_binding_and_atomic_delivery_are_write_once(self) -> None:
        record = self._create(project_id=None, studio_job_id="studio_v4_2")
        bound = self.store.bind_provider_job(
            studio_job_id=record.studio_job_id,
            provider_job_id="provider-1",
            expected_project_id=None,
        )
        self.assertEqual(bound.provider_job_id, "provider-1")
        ready = self.store.complete_v4_delivery(
            studio_job_id=record.studio_job_id,
            expected_project_id=None,
            published_identity="d" * 64,
            output_sha256="e" * 64,
            output_bytes=123,
        )
        self.assertEqual(ready.state, "ready")
        self.assertEqual(ready.published_identity, "d" * 64)
        self.assertIsNotNone(ready.provider_output_identity_json)
        self.assertEqual(
            self.store.complete_v4_delivery(
                studio_job_id=record.studio_job_id,
                expected_project_id=None,
                published_identity="d" * 64,
                output_sha256="e" * 64,
                output_bytes=123,
            ),
            ready,
        )
        with self.assertRaises(self.store_module.InvalidRequestError):
            self.store.complete_v4_delivery(
                studio_job_id=record.studio_job_id,
                expected_project_id=None,
                published_identity="f" * 64,
                output_sha256="e" * 64,
                output_bytes=123,
            )

    def test_v4_delivery_identity_is_exact_and_only_atomic_sql_transition_is_allowed(self) -> None:
        valid_json = '{"bytes":123,"published_identity":"' + "d" * 64 + '","sha256":"' + "e" * 64 + '"}'
        invalid_values = (
            "1",
            "[]",
            '{"bytes":123,"published_identity":"' + "d" * 64 + '"}',
            '{"bytes":123,"published_identity":"' + "d" * 64 + '","sha256":"' + "e" * 64 + '","path":"take.mp4"}',
            '{"sha256":"' + "e" * 64 + '","published_identity":"' + "d" * 64 + '","bytes":123}',
        )
        record = self._create(project_id=None, studio_job_id="studio_v4_identity")
        for index, value in enumerate(invalid_values):
            with self.subTest(invalid_value=value):
                pass
                connection = sqlite3.connect(self.db_path)
                try:
                    with self.assertRaises(sqlite3.IntegrityError):
                        connection.execute(
                            "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                            (value, record.studio_job_id),
                        )
                    connection.rollback()
                finally:
                    connection.close()
                self.assertIsNone(
                    self.store.get_scoped(
                        studio_job_id=record.studio_job_id,
                        expected_project_id=None,
                    ).provider_output_identity_json
                )

        early = record
        connection = sqlite3.connect(self.db_path)
        try:
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET published_identity = ? WHERE studio_job_id = ?",
                    ("d" * 64, early.studio_job_id),
                )
            connection.rollback()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET state = 'ready', provider_output_identity_json = ? WHERE studio_job_id = ?",
                    (valid_json, early.studio_job_id),
                )
            connection.rollback()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE studio_jobs SET state = 'ready', published_identity = ? WHERE studio_job_id = ?",
                    ("d" * 64, early.studio_job_id),
                )
            connection.rollback()
            connection.execute(
                """
                UPDATE studio_jobs
                SET state = 'ready', provider_output_identity_json = ?, published_identity = ?,
                    reason_code = NULL, completed_at = 10.0
                WHERE studio_job_id = ?
                """,
                (valid_json, "d" * 64, early.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()
        ready = self.store.get_scoped(
            studio_job_id=early.studio_job_id,
            expected_project_id=None,
        )
        self.assertEqual(ready.state, "ready")
        self.assertEqual(ready.published_identity, "d" * 64)
        self.assertEqual(ready.provider_output_identity_json, valid_json)

        connection = sqlite3.connect(self.db_path)
        try:
            for statement, value in (
                (
                    "UPDATE studio_jobs SET published_identity = NULL WHERE studio_job_id = ?",
                    None,
                ),
                (
                    "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                    valid_json.replace("123", "124"),
                ),
            ):
                with self.subTest(write_once_statement=statement):
                    with self.assertRaises(sqlite3.IntegrityError):
                        if value is None:
                            connection.execute(statement, (early.studio_job_id,))
                        else:
                            connection.execute(statement, (value, early.studio_job_id))
                    connection.rollback()
        finally:
            connection.close()

    def test_v4_read_rejects_illegal_published_identity_relation_after_trigger_bypass(self) -> None:
        record = self._create(project_id=None, studio_job_id="studio_v4_corrupt_relation")
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET published_identity = ? WHERE studio_job_id = ?",
                ("d" * 64, record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.get_scoped(
                studio_job_id=record.studio_job_id,
                expected_project_id=None,
            )
        with self.assertRaises(self.store_module.SchemaError):
            self.store.complete_v4_delivery(
                studio_job_id=record.studio_job_id,
                expected_project_id=None,
                published_identity="d" * 64,
                output_sha256="e" * 64,
                output_bytes=123,
            )

    def test_v4_apis_are_keyword_only_and_positional_calls_fail(self) -> None:
        methods = {
            "create_or_get_v4": ("value",),
            "get_scoped": ("studio:id", None),
            "bind_provider_job": ("studio:id", "provider", None),
            "finish_submit_without_job": ("studio:id", None, "failed", "job_lost"),
            "transition_scoped": ("studio:id", None, "queued", "running"),
            "complete_v4_delivery": ("studio:id", None, "d" * 64, "e" * 64, 1),
        }
        for name, positional_args in methods.items():
            with self.subTest(method=name):
                signature = inspect.signature(getattr(self.store_module.JobStore, name))
                parameters = tuple(signature.parameters.values())[1:]
                self.assertTrue(parameters)
                self.assertTrue(all(parameter.kind is inspect.Parameter.KEYWORD_ONLY for parameter in parameters))
                with self.assertRaises(TypeError):
                    getattr(self.store, name)(*positional_args)

    def test_legacy_public_methods_reject_v4_rows_without_mutation(self) -> None:
        record = self._create(project_id=None, studio_job_id="studio_v4_scope_guard")
        before = self.store.get_scoped(
            studio_job_id=record.studio_job_id,
            expected_project_id=None,
        )
        calls = {
            "get_job": lambda: self.store.get_job(record.studio_job_id),
            "get_by_client_request_id": lambda: self.store.get_by_client_request_id(record.client_request_id),
            "transition": lambda: self.store.transition(record.studio_job_id, "running"),
            "update_provider_job": lambda: self.store.update_provider_job(record.studio_job_id, "provider-1"),
            "set_output_identity": lambda: self.store.set_output_identity(record.studio_job_id, {"filename": "take.mp4"}),
            "backfill_ready_output_identity": lambda: self.store.backfill_ready_output_identity(
                record.studio_job_id,
                {"filename": "take.mp4"},
            ),
            "fail_ready_without_output": lambda: self.store.fail_ready_without_output(
                record.studio_job_id,
                "output_missing",
            ),
            "acquire_publication_lease": lambda: self.store.acquire_publication_lease(record.studio_job_id, "owner"),
            "release_publication_lease": lambda: self.store.release_publication_lease(
                record.studio_job_id,
                "owner",
                "token",
            ),
            "begin_stamp": lambda: self.store.begin_stamp(record.studio_job_id),
            "finish_stamp": lambda: self.store.finish_stamp(record.studio_job_id, success=True),
        }
        for name, call in calls.items():
            with self.subTest(method=name):
                with self.assertRaises(self.store_module.InvalidRequestError):
                    call()
                self.assertEqual(
                    self.store.get_scoped(
                        studio_job_id=record.studio_job_id,
                        expected_project_id=None,
                    ),
                    before,
                )

        legacy = self.store.create_or_get_job(
            self._legacy_request("legacy-after-v4"),
            connection_id="legacy-after-v4",
        )
        self.assertEqual(self.store.get_job(legacy.studio_job_id), legacy)
        self.assertEqual(self.store.transition(legacy.studio_job_id, "running").state, "running")

    def test_complete_v4_delivery_rejects_unrelated_existing_output_identity(self) -> None:
        record = self._create(project_id=None, studio_job_id="studio_v4_output_mismatch")
        connection = sqlite3.connect(self.db_path)
        try:
            trigger_names = [
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                )
            ]
            for trigger_name in trigger_names:
                connection.execute(f'DROP TRIGGER "{trigger_name}"')
            connection.execute("PRAGMA ignore_check_constraints = ON")
            connection.execute(
                "UPDATE studio_jobs SET provider_output_identity_json = ? WHERE studio_job_id = ?",
                ('{"filename":"unrelated.mp4"}', record.studio_job_id),
            )
            connection.commit()
        finally:
            connection.close()

        with self.assertRaises(self.store_module.SchemaError):
            self.store.complete_v4_delivery(
                studio_job_id=record.studio_job_id,
                expected_project_id=None,
                published_identity="d" * 64,
                output_sha256="e" * 64,
                output_bytes=123,
            )
        connection = sqlite3.connect(self.db_path)
        try:
            current = connection.execute(
                "SELECT state, published_identity, provider_output_identity_json FROM studio_jobs WHERE studio_job_id = ?",
                (record.studio_job_id,),
            ).fetchone()
        finally:
            connection.close()
        self.assertEqual(current, ("submitting", None, '{"filename":"unrelated.mp4"}'))

    def test_v4_basename_requires_lowercase_mp4_before_sql(self) -> None:
        request_json, request_hash = self._request_json()
        with self.assertRaises(self.store_module.InvalidRequestError) as caught:
            self.store.create_or_get_v4(
                studio_job_id="studio_v4_uppercase_basename",
                client_request_id="client-v4-upper",
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                project_id=None,
                request_json=request_json,
                request_hash=request_hash,
                destination_identity="b" * 64,
                requested_basename="TAKE.MP4",
            )
        self.assertEqual(caught.exception.reason_code, "invalid_request")
        self.assertEqual(self.store.count_jobs(), 0)


class SchemaV4MigrationTests(unittest.TestCase):
    """Table-rebuild, rollback, and trigger-parity probes for V1/V2/V3."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.package = _load_package()
        cls.store_module = importlib.import_module(f"{_PACKAGE_NAME}.job_store")

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def _legacy(self, version: int) -> Path:
        path = Path(self.tempdir.name) / f"legacy-v{version}.sqlite3"
        connection = sqlite3.connect(path)
        try:
            connection.executescript(
                """
                CREATE TABLE studio_jobs (
                    studio_job_id TEXT PRIMARY KEY,
                    client_request_id TEXT NOT NULL UNIQUE,
                    provider_id TEXT NOT NULL,
                    target_id TEXT NOT NULL,
                    provider_job_id BLOB,
                    connection_id TEXT NOT NULL,
                    request_json TEXT NOT NULL,
                    request_hash TEXT NOT NULL,
                    frozen_destination TEXT NOT NULL,
                    requested_basename TEXT NOT NULL,
                    state TEXT NOT NULL,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL,
                    queued_at REAL,
                    running_at REAL,
                    completed_at REAL,
                    reason_code TEXT,
                    provider_output_identity_json TEXT,
                    publication_state TEXT NOT NULL DEFAULT 'unpublished',
                    publication_lease_owner TEXT,
                    publication_lease_token TEXT,
                    publication_lease_expires_at REAL,
                    published_path TEXT,
                    source_media_sha256 TEXT,
                    published_file_sha256 TEXT,
                    stamp_state TEXT NOT NULL DEFAULT 'not_started',
                    stamp_attempt_count INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX studio_jobs_state_index ON studio_jobs(state);
                """
            )
            values = (
                "studio:legacy",
                "legacy-client",
                "comfyui-local",
                "minimax-h3-t2v",
                sqlite3.Binary(b"opaque-provider"),
                "legacy-connection",
                '{"legacy":true}',
                "legacy-hash",
                "C:" + chr(92) + "renders",
                "take.mp4",
                "queued",
                1.0,
                2.0,
                1.0,
                None,
                None,
                None,
                None,
                "unpublished",
                None,
                None,
                None,
                None,
                None,
                None,
                "not_started",
                0,
            )
            connection.execute(
                "INSERT INTO studio_jobs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                values,
            )
            connection.execute(f"PRAGMA user_version={version}")
            connection.commit()
        finally:
            connection.close()
        return path

    def test_all_supported_legacy_versions_rebuild_to_v4_and_preserve_values(self) -> None:
        for version in (1, 2, 3):
            path = self._legacy(version)
            before = sqlite3.connect(path)
            try:
                original = before.execute("SELECT * FROM studio_jobs").fetchone()
            finally:
                before.close()
            store = self.store_module.JobStore(path)
            try:
                self.assertEqual(store.get_job("studio:legacy").row_contract, 3)
                self.assertEqual(store.get_job("studio:legacy").provider_job_id, b"opaque-provider")
            finally:
                store.close()
            after = sqlite3.connect(path)
            try:
                self.assertEqual(after.execute("PRAGMA user_version").fetchone()[0], 4)
                self.assertEqual(after.execute("SELECT COUNT(*) FROM studio_jobs").fetchone()[0], 1)
                migrated = after.execute("SELECT * FROM studio_jobs").fetchone()
                self.assertEqual(migrated[:27], original)
                self.assertIsNone(migrated[27])
                self.assertEqual(migrated[28], 3)
                self.assertIsNone(migrated[29])
                self.assertIsNone(migrated[30])
            finally:
                after.close()

    def test_future_schema_is_rejected_without_rewriting_database(self) -> None:
        path = self._legacy(3)
        connection = sqlite3.connect(path)
        try:
            connection.execute("PRAGMA user_version=99")
            connection.commit()
        finally:
            connection.close()
        with self.assertRaises(self.store_module.SchemaError):
            self.store_module.JobStore(path)
        check = sqlite3.connect(path)
        try:
            self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], 99)
            self.assertEqual(check.execute("SELECT COUNT(*) FROM studio_jobs").fetchone()[0], 1)
        finally:
            check.close()

    def test_migration_fault_rolls_back_table_rebuild_and_schema_version(self) -> None:
        path = self._legacy(3)
        before = sqlite3.connect(path)
        try:
            original = before.execute("SELECT * FROM studio_jobs").fetchone()
        finally:
            before.close()

        with mock.patch.object(
            self.store_module.JobStore,
            "_install_durability_triggers",
            side_effect=RuntimeError("trigger install fault"),
        ):
            with self.assertRaises(RuntimeError):
                self.store_module.JobStore(path)

        check = sqlite3.connect(path)
        try:
            self.assertEqual(check.execute("PRAGMA user_version").fetchone()[0], 3)
            self.assertEqual(check.execute("SELECT * FROM studio_jobs").fetchone(), original)
            columns = {row[1] for row in check.execute("PRAGMA table_info(studio_jobs)")}
            self.assertNotIn("row_contract", columns)
        finally:
            check.close()

    def test_fresh_and_migrated_trigger_inventories_match(self) -> None:
        fresh_path = Path(self.tempdir.name) / "fresh.sqlite3"
        fresh = self.store_module.JobStore(fresh_path)
        try:
            fresh_connection = sqlite3.connect(fresh_path)
            try:
                expected = {
                    row[0]
                    for row in fresh_connection.execute(
                        "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='studio_jobs'"
                    )
                }
            finally:
                fresh_connection.close()
        finally:
            fresh.close()
        for version in (1, 2, 3):
            path = self._legacy(version)
            migrated = self.store_module.JobStore(path)
            migrated.close()
            connection = sqlite3.connect(path)
            try:
                actual = {
                    row[0]
                    for row in connection.execute(
                        "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='studio_jobs'"
                    )
                }
            finally:
                connection.close()
            self.assertEqual(actual, expected)

    def test_fresh_schema_statement_smoke_executes_every_persisted_statement(self) -> None:
        path = Path(self.tempdir.name) / "statement-smoke.sqlite3"
        connection = sqlite3.connect(path)
        try:
            connection.create_function(
                self.store_module._SQLITE_PUBLISHED_PATH_CHILD_FUNCTION,
                2,
                self.store_module._sqlite_published_path_is_child,
                deterministic=True,
            )
            for _label, statement in self.store_module._FRESH_SCHEMA_STATEMENTS:
                connection.execute(statement)
            connection.execute("PRAGMA user_version=4")
            connection.commit()
            self.assertIsNotNone(
                connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'studio_jobs'"
                ).fetchone()
            )
            index_names = {
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'studio_jobs'"
                )
            }
            trigger_count = connection.execute(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
            ).fetchone()[0]
            self.assertTrue(
                {
                    label
                    for label, _statement in self.store_module._SCHEMA_INDEX_STATEMENTS
                }.issubset(index_names)
            )
            self.assertEqual(
                trigger_count,
                sum("CREATE TRIGGER" in statement for _label, statement in self.store_module._FRESH_SCHEMA_STATEMENTS),
            )
        finally:
            connection.close()

    def test_direct_sql_cannot_create_new_contract3_rows_on_fresh_or_migrated_ledgers(self) -> None:
        fresh_path = Path(self.tempdir.name) / "fresh-contract3.sqlite3"
        fresh_store = self.store_module.JobStore(fresh_path)
        scenarios = [("fresh", fresh_path, fresh_store)]
        for version in (1, 2, 3):
            path = self._legacy(version)
            scenarios.append((f"v{version}", path, self.store_module.JobStore(path)))

        request_json = "{}"
        request_hash = __import__("hashlib").sha256(request_json.encode("utf-8")).hexdigest()
        try:
            for scenario, path, store in scenarios:
                with self.subTest(scenario=scenario):
                    before = store.count_jobs()
                    connection = sqlite3.connect(path)
                    try:
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                """
                                INSERT INTO studio_jobs (
                                    studio_job_id, client_request_id, provider_id, target_id,
                                    connection_id, request_json, request_hash, frozen_destination,
                                    requested_basename, state, created_at, updated_at,
                                    project_id, row_contract, destination_identity, published_identity
                                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 3, NULL, NULL)
                                """,
                                (
                                    f"studio:direct-contract3-{scenario}",
                                    f"direct-contract3-{scenario}",
                                    "comfyui-local",
                                    "minimax-h3-t2v",
                                    f"direct-contract3-connection-{scenario}",
                                    request_json,
                                    request_hash,
                                    "C:" + chr(92) + "renders",
                                    "take.mp4",
                                    "queued",
                                    1.0,
                                    1.0,
                                ),
                            )
                        connection.rollback()
                    finally:
                        connection.close()
                    self.assertEqual(store.count_jobs(), before)
        finally:
            for _scenario, _path, store in scenarios:
                store.close()

    def test_migrated_contract3_publication_relation_corruption_fails_closed(self) -> None:
        path = self._legacy(2)
        store = self.store_module.JobStore(path)
        try:
            record = store.get_job("studio:legacy")
            connection = sqlite3.connect(path)
            try:
                trigger_names = [
                    row[0]
                    for row in connection.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'studio_jobs'"
                    )
                ]
                for trigger_name in trigger_names:
                    connection.execute(f'DROP TRIGGER "{trigger_name}"')
                connection.execute("PRAGMA ignore_check_constraints = ON")
                connection.execute(
                    """
                    UPDATE studio_jobs
                    SET publication_lease_owner = ?, publication_lease_token = ?,
                        publication_lease_expires_at = ?
                    WHERE studio_job_id = ?
                    """,
                    ("migrated-orphan-owner", "migrated-orphan-token", 100.0, record.studio_job_id),
                )
                connection.commit()
            finally:
                connection.close()

            with self.assertRaises(self.store_module.SchemaError):
                store.get_job(record.studio_job_id)
            with self.assertRaises(self.store_module.SchemaError):
                store.get_by_client_request_id(record.client_request_id)
            with self.assertRaises(self.store_module.SchemaError):
                store.transition(record.studio_job_id, "running")
            with self.assertRaises(self.store_module.SchemaError):
                store.count_jobs()

            connection = sqlite3.connect(path)
            try:
                self.assertEqual(
                    connection.execute(
                        "SELECT state, publication_state, publication_lease_owner, publication_lease_token, publication_lease_expires_at FROM studio_jobs WHERE studio_job_id = ?",
                        (record.studio_job_id,),
                    ).fetchone(),
                    ("queued", "unpublished", "migrated-orphan-owner", "migrated-orphan-token", 100.0),
                )
            finally:
                connection.close()
        finally:
            store.close()

    def test_v4_provider_job_id_rejects_blob_on_fresh_and_migrated_ledgers(self) -> None:
        fresh_path = Path(self.tempdir.name) / "fresh-v4-provider-id.sqlite3"
        scenarios = [("fresh", fresh_path, self.store_module.JobStore(fresh_path))]
        for version in (1, 2, 3):
            path = self._legacy(version)
            scenarios.append((f"v{version}", path, self.store_module.JobStore(path)))

        request_json = "{}"
        request_hash = __import__("hashlib").sha256(request_json.encode("utf-8")).hexdigest()
        try:
            for scenario, path, store in scenarios:
                with self.subTest(scenario=scenario):
                    studio_job_id = f"studio:v4-provider-id-{scenario}"
                    store.create_or_get_v4(
                        studio_job_id=studio_job_id,
                        client_request_id=f"v4-provider-id-{scenario}",
                        provider_id="comfyui-local",
                        target_id="minimax-h3-t2v",
                        project_id=None,
                        request_json=request_json,
                        request_hash=request_hash,
                        destination_identity="d" * 64,
                        requested_basename="take.mp4",
                    )
                    connection = sqlite3.connect(path)
                    try:
                        with self.assertRaises(sqlite3.IntegrityError):
                            connection.execute(
                                "UPDATE studio_jobs SET provider_job_id = ? WHERE studio_job_id = ?",
                                (sqlite3.Binary(b"blob-provider-id"), studio_job_id),
                            )
                        connection.rollback()

                        connection.execute("DROP TRIGGER studio_jobs_provider_job_id_write_once")
                        connection.execute(
                            "UPDATE studio_jobs SET provider_job_id = ? WHERE studio_job_id = ?",
                            (sqlite3.Binary(b"corrupt-provider-id"), studio_job_id),
                        )
                        connection.commit()
                    finally:
                        connection.close()
                    with self.assertRaises(self.store_module.SchemaError):
                        store.get_scoped(
                            studio_job_id=studio_job_id,
                            expected_project_id=None,
                        )
        finally:
            for _scenario, _path, store in scenarios:
                store.close()
