"""Standalone U4b candidate checker with an explicit, fail-closed matrix."""
from __future__ import annotations

import copy
import hashlib
import json
import pathlib
import struct
import sys
import zlib
from collections import OrderedDict

from jsonschema import Draft202012Validator

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[3]
SCHEMA_NAMES = [
    "image-capability.schema.json",
    "image-producer-job.schema.json",
    "image-artifact-ref-v2.schema.json",
    "image-state-v2.schema.json",
    "image-producer-operation.schema.json",
]
PROTECTED = {
    "tests/fixtures/image-contract/image-state.schema.json": "1c8f59e7833eb000f83492c3707c3cde6fc0944915448b9fa435c7d6c016b119",
    "tests/fixtures/image-contract/check_fixtures.py": "c00f2b1c1a24d8874b9e4519db84bb9ee05d63a509bf01f0388149f5d80b4b09",
    "tests/fixtures/image-contract/u5_boundary_flow.py": "53f36e824e5505729a69847ddeaacdc843ddfeafc7e95f97360455d751ad7452",
    "tests/fixtures/image-contract/examples/state-v1.json": "9763accfe2fdd880186cf6486ed2952c0c38c88ed8c81f5d35f7b20c64d2a1fc",
}

sys.path.insert(0, str(HERE))
from producer_model import (  # noqa: E402
    CAPABILITY_SHA256,
    GRAPH_SHA256,
    MAX_BYTES,
    MAX_DIMENSION,
    MAX_PIXELS,
    ContractError,
    LEGAL_TRANSITIONS,
    LostAck,
    ProducerModel,
    ProviderStub,
    RestartRequired,
    build_snapshot,
    canonical_bytes,
    generated_artifact,
    material_id_closure,
    sha256,
    validate_artifact_ref,
    validate_image_state,
    validate_job,
    validate_material_closure,
    validate_operation,
    validate_png_byte_size,
    validate_output,
)

TINY_PNG = HERE / "fixtures" / "tiny-16x16.png"
POS = HERE / "fixtures" / "positive"
NEG = HERE / "fixtures" / "negative"
SAVED_CONTENT_SHA256 = "9dcc524356ed779b74af9b5ae2906658017ec41b6e54c802b65120bddfdaa59c"
DRAFT_CONTENT_SHA256 = "e59d933f316b3d34efddde71061e028b882d29f0be44014e41862f38e399fd0b"


class Matrix:
    def __init__(self) -> None:
        self.rows: OrderedDict[str, list[tuple[str, bool, str]]] = OrderedDict()

    def add(self, category: str, name: str, fn) -> None:
        try:
            fn()
            ok, detail = True, "ok"
        except Exception as exc:  # the report must identify a failed named row, never hide it
            ok, detail = False, f"{type(exc).__name__}:{exc}"
        self.rows.setdefault(category, []).append((name, ok, detail))

    @staticmethod
    def expect_error(fn) -> None:
        try:
            fn()
        except Exception:
            return
        raise AssertionError("expected rejection")


def load(path: pathlib.Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def id_value(prefix: str, char: str) -> str:
    return prefix + char * 32


def basis(content: str = SAVED_CONTENT_SHA256) -> dict:
    return {
        "context_id": id_value("imgctx_", "1"),
        "work_id": id_value("imgwork_", "2"),
        "basis_kind": "saved_revision",
        "revision_id": id_value("imgrev_", "3"),
        "draft_generation": None,
        "basis_content_sha256": content,
    }


def matching_v2_state() -> dict:
    """Load the real additive v2 fixture and bind its identifiers to basis()."""
    state = load(POS / "state-v2-imported.json")
    replacements = {
        "imgctx_" + "a" * 32: id_value("imgctx_", "1"),
        "imgwork_" + "b" * 32: id_value("imgwork_", "2"),
        "imgrev_" + "e" * 32: id_value("imgrev_", "3"),
    }

    def replace(value):
        if isinstance(value, dict):
            return {key: replace(item) for key, item in value.items()}
        if isinstance(value, list):
            return [replace(item) for item in value]
        return replacements.get(value, value)

    return replace(state)


def draft_basis() -> dict:
    return {
        "context_id": id_value("imgctx_", "1"),
        "work_id": id_value("imgwork_", "2"),
        "basis_kind": "draft",
        "revision_id": None,
        "draft_generation": 2,
        "basis_content_sha256": DRAFT_CONTENT_SHA256,
    }


def state_bytes(model: ProducerModel) -> bytes:
    return canonical_bytes(model.image_state)


def set_matching_owner(model: ProducerModel, state: dict | None = None) -> None:
    model.set_owner(
        id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"),
        "owner-token", 0, SAVED_CONTENT_SHA256, state=state,
    )


def snapshot(policy: dict | None = None, request_basis: dict | None = None) -> dict:
    return build_snapshot("exact prompt bytes ✓", 7, 16, 16, request_basis or basis(), policy or {
        "mode": "current", "owner_token": "owner-token", "expected_revision": 0,
    })


def descriptor() -> dict:
    return {"filename": "output.png", "subfolder": "", "type": "temp", "mime_type": "image/png", "extension": ".png"}


def png_with_ihdr(width: int, height: int) -> bytes:
    def chunk(kind: bytes, payload: bytes) -> bytes:
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xffffffff)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IEND", b"")


def evidence(model: ProducerModel, job_id: str, data: bytes | None = None, **changes) -> dict:
    job = model._job(job_id)
    payload = TINY_PNG.read_bytes() if data is None else data
    out = {
        "provider_id": "local-comfyui",
        "provider_prompt_id": job["provider"]["prompt_id"],
        "target_id": "krea2-turbo-t2i-create",
        "capability_manifest_sha256": job["capability_manifest_sha256"],
        "api_graph_sha256": job["api_graph_sha256"],
        "request_snapshot_sha256": job["request_snapshot_sha256"],
        "context_basis": copy.deepcopy(job["context_basis"]),
        "result_sha256": sha256(payload),
    }
    out.update(changes)
    return out


def accepted(model: ProducerModel, key: str, policy: dict | None = None, request_basis: dict | None = None) -> tuple[ProducerModel, dict]:
    job, replay = model.accept(key, snapshot(policy, request_basis), client_request_id=key)
    assert not replay
    return model, job


def ready_model(key: str = "ready") -> tuple[ProducerModel, str]:
    model, job = accepted(ProducerModel(), key)
    jid = job["image_producer_job_id"]
    model.submit(jid)
    model.start_running(jid)
    model.mark_ready(jid, provider_prompt_id=model._job(jid)["provider"]["prompt_id"])
    set_matching_owner(model)
    return model, jid


def ingested_model(key: str = "ingested") -> tuple[ProducerModel, str]:
    model, jid = ready_model(key)
    out = model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid))
    assert out["state"] == "ingested"
    return model, jid


def published_model(key: str = "published", policy: dict | None = None, request_basis: dict | None = None) -> tuple[ProducerModel, str]:
    model, accepted_job = accepted(ProducerModel(), key, policy, request_basis)
    jid = accepted_job["image_producer_job_id"]
    model.submit(jid)
    model.start_running(jid)
    model.mark_ready(jid)
    if (request_basis or basis())["basis_kind"] == "draft":
        model.set_owner(
            id_value("imgctx_", "1"), id_value("imgwork_", "2"), None,
            "owner-token", 0, DRAFT_CONTENT_SHA256, basis_kind="draft", draft_generation=2,
        )
    else:
        set_matching_owner(model)
    model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid))
    model.stage_for_publish(jid)
    out = model.publish(jid)
    assert out["state"] == "published"
    return model, jid


def state_job(state: str, key: str) -> tuple[ProducerModel, str]:
    model = ProducerModel()
    job, _ = model.accept(key, snapshot())
    jid = job["image_producer_job_id"]
    if state == "accepted":
        return model, jid
    if state == "cancelled":
        model.cancel(jid, None)
        return model, jid
    if state == "submitting":
        model.transition(jid, "submitting")
        return model, jid
    model.submit(jid)
    if state == "queued":
        return model, jid
    if state == "running":
        model.start_running(jid)
        return model, jid
    if state == "ready":
        model.start_running(jid)
        model.mark_ready(jid)
        return model, jid
    if state == "ingested":
        model.start_running(jid)
        model.mark_ready(jid)
        set_matching_owner(model)
        model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid))
        return model, jid
    if state == "published":
        model.start_running(jid)
        model.mark_ready(jid)
        set_matching_owner(model)
        model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid))
        model.stage_for_publish(jid)
        model.publish(jid)
        return model, jid
    if state == "failed":
        model.fail(jid)
        return model, jid
    if state == "quarantined":
        model.quarantine(jid, "fixture-quarantine")
        return model, jid
    raise AssertionError(state)


def main() -> int:
    m = Matrix()
    schemas = {name: load(HERE / name) for name in SCHEMA_NAMES}

    def fixture_schema(path: pathlib.Path) -> str | None:
        name = path.name
        if name == "state-v1-generated-provenance.json":
            return None
        if "capability" in name:
            return "image-capability.schema.json"
        if name == "job.json":
            return "image-producer-job.schema.json"
        if "artifact" in name:
            return "image-artifact-ref-v2.schema.json"
        if "state-v2" in name:
            return "image-state-v2.schema.json"
        if "operation" in name:
            return "image-producer-operation.schema.json"
        raise AssertionError(f"unmapped fixture: {path}")

    def schema_documents() -> None:
        for schema in schemas.values():
            Draft202012Validator.check_schema(schema)

    def positive_fixtures() -> None:
        for path in sorted(POS.glob("*.json")):
            schema_name = fixture_schema(path)
            assert schema_name is not None
            Draft202012Validator(schemas[schema_name]).validate(load(path))

    def negative_fixtures() -> None:
        v1schema = load(HERE.parent / "image-state.schema.json")
        for path in sorted(NEG.glob("*.json")):
            data = load(path)
            if path.name == "state-v1-generated-provenance.json":
                m.expect_error(lambda data=data: Draft202012Validator(v1schema).validate(data))
            else:
                schema_name = fixture_schema(path)
                assert schema_name is not None
                m.expect_error(lambda data=data, schema_name=schema_name: Draft202012Validator(schemas[schema_name]).validate(data))

    m.add("schema", "all five JSON schemas are structurally valid", schema_documents)
    m.add("schema", "positive fixture family validates against its owning schema", positive_fixtures)
    m.add("schema", "negative fixture family is rejected by its owning schema", negative_fixtures)

    def identity_replay() -> None:
        model = ProducerModel()
        first, replay = model.accept("op-1", snapshot())
        assert not replay
        second, replay = model.accept("op-1", copy.deepcopy(snapshot()))
        assert replay and second["image_producer_job_id"] == first["image_producer_job_id"]
        altered = snapshot()
        altered["artist_input"]["prompt"] += "!"
        m.expect_error(lambda: model.accept("op-1", altered))

    def canonical_identity() -> None:
        raw = canonical_bytes(snapshot())
        assert sha256(raw) == sha256(canonical_bytes(json.loads(raw.decode("utf-8"))))
        m.expect_error(lambda: __import__("producer_model").parse_canonical(raw.replace(b",", b", ")))

    def prompt_bytes() -> None:
        assert snapshot()["artist_input"]["prompt"] == "exact prompt bytes ✓"
        m.expect_error(lambda: build_snapshot("", 1, 16, 16, basis(), {"mode": "current", "owner_token": "x", "expected_revision": 0}))

    m.add("identity", "same operation key and exact snapshot replay one local identity", identity_replay)
    m.add("identity", "canonical request bytes repeat deterministically", canonical_identity)
    m.add("identity", "artist prompt bytes are nonempty and never silently rewritten", prompt_bytes)

    def bool_snapshot_numbers() -> None:
        for key in ("seed", "width", "height"):
            bad = snapshot()
            bad["artist_input"][key] = True
            m.expect_error(lambda bad=bad: __import__("producer_model").validate_snapshot(bad))

    def bool_artifact_version() -> None:
        ref = load(POS / "artifact.json")
        ref["artifact_version"] = True
        m.expect_error(lambda: validate_artifact_ref(ref))
        m.expect_error(lambda: Draft202012Validator(schemas["image-artifact-ref-v2.schema.json"]).validate(ref))

    def bool_descriptor_count() -> None:
        m.expect_error(lambda: validate_output(TINY_PNG.read_bytes(), True, descriptor(), 16, 16))

    m.add("numeric", "Boolean-as-int rejected for seed and dimensions", bool_snapshot_numbers)
    m.add("numeric", "Boolean artifact_version rejected", bool_artifact_version)
    m.add("numeric", "Boolean descriptor count rejected", bool_descriptor_count)

    def f1_identifier_grammar() -> None:
        m.expect_error(lambda: accepted(ProducerModel(), "bad key with spaces"))
        m.expect_error(lambda: accepted(ProducerModel(), "valid-key", policy={
            "mode": "current", "owner_token": "owner token", "expected_revision": 0,
        }))
        m.expect_error(lambda: accepted(ProducerModel(), "valid-key-2", policy={
            "mode": "latest", "owner_token": "owner-token", "expected_revision": 0,
        }))
        model = ProducerModel()
        m.expect_error(lambda: model.accept("explicit-empty", snapshot(), client_request_id=""))
        terminal, terminal_jid = state_job("failed", "retry-grammar")
        m.expect_error(lambda: terminal.retry(terminal_jid, "bad retry key with spaces"))

    def f1_wire_and_job_schema_parity() -> None:
        model = ProducerModel()
        job, _ = model.accept("wire-parity", snapshot(), client_request_id="wire-client")
        jid = job["image_producer_job_id"]
        Draft202012Validator(schemas["image-producer-job.schema.json"]).validate(job)
        submit_wire = model.submit_operation(jid)
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(submit_wire)
        invalid_wire = dict(submit_wire, client_request_id="bad key with spaces")
        m.expect_error(lambda: validate_operation(invalid_wire))
        m.expect_error(lambda: validate_operation(dict(submit_wire, image_producer_job_id="not-a-local-job")))
        corrupted = model._job(jid)
        corrupted["provider"]["client_request_id"] = "bad key with spaces"
        corrupted["submit_intent"]["client_request_id"] = "bad key with spaces"
        model.jobs[jid] = copy.deepcopy(corrupted)
        m.expect_error(lambda: model.submit(jid))
        assert model.provider.submit_calls == []

    m.add("schema", "F-1 model rejects adversarial id, policy, retry values and explicit empty client ID", f1_identifier_grammar)
    m.add("schema", "F-1 real dispatch validates operation envelope and model job/wire objects against schemas", f1_wire_and_job_schema_parity)

    def f2_model_pending_output_contract() -> None:
        model, jid = ingested_model("f2-model-pending")
        bad = model._job(jid)
        bad["pending_output"]["width"] = 24
        m.expect_error(lambda: validate_job(bad))
        bad = model._job(jid)
        bad["pending_output"]["pixel_count"] = 255
        m.expect_error(lambda: validate_job(bad))

    def f3_model_publication_path_contract() -> None:
        model, jid = published_model("f3-model-publication")
        bad = model._job(jid)
        bad["publication_path"] = "materials/" + "f" * 64 + ".png"
        m.expect_error(lambda: validate_job(bad))

    def f4_model_history_contract() -> None:
        model, job = accepted(ProducerModel(), "f4-model-history")
        forged = model._job(job["image_producer_job_id"])
        forged["quarantine_record_ids"] = [id_value("imgq_", "a")]
        m.expect_error(lambda: validate_job(forged))
        forged["last_quarantine_record_id"] = forged["quarantine_record_ids"][0]
        forged["quarantine_reason"] = "forged-history"
        m.expect_error(lambda: validate_job(forged))
        quarantined = model.quarantine(job["image_producer_job_id"], "recoverable")
        retried = model.retry(job["image_producer_job_id"], "f4-retry")
        assert retried["quarantine_record_ids"] == [quarantined["last_quarantine_record_id"]]
        assert "quarantine_reason" not in retried and "last_quarantine_record_id" not in retried
        validate_job(retried)

    def f5_reconciled_submit_can_retry() -> None:
        provider = ProviderStub(idempotent=False, lookup_returns_none=True)
        model = ProducerModel(provider)
        job, _ = model.accept("f5-reconciled-retry", snapshot())
        jid = job["image_producer_job_id"]
        model.set_restart_seam("post-submit/pre-local-ack")
        m.expect_error(lambda: model.submit(jid))
        resumed = model.restart()
        unresolved = resumed.submit(jid)
        assert unresolved["state"] == "quarantined"
        provider.lookup_returns_none = False
        recovered = resumed.reconcile_submit(jid)
        assert recovered["state"] == "queued"
        resumed.fail(jid, "later-provider-failure")
        retried = resumed.retry(jid, "f5-retry-after-reconcile")
        assert retried["state"] == "accepted"
        assert len(provider.submissions) == 1

    def f6a_model_schema_material_id_bound() -> None:
        state = load(POS / "state-v2-imported.json")
        validate_image_state(state)
        ids = ["imgmat_" + f"{index:032x}" for index in range(129)]
        state["state"]["works"][0]["saved_revisions"][0]["material_ids"] = ids
        m.expect_error(lambda: validate_image_state(state))
        m.expect_error(lambda: Draft202012Validator(schemas["image-state-v2.schema.json"]).validate(state))

    def f6b_empty_provider_prompt_model_schema_parity() -> None:
        model, job = accepted(ProducerModel(), "f6b-empty-prompt")
        bad = model._job(job["image_producer_job_id"])
        bad["provider"]["prompt_id"] = ""
        m.expect_error(lambda: validate_job(bad))
        m.expect_error(lambda: Draft202012Validator(schemas["image-producer-job.schema.json"]).validate(bad))

    m.add("output", "F-2 model pending dimensions and pixel product are request-bound", f2_model_pending_output_contract)
    m.add("publication", "F-3 model publication path digest is bound to the artifact", f3_model_publication_path_contract)
    m.add("lifecycle", "F-4 model rejects forged active history and preserves proven retry history", f4_model_history_contract)
    m.add("submission", "F-5 reconciled submit permits a later explicit retry without duplicate submit", f5_reconciled_submit_can_retry)
    m.add("compatibility", "F-6A model and schema reject 129 saved-revision material IDs", f6a_model_schema_material_id_bound)
    m.add("schema", "F-6B model and schema both reject an empty provider prompt", f6b_empty_provider_prompt_model_schema_parity)

    def lost_ack() -> None:
        provider = ProviderStub(lost_once=True)
        model = ProducerModel(provider)
        job, _ = model.accept("op-loss", snapshot())
        jid = job["image_producer_job_id"]
        pending = model.submit(jid)
        assert pending["state"] == "submitting" and pending["submission_count"] == 1 and len(provider.submissions) == 1
        recovered = model.recover_submit_ack(jid)
        assert recovered["state"] == "queued" and len(provider.submissions) == 1

    def restart_after_provider_accept_before_local_ack() -> None:
        provider = ProviderStub(idempotent=False, lookup_returns_none=True)
        model = ProducerModel(provider)
        job, _ = model.accept("op-provider-accepted-crash", snapshot())
        jid = job["image_producer_job_id"]
        model.set_restart_seam("post-submit/pre-local-ack")
        m.expect_error(lambda: model.submit(jid))
        crashed = model._job(jid)
        assert crashed["state"] == "submitting"
        assert crashed["submission_count"] == 0 and crashed["provider"]["prompt_id"] is None
        assert crashed["submit_intent"]["attempt"] == 1
        assert crashed["submit_intent"]["client_request_id"] == crashed["provider"]["client_request_id"]
        assert len(provider.submissions) == 1
        resumed = model.restart()
        unresolved = resumed.submit(jid)
        assert unresolved["state"] == "quarantined"
        assert unresolved["quarantine_reason"] == "submit-reconciliation-required"
        assert unresolved["submit_reconciliation"]["status"] == "unresolved"
        Draft202012Validator(schemas["image-producer-job.schema.json"]).validate(unresolved)
        assert len(provider.submissions) == 1
        assert len(provider.submit_calls) == 1
        assert provider.lookup_calls[-1] == crashed["submit_intent"]["client_request_id"]
        m.expect_error(lambda: resumed.retry(jid, "must-reconcile-first"))
        provider.lookup_returns_none = False
        recovered = resumed.reconcile_submit(jid)
        assert recovered["state"] == "queued"
        assert recovered["submission_count"] == 1
        assert recovered["provider"]["prompt_id"] == "provider-0001"
        assert recovered["submit_reconciliation"]["status"] == "bound"
        Draft202012Validator(schemas["image-producer-job.schema.json"]).validate(recovered)
        assert len(provider.submissions) == 1 and len(provider.submit_calls) == 1

    def provider_cross_job() -> None:
        model = ProducerModel()
        a, _ = model.accept("job-a", snapshot())
        b, _ = model.accept("job-b", snapshot())
        model.submit(a["image_producer_job_id"])
        model.submit(b["image_producer_job_id"])
        prompt_a = model._job(a["image_producer_job_id"])["provider"]["prompt_id"]
        prompt_b = model._job(b["image_producer_job_id"])["provider"]["prompt_id"]
        assert prompt_a != prompt_b
        m.expect_error(lambda: model.provider_status(b["image_producer_job_id"], prompt_a))
        m.expect_error(lambda: model.cancel(b["image_producer_job_id"], prompt_a))
        assert model.provider_status(a["image_producer_job_id"], prompt_a) == "queued"
        assert model.provider_status(b["image_producer_job_id"], prompt_b) == "queued"

    m.add("submission", "persist before submit and recover lost acknowledgement without double submit", lost_ack)
    m.add("submission", "F-2 unresolved non-idempotent provider restart quarantines until authorized reconciliation without resubmit", restart_after_provider_accept_before_local_ack)
    m.add("authority", "provider IDs cannot authorize another local job", provider_cross_job)

    def lifecycle() -> None:
        expected = LEGAL_TRANSITIONS
        assert set(expected) == {"accepted", "submitting", "queued", "running", "ready", "ingested", "published", "failed", "cancelled", "quarantined"}
        for origin, destinations in expected.items():
            for destination in destinations:
                model, jid = state_job(origin, f"legal-{origin}-{destination}")
                model.transition(jid, destination)
                assert model._job(jid)["state"] == destination
            for destination in set(expected) - destinations:
                model, jid = state_job(origin, f"illegal-{origin}-{destination}")
                m.expect_error(lambda model=model, jid=jid, destination=destination: model.transition(jid, destination))

    m.add("lifecycle", "every named legal and illegal transition uses lifecycle API", lifecycle)

    def restart_submitting() -> None:
        model = ProducerModel(); job, _ = model.accept("restart-submitting", snapshot())
        jid = job["image_producer_job_id"]; model.set_restart_seam("submitting")
        m.expect_error(lambda: model.submit(jid)); resumed = model.restart(); resumed.submit(jid)
        assert resumed._job(jid)["state"] == "quarantined" and len(model.provider.submissions) == 0

    def restart_queued() -> None:
        model, accepted_job = accepted(ProducerModel(), "restart-queued")
        jid = accepted_job["image_producer_job_id"]; model.set_restart_seam("queued"); m.expect_error(lambda: model.submit(jid)); resumed = model.restart()
        prompt_id = resumed._job(jid)["provider"]["prompt_id"]
        status_wire = resumed.status_operation(jid, prompt_id)
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(status_wire)
        assert resumed.provider_status(jid, prompt_id) == "queued"

    def restart_ready_ingest() -> None:
        model, accepted_job = accepted(ProducerModel(), "restart-ready-ingest")
        jid = accepted_job["image_producer_job_id"]; model.submit(jid); model.start_running(jid); set_matching_owner(model); model.set_restart_seam("ready/ingest")
        m.expect_error(lambda: model.mark_ready(jid)); resumed = model.restart()
        resumed.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(resumed, jid))
        assert resumed._job(jid)["state"] == "ingested"

    def restart_staged() -> None:
        model, jid = ingested_model("restart-staged"); model.stage_for_publish(jid); model.set_restart_seam("staged-publication")
        m.expect_error(lambda: model.publish(jid)); resumed = model.restart(); resumed.publish(jid)
        assert resumed._job(jid)["state"] == "published"

    def restart_post_write() -> None:
        model, jid = ingested_model("restart-post-write"); model.stage_for_publish(jid); model.set_restart_seam("post-write/pre-readback")
        m.expect_error(lambda: model.publish(jid)); assert model._job(jid)["state"] == "ingested"
        resumed = model.restart(); resumed.publish(jid); assert resumed._job(jid)["state"] == "published"

    def restart_post_readback() -> None:
        model, jid = ingested_model("restart-post-readback"); model.stage_for_publish(jid); model.set_restart_seam("post-readback/pre-record")
        m.expect_error(lambda: model.publish(jid)); resumed = model.restart(); resumed.publish(jid)
        assert resumed._job(jid)["state"] == "published" and len(resumed.materials) == 1

    m.add("restart", "restart seam submitting", restart_submitting)
    m.add("restart", "restart seam queued", restart_queued)
    m.add("restart", "restart seam ready/ingest", restart_ready_ingest)
    m.add("restart", "restart seam staged publication", restart_staged)
    m.add("restart", "restart seam post-write before readback", restart_post_write)
    m.add("restart", "restart seam post-readback before record", restart_post_readback)

    def valid_output() -> None:
        facts = validate_output(TINY_PNG.read_bytes(), 1, descriptor(), 16, 16)
        assert facts["format"] == "png" and facts["width"] == 16 and facts["height"] == 16
        assert struct.unpack(">I", TINY_PNG.read_bytes()[8:12])[0] == 13

    def descriptor_zero() -> None:
        m.expect_error(lambda: validate_output(TINY_PNG.read_bytes(), 0, descriptor(), 16, 16))

    def descriptor_two() -> None:
        m.expect_error(lambda: validate_output(TINY_PNG.read_bytes(), 2, descriptor(), 16, 16))

    def bounded_output_rejections() -> None:
        data = TINY_PNG.read_bytes()
        bad = [data[:-1], b"", b"not-png", data + b"x"]
        for item in bad:
            m.expect_error(lambda item=item: validate_output(item, 1, descriptor(), 16, 16))
        wrong_mime = dict(descriptor(), mime_type="image/jpeg")
        wrong_ext = dict(descriptor(), extension=".jpg")
        m.expect_error(lambda: validate_output(data, 1, wrong_mime, 16, 16))
        m.expect_error(lambda: validate_output(data, 1, wrong_ext, 16, 16))
        m.expect_error(lambda: validate_output(data, 1, descriptor(), 8, 16))
        m.expect_error(lambda: validate_output(data, 1, descriptor(), 16, 16, "0" * 64))

    def max_bytes_rejection() -> None:
        validate_png_byte_size(MAX_BYTES)
        m.expect_error(lambda: validate_png_byte_size(MAX_BYTES + 1))

    def ihdr_dimension_rejection() -> None:
        bounded_header = png_with_ihdr(MAX_DIMENSION + 1, 1)
        assert len(bounded_header) < 128
        m.expect_error(lambda: validate_output(bounded_header, 1, descriptor(), 1, 1))

    def pixel_limit_rejection() -> None:
        bounded_header = png_with_ihdr(MAX_DIMENSION, (MAX_PIXELS // MAX_DIMENSION) + 1)
        assert len(bounded_header) < 128
        m.expect_error(lambda: validate_output(bounded_header, 1, descriptor(), MAX_DIMENSION, 1))

    def attach_invalid_target_quarantines_without_state_mutation() -> None:
        cases = ("context", "work", "revision")
        for case in cases:
            model, jid = published_model(f"attach-invalid-{case}")
            state = matching_v2_state()
            model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, "4" * 64, state=state)
            if case == "context":
                model.image_state["context_id"] = id_value("imgctx_", "9")
            elif case == "work":
                model.image_state["state"]["works"] = []
            else:
                model.image_state["state"]["works"][0]["saved_revisions"] = []
            before = state_bytes(model)
            m.expect_error(lambda model=model, jid=jid: model.attach(jid, "current", 0, "owner-token"))
            assert state_bytes(model) == before
            assert model._job(jid)["state"] == "quarantined"
            assert model.quarantine_records

    def f5_missing_draft_quarantines_without_state_mutation() -> None:
        model, jid = published_model("attach-missing-draft", request_basis=draft_basis())
        model.set_owner(
            id_value("imgctx_", "1"), id_value("imgwork_", "2"), None,
            "owner-token", 0, DRAFT_CONTENT_SHA256, basis_kind="draft", draft_generation=2,
            state=matching_v2_state(),
        )
        model.image_state["state"]["works"][0].pop("draft")
        before = state_bytes(model)
        m.expect_error(lambda: model.attach(jid, "current", 0, "owner-token"))
        assert state_bytes(model) == before
        quarantined = model._job(jid)
        assert quarantined["state"] == "quarantined"
        assert quarantined["quarantine_reason"] == "attach-draft-generation-mismatch"

    m.add("output", "one valid minimal PNG descriptor is accepted", valid_output)
    m.add("output", "descriptor count zero is rejected", descriptor_zero)
    m.add("output", "descriptor count two is rejected", descriptor_two)
    m.add("output", "truncated, signature, MIME, extension, dimension and hash mismatches reject", bounded_output_rejections)
    m.add("output", "MAX_BYTES boundary rejects an oversized declared payload without allocation", max_bytes_rejection)
    m.add("output", "IHDR dimension bound rejects a bounded header without allocation", ihdr_dimension_rejection)
    m.add("output", "decoded pixel limit rejects a bounded header without allocation", pixel_limit_rejection)
    m.add("attach", "invalid context, missing work and missing saved revision quarantine without state replacement", attach_invalid_target_quarantines_without_state_mutation)
    m.add("attach", "F-5 missing draft attach quarantines and preserves image_state byte-identically", f5_missing_draft_quarantines_without_state_mutation)

    def evidence_prompt() -> None:
        model, jid = ready_model("evidence-prompt")
        ingest_wire = model.ingest_operation(jid, evidence(model, jid), 1, descriptor())
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(ingest_wire)
        late = evidence(model, jid, provider_prompt_id="provider-not-owned")
        out = model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), late)
        assert out["state"] == "quarantined" and out["artifact"] is None
        unknown = model.ingest("imgjob_" + "f" * 32, TINY_PNG.read_bytes(), 1, descriptor(), late)
        assert unknown["state"] == "quarantined" and unknown["recoverable"]
        assert model.quarantine_records

    def evidence_fingerprints() -> None:
        fields = [
            ("capability_manifest_sha256", "0" * 64),
            ("api_graph_sha256", "0" * 64),
            ("request_snapshot_sha256", "0" * 64),
            ("context_basis", dict(basis(), basis_content_sha256="9" * 64)),
        ]
        for index, (field, value) in enumerate(fields):
            model, jid = ready_model(f"fingerprint-{index}")
            out = model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid, **{field: value}))
            assert out["state"] == "quarantined" and out["artifact"] is None

    def evidence_result_bytes() -> None:
        model, jid = ready_model("evidence-bytes")
        ev = evidence(model, jid, result_sha256="0" * 64)
        out = model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), ev)
        assert out["state"] == "quarantined" and out["artifact"] is None

    def evidence_late_all_terminals() -> None:
        for state in ("failed", "cancelled", "quarantined", "published"):
            model, jid = state_job(state, f"late-{state}")
            job = model._job(jid)
            ev = evidence(model, jid)
            out = model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), ev)
            assert model.quarantine_records
            if state == "published":
                assert out["state"] == "published"
            else:
                assert out["state"] == "quarantined"
            assert any(item["job_id"] == jid for item in model.quarantine_records.values())

    def changed_owner_context_work_basis() -> None:
        for change in ("context", "work", "basis"):
            model, jid = ready_model(f"owner-change-{change}")
            if change == "context":
                model.set_owner(id_value("imgctx_", "9"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, "4" * 64)
            elif change == "work":
                model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "9"), id_value("imgrev_", "3"), "owner-token", 0, "4" * 64)
            else:
                model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, "9" * 64)
            out = model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid))
            assert out["state"] == "quarantined"

    def f3_absent_owner_quarantines_and_retains_result() -> None:
        model, jid = ready_model("owner-absent")
        model.owner = {
            "context_id": None, "work_id": None, "revision_id": None,
            "token": None, "revision": 0, "basis_sha256": None,
            "basis_kind": None, "draft_generation": None,
        }
        before = state_bytes(model)
        data = TINY_PNG.read_bytes()
        out = model.ingest(jid, data, 1, descriptor(), evidence(model, jid))
        assert out["state"] == "quarantined"
        assert state_bytes(model) == before
        retained = [
            (record_id, record) for record_id, record in model.quarantine_records.items()
            if record["job_id"] == jid and record["reason"] == "stale-basis"
        ]
        assert len(retained) == 1
        assert model.quarantine_payloads[retained[0][0]] == data

    m.add("ingest", "owned prompt correlation rejects unknown or mismatched evidence", evidence_prompt)
    m.add("ingest", "capability, graph, request and basis fingerprints are all validated", evidence_fingerprints)
    m.add("ingest", "result bytes hash is independently validated", evidence_result_bytes)
    m.add("ingest", "late result after failed/cancelled/quarantined/published is recoverably quarantined", evidence_late_all_terminals)
    m.add("ingest", "changed owner context, work or basis makes evidence stale", changed_owner_context_work_basis)
    m.add("ingest", "F-3 absent owner context quarantines ingest and retains result bytes", f3_absent_owner_quarantines_and_retains_result)

    def publication_idempotency() -> None:
        model, jid = ingested_model("publication-idempotent"); model.stage_for_publish(jid)
        first = model.publish(jid); ref = generated_artifact(first); second = model.publish(jid)
        assert second == first and generated_artifact(second) == ref and len(model.materials) == 1 and len(model.objects) == 1

    def publication_collision() -> None:
        model, jid = ingested_model("publication-collision"); model.stage_for_publish(jid)
        digest = model._job(jid)["pending_output"]["sha256"]; model.objects["materials/" + digest + ".png"] = b"foreign"
        out = model.publish(jid)
        assert out["state"] == "quarantined" and out["artifact"] is None and out["quarantine_reason"] == "publication-collision"

    def publication_readback_mismatch() -> None:
        model, jid = ingested_model("publication-readback"); model.stage_for_publish(jid); model.set_publication_fault("readback-mismatch")
        out = model.publish(jid)
        assert out["state"] == "quarantined" and out["artifact"] is None and out["quarantine_reason"] == "publication-readback-mismatch"

    m.add("publication", "no-replace publish performs readback then idempotent replay with one material", publication_idempotency)
    m.add("publication", "foreign destination collision quarantines without replacement or ArtifactRef", publication_collision)
    m.add("publication", "post-write readback mismatch quarantines before ArtifactRef", publication_readback_mismatch)

    def attach_current() -> None:
        model, jid = published_model("attach-current")
        model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, SAVED_CONTENT_SHA256, state=matching_v2_state())
        attach_wire = model.attach_operation(jid, "current", 0, "owner-token")
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(attach_wire)
        out = model.attach(jid, "current", 0, "owner-token")
        assert tuple(out["attached_target"]) == (model.owner["context_id"], model.owner["work_id"], model.owner["revision_id"])
        assert out["revision_count"] == 1 and len(model.revision_files) == 1
        replay = model.attach(jid, "current", 0, "owner-token")
        assert replay["revision_count"] == 1 and len(model.revision_files) == 1
        new_revision = model.image_state["state"]["works"][0]["saved_revisions"][-1]
        expected_materials = sorted({
            id_value("imgmat_", "d"),
            out["artifact"]["material_id"],
        })
        assert new_revision["material_ids"] == expected_materials
        assert new_revision["material_ids"] == material_id_closure(new_revision["content"], new_revision["selected_artifact"])
        validate_material_closure(new_revision)
        invalid = copy.deepcopy(new_revision)
        invalid["material_ids"] = [out["artifact"]["material_id"]]
        m.expect_error(lambda: validate_material_closure(invalid))
        Draft202012Validator(schemas["image-state-v2.schema.json"]).validate(model.image_state)
        assert len(model.image_state["state"]["works"][0]["saved_revisions"]) == 2

    def attach_current_substitution() -> None:
        model, jid = published_model("attach-current-substitution")
        model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, SAVED_CONTENT_SHA256, state=matching_v2_state())
        m.expect_error(lambda: model.attach(jid, "current", 0, "owner-token", id_value("imgctx_", "9"), id_value("imgwork_", "9"), id_value("imgrev_", "9")))

    def attach_specified() -> None:
        policy = {"mode": "specified", "owner_token": "owner-token", "expected_revision": 0, **{
            "context_id": id_value("imgctx_", "1"), "work_id": id_value("imgwork_", "2"), "revision_id": id_value("imgrev_", "3")}}
        model, jid = published_model("attach-specified", policy)
        model.set_owner(policy["context_id"], policy["work_id"], policy["revision_id"], "owner-token", 0, SAVED_CONTENT_SHA256, state=matching_v2_state())
        specified_wire = model.attach_operation(jid, "specified", 0, "owner-token", policy["context_id"], policy["work_id"], policy["revision_id"])
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(specified_wire)
        negative_model, negative_jid = published_model("attach-specified-negative", policy)
        negative_model.set_owner(policy["context_id"], policy["work_id"], policy["revision_id"], "owner-token", 0, SAVED_CONTENT_SHA256, state=matching_v2_state())
        m.expect_error(lambda: negative_model.attach(negative_jid, "specified", 0, "owner-token", id_value("imgctx_", "9"), policy["work_id"], policy["revision_id"]))
        out = model.attach(jid, "specified", 0, "owner-token", policy["context_id"], policy["work_id"], policy["revision_id"])
        assert out["revision_count"] == 1 and len(model.revision_files) == 1

    def attach_policy_and_cas() -> None:
        model, jid = published_model("attach-policy-cas")
        model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, SAVED_CONTENT_SHA256, state=matching_v2_state())
        m.expect_error(lambda: model.attach(jid, "specified", 0, "owner-token", id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3")))
        m.expect_error(lambda: model.attach(jid, "current", 1, "owner-token"))
        m.expect_error(lambda: model.attach(jid, "current", 0, "other-token"))
        stale_model, stale_jid = published_model("attach-stale")
        stale_model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, "9" * 64, state=matching_v2_state())
        m.expect_error(lambda: stale_model.attach(stale_jid, "current", 0, "owner-token"))
        assert stale_model._job(stale_jid)["state"] == "quarantined"

    def attach_valid_draft_basis() -> None:
        model, jid = published_model("attach-draft", request_basis=draft_basis())
        model.set_owner(
            id_value("imgctx_", "1"), id_value("imgwork_", "2"), None,
            "owner-token", 0, DRAFT_CONTENT_SHA256, basis_kind="draft", draft_generation=2,
            state=matching_v2_state(),
        )
        out = model.attach(jid, "current", 0, "owner-token")
        assert tuple(out["attached_target"]) == (id_value("imgctx_", "1"), id_value("imgwork_", "2"), None)
        work = model.image_state["state"]["works"][0]
        assert len(work["saved_revisions"]) == 2
        assert work["saved_revisions"][-1]["parent_revision_id"] is None
        assert len(work["saved_revisions"][-1]["content"]["alternatives"]) == 2

    m.add("attach", "F-4 attached revision material_ids are the sorted unique inherited material closure", attach_current)
    m.add("attach", "current attach rejects caller target substitution", attach_current_substitution)
    m.add("attach", "specified attach requires exact frozen specified target", attach_specified)
    m.add("attach", "frozen mode, owner identity and owner CAS cannot be substituted", attach_policy_and_cas)
    m.add("attach", "deliberate current attach accepts an exact draft basis and saves a new revision", attach_valid_draft_basis)

    def f6_cancel_wire_and_correlation() -> None:
        local_model, local_job = accepted(ProducerModel(), "cancel-local-wire")
        local_jid = local_job["image_producer_job_id"]
        local_wire = local_model.cancel_operation(local_jid, None)
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(local_wire)
        m.expect_error(lambda: validate_operation(dict(local_wire, provider_prompt_id="provider-0001")))
        local_out = local_model.cancel(local_jid, None)
        local_response = local_model.response_wire("cancel", local_jid, local_out["state"])
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(local_response)
        assert local_model.provider.cancelled == []
        Draft202012Validator(schemas["image-producer-job.schema.json"]).validate(local_out)

        provider_model, provider_job = accepted(ProducerModel(), "cancel-provider-wire")
        provider_jid = provider_job["image_producer_job_id"]
        provider_model.submit(provider_jid)
        prompt_id = provider_model._job(provider_jid)["provider"]["prompt_id"]
        provider_wire = provider_model.cancel_operation(provider_jid, prompt_id)
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(provider_wire)
        m.expect_error(lambda: provider_model.cancel(provider_jid, None))
        m.expect_error(lambda: provider_model.cancel(provider_jid, "provider-not-owned"))
        assert provider_model.provider.cancelled == []
        provider_out = provider_model.cancel(provider_jid, prompt_id)
        provider_response = provider_model.response_wire("cancel", provider_jid, provider_out["state"])
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(provider_response)
        assert provider_model.provider.cancelled == [prompt_id]

    m.add("operation", "F-6 local-null cancel is a schema-valid local wire while provider cancel is non-null and correlated", f6_cancel_wire_and_correlation)

    def retry_terminal(terminal: str) -> None:
        model, jid = state_job(terminal, f"retry-{terminal}")
        before = model._job(jid)
        retry_wire = model.retry_operation(jid, "retry-key")
        Draft202012Validator(schemas["image-producer-operation.schema.json"]).validate(retry_wire)
        first = model.retry(jid, "retry-key")
        assert first["image_producer_job_id"] == jid and first["attempt"] == before["attempt"] + 1 and first["state"] == "accepted"
        replay = model.retry(jid, "retry-key")
        assert replay == first and model._job(jid)["attempt"] == 2
        model.submit(jid)
        assert len(model.provider.submissions) == before["submission_count"] + 1

    def retry_semantics() -> None:
        for terminal in ("failed", "cancelled", "quarantined"):
            retry_terminal(terminal)
        model, jid = published_model("retry-published")
        m.expect_error(lambda: model.retry(jid, "not-legal"))

    def retry_dedup() -> None:
        model, jid = state_job("quarantined", "retry-dedup")
        submissions_before_retry = len(model.provider.submissions)
        first = model.retry(jid, "recover")
        retried = model._job(jid)
        assert retried["submit_intent"]["attempt"] == 2
        assert retried["submit_intent"]["client_request_id"] == retried["provider"]["client_request_id"]
        assert retried["submit_intent"]["request_snapshot_sha256"] == retried["request_snapshot_sha256"]
        model.retry(jid, "recover"); model.submit(jid); model.start_running(jid); model.mark_ready(jid); set_matching_owner(model)
        model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid)); model.stage_for_publish(jid); model.publish(jid)
        ref = generated_artifact(model._job(jid)); model.publish(jid)
        model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 0, SAVED_CONTENT_SHA256, state=matching_v2_state())
        model.attach(jid, "current", 0, "owner-token")
        model.attach(jid, "current", 0, "owner-token")
        work = model.image_state["state"]["works"][0]
        generated = [a for a in work["saved_revisions"][-1]["content"]["alternatives"] if a.get("origin") == "generated"]
        retry_client_request_id = model._job(jid)["provider"]["client_request_id"]
        assert len(model.provider.submissions) - submissions_before_retry == 1
        assert model.provider.submissions.count(retry_client_request_id) == 1
        assert len(model.materials) == 1
        assert generated_artifact(model._job(jid)) == ref
        assert len(generated) == 1
        assert len(work["saved_revisions"]) == 2
        assert model._job(jid)["revision_count"] == 1
        assert model._job(jid)["image_producer_job_id"] == first["image_producer_job_id"]

    m.add("retry", "explicit retry is legal after failed, cancelled and quarantined with one attempt per key", retry_semantics)
    m.add("retry", "retry replay deduplicates submit, material and ArtifactRef effects", retry_dedup)

    def compatibility() -> None:
        v1 = load(HERE.parent / "examples" / "state-v1.json")
        v2_imported = load(POS / "state-v2-imported.json")
        v2_generated = load(POS / "state-v2-generated.json")
        assert set(v2_imported) == set(v1)
        assert set(v2_imported["state"]) == set(v1["state"])
        Draft202012Validator(schemas["image-state-v2.schema.json"]).validate(v2_imported)
        Draft202012Validator(schemas["image-state-v2.schema.json"]).validate(v2_generated)
        generated = [a for w in v2_generated["state"]["works"] for r in w["saved_revisions"] for a in r["content"]["alternatives"] if a.get("origin") == "generated"]
        assert len(generated) == 1 and generated[0]["schema"] == "studio.image-artifact-ref/2"
        changed = copy.deepcopy(v2_imported)
        changed["schema"] = "studio.image-state/1"
        alternatives = changed["state"]["works"][0]["draft"]["alternatives"]
        assert alternatives and alternatives[0]["origin"] == "imported"
        baseline = copy.deepcopy(changed)
        alternatives[0]["origin"] = "generated"
        changed_paths = [key for key in baseline["state"]["works"][0]["draft"]["alternatives"][0] if baseline["state"]["works"][0]["draft"]["alternatives"][0][key] != alternatives[0][key]]
        assert changed_paths == ["origin"]
        m.expect_error(lambda: Draft202012Validator(load(HERE.parent / "image-state.schema.json")).validate(changed))

    m.add("compatibility", "v2 is the full v1 envelope with works, drafts, saved revisions and closed alternative union", compatibility)

    def mutate_snapshot() -> None:
        model = ProducerModel(); model.accept("mutation-snapshot", snapshot())
        bad = snapshot(); bad["artist_input"]["prompt"] += "x"
        m.expect_error(lambda: model.accept("mutation-snapshot", bad))

    def mutate_capability() -> None:
        m.expect_error(lambda: build_snapshot("p", 1, 16, 16, basis(), {"mode": "current", "owner_token": "x", "expected_revision": 0}, "0" * 64, GRAPH_SHA256))

    def mutate_graph() -> None:
        m.expect_error(lambda: build_snapshot("p", 1, 16, 16, basis(), {"mode": "current", "owner_token": "x", "expected_revision": 0}, CAPABILITY_SHA256, "0" * 64))

    def mutate_provider() -> None:
        model, jid = ready_model("mutation-provider")
        out = model.ingest(jid, TINY_PNG.read_bytes(), 1, descriptor(), evidence(model, jid, provider_id="foreign-provider"))
        assert out["state"] == "quarantined"

    def mutate_result_bytes() -> None:
        model, jid = ready_model("mutation-result")
        out = model.ingest(jid, TINY_PNG.read_bytes() + b"x", 1, descriptor(), evidence(model, jid, result_sha256=sha256(TINY_PNG.read_bytes() + b"x")))
        assert out["state"] == "quarantined"

    def mutate_publication() -> None:
        model, jid = ingested_model("mutation-publication"); model.stage_for_publish(jid); model.set_publication_fault("readback-mismatch")
        assert model.publish(jid)["state"] == "quarantined"

    def mutate_owner_cas() -> None:
        model, jid = published_model("mutation-owner-cas")
        model.set_owner(id_value("imgctx_", "1"), id_value("imgwork_", "2"), id_value("imgrev_", "3"), "owner-token", 5, "4" * 64)
        m.expect_error(lambda: model.attach(jid, "current", 0, "owner-token"))

    def mutate_observer() -> None:
        model = ProducerModel(); job, _ = model.accept("mutation-observer", snapshot()); jid = job["image_producer_job_id"]; model.submit(jid)
        model.provider.queue.append("unrelated-artist-job"); before = list(model.provider.queue); observed = model.observe_queue()
        assert "unrelated-artist-job" not in observed and model.provider.queue == before

    m.add("mutation", "snapshot authority mutation", mutate_snapshot)
    m.add("mutation", "capability authority mutation", mutate_capability)
    m.add("mutation", "API graph authority mutation", mutate_graph)
    m.add("mutation", "provider identity mutation", mutate_provider)
    m.add("mutation", "result bytes mutation", mutate_result_bytes)
    m.add("mutation", "publication mutation", mutate_publication)
    m.add("mutation", "owner CAS mutation", mutate_owner_cas)
    m.add("mutation", "observer reads do not mutate unrelated queue", mutate_observer)

    def hygiene_and_protection() -> None:
        for path in sorted(HERE.rglob("*")):
            if not path.is_file() or "__pycache__" in path.parts or path.suffix == ".png":
                continue
            text = path.read_text(encoding="utf-8")
            assert not any(line.lstrip().startswith(("<<<<<<<", "=======", ">>>>>>>")) for line in text.splitlines()), path
            assert all(not line.endswith((" ", "\t")) for line in text.splitlines()), path
            assert not path.name.startswith("run-")
        for rel, expected in PROTECTED.items():
            actual = hashlib.sha256((ROOT / rel).read_bytes()).hexdigest()
            assert actual == expected, f"protected drift {rel}"

    m.add("hygiene", "whitespace conflict-marker transient-file and protected entry hashes", hygiene_and_protection)

    expected_rows = {
        ("schema", "all five JSON schemas are structurally valid"),
        ("schema", "positive fixture family validates against its owning schema"),
        ("schema", "negative fixture family is rejected by its owning schema"),
        ("schema", "F-1 model rejects adversarial id, policy, retry values and explicit empty client ID"),
        ("schema", "F-1 real dispatch validates operation envelope and model job/wire objects against schemas"),
        ("output", "F-2 model pending dimensions and pixel product are request-bound"),
        ("publication", "F-3 model publication path digest is bound to the artifact"),
        ("lifecycle", "F-4 model rejects forged active history and preserves proven retry history"),
        ("submission", "F-5 reconciled submit permits a later explicit retry without duplicate submit"),
        ("compatibility", "F-6A model and schema reject 129 saved-revision material IDs"),
        ("schema", "F-6B model and schema both reject an empty provider prompt"),
        ("identity", "same operation key and exact snapshot replay one local identity"),
        ("identity", "canonical request bytes repeat deterministically"),
        ("identity", "artist prompt bytes are nonempty and never silently rewritten"),
        ("numeric", "Boolean-as-int rejected for seed and dimensions"),
        ("numeric", "Boolean artifact_version rejected"),
        ("numeric", "Boolean descriptor count rejected"),
        ("submission", "persist before submit and recover lost acknowledgement without double submit"),
        ("submission", "F-2 unresolved non-idempotent provider restart quarantines until authorized reconciliation without resubmit"),
        ("authority", "provider IDs cannot authorize another local job"),
        ("lifecycle", "every named legal and illegal transition uses lifecycle API"),
        ("restart", "restart seam submitting"), ("restart", "restart seam queued"),
        ("restart", "restart seam ready/ingest"), ("restart", "restart seam staged publication"),
        ("restart", "restart seam post-write before readback"), ("restart", "restart seam post-readback before record"),
        ("output", "one valid minimal PNG descriptor is accepted"), ("output", "descriptor count zero is rejected"),
        ("output", "descriptor count two is rejected"), ("output", "truncated, signature, MIME, extension, dimension and hash mismatches reject"),
        ("output", "MAX_BYTES boundary rejects an oversized declared payload without allocation"),
        ("output", "IHDR dimension bound rejects a bounded header without allocation"),
        ("output", "decoded pixel limit rejects a bounded header without allocation"),
        ("attach", "invalid context, missing work and missing saved revision quarantine without state replacement"),
        ("attach", "F-5 missing draft attach quarantines and preserves image_state byte-identically"),
        ("ingest", "owned prompt correlation rejects unknown or mismatched evidence"),
        ("ingest", "capability, graph, request and basis fingerprints are all validated"),
        ("ingest", "result bytes hash is independently validated"),
        ("ingest", "late result after failed/cancelled/quarantined/published is recoverably quarantined"),
        ("ingest", "changed owner context, work or basis makes evidence stale"),
        ("ingest", "F-3 absent owner context quarantines ingest and retains result bytes"),
        ("publication", "no-replace publish performs readback then idempotent replay with one material"),
        ("publication", "foreign destination collision quarantines without replacement or ArtifactRef"),
        ("publication", "post-write readback mismatch quarantines before ArtifactRef"),
        ("attach", "F-4 attached revision material_ids are the sorted unique inherited material closure"),
        ("attach", "current attach rejects caller target substitution"),
        ("attach", "specified attach requires exact frozen specified target"),
        ("attach", "frozen mode, owner identity and owner CAS cannot be substituted"),
        ("attach", "deliberate current attach accepts an exact draft basis and saves a new revision"),
        ("operation", "F-6 local-null cancel is a schema-valid local wire while provider cancel is non-null and correlated"),
        ("retry", "explicit retry is legal after failed, cancelled and quarantined with one attempt per key"),
        ("retry", "retry replay deduplicates submit, material and ArtifactRef effects"),
        ("compatibility", "v2 is the full v1 envelope with works, drafts, saved revisions and closed alternative union"),
        ("mutation", "snapshot authority mutation"), ("mutation", "capability authority mutation"),
        ("mutation", "API graph authority mutation"), ("mutation", "provider identity mutation"),
        ("mutation", "result bytes mutation"), ("mutation", "publication mutation"),
        ("mutation", "owner CAS mutation"), ("mutation", "observer reads do not mutate unrelated queue"),
        ("hygiene", "whitespace conflict-marker transient-file and protected entry hashes"),
    }
    actual_rows = {(category, name) for category, rows in m.rows.items() for name, _, _ in rows}
    if actual_rows != expected_rows:
        missing = sorted(expected_rows - actual_rows); extra = sorted(actual_rows - expected_rows)
        print(f"ROW_SET_MISMATCH missing={missing} extra={extra}")
        return 1

    failures: list[str] = []
    for category, rows in m.rows.items():
        passed = sum(ok for _, ok, _ in rows)
        print(f"CATEGORY {category}: {passed}/{len(rows)}")
        for name, ok, detail in rows:
            print(f"  {'PASS' if ok else 'FAIL'} {name}")
            if not ok:
                failures.append(f"{category}:{name}:{detail}")
    passed_rows = sum(sum(ok for _, ok, _ in rows) for rows in m.rows.values())
    total_rows = sum(len(rows) for rows in m.rows.values())
    print(f"TOTAL: {passed_rows}/{total_rows}")
    if failures:
        print("FAILURES:")
        print("\n".join(failures))
        return 1
    print("READY_FOR_COLD_REVIEW")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
