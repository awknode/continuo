from __future__ import annotations

import importlib
import importlib.util
import copy
import hashlib
import json
import struct
import sys
import unittest
import zlib
from pathlib import Path
from types import ModuleType

from tests.backend.helpers import repository_root


_PACKAGE_NAME = "u4b_production_contract_test_generation"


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


def _chunk(kind: bytes, payload: bytes) -> bytes:
    return (
        struct.pack(">I", len(payload))
        + kind
        + payload
        + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
    )


def _png(width: int = 16, height: int = 16) -> bytes:
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    raw = b"".join(b"\x00" + bytes((32, 96, 160)) * width for _ in range(height))
    return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(raw)) + _chunk(b"IEND", b"")


class ImageContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_package()
        cls.contract = importlib.import_module(f"{_PACKAGE_NAME}.image_contract")

    def basis(self) -> dict[str, object]:
        return {
            "context_id": "imgctx_" + "1" * 32,
            "work_id": "imgwork_" + "2" * 32,
            "basis_kind": "saved_revision",
            "revision_id": "imgrev_" + "3" * 32,
            "draft_generation": None,
            "basis_content_sha256": "9" * 64,
        }

    def snapshot(self) -> dict[str, object]:
        return self.contract.build_snapshot(
            "exact prompt bytes ✓",
            7,
            16,
            16,
            self.basis(),
            {"mode": "current", "owner_token": "owner-token", "expected_revision": 0},
        )

    @staticmethod
    def descriptor() -> dict[str, str]:
        return {
            "filename": "output.png",
            "subfolder": "",
            "type": "temp",
            "mime_type": "image/png",
            "extension": ".png",
        }

    def test_snapshot_is_canonical_strict_and_preserves_prompt_bytes(self) -> None:
        raw = self.contract.canonical_bytes(self.snapshot())
        self.assertEqual(self.contract.parse_canonical(raw), self.snapshot())
        self.assertEqual(self.snapshot()["artist_input"]["prompt"], "exact prompt bytes ✓")
        with self.assertRaises(self.contract.ContractError):
            self.contract.parse_canonical(raw.replace(b",", b", ", 1))
        with self.assertRaises(self.contract.ContractError):
            self.contract.build_snapshot("", 7, 16, 16, self.basis(), {"mode": "current", "owner_token": "owner-token", "expected_revision": 0})

    def test_pre_render_spec_snapshot_still_validates(self) -> None:
        # Jobs persisted before render_spec existed carry integer cfg 1 and no
        # render_spec; the job store re-validates every row on each accept, so
        # a byte drift here blocks every new submit on an existing install.
        legacy = self.snapshot()
        legacy["effective_input"] = {
            "batch": 1, "cfg": 1, "denoise": 1, "encoder": "qwen3vl_4b_fp8_scaled.safetensors",
            "model": "krea2_turbo_int8_convrot.safetensors", "sampler": "euler",
            "scheduler": "simple", "steps": 8, "vae": "qwen_image_vae.safetensors",
        }
        self.contract.validate_snapshot(legacy)

    def test_boolean_as_integer_is_rejected_at_every_numeric_image_boundary(self) -> None:
        for field in ("seed", "width", "height"):
            bad = self.snapshot()
            bad["artist_input"][field] = True  # type: ignore[index]
            with self.assertRaises(self.contract.ContractError):
                self.contract.validate_snapshot(bad)
        for field in ("cfg", "denoise", "batch"):
            bad = self.snapshot()
            bad["effective_input"][field] = True  # type: ignore[index]
            with self.subTest(effective_field=field):
                with self.assertRaises(self.contract.ContractError):
                    self.contract.validate_snapshot(bad)
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_artifact_ref({
                "schema": "studio.image-artifact-ref/2",
                "material_id": "imgmat_" + "5" * 32,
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
                "artifact_version": True,
            })
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_output(_png(), True, self.descriptor(), 16, 16)

    def test_operation_validation_is_closed_and_represents_local_null_cancel(self) -> None:
        job_id = "imgjob_" + "a" * 32
        submit = self.contract.validate_operation({
            "kind": "submit",
            "image_producer_job_id": job_id,
            "client_request_id": "client-1",
            "request_snapshot_sha256": "b" * 64,
        })
        self.assertEqual(submit["kind"], "submit")
        local_cancel = self.contract.validate_operation({
            "kind": "cancel",
            "image_producer_job_id": job_id,
            "cancel_scope": "local",
            "provider_prompt_id": None,
        })
        self.assertIsNone(local_cancel["provider_prompt_id"])
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_operation(dict(submit, unknown=True))
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_operation({
                "kind": "cancel",
                "image_producer_job_id": job_id,
                "cancel_scope": "provider",
                "provider_prompt_id": None,
            })

    def test_png_contract_requires_one_descriptor_exact_dimensions_and_decoded_pixels(self) -> None:
        payload = _png()
        facts = self.contract.validate_output(payload, 1, self.descriptor(), 16, 16)
        self.assertEqual(facts["sha256"], self.contract.sha256(payload))
        self.assertEqual(facts["pixel_count"], 256)
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_output(payload[:-1], 1, self.descriptor(), 16, 16)
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_output(payload, 2, self.descriptor(), 16, 16)
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_output(payload, 1, dict(self.descriptor(), mime_type="image/jpeg"), 16, 16)
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_output(payload, 1, self.descriptor(), 8, 16)

    def test_output_and_ingest_share_the_same_fail_closed_descriptor_classifier(self) -> None:
        payload = _png()
        job_id = "imgjob_" + "a" * 32
        ingest_base = {
            "kind": "ingest",
            "image_producer_job_id": job_id,
            "provider_id": self.contract.PROVIDER_ID,
            "provider_prompt_id": "provider-0001",
            "target_id": self.contract.TARGET_ID,
            "capability_manifest_sha256": self.contract.CAPABILITY_SHA256,
            "api_graph_sha256": self.contract.GRAPH_SHA256,
            "request_snapshot_sha256": "b" * 64,
            "context_basis": self.basis(),
            "result_sha256": self.contract.sha256(payload),
            "descriptors": [self.descriptor()],
        }
        bad_descriptors = {
            "slash": dict(self.descriptor(), filename="../secret.png"),
            "backslash": dict(self.descriptor(), filename=".." + chr(92) + "secret.png"),
            "nul": dict(self.descriptor(), filename="output" + chr(0) + ".png"),
            "control": dict(self.descriptor(), filename="output" + chr(1) + ".png"),
            "dot": dict(self.descriptor(), filename="."),
            "dotdot": dict(self.descriptor(), filename=".."),
            "subfolder": dict(self.descriptor(), subfolder="nested"),
            "wrong-mime": dict(self.descriptor(), mime_type="image/jpeg"),
            "wrong-extension": dict(self.descriptor(), extension=".jpg"),
            "wrong-type": dict(self.descriptor(), type="output"),
            "drive-relative": dict(self.descriptor(), filename="C:.png"),
            "alternate-stream": dict(self.descriptor(), filename="output.png:stream.png"),
            "reserved-device": dict(self.descriptor(), filename="CON.png"),
            "invalid-character": dict(self.descriptor(), filename="out?.png"),
            "missing-png-suffix": dict(self.descriptor(), filename="output.bin"),
            "trailing-dot": dict(self.descriptor(), filename="output.png."),
            "trailing-space": dict(self.descriptor(), filename="output.png "),
        }
        for name, descriptor in bad_descriptors.items():
            with self.subTest(boundary=name):
                with self.assertRaises(self.contract.ContractError):
                    self.contract.validate_output(payload, 1, descriptor, 16, 16)
                with self.assertRaises(self.contract.ContractError):
                    self.contract.validate_operation(dict(ingest_base, descriptors=[descriptor]))

    def test_capability_artifact_and_job_validators_match_the_closed_producer_shapes(self) -> None:
        capability = self.contract.build_capability()
        self.assertEqual(capability["schema"], "studio.image-capability/1")
        self.assertEqual(capability["accepted_controls"], ["prompt", "seed", "width", "height"])
        self.contract.validate_capability(capability)
        artifact = {
            "schema": "studio.image-artifact-ref/2",
            "material_id": "imgmat_" + "5" * 32,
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
        self.assertEqual(self.contract.validate_artifact_ref(artifact), artifact)
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_capability(dict(capability, unexpected=True))

    def test_v2_state_validator_accepts_imported_or_generated_and_rejects_mixed_provenance(self) -> None:
        fixture_dir = repository_root() / "tests" / "fixtures" / "image-contract" / "u4b" / "fixtures"
        imported = json.loads((fixture_dir / "positive" / "state-v2-imported.json").read_text(encoding="utf-8"))
        generated = json.loads((fixture_dir / "positive" / "state-v2-generated.json").read_text(encoding="utf-8"))
        self.contract.validate_image_state(imported)
        self.contract.validate_image_state(generated)
        mixed = json.loads((fixture_dir / "negative" / "state-v2-mixed.json").read_text(encoding="utf-8"))
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_image_state(mixed)

    def _base_job(self) -> dict[str, object]:
        snapshot = self.snapshot()
        identity = {
            "idempotency_key": "image-contract-test",
            "request_snapshot": snapshot,
            "capability_manifest_sha256": snapshot["capability_manifest_sha256"],
            "api_graph_sha256": snapshot["api_graph_sha256"],
            "context_basis": snapshot["context_basis"],
            "attach_policy": snapshot["attach_policy"],
        }
        snapshot_hash = self.contract.sha256(self.contract.canonical_bytes(snapshot))
        client_request_id = "image-contract-test"
        job = {
            "schema": self.contract.IMAGE_PRODUCER_JOB_SCHEMA,
            "image_producer_job_id": "imgjob_" + hashlib.sha256(self.contract.canonical_bytes(identity)).hexdigest()[:32],
            "idempotency_key": "image-contract-test",
            "client_request_id": client_request_id,
            "request_snapshot": snapshot,
            "request_snapshot_sha256": snapshot_hash,
            "capability_manifest_sha256": snapshot["capability_manifest_sha256"],
            "api_graph_sha256": snapshot["api_graph_sha256"],
            "context_basis": copy.deepcopy(snapshot["context_basis"]),
            "attach_policy": copy.deepcopy(snapshot["attach_policy"]),
            "provider": {
                "provider_id": self.contract.PROVIDER_ID,
                "target_id": self.contract.TARGET_ID,
                "client_request_id": client_request_id,
                "prompt_id": None,
            },
            "submit_intent": {
                "attempt": 1,
                "client_request_id": client_request_id,
                "request_snapshot_sha256": snapshot_hash,
            },
            "state": "accepted",
            "attempt": 1,
            "submission_count": 0,
            "artifact": None,
            "revision_count": 0,
            "retry_keys": [],
            "quarantine_record_ids": [],
        }
        return job

    def _ingested_job(self) -> dict[str, object]:
        job = self._base_job()
        output = {
            "format": "png",
            "mime_type": "image/png",
            "byte_size": 79,
            "width": 16,
            "height": 16,
            "pixel_count": 256,
            "sha256": "e" * 64,
            "chunks": 3,
        }
        job["provider"]["prompt_id"] = "provider-0001"
        job["submission_count"] = 1
        job["state"] = "ingested"
        job["pending_output"] = output
        job["pending_bytes_sha256"] = output["sha256"]
        job["result_evidence"] = {
            "provider_id": self.contract.PROVIDER_ID,
            "provider_prompt_id": "provider-0001",
            "target_id": self.contract.TARGET_ID,
            "capability_manifest_sha256": job["capability_manifest_sha256"],
            "api_graph_sha256": job["api_graph_sha256"],
            "request_snapshot_sha256": job["request_snapshot_sha256"],
            "context_basis": copy.deepcopy(job["context_basis"]),
            "result_sha256": "e" * 64,
        }
        return job

    def test_pending_output_dimensions_and_pixel_product_are_request_bound(self) -> None:
        valid = self._ingested_job()
        self.contract.validate_job(valid)
        wrong_dimensions = copy.deepcopy(valid)
        wrong_dimensions["pending_output"]["width"] = 24
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_job(wrong_dimensions)
        wrong_product = copy.deepcopy(valid)
        wrong_product["pending_output"]["pixel_count"] = 255
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_job(wrong_product)

    def _published_job(self) -> dict[str, object]:
        job = self._ingested_job()
        digest = job["pending_output"]["sha256"]
        job["state"] = "published"
        job["artifact"] = {
            "material_id": "imgmat_" + hashlib.sha256(digest.encode("ascii")).hexdigest()[:32],
            "artifact_sha256": digest,
            "byte_size": job["pending_output"]["byte_size"],
            "width": job["pending_output"]["width"],
            "height": job["pending_output"]["height"],
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        }
        job["publication_path"] = f"materials/{digest}.png"
        return job

    def test_attached_projection_is_a_closed_deterministic_pair(self) -> None:
        published = self._published_job()
        target = [
            published["context_basis"]["context_id"],
            published["context_basis"]["work_id"],
            published["context_basis"]["revision_id"],
        ]
        revision_id = "imgrev_" + self.contract.sha256(self.contract.canonical_bytes({
            "job_id": published["image_producer_job_id"], "target": target,
        }))[:32]
        for lone_field, value in (
            ("attached_target", target),
            ("attached_revision_id", revision_id),
        ):
            with self.subTest(lone_field=lone_field):
                partial = copy.deepcopy(published)
                partial[lone_field] = value
                with self.assertRaises(self.contract.ContractError):
                    self.contract.validate_job(partial)
        complete = copy.deepcopy(published)
        complete["attached_target"] = target
        complete["attached_revision_id"] = revision_id
        self.assertEqual(self.contract.validate_job(complete), complete)

    def test_build_generated_artifact_ref_uses_only_published_job_facts(self) -> None:
        published = self._published_job()
        expected = {
            "schema": self.contract.IMAGE_ARTIFACT_SCHEMA,
            "material_id": published["artifact"]["material_id"],
            "origin": "generated",
            "producer_job_id": published["image_producer_job_id"],
            "producer_job_schema": self.contract.IMAGE_PRODUCER_JOB_SCHEMA,
            "request_snapshot_sha256": published["request_snapshot_sha256"],
            "artifact_sha256": published["artifact"]["artifact_sha256"],
            "format": "png",
            "mime_type": "image/png",
            "byte_size": published["artifact"]["byte_size"],
            "width": published["artifact"]["width"],
            "height": published["artifact"]["height"],
            "artifact_version": 1,
        }
        self.assertEqual(self.contract.build_generated_artifact_ref(published), expected)
        self.assertEqual(self.contract.validate_artifact_ref(expected), expected)
        for name, mutate in {
            "not-published": lambda job: job.update(state="ingested", publication_path=None),
            "path": lambda job: job.update(publication_path="materials/" + "f" * 64 + ".png"),
            "artifact-hash": lambda job: job["artifact"].update(artifact_sha256="f" * 64),
            "result-hash": lambda job: job["result_evidence"].update(result_sha256="f" * 64),
            "material-id": lambda job: job["artifact"].update(material_id="imgmat_" + "f" * 32),
            "artifact-version": lambda job: job["artifact"].update(artifact_version=2),
        }.items():
            with self.subTest(name=name):
                bad = copy.deepcopy(published)
                mutate(bad)
                with self.assertRaises(self.contract.ContractError):
                    self.contract.build_generated_artifact_ref(bad)

    def test_publication_path_digest_is_bound_to_published_artifact(self) -> None:
        valid = self._ingested_job()
        valid["state"] = "published"
        valid["artifact"] = {
            "material_id": "imgmat_" + "4" * 32,
            "artifact_sha256": "e" * 64,
            "byte_size": 79,
            "width": 16,
            "height": 16,
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        }
        valid["publication_path"] = "materials/" + "e" * 64 + ".png"
        self.contract.validate_job(valid)
        invalid = copy.deepcopy(valid)
        invalid["publication_path"] = "materials/" + "f" * 64 + ".png"
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_job(invalid)

    def test_active_quarantine_history_requires_retry_proof_and_no_active_markers(self) -> None:
        accepted = self._base_job()
        record_id = "imgq_" + "a" * 32
        accepted["quarantine_record_ids"] = [record_id]
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_job(accepted)
        accepted["last_quarantine_record_id"] = record_id
        accepted["quarantine_reason"] = "forged-history"
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_job(accepted)

        retried = copy.deepcopy(accepted)
        retried["attempt"] = 2
        retried["retry_keys"] = ["retry-1"]
        retried["provider"]["client_request_id"] = "fixture-key:retry-2-deadbeef"
        retried["submit_intent"] = {
            "attempt": 2,
            "client_request_id": "fixture-key:retry-2-deadbeef",
            "request_snapshot_sha256": retried["request_snapshot_sha256"],
        }
        retried["submission_count"] = 0
        retried.pop("last_quarantine_record_id")
        retried.pop("quarantine_reason")
        self.contract.validate_job(retried)

    def test_saved_revision_material_ids_have_schema_cardinality_bound(self) -> None:
        fixture_dir = repository_root() / "tests" / "fixtures" / "image-contract" / "u4b" / "fixtures"
        state = json.loads((fixture_dir / "positive" / "state-v2-imported.json").read_text(encoding="utf-8"))
        ids = ["imgmat_" + f"{index:032x}" for index in range(129)]
        state["state"]["works"][0]["saved_revisions"][0]["material_ids"] = ids
        with self.assertRaises(self.contract.ContractError):
            self.contract.validate_image_state(state)


if __name__ == "__main__":
    unittest.main()
