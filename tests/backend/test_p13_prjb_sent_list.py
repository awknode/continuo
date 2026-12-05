"""Lane p13-prjb finding 4 (cold review p13-prj Minor 2): the server's own folder list sent back is accepted.

Contract (p13-prjb-task.md, 4): Hermes reads ``approved_roots`` from /projects/state (which lists an offline folder
too, and names it in ``offline_roots``) and sends that list back with a save_to into output/. Offline folders of the
project are dropped from a sent list before the narrowing check, never treated as "folder missing". A sent folder the
project does not hold is still refused as before. Charter decision 4: a sent list only narrows the server's list.
"""
from __future__ import annotations

import asyncio
import json
import os
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api

MISSING = "Z:/missing"


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


@pytest.fixture()
def project(_api, tmp_path):
    if os.path.exists("Z:/"):
        pytest.fail("this machine has a Z: drive; the fixture needs an unmounted letter")
    hermes_home = tmp_path / "hermes-home"
    hermes_home.mkdir()
    (tmp_path / "la").mkdir()
    recent = _api.studio_core.RecentProjectStore(hermes_home=hermes_home)
    patches = [
        mock.patch.object(_api, "_recent_project_store_factory", return_value=recent),
        mock.patch.object(_api, "_project_store_factory", return_value=recent.project_store),
        mock.patch.object(_api, "_image_film_root", return_value=mock.Mock()),
        mock.patch.dict(os.environ, {"LOCALAPPDATA": str(tmp_path / "la")}),
    ]
    for patch in patches:
        patch.start()
    folder = tmp_path / "p"
    folder.mkdir()
    pid = recent.create_project(folder, "P")["project"]["project_id"]
    manifest = json.loads((folder / "project.json").read_text(encoding="utf-8"))
    manifest["approved_roots"] = [".", MISSING]
    (folder / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
    (folder / "output").mkdir()
    asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    yield folder, pid
    for patch in reversed(patches):
        patch.stop()


def _request(api, pid, roots, save_to, crid):
    return api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id=crid, args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=roots, project_id=pid, project_ref=api.ProjectReference(project_id=pid),
        save_to=save_to, requested_basename="harbour.mp4")


def _as_hermes(api, fn):
    token = api._FILM_CALLER.set("hermes")
    try:
        return fn()
    finally:
        api._FILM_CALLER.reset(token)


def test_hermes_sending_back_the_state_list_with_an_offline_folder_is_admitted(_api, project):
    folder, pid = project
    state = asyncio.run(_api.projects_state(_api.ProjectStateReadRequest(project_ref=_api.ProjectReference(project_id=pid))))
    assert state["offline_roots"] == [MISSING]
    assert MISSING in state["approved_roots"]
    directory, basename, got = _as_hermes(_api, lambda: _api._v4_destination(
        _request(_api, pid, list(state["approved_roots"]), str(folder / "output"), "p13prjb-echo")))
    assert directory == (folder / "output").absolute() and basename == "harbour.mp4" and got == pid


def test_the_submit_route_admits_the_echoed_list_up_to_the_provider(_api, project):
    folder, pid = project
    state = asyncio.run(_api.projects_state(_api.ProjectStateReadRequest(project_ref=_api.ProjectReference(project_id=pid))))
    route = next(r.endpoint for r in _api.router.routes if getattr(r, "path", None) == "/submit" and "POST" in r.methods)
    request = _request(_api, pid, list(state["approved_roots"]), str(folder / "output"), "p13prjb-route")
    with mock.patch.object(_api, "_comfy_store", side_effect=RuntimeError("stop-before-provider")) as reached:
        answer = _as_hermes(_api, lambda: asyncio.run(route(request)))
    assert answer.get("reason_code") != "project_folder_missing", answer
    assert reached.called, answer


@pytest.mark.parametrize("foreign_of", [
    lambda tmp: str(tmp / "foreign"),      # an existing folder the project does not hold
    lambda tmp: "Y:/elsewhere",            # a missing folder the project does not hold: not one of its offline folders
])
def test_a_sent_foreign_folder_is_still_refused(_api, project, tmp_path, foreign_of):
    folder, pid = project
    (tmp_path / "foreign").mkdir(exist_ok=True)
    with pytest.raises(_api._FolderNotApproved):
        _as_hermes(_api, lambda: _api._v4_destination(
            _request(_api, pid, [str(folder), MISSING, foreign_of(tmp_path)], str(folder / "output"), "p13prjb-foreign")))
