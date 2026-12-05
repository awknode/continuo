"""Lane w24-models item 3: opening a project never depends on Image (or any module) state.

Install 129: one stored image job naming a moved model made the Image/Film root fail, and with it EVERY project
open (by hand: Start "The project could not be opened."; by Hermes: project_open_failed).  Resolve/Premiere open a
project with offline media; so the project opens from the project store and the failing module is named under
``modules`` in the answer, for open, open-recent and create alike.
"""
from __future__ import annotations

import asyncio
from unittest import mock

import pytest

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture


def _broken_root(api):
    return api._ImageFilmCompositionError("image_film_unavailable")


def test_open_recent_opens_when_the_image_root_cannot_come_up(env):  # noqa: F811
    api, project = env["api"], env["project"]
    with mock.patch.object(api, "_image_film_root", side_effect=_broken_root(api)):
        answer = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=project["project_id"])))
    assert "error" not in answer, answer
    assert answer["project"]["project_id"] == project["project_id"]
    assert answer["modules"]["image"]["state"] == "unavailable"
    assert answer["modules"]["image"]["code"] == "image_film_unavailable"


def test_open_recent_opens_when_the_image_root_refuses_the_project(env):  # noqa: F811
    api, project = env["api"], env["project"]
    root = mock.Mock()
    root.open_project.side_effect = _broken_root(api)
    with mock.patch.object(api, "_image_film_root", return_value=root):
        answer = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=project["project_id"])))
    assert answer["project"]["project_id"] == project["project_id"], answer
    assert answer["modules"]["image"]["code"] == "image_film_unavailable"


def test_open_by_folder_and_create_open_with_a_broken_image_root(env, tmp_path):  # noqa: F811
    api, project = env["api"], env["project"]
    directory = str(tmp_path / "project")
    with mock.patch.object(api, "_image_film_root", side_effect=_broken_root(api)):
        opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=directory)))
        fresh = tmp_path / "fresh"
        fresh.mkdir()
        created = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(fresh), name="Fresh")))
    assert opened["project"]["project_id"] == project["project_id"], opened
    assert opened["modules"]["image"]["state"] == "unavailable"
    assert created["project"]["name"] == "Fresh", created
    assert created["modules"]["image"]["state"] == "unavailable"


def test_a_healthy_root_answers_the_exact_old_shape(env):  # noqa: F811
    api, project = env["api"], env["project"]
    answer = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=project["project_id"])))
    assert "modules" not in answer and "error" not in answer, answer  # no module key when every module is up


def test_a_project_of_another_context_is_still_refused(env):  # noqa: F811
    api, project = env["api"], env["project"]
    root = mock.Mock()
    root.open_project.side_effect = api._ImageFilmCompositionError("project_scope_mismatch")
    with mock.patch.object(api, "_image_film_root", return_value=root):
        answer = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=project["project_id"])))
    assert answer["error"]["code"] == "project_scope_mismatch"


def test_hermes_open_recent_tool_opens_with_a_broken_image_root(env):  # noqa: F811
    from tests.backend.test_p5_prj_media_roots import _hermes
    api, project = env["api"], env["project"]
    with mock.patch.object(api, "_image_film_root", side_effect=_broken_root(api)):
        answer = _hermes(api, "continuo_project_open_recent", {"project_id": project["project_id"]})
    assert answer["ok"] is True, answer
    assert answer["data"]["project"]["project_id"] == project["project_id"]
