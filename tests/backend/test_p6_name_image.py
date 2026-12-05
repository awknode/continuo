"""Lane p6-name item 2c (PRJ-002, GEM-068, Project decisions 2 + 10): Image results are named by the project rule.

- Image submit reserves <Project>_image_free_<take>_<date>.png per job; /jobs/list answers it while the job runs.
- Keep writes the picture to <output>/<that name>; a typed file name wins; keeping again reuses the file.
- Loose work (film_owner:scratch) has no rule name.
"""
from __future__ import annotations

import re
from pathlib import Path
from unittest import mock

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture

JOB_A = "imgjob_" + "a" * 32
JOB_B = "imgjob_" + "b" * 32


def _scope(env):  # noqa: F811
    return "film_owner:" + env["project"]["project_id"]


def _out(env):  # noqa: F811
    return env["approved"].parent / "project" / "output"


def test_submit_reserves_rule_names_and_jobs_list_shows_them_while_running(env):  # noqa: F811
    api = env["api"]
    names = api._image_result_names_reserve(_scope(env), [JOB_A, JOB_B])
    assert re.fullmatch(r"ProjectA_image_free_1_\d{8}-\d{6}\.png", names[JOB_A]), names
    assert re.fullmatch(r"ProjectA_image_free_2_\d{8}-\d{6}\.png", names[JOB_B]), names
    assert api._image_result_names_reserve(_scope(env), [JOB_A]) == {JOB_A: names[JOB_A]}  # a replay keeps its name
    row = {"image_producer_job_id": JOB_A, "state": "running", "provider": {"target_id": "krea2-turbo"},
           "request_snapshot": {"context_basis": {"context_id": "c"}, "artist_input": {"prompt": "harbour"}}}
    jobs = mock.Mock()
    jobs.job_times.return_value = {}
    listed = api._image_jobs_for_scope(_scope(env), 10, [row], (mock.Mock(), jobs, mock.Mock()))
    assert listed[0]["result_name"] == names[JOB_A] and listed[0]["label"] == "harbour"
    assert api._image_result_names_reserve("film_owner:scratch", [JOB_A]) == {}


def test_keep_writes_the_picture_to_the_output_folder_under_its_name(env):  # noqa: F811
    api = env["api"]
    names = api._image_result_names_reserve(_scope(env), [JOB_A])
    first = api._image_keep_to_output(_scope(env), JOB_A, b"png-bytes")
    assert first == names[JOB_A]
    assert (_out(env) / first).read_bytes() == b"png-bytes"
    assert api._image_keep_to_output(_scope(env), JOB_A, b"png-bytes") == first  # kept again: the same file
    assert sorted(p.name for p in _out(env).iterdir()) == [first]
    typed = api._image_keep_to_output(_scope(env), JOB_B, b"other", typed="Harbour at dusk")
    assert typed == "Harbour at dusk.png" and (_out(env) / typed).read_bytes() == b"other"
    assert api._image_keep_to_output("film_owner:scratch", JOB_A, b"x") is None


def test_the_keep_route_writes_the_file_and_answers_its_name():
    from tests.backend.helpers import repository_root
    text = (repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "image" / "producer_1.py").read_text(encoding="utf-8")
    keep = text[text.index("async def image_producer_keep("):text.index("def _image_revision_summary(")]
    assert "file_name = await _image_keep_file(handoff, request)" in keep and '"file_name": file_name' in keep
    submit = text[text.index("async def image_producer_submit("):]
    assert "_image_result_names_reserve(" in submit and '"result_name": result_names.get(' in submit
