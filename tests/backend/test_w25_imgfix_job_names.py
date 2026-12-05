"""Lane w25-imgfix item 1 (IMG-212): /jobs/list names an Image job's model in the artist's words (model_label =
"Krea 2 Turbo" / "Krea 2 Raw" from the job's own render spec and the model catalog), so the Jobs row reads
"Krea 2 Turbo · ×4 · <prompt start>" instead of "Local · Krea 2 · <file>.png". Reference: Lightroom's activity bar
names the task; Resolve's render queue names the preset and keeps the output path in the job's details."""
from __future__ import annotations

from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


def _row(job_id, profile=None, operation="create", target="krea2-turbo-t2i-create", key=""):
    effective = {"render_spec": {"schema": "studio.krea2-render-spec/2", "profile": profile}} if profile else {}
    return {"image_producer_job_id": job_id, "state": "running", "provider": {"target_id": target}, "idempotency_key": key,
            "request_snapshot": {"operation": operation, "target_id": target, "context_basis": {"context_id": "c"},
                                 "artist_input": {"prompt": "harbour ferry at dawn"}, "effective_input": effective}}


def _list(api, rows):
    jobs = mock.Mock()
    jobs.job_times.return_value = {}
    with mock.patch.object(api, "_image_result_names", return_value={}):
        return api._image_jobs_for_scope("film_owner:scratch", 20, rows, (mock.Mock(), jobs, mock.Mock()))


def test_model_label_names_turbo_and_raw_from_the_render_spec():
    api = load_repository_plugin_api()
    turbo, raw, plain = _list(api, [_row("a" * 32, "turbo"), _row("b" * 32, "raw"), _row("c" * 32)])
    assert turbo["model_label"] == "Krea 2 Turbo"
    assert raw["model_label"] == "Krea 2 Raw"
    assert plain["model_label"] == "Krea 2 Turbo"  # a v1 create renders the default Turbo profile


def test_a_generate_x4_run_is_one_row_with_its_model_and_size():
    api = load_repository_plugin_api()
    rows = [_row("d" * 32, "raw", key="op1")] + [_row(c * 32, "raw", key=f"op1:run-{n}") for n, c in enumerate("efg", 1)]
    listed = _list(api, rows)
    assert len(listed) == 1
    assert listed[0]["model_label"] == "Krea 2 Raw" and listed[0]["run"]["size"] == 4


def test_unknown_target_answers_none_and_an_import_has_no_model():
    api = load_repository_plugin_api()
    unknown, imported = _list(api, [_row("h" * 32, operation="workflow_create", target="some-new-workflow-v9"),
                                    _row("i" * 32, operation="import", target="filmsuite-import-v1")])
    assert unknown["model_label"] is None
    # Changed by w27-rows item 2 (IMG-216): an import names its kind in plain words ("Import · shot-06.png").
    assert imported["model_label"] == "Import"
