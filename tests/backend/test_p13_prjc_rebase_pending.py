"""Lane p13-prjc finding 1 (second cold review p13-prj, Minor 1): a copy whose re-base is pending never writes into the original.

Contract (p13-prjc-task.md, 1-4 + 6): the artist copies a pre-wave project (absolute folders naming its own place) and
opens the copy while an approved folder (``Z:/missing``) is offline. The open keeps the manifest as stored (p13-prjb),
so its folders still name the ORIGINAL's place. While that re-base is pending, every write into a folder at the old
place is refused ``project_rebase_pending`` naming the offline folder; reads of those folders stay; the copy's own
output folder still admits; with every folder online the open re-bases as before. Both trees stay byte-identical.
Reference: DaVinci Resolve keeps the old media links of a copied project until relink and never renders into them
as the copy's output; the copy's render location is its own.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import shutil
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api

MISSING = "Z:/missing"
MESSAGE = "Plug in Z:/missing to finish moving this project."


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


def _tree(root: Path) -> dict[str, str]:
    return {str(f.relative_to(root)): hashlib.sha256(f.read_bytes()).hexdigest() for f in root.rglob("*") if f.is_file()}


@pytest.fixture(params=["recent", "no-recent"])
def copied(_api, tmp_path, request):
    """probe10's layout: orig/ (pre-wave, absolute roots + Z:/missing), copy/ = an Explorer copy of it, the copy open."""
    if os.path.exists("Z:/"):
        pytest.fail("this machine has a Z: drive; the fixture needs an unmounted letter")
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
    orig = tmp_path / "orig" / "harbour-demo"
    orig.mkdir(parents=True)
    pid = recent.create_project(orig, "Harbour Demo")["project"]["project_id"]
    for sub in ("sound", "clips", "output"):
        (orig / sub).mkdir(exist_ok=True)
    (orig / "clips" / "shot1.mp4").write_bytes(b"\x00" * 64)
    manifest = json.loads((orig / "project.json").read_text(encoding="utf-8"))
    manifest["approved_roots"] = [str(orig), str(orig) + "\\sound", MISSING]
    (orig / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
    if request.param == "recent":
        asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(orig))))
    copy = tmp_path / "copy" / "harbour-demo"
    shutil.copytree(orig, copy)
    opened = asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(copy))))
    assert "error" not in opened, opened
    # The open itself may mirror the manifest into the copy's Shoot state (as before this lane); the hashes start here,
    # so every write attempted by a test below must leave both trees byte-identical.
    before = (_tree(orig), _tree(copy))
    yield _api, orig, copy, pid, before
    for patch in reversed(patches):
        patch.stop()


def _request(api, pid, copy, roots, save_to, crid):
    return api.SubmitRequest(
        schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
        client_request_id=crid, args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
        approved_roots=roots, project_id=pid, project_ref=api.ProjectReference(project_id=pid, directory=str(copy)),
        save_to=save_to, requested_basename="harbour.mp4")


def _as(api, caller, fn):
    token = api._FILM_CALLER.set(caller)
    try:
        return fn()
    finally:
        api._FILM_CALLER.reset(token)


def _state_roots(api, pid, copy):
    state = asyncio.run(api.projects_state(api.ProjectStateReadRequest(
        project_ref=api.ProjectReference(project_id=pid, directory=str(copy)))))
    assert state["offline_roots"] == [MISSING], state
    return list(state["approved_roots"])


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_every_write_into_the_original_is_refused_naming_the_offline_folder(copied, caller):
    api, orig, copy, pid, before = copied
    roots = _state_roots(api, pid, copy)
    assert any(str(orig).lower() in r.lower() for r in roots)  # the manifest keeps naming the original (p13-prjb)
    for label, sent, save_to in (("state list -> orig/output", roots, orig / "output"),
                                 ("[] -> orig/output", [], orig / "output"),
                                 ("state list -> orig/sound", roots, orig / "sound")):
        with pytest.raises(api.studio_core.ProjectError) as caught:
            _as(api, caller, lambda: api._v4_destination(_request(api, pid, copy, sent, str(save_to), "prjc-" + label[:6])))
        assert caught.value.code == "project_rebase_pending", (label, caught.value)
        assert str(caught.value) == MESSAGE, label
    ref = api.ProjectReference(project_id=pid, directory=str(copy))

    def trim_destination():
        media_roots = api._request_roots(roots, ref, path=[str(orig / "clips" / "shot1.mp4")], server_list=True)
        return api._confined_output_path(str(orig / "clips" / "cr13-trim.mp4"), media_roots)

    with pytest.raises(api.RecipeError) as trim:
        _as(api, caller, trim_destination)
    assert getattr(trim.value, "reason_code", None) == "project_rebase_pending" and str(trim.value) == MESSAGE
    assert (_tree(orig), _tree(copy)) == before


def test_the_submit_route_answers_the_named_refusal(copied):
    api, orig, copy, pid, before = copied
    route = next(r.endpoint for r in api.router.routes if getattr(r, "path", None) == "/submit" and "POST" in r.methods)
    request = _request(api, pid, copy, _state_roots(api, pid, copy), str(orig / "output"), "prjc-route")
    with mock.patch.object(api, "_comfy_store", side_effect=RuntimeError("stop-before-provider")) as reached:
        answer = _as(api, "hermes", lambda: asyncio.run(route(request)))
    assert answer.get("reason_code") == "project_rebase_pending", answer
    assert MESSAGE in answer.get("error", ""), answer
    assert not reached.called
    assert api.generation.contract.public_reason("project_rebase_pending") == "Moving this project is not finished"
    assert (_tree(orig), _tree(copy)) == before


@pytest.mark.parametrize("caller", ["hermes", "artist"])
def test_the_copys_own_output_still_admits_and_reads_of_the_original_stay(copied, caller):
    api, orig, copy, pid, before = copied
    roots = _state_roots(api, pid, copy)
    (copy / "output").mkdir(exist_ok=True)
    before = (_tree(orig), _tree(copy))
    for sent in (roots, []):
        directory, basename, got = _as(api, caller, lambda: api._v4_destination(
            _request(api, pid, copy, sent, str(copy / "output"), "prjc-own")))
        assert directory == (copy / "output").absolute() and got == pid
    ref = api.ProjectReference(project_id=pid, directory=str(copy))
    source = orig / "clips" / "shot1.mp4"
    media_roots = _as(api, caller, lambda: api._request_roots(roots, ref, path=str(source), server_list=True))
    assert api._confined_local_path(str(source), media_roots) == source.resolve()
    route = next(r.endpoint for r in api.router.routes if getattr(r, "path", None) == "/media/list" and "POST" in r.methods)
    listed = _as(api, caller, lambda: asyncio.run(route(api.MediaListRequest(approved_roots=roots, project_ref=ref))))
    assert any(str(item.get("path", "")).lower() == str(source).lower() for item in listed.get("assets", [])), listed
    assert (_tree(orig), _tree(copy)) == before


def test_with_every_folder_online_the_copy_rebases_and_writes_go_to_the_copy(_api, tmp_path):
    hermes_home = tmp_path / "hh"
    hermes_home.mkdir()
    (tmp_path / "la").mkdir()
    recent = _api.studio_core.RecentProjectStore(hermes_home=hermes_home)
    with mock.patch.object(_api, "_recent_project_store_factory", return_value=recent), \
            mock.patch.object(_api, "_project_store_factory", return_value=recent.project_store), \
            mock.patch.object(_api, "_image_film_root", return_value=mock.Mock()), \
            mock.patch.dict(os.environ, {"LOCALAPPDATA": str(tmp_path / "la")}):
        orig = tmp_path / "orig" / "harbour-demo"
        orig.mkdir(parents=True)
        pid = recent.create_project(orig, "Harbour Demo")["project"]["project_id"]
        (orig / "sound").mkdir()
        manifest = json.loads((orig / "project.json").read_text(encoding="utf-8"))
        manifest["approved_roots"] = [str(orig), str(orig) + "\\sound"]
        (orig / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
        asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(orig))))
        copy = tmp_path / "copy" / "harbour-demo"
        shutil.copytree(orig, copy)
        orig_before = _tree(orig)
        asyncio.run(_api.projects_open(_api.ProjectOpenRequest(directory=str(copy))))
        stored = json.loads((copy / "project.json").read_text(encoding="utf-8"))["approved_roots"]
        assert all(str(orig).lower() not in str(r).lower() for r in stored), stored
        state = asyncio.run(_api.projects_state(_api.ProjectStateReadRequest(
            project_ref=_api.ProjectReference(project_id=pid, directory=str(copy)))))
        for caller in ("hermes", "artist"):
            directory, _b, _p = _as(_api, caller, lambda: _api._v4_destination(
                _request(_api, pid, copy, list(state["approved_roots"]), str(copy / "sound"), "prjc-online")))
            assert directory == (copy / "sound").absolute()
            with pytest.raises(Exception) as refused:
                _as(_api, caller, lambda: _api._v4_destination(
                    _request(_api, pid, copy, list(state["approved_roots"]), str(orig / "sound"), "prjc-online-o")))
            assert getattr(refused.value, "code", None) != "project_rebase_pending"
        assert _tree(orig) == orig_before


def test_a_stored_output_folder_at_the_original_is_refused_too(copied):
    """A pre-wave copy may store its output folder absolute (the original's output/): the default save is refused."""
    api, orig, copy, pid, _before = copied
    manifest = json.loads((copy / "project.json").read_text(encoding="utf-8"))
    manifest["output_folder"] = str(orig / "output")
    (copy / "project.json").write_text(json.dumps(manifest), encoding="utf-8")
    before = (_tree(orig), _tree(copy))
    for caller in ("hermes", "artist"):
        with pytest.raises(api.studio_core.ProjectError) as caught:
            _as(api, caller, lambda: api._v4_destination(api.SubmitRequest(
                schema="studio.generation-request/1", provider_id="comfyui-local", target_id="minimax-h3-t2v",
                client_request_id="prjc-default-" + caller, args={"prompt": "harbour", "duration_seconds": 5, "seed": 1},
                approved_roots=[], project_id=pid, project_ref=api.ProjectReference(project_id=pid, directory=str(copy)))))
        assert caught.value.code == "project_rebase_pending" and str(caught.value) == MESSAGE
    # reading the folder (no create) still answers it, as before
    assert api._project_output_dir(str(copy), pid) == orig / "output"
    assert (_tree(orig), _tree(copy)) == before
