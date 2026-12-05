"""w35-ui-3 (critic run 3 #11): an Ideogram picture is titled by the artist's words, never by the built JSON caption.

Ideogram 4 reads a structured JSON caption; the page builds it from the artist's plain words ("A red circle on white")
and the ledger keeps that caption as the job's prompt (the snapshot is rebuilt byte-exactly, so it is not changed).
Jobs, Media and the Image stage named the run '{"high_level_description":...'. The page now sends the words as
``title`` on workflow-submit; the title names the job (Jobs label, Media label, status ``title``), the caption stays the
prompt (metadata). A job without a title (written before) reads the caption's own summary sentence.
"""
from __future__ import annotations

import json
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api

CAPTION = json.dumps({"high_level_description": "A quiet cinematic medium shot of a red circle, on white, in soft natural light.",
                      "style_description": {"medium": "Photograph"}, "compositional_deconstruction": {"background": "White", "elements": []}})


def _row(job_id, prompt):
    return {"image_producer_job_id": job_id, "state": "published", "provider": {"target_id": "ideogram4-create-v1"}, "idempotency_key": "",
            "request_snapshot": {"operation": "workflow_create", "target_id": "ideogram4-create-v1", "context_basis": {"context_id": "c"},
                                 "artist_input": {"prompt": prompt}, "effective_input": {}}}


def _list(api, rows):
    jobs = mock.Mock()
    jobs.job_times.return_value = {}
    with mock.patch.object(api, "_image_result_names", return_value={}):
        return api._image_jobs_for_scope("film_owner:scratch", 50, rows, (mock.Mock(), jobs, mock.Mock()))


def test_the_artists_words_title_a_json_caption_job(tmp_path):
    api = load_repository_plugin_api()
    job = "imgjob_" + "a" * 32
    with mock.patch.object(api, "_image_job_titles_dir", return_value=tmp_path):
        api._image_job_title_write([job], "  A red circle\non white ")
        (row,) = _list(api, [_row(job, CAPTION)])
        assert row["label"] == "A red circle on white", row
        assert api._image_human_prompt(job, CAPTION) == "A red circle on white"
        # write-once: a replay never renames the job
        api._image_job_title_write([job], "something else")
        assert api._image_job_title(job) == "A red circle on white"


def test_an_untitled_caption_job_reads_its_summary_never_json(tmp_path):
    api = load_repository_plugin_api()
    with mock.patch.object(api, "_image_job_titles_dir", return_value=tmp_path):
        (row,) = _list(api, [_row("imgjob_" + "b" * 32, CAPTION)])
    assert not row["label"].startswith("{"), row
    assert row["label"].startswith("A quiet cinematic medium shot of a red circle"), row


def test_a_plain_prompt_is_its_own_title(tmp_path):
    api = load_repository_plugin_api()
    with mock.patch.object(api, "_image_job_titles_dir", return_value=tmp_path):
        (row,) = _list(api, [_row("imgjob_" + "c" * 32, "A red circle on white")])
    assert row["label"] == "A red circle on white"


def test_workflow_submit_takes_a_title():
    api = load_repository_plugin_api()
    body = {"schema": "studio.image-workflow-request/1", "owner_scope": "film_owner:scratch", "operation_id": "imgop_" + "d" * 32,
            "target_id": "ideogram4-create-v1", "prompt": CAPTION, "controls": {}, "references": [], "title": "A red circle on white"}
    assert api.ImageWorkflowSubmitRequest.model_validate(body).title == "A red circle on white"
