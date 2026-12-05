"""Lane p5b-prj (HER-012, BCK-001; Project charter decision 4): the wave-1 transition rule is gone.

- A request WITH project_ref: that project's manifest roots only.
- A request WITHOUT project_ref: the Loose-work list only (no union of the Recent projects' folders).
So a folder approved only in another Recent project is dropped for the artist and refused
folder_not_approved for Hermes unless the request names that project.
Internal hand-offs (prepare -> trim, recipe backfill -> read/stamp) keep the request's project_ref.
"""
from __future__ import annotations

import asyncio
import json

import pytest
from PIL import Image

from tests.backend.test_p5_prj_media_roots import _api, _hermes, _names, env  # noqa: F401 - shared fixture
from tests.backend.helpers import make_clip


@pytest.fixture()
def two(env):  # noqa: F811
    """A second Recent project "Pier" that approves its own folder (other/)."""
    api = env["api"]
    other = env["approved"].parent / "other"
    other.mkdir()
    Image.new("RGB", (8, 8), (120, 80, 40)).save(other / "pier.png")
    pier_dir = env["approved"].parent / "pier-project"
    pier_dir.mkdir()
    created = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(pier_dir), name="Pier")))["project"]
    meta = asyncio.run(api.projects_metadata(api.ProjectMetadataRequest(
        project_ref=api.ProjectReference(project_id=created["project_id"]), expected_revision=created["revision"],
        name="Pier", approved_roots=[str(other)])))
    api._loose_work_folders().write([], expected_revision=None)
    return {**env, "other": other, "pier": created, "pier_revision": meta["revision"]}


def _ref(project):
    return {"project_id": project["project_id"]}


def test_hermes_without_project_ref_cannot_read_another_projects_folder(two):
    answer = _hermes(two["api"], "continuo_media_list", {"approved_roots": [str(two["other"])]})
    assert answer["ok"] is False
    assert answer["data"]["reason_code"] == "folder_not_approved"
    # w45-s10 item 3 (behaviour changed on purpose, at least as strict): the refusal names the refused folder, the scope
    # asked (no project was named, so Loose work) and that only the artist approves it.
    # w45-s11 item 2 (changed on purpose, stricter): it no longer names the project Pier. Naming which OTHER project's
    # approved folders hold a guessed path was a membership oracle (cold review of s10, High 3): the refusal now names
    # only what the caller asked about, so Pier appears nowhere in the answer.
    assert answer["data"]["error"] == "Folder not approved."
    assert answer["data"]["folder"] == str(two["other"]) and str(two["other"]) in answer["data"]["message"]
    assert answer["data"]["approved_in"] == [], answer
    assert answer["data"]["scope"] == "loose" and answer["data"]["scope_name"] == "Loose work", answer
    assert "Pier" not in json.dumps(answer), answer
    assert "Loose work" in answer["data"]["message"] and "artist" in answer["data"]["message"]
    assert answer["data"]["message"].endswith("Only the artist approves it for Loose work with Add folder in Media."), answer


def test_hermes_with_the_right_project_ref_reads_that_projects_folder(two):
    ok = _hermes(two["api"], "continuo_media_list", {"approved_roots": [str(two["other"])], "project_ref": _ref(two["pier"])})
    assert ok["ok"] is True and _names(ok["data"]) == {"pier.png"}
    wrong = _hermes(two["api"], "continuo_media_list", {"approved_roots": [str(two["other"])], "project_ref": _ref(two["project"])})
    assert wrong["ok"] is False and wrong["data"]["reason_code"] == "folder_not_approved"


def test_artist_request_without_project_ref_drops_a_folder_of_another_project(two):
    api = two["api"]
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(two["other"]), str(two["approved"])])))
    assert _names(listed) == set()
    probe = asyncio.run(api.media_probe(api.MediaProbeRequest(path=str(two["other"] / "pier.png"), approved_roots=[str(two["other"])])))
    assert probe["reason_code"] == "folder_not_approved"


def test_artist_request_with_project_ref_reads_only_that_manifest(two):
    api = two["api"]
    ref = api.ProjectReference(project_id=two["pier"]["project_id"])
    listed = asyncio.run(api.media_list(api.MediaListRequest(approved_roots=[str(two["other"]), str(two["approved"])], project_ref=ref)))
    assert _names(listed) == {"pier.png"}
    assert all(str(two["approved"]) not in json.dumps(a) for a in listed["assets"])


def test_loose_work_list_is_the_whole_list_without_project_ref(two):
    api = two["api"]
    api._loose_work_folders().write([str(two["private"])], expected_revision=None)
    loose = _hermes(api, "continuo_media_list", {"approved_roots": [str(two["private"])]})
    assert loose["ok"] is True and _names(loose["data"]) == {"still.png"}
    project = _hermes(api, "continuo_media_list", {"approved_roots": [str(two["approved"])]})
    assert project["ok"] is False and project["data"]["reason_code"] == "folder_not_approved"


def test_removing_a_folder_in_its_project_revokes_it_with_project_ref(two):
    api = two["api"]
    ref = api.ProjectReference(project_id=two["pier"]["project_id"])
    path = str(two["other"] / "pier.png")
    first = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=path, approved_roots=[str(two["other"])], project_ref=ref, format="data_url")))
    assert getattr(first, "status_code", 200) == 200
    asyncio.run(api.projects_metadata(api.ProjectMetadataRequest(
        project_ref=ref, expected_revision=two["pier_revision"], name="Pier", approved_roots=[])))
    thumb = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=path, approved_roots=[str(two["other"])], project_ref=ref)))
    assert thumb.status_code == 403 and json.loads(thumb.body)["reason_code"] == "folder_not_approved"
    hermes = _hermes(api, "continuo_media_list", {"approved_roots": [str(two["other"])], "project_ref": _ref(two["pier"])})
    assert hermes["ok"] is False and hermes["data"]["reason_code"] == "folder_not_approved"


def test_prepare_in_a_project_keeps_its_project_ref_for_the_trim(two):
    api = two["api"]
    clip = two["other"] / "clip.mp4"
    make_clip(clip, duration=1)
    ref = api.ProjectReference(project_id=two["pier"]["project_id"])
    out = asyncio.run(api.media_prepare(api.MediaPrepareRequest(src=str(clip), start=0, end=0.5, approved_roots=[str(two["other"])], project_ref=ref)))
    assert not out.get("error") and out.get("reason_code") != "folder_not_approved", out
    assert out.get("path") or out.get("prepared_path") or out.get("dest"), out


def test_recipe_backfill_in_a_project_keeps_its_project_ref(two):
    api = two["api"]
    ref = api.ProjectReference(project_id=two["pier"]["project_id"])
    clip = two["other"] / "take.mp4"
    make_clip(clip, duration=1)
    out = asyncio.run(api.recipe_backfill(api.RecipeBackfillRequest(
        jobs=[{"id": "job-1", "savedPath": str(clip), "entry": {"prompt": "pier at dusk", "mode": "t2v"}}],
        approved_roots=[str(two["other"])], project_ref=ref)))
    assert out["failed"] == 0 and out["stamped"] == 1, out


def test_song_map_read_takes_the_project_id_query(two):
    api = two["api"]
    song = two["other"] / "song.wav"
    song.write_bytes(b"RIFF")
    query = {"song": str(song), "approved_roots": [str(two["other"])], "project_id": two["pier"]["project_id"]}
    answer = _hermes(api, "continuo_song_map_read", query)
    assert answer.get("data", {}).get("reason_code") != "folder_not_approved", answer
    without = _hermes(api, "continuo_song_map_read", {"song": str(song), "approved_roots": [str(two["other"])]})
    assert without["ok"] is False and without["data"]["reason_code"] == "folder_not_approved"
