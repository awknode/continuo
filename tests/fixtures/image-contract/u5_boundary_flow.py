"""Small NONPRODUCTION /2 wire-boundary model for the U5 new-reference branch.

This is deliberately not a service, persistence layer, lifecycle registry, or
production validator.  Every public method below accepts the same dictionaries
that the closed /2 wire carries and returns a wire response.  State that is
retained is limited to immutable session evidence, retained receipt evidence,
and one receipt-floor watermark so the checker can exercise the boundary.
"""
from __future__ import annotations

import copy
import hashlib
import hmac
import json
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Callable

from jsonschema import Draft202012Validator

V2_SCHEMA = "studio.image-operation/2"
V2_BRANCH = "new_reference/1"
V2_KIND = "film_image_adopt_new_reference"
SYNTHETIC_KEY = b"nonproduction-v2-synthetic-key"
ISSUED_AT = "2026-09-08T10:02:00Z"


def canonical(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("utf-8")


def sha(value: Any) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()


def iso(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def owner_scope(project_id: str) -> str:
    return f"film_owner:{project_id}"


def validate_wire(value: Any, schema: dict[str, Any], label: str) -> None:
    errors = sorted(Draft202012Validator(schema).iter_errors(value),
                    key=lambda error: list(error.absolute_path))
    if errors:
        raise AssertionError(f"{label}: {errors[0].message} at {list(errors[0].absolute_path)}")


@dataclass(frozen=True)
class CurrentOwnerAccess:
    """Independent current authorization, separate from frozen session data."""

    project_id: str
    session_id: str
    authorized: bool = True

    @property
    def owner_scope(self) -> str:
        return owner_scope(self.project_id) if self.authorized else ""


@dataclass
class CaseLedger:
    counts: dict[str, int]

    def __init__(self) -> None:
        self.counts = {}

    def passed(self, name: str) -> None:
        self.counts[name] = self.counts.get(name, 0) + 1

    @property
    def total(self) -> int:
        return sum(self.counts.values())


class NewReferenceWireBoundary:
    """Callable in-memory boundary with independent owner/session evidence."""

    def __init__(self, operation_schema: dict[str, Any], binding_schema: dict[str, Any],
                 bindings_template: dict[str, Any], snapshot: dict[str, Any],
                 revision: int | None, bindings: list[dict[str, Any]] | None = None) -> None:
        self.operation_schema = operation_schema
        self.binding_schema = binding_schema
        self.bindings_template = copy.deepcopy(bindings_template)
        self.snapshot = copy.deepcopy(snapshot)
        self.revision = revision
        self.bindings = copy.deepcopy(bindings or [])
        self.source_context_id = "imgctx_" + "a" * 32
        self.takes = ["take-historical-1"]
        self.image_state = b"image-state-before"
        material_ids = [item["material_id"] for item in snapshot["materials"]]
        self.material_authority = {material_id: next(
            item["sha256"] for item in snapshot["materials"]
            if item["material_id"] == material_id) for material_id in material_ids}
        self.source_bytes_available = True
        self.sessions: dict[str, dict[str, Any]] = {}
        self.receipts: dict[str, dict[str, Any]] = {}
        self.receipt_floor = -1
        self._next_identity = 1

    def cas(self) -> int:
        return 0 if self.revision is None else self.revision

    def state_snapshot(self) -> tuple[Any, ...]:
        """Only mutable state relevant to the no-write assertions."""
        return (self.revision, copy.deepcopy(self.bindings), list(self.takes),
                self.image_state, copy.deepcopy(self.receipts), self.receipt_floor)

    @staticmethod
    def unassigned_target(project_id: str) -> dict[str, Any]:
        return {"scope_kind": "film_binding_new_reference", "project_id": project_id,
                "binding_id": None, "film_reference_id": None}

    @staticmethod
    def _assigned_target(project_id: str, number: int) -> dict[str, Any]:
        return {"scope_kind": "film_binding", "project_id": project_id,
                "binding_id": "imgbind_" + format(number, "032x"),
                "film_reference_id": "filmref_" + format(number, "032x")}

    def _new_error(self, operation_kind: str, project_id: str, reason: str,
                   *, target_scope: dict[str, Any] | None = None,
                   operation_id: str | None = None,
                   owner: str | None = None) -> dict[str, Any]:
        status_by_reason = {
            "image_operation_conflict": "conflict",
            "image_conflict": "conflict",
            "image_preview_expired": "expired",
            "image_operation_expired": "expired",
            "image_operation_no_effect": "no_effect",
            "image_preview_cancelled": "no_effect",
            "image_preview_consumed": "no_effect",
            "image_wrong_session": "failed",
            "image_source_unavailable": "failed",
            "image_authorization_denied": "failed",
            "image_operation_not_yet_valid": "failed",
            "image_capacity": "no_effect",
        }
        response = {
            "schema": V2_SCHEMA,
            "kind": "image_operation_error",
            "branch_version": V2_BRANCH,
            "owner_scope": owner or owner_scope(project_id),
            "operation_kind": V2_KIND if operation_kind in {
                "image_prepare_operation", V2_KIND} else operation_kind,
            "status": status_by_reason[reason],
            "reason_code": reason,
            "operation_id": operation_id,
            "target_scope": copy.deepcopy(target_scope or self.unassigned_target(project_id)),
        }
        validate_wire(response, self.operation_schema, "generated /2 error")
        return response

    def _access_error(self, access: CurrentOwnerAccess, project_id: str,
                      operation_kind: str, target_scope: dict[str, Any] | None = None,
                      operation_id: str | None = None) -> dict[str, Any] | None:
        if not isinstance(access, CurrentOwnerAccess) or not access.authorized:
            return self._new_error(operation_kind, project_id,
                                   "image_authorization_denied",
                                   target_scope=target_scope, operation_id=operation_id)
        expected = owner_scope(project_id)
        if access.owner_scope != expected:
            return self._new_error(operation_kind, project_id,
                                   "image_authorization_denied",
                                   target_scope=target_scope, operation_id=operation_id,
                                   owner=expected)
        return None

    @staticmethod
    def _intent_matches_wire(request: dict[str, Any]) -> bool:
        intent = request.get("operation_intent")
        return (isinstance(intent, dict)
                and request.get("context_id") == intent.get("source_context_id")
                and request.get("target_scope") == intent.get("target_scope")
                and request.get("expected_revision") == intent.get("expected_revision")
                and intent.get("branch_version") == request.get("branch_version"))

    @staticmethod
    def _projection(request: dict[str, Any], payload_sha256: str | None = None) -> dict[str, Any]:
        return {
            "schema": request["schema"],
            "branch_version": request["branch_version"],
            "operation_kind": V2_KIND,
            "owner_scope": request["owner_scope"],
            "expected_revision": request["expected_revision"],
            "target_scope": copy.deepcopy(request["target_scope"]),
            "operation_intent": copy.deepcopy(request["operation_intent"]),
            "payload_sha256": payload_sha256 or sha(request["payload"]),
            "issued_at": request["issued_at"],
        }

    @staticmethod
    def derive(projection: dict[str, Any]) -> str:
        seconds = int(iso(projection["issued_at"]).timestamp())
        digest = hmac.new(SYNTHETIC_KEY, canonical(projection), hashlib.sha256).hexdigest()[:16]
        return f"imgop_{seconds:016x}{digest}"

    def _server_record(self, token: str) -> dict[str, Any] | None:
        record = self.sessions.get(token)
        return None if record is None else record

    def preview(self, request: dict[str, Any], access: CurrentOwnerAccess) -> dict[str, Any]:
        validate_wire(request, self.operation_schema, "preview wire request")
        project_id = request["target_scope"]["project_id"]
        denied = self._access_error(access, project_id, request["kind"], request["target_scope"])
        if denied is not None:
            return denied
        if request["expected_revision"] != self.cas():
            return self._new_error(request["kind"], project_id, "image_conflict",
                                   target_scope=request["target_scope"])
        if not self.source_bytes_available:
            return self._new_error(request["kind"], project_id, "image_source_unavailable",
                                   target_scope=request["target_scope"])
        expected_ids = (self.snapshot["revision"]["work_id"],
                        self.snapshot["revision"]["revision_id"])
        if (request["source_context_id"] != self.source_context_id
                or request["source_work_id"] != expected_ids[0]
                or request["source_revision_id"] != expected_ids[1]):
            return self._new_error(request["kind"], project_id, "image_source_unavailable",
                                   target_scope=request["target_scope"])
        for existing in self.sessions.values():
            if (existing["session_id"] == access.session_id
                    and existing["request"] == request
                    and existing["state"] == "open"):
                return copy.deepcopy(existing["response"])
        number = self._next_identity
        self._next_identity += 1
        target = self._assigned_target(project_id, number)
        snapshot_sha256 = sha(self.snapshot)
        intent = {
            "branch_version": V2_BRANCH,
            "target_scope": copy.deepcopy(target),
            "expected_revision": request["expected_revision"],
            "label": request["label"],
            "source_context_id": request["source_context_id"],
            "source_work_id": request["source_work_id"],
            "source_revision_id": request["source_revision_id"],
            "snapshot_sha256": snapshot_sha256,
        }
        expires_at = (iso(ISSUED_AT) + timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ")
        response = {
            "schema": V2_SCHEMA,
            "kind": "film_image_preview_new_reference_ready",
            "branch_version": V2_BRANCH,
            "owner_scope": owner_scope(project_id),
            "expected_revision": request["expected_revision"],
            "target_scope": copy.deepcopy(target),
            "operation_intent": intent,
            "preview_token": "C" * 42 + format(number, "x"),
            "expires_at": expires_at,
            "label": request["label"],
            "source_context_id": request["source_context_id"],
            "source_work_id": request["source_work_id"],
            "source_revision_id": request["source_revision_id"],
            "snapshot_sha256": snapshot_sha256,
            "snapshot": copy.deepcopy(self.snapshot),
        }
        validate_wire(response, self.operation_schema, "preview wire response")
        self.sessions[response["preview_token"]] = {
            "request": copy.deepcopy(request),
            "response": copy.deepcopy(response),
            "session_id": access.session_id,
            "owner_scope": owner_scope(project_id),
            "state": "open",
        }
        return copy.deepcopy(response)

    @staticmethod
    def prepare_request(preview: dict[str, Any]) -> dict[str, Any]:
        payload = {"preview_token": preview["preview_token"]}
        return {
            "schema": V2_SCHEMA,
            "kind": "image_prepare_operation",
            "branch_version": V2_BRANCH,
            "owner_scope": preview["owner_scope"],
            "context_id": preview["source_context_id"],
            "target_kind": V2_KIND,
            "expected_revision": preview["expected_revision"],
            "target_scope": copy.deepcopy(preview["target_scope"]),
            "operation_intent": copy.deepcopy(preview["operation_intent"]),
            "payload": payload,
        }

    def prepare(self, request: dict[str, Any], access: CurrentOwnerAccess) -> dict[str, Any]:
        project_id = request.get("target_scope", {}).get("project_id", "prj_" + "0" * 32)
        denied = self._access_error(access, project_id, request.get("kind", V2_KIND),
                                    request.get("target_scope"))
        if denied is not None:
            return denied
        try:
            validate_wire(request, self.operation_schema, "prepare wire request")
        except AssertionError:
            return self._new_error("image_prepare_operation", project_id,
                                   "image_operation_conflict",
                                   target_scope=request.get("target_scope"))
        if not self._intent_matches_wire(request):
            return self._new_error(request["target_kind"], project_id,
                                   "image_operation_conflict", target_scope=request["target_scope"])
        record = self._server_record(request["payload"]["preview_token"])
        if record is None:
            reason = "image_preview_expired"
        elif record["session_id"] != access.session_id:
            reason = "image_wrong_session"
        elif record["state"] == "cancelled":
            reason = "image_preview_cancelled"
        elif record["state"] == "consumed":
            reason = "image_preview_consumed"
        else:
            reason = "image_operation_conflict"
        if (record is None or record["state"] != "open"
                or record["owner_scope"] != access.owner_scope
                or record["session_id"] != access.session_id
                or record["response"]["target_scope"] != request["target_scope"]
                or record["response"]["operation_intent"] != request["operation_intent"]):
            return self._new_error(request["target_kind"], project_id,
                                   reason, target_scope=request["target_scope"])
        payload_hash = sha(request["payload"])
        execute_shape = {**request, "kind": V2_KIND, "operation_id": "imgop_" + "0" * 32,
                         "issued_at": ISSUED_AT}
        projection = self._projection(execute_shape, payload_hash)
        operation_id = self.derive(projection)
        response = {
            "schema": V2_SCHEMA,
            "kind": "image_operation_prepared",
            "branch_version": V2_BRANCH,
            "owner_scope": request["owner_scope"],
            "context_id": request["context_id"],
            "target_kind": V2_KIND,
            "operation_id": operation_id,
            "issued_at": ISSUED_AT,
            "expires_at": (iso(ISSUED_AT) + timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "expected_revision": request["expected_revision"],
            "target_scope": copy.deepcopy(request["target_scope"]),
            "operation_intent": copy.deepcopy(request["operation_intent"]),
            "payload_sha256": payload_hash,
        }
        validate_wire(response, self.operation_schema, "prepared wire response")
        return response

    @staticmethod
    def execute_request(prepare_request: dict[str, Any], prepared: dict[str, Any]) -> dict[str, Any]:
        return {
            **{key: copy.deepcopy(prepare_request[key]) for key in (
                "schema", "branch_version", "owner_scope", "context_id",
                "expected_revision", "target_scope", "operation_intent", "payload")},
            "kind": V2_KIND,
            "operation_id": prepared["operation_id"],
            "issued_at": prepared["issued_at"],
        }

    def _receipt(self, server: dict[str, Any], execute: dict[str, Any],
                 operation_id: str, committed_revision: int) -> dict[str, Any]:
        payload_hash = sha(execute["payload"])
        adoption_id = "imgadopt_" + operation_id[-32:]
        adoption = {
            "adoption_id": adoption_id,
            "source_context_id": server["source_context_id"],
            "source_work_id": server["source_work_id"],
            "source_revision_id": server["source_revision_id"],
            "snapshot": copy.deepcopy(server["snapshot"]),
            "adopted_at": ISSUED_AT,
            "operation_id": operation_id,
        }
        binding = {
            "binding_id": server["target_scope"]["binding_id"],
            "label": server["label"],
            "film_reference_id": server["target_scope"]["film_reference_id"],
            "active_adoption_id": adoption_id,
            "adoptions": [adoption],
        }
        receipt = {
            "schema": V2_SCHEMA,
            "kind": "image_operation_receipt",
            "branch_version": V2_BRANCH,
            "owner_scope": server["owner_scope"],
            "operation_id": operation_id,
            "operation_kind": V2_KIND,
            "issued_at": execute["issued_at"],
            "expires_at": (iso(execute["issued_at"]) + timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "payload_sha256": payload_hash,
            "expected_revision": execute["expected_revision"],
            "target_scope": copy.deepcopy(server["target_scope"]),
            "operation_intent": copy.deepcopy(server["operation_intent"]),
            "status": "committed",
            "committed_revision": committed_revision,
            "result": {
                "context_id": server["source_context_id"],
                "work_id": server["source_work_id"],
                "revision_id": server["source_revision_id"],
                "material_id": None,
                "binding_id": server["target_scope"]["binding_id"],
                "adoption_id": adoption_id,
            },
        }
        return receipt, binding

    def _binding_envelope(self, revision: int, bindings: list[dict[str, Any]]) -> dict[str, Any]:
        envelope = copy.deepcopy(self.bindings_template)
        envelope["revision"] = revision
        envelope["state"]["bindings"] = copy.deepcopy(bindings)
        envelope["state"]["receipts"] = []
        return envelope

    def execute(self, request: dict[str, Any], access: CurrentOwnerAccess) -> dict[str, Any]:
        project_id = request.get("target_scope", {}).get("project_id", "prj_" + "0" * 32)
        operation_id = request.get("operation_id")
        denied = self._access_error(access, project_id, request.get("kind", V2_KIND),
                                    request.get("target_scope"), operation_id)
        if denied is not None:
            return denied
        if not isinstance(operation_id, str):
            return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                   target_scope=request.get("target_scope"), operation_id=None)
        try:
            projection = self._projection(request)
        except (KeyError, TypeError):
            return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                   target_scope=request.get("target_scope"), operation_id=operation_id)
        retained = self.receipts.get(operation_id)
        if retained is not None:
            if (projection != retained["projection"]
                    or not self._intent_matches_wire(request)
                    or request.get("kind") != V2_KIND):
                return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                       target_scope=request.get("target_scope"), operation_id=operation_id)
            return copy.deepcopy(retained["receipt"])
        try:
            validate_wire(request, self.operation_schema, "execute wire request")
        except AssertionError:
            return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                   target_scope=request.get("target_scope"), operation_id=operation_id)
        if not self._intent_matches_wire(request):
            return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        if self.derive(projection) != operation_id:
            return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        record = self._server_record(request["payload"]["preview_token"])
        if record is None:
            return self._new_error(V2_KIND, project_id, "image_preview_expired",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        if record["owner_scope"] != access.owner_scope or record["session_id"] != access.session_id:
            return self._new_error(V2_KIND, project_id, "image_wrong_session",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        server = record["response"]
        frozen = ("schema", "branch_version", "owner_scope", "expected_revision",
                  "target_scope", "operation_intent", "context_id")
        if any(request[field] != (server["source_context_id"] if field == "context_id" else server[field])
               for field in frozen):
            return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        if request["payload"] != {"preview_token": server["preview_token"]}:
            return self._new_error(V2_KIND, project_id, "image_operation_conflict",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        if self.cas() != server["expected_revision"]:
            return self._new_error(V2_KIND, project_id, "image_conflict",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        if (not self.source_bytes_available or any(
                item["availability"] != "available"
                or self.material_authority.get(item["material_id"]) != item["sha256"]
                for item in server["snapshot"]["materials"])):
            return self._new_error(V2_KIND, project_id, "image_source_unavailable",
                                   target_scope=request["target_scope"], operation_id=operation_id)
        committed_revision = self.cas() + 1
        receipt, binding = self._receipt(server, request, operation_id, committed_revision)
        candidate_bindings = [*self.bindings, binding]
        validate_wire(receipt, self.operation_schema, "receipt wire response")
        validate_wire(self._binding_envelope(committed_revision, candidate_bindings),
                      self.binding_schema, "published Binding envelope")
        projection = copy.deepcopy(projection)
        self.bindings = candidate_bindings
        self.revision = committed_revision
        self.receipts[operation_id] = {"projection": projection,
                                       "receipt": copy.deepcopy(receipt)}
        record["state"] = "consumed"
        return receipt

    @staticmethod
    def status_request(execute: dict[str, Any]) -> dict[str, Any]:
        return {"schema": V2_SCHEMA, "kind": "image_operation_status",
                "branch_version": V2_BRANCH, "owner_scope": execute["owner_scope"],
                "operation_id": execute["operation_id"], "operation_kind": V2_KIND}

    def status(self, request: dict[str, Any], access: CurrentOwnerAccess) -> dict[str, Any]:
        project_id = request.get("owner_scope", "film_owner:prj_" + "0" * 32).removeprefix("film_owner:")
        denied = self._access_error(access, project_id, request.get("operation_kind", V2_KIND))
        if denied is not None:
            return denied
        validate_wire(request, self.operation_schema, "status wire request")
        retained = self.receipts.get(request["operation_id"])
        if retained is not None:
            if retained["projection"]["owner_scope"] != access.owner_scope:
                return self._new_error(V2_KIND, project_id, "image_authorization_denied",
                                       operation_id=request["operation_id"])
            response = {"schema": V2_SCHEMA, "kind": "image_operation_status_result",
                        "branch_version": V2_BRANCH, "owner_scope": access.owner_scope,
                        "operation_id": request["operation_id"], "operation_kind": V2_KIND,
                        "status": "committed", "reason_code": None,
                        "receipt": copy.deepcopy(retained["receipt"])}
            validate_wire(response, self.operation_schema, "committed status wire response")
            return response
        second_start = len("imgop_")
        issued_second = int(request["operation_id"][second_start:second_start + 16], 16)
        status = "expired" if issued_second <= self.receipt_floor else "unknown"
        reason = "image_operation_expired" if status == "expired" else "image_operation_unknown"
        response = {"schema": V2_SCHEMA, "kind": "image_operation_status_result",
                    "branch_version": V2_BRANCH, "owner_scope": access.owner_scope,
                    "operation_id": request["operation_id"], "operation_kind": V2_KIND,
                    "status": status, "reason_code": reason, "receipt": None}
        validate_wire(response, self.operation_schema, "absent status wire response")
        return response

    @staticmethod
    def cancel_request(preview: dict[str, Any]) -> dict[str, Any]:
        return {"schema": V2_SCHEMA, "kind": "film_image_preview_cancel",
                "branch_version": V2_BRANCH, "owner_scope": preview["owner_scope"],
                "expected_revision": preview["expected_revision"],
                "target_scope": copy.deepcopy(preview["target_scope"]),
                "operation_intent": copy.deepcopy(preview["operation_intent"]),
                "preview_token": preview["preview_token"]}

    def cancel(self, request: dict[str, Any], access: CurrentOwnerAccess) -> dict[str, Any]:
        project_id = request.get("target_scope", {}).get("project_id", "prj_" + "0" * 32)
        denied = self._access_error(access, project_id, request.get("kind", V2_KIND),
                                    request.get("target_scope"))
        if denied is not None:
            return denied
        try:
            validate_wire(request, self.operation_schema, "cancel wire request")
        except AssertionError:
            return self._new_error("film_image_preview_cancel", project_id,
                                   "image_operation_conflict", target_scope=request.get("target_scope"))
        record = self._server_record(request["preview_token"])
        if record is None:
            return self._new_error("film_image_preview_cancel", project_id,
                                   "image_preview_expired", target_scope=request["target_scope"])
        if record["session_id"] != access.session_id:
            return self._new_error("film_image_preview_cancel", project_id,
                                   "image_wrong_session", target_scope=request["target_scope"])
        server = record["response"]
        if (record["state"] != "open" or request["owner_scope"] != server["owner_scope"]
                or request["target_scope"] != server["target_scope"]
                or request["expected_revision"] != server["expected_revision"]
                or request["operation_intent"] != server["operation_intent"]
                or request["preview_token"] != server["preview_token"]):
            reason = "image_preview_consumed" if record["state"] == "consumed" else "image_operation_conflict"
            return self._new_error("film_image_preview_cancel", project_id, reason,
                                   target_scope=request["target_scope"])
        response = {"schema": V2_SCHEMA, "kind": "film_image_preview_cancelled",
                    "branch_version": V2_BRANCH, "owner_scope": server["owner_scope"],
                    "expected_revision": server["expected_revision"],
                    "target_scope": copy.deepcopy(server["target_scope"]),
                    "operation_intent": copy.deepcopy(server["operation_intent"]),
                    "preview_token": server["preview_token"], "status": "cancelled",
                    "writes": False}
        validate_wire(response, self.operation_schema, "cancel wire response")
        record["state"] = "cancelled"
        return response

    def restart(self) -> "NewReferenceWireBoundary":
        restarted = NewReferenceWireBoundary(
            self.operation_schema, self.binding_schema, self.bindings_template,
            self.snapshot, self.revision, self.bindings)
        restarted.receipts = copy.deepcopy(self.receipts)
        restarted.receipt_floor = self.receipt_floor
        restarted.source_bytes_available = self.source_bytes_available
        restarted.material_authority = copy.deepcopy(self.material_authority)
        restarted._next_identity = self._next_identity
        return restarted

    def external_change(self) -> None:
        self.bindings.append({"binding_id": "imgbind_" + "f" * 32})
        self.revision = self.cas() + 1

    def reopen(self, binding_id: str) -> dict[str, Any]:
        binding = next(item for item in self.bindings if item["binding_id"] == binding_id)
        return {"binding": copy.deepcopy(binding),
                "snapshot": copy.deepcopy(binding["adoptions"][0]["snapshot"]),
                "availability": "available" if self.source_bytes_available else "missing",
                "use_allowed": self.source_bytes_available}


def build_snapshot() -> dict[str, Any]:
    context = "imgctx_" + "a" * 32
    work = "imgwork_" + "b" * 32
    revision_id = "imgrev_" + "e" * 32
    material = "imgmat_" + "d" * 32
    intent = "A quiet portrait at dawn."
    return {"revision": {"revision_id": revision_id, "work_id": work,
                          "parent_revision_id": None, "saved_at": "2026-09-08T09:59:00Z",
                          "content": {"intent": intent,
                                      "intent_sha256": hashlib.sha256(intent.encode()).hexdigest(),
                                      "notes": "Keep the face natural.", "references": [],
                                      "alternatives": []}, "selected_artifact": material,
                          "material_ids": [material]},
            "materials": [{"material_id": material, "sha256": "1" * 64,
                           "media_type": "image", "label": "dawn reference.png",
                           "availability": "available"}]}


def run_new_reference_flow(operation_schema: dict[str, Any], binding_schema: dict[str, Any],
                           bindings_template: dict[str, Any]) -> tuple[int, dict[str, int]]:
    """Execute positive and adversarial cases through the same wire methods."""
    ledger = CaseLedger()
    snapshot = build_snapshot()
    context = "imgctx_" + "a" * 32
    work = "imgwork_" + "b" * 32
    revision_id = "imgrev_" + "e" * 32
    project = "prj_" + "9" * 32
    owner = CurrentOwnerAccess(project, "session-owner-A")
    foreign = CurrentOwnerAccess("prj_" + "8" * 32, "session-foreign")
    template = copy.deepcopy(bindings_template)

    for label, current_revision, existing in (("absent", None, []), ("empty", 1, []),
                                               ("nonempty", 2, copy.deepcopy(template["state"]["bindings"]))):
        flow = NewReferenceWireBoundary(operation_schema, binding_schema, template,
                                        snapshot, current_revision, existing)
        request = {"schema": V2_SCHEMA, "kind": "film_image_preview_new_reference",
                   "branch_version": V2_BRANCH, "expected_revision": flow.cas(),
                   "target_scope": flow.unassigned_target(project),
                   "label": "Dawn portrait reference", "source_context_id": context,
                   "source_work_id": work, "source_revision_id": revision_id}
        before = flow.state_snapshot()
        preview = flow.preview(request, owner)
        if preview.get("kind") != "film_image_preview_new_reference_ready":
            raise AssertionError(f"{label}: preview failed: {preview}")
        if flow.state_snapshot() != before:
            raise AssertionError(f"{label}: preview wrote state")
        ledger.passed(f"stores.{label}.preview_no_write")
        if flow.preview(copy.deepcopy(request), owner) != preview:
            raise AssertionError(f"{label}: identical preview did not deduplicate")
        ledger.passed(f"stores.{label}.preview_dedup")
        prepare_request = flow.prepare_request(preview)
        prepared_before = flow.state_snapshot()
        prepared = flow.prepare(prepare_request, owner)
        if prepared.get("kind") != "image_operation_prepared" or flow.state_snapshot() != prepared_before:
            raise AssertionError(f"{label}: prepare was not read-only")
        ledger.passed(f"stores.{label}.prepare_read_only")
        execute = flow.execute_request(prepare_request, prepared)
        if execute["context_id"] != execute["operation_intent"]["source_context_id"]:
            raise AssertionError(f"{label}: context/intent mismatch")
        receipt = flow.execute(execute, owner)
        if receipt.get("status") != "committed":
            raise AssertionError(f"{label}: execute failed: {receipt}")
        if flow.revision != flow.cas() or flow.revision != (current_revision or 0) + 1:
            raise AssertionError(f"{label}: CAS publication mismatch")
        if not any(item["binding_id"] == preview["target_scope"]["binding_id"]
                   for item in flow.bindings):
            raise AssertionError(f"{label}: Binding was not published")
        ledger.passed(f"stores.{label}.execute_binding")
        committed_count = len(flow.bindings)
        retained = flow.execute(copy.deepcopy(execute), owner)
        if retained != receipt or len(flow.bindings) != committed_count:
            raise AssertionError(f"{label}: retained retry changed result/state")
        ledger.passed(f"stores.{label}.retained_retry")
        status = flow.status(flow.status_request(execute), owner)
        if status["status"] != "committed" or status["reason_code"] is not None or status["receipt"] != receipt:
            raise AssertionError(f"{label}: retained status was not exact")
        ledger.passed(f"stores.{label}.retained_status")
        if label == "absent":
            successful = flow
            successful_preview = preview
            successful_execute = execute
            successful_receipt = receipt
            successful_owner = owner
            successful_prepare = prepare_request
            successful_prepared = prepared

    # Same session, different intent gets a different assigned target; identical
    # wire input replays the exact preview and token.
    intent_flow = NewReferenceWireBoundary(operation_schema, binding_schema, template,
                                           snapshot, 1, [])
    intent_request = {**request, "expected_revision": 1}
    intent_a = intent_flow.preview({**intent_request, "label": "Dawn portrait reference"}, owner)
    intent_a_replay = intent_flow.preview({**intent_request, "label": "Dawn portrait reference"}, owner)
    intent_b = intent_flow.preview({**intent_request, "label": "Evening portrait reference"}, owner)
    if (intent_a["target_scope"] != intent_a_replay["target_scope"]
            or intent_a["preview_token"] != intent_a_replay["preview_token"]
            or intent_a["target_scope"] == intent_b["target_scope"]):
        raise AssertionError("distinct intent/dedup behavior changed")
    ledger.passed("preview.distinct_intent_vs_dedup")

    missing_flow = NewReferenceWireBoundary(operation_schema, binding_schema, template,
                                            snapshot, 1, [])
    missing_flow.source_bytes_available = False
    missing_request = {**request, "expected_revision": 1}
    missing_before = missing_flow.state_snapshot()
    missing = missing_flow.preview(missing_request, owner)
    if missing.get("reason_code") != "image_source_unavailable" or missing_flow.state_snapshot() != missing_before:
        raise AssertionError("missing source preview was not a no-write failure")
    ledger.passed("preview.missing_source_no_write")

    stale_flow = NewReferenceWireBoundary(operation_schema, binding_schema, template,
                                          snapshot, 1, [])
    stale_preview = stale_flow.preview(missing_request, owner)
    stale_prepare_request = stale_flow.prepare_request(stale_preview)
    stale_prepared = stale_flow.prepare(stale_prepare_request, owner)
    stale_execute = stale_flow.execute_request(stale_prepare_request, stale_prepared)
    stale_flow.external_change()
    stale_before = (stale_flow.revision, copy.deepcopy(stale_flow.bindings))
    stale_result = stale_flow.execute(stale_execute, owner)
    if (stale_result.get("reason_code") != "image_conflict"
            or (stale_flow.revision, stale_flow.bindings) != stale_before):
        raise AssertionError("stale CAS created a reference")
    ledger.passed("execute.stale_cas_no_write")

    material_flow = NewReferenceWireBoundary(operation_schema, binding_schema, template,
                                             snapshot, 1, [])
    material_preview = material_flow.preview(missing_request, owner)
    material_prepare_request = material_flow.prepare_request(material_preview)
    material_prepared = material_flow.prepare(material_prepare_request, owner)
    material_execute = material_flow.execute_request(material_prepare_request, material_prepared)
    altered_intent_execute = copy.deepcopy(material_execute)
    altered_intent_execute["operation_intent"]["snapshot_sha256"] = "2" * 64
    if material_flow.execute(altered_intent_execute, owner).get("reason_code") != "image_operation_conflict":
        raise AssertionError("caller snapshot/material identity mutation was accepted")
    ledger.passed("mutations.execute_snapshot_hash")
    material_flow.material_authority["imgmat_" + "d" * 32] = "2" * 64
    material_before = (material_flow.revision, copy.deepcopy(material_flow.bindings))
    if (material_flow.execute(material_execute, owner).get("reason_code") != "image_source_unavailable"
            or (material_flow.revision, material_flow.bindings) != material_before):
        raise AssertionError("authoritative material hash failure published state")
    ledger.passed("execute.material_authority_hash_no_write")

    # Caller mutation is sent to the same execute boundary; no clean request is regenerated.
    mutated = copy.deepcopy(successful_execute)
    mutated["payload"]["preview_token"] = "D" * 43
    if successful.execute(mutated, successful_owner)["reason_code"] != "image_operation_conflict":
        raise AssertionError("mutated payload was accepted by execute")
    ledger.passed("mutations.execute_payload_hash")
    for field, changed in (("issued_at", "2026-09-08T10:02:01Z"),
                           ("context_id", "imgctx_" + "f" * 32),
                           ("expected_revision", 99),
                           ("target_scope", {**successful_execute["target_scope"],
                                             "film_reference_id": "filmref_" + "f" * 32}),
                           ("operation_intent", {**successful_execute["operation_intent"],
                                                  "label": "caller mutation"}),
                           ("owner_scope", owner_scope("prj_" + "8" * 32))):
        altered = copy.deepcopy(successful_execute)
        altered[field] = changed
        result = successful.execute(altered, successful_owner)
        if result.get("reason_code") not in {"image_operation_conflict", "image_authorization_denied"}:
            raise AssertionError(f"execute mutation {field} bypassed boundary: {result}")
        ledger.passed(f"mutations.execute_{field}")
    if successful_execute["operation_intent"]["source_context_id"] != context:
        raise AssertionError("canonical intent context changed")
    ledger.passed("identity.context_agrees_with_intent")

    restarted = successful.restart()
    restart_owner = CurrentOwnerAccess(project, "session-owner-restarted")
    if restarted.execute(copy.deepcopy(successful_execute), restart_owner) != successful_receipt:
        raise AssertionError("authorized new-session receipt-first retry failed")
    ledger.passed("restart.new_session_retained_retry")
    foreign_status = restarted.status(restarted.status_request(successful_execute), foreign)
    if foreign_status.get("reason_code") != "image_authorization_denied":
        raise AssertionError(f"foreign owner status exposed result: {foreign_status}")
    ledger.passed("authorization.foreign_status_denied")
    if restarted.execute(copy.deepcopy(successful_execute), foreign).get("reason_code") != "image_authorization_denied":
        raise AssertionError("foreign owner execute was accepted")
    ledger.passed("authorization.foreign_execute_denied")

    unknown_request = restarted.status_request({**successful_execute,
        "operation_id": "imgop_" + "0" * 16 + "a" * 16})
    unknown = restarted.status(unknown_request, restart_owner)
    if unknown["status"] != "unknown" or unknown["reason_code"] != "image_operation_unknown" or unknown["receipt"] is not None:
        raise AssertionError(f"status did not derive unknown from evidence: {unknown}")
    ledger.passed("status.unknown_from_floor")
    restarted.receipt_floor = int(iso(successful_execute["issued_at"]).timestamp())
    expired_request = restarted.status_request({**successful_execute,
        "operation_id": "imgop_" + "0" * 16 + "b" * 16})
    expired = restarted.status(expired_request, restart_owner)
    if expired["status"] != "expired" or expired["reason_code"] != "image_operation_expired" or expired["receipt"] is not None:
        raise AssertionError(f"status did not derive expired from floor: {expired}")
    ledger.passed("status.expired_from_floor")

    cancel_flow = NewReferenceWireBoundary(operation_schema, binding_schema, template,
                                           snapshot, 1, [])
    cancel_request = {"schema": V2_SCHEMA, "kind": "film_image_preview_new_reference",
                      "branch_version": V2_BRANCH, "expected_revision": 1,
                      "target_scope": cancel_flow.unassigned_target(project),
                      "label": "Cancel portrait", "source_context_id": context,
                      "source_work_id": work, "source_revision_id": revision_id}
    cancel_preview = cancel_flow.preview(cancel_request, owner)
    cancel_prepare_request = cancel_flow.prepare_request(cancel_preview)
    cancel_prepare_before = cancel_flow.state_snapshot()
    cancel_prepared = cancel_flow.prepare(cancel_prepare_request, owner)
    if (cancel_prepared.get("kind") != "image_operation_prepared"
            or cancel_flow.state_snapshot() != cancel_prepare_before):
        raise AssertionError("cancel prepare was not stateless")
    cancel_execute = cancel_flow.execute_request(cancel_prepare_request, cancel_prepared)
    cancel_wire = cancel_flow.cancel_request(cancel_preview)
    wrong_cancel = cancel_flow.cancel(copy.deepcopy(cancel_wire),
                                      CurrentOwnerAccess(project, "session-wrong"))
    if wrong_cancel.get("reason_code") != "image_wrong_session":
        raise AssertionError("wrong-session cancel was accepted")
    ledger.passed("cancel.wrong_session_denied")
    if cancel_flow.sessions[cancel_preview["preview_token"]]["state"] != "open":
        raise AssertionError("wrong-session cancel destroyed legitimate token")
    ledger.passed("cancel.wrong_session_preserves_token")
    cancel_before = cancel_flow.state_snapshot()
    cancelled = cancel_flow.cancel(cancel_wire, owner)
    if cancelled["status"] != "cancelled" or cancelled["writes"] is not False:
        raise AssertionError("authorized cancel response was not no-write")
    if cancel_flow.state_snapshot() != cancel_before:
        raise AssertionError("authorized cancel wrote project state")
    ledger.passed("cancel.authorized_no_write")
    cancelled_status = cancel_flow.status(cancel_flow.status_request(cancel_execute), owner)
    if (cancelled_status["status"] != "unknown"
            or cancelled_status["reason_code"] != "image_operation_unknown"
            or cancelled_status["receipt"] is not None
            or len(cancel_flow.bindings) != 0
            or len(cancel_flow.receipts) != 0):
        raise AssertionError(f"cancel status fabricated an outcome: {cancelled_status}")
    ledger.passed("cancel.status_unknown_no_receipt")
    cancelled_prepare = cancel_flow.prepare(cancel_flow.prepare_request(cancel_preview), owner)
    if cancelled_prepare.get("reason_code") != "image_preview_cancelled":
        raise AssertionError("cancelled token remained preparable")
    ledger.passed("cancel.cancelled_token_rejected")

    # Isolated legacy-mutant control: old caller-authoritative code really
    # appends the caller's mutated Binding to a private copy of the store.
    legacy_mutant = copy.deepcopy(successful_preview)
    legacy_mutant["label"] = "MUTATED LABEL"
    legacy_adoption = {
        "adoption_id": "imgadopt_" + "1" * 32,
        "source_context_id": legacy_mutant["source_context_id"],
        "source_work_id": legacy_mutant["source_work_id"],
        "source_revision_id": legacy_mutant["source_revision_id"],
        "snapshot": copy.deepcopy(legacy_mutant["snapshot"]),
        "adopted_at": ISSUED_AT,
        "operation_id": successful_execute["operation_id"],
    }
    legacy_binding = {"binding_id": legacy_mutant["target_scope"]["binding_id"],
                      "label": legacy_mutant["label"],
                      "film_reference_id": legacy_mutant["target_scope"]["film_reference_id"],
                      "active_adoption_id": legacy_adoption["adoption_id"],
                      "adoptions": [legacy_adoption]}
    legacy_store = []
    legacy_store.append(legacy_binding)
    legacy_envelope = copy.deepcopy(template)
    legacy_envelope["revision"] = 1
    legacy_envelope["state"]["bindings"] = copy.deepcopy(legacy_store)
    validate_wire(legacy_envelope, binding_schema, "isolated legacy-mutant publication")
    if len(legacy_store) != 1 or legacy_store[0]["label"] != "MUTATED LABEL":
        raise AssertionError("legacy mutant publication control did not create Binding")
    ledger.passed("negative_control.legacy_mutant_published")
    if successful.execute(copy.deepcopy(successful_execute), successful_owner) != successful_receipt:
        raise AssertionError("repaired boundary did not retain original receipt")
    if successful.execute({**copy.deepcopy(successful_execute),
                           "operation_intent": {**successful_execute["operation_intent"],
                                                "label": "MUTATED LABEL"}}, successful_owner).get("reason_code") != "image_operation_conflict":
        raise AssertionError("repaired boundary accepted equivalent label mutation")
    ledger.passed("negative_control.repaired_mutant_rejected")

    reopened = successful.reopen(successful_preview["target_scope"]["binding_id"])
    if reopened["snapshot"] != successful_preview["snapshot"] or successful.takes != ["take-historical-1"]:
        raise AssertionError("reopen changed immutable snapshot or Take")
    ledger.passed("reopen.immutable_snapshot_take")
    successful.source_bytes_available = False
    unavailable = successful.reopen(successful_preview["target_scope"]["binding_id"])
    if unavailable["snapshot"] != reopened["snapshot"] or unavailable["availability"] != "missing" or unavailable["use_allowed"]:
        raise AssertionError("reopen conflated snapshot with byte availability")
    ledger.passed("reopen.availability_separate")
    if successful_prepare["payload"]["preview_token"] != successful_preview["preview_token"] or successful_prepared["payload_sha256"] != sha(successful_prepare["payload"]):
        raise AssertionError("prepare/execute lost caller wire values")
    ledger.passed("wire.payload_preserved")
    return ledger.total, ledger.counts
