from __future__ import annotations

import copy
import hashlib
import importlib
import importlib.util
import inspect
import json
import os
import sys
import tempfile
import threading
from pathlib import Path
from types import ModuleType, SimpleNamespace

import pytest

from tests.backend.helpers import repository_root


_GENERATION_PACKAGE = "generated_material_read_test_generation"
_STUDIO_PACKAGE = "generated_material_read_test_studio"


def _load_package(name: str, directory: Path) -> ModuleType:
    for loaded in list(sys.modules):
        if loaded == name or loaded.startswith(f"{name}."):
            sys.modules.pop(loaded, None)
    spec = importlib.util.spec_from_file_location(
        name,
        directory / "__init__.py",
        submodule_search_locations=[str(directory)],
    )
    assert spec is not None and spec.loader is not None
    package = importlib.util.module_from_spec(spec)
    sys.modules[name] = package
    spec.loader.exec_module(package)
    return package


def _load_components() -> tuple[ModuleType, ModuleType, ModuleType, ModuleType]:
    dashboard = repository_root() / "backend" / "film-suite" / "dashboard"
    generation = _load_package(_GENERATION_PACKAGE, dashboard / "generation")
    studio = _load_package(_STUDIO_PACKAGE, dashboard / "studio_core")
    reader = importlib.import_module(f"{_GENERATION_PACKAGE}.image_material_read")
    composition = importlib.import_module(f"{_STUDIO_PACKAGE}.image_core.composition_root")
    return generation, studio, reader, composition


def _png() -> bytes:
    return (
        repository_root()
        / "tests"
        / "fixtures"
        / "image-contract"
        / "u4b"
        / "fixtures"
        / "tiny-16x16.png"
    ).read_bytes()


class _HandleBoundary:
    _locks_guard = threading.Lock()
    _locks: dict[str, threading.RLock] = {}

    def project_lock(self, path: Path):
        key = str(path)
        with self._locks_guard:
            lock = self._locks.setdefault(key, threading.RLock())
        return SimpleNamespace(
            acquire=lambda: lock.acquire() or True,
            close=lambda: lock.release(),
        )

    def ensure_private_node(self, path: Path, *, directory: bool):
        path = Path(path)
        if directory:
            path.mkdir(parents=True, exist_ok=True)
        elif not path.exists():
            path.touch()

    def open_existing(self, path: Path, *, directory: bool):
        path = Path(path)
        if directory and not path.is_dir():
            raise FileNotFoundError(path)
        if not directory and not path.is_file():
            raise FileNotFoundError(path)
        stat = path.stat()
        identity = SimpleNamespace(
            is_directory=directory,
            is_reparse=False,
            size=0 if directory else stat.st_size,
            volume_serial=stat.st_dev,
            file_id=stat.st_ino,
        )
        identity.same_object = lambda other: (
            identity.volume_serial == getattr(other, "volume_serial", None)
            and identity.file_id == getattr(other, "file_id", None)
            and identity.is_directory == getattr(other, "is_directory", None)
        )
        return SimpleNamespace(path=path, close=lambda: None), identity

    def open_child_existing(self, parent_handle, parent_path: Path, name: str, *, directory: bool):
        return self.open_existing(Path(parent_path) / name, directory=directory)

    def read_handle_bytes(self, handle, *, max_bytes: int) -> bytes:
        payload = Path(handle.path).read_bytes()
        if len(payload) > max_bytes:
            raise ValueError("bounded read exceeded")
        return payload

    def link_no_replace(self, source, parent, name: str) -> None:
        target = Path(parent.path) / name
        if target.exists() or target.is_symlink():
            raise FileExistsError(target)
        os.link(Path(source.path), target)

    def unlink_handle_bound(self, path: Path, expected, *, expected_sha256=None, max_bytes=0, **_kwargs) -> bool:
        path = Path(path)
        if path.is_symlink() or not path.is_file():
            return False
        observed = path.stat()
        if observed.st_ino != expected.file_id or observed.st_size != expected.size:
            return False
        data = path.read_bytes()
        if len(data) > max_bytes or (
            expected_sha256 is not None and hashlib.sha256(data).hexdigest() != expected_sha256
        ):
            return False
        path.unlink()
        return True

    def fsync_parent(self, _path: Path) -> None:
        return None

    def enumerate_child_entries(self, parent_handle, _parent_path: Path, *, max_entries: int):
        entries = []
        with os.scandir(parent_handle.path) as iterator:
            for entry in iterator:
                info = entry.stat(follow_symlinks=False)
                if not info.st_ino:
                    info = Path(parent_handle.path, entry.name).stat()
                is_directory = bool(info.st_mode & 0o170000 == 0o040000)
                entries.append(
                    (
                        entry.name,
                        SimpleNamespace(
                            is_directory=is_directory,
                            is_reparse=False,
                            size=info.st_size,
                            volume_serial=info.st_dev,
                            file_id=info.st_ino,
                        ),
                    )
                )
                if len(entries) > max_entries:
                    raise OSError("directory entry count exceeded")
        return entries


class _StateStore:
    def __init__(self, state: dict[str, object]):
        self.state = state
        self.calls: list[str] = []

    def load(self, context_id: str) -> dict[str, object]:
        self.calls.append(context_id)
        return json.loads(json.dumps(self.state))
    def _read_fenced(self, context_id: str, consumer, *, max_bytes: int):
        result = consumer(json.loads(json.dumps(self.state)))
        assert type(result) is bytes
        assert len(result) <= max_bytes
        return result


class _FenceOnlyStateStore(_StateStore):
    """Test seam that makes an unfenced reader call fail loudly."""

    def __init__(self, state: dict[str, object]):
        super().__init__(state)
        self.fence_calls: list[str] = []

    def load(self, context_id: str) -> dict[str, object]:
        raise AssertionError("reader must not load image state outside the fence")

    def _read_fenced(self, context_id: str, consumer, *, max_bytes: int):
        self.fence_calls.append(context_id)
        result = consumer(json.loads(json.dumps(self.state)))
        assert type(result) is bytes
        assert len(result) <= max_bytes
        return result


class _CountingBoundary(_HandleBoundary):
    def __init__(self):
        self.handles: list[SimpleNamespace] = []
        self.directory_opens = 0

    def open_existing(self, path: Path, *, directory: bool):
        handle, identity = super().open_existing(path, directory=directory)
        handle.closed = False
        original_close = handle.close

        def close() -> None:
            if not handle.closed:
                handle.closed = True
                original_close()

        handle.close = close
        self.handles.append(handle)
        if directory:
            self.directory_opens += 1
        return handle, identity


class _NativeCountingBoundary:
    def __init__(self, path_boundary: ModuleType, hermes_home: Path):
        self.module = path_boundary
        self.real = path_boundary.PathBoundary(hermes_home=hermes_home)
        self.handles: list[object] = []
        self.directory_opens = 0

    def open_existing(self, path: Path, *, directory: bool):
        handle, identity = self.module._open_existing(Path(path), directory=directory)
        self.handles.append(handle)
        if directory:
            self.directory_opens += 1
        return handle, identity

    def open_child_existing(self, parent_handle, parent_path: Path, name: str, *, directory: bool):
        handle, identity = self.module._open_child_existing(
            parent_handle,
            Path(parent_path),
            name,
            directory=directory,
        )
        self.handles.append(handle)
        return handle, identity

    def read_handle_bytes(self, handle, *, max_bytes: int) -> bytes:
        return self.real.read_handle_bytes(handle, max_bytes=max_bytes)


class _ReadBarrierBoundary(_HandleBoundary):
    def __init__(self, on_material_read):
        self.on_material_read = on_material_read
        self.triggered = False

    def read_handle_bytes(self, handle, *, max_bytes: int) -> bytes:
        if not self.triggered and Path(handle.path).parent.name == "materials":
            self.triggered = True
            self.on_material_read()
        return super().read_handle_bytes(handle, max_bytes=max_bytes)


def _generated_state(
    contract: ModuleType,
    *,
    context_id: str,
    work_id: str,
    revision_id: str,
    artifact: dict[str, object],
    receipt_key_fingerprint: str = "a" * 64,
    receipt_key_enrollment_id: str = "imgkey_" + "b" * 32,
) -> dict[str, object]:
    intent = "generated source"
    return {
        "schema": "studio.image-state/2",
        "context_id": context_id,
        "revision": 1,
        "updated_at": "2026-09-16T12:00:00Z",
        "receipt_key_fingerprint": receipt_key_fingerprint,
        "receipt_key_enrollment_id": receipt_key_enrollment_id,
        "state": {
            "works": [{
                "work_id": work_id,
                "name": "Generated",
                "draft": {
                    "intent": "draft",
                    "intent_sha256": hashlib.sha256(b"draft").hexdigest(),
                    "notes": "draft",
                    "references": [],
                    "alternatives": [],
                    "based_on_revision_id": revision_id,
                    "draft_generation": 1,
                },
                "saved_revisions": [{
                    "revision_id": revision_id,
                    "work_id": work_id,
                    "parent_revision_id": None,
                    "saved_at": "2026-09-16T12:00:00Z",
                    "content": {
                        "intent": intent,
                        "intent_sha256": hashlib.sha256(intent.encode()).hexdigest(),
                        "notes": "generated",
                        "references": [],
                        "alternatives": [artifact],
                    },
                    "selected_artifact": artifact["material_id"],
                    "material_ids": [artifact["material_id"]],
                }],
            }],
            "materials": [{
                "material_id": artifact["material_id"],
                "sha256": artifact["artifact_sha256"],
                "media_type": "image",
                "label": "generated.png",
                "availability": "available",
            }],
            "receipts": [],
            "receipt_floor_at": "2026-09-16T10:00:00Z",
        },
    }


def _published_job(contract: ModuleType, payload: bytes, store: object) -> dict[str, object]:
    basis = {
        "context_id": "imgctx_" + "1" * 32,
        "work_id": "imgwork_" + "2" * 32,
        "basis_kind": "saved_revision",
        "revision_id": "imgrev_" + "3" * 32,
        "draft_generation": None,
        "basis_content_sha256": "9" * 64,
    }
    policy = {"mode": "current", "owner_token": "owner-token", "expected_revision": 0}
    snapshot = contract.build_snapshot("source", 1, 16, 16, basis, policy)
    job, _replay = store.accept("read-test", snapshot, client_request_id="read-test")
    job_id = job["image_producer_job_id"]
    store.mark_submitting(job_id)
    store.record_submission_attempt(job_id)
    store.bind_provider_prompt(job_id, "provider-read-test")
    store.transition(job_id, "running")
    store.transition(job_id, "ready")
    digest = hashlib.sha256(payload).hexdigest()
    descriptor = {
        "filename": "output.png",
        "subfolder": "",
        "type": "temp",
        "mime_type": "image/png",
        "extension": ".png",
    }
    facts = contract.validate_output(payload, 1, descriptor, 16, 16, digest)
    current = store.get_job(job_id)
    evidence = {
        "provider_id": contract.PROVIDER_ID,
        "provider_prompt_id": current["provider"]["prompt_id"],
        "target_id": contract.TARGET_ID,
        "capability_manifest_sha256": current["capability_manifest_sha256"],
        "api_graph_sha256": current["api_graph_sha256"],
        "request_snapshot_sha256": current["request_snapshot_sha256"],
        "context_basis": current["context_basis"],
        "result_sha256": digest,
    }
    store.record_ingested(job_id, pending_output=facts, result_evidence=evidence)
    material_id = "imgmat_" + hashlib.sha256(digest.encode("ascii")).hexdigest()[:32]
    return store.record_published(
        job_id,
        artifact={
            "material_id": material_id,
            "artifact_sha256": digest,
            "byte_size": facts["byte_size"],
            "width": facts["width"],
            "height": facts["height"],
            "format": "png",
            "mime_type": "image/png",
            "artifact_version": 1,
        },
        publication_path=f"materials/{digest}.png",
    )


def test_generated_read_is_path_free_and_uses_only_the_opaque_source_tuple() -> None:
    _generation, _studio, reader, _composition = _load_components()
    parameters = list(inspect.signature(reader.ImagePublishedMaterialReadAuthority.read).parameters)
    assert parameters == ["self", "source"]
    assert "publication_path" not in inspect.signature(reader.ImagePublishedMaterialReadAuthority.read).parameters
    assert "digest" not in inspect.signature(reader.ImagePublishedMaterialReadAuthority.read).parameters
    assert "job_id" not in inspect.signature(reader.ImagePublishedMaterialReadAuthority.read).parameters


def test_generated_read_reloads_provenance_and_returns_handle_relative_bytes() -> None:
    generation, _studio, reader, _composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    job_store_module = importlib.import_module(f"{_GENERATION_PACKAGE}.image_job_store")
    payload = _png()
    context_id = "imgctx_" + "1" * 32
    work_id = "imgwork_" + "2" * 32
    revision_id = "imgrev_" + "3" * 32
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        store = job_store_module.ImageProducerJobStore(root / "jobs.sqlite3")
        try:
            job = _published_job(contract, payload, store)
            artifact = contract.build_generated_artifact_ref(job)
            state = _generated_state(
                contract,
                context_id=context_id,
                work_id=work_id,
                revision_id=revision_id,
                artifact=artifact,
            )
            materials = root / "image-materials" / "materials"
            materials.mkdir(parents=True)
            (materials / f"{artifact['artifact_sha256']}.png").write_bytes(payload)
            authority = reader.ImagePublishedMaterialReadAuthority(
                image_store=_StateStore(state),
                job_store=store,
                material_root=root / "image-materials",
                boundary=_HandleBoundary(),
            )
            result = authority.read((context_id, work_id, revision_id, artifact["material_id"]))
        finally:
            store.close()
    assert result == payload


def test_generated_read_uses_the_image_state_store_fence_instead_of_a_plain_load() -> None:
    _generation, _studio, reader, _composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    job_store_module = importlib.import_module(f"{_GENERATION_PACKAGE}.image_job_store")
    payload = _png()
    context_id = "imgctx_" + "1" * 32
    work_id = "imgwork_" + "2" * 32
    revision_id = "imgrev_" + "3" * 32
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        store = job_store_module.ImageProducerJobStore(root / "jobs.sqlite3")
        try:
            job = _published_job(contract, payload, store)
            artifact = contract.build_generated_artifact_ref(job)
            state = _generated_state(
                contract,
                context_id=context_id,
                work_id=work_id,
                revision_id=revision_id,
                artifact=artifact,
            )
            materials = root / "image-materials" / "materials"
            materials.mkdir(parents=True)
            (materials / f"{artifact['artifact_sha256']}.png").write_bytes(payload)
            image_store = _FenceOnlyStateStore(state)
            authority = reader.ImagePublishedMaterialReadAuthority(
                image_store=image_store,
                job_store=store,
                material_root=root / "image-materials",
                boundary=_HandleBoundary(),
            )
            assert authority.read((context_id, work_id, revision_id, artifact["material_id"])) == payload
        finally:
            store.close()
    assert image_store.fence_calls == [context_id]


def test_generated_read_holds_the_real_image_state_fence_until_after_material_read() -> None:
    _generation, studio, reader, _composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    job_store_module = importlib.import_module(f"{_GENERATION_PACKAGE}.image_job_store")
    state_store_module = importlib.import_module(f"{_STUDIO_PACKAGE}.image_core.image_store")
    payload = _png()
    context_id = "imgctx_" + "1" * 32
    work_id = "imgwork_" + "2" * 32
    revision_id = "imgrev_" + "3" * 32
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        jobs = job_store_module.ImageProducerJobStore(root / "jobs.sqlite3")
        writer_done = threading.Event()
        writer_results: list[object] = []
        writer_thread: threading.Thread | None = None
        image_store = None

        def writer() -> None:
            candidate = copy.deepcopy(state)
            candidate["revision"] = 2
            candidate["updated_at"] = "2026-09-16T12:01:00Z"
            candidate["state"]["works"][0]["saved_revisions"][0]["selected_artifact"] = None
            candidate["state"]["materials"][0]["availability"] = "missing"
            try:
                writer_results.append(
                    image_store.publish_next(context_id, 1, candidate, "imgop_" + "b" * 32)
                )
            except BaseException as exc:
                writer_results.append(exc)
            finally:
                writer_done.set()

        def on_material_read() -> None:
            nonlocal writer_thread
            writer_thread = threading.Thread(target=writer)
            writer_thread.start()
            assert not writer_done.wait(0.2)

        boundary = _ReadBarrierBoundary(on_material_read)
        key = b"k" * 32
        owner = state_store_module.HmacImageOwnerAuthority(
            key,
            "imgkey_" + "a" * 32,
            hashlib.sha256(key).hexdigest(),
        )
        contexts = root / "image-contexts"
        contexts.mkdir()
        image_store = state_store_module.ImageStateStore(
            contexts,
            boundary=boundary,
            authority=owner,
            clock=lambda: "2026-09-16T12:00:00Z",
        )
        try:
            job = _published_job(contract, payload, jobs)
            artifact = contract.build_generated_artifact_ref(job)
            state = _generated_state(
                contract,
                context_id=context_id,
                work_id=work_id,
                revision_id=revision_id,
                artifact=artifact,
                receipt_key_fingerprint=owner.receipt_key_fingerprint,
                receipt_key_enrollment_id=owner.receipt_key_enrollment_id,
            )
            image_store.publish_initial(state, "imgop_" + "a" * 32)
            materials = root / "image-materials" / "materials"
            materials.mkdir(parents=True)
            (materials / f"{artifact['artifact_sha256']}.png").write_bytes(payload)
            authority = reader.ImagePublishedMaterialReadAuthority(
                image_store=image_store,
                job_store=jobs,
                material_root=root / "image-materials",
                boundary=boundary,
            )
            result = authority.read((context_id, work_id, revision_id, artifact["material_id"]))
            assert result == payload
            assert writer_thread is not None
            writer_thread.join(timeout=5)
            assert not writer_thread.is_alive()
            assert writer_results and isinstance(writer_results[0], dict)
            assert image_store.load(context_id)["state"]["materials"][0]["availability"] == "missing"
        finally:
            jobs.close()


def test_generated_read_closes_the_initial_parent_when_the_initial_size_probe_fails() -> None:
    _generation, _studio, reader, _composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    job_store_module = importlib.import_module(f"{_GENERATION_PACKAGE}.image_job_store")
    payload = _png()
    context_id = "imgctx_" + "1" * 32
    work_id = "imgwork_" + "2" * 32
    revision_id = "imgrev_" + "3" * 32
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        store = job_store_module.ImageProducerJobStore(root / "jobs.sqlite3")
        try:
            job = _published_job(contract, payload, store)
            artifact = contract.build_generated_artifact_ref(job)
            state = _generated_state(
                contract,
                context_id=context_id,
                work_id=work_id,
                revision_id=revision_id,
                artifact=artifact,
            )
            materials = root / "image-materials" / "materials"
            materials.mkdir(parents=True)
            (materials / f"{artifact['artifact_sha256']}.png").write_bytes(payload + b"x")
            boundary = _CountingBoundary()
            authority = reader.ImagePublishedMaterialReadAuthority(
                image_store=_FenceOnlyStateStore(state),
                job_store=store,
                material_root=root / "image-materials",
                boundary=boundary,
            )
            with pytest.raises(reader.ImageMaterialReadError) as raised:
                authority.read((context_id, work_id, revision_id, artifact["material_id"]))
            assert raised.value.code == "image-material-size-exceeded"
            assert boundary.directory_opens == 3
            assert all(handle.closed for handle in boundary.handles)
        finally:
            store.close()


@pytest.mark.skipif(os.name != "nt", reason="requires the host-native Windows boundary")
def test_generated_read_wrong_size_closes_every_real_windows_handle() -> None:
    _generation, studio, reader, _composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    job_store_module = importlib.import_module(f"{_GENERATION_PACKAGE}.image_job_store")
    payload = _png()
    context_id = "imgctx_" + "1" * 32
    work_id = "imgwork_" + "2" * 32
    revision_id = "imgrev_" + "3" * 32
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        store = job_store_module.ImageProducerJobStore(root / "jobs.sqlite3")
        try:
            job = _published_job(contract, payload, store)
            artifact = contract.build_generated_artifact_ref(job)
            state = _generated_state(
                contract,
                context_id=context_id,
                work_id=work_id,
                revision_id=revision_id,
                artifact=artifact,
            )
            materials = root / "image-materials" / "materials"
            materials.mkdir(parents=True)
            (materials / f"{artifact['artifact_sha256']}.png").write_bytes(payload + b"x")
            path_boundary = studio.path_boundary
            boundary = _NativeCountingBoundary(path_boundary, root / "hermes-home")
            authority = reader.ImagePublishedMaterialReadAuthority(
                image_store=_FenceOnlyStateStore(state),
                job_store=store,
                material_root=root / "image-materials",
                boundary=boundary,
            )
            with pytest.raises(reader.ImageMaterialReadError) as raised:
                authority.read((context_id, work_id, revision_id, artifact["material_id"]))
            assert raised.value.code == "image-material-size-exceeded"
            assert boundary.directory_opens == 3
            assert len(boundary.handles) == 4
            assert all(getattr(handle, "closed", False) for handle in boundary.handles)
        finally:
            store.close()


def test_generated_read_rechecks_the_published_ledger_after_bytes_are_read() -> None:
    _generation, _studio, reader, _composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    job_store_module = importlib.import_module(f"{_GENERATION_PACKAGE}.image_job_store")
    payload = _png()
    context_id = "imgctx_" + "1" * 32
    work_id = "imgwork_" + "2" * 32
    revision_id = "imgrev_" + "3" * 32
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        store = job_store_module.ImageProducerJobStore(root / "jobs.sqlite3")
        try:
            job = _published_job(contract, payload, store)
            artifact = contract.build_generated_artifact_ref(job)
            state = _generated_state(
                contract,
                context_id=context_id,
                work_id=work_id,
                revision_id=revision_id,
                artifact=artifact,
            )
            materials = root / "image-materials" / "materials"
            materials.mkdir(parents=True)
            (materials / f"{artifact['artifact_sha256']}.png").write_bytes(payload)
            calls = 0

            def get_job(_job_id: str):
                nonlocal calls
                calls += 1
                return job if calls == 1 else {**job, "state": "ready"}

            authority = reader.ImagePublishedMaterialReadAuthority(
                image_store=_FenceOnlyStateStore(state),
                job_store=SimpleNamespace(get_job=get_job),
                material_root=root / "image-materials",
                boundary=_HandleBoundary(),
            )
            with pytest.raises(reader.ImageMaterialReadError) as raised:
                authority.read((context_id, work_id, revision_id, artifact["material_id"]))
            assert raised.value.code == "image-material-unpublished"
            assert calls == 2
        finally:
            store.close()


def test_generated_read_rejects_caller_supplied_path_digest_and_unpublished_job() -> None:
    _generation, _studio, reader, _composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    job_store_module = importlib.import_module(f"{_GENERATION_PACKAGE}.image_job_store")
    context_id = "imgctx_" + "1" * 32
    work_id = "imgwork_" + "2" * 32
    revision_id = "imgrev_" + "3" * 32
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary) / "image-materials"
        (root / "materials").mkdir(parents=True)
        authority = reader.ImagePublishedMaterialReadAuthority(
            image_store=SimpleNamespace(load=lambda _context: {}),
            job_store=SimpleNamespace(get_job=lambda _job: {}),
            material_root=root,
            boundary=_HandleBoundary(),
        )
        with pytest.raises(reader.ImageMaterialReadError) as invalid_tuple:
            authority.read((context_id, work_id, revision_id, "imgmat_" + "4" * 32, "extra"))
        assert invalid_tuple.value.code == "image-material-source-invalid"

        store = job_store_module.ImageProducerJobStore(Path(temporary) / "jobs.sqlite3")
        try:
            job = _published_job(contract, _png(), store)
            artifact = contract.build_generated_artifact_ref(job)
            state = _generated_state(
                contract,
                context_id=context_id,
                work_id=work_id,
                revision_id=revision_id,
                artifact=artifact,
            )
            job["state"] = "ready"
            unpublished_authority = reader.ImagePublishedMaterialReadAuthority(
                image_store=_StateStore(state),
                job_store=SimpleNamespace(get_job=lambda _job: job),
                material_root=root,
                boundary=_HandleBoundary(),
            )
            with pytest.raises(reader.ImageMaterialReadError) as unpublished:
                unpublished_authority.read((context_id, work_id, revision_id, artifact["material_id"]))
            assert unpublished.value.code == "image-material-unpublished"
        finally:
            store.close()


def test_composition_root_owns_one_canonical_material_root_for_ingest_and_read() -> None:
    _generation, studio, _reader, composition = _load_components()
    with tempfile.TemporaryDirectory() as temporary:
        home = Path(temporary) / "hermes-home"
        composition._active_hermes_home = lambda: home
        root = composition.ImageFilmCompositionRoot.open()
        try:
            canonical = home / "plugin-data" / "film-suite" / "image-materials"
            assert root._image_material_root == canonical
            assert root._image_ingestor.material_root == canonical
            assert root._image_ingestor.stage_root == canonical / ".image-staging"
            assert root._image_material_reader.material_root == canonical
            assert (canonical / "materials").is_dir()
            assert (canonical / ".image-staging").is_dir()
            assert root._image_ingestor.boundary is root._image_material_reader.boundary
            assert type(root._image_boundary) is not studio.PathBoundary
        finally:
            root.close()


def test_root_owned_ingestor_publishes_only_under_the_canonical_material_root() -> None:
    generation, _studio, _reader, composition = _load_components()
    contract = importlib.import_module(f"{_GENERATION_PACKAGE}.image_contract")
    payload = _png()
    basis = {
        "context_id": "imgctx_" + "1" * 32,
        "work_id": "imgwork_" + "2" * 32,
        "basis_kind": "saved_revision",
        "revision_id": "imgrev_" + "3" * 32,
        "draft_generation": None,
        "basis_content_sha256": "9" * 64,
    }
    snapshot = contract.build_snapshot(
        "root ingest",
        1,
        16,
        16,
        basis,
        {"mode": "current", "owner_token": "owner-token", "expected_revision": 0},
    )
    with tempfile.TemporaryDirectory() as temporary:
        home = Path(temporary) / "hermes-home"
        composition._active_hermes_home = lambda: home
        root = composition.ImageFilmCompositionRoot.open()
        try:
            job, replay = root._producer_jobs.accept("root-ingest", snapshot, client_request_id="root-ingest")
            assert replay is False
            job_id = job["image_producer_job_id"]
            root._producer_jobs.mark_submitting(job_id)
            root._producer_jobs.record_submission_attempt(job_id)
            job = root._producer_jobs.bind_provider_prompt(job_id, "provider-root-ingest")
            root._producer_jobs.transition(job_id, "running")
            job = root._producer_jobs.transition(job_id, "ready")
            evidence = {
                "provider_id": contract.PROVIDER_ID,
                "provider_prompt_id": job["provider"]["prompt_id"],
                "target_id": contract.TARGET_ID,
                "capability_manifest_sha256": job["capability_manifest_sha256"],
                "api_graph_sha256": job["api_graph_sha256"],
                "request_snapshot_sha256": job["request_snapshot_sha256"],
                "context_basis": job["context_basis"],
                "result_sha256": hashlib.sha256(payload).hexdigest(),
            }
            result = root._image_ingestor.ingest_and_publish(
                job_id,
                stream=[payload],
                descriptor_count=1,
                descriptor={
                    "filename": "output.png",
                    "subfolder": "",
                    "type": "temp",
                    "mime_type": "image/png",
                    "extension": ".png",
                },
                result_evidence=evidence,
            )
            digest = hashlib.sha256(payload).hexdigest()
            canonical = home / "plugin-data" / "film-suite" / "image-materials"
            assert result["state"] == "published"
            assert (canonical / "materials" / f"{digest}.png").read_bytes() == payload
            assert list((canonical / ".image-staging").iterdir()) == []
        finally:
            root.close()
