"""Lane w45-s4 item 2: a known domain error of the Image routes is a named 4xx, never HTTP 500.

Seen by the release run (w45-s3 finding 2): ``/projects/image-producer/workflow-submit`` answered 500 when no project
was open in the process (``_initialized_image_film_root`` raised ``ImageFilmCompositionError: image_film_unavailable``
outside any handler). An agent whose Hermes restarted read "backend unavailable". Never contacts ComfyUI.
"""
from __future__ import annotations

import asyncio
import json
import secrets
from unittest import mock

import httpx
import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

PROJECT = "prj_" + "a" * 32


def _body(target="anima-turbo-create-v1"):
    return {"schema": "studio.image-workflow-request/1", "owner_scope": f"film_owner:{PROJECT}",
            "operation_id": "imgop_" + secrets.token_hex(16), "target_id": target, "prompt": "A harbour at dusk",
            "controls": {}, "references": []}


@pytest.fixture
def api():
    return load_repository_plugin_api()


def _post(api, path, body):
    tools = load_tools()

    async def go():
        transport = httpx.ASGITransport(app=tools._app_for(api), raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://127.0.0.1") as client:
            return await client.post(path, json=body)
    return asyncio.run(go())


def test_page_submit_without_an_open_project_is_a_named_409(api):
    with mock.patch.object(api, "_IMAGE_FILM_ROOT", None):
        response = _post(api, "/projects/image-producer/workflow-submit", _body())
    assert response.status_code == 409, response.text
    error = response.json()["error"]
    assert error["code"] == "project_not_open"
    assert error["message"] == "No project is open in this Continuo process"


def test_hermes_submit_for_a_project_that_cannot_be_opened_is_named(api):
    composition = api._ImageFilmCompositionError

    class Root:
        def read_cached_project_operations(self, _project_id):
            raise composition("project_unavailable")

    def gone(*_a, **_k):
        raise api.studio_core.ProjectError("project_not_found", "Project not found")

    handlers = load_tools().handlers_for(api)
    with mock.patch.object(api, "_image_film_root", return_value=Root()), \
            mock.patch.object(api, "_recent_directory", gone):
        out = json.loads(asyncio.run(handlers["continuo_image_workflow_submit"](_body())))
    assert out.get("http_status") == 409, out
    assert out["data"]["error"]["code"] == "project_unavailable"
    assert out["data"]["error"]["message"]


def test_hermes_without_any_root_reads_the_fact_not_backend_unavailable(api):
    handlers = load_tools().handlers_for(api)
    with mock.patch.object(api, "_IMAGE_FILM_ROOT", None), \
            mock.patch.object(api, "_film_caller", return_value="artist"):
        out = json.loads(asyncio.run(handlers["continuo_image_workflow_submit"](_body())))
    assert "error" not in out, out
    assert out["http_status"] == 409
    assert out["data"]["error"]["code"] == "project_not_open"


@pytest.mark.parametrize("path", ["/generation/take/finish", "/generation/take/upscale"])
def test_take_routes_name_an_unapproved_folder_instead_of_500(api, path, tmp_path):
    """Sweep: the two take routes built their /submit request outside any handler; a folder nobody approved
    (Hermes naming one) raised _FolderNotApproved through the route: HTTP 500. /submit itself answers it by name."""
    body = {"client_request_id": "cr-s4-folder", "studio_job_id": "studio:" + "b" * 32,
            "approved_roots": [str(tmp_path / "never-approved")]}
    if path.endswith("finish"):
        body.update(upscale=True, rife=False)
    with mock.patch.object(api, "_film_caller", return_value="hermes"):
        response = _post(api, path, body)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["reason_code"] == api._approved_roots_module.REASON_CODE, data
    # w45-s10 item 3 (behaviour changed on purpose, at least as strict): the message names the refused folder and that
    # only the artist approves it; the short text stays in error.
    assert data["error"] == api._approved_roots_module.MESSAGE, data
    assert data["folder"] == str(tmp_path / "never-approved") and str(tmp_path / "never-approved") in data["message"], data
    assert data["message"].startswith("Folder not approved for ") and "artist" in data["message"], data
