"""Lane p12-med item 2 (BCK-001): a removed folder is refused on the very next request, by the server's own list.

Reference: a server-side root list per project, never the caller's list (R3 BCK-001); Project charter decision 4:
"every route takes project_ref and reads the approved folders from the project manifest ... A request can never name
its own folders. Removing a folder in Project settings revokes it on the next request."

On 906ec041 the caller's list was only NARROWED to the server's list: a page that sent no folder (or a stale one)
read nothing ("All media 0"), and a file outside every folder failed with the unnamed "Path is outside every approved
root." instead of ``folder_not_approved``. ``_request_roots`` was also defined twice (``routes/projects/settings_1.py``
redefined it with ``# noqa: F811``).
"""
from __future__ import annotations

import ast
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
    spec = importlib.util.spec_from_file_location("p12_med_agent_tools", path)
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
    folder_a = tmp_path / "A"
    folder_b = tmp_path / "B"
    foreign = tmp_path / "Documents"
    for folder in (folder_a, folder_b, foreign):
        folder.mkdir()
        Image.new("RGB", (8, 8), (40, 80, 120)).save(folder / f"{folder.name.lower()}.png")
    project_dir = tmp_path / "project"
    project_dir.mkdir()
    created = asyncio.run(_api.projects_create(_api.ProjectCreateRequest(directory=str(project_dir), name="ProjectA")))
    project = created["project"]
    ref = _api.ProjectReference(project_id=project["project_id"])
    meta = asyncio.run(_api.projects_metadata(_api.ProjectMetadataRequest(
        project_ref=ref, expected_revision=project["revision"], name="ProjectA", approved_roots=[str(folder_a), str(folder_b)])))
    yield {"api": _api, "a": folder_a, "b": folder_b, "foreign": foreign, "ref": ref, "project": project, "revision": meta["revision"]}
    for p in patches:
        p.stop()


def _hermes(api, name, args):
    return json.loads(asyncio.run(_tools().handlers_for(api)[name](args)))


def _names(result):
    return sorted(asset["name"] for asset in result.get("assets", []))


def _remove_a(env):
    api = env["api"]
    answer = asyncio.run(api.projects_metadata(api.ProjectMetadataRequest(
        project_ref=env["ref"], expected_revision=env["revision"], name="ProjectA", approved_roots=[str(env["b"])])))
    assert answer.get("revision"), answer


def test_the_artist_reads_the_servers_folders_when_the_page_sends_none_it_holds(env):
    api = env["api"]
    for sent in ([], [str(env["foreign"])], [str(env["foreign"]) + "-old-place"]):
        listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=sent, project_ref=env["ref"])))
        assert _names(listed) == ["a.png", "b.png"], (sent, listed)  # base: nothing (the sent list was all there was)
    # A list inside the server's list narrows (the page reads one approved folder); a foreign root never widens it.
    narrowed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(env["a"]), str(env["foreign"])], project_ref=env["ref"])))
    assert _names(narrowed) == ["a.png"]


def test_a_removed_folder_is_refused_on_the_next_request_for_the_artist(env):
    api = env["api"]
    path = str(env["a"] / "a.png")
    first = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=path, approved_roots=[], project_ref=env["ref"], format="data_url")))
    assert getattr(first, "status_code", 200) == 200, first  # base: refused (the page sent no list)
    _remove_a(env)
    for sent in ([], [str(env["a"])], [str(env["a"]), str(env["b"])]):
        again = asyncio.run(api.media_probe(api.MediaProbeRequest(path=path, approved_roots=sent, project_ref=env["ref"])))
        assert again.get("reason_code") == "folder_not_approved", (sent, again)
        thumb = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=path, approved_roots=sent, project_ref=env["ref"])))
        assert thumb.status_code == 403 and json.loads(thumb.body)["reason_code"] == "folder_not_approved"
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(env["a"]), str(env["b"])], project_ref=env["ref"])))
    assert _names(listed) == ["b.png"]


def test_a_removed_folder_is_refused_on_the_next_request_for_hermes(env):
    api = env["api"]
    pref = {"project_id": env["project"]["project_id"]}
    path = str(env["a"] / "a.png")
    listed = _hermes(api, "continuo_media_list", {"project_ref": pref})
    assert listed["ok"] is True and _names(listed["data"]) == ["a.png", "b.png"]  # base: Hermes without a list reads nothing
    _remove_a(env)
    for args in ({"path": path, "project_ref": pref}, {"path": path, "approved_roots": [str(env["a"])], "project_ref": pref}):
        refused = _hermes(api, "continuo_media_probe", args)
        assert refused["ok"] is False and refused["data"]["reason_code"] == "folder_not_approved", (args, refused)
    named = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["a"])], "project_ref": pref})
    assert named["ok"] is False and named["data"]["reason_code"] == "folder_not_approved"
    narrowed = _hermes(api, "continuo_media_list", {"approved_roots": [str(env["b"])], "project_ref": pref})
    assert narrowed["ok"] is True and _names(narrowed["data"]) == ["b.png"]


def test_a_file_outside_every_server_folder_is_refused_by_name(env):
    api = env["api"]
    path = str(env["foreign"] / "documents.png")
    artist = asyncio.run(api.media_probe(api.MediaProbeRequest(path=path, approved_roots=[str(env["foreign"])], project_ref=env["ref"])))
    assert artist.get("reason_code") == "folder_not_approved", artist
    hermes = _hermes(api, "continuo_media_probe", {"path": path, "project_ref": {"project_id": env["project"]["project_id"]}})
    assert hermes["ok"] is False and hermes["data"]["reason_code"] == "folder_not_approved"


def test_request_roots_has_one_definition():
    routes = repository_root() / "backend" / "film-suite" / "dashboard" / "routes"
    found = []
    for path in sorted(routes.rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        found += [f"{path.relative_to(routes).as_posix()}:{node.lineno}" for node in tree.body
                  if isinstance(node, ast.FunctionDef) and node.name == "_request_roots"]
    assert found == ["shared/paths_1.py:" + found[0].split(":")[1]] and len(found) == 1, found
