"""Bounded, deterministic U4b producer contract model; intentionally no product imports."""
from __future__ import annotations

import copy
import hashlib
import json
import re
import struct
import zlib
from dataclasses import dataclass
from typing import Any

MAX_BYTES = 33_554_432
MAX_DIMENSION = 16_384
MAX_PIXELS = 67_108_864
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
GRAPH_SHA256 = "67cafc4d0cf88cf29d3b992d20455e63788307e32d846b581944a4e87892a02a"
CAPABILITY_SHA256 = "a8f8915e222f847f87734c72b36b9697b450e96ec5200b8321cffb211670e423"
PROVIDER_ID = "local-comfyui"
TARGET_ID = "krea2-turbo-t2i-create"
UPDATED_AT = "2026-09-10T12:00:00Z"
RESTART_SEAMS = (
    "submitting",
    "post-submit/pre-local-ack",
    "queued",
    "ready/ingest",
    "staged-publication",
    "post-write/pre-readback",
    "post-readback/pre-record",
)


class ContractError(ValueError):
    pass


class LostAck(ConnectionError):
    pass


class RestartRequired(RuntimeError):
    pass


def canonical_bytes(value: Any) -> bytes:
    """The only identity serializer: exact UTF-8, sorted keys, no whitespace."""
    try:
        text = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise ContractError("non-canonical-json") from exc
    return text.encode("utf-8")


def parse_canonical(raw: bytes) -> Any:
    if not isinstance(raw, bytes):
        raise ContractError("request-bytes-required")
    try:
        value = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ContractError("invalid-json") from exc
    if canonical_bytes(value) != raw:
        raise ContractError("non-canonical-json")
    return value


def sha256(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def _strict_int(value: Any, name: str, low: int, high: int, multiple: int | None = None) -> int:
    if type(value) is not int or value < low or value > high or (multiple is not None and value % multiple):
        raise ContractError(f"{name}-invalid")
    return value


def _strict_str(value: Any, name: str, low: int = 0, high: int = 16384) -> str:
    if type(value) is not str or not low <= len(value) <= high:
        raise ContractError(f"{name}-invalid")
    return value


_TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")


def _strict_token(value: Any, name: str) -> str:
    if type(value) is not str or _TOKEN_PATTERN.fullmatch(value) is None:
        raise ContractError(f"{name}-invalid")
    return value


def _id(prefix: str, seed: bytes) -> str:
    return prefix + hashlib.sha256(seed).hexdigest()[:32]


def _hex64(value: Any, name: str) -> str:
    if type(value) is not str or len(value) != 64 or any(c not in "0123456789abcdef" for c in value):
        raise ContractError(f"{name}-invalid")
    return value


def _id_value(value: Any, prefix: str, name: str) -> str:
    _strict_str(value, name, len(prefix) + 32, len(prefix) + 32)
    if not value.startswith(prefix) or not re.fullmatch(r"[0-9a-f]{32}", value[len(prefix):]):
        raise ContractError(f"{name}-invalid")
    return value


def validate_png_byte_size(byte_size: Any) -> None:
    if type(byte_size) is not int or byte_size < 1 or byte_size > MAX_BYTES:
        raise ContractError("png-size-exceeded")


def validate_basis(basis: dict[str, Any]) -> dict[str, Any]:
    required = {"context_id", "work_id", "basis_kind", "revision_id", "draft_generation", "basis_content_sha256"}
    if type(basis) is not dict or set(basis) != required:
        raise ContractError("basis-shape")
    _id_value(basis["context_id"], "imgctx_", "context-id")
    _id_value(basis["work_id"], "imgwork_", "work-id")
    _hex64(basis["basis_content_sha256"], "basis-content-sha256")
    if basis["basis_kind"] == "saved_revision":
        _id_value(basis["revision_id"], "imgrev_", "revision-id")
        if basis["draft_generation"] is not None:
            raise ContractError("basis-alternative")
    elif basis["basis_kind"] == "draft":
        if basis["revision_id"] is not None:
            raise ContractError("basis-alternative")
        _strict_int(basis["draft_generation"], "draft-generation", 0, 9007199254740991)
    else:
        raise ContractError("basis-kind")
    return copy.deepcopy(basis)


def validate_policy(policy: dict[str, Any]) -> dict[str, Any]:
    if type(policy) is not dict or policy.get("mode") not in ("current", "specified"):
        raise ContractError("attach-policy-shape")
    expected = {"mode", "owner_token", "expected_revision"}
    if policy["mode"] == "specified":
        expected |= {"context_id", "work_id", "revision_id"}
    if set(policy) != expected:
        raise ContractError("attach-policy-shape")
    _strict_token(policy["owner_token"], "owner-token")
    _strict_int(policy["expected_revision"], "expected-revision", 0, 9007199254740991)
    if policy["mode"] == "specified":
        _id_value(policy["context_id"], "imgctx_", "context-id")
        _id_value(policy["work_id"], "imgwork_", "work-id")
        _id_value(policy["revision_id"], "imgrev_", "revision-id")
    return copy.deepcopy(policy)


def build_snapshot(
    prompt: str,
    seed: int,
    width: int,
    height: int,
    basis: dict[str, Any],
    attach_policy: dict[str, Any],
    capability_hash: str = CAPABILITY_SHA256,
    graph_hash: str = GRAPH_SHA256,
) -> dict[str, Any]:
    _strict_str(prompt, "prompt", 1, 16384)
    _strict_int(seed, "seed", 0, 18446744073709551615)
    _strict_int(width, "width", 16, MAX_DIMENSION, 8)
    _strict_int(height, "height", 16, MAX_DIMENSION, 8)
    validate_basis(basis)
    validate_policy(attach_policy)
    _hex64(capability_hash, "capability-hash")
    _hex64(graph_hash, "graph-hash")
    if capability_hash != CAPABILITY_SHA256 or graph_hash != GRAPH_SHA256:
        raise ContractError("unrecognized-capability-or-graph")
    return {
        "operation": "create",
        "target_id": TARGET_ID,
        "artist_input": {"prompt": prompt, "seed": seed, "width": width, "height": height},
        "effective_input": {
            "model": "krea2_turbo_int8_convrot.safetensors",
            "encoder": "qwen3vl_4b_fp8_scaled.safetensors",
            "vae": "qwen_image_vae.safetensors",
            "steps": 8,
            "cfg": 1,
            "sampler": "euler",
            "scheduler": "simple",
            "denoise": 1,
            "batch": 1,
        },
        "context_basis": copy.deepcopy(basis),
        "attach_policy": copy.deepcopy(attach_policy),
        "capability_manifest_sha256": capability_hash,
        "api_graph_sha256": graph_hash,
    }


def validate_snapshot(snapshot: dict[str, Any]) -> bytes:
    if type(snapshot) is not dict:
        raise ContractError("snapshot-shape")
    required = {
        "operation", "target_id", "artist_input", "effective_input", "context_basis",
        "attach_policy", "capability_manifest_sha256", "api_graph_sha256",
    }
    if set(snapshot) != required or snapshot["operation"] != "create" or snapshot["target_id"] != TARGET_ID:
        raise ContractError("snapshot-unknown-shape")
    artist = snapshot["artist_input"]
    if type(artist) is not dict or set(artist) != {"prompt", "seed", "width", "height"}:
        raise ContractError("artist-input-shape")
    expected = build_snapshot(
        artist["prompt"], artist["seed"], artist["width"], artist["height"],
        snapshot["context_basis"], snapshot["attach_policy"],
        snapshot["capability_manifest_sha256"], snapshot["api_graph_sha256"],
    )
    if snapshot != expected:
        raise ContractError("effective-input-or-shape-mismatch")
    return canonical_bytes(snapshot)


def _png_facts(data: bytes) -> dict[str, Any]:
    if type(data) is not bytes or not data:
        raise ContractError("png-empty")
    validate_png_byte_size(len(data))
    if not data.startswith(PNG_SIGNATURE):
        raise ContractError("png-signature")
    pos = len(PNG_SIGNATURE)
    ihdr = None
    idat = bytearray()
    seen_iend = False
    chunks = 0
    while pos < len(data):
        if pos + 12 > len(data):
            raise ContractError("png-truncated")
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        end = pos + 12 + length
        if end > len(data):
            raise ContractError("png-truncated")
        payload = data[pos + 8:pos + 8 + length]
        crc = struct.unpack(">I", data[pos + 8 + length:end])[0]
        if zlib.crc32(typ + payload) & 0xffffffff != crc:
            raise ContractError("png-crc")
        chunks += 1
        if typ == b"IHDR":
            if ihdr is not None or length != 13:
                raise ContractError("png-ihdr")
            width, height, depth, color, compression, filt, interlace = struct.unpack(">IIBBBBB", payload)
            if depth != 8 or color not in (2, 6) or compression != 0 or filt != 0 or interlace != 0:
                raise ContractError("png-format")
            if not 1 <= width <= MAX_DIMENSION or not 1 <= height <= MAX_DIMENSION:
                raise ContractError("png-dimensions")
            if width * height > MAX_PIXELS:
                raise ContractError("png-pixels")
            ihdr = (width, height, color)
        elif typ == b"IDAT":
            if ihdr is None:
                raise ContractError("png-order")
            idat.extend(payload)
        elif typ == b"IEND":
            if length != 0 or seen_iend:
                raise ContractError("png-iend")
            seen_iend = True
            if end != len(data):
                raise ContractError("png-trailing")
        pos = end
    if ihdr is None or not idat or not seen_iend:
        raise ContractError("png-structure")
    width, height, color = ihdr
    channels = 3 if color == 2 else 4
    try:
        raw = zlib.decompress(bytes(idat))
    except zlib.error as exc:
        raise ContractError("png-data") from exc
    row = width * channels
    if len(raw) != (row + 1) * height or any(raw[i * (row + 1)] > 4 for i in range(height)):
        raise ContractError("png-decode")
    return {
        "format": "png", "mime_type": "image/png", "byte_size": len(data),
        "width": width, "height": height, "pixel_count": width * height,
        "sha256": sha256(data), "chunks": chunks,
    }


def validate_output(
    data: bytes,
    descriptor_count: int,
    descriptor: dict[str, Any] | None,
    expected_width: int,
    expected_height: int,
    expected_sha256: str | None = None,
) -> dict[str, Any]:
    if type(descriptor_count) is not int or isinstance(descriptor_count, bool) or descriptor_count != 1:
        raise ContractError("descriptor-count")
    required = {"filename", "subfolder", "type", "mime_type", "extension"}
    if type(descriptor) is not dict or set(descriptor) != required:
        raise ContractError("descriptor-shape")
    if (
        type(descriptor["filename"]) is not str or not descriptor["filename"]
        or descriptor["subfolder"] != ""
        or descriptor["type"] != "temp"
        or descriptor["mime_type"] != "image/png"
        or descriptor["extension"] != ".png"
        or "/" in descriptor["filename"] or "\\" in descriptor["filename"]
    ):
        raise ContractError("descriptor-authority")
    facts = _png_facts(data)
    if facts["width"] != expected_width or facts["height"] != expected_height:
        raise ContractError("requested-dimensions")
    if expected_sha256 is not None and facts["sha256"] != expected_sha256:
        raise ContractError("hash-mismatch")
    return facts


def validate_artifact_ref(ref: dict[str, Any]) -> dict[str, Any]:
    required = {
        "schema", "material_id", "origin", "producer_job_id", "producer_job_schema",
        "request_snapshot_sha256", "artifact_sha256", "format", "mime_type",
        "byte_size", "width", "height", "artifact_version",
    }
    if type(ref) is not dict or set(ref) != required:
        raise ContractError("artifact-ref-shape")
    if ref["schema"] != "studio.image-artifact-ref/2" or ref["origin"] != "generated" or ref["producer_job_schema"] != "studio.image-producer-job/1":
        raise ContractError("artifact-ref-provenance")
    _id_value(ref["material_id"], "imgmat_", "material-id")
    _id_value(ref["producer_job_id"], "imgjob_", "producer-job-id")
    _hex64(ref["request_snapshot_sha256"], "request-snapshot-sha256")
    _hex64(ref["artifact_sha256"], "artifact-sha256")
    if ref["format"] != "png" or ref["mime_type"] != "image/png":
        raise ContractError("artifact-ref-format")
    _strict_int(ref["byte_size"], "byte-size", 1, MAX_BYTES)
    _strict_int(ref["width"], "width", 1, MAX_DIMENSION)
    _strict_int(ref["height"], "height", 1, MAX_DIMENSION)
    _strict_int(ref["artifact_version"], "artifact-version", 1, 9007199254740991)
    return copy.deepcopy(ref)


def _validate_descriptor(descriptor: Any) -> None:
    required = {"filename", "subfolder", "type", "mime_type", "extension"}
    if type(descriptor) is not dict or set(descriptor) != required:
        raise ContractError("operation-descriptor-shape")
    _strict_str(descriptor["filename"], "descriptor-filename", 1, 255)
    _strict_str(descriptor["subfolder"], "descriptor-subfolder", 0, 255)
    _strict_str(descriptor["mime_type"], "descriptor-mime-type", 0, 16384)
    _strict_str(descriptor["extension"], "descriptor-extension", 0, 16384)
    if descriptor["type"] != "temp":
        raise ContractError("operation-descriptor-type")


def validate_operation(operation: dict[str, Any]) -> dict[str, Any]:
    """Validate the closed operation envelope before a model dispatch."""
    if type(operation) is not dict:
        raise ContractError("operation-shape")
    kind = operation.get("kind")
    if kind == "submit":
        if set(operation) != {"kind", "image_producer_job_id", "client_request_id", "request_snapshot_sha256"}:
            raise ContractError("operation-submit-shape")
        _id_value(operation["image_producer_job_id"], "imgjob_", "image-producer-job-id")
        _strict_token(operation["client_request_id"], "client-request-id")
        _hex64(operation["request_snapshot_sha256"], "request-snapshot-sha256")
    elif kind == "status":
        if set(operation) != {"kind", "image_producer_job_id", "provider_prompt_id"}:
            raise ContractError("operation-status-shape")
        _id_value(operation["image_producer_job_id"], "imgjob_", "image-producer-job-id")
        _strict_str(operation["provider_prompt_id"], "provider-prompt-id", 1, 256)
    elif kind == "cancel":
        if operation.get("cancel_scope") == "local":
            if set(operation) != {"kind", "image_producer_job_id", "cancel_scope", "provider_prompt_id"}:
                raise ContractError("operation-local-cancel-shape")
            if operation["provider_prompt_id"] is not None:
                raise ContractError("operation-local-cancel-provider-id")
        elif operation.get("cancel_scope") == "provider":
            if set(operation) != {"kind", "image_producer_job_id", "cancel_scope", "provider_prompt_id"}:
                raise ContractError("operation-provider-cancel-shape")
            _strict_str(operation["provider_prompt_id"], "provider-prompt-id", 1, 256)
        else:
            raise ContractError("operation-cancel-scope")
        _id_value(operation["image_producer_job_id"], "imgjob_", "image-producer-job-id")
    elif kind == "retry":
        if set(operation) != {"kind", "image_producer_job_id", "retry_key"}:
            raise ContractError("operation-retry-shape")
        _id_value(operation["image_producer_job_id"], "imgjob_", "image-producer-job-id")
        _strict_token(operation["retry_key"], "retry-key")
    elif kind == "ingest":
        required = {
            "kind", "image_producer_job_id", "provider_id", "provider_prompt_id", "target_id",
            "capability_manifest_sha256", "api_graph_sha256", "request_snapshot_sha256",
            "context_basis", "result_sha256", "descriptors",
        }
        if set(operation) != required:
            raise ContractError("operation-ingest-shape")
        _id_value(operation["image_producer_job_id"], "imgjob_", "image-producer-job-id")
        if operation["provider_id"] != PROVIDER_ID or operation["target_id"] != TARGET_ID:
            raise ContractError("operation-ingest-authority")
        _strict_str(operation["provider_prompt_id"], "provider-prompt-id", 1, 256)
        _hex64(operation["capability_manifest_sha256"], "capability-manifest-sha256")
        _hex64(operation["api_graph_sha256"], "api-graph-sha256")
        _hex64(operation["request_snapshot_sha256"], "request-snapshot-sha256")
        validate_basis(operation["context_basis"])
        _hex64(operation["result_sha256"], "result-sha256")
        if type(operation["descriptors"]) is not list or len(operation["descriptors"]) > 2:
            raise ContractError("operation-descriptor-count")
        for descriptor in operation["descriptors"]:
            _validate_descriptor(descriptor)
    elif kind == "attach":
        base = {"kind", "image_producer_job_id", "mode", "expected_revision", "owner_token"}
        if not base.issubset(operation):
            raise ContractError("operation-attach-shape")
        _id_value(operation["image_producer_job_id"], "imgjob_", "image-producer-job-id")
        if operation["mode"] not in ("current", "specified"):
            raise ContractError("operation-attach-mode")
        _strict_int(operation["expected_revision"], "expected-revision", 0, 9007199254740991)
        _strict_token(operation["owner_token"], "owner-token")
        if operation["mode"] == "current":
            if set(operation) != base:
                raise ContractError("operation-current-attach-shape")
        else:
            required = base | {"context_id", "work_id", "revision_id"}
            if set(operation) != required:
                raise ContractError("operation-specified-attach-shape")
            _id_value(operation["context_id"], "imgctx_", "context-id")
            _id_value(operation["work_id"], "imgwork_", "work-id")
            _id_value(operation["revision_id"], "imgrev_", "revision-id")
    elif kind == "response":
        required = {"kind", "operation", "image_producer_job_id", "status"}
        extra = set(operation) - required
        if not required.issubset(operation) or extra not in (set(), {"reason"}):
            raise ContractError("operation-response-shape")
        if operation["operation"] not in {"submit", "status", "cancel", "retry", "ingest", "attach"}:
            raise ContractError("operation-response-operation")
        _id_value(operation["image_producer_job_id"], "imgjob_", "image-producer-job-id")
        if operation["status"] not in {
            "accepted", "submitting", "queued", "running", "ready", "ingested", "published",
            "failed", "cancelled", "quarantined", "conflict",
        }:
            raise ContractError("operation-response-status")
        if "reason" in operation:
            _strict_str(operation["reason"], "operation-reason", 0, 160)
    else:
        raise ContractError("operation-kind")
    return copy.deepcopy(operation)


def material_id_closure(content: dict[str, Any], selected_artifact: str | None) -> list[str]:
    if type(content) is not dict:
        raise ContractError("material-closure-content")
    material_ids: set[str] = set()
    for field in ("references", "alternatives"):
        entries = content.get(field)
        if type(entries) is not list:
            raise ContractError("material-closure-content")
        for entry in entries:
            if type(entry) is not dict or "material_id" not in entry:
                raise ContractError("material-closure-entry")
            material_ids.add(_id_value(entry["material_id"], "imgmat_", "material-id"))
    if selected_artifact is not None:
        material_ids.add(_id_value(selected_artifact, "imgmat_", "selected-artifact"))
    if len(material_ids) > 128:
        raise ContractError("material-ids-shape")
    return sorted(material_ids)


def validate_material_closure(revision: dict[str, Any]) -> list[str]:
    if type(revision) is not dict or type(revision.get("material_ids")) is not list:
        raise ContractError("material-closure-shape")
    expected = material_id_closure(revision.get("content"), revision.get("selected_artifact"))
    if revision["material_ids"] != expected:
        raise ContractError("material-closure-mismatch")
    return expected


def validate_job(job: dict[str, Any]) -> dict[str, Any]:
    """Validate the model's persisted findings-sensitive job invariants."""
    if type(job) is not dict:
        raise ContractError("job-shape")
    provider = job.get("provider")
    if type(provider) is not dict or set(provider) != {"provider_id", "target_id", "client_request_id", "prompt_id"}:
        raise ContractError("provider-shape")
    _strict_token(provider["client_request_id"], "provider-client-request-id")
    if provider["prompt_id"] is not None:
        _strict_str(provider["prompt_id"], "provider-prompt-id", 1, 256)
    state = job.get("state")
    if state not in LEGAL_TRANSITIONS:
        raise ContractError("job-state")
    _strict_int(job.get("attempt"), "attempt", 1, 16)
    _strict_int(job.get("submission_count"), "submission-count", 0, 16)
    if job["submission_count"] > job["attempt"]:
        raise ContractError("submission-count")
    retry_keys = job.get("retry_keys")
    if type(retry_keys) is not list or len(retry_keys) > 15 or len(set(retry_keys)) != len(retry_keys):
        raise ContractError("retry-keys")
    for retry_key in retry_keys:
        _strict_token(retry_key, "retry-key")
    quarantine_ids = job.get("quarantine_record_ids")
    if type(quarantine_ids) is not list or len(quarantine_ids) > 64 or len(set(quarantine_ids)) != len(quarantine_ids):
        raise ContractError("quarantine-record-ids")
    for record_id in quarantine_ids:
        _id_value(record_id, "imgq_", "quarantine-record-id")
    if "last_quarantine_record_id" in job and (
        not quarantine_ids or job["last_quarantine_record_id"] != quarantine_ids[-1]
    ):
        raise ContractError("quarantine-record-order")
    if not quarantine_ids and "last_quarantine_record_id" in job:
        raise ContractError("quarantine-record-order")
    if "quarantine_reason" in job and state not in {"quarantined", "published"}:
        raise ContractError("quarantine-marker-state")
    if state in {"accepted", "submitting", "queued", "running", "ready", "ingested"} and (
        "quarantine_reason" in job or "last_quarantine_record_id" in job
    ):
        raise ContractError("active-quarantine-marker-conflict")
    if state == "quarantined" and (
        not quarantine_ids or "quarantine_reason" not in job or "last_quarantine_record_id" not in job
    ):
        raise ContractError("quarantined-state-evidence")
    if quarantine_ids and state != "quarantined" and not (
        state == "published" and "quarantine_reason" in job
    ):
        reconciliation = job.get("submit_reconciliation")
        retry_history = job["attempt"] > 1 and len(retry_keys) == job["attempt"] - 1
        bound_reconciliation = (
            type(reconciliation) is dict
            and reconciliation.get("status") == "bound"
            and reconciliation.get("attempt") == job["attempt"]
            and reconciliation.get("client_request_id") == provider["client_request_id"]
            and provider["prompt_id"] is not None
            and job["submission_count"] >= job["attempt"]
        )
        if not retry_history and not bound_reconciliation:
            raise ContractError("quarantine-history-unproven")
    if "pending_output" in job or "pending_bytes_sha256" in job:
        if set(job) and ("pending_output" not in job or "pending_bytes_sha256" not in job):
            raise ContractError("pending-output-pair")
        output = job["pending_output"]
        if type(output) is not dict:
            raise ContractError("pending-output-shape")
        expected = job.get("request_snapshot", {}).get("artist_input", {})
        if output.get("width") != expected.get("width") or output.get("height") != expected.get("height"):
            raise ContractError("pending-output-requested-dimensions")
        if type(output.get("pixel_count")) is not int or output["pixel_count"] != output["width"] * output["height"] or output["pixel_count"] > MAX_PIXELS:
            raise ContractError("pending-output-pixel-count")
    if "publication_path" in job:
        artifact = job.get("artifact")
        if type(artifact) is not dict or type(artifact.get("artifact_sha256")) is not str:
            raise ContractError("publication-path-artifact-conflict")
        if re.fullmatch(r"materials/[0-9a-f]{64}\.png", job["publication_path"]) is None or job["publication_path"] != f"materials/{artifact['artifact_sha256']}.png":
            raise ContractError("publication-path-artifact-conflict")
    reconciliation = job.get("submit_reconciliation")
    if reconciliation is not None:
        if type(reconciliation) is not dict or reconciliation.get("status") not in {"unresolved", "bound"}:
            raise ContractError("submit-reconciliation-shape")
        expected_reconciliation = {"status", "attempt", "client_request_id", "request_snapshot_sha256"}
        if reconciliation["status"] == "bound":
            expected_reconciliation.add("provider_prompt_id")
        if set(reconciliation) != expected_reconciliation:
            raise ContractError("submit-reconciliation-shape")
        if reconciliation["attempt"] != job["attempt"] or reconciliation["client_request_id"] != job["provider"]["client_request_id"] or reconciliation["request_snapshot_sha256"] != job["request_snapshot_sha256"]:
            raise ContractError("submit-reconciliation-conflict")
        if reconciliation["status"] == "unresolved" and (state != "quarantined" or provider["prompt_id"] is not None):
            raise ContractError("submit-reconciliation-state")
        if reconciliation["status"] == "bound" and (provider["prompt_id"] is None or reconciliation["provider_prompt_id"] != provider["prompt_id"]):
            raise ContractError("submit-reconciliation-provider-conflict")
    return copy.deepcopy(job)


def validate_image_state(state: dict[str, Any]) -> dict[str, Any]:
    required = {"context_id", "receipt_key_enrollment_id", "receipt_key_fingerprint", "revision", "schema", "state", "updated_at"}
    if type(state) is not dict or set(state) != required or state["schema"] != "studio.image-state/2":
        raise ContractError("image-state-shape")
    _id_value(state["context_id"], "imgctx_", "context-id")
    _id_value(state["receipt_key_enrollment_id"], "imgkey_", "receipt-key-enrollment-id")
    _hex64(state["receipt_key_fingerprint"], "receipt-key-fingerprint")
    _strict_int(state["revision"], "state-revision", 1, 9_007_199_254_740_991)
    if type(state["updated_at"]) is not str or re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", state["updated_at"]) is None:
        raise ContractError("updated-at")
    body = state["state"]
    if type(body) is not dict or set(body) != {"materials", "receipt_floor_at", "receipts", "works"}:
        raise ContractError("state-body-shape")
    if type(body["works"]) is not list or len(body["works"]) > 128:
        raise ContractError("works-shape")
    for work in body["works"]:
        if type(work) is not dict or "saved_revisions" not in work:
            raise ContractError("work-shape")
        revisions = work["saved_revisions"]
        if type(revisions) is not list or len(revisions) > 256:
            raise ContractError("saved-revisions-shape")
        for revision in revisions:
            if type(revision) is not dict or "material_ids" not in revision:
                raise ContractError("saved-revision-shape")
            material_ids = revision["material_ids"]
            if type(material_ids) is not list or len(material_ids) > 128:
                raise ContractError("material-ids-shape")
            if len(set(material_ids)) != len(material_ids):
                raise ContractError("material-ids-shape")
            for material_id in material_ids:
                _id_value(material_id, "imgmat_", "material-id")
    return copy.deepcopy(state)


LEGAL_TRANSITIONS = {
    "accepted": {"submitting", "failed", "cancelled"},
    "submitting": {"queued", "failed", "cancelled", "quarantined"},
    "queued": {"running", "failed", "cancelled", "quarantined"},
    "running": {"ready", "failed", "cancelled", "quarantined"},
    "ready": {"ingested", "failed", "quarantined", "cancelled"},
    "ingested": {"published", "failed", "quarantined"},
    "published": set(),
    "failed": set(),
    "cancelled": set(),
    "quarantined": set(),
}


@dataclass
class ProviderStub:
    """Deterministic provider double. It records only model-authorized calls."""

    prompt_counter: int = 0
    submissions: list[str] | None = None
    queue: list[str] | None = None
    cancelled: list[str] | None = None
    submit_calls: list[str] | None = None
    lookup_calls: list[str] | None = None
    idempotent: bool = True
    lost_once: bool = False
    lookup_returns_none: bool = False

    def __post_init__(self) -> None:
        self.submissions = [] if self.submissions is None else self.submissions
        self.queue = [] if self.queue is None else self.queue
        self.cancelled = [] if self.cancelled is None else self.cancelled
        self.submit_calls = [] if self.submit_calls is None else self.submit_calls
        self.lookup_calls = [] if self.lookup_calls is None else self.lookup_calls
        self._by_client: dict[str, str] = {}

    def submit(self, client_request_id: str, _snapshot: bytes) -> str:
        self.submit_calls.append(client_request_id)
        if self.idempotent:
            prior = self._by_client.get(client_request_id)
            if prior is not None:
                return prior
        self.submissions.append(client_request_id)
        self.prompt_counter += 1
        prompt = f"provider-{self.prompt_counter:04d}"
        self._by_client[client_request_id] = prompt
        if prompt not in self.queue:
            self.queue.append(prompt)
        if self.lost_once:
            self.lost_once = False
            raise LostAck("submit-ack-lost")
        return prompt

    def find_by_client_request_id(self, client_request_id: str) -> str | None:
        self.lookup_calls.append(client_request_id)
        if self.lookup_returns_none:
            return None
        return self._by_client.get(client_request_id)

    def cancel(self, prompt_id: str) -> None:
        if prompt_id not in self._by_client.values():
            raise ContractError("provider-id-not-owned")
        self.cancelled.append(prompt_id)
        if prompt_id in self.queue:
            self.queue.remove(prompt_id)


class ProducerModel:
    """Executable U4b coordinator seam with explicit durable-effect boundaries."""

    def __init__(self, provider: ProviderStub | None = None) -> None:
        self.provider = provider or ProviderStub()
        self.jobs: dict[str, dict[str, Any]] = {}
        self.operations: dict[str, tuple[str, str, str]] = {}
        self.objects: dict[str, bytes] = {}
        self.owner: dict[str, Any] = {
            "context_id": None, "work_id": None, "revision_id": None,
            "token": None, "revision": 0, "basis_sha256": None,
            "basis_kind": None, "draft_generation": None,
        }
        self.revision_files: list[dict[str, Any]] = []
        self.materials: dict[str, dict[str, Any]] = {}
        self.result_blobs: dict[str, bytes] = {}
        self._staged: dict[str, bytes] = {}
        self.publication_markers: dict[str, dict[str, Any]] = {}
        self.quarantine_records: dict[str, dict[str, Any]] = {}
        self.quarantine_payloads: dict[str, bytes] = {}
        self.restart_seam: str | None = None
        self.publication_fault: str | None = None
        self.observer_reads = 0
        self.image_state = self._empty_state("imgctx_" + "0" * 32)

    @staticmethod
    def _empty_content() -> dict[str, Any]:
        return {"intent": "", "intent_sha256": sha256(b""), "notes": "", "references": [], "alternatives": []}

    @classmethod
    def _empty_state(cls, context_id: str) -> dict[str, Any]:
        return {
            "schema": "studio.image-state/2",
            "context_id": context_id,
            "revision": 1,
            "updated_at": UPDATED_AT,
            "receipt_key_fingerprint": "0" * 64,
            "receipt_key_enrollment_id": "imgkey_" + "0" * 32,
            "state": {"works": [], "materials": [], "receipts": [], "receipt_floor_at": UPDATED_AT},
        }

    def _persist(self, job: dict[str, Any]) -> None:
        self.jobs[job["image_producer_job_id"]] = validate_job(job)

    def _job(self, job_id: str) -> dict[str, Any]:
        if job_id not in self.jobs:
            raise ContractError("unknown-local-job")
        return validate_job(self.jobs[job_id])

    def accept(self, idempotency_key: str, snapshot: dict[str, Any], client_request_id: str | None = None) -> tuple[dict[str, Any], bool]:
        _strict_token(idempotency_key, "idempotency-key")
        snapshot_bytes = validate_snapshot(snapshot)
        snapshot_hash = sha256(snapshot_bytes)
        if client_request_id is None:
            client_request_id = idempotency_key
        _strict_token(client_request_id, "client-request-id")
        prior = self.operations.get(idempotency_key)
        if prior:
            if prior[1] != snapshot_hash or prior[2] != client_request_id:
                raise ContractError("idempotency-conflict")
            return self._job(prior[0]), True
        ident = canonical_bytes({
            "idempotency_key": idempotency_key,
            "request_snapshot": snapshot,
            "capability_manifest_sha256": snapshot["capability_manifest_sha256"],
            "api_graph_sha256": snapshot["api_graph_sha256"],
            "context_basis": snapshot["context_basis"],
            "attach_policy": snapshot["attach_policy"],
        })
        job_id = _id("imgjob_", ident)
        job = {
            "schema": "studio.image-producer-job/1",
            "image_producer_job_id": job_id,
            "idempotency_key": idempotency_key,
            "client_request_id": client_request_id,
            "request_snapshot": copy.deepcopy(snapshot),
            "request_snapshot_sha256": snapshot_hash,
            "capability_manifest_sha256": snapshot["capability_manifest_sha256"],
            "api_graph_sha256": snapshot["api_graph_sha256"],
            "context_basis": copy.deepcopy(snapshot["context_basis"]),
            "attach_policy": copy.deepcopy(snapshot["attach_policy"]),
            "provider": {
                "provider_id": PROVIDER_ID,
                "target_id": TARGET_ID,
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
        self._persist(job)
        self.operations[idempotency_key] = (job_id, snapshot_hash, client_request_id)
        return copy.deepcopy(job), False

    def submit_operation(self, job_id: str) -> dict[str, Any]:
        job = self._job(job_id)
        intent = job.get("submit_intent")
        if type(intent) is not dict:
            raise ContractError("submit-intent-missing")
        return validate_operation({
            "kind": "submit",
            "image_producer_job_id": job_id,
            "client_request_id": intent.get("client_request_id"),
            "request_snapshot_sha256": intent.get("request_snapshot_sha256"),
        })

    def status_operation(self, job_id: str, provider_prompt_id: str) -> dict[str, Any]:
        return validate_operation({
            "kind": "status",
            "image_producer_job_id": job_id,
            "provider_prompt_id": provider_prompt_id,
        })

    def cancel_operation(self, job_id: str, provider_prompt_id: str | None) -> dict[str, Any]:
        job = self._job(job_id)
        scope = "local" if job["state"] == "accepted" and provider_prompt_id is None else "provider"
        return validate_operation({
            "kind": "cancel",
            "image_producer_job_id": job_id,
            "cancel_scope": scope,
            "provider_prompt_id": provider_prompt_id,
        })

    def retry_operation(self, job_id: str, retry_key: str) -> dict[str, Any]:
        return validate_operation({
            "kind": "retry",
            "image_producer_job_id": job_id,
            "retry_key": retry_key,
        })

    def ingest_operation(
        self,
        job_id: str,
        evidence: dict[str, Any],
        descriptor_count: int,
        descriptor: dict[str, Any] | None,
    ) -> dict[str, Any]:
        descriptors = []
        if type(descriptor_count) is int and not isinstance(descriptor_count, bool) and descriptor_count in (1, 2):
            descriptors = [copy.deepcopy(descriptor) for _ in range(descriptor_count)]
        return validate_operation({
            "kind": "ingest",
            "image_producer_job_id": job_id,
            "provider_id": evidence.get("provider_id"),
            "provider_prompt_id": evidence.get("provider_prompt_id"),
            "target_id": evidence.get("target_id"),
            "capability_manifest_sha256": evidence.get("capability_manifest_sha256"),
            "api_graph_sha256": evidence.get("api_graph_sha256"),
            "request_snapshot_sha256": evidence.get("request_snapshot_sha256"),
            "context_basis": evidence.get("context_basis"),
            "result_sha256": evidence.get("result_sha256"),
            "descriptors": descriptors,
        })

    def attach_operation(
        self,
        job_id: str,
        mode: str,
        expected_revision: int,
        owner_token: str,
        context_id: str | None = None,
        work_id: str | None = None,
        revision_id: str | None = None,
    ) -> dict[str, Any]:
        operation = {
            "kind": "attach",
            "image_producer_job_id": job_id,
            "mode": mode,
            "expected_revision": expected_revision,
            "owner_token": owner_token,
        }
        if mode == "specified":
            operation.update({"context_id": context_id, "work_id": work_id, "revision_id": revision_id})
        return validate_operation(operation)

    def response_wire(self, operation: str, job_id: str, status: str, reason: str | None = None) -> dict[str, Any]:
        wire = {"kind": "response", "operation": operation, "image_producer_job_id": job_id, "status": status}
        if reason is not None:
            wire["reason"] = reason
        return validate_operation(wire)

    def transition(self, job_id: str, new_state: str) -> dict[str, Any]:
        job = self._job(job_id)
        if new_state not in LEGAL_TRANSITIONS[job["state"]]:
            raise ContractError(f"illegal-transition:{job['state']}->{new_state}")
        if new_state == "quarantined":
            return self.quarantine(job_id, "explicit-transition")
        job["state"] = new_state
        self._persist(job)
        return self._job(job_id)

    def _ensure_submit_intent(self, job_id: str) -> dict[str, Any]:
        job = self._job(job_id)
        expected = {
            "attempt": job["attempt"],
            "client_request_id": job["provider"]["client_request_id"],
            "request_snapshot_sha256": job["request_snapshot_sha256"],
        }
        intent = job.get("submit_intent")
        if intent is not None and intent != expected:
            raise ContractError("submit-intent-conflict")
        if intent is None:
            job["submit_intent"] = expected
            self._persist(job)
        return self._job(job_id)

    def _reconcile_submit_intent(self, job_id: str) -> dict[str, Any]:
        job = self._job(job_id)
        if job["state"] != "submitting" or job["provider"]["prompt_id"] is not None:
            return job
        intent = job.get("submit_intent")
        if type(intent) is not dict:
            raise ContractError("submit-intent-missing")
        if (
            intent.get("attempt") != job["attempt"]
            or intent.get("client_request_id") != job["provider"]["client_request_id"]
            or intent.get("request_snapshot_sha256") != job["request_snapshot_sha256"]
        ):
            raise ContractError("submit-intent-conflict")
        prompt = self.provider.find_by_client_request_id(intent["client_request_id"])
        if not prompt:
            record_id = self._record_quarantine(
                job_id,
                "submit-reconciliation-required",
                evidence={
                    "attempt": intent["attempt"],
                    "client_request_id": intent["client_request_id"],
                    "request_snapshot_sha256": intent["request_snapshot_sha256"],
                },
                original_state=job["state"],
            )
            job = self._job(job_id)
            job["submit_reconciliation"] = {
                "status": "unresolved",
                "attempt": intent["attempt"],
                "client_request_id": intent["client_request_id"],
                "request_snapshot_sha256": intent["request_snapshot_sha256"],
            }
            job["last_quarantine_record_id"] = record_id
            self._persist(job)
            return self._job(job_id)
        _strict_str(prompt, "provider-prompt-id", 1, 256)
        job = self._job(job_id)
        job["provider"]["prompt_id"] = prompt
        job["submission_count"] = max(job["submission_count"], job["attempt"])
        job["state"] = "queued"
        job.pop("quarantine_reason", None)
        job.pop("last_quarantine_record_id", None)
        job["submit_reconciliation"] = {
            "status": "bound",
            "attempt": intent["attempt"],
            "client_request_id": intent["client_request_id"],
            "request_snapshot_sha256": intent["request_snapshot_sha256"],
            "provider_prompt_id": prompt,
        }
        self._persist(job)
        return self._job(job_id)

    def reconcile_submit(self, job_id: str) -> dict[str, Any]:
        """Bind only a provider-authorized prompt; never submit from quarantine."""
        job = self._job(job_id)
        if job["state"] == "submitting":
            return self._reconcile_submit_intent(job_id)
        if job["state"] != "quarantined" or job.get("quarantine_reason") != "submit-reconciliation-required":
            raise ContractError("submit-reconciliation-not-required")
        intent = job.get("submit_intent")
        if type(intent) is not dict:
            raise ContractError("submit-intent-missing")
        expected = {
            "attempt": job["attempt"],
            "client_request_id": job["provider"]["client_request_id"],
            "request_snapshot_sha256": job["request_snapshot_sha256"],
        }
        if intent != expected:
            raise ContractError("submit-intent-conflict")
        if job["provider"]["prompt_id"] is not None:
            raise ContractError("submit-reconciliation-already-bound")
        reconciliation = job.get("submit_reconciliation")
        if type(reconciliation) is not dict or reconciliation.get("status") != "unresolved":
            raise ContractError("submit-reconciliation-state")
        if any(reconciliation.get(key) != intent[key] for key in ("attempt", "client_request_id", "request_snapshot_sha256")):
            raise ContractError("submit-reconciliation-conflict")
        prompt = self.provider.find_by_client_request_id(intent["client_request_id"])
        if not prompt:
            return job
        _strict_str(prompt, "provider-prompt-id", 1, 256)
        job = self._job(job_id)
        job["provider"]["prompt_id"] = prompt
        job["submission_count"] = max(job["submission_count"], job["attempt"])
        job["state"] = "queued"
        job.pop("quarantine_reason", None)
        job.pop("last_quarantine_record_id", None)
        job["submit_reconciliation"] = {
            "status": "bound",
            "attempt": intent["attempt"],
            "client_request_id": intent["client_request_id"],
            "request_snapshot_sha256": intent["request_snapshot_sha256"],
            "provider_prompt_id": prompt,
        }
        self._persist(job)
        return self._job(job_id)

    def submit(self, job_id: str) -> dict[str, Any]:
        job = self._job(job_id)
        initial_state = job["state"]
        if job["state"] == "accepted":
            self.transition(job_id, "submitting")
            job = self._job(job_id)
        self._ensure_submit_intent(job_id)
        if initial_state == "submitting":
            job = self._reconcile_submit_intent(job_id)
        if job["state"] != "submitting":
            return job
        if self.restart_seam == "submitting":
            raise RestartRequired("submitting")
        current_request = job["submit_intent"]["client_request_id"]
        if job["provider"]["prompt_id"] is not None:
            return job
        if job["submission_count"] >= job["attempt"]:
            return job
        self.submit_operation(job_id)
        try:
            prompt = self.provider.submit(current_request, canonical_bytes(job["request_snapshot"]))
        except LostAck:
            job = self._job(job_id)
            job["submission_count"] += 1
            self._persist(job)
            return self._job(job_id)
        if self.restart_seam == "post-submit/pre-local-ack":
            raise RestartRequired("post-submit/pre-local-ack")
        job = self._job(job_id)
        job["provider"]["prompt_id"] = prompt
        job["submission_count"] += 1
        job["state"] = "queued"
        self._persist(job)
        if self.restart_seam == "queued":
            raise RestartRequired("queued")
        return self._job(job_id)

    def recover_submit_ack(self, job_id: str) -> dict[str, Any]:
        job = self._job(job_id)
        if job["state"] != "submitting" or job["submission_count"] != job["attempt"]:
            raise ContractError("not-lost-ack")
        return self._reconcile_submit_intent(job_id)

    def start_running(self, job_id: str, provider_prompt_id: str | None = None) -> dict[str, Any]:
        job = self._job(job_id)
        if provider_prompt_id is not None and job["provider"]["prompt_id"] != provider_prompt_id:
            return self.quarantine(job_id, "provider-correlation-not-owned")
        return self.transition(job_id, "running")

    def provider_status(self, job_id: str, provider_prompt_id: str) -> str:
        job = self._job(job_id)
        if not provider_prompt_id or job["provider"]["prompt_id"] != provider_prompt_id:
            raise ContractError("provider-correlation-not-owned")
        self.status_operation(job_id, provider_prompt_id)
        return job["state"]

    def cancel(self, job_id: str, provider_prompt_id: str | None) -> dict[str, Any]:
        job = self._job(job_id)
        if job["state"] == "accepted" and provider_prompt_id is None:
            self.cancel_operation(job_id, provider_prompt_id)
            job["state"] = "cancelled"
            self._persist(job)
            return self._job(job_id)
        if job["provider"]["prompt_id"] != provider_prompt_id:
            raise ContractError("cancel-provider-correlation-not-owned")
        if job["state"] in ("published", "failed", "cancelled", "quarantined"):
            raise ContractError("cancel-terminal")
        self.cancel_operation(job_id, provider_prompt_id)
        self.provider.cancel(provider_prompt_id)
        job["state"] = "cancelled"
        self._persist(job)
        return self._job(job_id)

    def fail(self, job_id: str, reason: str = "provider-failed") -> dict[str, Any]:
        _strict_str(reason, "failure-reason", 1, 160)
        job = self._job(job_id)
        if "failed" not in LEGAL_TRANSITIONS[job["state"]]:
            raise ContractError("failure-state")
        job["state"] = "failed"
        job["failure_reason"] = reason
        self._persist(job)
        return self._job(job_id)

    def mark_ready(self, job_id: str, descriptor_count: int = 1, provider_prompt_id: str | None = None) -> dict[str, Any]:
        job = self._job(job_id)
        if provider_prompt_id is not None and job["provider"]["prompt_id"] != provider_prompt_id:
            return self.quarantine(job_id, "provider-correlation-not-owned")
        if descriptor_count != 1:
            return self.quarantine(job_id, "descriptor-count")
        if job["state"] == "running":
            job["state"] = "ready"
            self._persist(job)
            if self.restart_seam == "ready/ingest":
                raise RestartRequired("ready/ingest")
            return self._job(job_id)
        if job["state"] == "ready":
            return job
        return self.quarantine(job_id, "late-ready-evidence")

    def _record_quarantine(
        self,
        job_id: str | None,
        reason: str,
        data: bytes | None = None,
        evidence: dict[str, Any] | None = None,
        original_state: str | None = None,
    ) -> str:
        _strict_str(reason, "quarantine-reason", 1, 160)
        if original_state is not None and original_state not in LEGAL_TRANSITIONS:
            raise ContractError("quarantine-original-state")
        ordinal = len(self.quarantine_records) + 1
        record_id = _id("imgq_", canonical_bytes({"job_id": job_id, "reason": reason, "ordinal": ordinal}))
        record = {
            "record_id": record_id,
            "job_id": job_id,
            "reason": reason,
            "original_state": original_state,
            "result_sha256": sha256(data) if isinstance(data, bytes) else None,
            "evidence": copy.deepcopy(evidence) if isinstance(evidence, dict) else None,
            "recoverable": True,
        }
        self.quarantine_records[record_id] = record
        if isinstance(data, bytes):
            self.quarantine_payloads[record_id] = bytes(data)
        if job_id is not None and job_id in self.jobs:
            job = self._job(job_id)
            job.setdefault("quarantine_record_ids", []).append(record_id)
            job["quarantine_reason"] = reason
            if job["state"] != "published":
                job["state"] = "quarantined"
            job["last_quarantine_record_id"] = record_id
            self._persist(job)
        return record_id

    def quarantine(self, job_id: str, reason: str, data: bytes | None = None, evidence: dict[str, Any] | None = None) -> dict[str, Any]:
        job = self._job(job_id)
        record_id = self._record_quarantine(job_id, reason, data, evidence, job["state"])
        job = self._job(job_id)
        job["last_quarantine_record_id"] = record_id
        self._persist(job)
        return self._job(job_id)

    def _owner_basis_current(self, basis: dict[str, Any]) -> bool:
        if any(self.owner.get(field) is None for field in ("context_id", "work_id", "basis_sha256", "basis_kind")):
            return False
        if self.owner["context_id"] != basis["context_id"] or self.owner["work_id"] != basis["work_id"]:
            return False
        if self.owner["basis_sha256"] != basis["basis_content_sha256"]:
            return False
        if self.owner["basis_kind"] != basis["basis_kind"]:
            return False
        if basis["basis_kind"] == "saved_revision":
            return self.owner["revision_id"] == basis["revision_id"] and self.owner["draft_generation"] is None
        return self.owner["revision_id"] is None and self.owner["draft_generation"] == basis["draft_generation"]

    def _normalize_evidence(self, evidence: dict[str, Any] | None, kwargs: dict[str, Any]) -> dict[str, Any]:
        out = {} if evidence is None else copy.deepcopy(evidence)
        aliases = {
            "prompt_id": "provider_prompt_id",
            "capability_hash": "capability_manifest_sha256",
            "graph_hash": "api_graph_sha256",
            "snapshot_hash": "request_snapshot_sha256",
            "basis": "context_basis",
        }
        for source, target in aliases.items():
            if target not in out and source in out:
                out[target] = out[source]
        for key, value in kwargs.items():
            if value is not None and key not in out:
                out[key] = value
        return out

    def ingest(
        self,
        job_id: str,
        data: bytes,
        descriptor_count: int,
        descriptor: dict[str, Any] | None,
        evidence: dict[str, Any] | None = None,
        result_evidence: dict[str, Any] | None = None,
        **evidence_kwargs: Any,
    ) -> dict[str, Any]:
        if evidence is None and result_evidence is not None:
            evidence = result_evidence
        if job_id not in self.jobs:
            record_id = self._record_quarantine(None, "unknown-local-job", data, evidence)
            return {"state": "quarantined", "record_id": record_id, "recoverable": True}
        job = self._job(job_id)
        normalized = self._normalize_evidence(evidence, evidence_kwargs)
        try:
            if not normalized:
                raise ContractError("result-evidence-required")
            self.ingest_operation(job_id, normalized, descriptor_count, descriptor)
            required = {
                "provider_id", "provider_prompt_id", "target_id", "capability_manifest_sha256",
                "api_graph_sha256", "request_snapshot_sha256", "context_basis", "result_sha256",
            }
            if set(normalized) != required:
                raise ContractError("result-evidence-shape")
            if normalized["provider_id"] != PROVIDER_ID or normalized["target_id"] != TARGET_ID:
                raise ContractError("provider-authority")
            if normalized["provider_prompt_id"] != job["provider"]["prompt_id"] or not normalized["provider_prompt_id"]:
                raise ContractError("provider-prompt-correlation")
            if normalized["capability_manifest_sha256"] != job["capability_manifest_sha256"]:
                raise ContractError("capability-fingerprint")
            if normalized["api_graph_sha256"] != job["api_graph_sha256"]:
                raise ContractError("graph-fingerprint")
            if normalized["request_snapshot_sha256"] != job["request_snapshot_sha256"]:
                raise ContractError("snapshot-fingerprint")
            if normalized["context_basis"] != job["context_basis"]:
                raise ContractError("basis-fingerprint")
            if not self._owner_basis_current(job["context_basis"]):
                raise ContractError("stale-basis")
            _hex64(normalized["result_sha256"], "result-sha256")
            if normalized["result_sha256"] != sha256(data):
                raise ContractError("result-bytes-hash")
            if job["state"] != "ready":
                raise ContractError("late-result-evidence")
            artist = job["request_snapshot"]["artist_input"]
            facts = validate_output(data, descriptor_count, descriptor, artist["width"], artist["height"], normalized["result_sha256"])
        except ContractError as exc:
            self._record_quarantine(job_id, str(exc), data, normalized, job["state"])
            return self._job(job_id)
        job = self._job(job_id)
        job["state"] = "ingested"
        job["pending_output"] = copy.deepcopy(facts)
        job["pending_bytes_sha256"] = facts["sha256"]
        job["result_evidence"] = copy.deepcopy(normalized)
        self.result_blobs[facts["sha256"]] = bytes(data)
        self._persist(job)
        return self._job(job_id)

    def retry(self, job_id: str, retry_key: str) -> dict[str, Any]:
        self.retry_operation(job_id, retry_key)
        job = self._job(job_id)
        if job.get("quarantine_reason") == "submit-reconciliation-required":
            raise ContractError("submit-reconciliation-required")
        if job.get("submit_reconciliation", {}).get("status") == "unresolved":
            raise ContractError("submit-reconciliation-required")
        if retry_key in job.get("retry_keys", []):
            return job
        if job["state"] not in ("failed", "cancelled", "quarantined"):
            raise ContractError("retry-state")
        if job["attempt"] >= 16:
            raise ContractError("retry-limit")
        attempt = job["attempt"] + 1
        base = job["client_request_id"]
        suffix = f":retry-{attempt}-{sha256(retry_key.encode('utf-8'))[:8]}"
        provider_request_id = (base[: max(1, 128 - len(suffix))] + suffix)
        job["retry_keys"] = list(job.get("retry_keys", [])) + [retry_key]
        job["attempt"] = attempt
        job["state"] = "accepted"
        job["provider"] = {
            "provider_id": PROVIDER_ID,
            "target_id": TARGET_ID,
            "client_request_id": provider_request_id,
            "prompt_id": None,
        }
        job["submit_intent"] = {
            "attempt": attempt,
            "client_request_id": provider_request_id,
            "request_snapshot_sha256": job["request_snapshot_sha256"],
        }
        job["artifact"] = None
        job.pop("pending_output", None)
        job.pop("pending_bytes_sha256", None)
        job.pop("result_evidence", None)
        job.pop("submit_reconciliation", None)
        job.pop("quarantine_reason", None)
        job.pop("last_quarantine_record_id", None)
        self._persist(job)
        return self._job(job_id)

    def stage_for_publish(self, job_id: str, data: bytes | None = None) -> None:
        job = self._job(job_id)
        digest = job.get("pending_output", {}).get("sha256")
        if not digest:
            raise ContractError("stage-state")
        payload = self.result_blobs.get(digest) if data is None else data
        if not isinstance(payload, bytes) or sha256(payload) != digest:
            raise ContractError("stage-hash-mismatch")
        self._staged[digest] = bytes(payload)

    def set_restart_seam(self, seam: str | None) -> None:
        if seam is not None and seam not in RESTART_SEAMS:
            raise ContractError("unknown-restart-seam")
        self.restart_seam = seam

    def set_publication_fault(self, fault: str | None) -> None:
        if fault not in (None, "readback-mismatch"):
            raise ContractError("unknown-publication-fault")
        self.publication_fault = fault

    def read_object(self, path: str) -> bytes | None:
        return self.objects.get(path)

    def _record_published(self, job: dict[str, Any], digest: str, path: str) -> dict[str, Any]:
        material_id = _id("imgmat_", digest.encode("ascii"))
        artifact = {
            "material_id": material_id,
            "artifact_sha256": digest,
            "byte_size": job["pending_output"]["byte_size"],
            "width": job["pending_output"]["width"],
            "height": job["pending_output"]["height"],
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        }
        job["artifact"] = artifact
        job["publication_path"] = path
        job["state"] = "published"
        self.materials.setdefault(material_id, {
            "material_id": material_id,
            "sha256": digest,
            "media_type": "image",
            "label": path.rsplit("/", 1)[-1],
            "availability": "available",
        })
        self._persist(job)
        return self._job(job["image_producer_job_id"])

    def publish(self, job_id: str) -> dict[str, Any]:
        job = self._job(job_id)
        if job["state"] == "published":
            return job
        if job["state"] != "ingested":
            raise ContractError("publish-state")
        digest = job["pending_output"]["sha256"]
        path = "materials/" + digest + ".png"
        staged = self._staged.get(digest)
        if staged is None:
            raise ContractError("missing-staged-bytes")
        marker = self.publication_markers.get(job_id)
        if marker is None:
            marker = {"job_id": job_id, "path": path, "digest": digest, "phase": "staged"}
            self.publication_markers[job_id] = marker
        if marker["phase"] == "staged":
            if self.restart_seam == "staged-publication":
                raise RestartRequired("staged-publication")
            existing = self.objects.get(path)
            if existing is not None and (existing != staged or sha256(existing) != digest):
                return self.quarantine(job_id, "publication-collision")
            if existing is None:
                self.objects[path] = bytes(staged)  # no-replace: only assign after absence check
            marker["phase"] = "post-write"
        if marker["phase"] == "post-write":
            if self.restart_seam == "post-write/pre-readback":
                self._persist(job)
                raise RestartRequired("post-write/pre-readback")
            if self.publication_fault == "readback-mismatch":
                self.objects[path] = b"readback-corruption"
                self.publication_fault = None
            readback = self.read_object(path)
            if readback != staged or sha256(readback or b"") != digest:
                return self.quarantine(job_id, "publication-readback-mismatch")
            marker["phase"] = "post-readback"
        if marker["phase"] == "post-readback":
            if self.restart_seam == "post-readback/pre-record":
                self._persist(job)
                raise RestartRequired("post-readback/pre-record")
            self.publication_markers.pop(job_id, None)
            return self._record_published(job, digest, path)
        raise ContractError("publication-marker-state")

    def set_owner(
        self,
        context_id: str,
        work_id: str,
        revision_id: str | None,
        token: str,
        revision: int,
        basis_sha256: str,
        basis_kind: str = "saved_revision",
        draft_generation: int | None = None,
        state: dict[str, Any] | None = None,
    ) -> None:
        _id_value(context_id, "imgctx_", "context-id")
        _id_value(work_id, "imgwork_", "work-id")
        if revision_id is not None:
            _id_value(revision_id, "imgrev_", "revision-id")
        _strict_token(token, "owner-token")
        _strict_int(revision, "owner-revision", 0, 9007199254740991)
        _hex64(basis_sha256, "basis-sha256")
        if basis_kind not in ("saved_revision", "draft"):
            raise ContractError("owner-basis-kind")
        if basis_kind == "saved_revision" and revision_id is None:
            raise ContractError("owner-revision-id")
        if basis_kind == "draft":
            if revision_id is not None or type(draft_generation) is not int:
                raise ContractError("owner-draft-basis")
        self.owner = {
            "context_id": context_id, "work_id": work_id, "revision_id": revision_id,
            "token": token, "revision": revision, "basis_sha256": basis_sha256,
            "basis_kind": basis_kind, "draft_generation": draft_generation,
        }
        if state is not None:
            self.image_state = validate_image_state(state)

    def _attach_quarantine(self, job_id: str, reason: str) -> None:
        job = self._job(job_id)
        record_id = self._record_quarantine(job_id, reason, None, None, job["state"])
        job = self._job(job_id)
        job["state"] = "quarantined"
        job["last_quarantine_record_id"] = record_id
        self._persist(job)
        raise ContractError(f"{reason}-quarantined")

    def _owner_basis_matches_attach(self, basis: dict[str, Any]) -> bool:
        if (
            self.owner["context_id"] != basis["context_id"]
            or self.owner["work_id"] != basis["work_id"]
            or self.owner["basis_sha256"] != basis["basis_content_sha256"]
            or self.owner["basis_kind"] != basis["basis_kind"]
        ):
            return False
        if basis["basis_kind"] == "saved_revision":
            return self.owner["revision_id"] == basis["revision_id"] and self.owner["draft_generation"] is None
        return (
            self.owner["revision_id"] is None
            and self.owner["draft_generation"] == basis["draft_generation"]
        )

    @staticmethod
    def _attach_basis_content(job: dict[str, Any], target: tuple[str, str, str | None], state: dict[str, Any]) -> dict[str, Any]:
        basis = job["context_basis"]
        if state.get("schema") != "studio.image-state/2" or state.get("context_id") != basis["context_id"]:
            raise ContractError("attach-context-mismatch")
        state_body = state.get("state")
        works = state_body.get("works") if isinstance(state_body, dict) else None
        if not isinstance(works, list):
            raise ContractError("attach-state-shape")
        if target[:2] != (basis["context_id"], basis["work_id"]):
            raise ContractError("attach-target-basis")
        matching_works = [item for item in works if isinstance(item, dict) and item.get("work_id") == basis["work_id"]]
        if len(matching_works) != 1:
            raise ContractError("attach-work-missing-or-ambiguous")
        work = matching_works[0]
        if basis["basis_kind"] == "saved_revision":
            if target[2] != basis["revision_id"]:
                raise ContractError("attach-revision-conflict")
            revisions = work.get("saved_revisions")
            if not isinstance(revisions, list):
                raise ContractError("attach-saved-revisions-shape")
            matching_revisions = [item for item in revisions if isinstance(item, dict) and item.get("revision_id") == basis["revision_id"]]
            if len(matching_revisions) != 1:
                raise ContractError("attach-saved-revision-missing-or-ambiguous")
            content = matching_revisions[0].get("content")
        else:
            if target[2] is not None:
                raise ContractError("attach-draft-target-conflict")
            content = work.get("draft")
            if not isinstance(content, dict) or content.get("draft_generation") != basis["draft_generation"]:
                raise ContractError("attach-draft-generation-mismatch")
        if not isinstance(content, dict) or sha256(canonical_bytes(content)) != basis["basis_content_sha256"]:
            raise ContractError("attach-basis-content-mismatch")
        return copy.deepcopy(content)

    def attach(
        self,
        job_id: str,
        mode: str,
        expected_revision: int,
        owner_token: str,
        context_id: str | None = None,
        work_id: str | None = None,
        revision_id: str | None = None,
    ) -> dict[str, Any]:
        job = self._job(job_id)
        if job["state"] != "published":
            raise ContractError("attach-not-published")
        try:
            self.attach_operation(job_id, mode, expected_revision, owner_token, context_id, work_id, revision_id)
            policy = validate_policy(job["attach_policy"])
            _strict_int(expected_revision, "expected-revision", 0, 9007199254740991)
        except ContractError as exc:
            self._attach_quarantine(job_id, str(exc))
        if mode != policy["mode"] or owner_token != policy["owner_token"] or expected_revision != policy["expected_revision"]:
            self._attach_quarantine(job_id, "attach-policy-conflict")
        supplied = (context_id, work_id, revision_id)
        if mode == "current":
            owner_target = (self.owner["context_id"], self.owner["work_id"], self.owner["revision_id"])
            if any(value is not None for value in supplied) and supplied != owner_target:
                self._attach_quarantine(job_id, "current-target-substitution")
            if self.owner["context_id"] is None or self.owner["work_id"] is None:
                self._attach_quarantine(job_id, "current-owner-missing")
            target = owner_target
        elif mode == "specified":
            target = (policy["context_id"], policy["work_id"], policy["revision_id"])
            if supplied != target:
                self._attach_quarantine(job_id, "specified-target-conflict")
        else:
            self._attach_quarantine(job_id, "attach-mode-invalid")
        prior = job.get("attached_target")
        if prior is not None:
            if tuple(prior) != target:
                self._attach_quarantine(job_id, "attach-replay-conflict")
            return self._job(job_id)
        if self.owner["token"] != owner_token or self.owner["revision"] != expected_revision:
            self._attach_quarantine(job_id, "attach-cas-conflict")
        if not self._owner_basis_matches_attach(job["context_basis"]):
            self._attach_quarantine(job_id, "stale-basis")
        try:
            self._attach_basis_content(job, target, self.image_state)
        except ContractError as exc:
            self._attach_quarantine(job_id, str(exc))
        artifact_ref = generated_artifact(job)
        self._attach_to_state(job, target, artifact_ref)
        job = self._job(job_id)
        new_revision_id = _id("imgrev_", canonical_bytes({"job": job_id, "target": target}))
        job["attached_target"] = list(target)
        job["attached_revision_id"] = new_revision_id
        job["revision_count"] = 1
        self.owner["revision"] += 1
        self.revision_files.append({"revision": self.owner["revision"], "revision_id": new_revision_id, "job_id": job_id, "target": list(target)})
        self._persist(job)
        return self._job(job_id)

    def _attach_to_state(self, job: dict[str, Any], target: tuple[str, str, str | None], artifact_ref: dict[str, Any]) -> None:
        state = copy.deepcopy(self.image_state)
        content = self._attach_basis_content(job, target, state)
        work = next(item for item in state["state"]["works"] if item["work_id"] == target[1])
        content.pop("based_on_revision_id", None)
        content.pop("draft_generation", None)
        content["alternatives"] = list(content.get("alternatives", [])) + [copy.deepcopy(artifact_ref)]
        new_revision_id = _id("imgrev_", canonical_bytes({"job": job["image_producer_job_id"], "target": target}))
        material_id = artifact_ref["material_id"]
        new_revision = {
            "revision_id": new_revision_id,
            "work_id": target[1],
            "parent_revision_id": target[2],
            "saved_at": UPDATED_AT,
            "content": content,
            "selected_artifact": material_id,
            "material_ids": material_id_closure(content, material_id),
        }
        validate_material_closure(new_revision)
        work["saved_revisions"].append(new_revision)
        state["state"]["materials"] = [item for item in state["state"]["materials"] if item["material_id"] != material_id]
        state["state"]["materials"].append(copy.deepcopy(self.materials.get(material_id, {
            "material_id": material_id,
            "sha256": artifact_ref["artifact_sha256"],
            "media_type": "image",
            "label": "generated.png",
            "availability": "available",
        })))
        state["revision"] += 1
        state["updated_at"] = UPDATED_AT
        self.image_state = state

    def observe_queue(self) -> dict[str, str]:
        self.observer_reads += 1
        owned = {j["provider"]["prompt_id"]: j["state"] for j in self.jobs.values() if j["provider"]["prompt_id"]}
        return {
            prompt: state for prompt, state in owned.items()
            if prompt in (self.provider.queue or []) or state in ("running", "ready")
        }

    def restart(self) -> "ProducerModel":
        other = ProducerModel(self.provider)
        other.jobs = copy.deepcopy(self.jobs)
        other.operations = copy.deepcopy(self.operations)
        other.objects = dict(self.objects)
        other.owner = copy.deepcopy(self.owner)
        other.revision_files = copy.deepcopy(self.revision_files)
        other.materials = copy.deepcopy(self.materials)
        other.result_blobs = dict(self.result_blobs)
        other._staged = dict(self._staged)
        other.publication_markers = copy.deepcopy(self.publication_markers)
        other.quarantine_records = copy.deepcopy(self.quarantine_records)
        other.quarantine_payloads = dict(self.quarantine_payloads)
        other.image_state = copy.deepcopy(self.image_state)
        other.publication_fault = self.publication_fault
        other.observer_reads = self.observer_reads
        other.restart_seam = None
        return other


def generated_artifact(job: dict[str, Any]) -> dict[str, Any]:
    if job.get("state") != "published" or not job.get("artifact"):
        raise ContractError("artifact-not-published")
    a = job["artifact"]
    ref = {
        "schema": "studio.image-artifact-ref/2",
        "material_id": a["material_id"],
        "origin": "generated",
        "producer_job_id": job["image_producer_job_id"],
        "producer_job_schema": "studio.image-producer-job/1",
        "request_snapshot_sha256": job["request_snapshot_sha256"],
        "artifact_sha256": a["artifact_sha256"],
        "format": "png",
        "mime_type": "image/png",
        "byte_size": a["byte_size"],
        "width": a["width"],
        "height": a["height"],
        "artifact_version": 1,
    }
    return validate_artifact_ref(ref)
