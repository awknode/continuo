"""w27-rows IMG-213 scope extension: a Deliver export Hermes starts is listed by "hermes".

Maintainer report (continuo_jobs_list, Sample film 9): export jobs Hermes started with
continuo_timeline_export (tlexp #14-#18) read ``by: "artist"`` while its continuo_video_submit takes read "hermes".
The export route now notes the new job's author like the Shoot / Image submit paths (job_authors_1.py: the agent
tool dispatch sets _FILM_CALLER = "hermes"); a page export stays the artist's.
"""
from __future__ import annotations

import contextvars
from unittest import mock

import pytest

from tests.backend.test_timeline_export_route import FFMPEG, FFPROBE, _call, _finish, env  # noqa: F401 - shared fixture

pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")


def _by(api, job_id):
    jobs = [{"job_id": job_id}]
    api._job_authors_apply(jobs)
    return jobs[0]["by"]


def test_an_export_hermes_starts_is_listed_by_hermes_and_a_page_export_by_the_artist(env, tmp_path):
    api = env["api"]
    with mock.patch.object(api, "_job_authors_path", return_value=tmp_path / "job-authors.sqlite3"):
        hermes = _finish(env, _call(env, "continuo_timeline_export", dict(env["body"], kind="edl"))["data"])
        assert hermes["job_id"].startswith("tlexp_"), hermes
        assert _by(api, hermes["job_id"]) == "hermes"
        # The page's own request: the same route without the agent marker.
        request = api.TimelineExportRequest.model_validate(dict(env["body"], kind="edl"))
        page = contextvars.copy_context().run(lambda: __import__("asyncio").run(api.projects_timeline_export(request)))
        assert page["job_id"] != hermes["job_id"], page
        assert _by(api, page["job_id"]) == "artist"
