"""Lane p13b-cut item 3: a timeline export (or its status read) with wait_ms above the limit names the field.

Base 9d818dfa answered both with ``invalid_project`` / "Project request is invalid" (FiniteValidationRoute maps
every request-model failure of a project route to that text). Reference: the named-field answer of /media/feed
(lane w11-backend U-42, test_named_refusals.py). The agent tool row of the export states the maximum.
"""
from __future__ import annotations

import asyncio
import importlib.util

import httpx
from fastapi import FastAPI

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import load_repository_plugin_api, repository_root

PROJECT_ID = "prj_" + "13" * 16
NAMED = {"error": {"code": "invalid_request", "field": "wait_ms", "message": "The field wait_ms is missing or invalid"}}


def _post(api, path: str, body: dict) -> httpx.Response:
    app = FastAPI()
    app.include_router(api.router)

    async def post() -> httpx.Response:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            return await client.post(path, json=body)

    return asyncio.run(post())


def test_export_and_status_name_wait_ms_over_the_limit() -> None:
    api = load_repository_plugin_api()
    document = support.fixture_document(music_sha="a" * 64)
    document["project_id"] = PROJECT_ID
    export = {"schema": "studio.timeline-export-request/1", "project_ref": {"project_id": PROJECT_ID}, "kind": "fcpxml",
              "document": document, "wait_ms": 20001}
    status = {"project_ref": {"project_id": PROJECT_ID}, "job_id": "tlexp_" + "0" * 32, "wait_ms": 20001}
    for path, body in (("/projects/timeline/export", export), ("/projects/timeline/export/status", status)):
        response = _post(api, path, body)
        print(path, "sent", {k: v for k, v in body.items() if k != "document"}, "->", response.status_code, response.json())
        assert response.status_code == 422, path
        assert response.json() == NAMED, path


def test_export_at_the_limit_is_not_refused_for_wait_ms() -> None:
    """20000 is allowed: the status read of an unknown job answers its own refusal, never the wait_ms one."""
    api = load_repository_plugin_api()
    response = _post(api, "/projects/timeline/export/status", {"project_ref": {"project_id": PROJECT_ID}, "job_id": "tlexp_" + "0" * 32, "wait_ms": 20000})
    assert response.json() != NAMED
    assert "wait_ms" not in str(response.json())


def test_export_tool_rows_state_the_maximum() -> None:
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("p13b_cut_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    rows = {row[0]: row[3] for row in module.ROUTE_TOOLS}
    for name in ("continuo_timeline_export", "continuo_timeline_export_status"):
        assert "wait_ms (at most 20000 ms) long-polls" in rows[name], name
