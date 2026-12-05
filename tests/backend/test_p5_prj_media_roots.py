"""Lane p5-prj (HER-012, BCK-001): media routes read approved folders from the server, not the request.

- Hermes naming a folder no project approved (e.g. Documents) is refused with folder_not_approved.
- A request without project_ref: server list = the Loose-work list only (p5b-prj: the Recent-projects union is gone).
- A request with project_ref: that project's manifest only.
- Removing a folder in PUT /projects/metadata revokes it on the very next request (no cache).
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
from pathlib import Path
from unittest import mock

import pytest
from PIL import Image

from tests.backend.helpers import load_repository_plugin_api, repository_root


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


def _tools():
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("p5_prj_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def env(_api, monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    monkeypatch.setattr(_api, "MEDIA_PROBE_CACHE", {})
    home = tmp_path / "home"
    home.mkdir()
    recent = _api.studio_core.RecentProjectStore(hermes_home=home)
    patches = [
        mock.patch.object(_api, "_recent_project_store_factory", return_value=recent),
        mock.patch.object(_api, "_project_store_factory", return_value=recent.project_store),
        mock.patch.object(_api, "_image_film_root", return_value=mock.Mock()),
    ]
    for p in patches:
        p.start()
    approved = tmp_path / "approved"
    private = tmp_path / "Documents"
    for folder in (approved, private):
        folder.mkdir()
        Image.new("RGB", (8, 8), (40, 80, 120)).save(folder / "still.png")
    project_dir = tmp_path / "project"
    project_dir.mkdir()
    created = asyncio.run(_api.projects_create(_api.ProjectCreateRequest(directory=str(project_dir), name="ProjectA")))
    project = created["project"]
    meta = asyncio.run(_api.projects_metadata(_api.ProjectMetadataRequest(
        project_ref=_api.ProjectReference(project_id=project["project_id"]), expected_revision=project["revision"],
        name="ProjectA", approved_roots=[str(approved)])))
    yield {"api": _api, "approved": approved, "private": private, "project": project, "revision": meta["revision"]}
    for p in patches:
        p.stop()


def _hermes(api, name, args):
    return json.loads(asyncio.run(_tools().handlers_for(api)[name](args)))


def _names(result):
    return {asset["name"] for asset in result.get("assets", [])}


def test_hermes_media_list_of_a_foreign_folder_is_refused(env):
    answer = _hermes(env["api"], "continuo_media_list", {"approved_roots": [str(env["private"])]})
    assert answer["ok"] is False
    assert answer["data"]["reason_code"] == "folder_not_approved"
    # w45-s10 item 3 (behaviour changed on purpose, at least as strict): the refusal names the refused folder and that
    # only the artist approves it; the short text stays in error.
    assert answer["data"]["error"] == "Folder not approved."
    assert answer["data"]["folder"] == str(env["private"]) and str(env["private"]) in answer["data"]["message"]
    assert answer["data"]["message"].startswith("Folder not approved for ") and "artist" in answer["data"]["message"]
    assert "assets" not in answer["data"]


def test_hermes_media_probe_of_a_foreign_file_is_refused(env):
    answer = _hermes(env["api"], "continuo_media_probe",
                     {"path": str(env["private"] / "still.png"), "approved_roots": [str(env["private"])]})
    assert answer["ok"] is False and answer["data"]["reason_code"] == "folder_not_approved"


def test_hermes_lists_a_folder_its_project_approved(env):
    answer = _hermes(env["api"], "continuo_media_list",
                     {"approved_roots": [str(env["approved"])], "project_ref": {"project_id": env["project"]["project_id"]}})
    assert answer["ok"] is True and _names(answer["data"]) == {"still.png"}


def test_with_project_ref_only_that_manifest_counts(env):
    api = env["api"]
    ref = {"project_id": env["project"]["project_id"]}
    ok = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["approved"])], "project_ref": ref})
    assert ok["ok"] is True and _names(ok["data"]) == {"still.png"}
    # A Loose-work folder is not part of a project request.
    api._loose_work_folders().write([str(env["private"])], expected_revision=None)
    refused = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["private"])], "project_ref": ref})
    assert refused["ok"] is False and refused["data"]["reason_code"] == "folder_not_approved"
    loose = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["private"])]})
    assert loose["ok"] is True and _names(loose["data"]) == {"still.png"}


def test_artist_request_cannot_widen_after_the_loose_list_exists(env):
    api = env["api"]
    api._loose_work_folders().write([], expected_revision=None)
    ref = api.ProjectReference(project_id=env["project"]["project_id"])
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(env["approved"]), str(env["private"])], project_ref=ref)))
    assert _names(listed) == {"still.png"}
    assert all(str(env["private"]) not in json.dumps(a) for a in listed["assets"])
    probe = asyncio.run(api.media_probe(api.MediaProbeRequest(
        path=str(env["private"] / "still.png"), approved_roots=[str(env["private"])], project_ref=ref)))
    assert probe["reason_code"] == "folder_not_approved"


def test_removing_a_folder_revokes_it_on_the_next_request(env):
    api = env["api"]
    path = str(env["approved"] / "still.png")
    ref = api.ProjectReference(project_id=env["project"]["project_id"])
    first = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=path, approved_roots=[str(env["approved"])], project_ref=ref, format="data_url")))
    assert getattr(first, "status_code", 200) == 200
    asyncio.run(api.projects_metadata(api.ProjectMetadataRequest(
        project_ref=api.ProjectReference(project_id=env["project"]["project_id"]), expected_revision=env["revision"],
        name="ProjectA", approved_roots=[])))
    again = asyncio.run(api.media_probe(api.MediaProbeRequest(path=path, approved_roots=[str(env["approved"])], project_ref=ref)))
    assert again["reason_code"] == "folder_not_approved"
    thumb = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=path, approved_roots=[str(env["approved"])], project_ref=ref)))
    assert thumb.status_code == 403 and json.loads(thumb.body)["reason_code"] == "folder_not_approved"
    hermes = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["approved"])], "project_ref": {"project_id": env["project"]["project_id"]}})
    assert hermes["ok"] is False and hermes["data"]["reason_code"] == "folder_not_approved"
