from __future__ import annotations

import copy
import importlib
import importlib.util
import json
import sqlite3
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path
from types import ModuleType

from tests.backend.helpers import repository_root


_PACKAGE_NAME = "u4b_production_store_test_generation"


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


class ImageProducerJobStoreTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_package()
        cls.contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")
        cls.store_module = importlib.import_module(f"{_PACKAGE_NAME}.image_job_store")

    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.db = Path(self.tempdir.name) / "image-producer.sqlite3"
        self.store = self.store_module.ImageProducerJobStore(self.db)

    def tearDown(self) -> None:
        self.store.close()
        self.tempdir.cleanup()

    def reset_store(self) -> None:
        """Give destructive corruption probes an isolated durable ledger."""
        self.store.close()
        self.tempdir.cleanup()
        self.tempdir = tempfile.TemporaryDirectory()
        self.db = Path(self.tempdir.name) / "image-producer.sqlite3"
        self.store = self.store_module.ImageProducerJobStore(self.db)

    def basis(self) -> dict[str, object]:
        return {
            "context_id": "imgctx_" + "1" * 32,
            "work_id": "imgwork_" + "2" * 32,
            "basis_kind": "saved_revision",
            "revision_id": "imgrev_" + "3" * 32,
            "draft_generation": None,
            "basis_content_sha256": "9" * 64,
        }

    def snapshot(self, prompt: str = "exact prompt bytes ✓") -> dict[str, object]:
        return self.contract.build_snapshot(
            prompt,
            7,
            16,
            16,
            self.basis(),
            {"mode": "current", "owner_token": "owner-token", "expected_revision": 0},
        )

    def create(self, key: str = "operation-1", prompt: str = "exact prompt bytes ✓") -> dict[str, object]:
        job, replay = self.store.accept(key, self.snapshot(prompt), client_request_id=key)
        self.assertFalse(replay)
        return job

    def persist_envelope(self, job: dict[str, object]) -> None:
        connection = sqlite3.connect(self.db)
        try:
            connection.execute(
                """
                UPDATE image_producer_jobs
                SET job_json = ?, state = ?, provider_prompt_id = ?
                WHERE image_producer_job_id = ?
                """,
                (
                    self.contract.canonical_bytes(job).decode("utf-8"),
                    job["state"],
                    job["provider"]["prompt_id"],
                    job["image_producer_job_id"],
                ),
            )
            connection.commit()
        finally:
            connection.close()

    def bound_job(self, key: str) -> dict[str, object]:
        job = self.create(key)
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        return self.store.bind_provider_prompt(job_id, "provider-" + key)

    def output(self, digest: str = "e" * 64) -> dict[str, object]:
        return {
            "format": "png",
            "mime_type": "image/png",
            "byte_size": 79,
            "width": 16,
            "height": 16,
            "pixel_count": 256,
            "sha256": digest,
            "chunks": 3,
        }

    def result_evidence(self, job: dict[str, object], **changes: object) -> dict[str, object]:
        evidence = {
            "provider_id": self.contract.PROVIDER_ID,
            "provider_prompt_id": job["provider"]["prompt_id"],
            "target_id": self.contract.TARGET_ID,
            "capability_manifest_sha256": job["capability_manifest_sha256"],
            "api_graph_sha256": job["api_graph_sha256"],
            "request_snapshot_sha256": job["request_snapshot_sha256"],
            "context_basis": copy.deepcopy(job["context_basis"]),
            "result_sha256": "e" * 64,
        }
        evidence.update(changes)
        return evidence

    def ingested_job(self, key: str) -> dict[str, object]:
        job = self.bound_job(key)
        job["state"] = "ingested"
        job["pending_output"] = self.output()
        job["pending_bytes_sha256"] = job["pending_output"]["sha256"]
        job["result_evidence"] = self.result_evidence(job)
        self.persist_envelope(job)
        return job

    def published_job(self, key: str) -> dict[str, object]:
        job = self.ingested_job(key)
        job["artifact"] = {
            "material_id": "imgmat_" + "4" * 32,
            "artifact_sha256": job["pending_output"]["sha256"],
            "byte_size": job["pending_output"]["byte_size"],
            "width": job["pending_output"]["width"],
            "height": job["pending_output"]["height"],
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        }
        job["publication_path"] = "materials/" + job["pending_output"]["sha256"] + ".png"
        job["state"] = "published"
        self.persist_envelope(job)
        return job

    def test_default_ledger_path_uses_the_active_hermes_profile_home(self) -> None:
        self.store.close()
        with tempfile.TemporaryDirectory() as root:
            profile_home = Path(root) / "profile-home"
            with mock.patch.object(
                self.store_module, "get_hermes_home", return_value=profile_home
            ):
                profile_store = self.store_module.ImageProducerJobStore()
            try:
                self.assertEqual(
                    profile_store.path,
                    profile_home / "plugin-data" / "film-suite" / "image-producer-jobs.sqlite3",
                )
            finally:
                profile_store.close()
        self.store = self.store_module.ImageProducerJobStore(self.db)

    def test_dedicated_ledger_is_durable_and_replays_immutable_request_identity(self) -> None:
        first = self.create()
        job_id = first["image_producer_job_id"]
        self.assertRegex(job_id, r"^imgjob_[0-9a-f]{32}$")
        self.contract.validate_job(first)
        connection = sqlite3.connect(self.db)
        table_names = {
            row[0]
            for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        }
        connection.close()
        self.assertIn("image_producer_jobs", table_names)
        self.assertNotIn("studio_jobs", table_names)
        self.store.close()
        reopened = self.store_module.ImageProducerJobStore(self.db)
        try:
            replay, was_replay = reopened.accept("operation-1", self.snapshot(), client_request_id="operation-1")
            self.assertTrue(was_replay)
            self.assertEqual(replay, first)
            self.assertEqual(reopened.get_job(job_id), first)
            with self.assertRaises(self.store_module.ImageContractError):
                reopened.accept("operation-1", self.snapshot("changed prompt"), client_request_id="operation-1")
        finally:
            reopened.close()
            self.store = self.store_module.ImageProducerJobStore(self.db)

    def test_create_persists_submit_intent_before_any_provider_boundary(self) -> None:
        job = self.create()
        self.assertEqual(job["state"], "accepted")
        self.assertEqual(job["submission_count"], 0)
        self.assertEqual(job["submit_intent"]["attempt"], 1)
        operation = self.store.submit_operation(job["image_producer_job_id"])
        self.assertEqual(operation["kind"], "submit")
        persisted = self.store.get_job(job["image_producer_job_id"])
        self.assertEqual(persisted["submit_intent"], job["submit_intent"])
        self.assertEqual(persisted["provider"]["prompt_id"], None)

    def test_provider_correlation_is_owned_and_write_once(self) -> None:
        first = self.create("first")
        second = self.create("second")
        first_id = first["image_producer_job_id"]
        second_id = second["image_producer_job_id"]
        self.store.mark_submitting(first_id)
        bound = self.store.bind_provider_prompt(first_id, "provider-0001")
        self.assertEqual(bound["state"], "queued")
        self.assertEqual(bound["provider"]["prompt_id"], "provider-0001")
        self.assertEqual(self.store.status_operation(first_id, "provider-0001")["provider_prompt_id"], "provider-0001")
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.bind_provider_prompt(second_id, "provider-0001")
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.status_operation(second_id, "provider-0001")
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.bind_provider_prompt(first_id, "provider-0002")

    def test_database_rejects_direct_provider_rebinding(self) -> None:
        job = self.create("provider-write-once")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.bind_provider_prompt(job_id, "provider-0050")
        self.store.close()
        connection = sqlite3.connect(self.db)
        try:
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    "UPDATE image_producer_jobs SET provider_prompt_id = ? WHERE image_producer_job_id = ?",
                    ("provider-0051", job_id),
                )
                connection.commit()
        finally:
            connection.rollback()
            connection.close()
            self.store = self.store_module.ImageProducerJobStore(self.db)

    def test_persisted_impossible_state_combinations_fail_closed(self) -> None:
        cases = {
            "accepted-count": lambda job: job.update(submission_count=1),
            "accepted-prompt": lambda job: (
                job["provider"].update(prompt_id="provider-tampered"),
                job.update(submission_count=1),
            ),
            "queued-null": lambda job: job.update(state="queued"),
            "quarantine-without-record": lambda job: job.update(state="quarantined"),
            "published-without-artifact": lambda job: job.update(state="published"),
        }
        for key, mutate in cases.items():
            with self.subTest(case=key):
                self.reset_store()
                job = self.create(key)
                job_id = job["image_producer_job_id"]
                mutate(job)
                connection = sqlite3.connect(self.db)
                try:
                    connection.execute(
                        """
                        UPDATE image_producer_jobs
                        SET provider_prompt_id = ?, job_json = ?, state = ?
                        WHERE image_producer_job_id = ?
                        """,
                        (
                            job["provider"]["prompt_id"],
                            self.contract.canonical_bytes(job).decode("utf-8"),
                            job["state"],
                            job_id,
                        ),
                    )
                    connection.commit()
                finally:
                    connection.close()
                with self.assertRaises(self.store_module.ImageSchemaError):
                    self.store.get_job(job_id)

    def test_quarantine_references_are_durable_owned_unique_and_ordered(self) -> None:
        for case in ("duplicate", "order", "wrong-owner", "missing-row"):
            with self.subTest(case=case):
                self.reset_store()
                if case == "duplicate":
                    job = self.create("quarantine-duplicate")
                    job_id = job["image_producer_job_id"]
                    first = self.store.quarantine(job_id, "first")
                    self.store.quarantine(job_id, "second")
                    job = self.store.get_job(job_id)
                    job["quarantine_record_ids"] = [first["last_quarantine_record_id"]] * 2
                    job["last_quarantine_record_id"] = job["quarantine_record_ids"][-1]
                elif case == "order":
                    job = self.create("quarantine-reordered")
                    job_id = job["image_producer_job_id"]
                    first = self.store.quarantine(job_id, "first")
                    second = self.store.quarantine(job_id, "second")
                    job = self.store.get_job(job_id)
                    job["quarantine_record_ids"] = [
                        second["last_quarantine_record_id"],
                        first["last_quarantine_record_id"],
                    ]
                    job["last_quarantine_record_id"] = job["quarantine_record_ids"][-1]
                elif case == "wrong-owner":
                    owner = self.create("quarantine-owner")
                    owner_id = owner["image_producer_job_id"]
                    record_id = self.store.quarantine(owner_id, "owned")["last_quarantine_record_id"]
                    job = self.create("quarantine-foreign")
                    job_id = job["image_producer_job_id"]
                    job["state"] = "quarantined"
                    job["quarantine_record_ids"] = [record_id]
                    job["last_quarantine_record_id"] = record_id
                    job["quarantine_reason"] = "wrong-owner"
                else:
                    job = self.create("quarantine-missing")
                    job_id = job["image_producer_job_id"]
                    job["state"] = "quarantined"
                    job["quarantine_record_ids"] = ["imgq_" + "f" * 32]
                    job["last_quarantine_record_id"] = job["quarantine_record_ids"][0]
                    job["quarantine_reason"] = "forged"
                self.persist_envelope(job)
                with self.assertRaises(self.store_module.ImageSchemaError):
                    self.store.get_job(job_id)

        self.reset_store()
        orphan_reader = self.create("quarantine-orphan-reader")
        orphan_record_id = "imgq_" + "e" * 32
        connection = sqlite3.connect(self.db)
        try:
            connection.execute(
                """
                INSERT INTO image_producer_quarantine (
                    record_id, image_producer_job_id, ordinal, reason, original_state,
                    result_sha256, evidence_json, payload, recoverable, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    orphan_record_id,
                    "imgjob_" + "0" * 32,
                    0,
                    "orphan",
                    "accepted",
                    None,
                    None,
                    None,
                    1,
                    0.0,
                ),
            )
            connection.commit()
        finally:
            connection.close()
        with self.subTest(case="orphan-row"):
            # Reads validate only the job they return (O(1) per read); the
            # ledger-wide orphan check guards every write and every open.
            with self.assertRaises(self.store_module.ImageSchemaError):
                self.store.transition(orphan_reader["image_producer_job_id"], "failed")
            with self.assertRaises(self.store_module.ImageSchemaError):
                self.store_module.ImageProducerJobStore(self.db)
            self.assertEqual(self.store.get_job(orphan_reader["image_producer_job_id"])["state"], "accepted")

    def test_quarantine_table_requires_non_null_foreign_key_job_owner(self) -> None:
        connection = sqlite3.connect(self.db)
        try:
            connection.execute("PRAGMA foreign_keys=ON")
            columns = {
                row[1]: row for row in connection.execute("PRAGMA table_info(image_producer_quarantine)")
            }
            self.assertEqual(columns["image_producer_job_id"][3], 1)
            foreign_keys = connection.execute("PRAGMA foreign_key_list(image_producer_quarantine)").fetchall()
            self.assertTrue(any(row[2] == "image_producer_jobs" and row[4] == "image_producer_job_id" for row in foreign_keys))
            values = (
                "imgq_" + "a" * 32, None, "orphan", "accepted", None, None, None, 1, 0.0,
            )
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    """
                    INSERT INTO image_producer_quarantine (
                        record_id, image_producer_job_id, reason, original_state,
                        result_sha256, evidence_json, payload, recoverable, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    values,
                )
            connection.rollback()
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(
                    """
                    INSERT INTO image_producer_quarantine (
                        record_id, image_producer_job_id, reason, original_state,
                        result_sha256, evidence_json, payload, recoverable, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    ("imgq_" + "b" * 32, "imgjob_" + "f" * 32, "orphan", "accepted", None, None, None, 1, 0.0),
                )
        finally:
            connection.rollback()
            connection.close()

    def test_lifecycle_evidence_relations_reject_review_counterexamples(self) -> None:
        accepted = self.create("accepted-foreign-evidence")
        accepted["result_evidence"] = self.result_evidence(accepted, provider_prompt_id="foreign-prompt")
        with self.assertRaises(self.store_module.ImageContractError):
            self.contract.validate_job(accepted)
        accepted = self.create("accepted-publication-evidence")
        accepted["publication_path"] = "materials/" + "e" * 64 + ".png"
        with self.assertRaises(self.store_module.ImageContractError):
            self.contract.validate_job(accepted)

        ingested = self.ingested_job("pending-hash-mismatch")
        ingested["pending_bytes_sha256"] = "f" * 64
        with self.assertRaises(self.store_module.ImageContractError):
            self.contract.validate_job(ingested)

        matching = self.ingested_job("matching-ingested")
        self.contract.validate_job(matching)
        for field, value in (
            ("provider_prompt_id", "foreign-prompt"),
            ("provider_id", "foreign-provider"),
            ("target_id", "foreign-target"),
            ("capability_manifest_sha256", "0" * 64),
            ("api_graph_sha256", "0" * 64),
            ("request_snapshot_sha256", "0" * 64),
            ("context_basis", dict(matching["context_basis"], basis_content_sha256="0" * 64)),
        ):
            with self.subTest(evidence_field=field):
                bad = copy.deepcopy(matching)
                bad["result_evidence"][field] = value
                with self.assertRaises(self.store_module.ImageContractError):
                    self.contract.validate_job(bad)

        published = self.published_job("matching-published")
        self.contract.validate_job(published)

    def test_submit_reconciliation_equals_current_intent_and_provider_prompt(self) -> None:
        bound = self.bound_job("reconciliation-bound")
        self.contract.validate_job(bound)
        for field, value in (
            ("attempt", 2),
            ("client_request_id", "foreign-client"),
            ("request_snapshot_sha256", "0" * 64),
            ("provider_prompt_id", "foreign-prompt"),
        ):
            with self.subTest(reconciliation_field=field):
                bad = copy.deepcopy(bound)
                bad["submit_reconciliation"][field] = value
                with self.assertRaises(self.store_module.ImageContractError):
                    self.contract.validate_job(bad)

        unresolved = self.create("reconciliation-unresolved")
        unresolved_id = unresolved["image_producer_job_id"]
        self.store.mark_submitting(unresolved_id)
        self.store.record_submission_attempt(unresolved_id)
        unresolved = self.store.mark_submit_unresolved(unresolved_id)
        self.contract.validate_job(unresolved)
        recovered = self.store.reconcile_submit(unresolved_id, "provider-0002")
        self.contract.validate_job(recovered)

    def test_late_terminal_quarantine_metadata_survives_a_valid_published_job(self) -> None:
        published = self.published_job("published-late-quarantine")
        job_id = published["image_producer_job_id"]
        late = self.store.quarantine(job_id, "late-result")
        self.assertEqual(late["state"], "published")
        self.contract.validate_job(late)
        self.assertEqual(self.store.get_job(job_id), late)

    def test_cancel_boundary_distinguishes_local_null_and_owned_provider_cancel(self) -> None:
        local = self.create("local-cancel")
        local_id = local["image_producer_job_id"]
        local_wire = self.store.cancel_operation(local_id, None)
        self.assertEqual(local_wire["cancel_scope"], "local")
        self.assertIsNone(local_wire["provider_prompt_id"])
        cancelled_local = self.store.cancel(local_id, None)
        self.assertEqual(cancelled_local["state"], "cancelled")

        provider = self.create("provider-cancel")
        provider_id = provider["image_producer_job_id"]
        self.store.mark_submitting(provider_id)
        self.store.bind_provider_prompt(provider_id, "provider-0002")
        provider_wire = self.store.cancel_operation(provider_id, "provider-0002")
        self.assertEqual(provider_wire["cancel_scope"], "provider")
        self.assertEqual(provider_wire["provider_prompt_id"], "provider-0002")
        cancelled_provider = self.store.cancel(provider_id, "provider-0002")
        self.assertEqual(cancelled_provider["state"], "cancelled")
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.cancel_operation(provider_id, None)

    def test_state_transitions_are_monotone_and_quarantine_evidence_is_durable(self) -> None:
        job = self.create()
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        self.store.bind_provider_prompt(job_id, "provider-0003")
        self.store.transition(job_id, "running")
        quarantined = self.store.quarantine(
            job_id,
            "provider-correlation-not-owned",
            payload=b"exact result bytes",
            evidence={"provider_prompt_id": "foreign", "request_snapshot_sha256": job["request_snapshot_sha256"]},
        )
        self.assertEqual(quarantined["state"], "quarantined")
        record_id = quarantined["last_quarantine_record_id"]
        self.assertRegex(record_id, r"^imgq_[0-9a-f]{32}$")
        evidence = self.store.get_quarantine(record_id)
        self.assertEqual(evidence["payload"], b"exact result bytes")
        self.assertEqual(evidence["evidence"]["provider_prompt_id"], "foreign")
        self.store.close()
        reopened = self.store_module.ImageProducerJobStore(self.db)
        try:
            self.assertEqual(reopened.get_quarantine(record_id), evidence)
            self.assertEqual(reopened.get_job(job_id)["state"], "quarantined")
            with self.assertRaises(self.store_module.ImageContractError):
                reopened.transition(job_id, "running")
        finally:
            reopened.close()
            self.store = self.store_module.ImageProducerJobStore(self.db)

    def test_unresolved_submit_reconciliation_is_durable_and_never_blind_retries(self) -> None:
        job = self.create("unresolved-submit")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        unresolved = self.store.mark_submit_unresolved(
            job_id,
            evidence={"attempt": 1, "client_request_id": "unresolved-submit"},
        )
        self.assertEqual(unresolved["state"], "quarantined")
        self.assertEqual(unresolved["quarantine_reason"], "submit-reconciliation-required")
        self.assertEqual(unresolved["submit_reconciliation"]["status"], "unresolved")
        record_id = unresolved["last_quarantine_record_id"]
        self.assertEqual(self.store.get_quarantine(record_id)["evidence"]["attempt"], 1)
        self.store.close()
        reopened = self.store_module.ImageProducerJobStore(self.db)
        try:
            with self.assertRaises(self.store_module.ImageContractError):
                reopened.retry(job_id, "must-not-resubmit")
            recovered = reopened.reconcile_submit(job_id, "provider-0009")
            self.assertEqual(recovered["state"], "queued")
            self.assertEqual(recovered["provider"]["prompt_id"], "provider-0009")
            self.assertEqual(recovered["submit_reconciliation"]["status"], "bound")
        finally:
            reopened.close()
            self.store = self.store_module.ImageProducerJobStore(self.db)

    def test_retry_is_explicit_idempotent_and_keeps_the_same_local_job_identity(self) -> None:
        job = self.create("retryable")
        job_id = job["image_producer_job_id"]
        self.store.transition(job_id, "failed", reason="provider-failed")
        retried = self.store.retry(job_id, "retry-1")
        self.assertEqual(retried["image_producer_job_id"], job_id)
        self.assertEqual(retried["client_request_id"], job["client_request_id"])
        self.assertEqual(retried["state"], "accepted")
        self.assertEqual(retried["attempt"], 2)
        self.assertNotEqual(retried["provider"]["client_request_id"], job["provider"]["client_request_id"])
        replay = self.store.retry(job_id, "retry-1")
        self.assertEqual(replay, retried)
        self.assertEqual(self.store.get_job(job_id)["request_snapshot"], job["request_snapshot"])

    def test_every_persisted_quarantine_field_is_validated_on_read_and_mutation(self) -> None:
        job = self.create("quarantine-row-fields")
        job_id = job["image_producer_job_id"]
        payload = b"exact quarantine payload"
        record = self.store.quarantine(job_id, "valid-reason", payload=payload, evidence={"detail": "kept"})
        record_id = record["last_quarantine_record_id"]
        with self.subTest(field="valid-row"):
            self.assertEqual(self.store.get_quarantine(record_id)["payload"], payload)

        mutations = {
            "record_id": ("record_id", "imgq_" + "b" * 32),
            "owner": ("image_producer_job_id", "imgjob_" + "f" * 32),
            "ordinal": ("ordinal", -1),
            "reason": ("reason", ""),
            "original_state": ("original_state", "not-a-state"),
            "result_sha256": ("result_sha256", "not-a-sha"),
            "missing-payload-hash": ("result_sha256", None),
            "payload-type": ("payload", "not-bytes"),
            "evidence-json": ("evidence_json", "[]"),
            "noncanonical-evidence": ("evidence_json", '{"z":1,"a":2}'),
            "timestamp": ("created_at", "not-a-timestamp"),
            "recoverable": ("recoverable", 0),
        }
        original = {
            "record_id": record_id,
            "image_producer_job_id": job_id,
            "ordinal": 0,
            "reason": "valid-reason",
            "original_state": "accepted",
            "result_sha256": self.contract.sha256(payload),
            "evidence_json": '{"detail":"kept"}',
            "payload": payload,
            "recoverable": 1,
            "created_at": 0.0,
        }
        for name, (column, value) in mutations.items():
            with self.subTest(field=name):
                connection = sqlite3.connect(self.db)
                try:
                    connection.execute("PRAGMA ignore_check_constraints=ON")
                    connection.execute(
                        f"UPDATE image_producer_quarantine SET {column} = ? WHERE record_id = ?",
                        (value, record_id),
                    )
                    connection.commit()
                finally:
                    connection.close()
                with self.assertRaises(self.store_module.ImageSchemaError):
                    self.store.get_job(job_id)
                with self.assertRaises(self.store_module.ImageSchemaError):
                    self.store.transition(job_id, "failed")
                connection = sqlite3.connect(self.db)
                try:
                    connection.execute(
                        """
                        UPDATE image_producer_quarantine
                        SET record_id = ?, image_producer_job_id = ?, ordinal = ?, reason = ?,
                            original_state = ?, result_sha256 = ?, evidence_json = ?, payload = ?,
                            recoverable = ?, created_at = ?
                        WHERE record_id = ? OR record_id = ?
                        """,
                        (
                            original["record_id"], original["image_producer_job_id"], original["ordinal"],
                            original["reason"], original["original_state"], original["result_sha256"],
                            original["evidence_json"], original["payload"], original["recoverable"],
                            original["created_at"], value if column == "record_id" else record_id, record_id,
                        ),
                    )
                    connection.commit()
                finally:
                    connection.close()

    def test_quarantine_history_survives_only_as_proven_retry_history(self) -> None:
        job = self.create("quarantine-history")
        job_id = job["image_producer_job_id"]
        quarantined = self.store.quarantine(job_id, "recoverable")
        record_id = quarantined["last_quarantine_record_id"]
        retried = self.store.retry(job_id, "retry-history")
        self.assertEqual(retried["state"], "accepted")
        self.assertEqual(retried["quarantine_record_ids"], [record_id])
        self.assertNotIn("quarantine_reason", retried)
        self.assertNotIn("last_quarantine_record_id", retried)
        self.assertEqual(self.store.get_job(job_id), retried)

        forged = self.create("quarantine-history-forged")
        forged_id = forged["image_producer_job_id"]
        forged_record = self.store.quarantine(forged_id, "forged")
        forged = self.store.get_job(forged_id)
        forged["state"] = "accepted"
        forged["provider"]["prompt_id"] = None
        forged["submission_count"] = 0
        forged["quarantine_record_ids"] = [forged_record["last_quarantine_record_id"]]
        forged["last_quarantine_record_id"] = forged["quarantine_record_ids"][0]
        forged["quarantine_reason"] = "forged"
        self.persist_envelope(forged)
        with self.assertRaises(self.store_module.ImageSchemaError):
            self.store.get_job(forged_id)

    def test_reconciled_submit_can_explicitly_retry_after_a_later_failure(self) -> None:
        job = self.create("reconciled-retry")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        unresolved = self.store.mark_submit_unresolved(job_id)
        original_record_id = unresolved["last_quarantine_record_id"]
        recovered = self.store.reconcile_submit(job_id, "provider-recovered")
        self.assertEqual(recovered["state"], "queued")
        self.assertEqual(recovered["submit_reconciliation"]["status"], "bound")
        self.assertEqual(recovered["quarantine_record_ids"], [original_record_id])
        self.assertNotIn("quarantine_reason", recovered)
        self.assertNotIn("last_quarantine_record_id", recovered)

        failed = self.store.transition(job_id, "failed", reason="later-provider-failure")
        retried = self.store.retry(job_id, "retry-after-reconcile")
        self.assertEqual(failed["state"], "failed")
        self.assertEqual(retried["state"], "accepted")
        self.assertEqual(retried["attempt"], 2)
        self.assertEqual(retried["quarantine_record_ids"], [original_record_id])
        self.assertEqual(retried["submission_count"], 0)
        self.store.mark_submitting(job_id)
        submitted = self.store.record_submission_attempt(job_id)
        self.assertEqual(submitted["submission_count"], 1)

    def test_record_ingested_commits_the_full_pending_output_and_evidence_envelope(self) -> None:
        job = self.create("record-ingested")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        self.store.bind_provider_prompt(job_id, "provider-record-ingested")
        self.store.transition(job_id, "running")
        self.store.transition(job_id, "ready")
        pending_output = self.output()
        evidence = self.result_evidence(self.store.get_job(job_id))

        ingested = self.store.record_ingested(
            job_id,
            pending_output=pending_output,
            result_evidence=evidence,
        )

        self.assertEqual(ingested["state"], "ingested")
        self.assertEqual(ingested["pending_output"], pending_output)
        self.assertEqual(ingested["pending_bytes_sha256"], pending_output["sha256"])
        self.assertEqual(ingested["result_evidence"], evidence)
        self.assertEqual(self.store.get_job(job_id), ingested)

    def test_record_ingested_exact_replay_is_idempotent_and_conflict_rejects(self) -> None:
        job = self.create("record-ingested-replay")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        self.store.bind_provider_prompt(job_id, "provider-record-ingested-replay")
        self.store.transition(job_id, "running")
        self.store.transition(job_id, "ready")
        pending_output = self.output()
        evidence = self.result_evidence(self.store.get_job(job_id))
        first = self.store.record_ingested(
            job_id,
            pending_output=pending_output,
            result_evidence=evidence,
        )

        replay = self.store.record_ingested(
            job_id,
            pending_output=copy.deepcopy(pending_output),
            result_evidence=copy.deepcopy(evidence),
        )
        self.assertEqual(replay, first)
        conflicting = copy.deepcopy(pending_output)
        conflicting["chunks"] += 1
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_ingested(
                job_id,
                pending_output=conflicting,
                result_evidence=evidence,
            )
        self.assertEqual(self.store.get_job(job_id), first)

    def test_record_published_commits_artifact_and_exact_relative_path(self) -> None:
        job = self.create("record-published")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        self.store.bind_provider_prompt(job_id, "provider-record-published")
        self.store.transition(job_id, "running")
        self.store.transition(job_id, "ready")
        pending_output = self.output()
        evidence = self.result_evidence(self.store.get_job(job_id))
        ingested = self.store.record_ingested(
            job_id,
            pending_output=pending_output,
            result_evidence=evidence,
        )
        artifact = {
            "material_id": "imgmat_" + "4" * 32,
            "artifact_sha256": pending_output["sha256"],
            "byte_size": pending_output["byte_size"],
            "width": pending_output["width"],
            "height": pending_output["height"],
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        }
        path = "materials/" + pending_output["sha256"] + ".png"

        published = self.store.record_published(
            job_id,
            artifact=artifact,
            publication_path=path,
        )

        self.assertEqual(published["state"], "published")
        self.assertEqual(published["artifact"], artifact)
        self.assertEqual(published["publication_path"], path)
        self.assertEqual(self.store.get_job(job_id), published)

    def test_record_published_exact_replay_is_idempotent_and_conflict_rejects(self) -> None:
        job = self.create("record-published-replay")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        self.store.bind_provider_prompt(job_id, "provider-record-published-replay")
        self.store.transition(job_id, "running")
        self.store.transition(job_id, "ready")
        pending_output = self.output()
        evidence = self.result_evidence(self.store.get_job(job_id))
        self.store.record_ingested(
            job_id,
            pending_output=pending_output,
            result_evidence=evidence,
        )
        artifact = {
            "material_id": "imgmat_" + "4" * 32,
            "artifact_sha256": pending_output["sha256"],
            "byte_size": pending_output["byte_size"],
            "width": pending_output["width"],
            "height": pending_output["height"],
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        }
        path = "materials/" + pending_output["sha256"] + ".png"
        first = self.store.record_published(job_id, artifact=artifact, publication_path=path)

        replay = self.store.record_published(
            job_id,
            artifact=copy.deepcopy(artifact),
            publication_path=path,
        )
        self.assertEqual(replay, first)
        conflicting = copy.deepcopy(artifact)
        conflicting["artifact_version"] = 2
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_published(job_id, artifact=conflicting, publication_path=path)
        self.assertEqual(self.store.get_job(job_id), first)

    def test_record_attached_is_published_only_write_once_and_durable(self) -> None:
        published = self.published_job("record-attached")
        job_id = published["image_producer_job_id"]
        target = ["imgctx_" + "1" * 32, "imgwork_" + "2" * 32, "imgrev_" + "3" * 32]
        revision_id = "imgrev_" + self.contract.sha256(self.contract.canonical_bytes({
            "job_id": job_id, "target": target,
        }))[:32]

        attached = self.store.record_attached(job_id, target=target, revision_id=revision_id)
        self.assertEqual(attached["attached_target"], target)
        self.assertEqual(attached["attached_revision_id"], revision_id)

        self.store.close()
        self.store = self.store_module.ImageProducerJobStore(self.db)
        replay = self.store.record_attached(job_id, target=copy.deepcopy(target), revision_id=revision_id)
        self.assertEqual(replay, attached)

        conflicting_target = copy.deepcopy(target)
        conflicting_target[1] = "imgwork_" + "6" * 32
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_attached(job_id, target=conflicting_target, revision_id=revision_id)
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_attached(job_id, target=target, revision_id="imgrev_" + "7" * 32)
        self.assertEqual(self.store.get_job(job_id), attached)

        ingested = self.ingested_job("record-attached-not-published")
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_attached(
                ingested["image_producer_job_id"], target=target, revision_id=revision_id
            )
        self.assertNotIn("attached_target", self.store.get_job(ingested["image_producer_job_id"]))

    def test_record_attached_rejects_foreign_target_and_nondeterministic_revision(self) -> None:
        published = self.published_job("record-attached-authority")
        job_id = published["image_producer_job_id"]
        target = ["imgctx_" + "1" * 32, "imgwork_" + "2" * 32, "imgrev_" + "3" * 32]
        revision_id = "imgrev_" + self.contract.sha256(self.contract.canonical_bytes({
            "job_id": job_id, "target": target,
        }))[:32]
        foreign = ["imgctx_" + "9" * 32, "imgwork_" + "8" * 32, "imgrev_" + "7" * 32]
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_attached(job_id, target=foreign, revision_id=revision_id)
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_attached(job_id, target=target, revision_id="imgrev_" + "6" * 32)
        self.assertNotIn("attached_target", self.store.get_job(job_id))
        self.assertNotIn("attached_revision_id", self.store.get_job(job_id))

    def test_record_attached_invalid_envelope_rolls_back(self) -> None:
        published = self.published_job("record-attached-rollback")
        before = copy.deepcopy(published)
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_attached(
                published["image_producer_job_id"],
                target=["imgctx_" + "1" * 32, "imgwork_" + "2" * 32, None],
                revision_id="not-a-revision",
            )
        self.assertEqual(self.store.get_job(published["image_producer_job_id"]), before)

    def test_record_ingested_invalid_full_envelope_rolls_back_transaction(self) -> None:
        job = self.create("record-ingested-rollback")
        job_id = job["image_producer_job_id"]
        self.store.mark_submitting(job_id)
        self.store.record_submission_attempt(job_id)
        self.store.bind_provider_prompt(job_id, "provider-record-ingested-rollback")
        self.store.transition(job_id, "running")
        ready = self.store.transition(job_id, "ready")
        pending_output = self.output()
        pending_output["width"] = 8
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_ingested(
                job_id,
                pending_output=pending_output,
                result_evidence=self.result_evidence(ready),
            )
        self.assertEqual(self.store.get_job(job_id), ready)

    def test_record_published_invalid_full_envelope_rolls_back_transaction(self) -> None:
        ingested = self.ingested_job("record-published-rollback")
        job_id = ingested["image_producer_job_id"]
        artifact = {
            "material_id": "imgmat_" + "4" * 32,
            "artifact_sha256": ingested["pending_output"]["sha256"],
            "byte_size": ingested["pending_output"]["byte_size"],
            "width": 8,
            "height": ingested["pending_output"]["height"],
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        }
        path = "materials/" + ingested["pending_output"]["sha256"] + ".png"
        with self.assertRaises(self.store_module.ImageContractError):
            self.store.record_published(job_id, artifact=artifact, publication_path=path)
        self.assertEqual(self.store.get_job(job_id), ingested)

    def test_quarantine_after_ingest_removes_active_ingest_fields_but_retains_payload_evidence(self) -> None:
        ingested = self.ingested_job("quarantine-ingested")
        job_id = ingested["image_producer_job_id"]
        payload = b"validated-or-publication-failed-payload"
        quarantined = self.store.quarantine(
            job_id,
            "publication-collision",
            payload=payload,
            evidence=ingested["result_evidence"],
        )

        self.assertEqual(quarantined["state"], "quarantined")
        self.assertNotIn("pending_output", quarantined)
        self.assertNotIn("pending_bytes_sha256", quarantined)
        self.assertNotIn("result_evidence", quarantined)
        record = self.store.get_quarantine(quarantined["last_quarantine_record_id"])
        self.assertEqual(record["payload"], payload)
        self.assertEqual(record["evidence"], ingested["result_evidence"])


if __name__ == "__main__":
    unittest.main()
