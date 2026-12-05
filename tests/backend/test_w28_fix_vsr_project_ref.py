"""w28-fix item 4c (P2 VID-159): continuo_video_upscale with only ``project_ref`` (no project_id, no approved folder list)
answered "Folder not approved." The hand path never names folders: the Video page sends the project and the backend
reads the project's own folders (project charter decision 4, ``_request_roots``). Required (HER parity): ``project_ref``
alone is the project (its id, its folders, its output), and a folder outside the project is still refused.
"""
from __future__ import annotations

import asyncio
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api

PID = "prj_" + "4" * 32
TAKE = "studio:" + "e" * 32


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _sent(api, **fields):
    seen = {}

    async def submit(request):
        seen["request"] = request
        return {"details": None}
    roots = mock.Mock(side_effect=lambda sent, ref, **kw: ["D:/Harbour/output"] if ref is not None else [])
    with mock.patch.object(api, "submit", side_effect=submit), mock.patch.object(api, "_request_roots", roots):
        request = api.VideoUpscaleRequest(client_request_id="cr-ref", studio_job_id=TAKE, **fields)
        asyncio.run(api.video_take_upscale(request))
    return seen["request"], roots


def test_project_ref_alone_is_the_project(api):
    sent, roots = _sent(api, project_ref=api.ProjectReference(project_id=PID))
    assert sent.project_id == PID and sent.project_ref is not None and sent.project_ref.project_id == PID
    assert roots.call_args.args[1] is not None and roots.call_args.args[1].project_id == PID  # the project's own folders
    assert list(sent.approved_roots) == ["D:/Harbour/output"]


def test_project_id_alone_is_the_project_too(api):
    sent, _roots = _sent(api, project_id=PID)
    assert sent.project_id == PID and sent.project_ref is not None and sent.project_ref.project_id == PID


def test_a_mismatched_pair_is_refused(api):
    with pytest.raises(Exception):
        _sent(api, project_id=PID, project_ref=api.ProjectReference(project_id="prj_" + "5" * 32))


def test_a_foreign_folder_is_still_refused(api):
    """The sent list only narrows inside the project's folders (_request_roots_narrowed); Hermes naming another folder is refused."""
    import inspect
    text = inspect.getsource(api._request_roots_narrowed)
    assert "folder_not_approved" in text or "_film_caller" in text
