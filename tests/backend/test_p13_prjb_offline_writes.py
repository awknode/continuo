"""Lane p13-prjb finding 1 (cold review p13-prj Important 1 + Minor 1): every write that saves project.json refuses
while an approved folder is offline.

Contract (p13-prjb-task.md, 1): an offline approved folder stays in project.json exactly as stored; every write that
saves project.json refuses with ``project_folder_offline`` and a message naming the folder; project.json bytes and the
revision stay unchanged. With every folder online the same writes still succeed. Reference: DaVinci Resolve keeps an
offline volume's media linked as stored and changes nothing about it until the volume is back.
"""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api

MISSING = "Z:/missing"
REFUSAL = "Z:/missing is offline. Plug it in to change this project's settings."


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


@pytest.fixture()
def home(_api, tmp_path):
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
    yield recent
    for patch in reversed(patches):
        patch.stop()


def _project(recent, folder: Path, roots: list[str]) -> str:
    if os.path.exists("Z:/"):
        pytest.fail("this machine has a Z: drive; the fixture needs an unmounted letter")
    folder.mkdir(parents=True)
    created = recent.create_project(folder, "Harbour")
    (folder / "sound").mkdir()
    (folder / "exports").mkdir()
    manifest_path = folder / "project.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["approved_roots"] = roots
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return created["project"]["project_id"]


def _writes(api, recent, folder: Path, pid: str, extra: Path):
    ref = api.ProjectReference(project_id=pid)
    run = asyncio.run

    def manifest():
        return recent.project_store.read_project(str(folder), expected_project_id=pid)

    def w1():
        return run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=ref, output_folder=str(folder / "exports"))))

    def w2():
        m = manifest()
        return run(api.projects_metadata(api.ProjectMetadataRequest(project_ref=ref, expected_revision=m["revision"], name=m["name"],
                                                                    approved_roots=list(m["approved_roots"]))))

    def w3():
        m = manifest()
        return run(api.projects_metadata(api.ProjectMetadataRequest(project_ref=ref, expected_revision=m["revision"], name=m["name"],
                                                                    approved_roots=[*m["approved_roots"], str(extra)])))

    def w6():
        return run(api.projects_settings_output(api.ProjectOutputWriteRequest(project_ref=ref, output_folder=None)))

    return {"W1 settings/output change": w1, "W2 metadata same list": w2, "W3 metadata add folder": w3, "W6 settings/output reset": w6}


def _code(answer):
    return answer.get("reason_code") or (answer.get("error") or {}).get("code")


def _message(answer):
    return answer.get("message") or (answer.get("error") or {}).get("message")


def test_every_manifest_write_refuses_while_a_folder_is_offline(_api, home, tmp_path):
    folder = tmp_path / "Videos" / "Continuo" / "Harbour"
    pid = _project(home, folder, [".", "sound", MISSING])
    asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    extra = tmp_path / "extra"
    extra.mkdir()
    for label, write in _writes(_api, home, folder, pid, extra).items():
        before = (folder / "project.json").read_bytes()
        answer = write()
        assert _code(answer) == "project_folder_offline", (label, answer)
        assert _message(answer) == REFUSAL, (label, answer)
        assert answer.get("ok") is not True, (label, answer)
        assert (folder / "project.json").read_bytes() == before, label
        assert json.loads(before)["revision"] == json.loads((folder / "project.json").read_bytes())["revision"]


def test_rename_and_store_writes_refuse_with_the_folder_named(_api, home, tmp_path):
    folder = tmp_path / "Harbour"
    pid = _project(home, folder, [".", MISSING])
    store = home.project_store
    before = (folder / "project.json").read_bytes()
    revision = json.loads(before)["revision"]
    for label, call in {
        "write_metadata": lambda: store.write_metadata(str(folder), pid, revision, "Renamed", [str(folder)]),
        "write_output_folder": lambda: store.write_output_folder(str(folder), pid, None),
    }.items():
        with pytest.raises(_api.studio_core.ProjectError) as caught:
            call()
        assert caught.value.code == "project_folder_offline", label
        assert str(caught.value) == REFUSAL, label
        assert (folder / "project.json").read_bytes() == before, label


def test_offline_folder_spelled_absolute_is_never_respelled_by_a_write(_api, home, tmp_path):
    # cold review probe6(b): an absolute offline folder inside the project was rewritten as "gone" by settings/output.
    folder = tmp_path / "pb"
    gone = str(folder).replace("\\", "/") + "/gone"
    pid = _project(home, folder, [".", gone, MISSING])
    before = (folder / "project.json").read_bytes()
    answer = asyncio.run(_api.projects_settings_output(_api.ProjectOutputWriteRequest(
        project_ref=_api.ProjectReference(project_id=pid), output_folder=str(folder / "exports"))))
    assert answer.get("ok") is False and _code(answer) == "project_folder_offline", answer
    assert _message(answer) == f"{gone} is offline. Plug it in to change this project's settings.", answer
    assert (folder / "project.json").read_bytes() == before
    assert json.loads(before)["approved_roots"] == [".", gone, MISSING]


def test_the_same_writes_succeed_with_every_folder_online(_api, home, tmp_path):
    folder = tmp_path / "Videos" / "Continuo" / "Harbour"
    pid = _project(home, folder, [".", "sound"])
    asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(folder))))
    extra = tmp_path / "extra"
    extra.mkdir()
    for label, write in _writes(_api, home, folder, pid, extra).items():
        before = json.loads((folder / "project.json").read_bytes())["revision"]
        answer = write()
        assert "error" not in answer and answer.get("ok") is not False, (label, answer)
        assert json.loads((folder / "project.json").read_bytes())["revision"] == before + 1, label


def test_the_offline_code_is_one_of_the_finite_named_refusals(_api):
    assert _api.generation.contract.public_reason("project_folder_offline") == "A project folder is offline"
    assert _api.studio_core.project_store.PROJECT_FOLDER_OFFLINE == "project_folder_offline"
