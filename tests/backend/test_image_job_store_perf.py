"""Image ledger read cost and catalog caching.

Reads validate only what they return: ``get_job`` decodes one row and
``list_recent(limit=k)`` decodes k rows, whatever the ledger size.  The
whole-ledger quarantine relation check still guards store open and every
write transaction.  The render-spec LoRA list and the default model catalog
are cached per (path, mtime_ns, size) and refresh when the file changes.
"""
from __future__ import annotations

import importlib
import importlib.util
import json
import os
import sqlite3
import sys
from pathlib import Path
from types import ModuleType
from unittest import mock

import pytest

from tests.backend.helpers import repository_root

_PACKAGE_NAME = "image_job_store_perf_test_generation"


def _load_package() -> ModuleType:
    generation_dir = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME, generation_dir / "__init__.py", submodule_search_locations=[str(generation_dir)]
    )
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return package


@pytest.fixture(scope="module")
def mods():
    _load_package()
    yield {name: importlib.import_module(f"{_PACKAGE_NAME}.{name}")
           for name in ("image_contract", "image_job_store", "krea2_render_spec", "model_catalog")}
    for name in list(sys.modules):
        if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
            sys.modules.pop(name, None)


BASIS = {"context_id": "imgctx_" + "1" * 32, "work_id": "imgwork_" + "2" * 32, "basis_kind": "saved_revision",
         "revision_id": "imgrev_" + "3" * 32, "draft_generation": None, "basis_content_sha256": "9" * 64}
POLICY = {"mode": "current", "owner_token": "owner-token", "expected_revision": 0}


def _snapshot(contract, index: int) -> dict:
    return contract.build_snapshot(f"perf prompt {index}", index, 16, 16, dict(BASIS), dict(POLICY))


def _seed(mods, store, count: int) -> list[str]:
    ids = []
    for index in range(count):
        job, replay = store.accept(f"perf-{index}", _snapshot(mods["image_contract"], index), client_request_id=f"perf-{index}")
        assert not replay
        ids.append(job["image_producer_job_id"])
    return ids


@pytest.fixture()
def store(mods, tmp_path):
    instance = mods["image_job_store"].ImageProducerJobStore(tmp_path / "ledger.sqlite3")
    yield instance
    instance.close()


class _DecodeCounter:
    def __init__(self, store_type):
        self.original = store_type.__dict__["_decode_job_row"].__func__
        self.calls = 0

    def __call__(self, row):
        self.calls += 1
        return self.original(row)


def _count_decodes(mods):
    store_type = mods["image_job_store"].ImageProducerJobStore
    counter = _DecodeCounter(store_type)
    return counter, mock.patch.object(store_type, "_decode_job_row", staticmethod(counter))


def _insert_quarantine(db: Path, record_id: str, owner: str, ordinal: int = 0) -> None:
    connection = sqlite3.connect(db)
    try:
        connection.execute(
            """
            INSERT INTO image_producer_quarantine (
                record_id, image_producer_job_id, ordinal, reason, original_state,
                result_sha256, evidence_json, payload, recoverable, created_at
            ) VALUES (?, ?, ?, 'forged', 'accepted', NULL, NULL, NULL, 1, 0.0)
            """,
            (record_id, owner, ordinal),
        )
        connection.commit()
    finally:
        connection.close()


def _persist_envelope(mods, db: Path, job: dict) -> None:
    connection = sqlite3.connect(db)
    try:
        connection.execute(
            "UPDATE image_producer_jobs SET job_json = ?, state = ?, provider_prompt_id = ? WHERE image_producer_job_id = ?",
            (mods["image_contract"].canonical_bytes(job).decode("utf-8"), job["state"], job["provider"]["prompt_id"],
             job["image_producer_job_id"]),
        )
        connection.commit()
    finally:
        connection.close()


# --- (a) read cost does not scale with ledger size ---------------------------

def test_get_job_and_list_recent_decode_only_the_rows_they_return(mods, store):
    ids = _seed(mods, store, 24)
    counter, patch = _count_decodes(mods)
    with patch:
        job = store.get_job(ids[3])
        assert job["image_producer_job_id"] == ids[3]
        assert counter.calls == 1
        counter.calls = 0
        recent = store.list_recent(limit=5)
        assert [item["image_producer_job_id"] for item in recent] == ids[::-1][:5]
        assert counter.calls == 5
        counter.calls = 0
        everything = store.list_recent(limit=200)
        assert len(everything) == 24
        assert counter.calls == 24


def test_list_recent_returns_quarantine_evidence_checked_per_row(mods, store):
    ids = _seed(mods, store, 4)
    store.quarantine(ids[1], "first")
    store.quarantine(ids[1], "second")
    listed = {job["image_producer_job_id"]: job for job in store.list_recent(limit=10)}
    assert len(listed) == 4
    assert len(listed[ids[1]]["quarantine_record_ids"]) == 2
    assert listed[ids[1]] == store.get_job(ids[1])


# --- (b) integrity is still enforced -----------------------------------------

def test_orphan_quarantine_row_is_rejected_on_write_and_on_open(mods, store):
    ids = _seed(mods, store, 2)
    _insert_quarantine(store.path, "imgq_" + "e" * 32, "imgjob_" + "0" * 32)
    schema_error = mods["image_job_store"].ImageSchemaError
    with pytest.raises(schema_error):
        store.transition(ids[0], "failed")
    with pytest.raises(schema_error):
        store.accept("perf-new", _snapshot(mods["image_contract"], 99), client_request_id="perf-new")
    with pytest.raises(schema_error):
        mods["image_job_store"].ImageProducerJobStore(store.path)
    assert store.get_job(ids[0])["state"] == "accepted"


def test_mismatched_quarantine_ids_reject_own_read_every_write_and_open(mods, store):
    good, bad = _seed(mods, store, 2)
    job = store.get_job(bad)
    job["state"] = "quarantined"
    job["quarantine_record_ids"] = ["imgq_" + "f" * 32]
    job["last_quarantine_record_id"] = job["quarantine_record_ids"][0]
    job["quarantine_reason"] = "forged"
    _persist_envelope(mods, store.path, job)
    schema_error = mods["image_job_store"].ImageSchemaError
    with pytest.raises(schema_error):
        store.get_job(bad)
    # A read validates what it returns: the healthy job stays readable and
    # the listing skips only the broken row.
    assert store.get_job(good)["image_producer_job_id"] == good
    assert [item["image_producer_job_id"] for item in store.list_recent(limit=10)] == [good]
    # Every write still checks the whole ledger, so nothing new commits.
    with pytest.raises(schema_error):
        store.transition(good, "failed")
    assert store.get_job(good)["state"] == "accepted"
    with pytest.raises(schema_error):
        mods["image_job_store"].ImageProducerJobStore(store.path)


def test_unlisted_own_quarantine_row_rejects_its_job_read(mods, store):
    good, owner = _seed(mods, store, 2)
    _insert_quarantine(store.path, "imgq_" + "d" * 32, owner)
    schema_error = mods["image_job_store"].ImageSchemaError
    with pytest.raises(schema_error):
        store.get_job(owner)
    assert store.get_job(good)["image_producer_job_id"] == good
    with pytest.raises(schema_error):
        store.transition(good, "failed")


# --- (c) catalog caches refresh when the file changes -------------------------

def _bump(path: Path, content: str) -> None:
    before = path.stat().st_mtime_ns
    path.write_text(content, encoding="utf-8")
    os.utime(path, ns=(before + 2_000_000_000, before + 2_000_000_000))


def test_catalog_lora_files_is_cached_and_refreshes_on_change(mods, tmp_path):
    spec = mods["krea2_render_spec"]
    catalog = tmp_path / "krea2-builder-catalog.v1.json"
    catalog.write_text(json.dumps({"options": [{"axis": "lora", "file": "a.safetensors"}]}), encoding="utf-8")
    reads = []
    original_text, original_bytes = Path.read_text, Path.read_bytes

    def read_text(self, *args, **kwargs):
        if self == catalog:
            reads.append(self)
        return original_text(self, *args, **kwargs)

    def read_bytes(self):
        if self == catalog:
            reads.append(self)
        return original_bytes(self)

    with mock.patch.object(spec, "CATALOG", catalog), \
         mock.patch.object(Path, "read_text", read_text), mock.patch.object(Path, "read_bytes", read_bytes):
        assert spec.catalog_lora_files() == {"a.safetensors"}
        first = spec.catalog_lora_files()
        first.add("caller-mutation.safetensors")
        assert spec.catalog_lora_files() == {"a.safetensors"}
        assert len(reads) == 1
        _bump(catalog, json.dumps({"options": [{"axis": "lora", "file": "a.safetensors"},
                                               {"axis": "lora", "file": "b.safetensors"}]}))
        assert spec.catalog_lora_files() == {"a.safetensors", "b.safetensors"}
        assert len(reads) == 2


def test_default_model_catalog_is_shared_for_readers_copied_for_callers(mods, tmp_path):
    mc = mods["model_catalog"]
    view = mc.catalog_view()
    assert mc.catalog_view() is view
    copied = mc.load_catalog()
    assert copied == view and copied is not view
    copied["families"].clear()
    assert mc.load_catalog()["families"] == view["families"] != []

    source = tmp_path / "model_catalog.v1.json"
    raw = json.loads(mc.CATALOG_PATH.read_text(encoding="utf-8"))
    source.write_text(json.dumps(raw), encoding="utf-8")
    with mock.patch.object(mc, "CATALOG_PATH", source):
        before = mc.catalog_view()
        assert mc.catalog_view() is before
        raw["families"][0]["label"] = "Changed label"
        _bump(source, json.dumps(raw))
        after = mc.catalog_view()
        assert after["families"][0]["label"] == "Changed label"
        assert mc.load_catalog()["families"][0]["label"] == "Changed label"
    assert mc.catalog_view()["families"][0]["label"] == view["families"][0]["label"]
