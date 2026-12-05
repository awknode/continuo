"""w27-rows item 2 (P1 IMG-216): every Jobs row names its model / kind in the artist's words.

Maintainer check on Install 132: a P-H3-Image Create job listed model_label null and workflow_label
"p-h3-image-lora-t2i-v1" (its raw id); a Hermes import listed "filmsuite-import-v1". Reference: Lightroom's activity
bar names the task, Resolve's render queue names the preset, never an internal id. Labels are derived from the model
catalog (no hand list): every workflow the catalog offers has a label, an import is "Import".
"""
from __future__ import annotations

from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


def _row(job_id, target, operation="workflow_create", prompt="harbour ferry at dawn"):
    return {"image_producer_job_id": job_id, "state": "succeeded", "provider": {"target_id": target}, "idempotency_key": "",
            "request_snapshot": {"operation": operation, "target_id": target, "context_basis": {"context_id": "c"},
                                 "artist_input": {"prompt": prompt}, "effective_input": {}}}


def _list(api, rows):
    jobs = mock.Mock()
    jobs.job_times.return_value = {}
    with mock.patch.object(api, "_image_result_names", return_value={}):
        return api._image_jobs_for_scope("film_owner:scratch", 50, rows, (mock.Mock(), jobs, mock.Mock()))


def _catalog_workflow_ids(api):
    """Every target id the model catalog offers: suite targets and image workflow descriptors."""
    ids = set()
    for family in api._model_catalog_module.catalog_view()["families"]:
        for variant in family["variants"]:
            ids.update(variant.get("suite_targets") or [])
            target = ((variant.get("workflow") or {}).get("descriptor") or {}).get("target_id")
            if target:
                ids.add(target)
    return sorted(ids)


def test_p_h3_image_create_is_named_by_its_model():
    api = load_repository_plugin_api()
    (row,) = _list(api, [_row("a" * 32, "p-h3-image-lora-t2i-v1")])
    assert row["model_label"] == "P-H3-Image", row
    assert api._job_workflow_label("p-h3-image-lora-t2i-v1") == "Local · P-H3-Image"
    assert api._job_workflow_label("p-h3-image-lora-edit-v1") == "Local · P-H3-Image Edit"


def test_an_import_is_named_import_with_its_file_and_keeps_its_stored_id():
    api = load_repository_plugin_api()
    (row,) = _list(api, [_row("b" * 32, "filmsuite-import-v1", operation="import", prompt="shot-06.png")])
    assert row["model_label"] == "Import" and row["label"] == "shot-06.png", row
    assert row["target_id"] == "filmsuite-import-v1"  # stored jobs keep their id; only the words change
    assert api._job_workflow_label("filmsuite-import-v1") == "Import"


def test_every_catalog_workflow_has_a_label():
    api = load_repository_plugin_api()
    ids = _catalog_workflow_ids(api)
    assert len(ids) >= 15, ids
    rows = _list(api, [_row(f"{n:032x}", target) for n, target in enumerate(ids, 1)])
    by_target = {row["target_id"]: row for row in rows}
    missing = [t for t in ids if not by_target[t]["model_label"] or by_target[t]["model_label"] == t]
    assert not missing, f"workflows without a model_label: {missing}"
    raw = [t for t in ids if api._job_workflow_label(t) in (t, None) or t in api._job_workflow_label(t)]
    assert not raw, f"workflow_label shows the raw id: {raw}"
