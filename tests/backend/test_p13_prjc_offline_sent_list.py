"""Lane p13-prjc finding 2 (second cold review p13-prj, Minor 2): a sent list of only this project's offline folders.

Contract (p13-prjc-task.md, 5): the stale-list check of ``_v4_destination`` runs on the sent list AFTER this project's
offline folders are dropped (as ``_request_roots`` already does, p13-prjb finding 4); with nothing left it behaves
exactly like an empty sent list. A sent foreign folder (existing or missing) is still refused as before.
Charter decision 4: a sent list only narrows the server's list; an offline folder is no destination now.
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
    if os.path.exists("Z:/") or os.path.exists("Y:/"):
        pytest.fail("this machine has a Z: or Y: drive; the fixture needs unmounted letters")
    hermes_home = tmp_path / "hh"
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
    (tmp_path / "foreign").mkdir()
    asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    yield folder, pid, tmp_path / "foreign"
    for patch in reversed(patches):
        patch.stop()


def _destination(api, caller, pid, roots, save_to):
    request = api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id="prjc-sent", args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=roots, project_id=pid, project_ref=api.ProjectReference(project_id=pid),
        save_to=save_to, requested_basename="harbour.mp4")
    token = api._FILM_CALLER.set(caller)
    try:
        return api._v4_destination(request)
    finally:
        api._FILM_CALLER.reset(token)


@pytest.mark.parametrize("caller", ["hermes", "artist"])
@pytest.mark.parametrize("sent", [["Z:/missing"], ["z:\\MISSING\\"], ["Z:\\missing\\."]])
def test_a_list_of_only_the_projects_offline_folders_is_admitted_like_an_empty_one(_api, project, caller, sent):
    folder, pid, _foreign = project
    empty = _destination(_api, caller, pid, [], str(folder / "output"))
    assert _destination(_api, caller, pid, sent, str(folder / "output")) == empty
    assert empty[0] == (folder / "output").absolute() and empty[2] == pid


@pytest.mark.parametrize("caller", ["hermes", "artist"])
@pytest.mark.parametrize("sent_of", [
    lambda foreign: [str(foreign)],              # an existing folder the project does not hold
    lambda foreign: ["Y:/elsewhere"],            # a missing folder the project does not hold (not its offline folder)
    lambda foreign: [MISSING, "Y:/elsewhere"],   # the offline folder plus a foreign one: the foreign one still decides
])
def test_a_sent_foreign_folder_is_still_refused_as_at_c6ee8c54(_api, project, caller, sent_of):
    folder, pid, foreign = project
    if caller == "hermes":  # Hermes naming a folder the server does not hold refuses the whole request (p12-med)
        with pytest.raises(_api._FolderNotApproved):
            _destination(_api, caller, pid, sent_of(foreign), str(folder / "output"))
    else:  # the artist's stale list: the manifest check
        with pytest.raises(ValueError, match="^approved roots do not match the project manifest$"):
            _destination(_api, caller, pid, sent_of(foreign), str(folder / "output"))
