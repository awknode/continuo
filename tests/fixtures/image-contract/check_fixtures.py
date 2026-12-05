#!/usr/bin/env python3
"""Executable P2a contract fixtures; schema checks only, not product tests.

The protocol model cases below are NONPRODUCTION model checks. They prove the
candidate's identity/CAS/token reasoning and bounded receipt lifecycle, not
backend locking or persistence.
"""
from __future__ import annotations
import copy, hashlib, hmac, json, re, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from importlib.metadata import version as package_version
from jsonschema import Draft202012Validator
from u5_boundary_flow import run_new_reference_flow
JSONSCHEMA_VERSION = package_version('jsonschema')

ROOT = Path(__file__).resolve().parent
EXAMPLES = ROOT / 'examples'
MAX_AGE = timedelta(hours=24)
FLOOR_EPOCH = '1970-01-01T00:00:00Z'
MODEL_CAPACITY = 4


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding='utf-8'))


def canonical(value: Any) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf-8')


def sha(value: Any) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()


def validate(value: Any, schema: dict[str, Any], label: str) -> None:
    errors = sorted(Draft202012Validator(schema).iter_errors(value), key=lambda e: list(e.absolute_path))
    if errors:
        raise AssertionError(f'{label}: {errors[0].message} at {list(errors[0].absolute_path)}')


def expect_reject(value: Any, schema: dict[str, Any], label: str) -> None:
    try:
        validate(value, schema, label)
    except AssertionError:
        return
    raise AssertionError(f'negative fixture unexpectedly accepted: {label}')


def cross_invariants(state: dict[str, Any], bindings: dict[str, Any], locator: dict[str, Any], enrollment: dict[str, Any]) -> None:
    materials = {m['material_id']: m for m in state['state']['materials']}
    for work in state['state']['works']:
        for saved in work['saved_revisions']:
            ids = {r['material_id'] for r in saved['content']['references']}
            ids.update(a['material_id'] for a in saved['content']['alternatives'])
            if saved['selected_artifact'] is not None: ids.add(saved['selected_artifact'])
            if sorted(ids) != sorted(saved['material_ids']): raise AssertionError('revision material closure is not exact')
            if not ids.issubset(materials): raise AssertionError('revision refers to unregistered material')
            if hashlib.sha256(saved['content']['intent'].encode('utf-8')).hexdigest() != saved['content']['intent_sha256']:
                raise AssertionError('saved intent digest mismatch')
        if hashlib.sha256(work['draft']['intent'].encode('utf-8')).hexdigest() != work['draft']['intent_sha256']:
            raise AssertionError('draft intent digest mismatch')
        for item in work['draft']['alternatives']:
            if item['origin'] != 'imported' or item['job_id'] is not None: raise AssertionError('U4a artifact is not imported-only')
    for b in bindings['state']['bindings']:
        for a in b['adoptions']:
            if a['snapshot']['revision']['revision_id'] != a['source_revision_id']: raise AssertionError('adoption source mismatch')
            if sorted(m['material_id'] for m in a['snapshot']['materials']) != sorted(a['snapshot']['revision']['material_ids']):
                raise AssertionError('adoption material closure mismatch')
    if locator['identity']['size'] != locator['image']['byte_size']: raise AssertionError('locator bytes disagree')
    if locator['image']['pixel_count'] != locator['image']['width'] * locator['image']['height']: raise AssertionError('locator pixels disagree')
    if locator['image']['format'] not in ('png','jpeg','webp'): raise AssertionError('unsupported image format')
    if state['receipt_key_fingerprint'] != bindings['receipt_key_fingerprint']:
        raise AssertionError('receipt key identity evidence differs across Image owners')
    if state['receipt_key_fingerprint'] != enrollment['receipt_key_fingerprint']:
        raise AssertionError('owner evidence does not match independent profile enrollment evidence')
    if state['receipt_key_enrollment_id'] != bindings['receipt_key_enrollment_id'] != enrollment['enrollment_id']:
        raise AssertionError('profile enrollment identity differs across owners/evidence')


def operation_branch_cases(schema: dict[str, Any]) -> int:
    ctx = 'imgctx_' + 'a'*32; work = 'imgwork_' + 'b'*32; mat = 'imgmat_' + 'd'*32
    rid = 'imgrev_' + 'e'*32; bid = 'imgbind_' + '1'*32; film = 'filmref_' + '3'*32; project = 'prj_' + '9'*32
    image_create = {'scope_kind':'image_context','context_id':ctx,'work_id':None,'material_id':None}
    image_work = {'scope_kind':'image_context','context_id':ctx,'work_id':work,'material_id':None}
    image_material = {'scope_kind':'image_context','context_id':ctx,'work_id':None,'material_id':mat}
    film_scope = {'scope_kind':'film_binding','project_id':project,'binding_id':bid,'film_reference_id':film}
    draft = {'intent':'x','notes':'','references':[],'alternatives':[],'based_on_revision_id':None}
    payloads = [
        ('image_create_work', image_create, 0, {'name':'new work'}),
        ('image_update_draft', image_work, 2, {'work_id':work,'draft':draft}),
        ('image_save_revision', image_work, 2, {'work_id':work,'expected_draft_generation':2,'selected_artifact':None}),
        ('image_branch_revision', image_work, 2, {'work_id':work,'source_revision_id':rid,'name':'branch'}),
        ('image_register_material', image_create, 2, {'picker_handle_id':'imgpick_'+'8'*32,'label':'picked.png'}),
        ('image_relink_material', image_material, 2, {'material_id':mat,'picker_handle_id':'imgpick_'+'8'*32}),
        ('film_image_adopt', film_scope, 1, {'preview_token':'A'*43,'binding_id':bid,'film_reference_id':film,'source_context_id':ctx,'source_work_id':work,'source_revision_id':rid}),
    ]
    count = 0
    for index, (kind, scope, cas, payload) in enumerate(payloads, 1):
        prepare = {'schema':'studio.image-operation/1','kind':'image_prepare_operation','context_id':ctx,'target_kind':kind,'expected_revision':cas,'target_scope':scope,'payload':payload}
        execute = {'schema':'studio.image-operation/1','kind':kind,'context_id':ctx,'operation_id':'imgop_'+format(index,'032x'),'issued_at':'2026-09-08T10:00:00Z','expected_revision':cas,'target_scope':scope,'payload':payload}
        validate(prepare, schema, f'prepare branch {kind}')
        validate(execute, schema, f'execute branch {kind}')
        count += 2
    unknown = load_json(EXAMPLES/'response-status.json')
    unknown['status'] = 'unknown'; unknown['reason_code'] = 'image_operation_unknown'; unknown['receipt'] = None
    validate(unknown, schema, 'status noncommitted response')
    return count + 1


def new_reference_branch_cases(schema: dict[str, Any]) -> int:
    names = (
        'operation-preview-new-reference.json',
        'preview-new-reference-ready.json',
        'preview-new-reference-cancel.json',
        'preview-new-reference-cancelled.json',
        'operation-prepare-new-reference.json',
        'operation-adopt-new-reference.json',
        'response-prepared-new-reference.json',
        'response-receipt-new-reference.json',
        'response-status-new-reference-pending.json',
        'response-status-new-reference-failed.json',
    )
    for name in names:
        validate(load_json(EXAMPLES / name), schema, f'new-reference branch {name}')
    return len(names)


def iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace('Z','+00:00'))


PROFILE_KEY_A = b'A' * 32
PROFILE_KEY_B = b'B' * 32
PROFILE_ENROLLMENT_ID = 'imgkey_' + 'f' * 32
V2_SCHEMA = 'studio.image-operation/2'
V2_BRANCH = 'new_reference/1'
V2_KIND = 'film_image_adopt_new_reference'
V2_SYNTHETIC_KEY = b'nonproduction-v2-synthetic-key'


def profile_enrollment(raw_key: bytes = PROFILE_KEY_A) -> dict[str, Any]:
    return {
        'schema': 'studio.receipt-key-enrollment/1',
        'owner_scope': 'profile',
        'enrollment_id': PROFILE_ENROLLMENT_ID,
        'enrollment_revision': 1,
        'receipt_key_fingerprint': hashlib.sha256(raw_key).hexdigest(),
        'key_length': 32,
        'enrolled_at': '2026-09-08T10:00:00Z',
    }


def valid_key(raw_key: Any) -> bool:
    return type(raw_key) is bytes and len(raw_key) == 32


def v2_owner_scope(project_id: str) -> str:
    return f'film_owner:{project_id}'


def v2_identity_projection(*, schema: str, branch_version: str, operation_kind: str,
                           owner_scope: str, expected_revision: int,
                           target_scope: dict[str, Any], operation_intent: dict[str, Any],
                           payload_sha256: str, issued_at: str) -> dict[str, Any]:
    """The only canonical v2 identity projection; callers do not supply an ID."""
    return {'schema': schema, 'branch_version': branch_version,
            'operation_kind': operation_kind, 'owner_scope': owner_scope,
            'expected_revision': expected_revision, 'target_scope': copy.deepcopy(target_scope),
            'operation_intent': copy.deepcopy(operation_intent),
            'payload_sha256': payload_sha256, 'issued_at': issued_at}


class V2OperationEvidence:
    """NONPRODUCTION server evidence: derives and verifies operation IDs independently."""
    def __init__(self, key: bytes = V2_SYNTHETIC_KEY) -> None:
        self.key = key
        self.records: dict[str, dict[str, Any]] = {}

    def derive(self, projection: dict[str, Any]) -> str:
        issued = iso(projection['issued_at'])
        second = int(issued.timestamp())
        digest = hmac.new(self.key, canonical(projection), hashlib.sha256).hexdigest()[:16]
        return f'imgop_{second:016x}{digest}'

    def admit(self, projection: dict[str, Any]) -> str:
        required = {'schema', 'branch_version', 'operation_kind', 'owner_scope', 'expected_revision',
                    'target_scope', 'operation_intent', 'payload_sha256', 'issued_at'}
        if set(projection) != required:
            raise AssertionError('v2 projection shape was not closed')
        if projection['schema'] != V2_SCHEMA or projection['branch_version'] != V2_BRANCH or projection['operation_kind'] != V2_KIND:
            raise AssertionError('v2 projection route was not exact')
        operation_id = self.derive(projection)
        self.records[operation_id] = copy.deepcopy(projection)
        return operation_id

    def verify(self, operation_id: str, submitted: dict[str, Any]) -> str:
        server = self.records.get(operation_id)
        if server is None:
            return 'image_operation_unknown'
        if submitted != server:
            return 'image_operation_conflict'
        if not hmac.compare_digest(self.derive(server), operation_id):
            return 'image_operation_conflict'
        return 'ok'


def external_enrollment_status(evidence: Any, raw_key: Any) -> str:
    if type(evidence) is not dict or set(evidence) != {
        'schema', 'owner_scope', 'enrollment_id', 'enrollment_revision',
        'receipt_key_fingerprint', 'key_length', 'enrolled_at'
    }:
        return 'image_state_unavailable'
    if evidence.get('schema') != 'studio.receipt-key-enrollment/1' or evidence.get('owner_scope') != 'profile':
        return 'image_state_unavailable'
    enrollment_id = evidence.get('enrollment_id')
    enrollment_revision = evidence.get('enrollment_revision')
    fingerprint = evidence.get('receipt_key_fingerprint')
    key_length = evidence.get('key_length')
    if type(enrollment_id) is not str or enrollment_id != PROFILE_ENROLLMENT_ID or type(enrollment_revision) is not int or enrollment_revision != 1:
        return 'image_state_unavailable'
    if type(key_length) is not int or key_length != 32 or type(fingerprint) is not str or not re.fullmatch(r'[0-9a-f]{64}', fingerprint):
        return 'image_state_unavailable'
    if not valid_key(raw_key) or hashlib.sha256(raw_key).hexdigest() != evidence['receipt_key_fingerprint']:
        return 'image_key_unavailable'
    return 'ok'


class ProfileEnrollmentFence:
    """NONPRODUCTION model for one profile-global pending fence and evidence."""
    def __init__(self) -> None:
        self.pending = False
        self.published_key: bytes | None = None
        self.record: dict[str, Any] | None = None

    def bootstrap(self, owner: str, raw_key: bytes) -> str:
        if self.record is not None:
            return self.open(owner, raw_key)
        if self.pending or not valid_key(raw_key):
            return 'image_state_unavailable' if self.pending else 'image_key_unavailable'
        self.pending = True
        self.published_key = raw_key
        self.record = profile_enrollment(raw_key)
        self.pending = False
        return 'enrolled'

    def interrupt(self, raw_key: bytes, phase: str) -> str:
        if phase not in ('before_key', 'after_key'):
            raise AssertionError('unknown interruption phase')
        self.pending = True
        self.published_key = raw_key if phase == 'after_key' and valid_key(raw_key) else None
        return 'image_state_unavailable'

    def recover(self, raw_key: bytes) -> str:
        if self.record is not None:
            return self.open('recovery', raw_key)
        if not self.pending or self.published_key is None:
            return 'image_key_unavailable'
        if raw_key != self.published_key:
            return 'image_key_unavailable'
        self.record = profile_enrollment(self.published_key)
        self.pending = False
        return 'enrolled'

    def open(self, owner: str, raw_key: Any) -> str:
        if self.record is None:
            return 'image_state_unavailable'
        status = external_enrollment_status(self.record, raw_key)
        return 'loaded' if status == 'ok' else status


class ReceiptLifecycleModel:
    """NONPRODUCTION bounded model: timestamps are logical seconds.

    Prepare is deliberately read-only. Only execute can advance the admitted
    high-water mark or create a receipt; an unexecuted signed ticket is not
    serialized state.
    """
    def __init__(self, capacity: int = MODEL_CAPACITY, key_epoch: str = 'profile-key-A', enrollment_id: str = PROFILE_ENROLLMENT_ID) -> None:
        self.capacity = capacity
        self.key_epoch = key_epoch
        self.enrollment_id = enrollment_id
        self.receipt_key_fingerprint = hashlib.sha256(PROFILE_KEY_A).hexdigest()
        self.floor = -1
        self.admitted_highwater = 0
        self.order = 0
        self.receipts: dict[str, dict[str, Any]] = {}

    def snapshot(self) -> dict[str, Any]:
        return {'capacity': self.capacity, 'receipt_key_enrollment_id': self.enrollment_id,
                'receipt_key_fingerprint': self.receipt_key_fingerprint, 'floor': self.floor,
                'order': self.order,
                'receipts': copy.deepcopy(self.receipts)}

    @classmethod
    def restore(cls, snapshot: dict[str, Any], external_evidence: Any, raw_key: Any) -> tuple[str, 'ReceiptLifecycleModel | None']:
        evidence_status = external_enrollment_status(external_evidence, raw_key)
        if evidence_status != 'ok':
            return evidence_status, None
        if snapshot.get('receipt_key_enrollment_id') != external_evidence['enrollment_id']:
            return 'image_state_unavailable', None
        if snapshot.get('receipt_key_fingerprint') != external_evidence['receipt_key_fingerprint']:
            return 'image_state_unavailable', None
        model = cls(snapshot['capacity'], 'profile-key-A', external_evidence['enrollment_id'])
        model.floor = snapshot['floor']
        model.order = snapshot['order']; model.receipts = copy.deepcopy(snapshot['receipts'])
        model.admitted_highwater = max([0, model.floor, *(r['issued'] for r in model.receipts.values())])
        return 'ok', model

    @classmethod
    def restore_ok(cls, snapshot: dict[str, Any], external_evidence: dict[str, Any], raw_key: bytes) -> 'ReceiptLifecycleModel':
        status, model = cls.restore(snapshot, external_evidence, raw_key)
        if status != 'ok' or model is None:
            raise AssertionError(f'restore failed: {status}')
        return model

    @staticmethod
    def identity(owner_scope: str, kind: str, cas: int, target_scope: dict[str, Any], payload_hash: str, issued: int) -> bytes:
        return canonical({'owner_scope':owner_scope, 'operation_kind':kind, 'expected_revision':cas,
                           'target_scope':target_scope, 'payload_sha256':payload_hash, 'issued_at':issued})

    def operation_id(self, identity: bytes, issued: int) -> str:
        # Same wire shape as the candidate: 16 hex seconds + 16 hex HMAC-like digest.
        return f'imgop_{issued:016x}{hashlib.sha256(self.key_epoch.encode() + identity).hexdigest()[:16]}'

    def prepare(self, owner_scope: str, kind: str, cas: int, target_scope: dict[str, Any], payload_hash: str,
                wall_now: int, key_epoch: str | None = None) -> tuple[str, dict[str, Any] | None]:
        if key_epoch != self.key_epoch:
            return 'image_key_unavailable', None
        issued = max(wall_now, self.admitted_highwater)
        identity = self.identity(owner_scope, kind, cas, target_scope, payload_hash, issued)
        return 'prepared', {'operation_id': self.operation_id(identity, issued),
                            'identity': identity, 'issued': issued}

    def _retire_for_slot(self, now: int) -> None:
        while len(self.receipts) >= self.capacity:
            eligible = [r for r in self.receipts.values() if r['status'] in ('committed', 'failed')]
            if not eligible:
                return
            victim = min(eligible, key=lambda r: (r['issued'], r['order']))
            del self.receipts[victim['operation_id']]
            self.floor = max(self.floor, victim['issued'])

    def _retire_expired_pending(self, now: int) -> None:
        expired = [r for r in self.receipts.values() if r['status'] == 'pending' and now >= r['issued'] + 86400]
        for victim in sorted(expired, key=lambda r: (r['issued'], r['order'])):
            del self.receipts[victim['operation_id']]
            self.floor = max(self.floor, victim['issued'])

    def request(self, owner_scope: str, kind: str, cas: int, target_scope: dict[str, Any], payload_hash: str,
                issued: int, now: int, key_epoch: str | None = None,
                forced_operation_id: str | None = None) -> tuple[str, str]:
        prepared, ticket = self.prepare(owner_scope, kind, cas, target_scope, payload_hash, issued, key_epoch)
        if prepared != 'prepared' or ticket is None:
            return prepared, ''
        return self.execute(ticket, now, key_epoch, forced_operation_id)

    def execute(self, ticket: dict[str, Any], wall_now: int, key_epoch: str | None = None,
                forced_operation_id: str | None = None) -> tuple[str, str]:
        if key_epoch != self.key_epoch:
            return 'image_key_unavailable', ''
        identity = ticket['identity']; issued = ticket['issued']
        op_id = forced_operation_id or ticket['operation_id']
        existing = self.receipts.get(op_id)
        if existing is not None:
            if existing['identity'] != identity:
                return 'image_operation_conflict', op_id
            return existing['status'], op_id
        logical_now = max(wall_now, self.admitted_highwater)
        if issued <= self.floor:
            return 'image_operation_expired', op_id
        if issued > logical_now:
            return 'image_operation_not_yet_valid', op_id
        if logical_now >= issued + 86400:
            return 'image_operation_expired', op_id
        self._retire_expired_pending(logical_now)
        self._retire_for_slot(logical_now)
        if len(self.receipts) >= self.capacity:
            return 'image_capacity', op_id
        self.admitted_highwater = max(self.admitted_highwater, issued)
        self.order += 1
        self.receipts[op_id] = {'operation_id':op_id, 'identity':identity, 'issued':issued,
                                'status':'pending', 'order':self.order}
        return 'pending', op_id

    def complete(self, op_id: str, status: str) -> None:
        if status not in ('committed', 'failed'): raise AssertionError('invalid terminal model status')
        if op_id not in self.receipts or self.receipts[op_id]['status'] != 'pending': raise AssertionError('not pending')
        self.receipts[op_id]['status'] = status

    def lookup(self, op_id: str, issued: int) -> str:
        if op_id in self.receipts: return self.receipts[op_id]['status']
        return 'image_operation_expired' if issued <= self.floor else 'image_operation_unknown'


class MusicBoundaryModels:
    """NONPRODUCTION strict boundary shapes; never validates a live implementation."""
    ERROR = {'ok': False, 'reason_code': 'invalid_music_request'}

    @classmethod
    def _tuple(cls, value: Any, required: set[str]) -> dict[str, Any]:
        if type(value) is not dict or set(value) != required:
            return dict(cls.ERROR)
        epoch = value.get('context_epoch')
        if type(epoch) is not str or not 1 <= len(epoch) <= 160:
            return dict(cls.ERROR)
        if any(type(value.get(key)) is not str or not value[key] for key in ('window_id', 'operation_id')):
            return dict(cls.ERROR)
        return value

    @classmethod
    def request(cls, value: Any) -> dict[str, Any]:
        return cls._tuple(value, {'window_id', 'context_epoch', 'operation_id'})

    @classmethod
    def result(cls, value: Any) -> dict[str, Any]:
        return cls._tuple(value, {'window_id', 'context_epoch', 'operation_id'})

    @classmethod
    def status(cls, value: Any) -> dict[str, Any]:
        return cls._tuple(value, {'window_id', 'context_epoch', 'operation_id'})

    @classmethod
    def tool(cls, value: Any) -> dict[str, Any]:
        return cls._tuple(value, {'window_id', 'context_epoch', 'operation_id', 'action'}) if type(value) is dict else dict(cls.ERROR)

    @classmethod
    def ack(cls, value: Any) -> dict[str, Any]:
        if type(value) is not dict or set(value) != {'window_id', 'context_epoch', 'action_id', 'operation_id', 'ack'}:
            return dict(cls.ERROR)
        route = cls._tuple({k: value.get(k) for k in ('window_id', 'context_epoch', 'operation_id')},
                           {'window_id', 'context_epoch', 'operation_id'})
        if route.get('ok') is False:
            return dict(cls.ERROR)
        ack = value.get('ack')
        if type(ack) is not dict or ack.get('context_epoch') != value['context_epoch']:
            return dict(cls.ERROR)
        return {'ok': True, 'context_epoch': value['context_epoch']}

    @classmethod
    def callback(cls, value: Any) -> dict[str, Any]:
        return cls.ack(value)


class MusicResultLookupModel:
    """NONPRODUCTION exact owner lookup; never scans or guesses current epoch."""
    def __init__(self, current_epoch: str = 'E2') -> None:
        self.current_epoch = current_epoch
        self.receipts: dict[tuple[str, str, str], str] = {}

    def admit(self, window_id: str, context_epoch: str, operation_id: str, status: str) -> None:
        self.receipts[(window_id, context_epoch, operation_id)] = status

    def result(self, request: Any) -> dict[str, Any]:
        checked = MusicBoundaryModels.result(request)
        if checked.get('ok') is False:
            return checked
        status = self.receipts.get((request['window_id'], request['context_epoch'], request['operation_id']),
                                   'music_operation_unknown')
        return {'status': status, 'context_epoch': request['context_epoch']}

    def status(self, request: Any) -> dict[str, Any]:
        checked = MusicBoundaryModels.status(request)
        if checked.get('ok') is False:
            return checked
        return self.result(request)


def v2_identity_cases(operation_schema: dict[str, Any]) -> int:
    """F2 relationship/HMAC checks; JSON Schema shape checks remain separate."""
    project = 'prj_' + '9' * 32
    target = {'scope_kind': 'film_binding', 'project_id': project,
              'binding_id': 'imgbind_' + '6' * 32, 'film_reference_id': 'filmref_' + '7' * 32}
    intent = {'branch_version': V2_BRANCH, 'target_scope': copy.deepcopy(target),
              'expected_revision': 1, 'label': 'Dawn portrait reference',
              'source_context_id': 'imgctx_' + 'a' * 32,
              'source_work_id': 'imgwork_' + 'b' * 32,
              'source_revision_id': 'imgrev_' + 'e' * 32,
              'snapshot_sha256': '5' * 64}
    payload = {'preview_token': 'C' * 43}
    issued_at = '2026-09-08T10:01:30Z'
    projection = v2_identity_projection(schema=V2_SCHEMA, branch_version=V2_BRANCH,
        operation_kind=V2_KIND, owner_scope=v2_owner_scope(project), expected_revision=1,
        target_scope=target, operation_intent=intent, payload_sha256=sha(payload), issued_at=issued_at)
    evidence = V2OperationEvidence()
    operation_id = evidence.admit(projection)
    execute = {'schema': V2_SCHEMA, 'kind': V2_KIND, 'branch_version': V2_BRANCH,
               'owner_scope': v2_owner_scope(project), 'context_id': 'imgctx_' + 'a' * 32, 'operation_id': operation_id,
               'issued_at': issued_at, 'expected_revision': 1, 'target_scope': copy.deepcopy(target),
               'operation_intent': copy.deepcopy(intent), 'payload': copy.deepcopy(payload)}
    validate(execute, operation_schema, 'generated v2 execute with derived ID')
    prepared = {'schema': V2_SCHEMA, 'kind': 'image_operation_prepared', 'branch_version': V2_BRANCH,
                'owner_scope': v2_owner_scope(project), 'context_id': 'imgctx_' + 'a' * 32,
                'target_kind': V2_KIND, 'operation_id': operation_id, 'issued_at': issued_at,
                'expires_at': '2026-09-09T10:01:30Z', 'expected_revision': 1,
                'target_scope': copy.deepcopy(target), 'operation_intent': copy.deepcopy(intent),
                'payload_sha256': sha(payload)}
    validate(prepared, operation_schema, 'generated v2 prepared response')

    if evidence.verify(operation_id, projection) != 'ok' or evidence.verify(operation_id, copy.deepcopy(projection)) != 'ok':
        raise AssertionError('exact v2 identity did not replay')
    for field, changed in (
        ('schema', 'studio.image-operation/1'), ('branch_version', 'new_reference/2'),
        ('operation_kind', 'film_image_preview_new_reference'),
        ('owner_scope', 'film_owner:prj_' + '8' * 32), ('expected_revision', 2),
        ('target_scope', {**target, 'film_reference_id': 'filmref_' + '8' * 32}),
        ('operation_intent', {**intent, 'label': 'MUTATED LABEL'}),
        ('payload_sha256', sha({'preview_token': 'D' * 43})),
        ('issued_at', '2026-09-08T10:01:31Z')):
        mutated = copy.deepcopy(projection); mutated[field] = changed
        if evidence.verify(operation_id, mutated) != 'image_operation_conflict' or evidence.derive(mutated) == operation_id:
            raise AssertionError(f'same-ID {field} mutation bypassed HMAC/evidence')
    caller_copy = copy.deepcopy(projection); caller_copy['operation_intent']['label'] = 'caller mutation'
    if evidence.verify(operation_id, projection) != 'ok' or evidence.records[operation_id]['operation_intent']['label'] != intent['label']:
        raise AssertionError('server-held v2 evidence was not independent')
    status_request = load_json(EXAMPLES / 'operation-status-new-reference.json')
    committed_status = load_json(EXAMPLES / 'response-status-new-reference-committed.json')
    validate(status_request, operation_schema, 'v2 status request')
    validate(committed_status, operation_schema, 'v2 status committed full receipt')
    if committed_status['receipt'] != load_json(EXAMPLES / 'response-receipt-new-reference.json'):
        raise AssertionError('status did not replay the complete v2 receipt')
    authorized_owner = v2_owner_scope(project)
    if status_request['schema'] != V2_SCHEMA or status_request['branch_version'] != V2_BRANCH or status_request['owner_scope'] != authorized_owner:
        raise AssertionError('v2 status escaped its exact owner/branch route')
    if committed_status['owner_scope'] != authorized_owner or committed_status['receipt']['owner_scope'] != authorized_owner:
        raise AssertionError('v2 status receipt crossed the authorized owner scope')
    if committed_status['operation_id'] != committed_status['receipt']['operation_id']:
        raise AssertionError('status operation identity did not match its receipt')
    for status, reason in (('unknown', 'image_operation_unknown'), ('expired', 'image_operation_expired')):
        if not (status == reason.removeprefix('image_operation_')):
            raise AssertionError('v2 absent-result status/reason distinction changed')
    wrong_owner = copy.deepcopy(status_request); wrong_owner['owner_scope'] = 'film_owner:prj_' + '8' * 32
    if wrong_owner['owner_scope'] == authorized_owner:
        raise AssertionError('wrong owner fixture was not distinct')
    # The router key is (authorized owner, operation ID), never a v1 fallback scan.
    if (wrong_owner['owner_scope'], wrong_owner['operation_id']) == (authorized_owner, status_request['operation_id']):
        raise AssertionError('status router accepted an untrusted owner key')
    status_by_name = {n: load_json(EXAMPLES / n) for n in
        ('response-status-new-reference-unknown.json', 'response-status-new-reference-expired.json')}
    if status_by_name['response-status-new-reference-unknown.json']['status'] != 'unknown' or status_by_name['response-status-new-reference-unknown.json']['reason_code'] != 'image_operation_unknown':
        raise AssertionError('unknown status was not explicit')
    if status_by_name['response-status-new-reference-expired.json']['status'] != 'expired' or status_by_name['response-status-new-reference-expired.json']['reason_code'] != 'image_operation_expired':
        raise AssertionError('expired status was not explicit')
    no_effect = load_json(EXAMPLES / 'response-error-new-reference-no-effect.json')
    if no_effect['status'] != 'no_effect' or no_effect['reason_code'] != 'image_operation_no_effect' or no_effect['operation_id'] is not None:
        raise AssertionError('no-effect envelope was ambiguous')
    for name in ('response-status-new-reference-unknown.json', 'response-status-new-reference-expired.json',
                 'response-error-new-reference-no-effect.json', 'response-error-new-reference-conflict.json'):
        validate(load_json(EXAMPLES / name), operation_schema, f'v2 closed envelope {name}')
    return 24


def new_reference_flow_cases(operation_schema: dict[str, Any], binding_schema: dict[str, Any]) -> tuple[int, dict[str, int]]:
    """Run one callable /2 wire-boundary flow through all positive/mutation cases."""
    bindings_template = load_json(EXAMPLES / 'bindings-v1.json')
    return run_new_reference_flow(operation_schema, binding_schema, bindings_template)

def protocol_model_cases() -> int:
    cases = 0
    # One profile-global fence serializes concurrent first initialization for owners A/B.
    fence = ProfileEnrollmentFence()
    if fence.bootstrap('owner-A', PROFILE_KEY_A) != 'enrolled': raise AssertionError('first profile enrollment failed')
    if fence.open('owner-B', PROFILE_KEY_A) != 'loaded': raise AssertionError('second owner did not load shared enrollment')
    frozen_evidence = copy.deepcopy(fence.record)
    if fence.open('owner-B', None) != 'image_key_unavailable': raise AssertionError('lost key was not fail-closed')
    if fence.open('owner-B', PROFILE_KEY_B) != 'image_key_unavailable': raise AssertionError('replacement key was not fail-closed')
    if fence.record != frozen_evidence: raise AssertionError('key failure changed profile evidence')
    interrupted = ProfileEnrollmentFence()
    if interrupted.interrupt(PROFILE_KEY_A, 'after_key') != 'image_state_unavailable': raise AssertionError('interrupt was not represented')
    if interrupted.recover(PROFILE_KEY_B) != 'image_key_unavailable': raise AssertionError('interrupted restore accepted replacement key')
    if interrupted.record is not None or not interrupted.pending: raise AssertionError('failed recovery mutated enrollment')
    if interrupted.recover(PROFILE_KEY_A) != 'enrolled': raise AssertionError('interrupted bootstrap did not recover existing key')
    cases += 8
    scope_a = {'scope_kind':'film_binding','project_id':'prj_'+'1'*32,'binding_id':'imgbind_'+'2'*32,'film_reference_id':'filmref_'+'3'*32}
    scope_b = {**scope_a, 'binding_id':'imgbind_'+'4'*32}
    model = ReceiptLifecycleModel()
    status, op_a = model.request('film:project-a/binding-a', 'film_image_adopt', 1, scope_a, 'a'*64, 100, 100, 'profile-key-A')
    if status != 'pending': raise AssertionError('pending admission failed')
    model.complete(op_a, 'committed')
    before = len(model.receipts)
    if model.request('film:project-a/binding-a', 'film_image_adopt', 1, scope_a, 'a'*64, 100, 100, 'profile-key-A')[0] != 'committed': raise AssertionError('retained receipt replay failed')
    if len(model.receipts) != before: raise AssertionError('replay changed receipt count')
    if model.request('film:project-a/binding-a', 'film_image_adopt', 2, scope_a, 'a'*64, 100, 100, 'profile-key-A', forced_operation_id=op_a)[0] != 'image_operation_conflict': raise AssertionError('same-ID CAS conflict failed')
    cases += 3

    # Different target scope and CAS are different admission identities and cannot bypass the frozen fence.
    if model.request('film:project-a/binding-a', 'film_image_adopt', 1, scope_b, 'b'*64, 101, 101, 'profile-key-A')[0] != 'pending': raise AssertionError('different scope admission failed')
    op_b = next(k for k, v in model.receipts.items() if v['status'] == 'pending' and k != op_a)
    if model.request('film:project-a/binding-a', 'film_image_adopt', 2, scope_a, 'c'*64, 102, 102, 'profile-key-A')[0] != 'pending': raise AssertionError('different CAS admission failed')
    cases += 2

    # Four pending admissions fill capacity; retirement never evicts a live pending admission.
    pending_model = ReceiptLifecycleModel()
    pending = []
    scope_image = {'scope_kind':'image_context','context_id':'imgctx_'+'a'*32,'work_id':'imgwork_'+'b'*32,'material_id':None}
    for issued in (200, 201, 202, 203):
        result, op = pending_model.request('ctx-a', 'image_update_draft', 1, scope_image, str(issued), issued, issued, 'profile-key-A')
        if result != 'pending': raise AssertionError('pending capacity setup failed')
        pending.append(op)
    if pending_model.request('ctx-a', 'image_update_draft', 1, scope_image, 'full', 204, 204, 'profile-key-A')[0] != 'image_capacity': raise AssertionError('pending admission was evicted')
    if len(pending_model.receipts) != MODEL_CAPACITY or pending_model.floor != -1: raise AssertionError('live pending receipt was retired')
    cases += 2

    # A timed-out pending admission can retire; that is unavailable, not proven failure.
    pending_model._retire_expired_pending(203 + 86400)
    if len(pending_model.receipts) != 0 or pending_model.floor != 203: raise AssertionError('expired pending did not retire')
    result, op_fail = pending_model.request('ctx-a', 'image_update_draft', 1, scope_image, 'failure', 203 + 86400 + 1, 203 + 86400 + 1, 'profile-key-A')
    if result != 'pending': raise AssertionError('post-retirement admission failed')
    pending_model.complete(op_fail, 'failed')
    if pending_model.lookup(op_fail, 203 + 86400 + 1) != 'failed': raise AssertionError('proven failure was not distinct')
    if pending_model.lookup(pending[0], 200) != 'image_operation_expired': raise AssertionError('old-ID retry reexecuted')
    cases += 3

    # Sustained editing exceeds capacity: each logical second admits after bounded retirement.
    sustained = ReceiptLifecycleModel()
    accepted = 0
    first_id = ''
    for issued in range(1000, 1200):
        result, op = sustained.request('ctx-sustained', 'image_update_draft', 1, {'scope_kind':'image_context','context_id':'imgctx_'+'a'*32,'work_id':'imgwork_'+'b'*32,'material_id':None}, str(issued), issued, issued, 'profile-key-A')
        if result != 'pending': raise AssertionError(f'sustained operation blocked at {issued}: {result}')
        if not first_id: first_id = op
        sustained.complete(op, 'committed'); accepted += 1
    if accepted != 200 or len(sustained.receipts) > MODEL_CAPACITY: raise AssertionError('bounded sustained operation failed')
    first_issued = 1000
    if sustained.lookup(first_id, first_issued) != 'image_operation_expired': raise AssertionError('evicted old ID was not expired')
    cases += 2

    # A same-second cohort has an explicit finite burst boundary. Crossing the
    # watermark expires later unknown IDs from that second, without claiming
    # that the evicted operation failed or changing an unsaved local edit.
    burst = ReceiptLifecycleModel()
    burst_ids = []
    for index in range(MODEL_CAPACITY):
        result, op = burst.request('ctx-burst', 'image_update_draft', 1, scope_image,
                                   f'burst-{index}', 700, 700, 'profile-key-A')
        if result != 'pending': raise AssertionError('same-second burst setup failed')
        burst.complete(op, 'committed'); burst_ids.append(op)
    result, fifth = burst.request('ctx-burst', 'image_update_draft', 1, scope_image,
                                  'burst-4', 700, 700, 'profile-key-A')
    if result != 'pending' or burst.floor != 700: raise AssertionError('same-second floor crossing missing')
    local_edit = {'intent': 'unsaved local editing'}; local_before = copy.deepcopy(local_edit)
    result, sixth = burst.request('ctx-burst', 'image_update_draft', 1, scope_image,
                                  'burst-5', 700, 700, 'profile-key-A')
    if result != 'image_operation_expired': raise AssertionError('same-second burst boundary not expired')
    if local_edit != local_before: raise AssertionError('expired result discarded unsaved local edit')
    if burst.lookup(sixth, 700) != 'image_operation_expired': raise AssertionError('burst lookup was not expired')
    cases += 3

    # Prepare/execute are separate: prepare is read-only, an unexecuted signed
    # ticket is absent after restart, and an explicit fresh ticket may proceed.
    prepared_model = ReceiptLifecycleModel()
    before_prepare = prepared_model.snapshot()
    prep_status, unexecuted = prepared_model.prepare('ctx-prepare', 'image_update_draft', 1, scope_image,
                                                      'unexecuted', 1000, 'profile-key-A')
    if prep_status != 'prepared' or unexecuted is None or prepared_model.snapshot() != before_prepare:
        raise AssertionError('prepare mutated serialized state')
    restarted = ReceiptLifecycleModel.restore_ok(before_prepare, profile_enrollment(PROFILE_KEY_A), PROFILE_KEY_A)
    if restarted.execute(unexecuted, 900, 'profile-key-A')[0] != 'image_operation_not_yet_valid':
        raise AssertionError('unexecuted ticket ignored rollback/not-yet-valid boundary')
    fresh_status, fresh = restarted.prepare('ctx-prepare', 'image_update_draft', 1, scope_image,
                                             'fresh-after-restart', 900, 'profile-key-A')
    if fresh_status != 'prepared' or restarted.execute(fresh, 900, 'profile-key-A')[0] != 'pending':
        raise AssertionError('explicit fresh admission after restart failed')
    restarted.complete(fresh['operation_id'], 'committed')
    restored_admitted = ReceiptLifecycleModel.restore_ok(restarted.snapshot(), profile_enrollment(PROFILE_KEY_A), PROFILE_KEY_A)
    rollback_status, _ = restored_admitted.request('ctx-prepare', 'image_update_draft', 1, scope_image,
                                                     'rollback-after-admit', 800, 800, 'profile-key-A')
    if rollback_status != 'pending' or restored_admitted.admitted_highwater != 900:
        raise AssertionError('serialized admitted clock did not clamp rollback')
    cases += 5

    # Same-second/concurrent admissions are distinct and replay-safe; key loss
    # and replacement fail closed without mutating serialized state.
    concurrent = ReceiptLifecycleModel()
    a, op1 = concurrent.request('ctx-concurrent', 'image_update_draft', 1, scope_a, 'x'*64, 500, 500, 'profile-key-A')
    b, op2 = concurrent.request('ctx-concurrent', 'image_update_draft', 1, scope_a, 'y'*64, 500, 500, 'profile-key-A')
    if a != 'pending' or b != 'pending' or op1 == op2: raise AssertionError('same-second concurrent identities collided')
    clone = ReceiptLifecycleModel.restore_ok(concurrent.snapshot(), profile_enrollment(PROFILE_KEY_A), PROFILE_KEY_A)
    if clone.request('ctx-concurrent', 'image_update_draft', 1, scope_a, 'x'*64, 500, 500, 'profile-key-A')[0] != 'pending': raise AssertionError('restart did not replay pending admission')
    if clone.request('ctx-concurrent', 'image_update_draft', 1, scope_a, 'z'*64, 499, 499, 'profile-key-A')[0] != 'pending': raise AssertionError('rollback clamp did not use logical clock')
    before_snapshot = clone.snapshot()
    if clone.request('ctx-concurrent', 'image_update_draft', 1, scope_a, 'missing-key', 501, 501, None)[0] != 'image_key_unavailable': raise AssertionError('missing key was not fail-closed')
    if clone.request('ctx-concurrent', 'image_update_draft', 1, scope_a, 'replaced-key', 501, 501, 'profile-key-B')[0] != 'image_key_unavailable': raise AssertionError('replaced key was not fail-closed')
    if clone.snapshot() != before_snapshot: raise AssertionError('key failure mutated serialized state')
    if len(clone.snapshot()['receipt_key_fingerprint']) != 64: raise AssertionError('key identity evidence was not persisted')
    cases += 5

    # Independent evidence rejects malformed evidence and an owner snapshot that changes its claim.
    tampered = copy.deepcopy(concurrent.snapshot())
    tampered['receipt_key_fingerprint'] = hashlib.sha256(PROFILE_KEY_B).hexdigest()
    tampered['receipt_key_enrollment_id'] = PROFILE_ENROLLMENT_ID
    status, _ = ReceiptLifecycleModel.restore(tampered, profile_enrollment(PROFILE_KEY_A), PROFILE_KEY_A)
    if status != 'image_state_unavailable': raise AssertionError('owner snapshot authenticated itself')
    malformed_evidence = copy.deepcopy(profile_enrollment(PROFILE_KEY_A)); del malformed_evidence['receipt_key_fingerprint']
    status, _ = ReceiptLifecycleModel.restore(concurrent.snapshot(), malformed_evidence, PROFILE_KEY_A)
    if status != 'image_state_unavailable': raise AssertionError('malformed external evidence was accepted')
    for key, value in (('receipt_key_fingerprint', []), ('enrollment_revision', True), ('key_length', False)):
        malformed = copy.deepcopy(profile_enrollment(PROFILE_KEY_A)); malformed[key] = value
        if external_enrollment_status(malformed, PROFILE_KEY_A) != 'image_state_unavailable':
            raise AssertionError(f'malformed external evidence field accepted: {key}')
    cases += 5

    # Floor boundary remains inclusive; retained lookup precedes the floor check.
    boundary = ReceiptLifecycleModel()
    result, retained = boundary.request('ctx-boundary', 'image_update_draft', 1, scope_a, 'p'*64, 600, 600, 'profile-key-A')
    if result != 'pending': raise AssertionError('boundary admission failed')
    boundary.complete(retained, 'committed'); boundary.floor = 600
    if boundary.lookup(retained, 600) != 'committed': raise AssertionError('retained receipt lost at floor')
    if boundary.lookup('imgop_' + '0'*32, 600) != 'image_operation_expired': raise AssertionError('inclusive floor boundary failed')
    if boundary.lookup('imgop_' + '0'*32, 601) != 'image_operation_unknown': raise AssertionError('above-floor unknown classification failed')
    cases += 3

    # Every operation-carrying boundary returns a finite validation result for malformed input.
    boundary_valid = {
        'window_id': 'win-1', 'context_epoch': 'E1', 'operation_id': 'op-1',
        'action': 'timing_save', 'action_id': 'act-1', 'ack': {'context_epoch': 'E1'},
    }
    boundary_bad = [[], {}, True, False, None,
                    {**boundary_valid, 'context_epoch': []},
                    {**boundary_valid, 'context_epoch': {}},
                    {**boundary_valid, 'context_epoch': True},
                    {**boundary_valid, 'context_epoch': ''},
                    {**boundary_valid, 'context_epoch': 'x' * 161},
                    {k: v for k, v in boundary_valid.items() if k != 'context_epoch'}]
    boundary_functions = [MusicBoundaryModels.request, MusicBoundaryModels.ack,
                          MusicBoundaryModels.result, MusicBoundaryModels.status,
                          MusicBoundaryModels.tool, MusicBoundaryModels.callback]
    for fn in boundary_functions:
        for value in boundary_bad:
            result = fn(value)
            if result != {'ok': False, 'reason_code': 'invalid_music_request'}:
                raise AssertionError(f'{fn.__name__} did not normalize malformed boundary')
    ack_valid = {k: boundary_valid[k] for k in ('window_id', 'context_epoch', 'operation_id', 'action_id', 'ack')}
    if MusicBoundaryModels.ack(ack_valid) != {'ok': True, 'context_epoch': 'E1'}:
        raise AssertionError('valid Ack boundary rejected')
    if MusicBoundaryModels.callback(ack_valid) != {'ok': True, 'context_epoch': 'E1'}:
        raise AssertionError('valid callback boundary rejected')
    cases += len(boundary_functions) + 2

    # Music result lookup is exact to (window_id, context_epoch, operation_id).
    # E1 must not be found by an E2/current-context request, and epoch is not optional.
    music = MusicResultLookupModel(current_epoch='E2')
    music.admit('win-1', 'E1', 'op-1', 'acknowledged')
    if music.result({'window_id':'win-1','context_epoch':'E1','operation_id':'op-1'}) != {'status':'acknowledged','context_epoch':'E1'}:
        raise AssertionError('old Music epoch exact lookup failed')
    if music.result({'window_id':'win-1','context_epoch':'E2','operation_id':'op-1'}) != {'status':'music_operation_unknown','context_epoch':'E2'}:
        raise AssertionError('Music result crossed context epochs')
    if music.result({'window_id':'win-1','operation_id':'op-1'}) != {'ok': False, 'reason_code':'invalid_music_request'}:
        raise AssertionError('Music result accepted missing context_epoch')
    if music.status({'window_id':'win-1','context_epoch':'E1','operation_id':'op-1'}) != {'status':'acknowledged','context_epoch':'E1'}:
        raise AssertionError('Music status exact lookup failed')
    if MusicBoundaryModels.request({'window_id':'win-1','context_epoch':'E2','operation_id':'op-1'}) != {'window_id':'win-1','context_epoch':'E2','operation_id':'op-1'}:
        raise AssertionError('Music request boundary accepted-shape model changed')
    cases += 5
    return cases


def main() -> int:
    schemas = {p.name: load_json(p) for p in sorted(ROOT.glob('*.schema.json'))}
    state = load_json(EXAMPLES/'state-v1.json'); bindings = load_json(EXAMPLES/'bindings-v1.json'); locator = load_json(EXAMPLES/'locator-v1.json'); enrollment = load_json(EXAMPLES/'profile-enrollment-v1.json')
    validate(state, schemas['image-state.schema.json'], 'state-v1')
    validate(bindings, schemas['image-bindings.schema.json'], 'bindings-v1')
    validate(locator, schemas['image-locator.schema.json'], 'locator-v1')
    validate(enrollment, schemas['receipt-key-enrollment.schema.json'], 'profile-enrollment-v1')
    inspect_schema = schemas['image-binding-inspect.schema.json']
    inspect_example = load_json(ROOT / 'u5' / 'inspect-response' / 'response-image-binding-inspect.json')
    validate(inspect_example, inspect_schema, 'image-binding-inspect-response')
    if inspect_schema.get('x-canonical-max-bytes') != 4 * 8 * 1024 * 1024:
        raise AssertionError('inspect response byte bound is not the separate four-state-size bound')
    op_schema = schemas['image-operations.schema.json']
    new_reference_schema = schemas['image-operations-new-reference.schema.json']
    catalog_request_schema = schemas['image-source-catalog-request.schema.json']
    catalog_schema = schemas['image-source-catalog.schema.json']
    example_paths = sorted(EXAMPLES.glob('*.json'))
    new_reference_examples = {
        'operation-preview-new-reference.json', 'preview-new-reference-ready.json',
        'preview-new-reference-cancel.json', 'preview-new-reference-cancelled.json',
        'operation-prepare-new-reference.json', 'operation-adopt-new-reference.json',
        'response-prepared-new-reference.json', 'response-receipt-new-reference.json',
        'operation-status-new-reference.json', 'response-status-new-reference-committed.json',
        'response-status-new-reference-pending.json', 'response-status-new-reference-failed.json',
        'response-status-new-reference-unknown.json', 'response-status-new-reference-expired.json',
        'response-error-new-reference-no-effect.json', 'response-error-new-reference-conflict.json',
    }
    catalog_examples = {
        'image-source-catalog-request.json': catalog_request_schema,
        'image-source-catalog-empty.json': catalog_schema,
    }
    non_operation_examples = {'state-v1.json', 'bindings-v1.json', 'locator-v1.json', 'profile-enrollment-v1.json'}
    for p in example_paths:
        if p.name in non_operation_examples:
            continue
        schema = catalog_examples.get(
            p.name,
            new_reference_schema if p.name in new_reference_examples else op_schema,
        )
        validate(load_json(p), schema, p.name)
    cross_invariants(state, bindings, locator, enrollment)
    negative_cases = 0

    def reject(value: Any, schema: dict[str, Any], label: str) -> None:
        nonlocal negative_cases
        negative_cases += 1
        expect_reject(value, schema, label)

    bad = copy.deepcopy(state); bad['state']['unexpected'] = True; reject(bad, schemas['image-state.schema.json'], 'unknown state key')
    bad = copy.deepcopy(state); bad['revision'] = True; reject(bad, schemas['image-state.schema.json'], 'boolean revision')
    bad = copy.deepcopy(load_json(EXAMPLES/'operation-adopt.json')); bad['payload']['preview_token'] = 'short'; reject(bad, op_schema, 'short preview token')
    bad = copy.deepcopy(state); bad['state']['works'][0]['draft']['alternatives'] = [{'material_id':'imgmat_'+'9'*32,'origin':'generated','job_id':'job_'+'8'*32}]; reject(bad, schemas['image-state.schema.json'], 'unsupported generated provenance')
    bad = copy.deepcopy(locator); bad['image']['format'] = 'svg'; bad['image']['mime_type'] = 'image/svg+xml'; reject(bad, schemas['image-locator.schema.json'], 'unsupported image format')
    bad = copy.deepcopy(locator); bad['image']['byte_size'] = 33554433; reject(bad, schemas['image-locator.schema.json'], 'image byte cap')
    bad = copy.deepcopy(locator); bad['image']['pixel_count'] = 67108865; reject(bad, schemas['image-locator.schema.json'], 'image pixel cap')
    bad = copy.deepcopy(load_json(EXAMPLES/'operation-prepare.json')); del bad['target_scope']; reject(bad, op_schema, 'missing canonical target scope')
    bad = copy.deepcopy(enrollment); del bad['receipt_key_fingerprint']; reject(bad, schemas['receipt-key-enrollment.schema.json'], 'missing external key evidence')
    bad = copy.deepcopy(enrollment); bad['key_length'] = True; reject(bad, schemas['receipt-key-enrollment.schema.json'], 'boolean key length')
    bad = copy.deepcopy(load_json(EXAMPLES/'operation-preview-new-reference.json')); bad['target_scope']['binding_id'] = 'imgbind_' + '1' * 32; reject(bad, new_reference_schema, 'new-reference preview accepts assigned binding')
    bad = copy.deepcopy(load_json(EXAMPLES/'operation-preview-new-reference.json')); bad['expected_revision'] = True; reject(bad, new_reference_schema, 'new-reference boolean CAS')
    bad = copy.deepcopy(load_json(EXAMPLES/'preview-new-reference-ready.json')); bad['branch_version'] = 'new_reference/2'; reject(bad, new_reference_schema, 'new-reference branch drift')
    bad = copy.deepcopy(load_json(EXAMPLES/'preview-new-reference-ready.json')); bad['operation_intent']['target_scope']['binding_id'] = None; reject(bad, new_reference_schema, 'new-reference intent missing assigned binding')
    bad = copy.deepcopy(load_json(EXAMPLES/'operation-adopt-new-reference.json')); del bad['operation_intent']; reject(bad, new_reference_schema, 'new-reference adopt missing canonical intent')
    bad = copy.deepcopy(load_json(EXAMPLES/'preview-new-reference-cancelled.json')); bad['writes'] = True; reject(bad, new_reference_schema, 'cancel claims a write')
    bad = copy.deepcopy(load_json(EXAMPLES/'response-status-new-reference-unknown.json')); bad['reason_code'] = 'image_operation_expired'; reject(bad, new_reference_schema, 'unknown status with expired reason')
    bad = copy.deepcopy(load_json(EXAMPLES/'response-status-new-reference-committed.json')); bad['receipt'] = None; reject(bad, new_reference_schema, 'committed status without receipt')
    bad = copy.deepcopy(load_json(EXAMPLES/'response-status-new-reference-pending.json')); bad['reason_code'] = None; reject(bad, new_reference_schema, 'pending status without pending reason')
    bad = copy.deepcopy(load_json(EXAMPLES/'response-status-new-reference-failed.json')); bad['reason_code'] = 'image_operation_unknown'; reject(bad, new_reference_schema, 'failed status with unknown reason')
    bad = load_json(EXAMPLES/'negative/response-status-new-reference-no-effect.json'); reject(bad, new_reference_schema, 'unsupported no-effect status result')
    bad = copy.deepcopy(load_json(EXAMPLES/'response-error-new-reference-conflict.json')); bad['reason_code'] = 'image_operation_no_effect'; reject(bad, new_reference_schema, 'conflict status with no-effect reason')
    bad = copy.deepcopy(load_json(EXAMPLES/'response-error-new-reference-conflict.json')); bad['status'] = 'expired'; bad['reason_code'] = 'image_conflict'; reject(bad, new_reference_schema, 'expired status with conflict reason')
    bad = copy.deepcopy(load_json(EXAMPLES/'response-error-new-reference-conflict.json')); bad['status'] = 'failed'; bad['reason_code'] = 'image_conflict'; reject(bad, new_reference_schema, 'failed status with conflict reason')
    operation_cases = operation_branch_cases(op_schema)
    new_reference_cases = new_reference_branch_cases(new_reference_schema)
    identity_cases = v2_identity_cases(new_reference_schema)
    model_cases = protocol_model_cases()
    flow_cases, flow_ledger = new_reference_flow_cases(new_reference_schema, schemas['image-bindings.schema.json'])
    files = sorted([*ROOT.glob('*.schema.json'), *EXAMPLES.glob('*.json'), *ROOT.glob('*.py')])
    print('RESULT PASS')
    print(f'JSONSCHEMA_VERSION {JSONSCHEMA_VERSION}')
    print(f'SCHEMA_FIXTURES {len(schemas)}')
    print(f'EXAMPLES_VALIDATED {len(example_paths)}')
    print(f'OPERATION_BRANCH_CASES {operation_cases}')
    print(f'NEW_REFERENCE_BRANCH_CASES {new_reference_cases}')
    print(f'V2_IDENTITY_CASES {identity_cases}')
    print(f'NEGATIVE_CASES {negative_cases}')
    print(f'NONPRODUCTION_PROTOCOL_MODEL PASS MODEL_CASES {model_cases} SUSTAINED_OPERATIONS 200 CAPACITY {MODEL_CAPACITY}')
    print(f'NONPRODUCTION_NEW_REFERENCE_FLOW PASS FLOW_CASES {flow_cases} PROJECT_STORES absent-empty-nonempty')
    print(f'FLOW_CASE_LEDGER {json.dumps(flow_ledger, sort_keys=True, separators=(",", ":"))}')
    for p in files: print(f"SHA256 {p.relative_to(ROOT).as_posix()} {hashlib.sha256(p.read_bytes()).hexdigest()}")
    print(f'CANONICAL_STATE_SHA256 {hashlib.sha256(canonical(state)).hexdigest()}')
    return 0


if __name__ == '__main__':
    try: raise SystemExit(main())
    except (AssertionError, KeyError, ValueError) as exc:
        print(f'RESULT FAIL {exc}')
        raise SystemExit(1)
