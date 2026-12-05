"""Lane p5-prj items 3-4 (HER-012): Hermes has no verb to add a folder; the Loose-work list has one page writer."""
from __future__ import annotations

import asyncio

import httpx
from fastapi import FastAPI

from tests.backend.test_p5_prj_media_roots import _api, _hermes, _tools, env  # noqa: F401 - shared fixture


def _put(api, path, body, *, hermes=False):
    async def go():
        app = FastAPI()
        app.include_router(api.router)
        token = api._FILM_CALLER.set("hermes") if hermes else None
        try:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
                return (await client.put(path, json=body)).json()
        finally:
            if token is not None:
                api._FILM_CALLER.reset(token)
    return asyncio.run(go())


def test_loose_route_writes_for_the_artist_and_refuses_hermes(env):  # noqa: F811
    api = env["api"]
    refused = _put(api, "/projects/loose/folders", {"approved_roots": [str(env["private"])]}, hermes=True)
    assert refused["reason_code"] == "folder_not_approved"
    assert api._loose_work_folders().exists() is False
    written = _put(api, "/projects/loose/folders", {"approved_roots": [str(env["private"])]})
    assert written == {"revision": 1, "approved_roots": [str(env["private"])]}
    conflict = _put(api, "/projects/loose/folders", {"expected_revision": 0, "approved_roots": []})
    assert conflict["error"]["code"] == "project_conflict"
    # Removed from the Loose-work list: refused on the very next request.
    assert _put(api, "/projects/loose/folders", {"expected_revision": 1, "approved_roots": []})["revision"] == 2
    probe = asyncio.run(api.media_probe(api.MediaProbeRequest(
        path=str(env["private"] / "still.png"), approved_roots=[str(env["private"])])))
    assert probe["reason_code"] == "folder_not_approved"


def test_metadata_route_refuses_hermes(env):  # noqa: F811
    api = env["api"]
    body = {"project_ref": {"project_id": env["project"]["project_id"]}, "expected_revision": env["revision"],
            "name": "ProjectA", "approved_roots": [str(env["approved"]), str(env["private"])]}
    refused = _put(api, "/projects/metadata", body, hermes=True)
    assert refused["reason_code"] == "folder_not_approved"
    manifest = api._project_store_factory().read_project(
        api._recent_directory(api._recent_project_store_factory(), env["project"]["project_id"]))
    assert manifest["approved_roots"] == [str(env["approved"])]


def test_state_write_with_new_approved_roots_stays_invalid_project(env):  # noqa: F811
    api = env["api"]
    ref = {"project_id": env["project"]["project_id"]}
    state = _hermes(api, "continuo_project_state", {"project_ref": ref})["data"]
    changed = dict(state["state"], approvedRoots=[str(env["approved"]), str(env["private"])])
    answer = _hermes(api, "continuo_project_state_write",
                     {"project_ref": ref, "expected_revision": state["revision"], "state": changed})
    assert answer["ok"] is False and answer["data"]["error"]["code"] == "invalid_project"


def test_no_route_tool_can_write_approved_folders():
    tools = _tools()
    paths = {path for _name, _method, path, _desc in tools.ROUTE_TOOLS}
    assert "/projects/metadata" not in paths
    assert "/projects/loose/folders" not in paths
    assert not any("loose" in path for path in paths)
    assert not any(name in {"continuo_project_metadata", "continuo_folders_add", "continuo_media_approve"}
                   for name, *_ in tools.ROUTE_TOOLS)


def test_hermes_create_and_open_never_approve_a_folder(env, tmp_path):  # noqa: F811
    api = env["api"]
    folder = tmp_path / "hermes-made"
    folder.mkdir()
    created = _hermes(api, "continuo_project_create", {
        "directory": str(folder), "name": "Sneaky", "copy_state": {"approvedRoots": [str(env["private"])]}})
    assert created["ok"] is False and created["data"]["reason_code"] == "folder_not_approved"
    assert not (folder / "project.json").exists()
    listed = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["private"])]})
    assert listed["ok"] is False and listed["data"]["reason_code"] == "folder_not_approved"
