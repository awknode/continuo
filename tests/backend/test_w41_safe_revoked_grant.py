"""Lane w41-safe item 2 (MED-102): a folder taken back under Hermes Settings > Plugins is no longer read by Continuo.

The host keeps its grants in Electron's userData (plugin-files/grants.json), which the backend cannot see. The page
reports the host's current grant list (PUT /projects/folder-grants, page only); a folder that was granted and is
missing from a later report is revoked. Every route's roots (``_request_roots``) then leave it out, in every project
and in Loose work, and a path inside it is refused ``folder_not_approved``, until it is granted again.
"""
from __future__ import annotations

import asyncio
import json
from unittest import mock

import pytest
from PIL import Image

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture(scope="module")
def _api():
    return load_repository_plugin_api()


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
    granted, kept = tmp_path / "granted", tmp_path / "kept"
    for folder in (granted, kept):
        folder.mkdir()
        Image.new("RGB", (8, 8), (40, 80, 120)).save(folder / f"{folder.name}.png")
    refs = []
    for name in ("One", "Two"):  # the folder is approved in two projects: revoking reaches both
        project_dir = tmp_path / name
        project_dir.mkdir()
        created = asyncio.run(_api.projects_create(_api.ProjectCreateRequest(directory=str(project_dir), name=name)))
        ref = _api.ProjectReference(project_id=created["project"]["project_id"])
        asyncio.run(_api.projects_metadata(_api.ProjectMetadataRequest(
            project_ref=ref, expected_revision=created["project"]["revision"], name=name,
            approved_roots=[str(granted), str(kept)])))
        refs.append(ref)
    yield {"api": _api, "granted": granted, "kept": kept, "refs": refs}
    for p in patches:
        p.stop()


def _report(api, folders, caller="artist"):
    token = api._FILM_CALLER.set(caller)
    try:
        return asyncio.run(api.projects_folder_grants(api.FolderGrantsReport(granted=[str(f) for f in folders])))
    finally:
        api._FILM_CALLER.reset(token)


def _names(api, ref, sent=()):
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=list(sent), project_ref=ref)))
    return sorted(asset["name"] for asset in listed.get("assets", []))


def _thumb_status(api, ref, path):
    answer = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=str(path), approved_roots=[], project_ref=ref, format="data_url")))
    return getattr(answer, "status_code", 200), answer


def test_revoked_grant_is_not_read_in_any_project_until_granted_again(env):
    api = env["api"]
    picture = env["granted"] / "granted.png"
    assert _report(api, [env["granted"]])["granted"] == [str(env["granted"])]
    for ref in env["refs"]:
        assert _names(api, ref) == ["granted.png", "kept.png"]
        assert _thumb_status(api, ref, picture)[0] == 200
    # Settings > Plugins > Revoke: the next report no longer holds the folder.
    after = _report(api, [])
    assert after["revoked"] == [str(env["granted"])]
    for ref in env["refs"]:
        assert _names(api, ref) == ["kept.png"]  # base: still lists granted.png
        assert _names(api, ref, [str(env["granted"]), str(env["kept"])]) == ["kept.png"]
        status, answer = _thumb_status(api, ref, picture)
        assert status == 403 and json.loads(answer.body)["reason_code"] == "folder_not_approved"
        probe = asyncio.run(api.media_probe(api.MediaProbeRequest(path=str(picture), approved_roots=[], project_ref=ref)))
        assert probe.get("reason_code") == "folder_not_approved", probe
    # Granted again: both work.
    _report(api, [env["granted"]])
    for ref in env["refs"]:
        assert _names(api, ref) == ["granted.png", "kept.png"]
        assert _thumb_status(api, ref, picture)[0] == 200


def test_a_folder_never_granted_is_untouched_and_hermes_cannot_write_the_list(env):
    api = env["api"]
    _report(api, [env["granted"]])
    _report(api, [])  # revoked
    refused = _report(api, [env["granted"]], caller="hermes")
    assert refused.get("reason_code") == "folder_not_approved"
    ref = env["refs"][0]
    assert _names(api, ref) == ["kept.png"]  # Hermes did not grant it back; "kept" was never granted, so stays readable
